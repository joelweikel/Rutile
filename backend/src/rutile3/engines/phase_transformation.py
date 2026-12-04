"""Athermal martensitic transformation of a single-phase parent."""

from math import expm1, isclose


class CompositionOutsideCalibration(ValueError):
    """The supplied composition is outside the transformation model's scope."""


def koistinen_marburger(temperature_k, start_k, coefficient_per_k):
    return -expm1(-coefficient_per_k * max(0, start_k - temperature_k))


def transformation_inputs(equilibrium, parameters, rate):
    settings = equilibrium["settings"]
    composition = equilibrium["composition"]
    events = settings["events"]

    def within(value, bounds):
        low, high = bounds
        return low - 1e-7 <= value <= high + 1e-7

    nominal = composition["nominal_percent"]
    if (composition["input_basis"] != parameters.composition_basis
            or nominal.keys() != parameters.composition_percent.keys()
            or not all(within(value, parameters.composition_percent[element]) for element, value in nominal.items())):
        raise CompositionOutsideCalibration("The nominal composition or basis falls outside the transformation calibration.")
    if not isclose(settings["pressure_pa"], parameters.pressure_pa, abs_tol=1, rel_tol=0):
        raise ValueError("The pressure falls outside the transformation calibration.")
    if not within(rate, parameters.cooling_rate_k_s):
        raise ValueError("The imposed cooling rate falls outside the transformation calibration.")
    if settings["route"] != "heat_treatment" or [event["kind"] for event in events] != ["anneal", "quench"]:
        raise ValueError("Connect a heat-treatment schedule with a solution anneal and one quench.")
    before, after = (equilibrium["states"][row["equilibrium_state_index"]] for row in equilibrium["event_results"])
    if not within(before["temperature_k"], parameters.solution_temperature_k):
        raise ValueError("The solution temperature falls outside the transformation calibration.")
    if not within(after["temperature_k"], parameters.target_temperature_k):
        raise ValueError("The quench target falls outside the transformation calibration.")
    phases = before["phases"]
    if len(phases) != 1 or not isclose(phases[0]["fraction"], 1, abs_tol=1e-6, rel_tol=0):
        raise ValueError("The solution condition must have a single fully available parent phase.")
    parent = phases[0]
    if parent["phase"] == "LIQUID":
        raise ValueError("The transformation requires a solid parent phase at the anneal setpoint.")
    verified_disordered = (parent.get("substitutional_disorder") or {}).get("state") == "disordered"
    model = parent.get("linked_disordered_phase", parent["phase"]) if verified_disordered else parent["phase"]
    if model != parameters.parent_phase or (parameters.require_disordered_parent and not verified_disordered):
        raise ValueError("The solution condition does not verify the configured parent phase and ordering state.")
    return before, after, parent


def calculate_transformation(equilibrium, parameters, rate):
    before, after, parent = transformation_inputs(equilibrium, parameters, rate)
    temperature = after["temperature_k"]
    fraction = koistinen_marburger(temperature, parameters.martensite_start_k, parameters.coefficient_per_k)
    medium = equilibrium["settings"]["events"][-1]["medium"]
    reference = parameters.reference
    nominal = equilibrium["composition"]["nominal_percent"]
    matched_reference = (reference and reference.medium == medium and nominal == reference.composition_percent
                         and isclose(before["temperature_k"], reference.solution_temperature_k, abs_tol=1e-6)
                         and isclose(temperature, reference.target_temperature_k, abs_tol=1e-6))
    return {
        "model": parameters.model, "solution_state": before, "target_equilibrium": after,
        "temperature_k": temperature, "pressure_pa": equilibrium["settings"]["pressure_pa"],
        "phase_fraction_basis": "volume", "composition_basis": "mole_fraction",
        "cooling_rate_k_s": rate, "cooling_rate_origin": "imposed",
        "medium": medium,
        "martensite_start_k": parameters.martensite_start_k, "coefficient_per_k": parameters.coefficient_per_k,
        "phases": [{"phase": name, "volume_fraction": amount, "composition": parent["composition"]}
                   for name, amount in ((parameters.product_label, fraction), (parameters.parent_label, 1 - fraction))],
        "sources": {"transformation": parameters.transformation_source, "fast_cooling_regime": parameters.cooling_source},
        "assumptions": [
            parameters.applicability,
            "The imposed cooling rate selects the modeled regime. The medium does not determine the rate.",
            "The single parent transforms without solute partitioning. Heat transfer, competing transformations and feature size are unresolved.",
        ],
        "mechanical": {"state": "unavailable",
                       "reason": "Mechanical prediction requires a resolved deformation microstructure and applicable calibration."},
        **({"reference": reference.model_dump(mode="json")} if matched_reference else {}),
    }
