"""Analytical checks on the generic, parameter-scoped workflow models."""

from math import exp

import pytest

from rutile3.domain.strengthening import StrengtheningRequest, StrengtheningSum
from rutile3.domain.workflow import MartensiticTransformation
from rutile3.engines.phase_transformation import calculate_transformation
from rutile3.properties.estimates import aggregate_elasticity
from rutile3.services.phase_sets import martensitic_phase_set
from rutile3.services.strengthening import calculate_increment, sum_increments


@pytest.mark.parametrize(("parent", "nominal"), [("FCC_A1", {"FE": 99.5, "C": .5}), ("BCC_A2", {"TI": 90, "AL": 6, "V": 4})])
def test_athermal_transformation_uses_configured_parent_and_calibration(parent, nominal):
    composition = {key: value / 100 for key, value in nominal.items()}
    parameters = MartensiticTransformation(
        parent_phase=parent, product_label="Martensite", parent_label="Retained parent",
        martensite_start_k=600, coefficient_per_k=.007, solution_temperature_k=(1150, 1250),
        target_temperature_k=(290, 310), cooling_rate_k_s=(100, 600), pressure_pa=101325,
        composition_basis="atomic", composition_percent={key: (value, value) for key, value in nominal.items()},
        transformation_source="Synthetic test parameters", cooling_source="Synthetic imposed rate",
        applicability="Analytical check with a single parent and no partitioning",
    )
    equilibrium = {
        "settings": {"pressure_pa": 101325, "route": "heat_treatment",
                     "events": [{"kind": "anneal"}, {"kind": "quench", "medium": "water"}]},
        "composition": {"input_basis": "atomic", "nominal_percent": nominal},
        "event_results": [{"equilibrium_state_index": 0}, {"equilibrium_state_index": 1}],
        "states": [{"temperature_k": 1200, "phases": [{"phase": parent, "fraction": 1, "composition": composition}]},
                   {"temperature_k": 300, "phases": []}],
    }
    result = calculate_transformation(equilibrium, parameters, 400)
    assert result["phases"][0]["volume_fraction"] == pytest.approx(1 - exp(-.007 * 300), abs=1e-12)
    assert result["phases"][1]["composition"] == composition
    phase_set = martensitic_phase_set({
        "quench": result, "equilibrium_job": "parent", "provenance": {"source_sha256": "fixture"},
    }, "quench")
    assert phase_set["kind"] == "phase_set"
    assert phase_set["phase_state"] == "martensitic_transformation"
    assert phase_set["phase_fraction_basis"] == "volume"
    assert phase_set["equilibrium_job"] == "parent"
    product, retained = phase_set["phases"]
    assert product["fraction"] == result["phases"][0]["volume_fraction"]
    assert retained["fraction"] == result["phases"][1]["volume_fraction"]
    assert retained["instance_id"] != product["instance_id"]
    with pytest.raises(ValueError, match="cooling rate"):
        calculate_transformation(equilibrium, parameters, 99)


def test_single_phase_elasticity_and_strength_basis():
    assert aggregate_elasticity([{"elasticity": {"bulk_modulus_gpa": 100, "shear_modulus_gpa": 50}}])[
        "young_modulus_gpa"] == pytest.approx(900 * 50 / 350, abs=1e-10)
    scope = dict(phase="BCC_A2", condition="Fixture at room temperature", source="Fixture",
                 applicability="Analytical form only")
    grain = calculate_increment(StrengtheningRequest(parameters={
        **scope, "model": "grain_boundary", "hall_petch_mpa_sqrt_m": .12, "grain_size_m": 1e-4,
    }))["increment"]
    forest = calculate_increment(StrengtheningRequest(parameters={
        **scope, "model": "dislocations", "coefficient": .4, "shear_modulus_gpa": 50,
        "burgers_vector_m": 2e-10, "dislocation_density_m2": 1e14,
    }))["increment"]
    request = StrengtheningSum(**scope, taylor_factor=3, matrix_friction_crss_mpa=2, increments=[grain, forest])
    assert sum_increments(request)["value_mpa"] == pytest.approx(3 * (2 + 40) + 12, abs=1e-10)
    with pytest.raises(ValueError, match="same phase and material condition"):
        sum_increments(request.model_copy(update={"condition": "Different condition"}))
