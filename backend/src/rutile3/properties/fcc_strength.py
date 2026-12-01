"""Random-alloy FCC matrix strengthening from Yin et al. (2020), Eqs. 2–3."""

from math import fsum, isclose, isfinite, log, sqrt

from rutile3.domain.fcc_strength import FccStrengthRequest


BOLTZMANN_J_PER_K = 1.380649e-23
REFERENCE_STRAIN_RATE_S = 1e4
TAYLOR_FACTOR = 3.06
LINE_TENSION_FACTOR = 0.125
# Varvenne et al. (2016), §3.2, give 0.3–0.6 as the overlap of the
# low- and high-stress approximations. Use Yin's Eq. 3 only down to 0.3.
MIN_STRESS_RATIO = 0.3
# Nag et al. (2020) compared Voigt and anisotropic calculations over this range.
MIN_ZENER_ANISOTROPY = 0.5
MAX_ZENER_ANISOTROPY = 4.0
MISFIT_CLOSURE_TOLERANCE_ANGSTROM3 = 5e-4

MODEL = {
    "id": "yin-2020-fcc-solid-solution",
    "reference": "https://doi.org/10.1038/s41467-020-16083-1",
    "equations": "2–3",
    "thermal_regime_reference": "https://doi.org/10.1016/j.actamat.2016.07.040",
    "anisotropy_reference": "https://doi.org/10.1088/1361-651X/ab60e0",
    "reference_strain_rate_s": REFERENCE_STRAIN_RATE_S,
    "line_tension_factor": LINE_TENSION_FACTOR,
    "random_polycrystal_taylor_factor": TAYLOR_FACTOR,
    "minimum_stress_ratio": MIN_STRESS_RATIO,
    "zener_anisotropy_range": [MIN_ZENER_ANISOTROPY, MAX_ZENER_ANISOTROPY],
}


def _gap(code: str, message: str) -> dict:
    return {"code": code, "message": message}


def _input_gaps(request: FccStrengthRequest) -> list[dict]:
    matrix = request.matrix_atomic_fractions
    parameters = request.parameter_atomic_fractions
    gaps = []
    if matrix.keys() != parameters.keys() or any(
        not isclose(fraction, parameters[element], abs_tol=1e-8, rel_tol=0)
        for element, fraction in matrix.items()
    ):
        gaps.append(_gap("composition_mismatch", "Material parameters must represent the actual matrix chemistry."))
    if request.temperature_k != request.parameter_temperature_k:
        gaps.append(_gap("temperature_mismatch", "Material parameters must represent the test temperature."))
    if matrix.keys() != request.misfit_volumes_angstrom3.keys():
        gaps.append(_gap("misfit_coverage", "Supply one misfit volume for each matrix element."))
    if request.applicability.random_disordered_fcc != "supported":
        gaps.append(_gap("random_disordered_fcc", "The model requires evidence of a random, disordered FCC matrix."))
    if request.applicability.well_separated_partials != "supported":
        gaps.append(_gap("well_separated_partials", "The model requires evidence of well-separated partial dislocations."))
    for field in ("matrix", "misfit_volumes", "lattice_parameter", "elastic_constants"):
        if getattr(request.sources, field).kind == "assumed":
            gaps.append(_gap(f"{field}_source", f"Provide condition-matched evidence for {field.replace('_', ' ')}."))
    if request.sources.applicability.kind == "assumed":
        gaps.append(_gap("applicability_source", "Provide evidence for the matrix structure and partial separation."))
    if request.strain_rate_s > REFERENCE_STRAIN_RATE_S:
        gaps.append(_gap("strain_rate_range", "The strain rate exceeds the model's reference strain rate."))
    return gaps


def _evaluate(request: FccStrengthRequest, result: dict) -> None:
    gaps = result["gaps"]
    fractions = request.matrix_atomic_fractions
    volumes = request.misfit_volumes_angstrom3
    mean_misfit = fsum(fraction * volumes[element] for element, fraction in fractions.items())
    # Misfits are relative to the same matrix, so the concentration-weighted
    # mean is zero to within rounding (half the last digit of 0.001 Å³ inputs).
    if abs(mean_misfit) > MISFIT_CLOSURE_TOLERANCE_ANGSTROM3:
        gaps.append(_gap("misfit_closure", "The concentration-weighted mean misfit must be zero within 0.0005 Å³."))

    elastic = request.cubic_elastic_constants_gpa
    normal_difference = elastic.c11 - elastic.c12
    bulk = (elastic.c11 + 2 * elastic.c12) / 3
    if min(normal_difference, bulk, elastic.c44) <= 0:
        gaps.append(_gap("elastic_stability", "The cubic elastic constants must satisfy mechanical stability."))
    if gaps:
        return

    anisotropy = 2 * elastic.c44 / normal_difference
    if not MIN_ZENER_ANISOTROPY < anisotropy < MAX_ZENER_ANISOTROPY:
        gaps.append(_gap("anisotropy_range", "The model requires Zener anisotropy between 0.5 and 4."))
        return

    lattice = request.lattice_parameter_angstrom
    atomic_volume = lattice**3 / 4
    if atomic_volume <= 0 or any(atomic_volume + volume <= 0 for volume in volumes.values()):
        gaps.append(_gap("misfit_volume_range", "Each apparent solute volume must be positive."))
        return
    delta = sqrt(fsum(fraction * volumes[element]**2 for element, fraction in fractions.items())) / (3 * atomic_volume)
    if delta == 0:
        # This model describes size-misfit strengthening. Zero misfit means
        # zero contribution under this mechanism without a thermal barrier.
        result["intermediates"] = {"misfit_delta": 0.0, "athermal_crss_mpa": 0.0, "activation_barrier_j": 0.0}
        result["crss_mpa"] = 0.0
        return

    burgers = lattice / sqrt(2)
    voigt_shear = (normal_difference + 3 * elastic.c44) / 5
    voigt_poisson = (3 * bulk - 2 * voigt_shear) / (2 * (3 * bulk + voigt_shear))
    slip_shear = (normal_difference + elastic.c44) / 3
    line_tension_per_b_squared = LINE_TENSION_FACTOR * slip_shear
    elasticity_factor = voigt_shear * (1 + voigt_poisson) / (1 - voigt_poisson)
    stress_prefactor = 0.04865 * (1 - (anisotropy - 1) / 40)
    energy_prefactor = 2.5785 * (1 - (anisotropy - 1) / 80)
    athermal_mpa = 1e3 * stress_prefactor * line_tension_per_b_squared**(-1 / 3) * (elasticity_factor * delta)**(4 / 3)
    barrier_j = (
        energy_prefactor * line_tension_per_b_squared**(1 / 3) * burgers**3
        * (elasticity_factor * delta)**(2 / 3) * 1e-21
    )
    thermal_energy_j = BOLTZMANN_J_PER_K * request.temperature_k * (
        log(REFERENCE_STRAIN_RATE_S) - log(request.strain_rate_s)
    )
    stress_ratio = 1 - (thermal_energy_j / barrier_j)**(2 / 3)
    intermediates = {
        "misfit_delta": delta,
        "burgers_vector_angstrom": burgers,
        "zener_anisotropy": anisotropy,
        "voigt_shear_gpa": voigt_shear,
        "voigt_poisson_ratio": voigt_poisson,
        "slip_shear_gpa": slip_shear,
        "athermal_crss_mpa": athermal_mpa,
        "activation_barrier_j": barrier_j,
        "thermal_stress_ratio": stress_ratio,
    }
    if not all(map(isfinite, intermediates.values())):
        raise ArithmeticError("Nonfinite result.")
    result["intermediates"] = intermediates
    if stress_ratio < MIN_STRESS_RATIO:
        gaps.append(_gap("thermal_regime", "The calculated stress ratio falls below 0.3, outside the supported glide regime."))
        return
    result["crss_mpa"] = athermal_mpa * stress_ratio


def calculate_fcc_strength(request: FccStrengthRequest) -> dict:
    """Return the size-misfit contribution for the specified matrix condition."""
    inputs = request.model_dump(mode="json", exclude={"sources"})
    inputs["pressure_pa"] = 101325
    inputs["pressure_basis"] = "Assumed standard ambient pressure"
    result = {
        "quantity": "FCC matrix size-misfit strengthening contribution",
        "state": "unavailable",
        "crss_mpa": None,
        "solid_solution_increment_mpa": None,
        "gaps": _input_gaps(request),
        "model": MODEL,
        "units": {
            "composition": "atomic fraction",
            "temperature": "K",
            "pressure": "Pa",
            "strain_rate": "s^-1",
            "length": "Å",
            "misfit_volume": "Å³ per atom",
            "elastic_constants": "GPa",
            "strength": "MPa",
            "activation_barrier": "J",
        },
        "sources": request.sources.model_dump(mode="json"),
        "inputs": inputs,
        "intermediates": None,
    }
    if not result["gaps"]:
        try:
            _evaluate(request, result)
        except (ArithmeticError, ValueError):
            result["gaps"].append(_gap("numerical_range", "The supplied values exceed the numerical range of the equations."))
    if result["crss_mpa"] is not None:
        result["state"] = "calculated"
        if request.applicability.random_polycrystal == "supported":
            result["solid_solution_increment_mpa"] = result["crss_mpa"] * TAYLOR_FACTOR
        else:
            result["gaps"].append(_gap("random_polycrystal", "The tensile increment requires the random-polycrystal assumption."))
    return result
