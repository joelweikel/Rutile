"""Inputs to the graph's independently executable stages."""
from math import isclose
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, model_validator
from rutile3.domain.processing import ProcessingRequest


PhaseID = Annotated[str, StringConstraints(pattern=r"^record_[a-f0-9]{64}$")]
MaterialID = Annotated[str, StringConstraints(pattern=r"^(?:(?:mp|mvc)-[0-9]{1,20}|mp-[a-z]{1,20})$")]
CompanionID = Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
CompanionPreset = Literal["AL", "FE", "MG", "MO", "NI", "TI", "configured"]
Element = Annotated[str, StringConstraints(pattern=r"^[A-Z]{1,2}$")]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]


class PhaseProperty(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    value: float
    unit: Text


class PhaseResearchProvenance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    proposal_id: Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{64}$")]
    source: Text
    url: HttpUrl
    locator: Text
    origin: Literal["measured", "computed"]
    derivation: Annotated[str, StringConstraints(min_length=1, max_length=2000)]
    applicability: Annotated[str, StringConstraints(max_length=2000)] | None = None
    uncertainty: Annotated[str, StringConstraints(max_length=2000)] | None = None
    extrapolated: bool = False


class PhaseData(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    name: Text
    source: Text
    origin: Literal["measured", "computed", "sourced"] = "sourced"
    temperature_k: float = Field(gt=0, le=4000)
    pressure_pa: float = Field(gt=0, le=1e9)
    composition_mole_fraction: dict[Element, Annotated[float, Field(ge=0, le=1)]] = Field(min_length=1, max_length=118)
    density_g_cm3: float | None = Field(default=None, gt=0)
    bulk_modulus_gpa: float | None = Field(default=None, gt=0)
    shear_modulus_gpa: float | None = Field(default=None, gt=0)
    properties: dict[Text, PhaseProperty] = Field(default_factory=dict, max_length=32)
    research: dict[Literal["density", "elasticity"], PhaseResearchProvenance] = Field(default_factory=dict)

    @model_validator(mode="after")
    def validate_data(self):
        if not isclose(sum(self.composition_mole_fraction.values()), 1, rel_tol=0, abs_tol=1e-5):
            raise ValueError("Phase atomic fractions must sum to 1.")
        if not (self.density_g_cm3 or self.bulk_modulus_gpa or self.shear_modulus_gpa or self.properties):
            raise ValueError("Enter at least one phase property.")
        if ("density" in self.research and not self.density_g_cm3
                or "elasticity" in self.research and not (self.bulk_modulus_gpa and self.shear_modulus_gpa)):
            raise ValueError("Research provenance must describe property values in the phase record.")
        return self


class PhaseChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    material_id: MaterialID | None = None
    data: PhaseData | None = None


class WorkflowEquilibrium(ProcessingRequest):
    source_only: bool = False
    optimization_job: UUID | None = None


PhaseModel = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z0-9_:+.-]{1,64}$")]


class WorkflowOptimization(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    processing: ProcessingRequest
    seed_optimization_job: UUID | None = None
    element: Element
    minimum: float = Field(gt=0, lt=100)
    maximum: float = Field(gt=0, lt=100)
    points: int = Field(default=17, ge=3, le=41)
    refinement_points: int = Field(default=0, ge=0, le=32)
    objective: Literal["phase_fraction", "density"] = "phase_fraction"
    phase: PhaseModel | None = None
    goal: Literal["maximize", "minimize", "target"] = "maximize"
    target_mole_percent: float = Field(default=50, ge=0, le=100)
    minimum_phase: PhaseModel | None = None
    minimum_phase_mole_percent: float | None = Field(default=None, ge=0, le=100)
    minimum_disordered_fcc_mole_percent: float | None = Field(default=None, ge=0, le=100)
    physical_id: CompanionID | None = None

    @model_validator(mode="after")
    def check_search(self):
        request = self.processing
        if request.composition_mode != "fixed" or self.element not in request.nominal_percent() or self.element == request.family:
            raise ValueError("Choose an existing addition in the fixed seed composition.")
        if self.minimum >= self.maximum:
            raise ValueError("The search maximum must exceed its minimum.")
        if self.maximum + sum(row.maximum for row in request.additions if row.element != self.element) >= 100:
            raise ValueError("The search maximum and fixed additions must leave a positive base balance.")
        if self.objective == "phase_fraction" and not self.phase:
            raise ValueError("Choose the phase model for a phase fraction objective.")
        if self.objective == "density" and self.goal == "target":
            raise ValueError("Choose minimize or maximize for density.")
        if (self.minimum_phase is None) != (self.minimum_phase_mole_percent is None):
            raise ValueError("Specify both a constraint phase and its minimum mole percent.")
        if self.minimum_phase is not None and self.minimum_disordered_fcc_mole_percent is not None:
            raise ValueError("Choose one phase-fraction constraint.")
        return self


class WorkflowPhaseAssignment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    equilibrium_job: UUID
    choices: dict[PhaseID, PhaseChoice] = Field(default_factory=dict, max_length=100)
    include_reference_properties: bool = True
    include_network_references: bool = True
    use_physical_density: bool = True
    companion_id: CompanionID | None = None
    companion_preset: CompanionPreset | None = None


class WorkflowSolidification(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    equilibrium_job: UUID
    temperature_step_k: float = Field(default=5, ge=1, le=25)
    liquid_cutoff: float = Field(default=1e-4, ge=1e-6, le=.01)


class WorkflowTitaniumQuench(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    equilibrium_job: UUID
    cooling_rate_k_s: float = Field(gt=410, le=525)


class TransformationReference(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    source: HttpUrl
    condition: Text
    observation: Text
    solution_temperature_k: float = Field(gt=0)
    target_temperature_k: float = Field(gt=0)
    medium: Literal["water", "oil", "air", "brine"]
    composition_percent: dict[Element, Annotated[float, Field(gt=0, le=100)]] = Field(min_length=1, max_length=118)
    measurements: dict[Text, PhaseProperty] = Field(max_length=20)


class MartensiticTransformation(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    model: Literal["koistinen_marburger"] = "koistinen_marburger"
    parent_phase: Text
    require_disordered_parent: bool = False
    product_label: Text
    parent_label: Text
    martensite_start_k: float = Field(gt=0)
    coefficient_per_k: float = Field(gt=0)
    solution_temperature_k: tuple[float, float]
    target_temperature_k: tuple[float, float]
    cooling_rate_k_s: tuple[float, float]
    pressure_pa: float = Field(gt=0)
    composition_basis: Literal["mass", "atomic"]
    composition_percent: dict[Element, tuple[float, float]] = Field(min_length=1, max_length=118)
    transformation_source: Text
    cooling_source: Text
    applicability: Text
    reference: TransformationReference | None = None

    @model_validator(mode="after")
    def validate_ranges(self):
        for lower, upper in (self.solution_temperature_k, self.target_temperature_k, self.cooling_rate_k_s):
            if not 0 < lower <= upper:
                raise ValueError("Temperature and cooling-rate ranges must be positive and ascending.")
        if any(not 0 < lower <= upper <= 100 for lower, upper in self.composition_percent.values()):
            raise ValueError("Composition ranges must be positive, ascending percentages.")
        return self


class WorkflowTransformation(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    equilibrium_job: UUID
    cooling_rate_k_s: float = Field(gt=0)
    parameters: MartensiticTransformation
    equilibrium_on_unsupported_composition: bool = False


class OpticalSurface(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    source: Text
    area_fractions: dict[Text, Annotated[float, Field(ge=0, le=1)]] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def check_balance(self):
        if not isclose(sum(self.area_fractions.values()), 1, rel_tol=0, abs_tol=1e-6):
            raise ValueError("Exposed surface area fractions must total one.")
        return self


class OpticalPhaseSpectrum(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    label: Text
    source: Text
    surface_condition: Text
    temperature_k: float = Field(gt=0, le=4000)
    composition_mole_fraction: dict[Element, Annotated[float, Field(ge=0, le=1)]] = Field(min_length=1, max_length=118)
    reflectance: list[tuple[Annotated[float, Field(gt=0)], Annotated[float, Field(ge=0, le=1)]]] = Field(min_length=2, max_length=1200)

    @model_validator(mode="after")
    def check_spectrum(self):
        if not isclose(sum(self.composition_mole_fraction.values()), 1, rel_tol=0, abs_tol=1e-6):
            raise ValueError("Spectrum composition must sum to one.")
        if (self.reflectance[0][0] > 380 or self.reflectance[-1][0] < 780
                or any(a[0] >= b[0] for a, b in zip(self.reflectance, self.reflectance[1:]))):
            raise ValueError("Supply increasing wavelengths spanning 380–780 nm.")
        return self


class WorkflowBranch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    equilibrium_job: UUID
    assignment_job: UUID | None = None
    operation: Literal["density", "elasticity", "tracer"]
    density_only: bool = False
    tracer_phase: Text | None = None
    companion_id: CompanionID | None = None
    companion_preset: CompanionPreset | None = None
    include_reference_properties: bool = True
    use_physical_density: bool = True
    allow_parent_density: bool = False
    porosity_volume_fraction: float | None = Field(default=None, ge=0, lt=1, allow_inf_nan=False)
    porosity_source: Text | None = None

    @model_validator(mode="after")
    def validate_porosity(self):
        if self.porosity_volume_fraction is not None and (self.operation != "density" or not self.porosity_source):
            raise ValueError("A density porosity correction requires a porosity source.")
        return self
