from importlib.resources import files

import pytest
from pydantic import ValidationError

from rutile3.data.fcc_strength import reference_comparison
from rutile3.domain.fcc_strength import FccStrengthRequest
from rutile3.properties.fcc_strength import calculate_fcc_strength


@pytest.fixture
def nicocr():
    example = files("rutile3.data").joinpath("fcc_strength_nicocr.json")
    return FccStrengthRequest.model_validate_json(example.read_bytes()).model_dump()


def calculate(payload):
    return calculate_fcc_strength(FccStrengthRequest.model_validate(payload))


def test_nicocr_table_1_prediction(nicocr):
    result = calculate(nicocr)
    assert result["state"] == "calculated"
    assert result["gaps"] == []
    # Yin et al. (2020), Table 1: 195 MPa at 300 K and 5e-4 s^-1.
    # The 1 MPa tolerance allows for rounding of reported inputs and output.
    # The experimental comparison is 69 ± 3 MPa resolved shear (Uzer et al.).
    assert result["solid_solution_increment_mpa"] == pytest.approx(195, abs=1)
    assert result["crss_mpa"] == pytest.approx(195 / 3.06, abs=1 / 3.06)
    assert result["intermediates"]["misfit_delta"] == pytest.approx(0.02063, abs=0.00001)
    assert result["intermediates"]["voigt_poisson_ratio"] == pytest.approx(0.268, abs=0.0005)
    assert result["sources"] == nicocr["sources"]
    assert result["inputs"]["pressure_basis"] == "Assumed standard ambient pressure"


def test_quinary_cocrfenipd_published_random_alloy_prediction():
    example = files("rutile3.data").joinpath("fcc_strength_cocrfenipd.json")
    result = calculate_fcc_strength(FccStrengthRequest.model_validate_json(example.read_bytes()))
    # Compare against the published *model* using the precision of Tables 1–2.
    # Ding et al.'s separate 135 µm-grain specimen yielded at 410 MPa.
    assert result["gaps"] == []
    assert result["intermediates"]["voigt_shear_gpa"] == pytest.approx(80.8)
    assert result["solid_solution_increment_mpa"] == pytest.approx(495, abs=1)
    record = FccStrengthRequest.model_validate_json(example.read_bytes())
    benchmark = reference_comparison(record, result)
    assert benchmark["calculated_minus_measured_mpa"] == pytest.approx(85, abs=1)
    other_rate = record.model_copy(update={"strain_rate_s": .002})
    assert reference_comparison(other_rate, calculate_fcc_strength(other_rate)) is None


@pytest.mark.parametrize("orientation", ["unknown", "unsupported"])
def test_texture_only_controls_tensile_conversion(nicocr, orientation):
    nicocr["applicability"]["random_polycrystal"] = orientation
    result = calculate(nicocr)
    assert result["state"] == "calculated"
    assert result["crss_mpa"] > 0
    assert result["solid_solution_increment_mpa"] is None
    assert [gap["code"] for gap in result["gaps"]] == ["random_polycrystal"]


@pytest.mark.parametrize(
    ("replacement", "code"),
    [
        ({"matrix_atomic_fractions": {"Ni": 0.4, "Co": 0.3, "Cr": 0.3}}, "composition_mismatch"),
        ({"temperature_k": 301}, "temperature_mismatch"),
        ({"misfit_volumes_angstrom3": {"Ni": -0.493, "Co": -0.497}}, "misfit_coverage"),
        ({"misfit_volumes_angstrom3": {"Ni": -0.493, "Co": -0.497, "Cr": 0.0}}, "misfit_closure"),
        ({"cubic_elastic_constants_gpa": {"c11": 150, "c12": 158, "c44": 142}}, "elastic_stability"),
        ({"cubic_elastic_constants_gpa": {"c11": 200, "c12": 158, "c44": 142}}, "anisotropy_range"),
        ({"strain_rate_s": 1e-15}, "thermal_regime"),
        ({"strain_rate_s": 1e5}, "strain_rate_range"),
    ],
)
def test_invalid_physical_inputs_return_structured_gaps(nicocr, replacement, code):
    result = calculate(nicocr | replacement)
    assert result["state"] == "unavailable"
    assert result["crss_mpa"] is None
    assert result["solid_solution_increment_mpa"] is None
    assert code in [gap["code"] for gap in result["gaps"]]


def test_condition_evidence_is_required(nicocr):
    nicocr["sources"]["lattice_parameter"]["kind"] = "assumed"
    nicocr["applicability"]["random_disordered_fcc"] = "unsupported"
    nicocr["applicability"]["well_separated_partials"] = "unknown"
    result = calculate(nicocr)
    assert result["state"] == "unavailable"
    assert {gap["code"] for gap in result["gaps"]} == {
        "lattice_parameter_source", "random_disordered_fcc", "well_separated_partials"
    }


def test_partial_matrix_and_nonfinite_misfit_fail_validation(nicocr):
    with pytest.raises(ValidationError, match="sum to one"):
        calculate(nicocr | {"matrix_atomic_fractions": {"Ni": 0.3}})
    nicocr["misfit_volumes_angstrom3"]["Ni"] = float("nan")
    with pytest.raises(ValidationError, match="finite number"):
        calculate(nicocr)


def test_zero_misfit_returns_zero_size_misfit_contribution(nicocr):
    # Numerical mechanism limit, using synthetic misfits.
    nicocr["misfit_volumes_angstrom3"] = dict.fromkeys(nicocr["matrix_atomic_fractions"], 0.0)
    result = calculate(nicocr)
    assert result["state"] == "calculated"
    assert result["crss_mpa"] == result["solid_solution_increment_mpa"] == 0.0


def test_reference_strain_rate_recovers_athermal_stress(nicocr):
    # Numerical limit of Eq. 3, independent of benchmark conditions.
    result = calculate(nicocr | {"strain_rate_s": 1e4})
    assert result["crss_mpa"] == result["intermediates"]["athermal_crss_mpa"]
    assert result["intermediates"]["thermal_stress_ratio"] == 1


def test_equal_misfit_partition_in_a_synthetic_quaternary(nicocr):
    # Partition one population into two labels with identical misfit; the
    # concentration-weighted variance is invariant. No elemental data transfer.
    reference = calculate(nicocr)
    for field in ("matrix_atomic_fractions", "parameter_atomic_fractions"):
        nicocr[field]["Ni"] /= 2
        nicocr[field]["Fe"] = nicocr[field]["Ni"]
    nicocr["misfit_volumes_angstrom3"]["Fe"] = nicocr["misfit_volumes_angstrom3"]["Ni"]
    assert calculate(nicocr)["crss_mpa"] == pytest.approx(reference["crss_mpa"], rel=1e-12)
