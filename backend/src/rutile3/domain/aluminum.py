"""Calibration records for condition-specific FCC mechanical calculations."""

from math import fsum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, model_validator

from rutile3.domain.mechanical import VickersCalibration
from rutile3.domain.microstructure import Microstructure, Phase, Positive, Record, Source
from rutile3.domain.workflow import Element


class TensileCondition(Record):
    temperature_k: Positive
    strain_rate_per_s: Positive
    orientation: Source
    specimen: Source
    gauge_length_mm: Positive
    gauge_cross_section_mm2: Positive


SoluteFraction = Annotated[float, Field(ge=0, le=.5)]
SoluteBounds = tuple[SoluteFraction, SoluteFraction]
_FRACTION_TOLERANCE = 1e-12


class JointSoluteCoverage(Record):
    source: Source
    solute_mole_fraction: dict[Element, SoluteBounds] = Field(min_length=2, max_length=20)
    total_solute_mole_fraction: SoluteBounds

    @model_validator(mode="after")
    def validate_envelope(self):
        ranges = self.solute_mole_fraction.values()
        if any(low > high or high == 0 for low, high in ranges):
            raise ValueError("Joint solute bounds must be ascending with positive upper bounds.")
        low, high = self.total_solute_mole_fraction
        if (low > high or high == 0 or fsum(bound[0] for bound in ranges) > high + _FRACTION_TOLERANCE
                or fsum(bound[1] for bound in ranges) < low - _FRACTION_TOLERANCE):
            raise ValueError("Total solute bounds must be ascending and overlap the joint composition envelope.")
        return self

    def covers(self, solutes: dict[str, float]) -> bool:
        def inside(value, bounds):
            low, high = bounds
            return low - _FRACTION_TOLERANCE <= value <= high + _FRACTION_TOLERANCE

        return (solutes.keys() == self.solute_mole_fraction.keys()
                and all(inside(value, self.solute_mole_fraction[element]) for element, value in solutes.items())
                and inside(fsum(solutes.values()), self.total_solute_mole_fraction))


class CalibrationRange(Record):
    temperature_k: tuple[Positive, Positive]
    strain_rate_per_s: tuple[Positive, Positive]
    solute_mole_fraction: dict[Element, Annotated[float, Field(gt=0, le=.5)]] = Field(max_length=20)
    joint_solute_coverage: list[JointSoluteCoverage] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def ordered_ranges(self):
        if self.temperature_k[0] > self.temperature_k[1] or self.strain_rate_per_s[0] > self.strain_rate_per_s[1]:
            raise ValueError("Calibration range limits must be in ascending order.")
        if any(high > self.solute_mole_fraction.get(element, 0)
               for coverage in self.joint_solute_coverage for element, (_, high) in coverage.solute_mole_fraction.items()):
            raise ValueError("Joint solute bounds must stay within the calibration's per-solute maxima.")
        return self


class FlowCalibration(Record):
    source: Source
    applicability: Source
    validity: CalibrationRange
    young_modulus_gpa: float = Field(gt=0, le=1000)
    shear_modulus_gpa: float = Field(gt=0, le=1000)
    base_crss_mpa: float = Field(gt=0, le=1e4)
    taylor_factor: float = Field(gt=0, le=10)
    burgers_vector_m: float = Field(ge=1e-11, le=1e-8)
    hall_petch_mpa_sqrt_m: float = Field(gt=0, le=10)
    taylor_dislocation_coefficient: float = Field(gt=0, le=10)
    solute_crss_mpa: dict[Element, Annotated[float, Field(gt=0, le=1e5)]] = Field(max_length=20)
    saturation_increment_mpa: float = Field(gt=0, le=1e4)
    characteristic_plastic_strain: float = Field(ge=1e-6, le=1)
    linear_hardening_mpa: float = Field(default=0, ge=0, le=1e4)
    maximum_plastic_strain: float = Field(gt=0, le=1)

    @model_validator(mode="after")
    def isotropic_elasticity(self):
        if not 0 < self.young_modulus_gpa < 3 * self.shear_modulus_gpa:
            raise ValueError("Young’s and shear moduli must be mutually consistent for isotropic elasticity.")
        return self


class SphericalOrowanScope(Record):
    source: Source
    applicability: Source
    random_dilute_dispersion_confirmed: Literal[True]
    glide_looping_confirmed: Literal[True]
    radius_m: tuple[Positive, Positive]
    volume_fraction: tuple[Positive, Positive]
    temperature_k: tuple[Positive, Positive]
    strain_rate_per_s: tuple[Positive, Positive]
    orientation: Source

    @model_validator(mode="after")
    def ordered_ranges(self):
        ranges = (self.radius_m, self.volume_fraction, self.temperature_k, self.strain_rate_per_s)
        if any(lower > upper for lower, upper in ranges):
            raise ValueError("Spherical Orowan scope limits must be in ascending order.")
        if self.volume_fraction[1] > .0075:
            raise ValueError("The supported spherical spacing approximation covers up to 0.75 vol% particles.")
        return self


class ParticleObstacles(Record):
    phase: Phase
    model: Literal["calibrated_spacing", "theta_prime_plate", "spherical_orowan"] = "calibrated_spacing"
    effective_spacing_m: float | None = Field(default=None, ge=1e-10)
    bypass_coefficient: float | None = Field(default=None, gt=0, le=10)
    transformation_crss_mpa: float | None = Field(default=None, gt=0, le=1e4)
    transformation_source: Source | None = None
    spherical_orowan_scope: SphericalOrowanScope | None = None

    @model_validator(mode="after")
    def check_bypass_inputs(self):
        if self.model == "calibrated_spacing" and (self.effective_spacing_m is None or self.bypass_coefficient is None):
            raise ValueError("The calibrated spacing model requires spacing and a bypass coefficient.")
        if self.model == "theta_prime_plate" and self.phase != "THETA_PRIME":
            raise ValueError("The plate bypass model applies to THETA_PRIME.")
        if (self.model == "spherical_orowan") != (self.spherical_orowan_scope is not None):
            raise ValueError("Spherical Orowan bypass requires its own sourced applicability scope.")
        if (self.transformation_crss_mpa is None) != (self.transformation_source is None):
            raise ValueError("A condition-calibrated particle transformation stress requires its source.")
        return self


class DeformationState(Record):
    grain_size_m: float = Field(ge=1e-9)
    dislocation_density_m2: float = Field(ge=0, le=1e19)
    particle_obstacles: list[ParticleObstacles] = Field(max_length=32)
    source: Source
    fcc_matrix_confirmed: Literal[True]

    @model_validator(mode="after")
    def unique_obstacles(self):
        if len({item.phase for item in self.particle_obstacles}) != len(self.particle_obstacles):
            raise ValueError("Each particle obstacle record must identify a different phase.")
        return self


class CrackCondition(Record):
    toughness_kic_mpa_sqrt_m: float = Field(gt=0, le=1000)
    source: Source
    crack_size_m: float = Field(ge=1e-10)
    remaining_ligament_m: Positive
    thickness_m: Positive
    geometry_factor: float = Field(ge=1e-6)
    geometry: Source


class UniformFractureCalibration(Record):
    critical_true_plastic_strain: Positive
    source: Source


class FCCMechanicalInputs(Record):
    schema_version: Literal[1] = 1
    model: Literal["fcc_voce"] = "fcc_voce"
    matrix_element: Element
    matrix_phase: Phase | None
    condition: TensileCondition
    flow: FlowCalibration
    deformation: DeformationState
    vickers: VickersCalibration | None = None
    crack: CrackCondition | None = None
    uniform_fracture: UniformFractureCalibration | None = None

    @model_validator(mode="after")
    def matrix_scope(self):
        if self.matrix_element in self.flow.validity.solute_mole_fraction or self.matrix_element in self.flow.solute_crss_mpa:
            raise ValueError("Omit the solvent from the solute calibration records.")
        if self.matrix_element != "AL" and any(item.model == "theta_prime_plate" for item in self.deformation.particle_obstacles):
            raise ValueError("The theta-prime plate calibration requires an Al matrix.")
        return self


class AluminumMechanicalInputs(FCCMechanicalInputs):
    matrix_element: Literal["AL"] = "AL"
    matrix_phase: Phase = "FCC_A1"


class WorkflowFCCMechanical(Record):
    microstructure_job: UUID | None = None
    microstructure: Microstructure | None = None
    parameters: FCCMechanicalInputs

    @model_validator(mode="after")
    def single_microstructure(self):
        if (self.microstructure_job is None) == (self.microstructure is None):
            raise ValueError("Provide one modeled or imported microstructure.")
        return self


class WorkflowAluminumMechanical(WorkflowFCCMechanical):
    parameters: AluminumMechanicalInputs
