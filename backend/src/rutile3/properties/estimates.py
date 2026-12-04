"""Reference-based, fully dense isotropic estimates, separate from equilibrium."""
from importlib.metadata import version
import math

import numpy as np


# Only named prototypes with a usable structural constraint are supported.
# This is reference screening, not a verified CALPHAD-to-DFT structure match.
PROTOTYPES = {"FCC_A1": 225, "BCC_A2": 229, "HCP_A3": 194,
              "AL2CU_C16": 140, "THETA_AL2CU": 140, "DIAMOND_A4": 227, "SI_DIAMOND_A4": 227,
              "L12": 221, "ANTIFLUORITE_C1": 225}
COMPOSITION_TOLERANCE = .02

# Phase descriptions in the pinned MatCalc assessments establish these constraints.
_AL_SOURCE = "87ec595f2caae189227ed11d5598c899b436b866ccfefea91304ca57188817c4"
_FE_SOURCE = "aa02077eac3f602dd7479cbeafb09b450e282716752b3ae2b1fc3a57d9c64865"
_NI_SOURCE = "84ba813156e1f7d8bde495d74420319afec03572b981f6b56103807f305313ab"
_SOURCE_PROTOTYPES = {
    (_AL_SOURCE, "FCCAL"): "FCC_A1",
    (_AL_SOURCE, "MG2SI_B"): "ANTIFLUORITE_C1",
    (_FE_SOURCE, "H_BCC"): "BCC_A2",
    (_FE_SOURCE, "GAMMA_PRIME"): "L12",
    (_NI_SOURCE, "GAMMA_PRIME"): "L12",
}


def positive(value):
    return isinstance(value, (int, float)) and math.isfinite(value) and value > 0


def reference_prototype(phase, source_sha256=None):
    name = phase["phase"]
    prototype = _SOURCE_PROTOTYPES.get((source_sha256, name), name)
    surrogate = False
    if prototype not in PROTOTYPES and phase.get("linked_disordered_phase") in PROTOTYPES:
        prototype = phase["linked_disordered_phase"]
        surrogate = True
    return prototype, surrogate


def reference_options(phase, documents, *, source_sha256=None, require_density=True):
    prototype, surrogate = reference_prototype(phase, source_sha256)
    number = PROTOTYPES.get(prototype)
    if number is None:
        return [], "No supported crystal-prototype constraint for this phase model."
    matches = []
    reason = rejection = "No nondeprecated composition- and structure-compatible reference found."
    for document in documents:
        if document.get("deprecated"):
            rejection = "The reference is deprecated."
            continue
        if (document.get("symmetry") or {}).get("number") != number:
            rejection = f"The reference does not match the required space group ({number})."
            continue
        amounts = document.get("composition") or {}
        total = sum(amounts.values())
        density = document.get("density")
        if total <= 0 or (require_density and not positive(density)):
            rejection = "The reference lacks usable composition or density data."
            continue
        composition = {e.upper(): value / total for e, value in amounts.items() if value > 0}
        if composition.keys() - phase["composition"].keys():
            rejection = "The reference contains elements absent from the solved phase."
            continue
        difference = max(abs(composition.get(e, 0) - phase["composition"].get(e, 0))
                         for e in composition.keys() | phase["composition"].keys())
        if difference > COMPOSITION_TOLERANCE:
            rejection = (f"Reference composition differs by {100 * difference:.2f} atomic percentage points "
                         f"(limit {100 * COMPOSITION_TOLERANCE:g}).")
            continue
        matches.append({"material_id": document["material_id"], "formula": document.get("formula_pretty"),
                        "density_g_cm3": density if positive(density) else None, "composition_mole_fraction": composition,
                        "space_group": document["symmetry"], "composition_max_difference": difference,
                        "energy_above_hull_ev_atom": document.get("energy_above_hull"),
                        "prototype": prototype, "disordered_reference_surrogate": surrogate,
                        "url": f"https://materialsproject.org/materials/{document['material_id']}"})
    matches.sort(key=lambda item: (item["composition_max_difference"],
                                   item["energy_above_hull_ev_atom"] if item["energy_above_hull_ev_atom"] is not None else math.inf,
                                   item["material_id"]))
    return matches, rejection if len(documents) == 1 and not matches else reason


def translated_reference(phase, identity):
    """Check transfer to one equilibrium composition using the selected identity."""
    from pymatgen.core import Composition

    candidate = identity["candidate"]
    composition = {element.upper(): amount for element, amount in
                   Composition(candidate["formula"]).fractional_composition.get_el_amt_dict().items()}
    actual = phase["composition"]
    difference = max(abs(composition.get(element, 0) - actual.get(element, 0))
                     for element in composition.keys() | actual.keys())
    applicability = {"composition_max_difference": difference,
                     "composition_tolerance": COMPOSITION_TOLERANCE}
    if composition.keys() - actual.keys() or difference > COMPOSITION_TOLERANCE:
        return None, {**applicability, "reason": "Equilibrium composition is outside the nominal reference tolerance."}
    if phase.get("linked_disordered_phase"):
        return None, {**applicability, "reason": "Equilibrium ordering state is unresolved for this linked model."}

    material_id = candidate["mp_id"]
    density = candidate["density_g_per_cm3"]
    return {"material_id": material_id, "formula": candidate["formula"],
            "composition_mole_fraction": composition, "composition_max_difference": difference,
            "density_g_cm3": density if positive(density) else None,
            "density_source": "Materials Project translation snapshot",
            "space_group": {"number": candidate["spacegroup_number"], "symbol": candidate["spacegroup"]},
            "energy_above_hull_ev_atom": candidate["energy_above_hull_eV_per_atom"],
            "url": f"https://materialsproject.org/materials/{material_id}"}, applicability


def elastic_reference(document):
    if not document:
        return None, "Elasticity data is missing."
    if document.get("deprecated"):
        return None, "Elasticity record is deprecated."
    tensor = document.get("elastic_tensor") or {}
    try:
        tensor_field = "raw" if tensor.get("raw") is not None else "ieee_format"
        matrix = np.asarray(tensor.get(tensor_field), dtype=float)
        if matrix.shape != (6, 6) or not np.isfinite(matrix).all():
            raise ValueError()
        if not np.allclose(matrix, matrix.T, atol=1, rtol=.01):
            raise ValueError()
        matrix = (matrix + matrix.T) / 2
        if np.linalg.eigvalsh(matrix).min() <= 0:
            return None, "Elastic tensor is not positive definite."
        bulk = (document.get("bulk_modulus") or {}).get("vrh")
        shear = (document.get("shear_modulus") or {}).get("vrh")
        if any(value is not None and not positive(value) for value in (bulk, shear)):
            return None, "Bulk or shear modulus is invalid or nonpositive."
        provenance = {"validated_tensor_field": tensor_field, "moduli_source": "Materials Project reported Hill moduli"}
        if bulk is None or shear is None:
            from pymatgen.core.elasticity.elastic import ElasticTensor

            stiffness = ElasticTensor.from_voigt(matrix)
            bulk, shear = float(stiffness.k_vrh), float(stiffness.g_vrh)
            provenance.update(moduli_source="Hill moduli derived from the Materials Project stiffness tensor",
                              pymatgen_version=version("pymatgen"))
        if not positive(bulk) or not positive(shear):
            return None, "Bulk or shear modulus is invalid or nonpositive."
    except (ValueError, TypeError, AttributeError, np.linalg.LinAlgError):
        return None, "Elastic tensor or moduli are missing or invalid."
    return {"bulk_modulus_gpa": bulk, "shear_modulus_gpa": shear,
            "young_modulus_gpa": 9 * bulk * shear / (3 * bulk + shear),
            "stiffness_tensor_gpa": matrix.tolist(), **provenance}, None


def aggregate_elasticity(phases):
    if len(phases) == 1:
        phases = [{**phases[0], "volume_fraction": 1}]
    if not phases or not all(row.get("elasticity") and row.get("volume_fraction") is not None for row in phases):
        return {"state": "unavailable", "young_modulus_gpa": None,
                "reason": "Applicable elastic constants and phase volume fractions are required."}
    kv = sum(row["volume_fraction"] * row["elasticity"]["bulk_modulus_gpa"] for row in phases)
    gv = sum(row["volume_fraction"] * row["elasticity"]["shear_modulus_gpa"] for row in phases)
    kr = 1 / sum(row["volume_fraction"] / row["elasticity"]["bulk_modulus_gpa"] for row in phases)
    gr = 1 / sum(row["volume_fraction"] / row["elasticity"]["shear_modulus_gpa"] for row in phases)
    kh, gh = (kv + kr) / 2, (gv + gr) / 2
    return {"state": "estimated", "young_modulus_gpa": 9 * kh * gh / (3 * kh + gh),
            "voigt_young_gpa": 9 * kv * gv / (3 * kv + gv),
            "reuss_young_gpa": 9 * kr * gr / (3 * kr + gr),
            "hill_bulk_gpa": kh, "hill_shear_gpa": gh,
            "poisson_ratio": (3 * kh - 2 * gh) / (2 * (3 * kh + gh))}


def aggregate(phases, masses, *, include_elasticity=True):
    rows = []
    for phase in phases:
        row = dict(phase)
        reference = phase.get("reference")
        density_model = phase.get("density_model") or {}
        if density_model.get("state") != "estimated":
            density_model = phase.get("crystal_density_model") or density_model
        if density_model.get("state") == "estimated":
            actual_mass = sum(masses[e] * x for e, x in phase["composition"].items())
            row["reference_molar_volume_cm3_mol_atoms"] = actual_mass / density_model["value_g_cm3"]
            row["phase_molar_mass_g_mol_atoms"] = actual_mass
            row["density_source"] = density_model.get("source", "MatCalc DP")
        elif reference and positive(reference.get("density_g_cm3")):
            # Use the candidate's chemistry for its reference molar volume,
            # then apply that atomic molar volume to the CALPHAD phase.
            ref_mass = sum(masses[e] * x for e, x in reference["composition_mole_fraction"].items())
            actual_mass = sum(masses[e] * x for e, x in phase["composition"].items())
            row["reference_molar_volume_cm3_mol_atoms"] = ref_mass / reference["density_g_cm3"]
            row["phase_molar_mass_g_mol_atoms"] = actual_mass
            row["density_source"] = reference.get("density_source", "Materials Project")
        rows.append(row)
    complete_density = all(row.get("reference_molar_volume_cm3_mol_atoms") for row in rows) and bool(rows)
    density = {"state": "unavailable", "value_g_cm3": None,
               "reason": "Density references are required for every phase; missing phases are not renormalized away."}
    modulus = {"state": "unavailable", "young_modulus_gpa": None,
               "reason": "Valid density and elasticity references are required for every phase."}
    if complete_density:
        volume = sum(row["fraction"] * row["reference_molar_volume_cm3_mol_atoms"] for row in rows)
        mass = sum(row["fraction"] * row["phase_molar_mass_g_mol_atoms"] for row in rows)
        density = {"state": "estimated", "value_g_cm3": mass / volume,
                   "source": " + ".join(sorted({row["density_source"] for row in rows})),
                   "method": "Total phase mass / total phase volume using phase-specific atomic molar volumes"}
        for row in rows:
            row["volume_fraction"] = row["fraction"] * row["reference_molar_volume_cm3_mol_atoms"] / volume
        if include_elasticity and all(row.get("elasticity") for row in rows):
            modulus = aggregate_elasticity(rows)
    return {"density": density, "modulus": modulus, "phases": rows,
            "density_coverage_mole_fraction": sum(p["fraction"] for p in rows if p.get("reference_molar_volume_cm3_mol_atoms")),
            "elasticity_coverage_mole_fraction": sum(p["fraction"] for p in rows if p.get("elasticity")),
            "method": "Reference atomic molar volumes; volume-weighted Voigt–Reuss–Hill bulk/shear moduli; E=9KG/(3K+G).",
            "assumptions": ["MatCalc DP values are computed source-parameter estimates. Materials Project values are computed crystal references.",
                            "The MatCalc translation identifies nominal crystal references. Medium-confidence attributions are recommendations. Provisional prototype screening uses composition and space group alone.",
                            "Up to 0.02 absolute atomic-fraction mismatch is allowed; dilute solutions may use pure-element references.",
                            "Linked disordered references assume a surrogate structure without resolving ordering.",
                            "Materials Project reference volumes and elastic constants, where used, are not corrected to processing temperature or pressure; MatCalc DP density uses its explicit temperature formulas.",
                            "Fully dense, isotropic aggregate with random texture; porosity and microstructural defects are excluded."]}
