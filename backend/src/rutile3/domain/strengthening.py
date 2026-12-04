"""Independent mechanism inputs and rules for combining MPa increments."""

from typing import Annotated, Literal

from pydantic import Field

from rutile3.domain.aluminum import JointSoluteCoverage, ParticleObstacles, TensileCondition
from rutile3.domain.microstructure import Microstructure, Phase, Positive, Record, Source
from rutile3.domain.workflow import Element


class Scope(Record):
    phase: Phase
    condition: Source
    source: Source
    applicability: Source


class SolidSolution(Scope):
    model: Literal["solid_solution"]
    solvent: Element
    solute_crss_mpa: dict[Element, Positive]
    maximum_mole_fraction: dict[Element, Annotated[float, Field(gt=0, le=.5)]]
    joint_solute_coverage: list[JointSoluteCoverage] = Field(default_factory=list, max_length=20)


class Dislocations(Scope):
    model: Literal["dislocations"]
    coefficient: Positive
    shear_modulus_gpa: Positive
    burgers_vector_m: float = Field(ge=1e-11, le=1e-8)
    dislocation_density_m2: float = Field(ge=0, le=1e19)


class GrainBoundary(Scope):
    model: Literal["grain_boundary"]
    hall_petch_mpa_sqrt_m: Positive
    grain_size_m: float = Field(ge=1e-9)


class ParticleBypass(Scope):
    model: Literal["particle_bypass"]
    solvent: Element
    shear_modulus_gpa: Positive
    young_modulus_gpa: Positive
    burgers_vector_m: float = Field(ge=1e-11, le=1e-8)
    test_condition: TensileCondition | None = None
    obstacles: list[ParticleObstacles] = Field(max_length=32)


Mechanism = Annotated[SolidSolution | Dislocations | GrainBoundary | ParticleBypass, Field(discriminator="model")]


class StrengtheningRequest(Record):
    parameters: Mechanism
    microstructure: Microstructure | None = None


class StrengthIncrement(Scope):
    model: Literal["solid_solution", "dislocations", "grain_boundary", "particle_bypass"]
    value_mpa: float = Field(ge=0)
    basis: Literal["crss", "tensile"]


class StrengtheningSum(Scope):
    taylor_factor: float = Field(gt=0, le=10)
    matrix_friction_crss_mpa: float = Field(ge=0)
    increments: list[StrengthIncrement] = Field(min_length=1, max_length=4)
