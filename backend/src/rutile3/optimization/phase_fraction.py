"""Adaptive composition search using the processing equilibrium solver."""
from math import isfinite
from time import monotonic
import warnings

from rutile3.data.aluminum_phase_properties import attach_aluminum_phase_reference
from rutile3.domain.workflow import WorkflowOptimization
from rutile3.engines.physical_density import PhysicalDensity
from rutile3.engines.processing import calculate_processing, prepare_processing
from rutile3.properties.estimates import aggregate, reference_prototype
from rutile3.properties.phase_registry import resolved_disordered_parent
from rutile3.services.physical_properties import phase_density_model


def disordered_fcc_fraction(final, source_hash):
    def confirmed(phase):
        evidence = phase["substitutional_disorder"]
        prototype, linked = reference_prototype(phase, source_hash)
        return prototype == "FCC_A1" and evidence["state"] == "disordered" and (
            not linked or resolved_disordered_parent(phase) == "FCC_A1")

    return sum(phase["fraction"] for phase in final["phases"] if confirmed(phase))


def equilibrium_density(state, setup, source, masses, pressure):
    temperature = state["temperature_k"]
    source_hash = setup.provenance["source_sha256"]
    rows = []
    for phase in state["phases"]:
        row = dict(phase)
        if source is not None:
            row["density_model"] = phase_density_model(source, phase, setup.db, temperature,
                                                       assessment_sha256=source_hash)
        if (row.get("density_model") or {}).get("state") != "estimated":
            attach_aluminum_phase_reference(row, masses, source_hash, temperature, pressure)
        rows.append(row)
    density = aggregate(rows, masses, include_elasticity=False)["density"]
    if density["state"] != "estimated":
        missing = [row["label"] for row in rows if not any(
            (row.get(model) or {}).get("state") == "estimated" for model in ("density_model", "crystal_density_model"))]
        density["reason"] = "Density model unavailable for " + ", ".join(missing) + "."
    return density


def refinement_interval(candidates, ranked):
    """Bisect intervals next to the best or comparably ranked local optima."""
    rows = sorted(candidates, key=lambda row: row["amount_percent"])
    scores = {row["amount_percent"]: row["score"] for row in ranked}
    best_score = min(scores.values(), default=None)
    anchors = []
    if best_score is not None:
        near = max(1e-12, .05 * (max(scores.values()) - best_score))
        for i, row in enumerate(rows):
            amount = row["amount_percent"]
            if amount not in scores or scores[amount] > best_score + near:
                continue
            neighbors = [scores.get(rows[j]["amount_percent"], float("inf"))
                         for j in (i - 1, i + 1) if 0 <= j < len(rows)]
            if amount == ranked[0]["amount_percent"] or (
                    all(scores[amount] <= neighbor for neighbor in neighbors)
                    and any(scores[amount] < neighbor for neighbor in neighbors)):
                anchors.append(i)
    else:
        # Without a ranked point, probe both sides of the closest known compositions to the limit.
        def constraint(row):
            return row.get("constraint_mole_fraction", row.get("disordered_fcc_mole_fraction"))

        fractions = [constraint(row) for row in rows if constraint(row) is not None]
        if fractions:
            highest = max(fractions)
            anchors = [i for i, row in enumerate(rows) if constraint(row) == highest]
    intervals = {i for anchor in anchors for i in (anchor - 1, anchor) if 0 <= i < len(rows) - 1}
    if not intervals:
        intervals = range(len(rows) - 1)
    amounts = [row["amount_percent"] for row in rows]
    index = max(intervals, key=lambda i: (amounts[i + 1] - amounts[i], -i))
    return amounts[index], amounts[index + 1]


def search_phase_fraction(folder, settings, progress):
    started = monotonic()
    search = WorkflowOptimization.model_validate(settings)
    processing = search.processing.model_dump(mode="json")
    density_objective = search.objective == "density"
    fcc_threshold = search.minimum_disordered_fcc_mole_percent
    threshold = search.minimum_phase_mole_percent if search.minimum_phase else fcc_threshold
    with warnings.catch_warnings(record=True) as caught:
        setup = prepare_processing(folder, search.processing)
    phases = setup.provenance["phases_considered"]
    if not density_objective and search.phase not in phases:
        raise ValueError(f"{search.phase} is not an active phase model. Choose from: " + ", ".join(phases))
    if search.minimum_phase and search.minimum_phase not in phases:
        raise ValueError(f"{search.minimum_phase} is not an active constraint phase model.")
    physical_path = folder / "physical-source.pdb"
    source = PhysicalDensity(physical_path.read_bytes()) if density_objective and physical_path.is_file() else None
    masses = {}
    if density_objective:
        masses = {element: float(setup.db.refstates[element]["mass"]) for element in search.processing.nominal_percent()}
        if any(not isfinite(mass) or mass <= 0 for mass in masses.values()):
            raise ValueError("The assessment needs positive atomic masses for the density objective.")
    seed = search.processing.nominal_percent()[search.element]
    spacing = (search.maximum - search.minimum) / (search.points - 1)
    grid = [search.minimum + index * spacing for index in range(search.points - 1)] + [search.maximum]
    total = search.points + search.refinement_points
    candidates = []
    ranked = []
    best_states = []
    provenance = setup.provenance
    assumptions = []
    solver_warnings = {str(warning.message) for warning in caught}
    target = search.target_mole_percent / 100

    def publish(active=None, region=None, stage="finished"):
        count = len(candidates)
        progress({"stage": "optimization", "completed_steps": count, "total_steps": total,
                  "step_unit": "candidates", "percent": 100 * count / total,
                  "message": f"Equilibrium search · {count} / {total} candidates",
                  "optimization_preview": {"settings": settings, "active_amount_percent": active,
                    "region_percent": region, "sampling_stage": stage,
                    "best_amount_percent": ranked[0]["amount_percent"] if ranked else None,
                    "candidates": [{key: row[key] for key in (
                        "amount_percent", "objective_value", "elapsed_seconds", "state", "feasible",
                        "disordered_fcc_mole_fraction", "constraint_mole_fraction", "reason") if key in row} for row in candidates]}})

    for index in range(total):
        if index < search.points:
            amount = grid[index]
            region = [max(search.minimum, amount - spacing / 2), min(search.maximum, amount + spacing / 2)]
            stage = "grid"
        else:
            region = refinement_interval(candidates, ranked)
            amount = sum(region) / 2
            if not region[0] < amount < region[1]:
                break
            stage = "refinement"
        publish(amount, region, stage)
        additions = [{**row, "minimum": amount, "maximum": amount} if row["element"] == search.element else row
                     for row in processing["additions"]]
        candidate = {"amount_percent": amount, "additions": additions, "sampling_stage": stage,
                     "region_percent": region, "objective_value": None, "feasible": None}
        try:
            result = calculate_processing(folder, {**processing, "additions": additions}, include_transport=False,
                                          include_ordering_evidence=density_objective or fcc_threshold is not None, prepared=setup)
        except ValueError as exc:
            candidate.update(state="unavailable", reason=str(exc))
        else:
            provenance = result["provenance"]
            solver_warnings.update(provenance["solver_warnings"])
            assumptions = result["assumptions"]
            final = result["final"]
            fcc = disordered_fcc_fraction(final, provenance["source_sha256"]) if fcc_threshold is not None else None
            fraction = (sum(phase["fraction"] for phase in final["phases"] if phase["phase"] == search.minimum_phase)
                        if search.minimum_phase else fcc)
            feasible = threshold is None or 100 * fraction >= threshold
            candidate.update(disordered_fcc_mole_fraction=fcc, constraint_mole_fraction=fraction,
                             feasible=feasible, composition=result["composition"], final=final)
            if density_objective:
                density = equilibrium_density(final, setup, source, masses, search.processing.pressure_pa)
                candidate["density"] = density
                value = density["value_g_cm3"]
                if value is None:
                    candidate["reason"] = density["reason"]
            else:
                value = sum(phase["fraction"] for phase in final["phases"] if phase["phase"] == search.phase)
                candidate["phase_mole_fraction"] = value
            candidate.update(state="unavailable" if value is None else "evaluated", objective_value=value)
            if value is not None and feasible:
                candidate["score"] = abs(value - target) if search.goal == "target" else (
                    -value if search.goal == "maximize" else value)
                ranked.append(candidate)
                ranked.sort(key=lambda row: (round(row["score"], 12), abs(row["amount_percent"] - seed), row["amount_percent"]))
        candidate["elapsed_seconds"] = monotonic() - started
        candidates.append(candidate)

    publish()
    best = ranked[0] if ranked else None
    if best and density_objective:
        history = calculate_processing(folder, {**processing, "additions": best["additions"]}, include_transport=False,
                                       include_ordering_history=True, prepared=setup)
        for state in history["states"]:
            best_states.append({"stage": state["stage"], "temperature_k": state["temperature_k"],
                                "density": equilibrium_density(state, setup, source, masses, search.processing.pressure_pa)})
    missing = any(row["state"] == "unavailable" and row["feasible"] is not False for row in candidates)
    return {"kind": "workflow_optimization", "state": ("partial" if missing else "completed") if best else "unavailable",
            "settings": settings, "best": best, "candidates": candidates, "density_schedule": best_states,
            "assumptions": ["Even initial sampling over one addition, then bisection around the best and nearby local optima.",
                            "Scores rounded to 12 decimal places are ranked first, then proximity to the seed, then lower amount.",
                            "The objective and limit use the final equilibrium at the connected schedule and pressure.",
                            *assumptions],
            "provenance": {**provenance, "solver_warnings": sorted(solver_warnings), "total_seconds": monotonic() - started}}
