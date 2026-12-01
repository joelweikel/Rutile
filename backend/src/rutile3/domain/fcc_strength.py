"""Inputs for the ambient-pressure FCC solid-solution strengthening model."""

from math import fsum, isclose
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymatgen.core import Element


class FccInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, str_strip_whitespace=True)


class FccInputSource(FccInput):
    kind: Literal["measured", "assessed", "calculated", "sourced", "assumed"]
    reference: str = Field(min_length=1, max_length=1000)


class FccSources(FccInput):
    matrix: FccInputSource
    misfit_volumes: FccInputSource
    lattice_parameter: FccInputSource
    elastic_constants: FccInputSource
    applicability: FccInputSource


Support = Literal["supported", "unsupported", "unknown"]


class FccApplicability(FccInput):
    random_disordered_fcc: Support
    well_separated_partials: Support
    random_polycrystal: Support


class CubicElasticConstants(FccInput):
    c11: float
    c12: float
    c44: float


AtomicFraction = Annotated[float, Field(gt=0, le=1)]


class FccStrengthRequest(FccInput):
    material_condition: str = Field(min_length=1, max_length=300)
    matrix_phase: str = Field(min_length=1, max_length=100)
    matrix_atomic_fractions: dict[str, AtomicFraction] = Field(min_length=1, max_length=118)
    temperature_k: float = Field(gt=0)
    strain_rate_s: float = Field(gt=0)
    parameter_atomic_fractions: dict[str, AtomicFraction] = Field(min_length=1, max_length=118)
    parameter_temperature_k: float = Field(gt=0)
    lattice_parameter_angstrom: float = Field(gt=0)
    misfit_volumes_angstrom3: dict[str, float] = Field(min_length=1, max_length=118)
    cubic_elastic_constants_gpa: CubicElasticConstants
    applicability: FccApplicability
    sources: FccSources

    @field_validator("matrix_atomic_fractions", "parameter_atomic_fractions", "misfit_volumes_angstrom3")
    @classmethod
    def normalize_elements(cls, values: dict[str, float]) -> dict[str, float]:
        canonical = {}
        for element, value in values.items():
            symbol = element.strip().capitalize()
            if not Element.is_valid_symbol(symbol) or symbol in canonical:
                raise ValueError("Use unique chemical element symbols.")
            canonical[symbol] = value
        return canonical

    @field_validator("matrix_atomic_fractions", "parameter_atomic_fractions")
    @classmethod
    def validate_atomic_fractions(cls, fractions: dict[str, float]) -> dict[str, float]:
        if not isclose(fsum(fractions.values()), 1.0, rel_tol=0.0, abs_tol=1e-8):
            raise ValueError("Atomic fractions must include the whole matrix and sum to one.")
        return fractions
