"""Material-point equilibrium along a processing schedule, with optional transport context."""
from dataclasses import dataclass
from datetime import datetime, timezone
from importlib.metadata import version
import math
from pathlib import Path
from time import monotonic
import warnings

import numpy as np
from pycalphad import Database, equilibrium, variables as v
from pycalphad.codegen.phase_record_factory import PhaseRecordFactory

from rutile3.data.catalog import checksum
from rutile3.data.processing import validate_phase_policy_source
from rutile3.domain.processing import ColdWork, ProcessingRequest
from rutile3.engines.binary import phase_instances
from rutile3.engines.matcalc import attach_mobility, convert
from rutile3.engines.tdb import available_phases, parse_tdb, solver_models


# MatCalc Fe 2.062 represents disordered ferrite through BCC_B2's linked BCC_A2
# contribution. In binary Fe–C the substitutional ordering sites only contain Fe.
STEEL_PHASE_NAMES = {"BCC_B2": "Ferrite", "CEMENTITE": "Cementite", "FCC_A1": "Austenite", "LIQUID": "Liquid"}
MOBILITY_REFERENCE_PHASES = {
    "AL": "FCC_A1", "FE": "BCC_A2", "NI": "FCC_A1",
    "MG": "HCP_A3", "TI": "HCP_A3", "MO": "BCC_A2",
}


class ProcessingPhaseRecords(PhaseRecordFactory):
    """Normalize NumPy phase labels at the pycalphad/Cython boundary.

    Multicomponent equilibrium can request a previously unseen np.str_ label;
    the upstream PhaseRecord constructor requires a native Python str.
    """
    def get(self, phase_name):
        return super().get(str(phase_name))

    __getitem__ = get


def nominal_composition(request, db):
    percentages = request.nominal_percent()
    missing = set(percentages) - db.elements
    if missing:
        raise ValueError(f"Thermodynamic source is missing selected elements: {', '.join(sorted(missing))}.")
    if request.composition_basis == "mass":
        masses = {element: float(db.refstates[element]["mass"]) for element in percentages}
        if any(not math.isfinite(mass) or mass <= 0 for mass in masses.values()):
            raise ValueError("The TDB does not provide valid atomic masses for mass-to-mole conversion.")
        amounts = {element: value / masses[element] for element, value in percentages.items()}
    else:
        masses = None
        amounts = percentages
    total = sum(amounts.values())
    return {"input_basis": request.composition_basis, "nominal_percent": percentages,
            "mole_fraction": {element: amount / total for element, amount in amounts.items()},
            "atomic_masses_g_mol": masses, "rule": (
                "Exact entered additions; base is balance." if request.composition_mode == "fixed" else
                "Each selected addition is 0.5 × its maximum; base is balance.")}


def phase_state(eq, composition, temperature, stage):
    order = [str(component) for component in eq.component.values]
    phases = phase_instances(eq.Phase.values.reshape(-1), eq.NP.values.reshape(-1),
                             eq.X.values.reshape(-1, len(order)), order)
    gibbs = float(eq.GM.values.item())
    if not phases or not math.isfinite(gibbs):
        raise ValueError(f"Equilibrium did not converge at {temperature:g} K ({stage}).")
    total = sum(phase["fraction"] for phase in phases)
    errors = {element: sum(p["fraction"] * p["composition"][element] for p in phases) - value
              for element, value in composition.items()}
    if abs(total - 1) > 1e-5 or any(abs(error) > 1e-5 for error in errors.values()):
        raise ValueError(f"Equilibrium failed phase-amount or elemental balance at {temperature:g} K.")
    return {"stage": stage, "temperature_k": float(temperature), "phases": phases,
            "gibbs_energy_j_mol": gibbs, "phase_fraction_basis": "mole",
            "composition_basis": "mole_fraction", "balance_errors": errors}


def substitutional_disorder(eq, db, model, composition):
    """Classify a final phase using its active constituents and solver site fractions."""
    hints = db.phases[model.phase_name].model_hints
    parent = hints.get("disordered_phase") if hints.get("ordered_phase") == model.phase_name else None
    vacancy = {v.Species("VA")}
    active_species = set(model.components)
    constituents = ([set(sl) & active_species for sl in db.phases[parent].constituents]
                    if parent else [set(sl) for sl in model.constituents])
    if (any(species.number_of_atoms != 1 or species.charge for species in constituents[0] - vacancy)
            or any(sl - vacancy for sl in constituents[1:])):
        return {"state": "unsupported_sublattices", "parent": parent}
    if parent is None:
        return {"state": "disordered"}
    if hints.get("never_disorder"):
        return {"state": "ordered", "parent": parent}

    substitutional = [i for i, sl in enumerate(model.constituents) if set(sl) == constituents[0]]
    if len(substitutional) < 2 or any(set(sl) - vacancy for i, sl in enumerate(model.constituents) if i not in substitutional):
        return {"state": "unsupported_sublattices", "parent": parent}

    # pycalphad writes Y in the phase record's site-fraction order. Compare the
    # same species on every ordering sublattice in this composition set.
    indices = {(sf.sublattice_index, sf.species): i for i, sf in enumerate(model.site_fractions)}
    species = sorted(constituents[0], key=str)
    sites = [[indices.get((sublattice, component)) for component in species]
             for sublattice in substitutional]
    tolerance = 1e-5
    components = eq.component.values
    fractions = np.array([composition[str(component)] for component in components])
    compositions = eq.X.values.reshape(-1, len(components))
    # Match the composition-set tolerance used by phase_instances.
    same_composition = np.all(np.abs(compositions - fractions) < 1e-5, axis=1)
    mask = ((eq.Phase.values.reshape(-1) == model.phase_name)
            & (eq.NP.values.reshape(-1) >= 1e-7) & same_composition)
    if not np.any(mask) or any(i is None for site in sites for i in site):
        return {"state": "unresolved", "parent": parent}
    y = eq.Y.values.reshape(len(mask), -1)[mask][:, sites]
    if not np.isfinite(y).all():
        return {"state": "unresolved", "parent": parent}
    spread = float(np.max(np.ptp(y, axis=1)))
    return {"state": "disordered" if spread <= tolerance else "ordered", "parent": parent,
            "max_site_fraction_difference": spread, "site_fraction_tolerance": tolerance}


def kawin_transport(db, raw, final, components, request, *, selected_phase=None):
    """Rates are supplementary; equilibrium cooling never uses mobility as kinetics."""
    from kawin.thermo import GeneralThermodynamics

    class PressureThermodynamics(GeneralThermodynamics):
        def _getConditions(self, *args, **kwargs):
            return {**super()._getConditions(*args, **kwargs), v.P: request.pressure_pa}

    mobility_db = parse_tdb(convert(raw, mobility=True)[0])
    mobility_phases = {parameter["phase_name"] for parameter in mobility_db._parameters.all()}
    if selected_phase:
        candidates = [phase for phase in final["phases"]
                      if (phase["label"] == selected_phase or phase["phase"] == selected_phase)
                      and phase["phase"] in mobility_phases]
        if len(candidates) != 1:
            return {"state": "unavailable", "reason": "Choose a unique phase or phase instance with compatible mobility records."}, None
    else:
        supported = {"FCC_A1", "BCC_A2", "BCC_B2", "HCP_A3"} & mobility_phases
        candidates = sorted((phase for phase in final["phases"] if phase["phase"] in supported),
                            key=lambda phase: phase["fraction"], reverse=True)
    reference_only = not candidates
    if candidates:
        matrix = candidates[0]
    else:
        reference = MOBILITY_REFERENCE_PHASES.get(request.family)
        if reference not in db.phases or reference not in mobility_phases:
            return {"state": "unavailable", "reason": "No supported solution reference phase is available."}, None
        matrix = {"phase": reference, "label": reference, "composition": nominal_composition(request, db)["mole_fraction"]}
    converted, conversion = attach_mobility(db, raw, matrix["phase"], components)
    elements = [request.family, *sorted(set(components) - {request.family, "VA"})]
    thermo = PressureThermodynamics(db, elements, [matrix["phase"]])
    values = np.atleast_1d(thermo.getTracerDiffusivity(
        [matrix["composition"][e] for e in elements[1:]], final["temperature_k"],
        phase=matrix["phase"])).reshape(-1)
    order = list(thermo.phase_records[matrix["phase"]].nonvacant_elements)
    if len(values) != len(order) or any(not np.isfinite(value) or value <= 0 for value in values):
        raise ValueError("Kawin returned unavailable, nonpositive, or underflowed tracer diffusivities.")
    return {"state": "completed", "model": "Kawin tracer diffusion", "phase": matrix["label"],
            "temperature_k": final["temperature_k"], "pressure_pa": request.pressure_pa,
            "composition_mole_fraction": matrix["composition"],
            "reference_only": reference_only,
            "tracer_diffusivity_m2_s": {str(element): float(value) for element, value in zip(order, values)},
            "conversion": conversion,
            "role": ("Phase-restricted reference at nominal bulk composition; this phase is not identified as present in the final equilibrium. " if reference_only else "Final solution-phase composition. ") + "Supplementary transport context; no diffusion or precipitation time integration is applied."}, converted


def calculate_tracer(folder, db, final, components, request, progress, *, selected_phase=None):
    mobility = folder / "source.ddb"
    if not mobility.exists():
        return {"state": "unavailable", "reason": "No compatible mobility companion was supplied for this thermodynamic source."}
    progress({"stage": "mobility", "percent": None, "message": "Calculating Kawin matrix tracer diffusivities"})
    try:
        transport, converted = kawin_transport(db, mobility.read_bytes(), final, components, request, selected_phase=selected_phase)
        if converted is not None:
            (folder / "solver-mobility.ddb").write_bytes(converted)
        return transport
    except Exception as exc:
        return {"state": "unavailable", "reason": str(exc), "engine": "kawin"}


@dataclass
class ProcessingSetup:
    db: Database
    active: list
    models: dict
    records: PhaseRecordFactory
    provenance: dict


def prepare_processing(folder, request):
    raw = (folder / "source.tdb").read_bytes()
    source_sha256 = checksum(raw)
    validate_phase_policy_source(request, source_sha256)
    converted, conversion = convert(raw)
    (folder / "solver.tdb").write_bytes(converted)
    db = parse_tdb(converted)
    components = list(nominal_composition(request, db)["mole_fraction"])
    phases, active = available_phases(db, components)
    if request.route == "arc_melting" and "LIQUID" not in phases:
        raise ValueError("Arc melting requires a compatible LIQUID phase with Gibbs-energy data.")
    suppressed = []
    if request.phase_policy == "fe_cementite":
        if not STEEL_PHASE_NAMES.keys() <= set(phases):
            raise ValueError("The solver could not prepare all required Fe–Fe₃C phase models.")
        suppressed = [phase for phase in phases if phase not in STEEL_PHASE_NAMES]
        phases = sorted(STEEL_PHASE_NAMES)
    models, excluded = solver_models(db, active, phases)
    records = ProcessingPhaseRecords(db, active, [v.N, v.P, v.T], models)
    return ProcessingSetup(db, active, models, records, {
        "source_sha256": source_sha256, "solver_source_sha256": checksum(converted), "conversion": conversion,
        "phases_considered": sorted(models), "excluded_phases": excluded,
        "phase_policy": {"name": request.phase_policy, "suppressed_phases": suppressed},
    })


def calculate_processing(folder, settings, progress=lambda value: None, *, include_transport=True,
                         include_ordering_evidence=False, include_ordering_history=False, prepared=None):
    started = monotonic()
    folder = Path(folder)
    request = ProcessingRequest.model_validate(settings)
    settings = request.model_dump(mode="json")
    arc_melting = request.route == "arc_melting"
    steel = request.phase_policy == "fe_cementite"
    with warnings.catch_warnings(record=True) as caught:
        setup = prepared if prepared is not None else prepare_processing(folder, request)
        db, active, models, records = setup.db, setup.active, setup.models, setup.records
        phases = setup.provenance["phases_considered"]
        composition = nominal_composition(request, db)
        conditions = {v.P: request.pressure_pa, v.N: 1,
                      **{v.X(e): x for e, x in composition["mole_fraction"].items() if e != request.family}}
        states = []
        thermal_count = sum(not isinstance(event, ColdWork) for event in request.events)
        total = (request.cooling_points + 1 if arc_melting else 1) + thermal_count

        def solve(temperature, stage, *, final=False):
            point = equilibrium(db, active, phases, {**conditions, v.T: float(temperature)},
                                model=models, phase_records=records, calc_opts={"pdens": 1000})
            state = phase_state(point, composition["mole_fraction"], temperature, stage)
            ordering = include_ordering_history or (final and (include_ordering_evidence or request.allow_screening_estimates))
            for phase in state["phases"]:
                if steel:
                    phase["display_name"] = STEEL_PHASE_NAMES[phase["phase"]]
                if ordering:
                    phase["substitutional_disorder"] = substitutional_disorder(
                        point, db, models[phase["phase"]], phase["composition"])
                hints = db.phases[phase["phase"]].model_hints
                if hints.get("ordered_phase") == phase["phase"]:
                    phase["linked_disordered_phase"] = hints["disordered_phase"]
            states.append(state)
            progress({"stage": stage, "completed_steps": len(states), "total_steps": total,
                      "step_unit": "equilibria", "percent": 100 * len(states) / total,
                      "message": f"{stage.replace('_', ' ').capitalize()} · {len(states)} / {total} equilibria · {temperature:.1f} K",
                      "processing_preview": {"composition": composition, "states": states}})
            return state

        initial = solve(request.initial_temperature_k, "initial_equilibrium", final=total == 1)
        if sum(p["fraction"] for p in initial["phases"] if p["phase"] == "LIQUID") > 1e-5:
            raise ValueError("The initial annealed state contains liquid. Lower the initial temperature to start from a solid equilibrium.")
        melt = None
        if arc_melting:
            melt = solve(request.melt_temperature_k, "melting")
            liquid = sum(p["fraction"] for p in melt["phases"] if p["phase"] == "LIQUID")
            if liquid < 1 - 1e-5:
                raise ValueError(f"The selected melt temperature gives only {100*liquid:.3g}% liquid. Increase the melt temperature; a fully mixed liquid is required.")
            for temperature in np.linspace(request.melt_temperature_k, request.final_temperature_k, request.cooling_points)[1:]:
                solve(float(temperature), "equilibrium_cooling", final=len(states) + 1 == total)
        event_results = []
        for index, event in enumerate(request.events):
            event_result = {"event_index": index, "start_temperature_k": states[-1]["temperature_k"]}
            if isinstance(event, ColdWork):
                event_result.update(state="recorded_only", equilibrium_state_index=None)
            else:
                state = solve(event.temperature_k, f"{event.kind}_equilibrium", final=len(states) + 1 == total)
                event_result.update(state="equilibrium_only", equilibrium_state_index=len(states) - 1)
                if event.kind == "anneal" and any(p["phase"] == "LIQUID" and p["fraction"] > 1e-5 for p in state["phases"]):
                    event_result["warning"] = "The anneal setpoint is in a liquid-containing equilibrium region."
            event_results.append(event_result)
        final = states[-1]
        mobility = folder / "source.ddb"
        transport = calculate_tracer(folder, db, final, active, request, progress) if include_transport else {"state": "pending"}
    notes = ["Only selected elements are included; no impurities, oxidation, evaporation, or composition loss.",
             "Initial state is fully annealed thermodynamic equilibrium at the specified initial temperature; no grain structure is inferred.",
             "Cooling rates, segregation, precipitation kinetics, martensite, grain evolution and stress are not predicted. Property references, if requested, are evaluated separately.",
             ("Metastable Fe–Fe₃C equilibrium permits liquid, ferrite, austenite and cementite. Graphite and other phase models are suspended."
              if steel else "All compatible Gibbs-energy phase models compete, including database metastable models; MatCalc phase priorities are not enforced."),
             "Ordered-model labels can also represent their linked disordered states; phase labels alone do not identify ordering or precipitates.",
             "Assessment applicability and experimental accuracy have not been verified."]
    if arc_melting:
        notes[2:2] = ["Arc melting is represented by complete mixing in a verified fully liquid equilibrium state.",
                      "Cooling assumes complete equilibrium at every sampled temperature, with unlimited redistribution in all phases."]
    if request.events:
        notes.append("Thermal events give independent equilibrium states at their setpoints. Hold time, quench medium, and cold work are recorded inputs without kinetics or deformation modeling.")
    if request.composition_mode == "bounds" and any(bound.minimum > bound.maximum * .5 for bound in request.additions):
        notes.append("The requested half-maximum nominal rule places one or more additions below the entered minimum; minima do not constrain this simulation.")
    return {"kind": "processing", "model": "Arc melting · equilibrium cooling" if arc_melting else "Heat treatment · equilibrium setpoints", "settings": settings,
            "composition": composition, "initial": initial, "melt": melt, "final": final, "states": states,
            "event_results": event_results,
            "kawin": transport, "assumptions": notes,
            "provenance": {**setup.provenance, "created_at": datetime.now(timezone.utc).isoformat(),
                           "mobility_source_sha256": checksum(mobility.read_bytes()) if mobility.exists() else None,
                           "versions": {name: version(name) for name in ("pycalphad", "kawin", "numpy", "scipy")},
                           "solver_warnings": list(dict.fromkeys(str(w.message) for w in caught)),
                           "solver_settings": {"pdens": 1000, "balance_tolerance": 1e-5, "cpu_workers": 1},
                           "total_seconds": monotonic() - started}}
