"""TDB parsing and pycalphad model inspection."""
from collections import defaultdict
from itertools import combinations
import re

from pycalphad import Database, Model, variables as v
from pycalphad.core.utils import filter_phases


def parse_tdb(raw):
    try:
        content = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = raw.decode("cp1252")
    return Database(content.replace("\r\n", "\n").replace("\r", "\n"))


def available_phases(db, components):
    comps = list(components) + (["VA"] if "VA" in db.elements else [])
    phases = sorted(filter_phases(db, comps))
    energetic = {p["phase_name"] for p in db._parameters.all() if p["parameter_type"] == "G"}
    return [p for p in phases if p in energetic], comps


def solver_models(db, components, phases):
    """Remove only exact copies of a linked model's disordered contribution.

    A partitioned ordered model already includes its disordered state. Some
    assessments additionally define an identical standalone phase. Letting both
    compete creates degenerate phase identities. Never infer equivalence by name
    or sampled energy: require matching constitutions and symbolic GM equality.
    """
    models = {p: Model(db, components, p) for p in phases}
    excluded = []
    for ordered in phases:
        hints = db.phases[ordered].model_hints
        base = hints.get("disordered_phase")
        if not base or hints.get("ordered_phase") != ordered or base == ordered:
            continue
        reference = Model(db, components, base)
        for name in list(models):
            if name == ordered or db.phases[name].model_hints.get("ordered_phase"):
                continue
            candidate = models[name]
            if candidate.constituents != reference.constituents or candidate.site_ratios != reference.site_ratios:
                continue
            rename = {sf: v.SiteFraction(base, sf.sublattice_index, sf.species)
                      for sf in candidate.site_fractions}
            if candidate.GM.xreplace(rename) == reference.GM:
                excluded.append({"phase": name, "represented_by": ordered, "disordered_model": base,
                                 "reason": "Exact symbolic duplicate of the linked disordered Gibbs-energy model"})
                del models[name]
    return models, excluded


def describe(raw):
    db = parse_tdb(raw)
    types, interactions = set(), {}
    elements = {element for element in db.elements if element != "VA" and re.fullmatch(r"[A-Z]{1,2}", element)}
    endmembers, gibbs_phases, mixed = defaultdict(set), set(), defaultdict(set)
    for parameter in db._parameters.all():
        family = parameter["parameter_type"]
        types.add(family)
        array = parameter["constituent_array"]
        phase = parameter["phase_name"]
        active = sorted({element for sublattice in array for species in sublattice
                         for element in species.constituents if element in elements})
        if len(active) > 1:
            system = "-".join(active)
            interactions.setdefault(system, {}).setdefault(family, set()).add(phase)
            if family in {"G", "L"}:
                mixed[system].add(phase)
        if family == "G" and phase in db.phases:
            gibbs_phases.add(phase)
            if len(active) == 1 and all(len(sl) == 1 and sl[0].name != "*" for sl in array):
                endmembers[phase].add(active[0])
    if not db.elements:
        raise ValueError("No elements were parsed.")
    families = {
        "thermodynamic": {"G"},
        "mobility": {"MQ", "MF", "DQ", "DF"},
        "volume": {"V0", "VA", "VK", "VC", "VS"},
    }
    return {
        "elements": sorted(db.elements - {"VA", "/-"}),
        "phases": sorted(db.phases),
        "phase_models": {name: {"site_ratios": list(phase.sublattices),
                                "constituents": [sorted(s.name for s in sub) for sub in phase.constituents],
                                "hints": phase.model_hints}
                         for name, phase in db.phases.items()},
        "parameter_types": sorted(types),
        "detected_interactions": {system: {family: sorted(phases) for family, phases in by_family.items()}
                                  for system, by_family in interactions.items()},
        "relationships": relationship_coverage(elements, gibbs_phases, mixed, endmembers),
        "capabilities": [name for name, parameters in families.items() if parameters.intersection(types)],
        "has_gibbs_energy": "G" in types,
    }


def relationship_coverage(elements, gibbs_phases, mixed, endmembers):
    """Index exact Gibbs terms and modeled sections without enumerating all subsets."""
    systems = {system: "parameters" for system, phases in mixed.items() if phases & gibbs_phases}
    for anchors in endmembers.values():
        ordered = sorted(anchors)
        for pair in combinations(ordered, 2):
            systems.setdefault("-".join(pair), "endmembers")
        if len(ordered) > 2:
            systems.setdefault("-".join(ordered), "extrapolated")
    if len(elements) == 2 and elements <= set().union(*endmembers.values()):
        systems.setdefault("-".join(sorted(elements)), "endmembers")
    return dict(sorted(systems.items()))


def check_models(raw, components):
    phases, active = available_phases(db := parse_tdb(raw), components)
    if not phases:
        raise ValueError("No compatible phases with Gibbs-energy data are available.")
    for phase in phases:
        Model(db, active, phase)
    return phases
