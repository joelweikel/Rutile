"""Strengthening increments on explicit shear or tensile stress bases."""

from math import sqrt


def solid_solution_crss(solutes, coefficients):
    return sum(coefficients[element] ** 1.5 * fraction for element, fraction in solutes.items()) ** (2 / 3)


def dislocation_crss(coefficient, shear_modulus_gpa, burgers_vector_m, dislocation_density_m2):
    return coefficient * shear_modulus_gpa * 1000 * burgers_vector_m * sqrt(dislocation_density_m2)


def grain_boundary_increment(hall_petch_mpa_sqrt_m, grain_size_m):
    return hall_petch_mpa_sqrt_m / sqrt(grain_size_m)
