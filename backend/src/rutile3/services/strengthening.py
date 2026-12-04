"""Evaluate a scoped strengthening contribution from its explicit inputs."""

from math import isfinite, sqrt

from rutile3.domain.strengthening import Dislocations, GrainBoundary, ParticleBypass, StrengthIncrement
from rutile3.properties.aluminum import particle_bypass
from rutile3.properties.strengthening import dislocation_crss, grain_boundary_increment, solid_solution_crss


def calculate_increment(request):
    model = request.parameters
    basis = "crss"
    if isinstance(model, Dislocations):
        value = dislocation_crss(model.coefficient, model.shear_modulus_gpa, model.burgers_vector_m,
                                 model.dislocation_density_m2)
    elif isinstance(model, GrainBoundary):
        value = grain_boundary_increment(model.hall_petch_mpa_sqrt_m, model.grain_size_m)
        basis = "tensile"
    else:
        structure = request.microstructure
        if structure is None or structure.matrix_phase != model.phase:
            raise ValueError("Connect a microstructure with the calibrated matrix phase.")
        sample = structure.samples[-1]
        if isinstance(model, ParticleBypass):
            value = particle_increment(model, sample)
        else:
            composition = sample.matrix_composition_mole_fraction
            if not composition or composition.get(model.solvent, 0) <= .5:
                raise ValueError("The processed matrix must contain a majority of the calibrated solvent.")
            solutes = {element: x for element, x in composition.items() if element != model.solvent and x > 0}
            if any(element not in model.solute_crss_mpa or x > model.maximum_mole_fraction.get(element, 0)
                   for element, x in solutes.items()):
                raise ValueError("The processed composition exceeds the supplied solute calibration coverage.")
            if len(solutes) >= 2 and not any(record.covers(solutes) for record in model.joint_solute_coverage):
                raise ValueError("Supply joint calibration coverage for the multicomponent matrix.")
            value = solid_solution_crss(solutes, model.solute_crss_mpa)
    if not isfinite(value):
        raise ValueError("The inputs exceed the numerical range of the strengthening model.")
    result = StrengthIncrement(model=model.model, basis=basis, value_mpa=value, phase=model.phase,
                               condition=model.condition, source=model.source, applicability=model.applicability)
    return {"kind": "strength-increment", "increment": result.model_dump(mode="json"),
            "settings": request.model_dump(mode="json")}


def particle_increment(model, sample):
    if not model.young_modulus_gpa < 3 * model.shear_modulus_gpa:
        raise ValueError("Supply consistent isotropic elastic constants.")
    if any(row.volume_fraction is None for row in sample.precipitates):
        raise ValueError("Supply the volume fraction of every particle population.")
    if sum(row.volume_fraction for row in sample.precipitates) >= 1:
        raise ValueError("Particle volume fractions must leave a continuous matrix.")
    populations = {row.phase: row for row in sample.precipitates if row.volume_fraction > 0}
    obstacles = {row.phase: row for row in model.obstacles}
    if len(obstacles) != len(model.obstacles) or populations.keys() != obstacles.keys() or model.phase in populations:
        raise ValueError("Supply one applicable bypass model for each distinct particle population.")
    if any(obstacle.model == "theta_prime_plate" or obstacle.transformation_crss_mpa is not None
           for obstacle in model.obstacles):
        raise ValueError("Select calibrated spacing or spherical Orowan bypass. The scoped FCC flow model supports additional particle mechanisms.")
    return sqrt(sum(particle_bypass(obstacles[phase], population, model, {}, model.test_condition) ** 2
                    for phase, population in populations.items()))


def sum_increments(request):
    increments = request.increments
    if len({row.model for row in increments}) != len(increments):
        raise ValueError("Supply one contribution per mechanism.")
    if any(row.phase != request.phase or row.condition != request.condition for row in increments):
        raise ValueError("All contributions must refer to the same phase and material condition.")
    if any(row.basis != ("tensile" if row.model == "grain_boundary" else "crss") for row in increments):
        raise ValueError("A contribution has an incompatible stress basis.")
    crss = request.matrix_friction_crss_mpa + sum(row.value_mpa for row in increments if row.basis == "crss")
    tensile = sum(row.value_mpa for row in increments if row.basis == "tensile")
    initial = request.taylor_factor * crss + tensile
    if not isfinite(initial):
        raise ValueError("The contributions exceed the numerical range of the additive model.")
    return {"kind": "strength-sum", "value_mpa": initial, "basis": "tensile", "settings": request.model_dump(mode="json"),
            "assumption": "Additive initial flow estimate. Includes the selected mechanisms for the calibrated phase and condition."}
