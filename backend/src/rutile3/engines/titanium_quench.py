"""Fast-quench martensite example for nominal wrought Ti–6Al–4V."""

from math import isclose

from rutile3.engines.phase_transformation import koistinen_marburger


MARTENSITE_START_K = 848.15
KM_COEFFICIENT_PER_K = 0.005
SOLUTION_TEMPERATURE_K = 1323.15
ROOM_TEMPERATURE_K = 298.15
MODEL_SOURCE = "https://doi.org/10.3390/met8080633"
COOLING_SOURCE = "https://doi.org/10.1016/S0921-5093(97)00802-2"
REFERENCE_SOURCE = "https://doi.org/10.1155/2016/7278267"


def temperature_matches(actual, expected):
    return isclose(actual, expected, rel_tol=0, abs_tol=1e-6)


def quench_inputs(equilibrium):
    settings = equilibrium["settings"]
    composition = equilibrium["composition"]
    if (settings["family"] != "TI" or composition["input_basis"] != "mass"
            or composition["nominal_percent"] != {"TI": 90, "AL": 6, "V": 4}):
        raise ValueError("Use the nominal Grade 5 composition: Ti–6 wt% Al–4 wt% V.")
    if not isclose(settings["pressure_pa"], 101325, rel_tol=0, abs_tol=1):
        raise ValueError("The Grade 5 quench example is scoped to atmospheric pressure.")
    events = settings["events"]
    if settings["route"] != "heat_treatment" or [event["kind"] for event in events] != ["anneal", "quench"]:
        raise ValueError("Connect a heat-treatment schedule with a 1050 °C anneal followed by one quench.")
    before, after = (equilibrium["states"][row["equilibrium_state_index"]] for row in equilibrium["event_results"])
    if not temperature_matches(before["temperature_k"], SOLUTION_TEMPERATURE_K):
        raise ValueError("The Grade 5 quench example requires a 1050 °C solutionizing setpoint.")
    if not ROOM_TEMPERATURE_K <= after["temperature_k"] <= MARTENSITE_START_K:
        raise ValueError("Use a quench target between 25 and 575 °C for this example.")
    phases = before["phases"]
    if len(phases) != 1 or phases[0].get("substitutional_disorder", {}).get("state") != "disordered":
        raise ValueError("The solutionizing calculation must verify a single disordered β phase. Rerun equilibrium if needed.")
    beta = phases[0]
    if (beta.get("linked_disordered_phase", beta["phase"]) != "BCC_A2"
            or not isclose(beta["fraction"], 1, rel_tol=0, abs_tol=1e-6)):
        raise ValueError("The solutionizing calculation did not return single-phase β (BCC_A2).")
    return before, after, beta


def calculate_titanium_quench(equilibrium, cooling_rate_k_s):
    before, after, beta = quench_inputs(equilibrium)
    # Ti–6Al–4V Koistinen–Marburger form, Eq. 19 and Sec. 4.1 of the model source.
    # In the fast-quench branch the entire parent β phase is available to transform.
    martensite = koistinen_marburger(after["temperature_k"], MARTENSITE_START_K, KM_COEFFICIENT_PER_K)
    result = {
        "model": "ti64_fast_quench_koistinen_marburger_v1",
        "solution_state": before,
        "target_equilibrium": after,
        "temperature_k": after["temperature_k"],
        "pressure_pa": equilibrium["settings"]["pressure_pa"],
        "phase_fraction_basis": "volume",
        "composition_basis": "mole_fraction",
        "cooling_rate_k_s": cooling_rate_k_s,
        "cooling_rate_origin": "imposed",
        "medium": equilibrium["settings"]["events"][-1]["medium"],
        "martensite_start_k": MARTENSITE_START_K,
        "coefficient_per_k": KM_COEFFICIENT_PER_K,
        "phases": [
            {"phase": "Alpha-prime martensite", "structure": "HCP", "volume_fraction": martensite,
             "composition": beta["composition"]},
            {"phase": "Retained beta", "structure": "BCC", "volume_fraction": 1 - martensite,
             "composition": beta["composition"]},
        ],
        "sources": {"transformation": MODEL_SOURCE, "fast_cooling_regime": COOLING_SOURCE},
        "assumptions": [
            "The imposed rate selects the fast-quench regime. The medium is recorded and does not determine the cooling rate.",
            "Single-phase β transforms without solute partitioning. α′ and retained β inherit the parent composition.",
            "The alloy input uses nominal Al and V. The model does not resolve retained β below experimental detection, heat transfer, lath size, residual stress, or competing transformations.",
        ],
        "mechanical": {"state": "unavailable", "reason": "Predicting strength or hardness requires an α′ lath-scale microstructure and a condition-matched mechanical calibration."},
    }
    if result["medium"] == "water" and temperature_matches(result["temperature_k"], ROOM_TEMPERATURE_K):
        result["reference"] = {
            "origin": "measured", "source": REFERENCE_SOURCE,
            "condition": "Fan et al., 0.7 mm Grade 5 sheet water-quenched from 1050 °C (1050Q)",
            "microstructure": "Acicular α′ martensite observed. Retained β was not quantified for this comparison.",
            "proof_stress_mpa": 1114,
            "elongation_percent": 7.8,
            "hardness_hv02_approx": round(362 * 1.1558),
            "hardness_method": "HV0.2, 15 s; reconstructed from the reported increase over 362 HV.",
        }
    return result
