# Alloy processing methods

The Alloy Studio starter graph runs casting and solutionizing equilibria and
their downstream models through separate subprocess jobs. Equilibrium publishes
a Phase Set at the last setpoint. Phase Assignment publishes a Final Phase Set
with the original phase balances and compositions, identity evidence, applicable
property data, and availability reasons. Density and tracer diffusion consume
that artifact and retain the pinned thermodynamic and companion sources.
**Processing Schedule** shares its event editor with **Project → Guided
setup**. The guided setup provides the plain-carbon steel controls.

Alloy Studio calculates the equilibrium of a homogeneous material point at fixed
pressure. The starting route can include an arc melt and sampled equilibrium
cooling, or start with a solid alloy. The solver verifies a fully liquid melt
for the arc-melting route. Results report phase amounts on a molar basis and
phase compositions on an atomic basis. [Alloy studio walkthrough](../README.md#alloy-studio)

The ordered schedule supports temperature changes, anneals, quenches, and a
final cold-work thickness reduction. The editor uses °C and minutes. API inputs
use K and seconds. The temperature chart shows event order, with no time scale.
The job preserves settings for every event and calculates an independent
equilibrium at each thermal setpoint. The quenched result is the equilibrium
at the target temperature. The entered duration, hold time, quench medium, and
cold-work reduction are preserved for future kinetic and deformation models.
Cold work adds no equilibrium solve. This equilibrium path does not model
segregation, precipitation, quench transformations, or grain evolution. Separate
Scheil and isothermal precipitation nodes cover limited cases; they do not turn
the equilibrium schedule into a complete kinetic history.

An automatic anneal could first screen the temperature interval for the
specified phase objective and incipient melting using the selected assessment.
Selecting a temperature and hold time for a target such as recrystallized
fraction or grain size requires the starting condition, kinetic parameters,
and a validated model. The Anneal event uses a user-entered setpoint and hold.
[Equilibrium phase fractions](https://pycalphad.org/docs/latest/examples/2_Computing_Properties/1_PhaseCompositions.html)
· [Recrystallization modeling](https://www.matcalc.at/images/stories/publications/phd_thesis_buken_2018.pdf)

Create alloy submits fixed additions in wt% or at%. Optimize alloy uses half
of each addition's maximum for the nominal phase simulation. The base fills the
balance. The saved `composition_mode` identifies the rule. A fixed request
supplies equal minimum and maximum values for each addition.

The default source root contains the named Al, Fe, Mg, Mo, Ni, and Ti MatCalc thermodynamic
and mobility pairs. The worker snapshots the original TDB and mobility data,
records checksums and solver versions, and writes a separate converted TDB for
pycalphad. Manual thermodynamic sources retain their own models. Kawin evaluates
tracer diffusivities where the paired mobility source and the selected phase
model are compatible. [Bundled databases and source terms](../data/matcalc/README.md)

## Phase assignment

Use the Materials Project ID field on Phase Data for an explicit reference
candidate. The field accepts numeric and alphabetical IDs or material-page links.
The result retains the selected ID, any ID returned by the API, and the screening
outcome. Property transfer requires a compatible structure and a maximum
composition difference of two atomic percentage points per element.
A Phase Data node supplies
an alternative record with provenance, origin, atomic fractions, temperature,
and pressure. The record applies within 0.1 K, 1 Pa, and 0.0001 absolute
atomic fraction per element of the solved phase. Records outside those
tolerances remain inspectable with a reason.

The Al–Cu starter uses phase assignment with automatic volume and stiffness
resolution. A custom Phase Data node can explicitly select the bundled
`mp-998` snapshot for the pinned MatCalc `THETA_AL2CU` C16 model.
Single-crystal diffraction identifies θ-Al₂Cu as I4/mcm (#140), matching
this computed crystal reference. The `mp-134` candidate for `GP_MAT`
represents its FCC parent. A parent transfer requires ordering sublattices
to be disordered within a 1e-5 site-fraction tolerance and a screened
reference composition.
[θ-Al₂Cu diffraction refinement](https://doi.org/10.1016/0022-4596(89)90188-6)

Applicable records can supply density in g/cm³, bulk and shear moduli in GPa,
and additional scalar properties with units. Density uses the attached phase
volume alongside the original molar phase amounts. Paired moduli yield an
isotropic Young's modulus. Other supplied quantities travel with the phase data
for inspection or use by downstream models that support them.

## Plain-carbon steel equilibrium

In Alloy Studio, choose **Iron** and select **Carbon** as the sole addition.
With the default MatCalc Fe 2.062 source, **Processing → Phase selection**
defaults to **Plain-carbon steel (Fe–Fe₃C)**. Entering 0.40 wt% C in Create alloy
automatically leaves 99.60 wt% Fe. Optimize alloy retains the half-maximum rule,
so a maximum of 0.80 wt% C gives the same nominal composition.

The steel policy considers liquid, ferrite, austenite and cementite at every
stage. It suspends graphite and specialized models such as `BCC_DISL` and
`H_BCC`. This is the conventional metastable Fe–Fe₃C equilibrium used for
plain-carbon steel. The pinned MatCalc assessment represents ferrite through
the `BCC_B2` model’s linked `BCC_A2` contribution in binary Fe–C. The UI shows
the metallurgical names alongside the original solver labels. Results save the
policy, suppressed phases, solver labels, source checksum, and carbon balance.
[MatCalc’s stepped steel equilibrium example](https://www.matcalc.at/wiki/doku.php?id=tutorials:t3)

Choose **All compatible phases** for the unrestricted source calculation.
Multicomponent Iron compositions and manual sources in Studio use that policy.
Direct API requests can select `phase_policy: "fe_cementite"` for binary Fe–C
with the exact bundled assessment bytes. Requests without a policy use
`all_compatible`.

The 0.40 wt% C regression at 298.15 K and 101325 Pa checks ferrite and roughly
7.33 mol% cementite against the carbon lever rule and the Gustafson Fe–C
assessment with graphite suspended. A live check at 0.76 wt% C and 101325 Pa
found ferrite plus cementite at 990 K and austenite at 1010 K. The mode predicts
equilibrium phase assemblages. Pearlite morphology, martensite, cooling-rate
effects and steel property coverage require their own models and validation.

## Grade 5 titanium fast quench

Open **Alloy Studio → Project → Grade 5 Titanium**, select **Run graph**,
then open the **Martensitic Transformation** node in the Inspector. The example
uses the bundled Ti assessment, nominal Ti–6 wt% Al–4 wt% V, a 1050 °C
solutionizing setpoint at 101325 Pa, and a water quench to 25 °C. The imposed
cooling rate of 525 K/s at 900 °C represents the fast-cooling case in [Ahmed
and Rack](https://doi.org/10.1016/S0921-5093(97)00802-2). The selected medium
and recorded hold time do not determine a heat-transfer history.

The model requires single, disordered β at the solutionizing setpoint. It
uses the fast-quench limit of the Koistinen–Marburger law described by
[Salsi et al., Eq. 19 and Sec. 4.1](https://doi.org/10.3390/met8080633),
with a 575 °C start and a 0.005 K⁻¹ coefficient. All parent β is available
for diffusionless transformation. The volume fractions at the preset
target are about 93.6% α′ and 6.4% retained β. Both phases inherit the
calculated parent composition. Exact retained β is sensitive to the adopted
coefficient and has no quantitative benchmark in this example. The model
accepts imposed rates above 410 and up to 525 K/s and targets from 25 to
575 °C. Slower cooling, mixed starting phases, tempering, and repeated
thermal cycles need additional transformation models.

To try Grade 9, edit **Composition** to 3 wt% Al and 2.5 wt% V with Ti as
the balance, then rerun the graph. The **Phase Viewer** shows the calculated
equilibrium at the schedule's quench target in mol%. The transformation node
marks the quench estimate unavailable because the Grade 5 calibration does
not cover Grade 9.

The Inspector shows the equilibrium result at the same target on a molar
basis. It also shows the acicular α′ observation, 0.2% proof stress,
approximate HV0.2, and elongation from [Fan et al.'s 1050Q thin-sheet
experiment](https://doi.org/10.1155/2016/7278267) for the 25 °C water-quench
case. These reference measurements were obtained on separate 0.7 mm sheet.
Its cooling curve and retained β fraction were not quantified for this
comparison. Strength and hardness predictions require a condition-matched
mechanical model and lath-scale microstructure. The exported node result
records both states, the phase-fraction bases, source references, and model
assumptions.

## Materials Project density and modulus

Processing requests default to `include_reference_properties: true`, with an
opt-out control in Processing. Create alloy and Optimize alloy's nominal phase
simulation both use the [bundled phase translation](matcalc-mp-translation-layer.md).
The exact thermodynamic source SHA-256 and phase model name select the inventory
entry. This includes all 69 deterministic mappings and 45 exact attributions.
Results record the selected crystal, decision, confidence, rationale, snapshot
checksums, and MP database version. Inventory counts describe the assessment.
Property coverage describes the molar amounts in the final equilibrium.

Each phase instance is checked against its nominal reference independently. A
maximum difference of 0.02 absolute atomic fraction per element allows transfer
of the reference atomic molar volume and elasticity as approximations. Linked
models with unresolved ordering cannot transfer translated properties. Pending
or non-crystalline entries carry no translated properties. A positive density
from the snapshot can be used offline, with supported local MatCalc DP density
taking precedence. Snapshot density reflects the recorded MP calculation.
Elasticity requires an independently validated stiffness tensor for the selected
material ID. Bundled Hill moduli alone are insufficient to validate stiffness.

A configured server-side key enables API requests after equilibrium completes.
Settings saves the key in the Git-ignored root `.env`. An optional API session
key takes precedence over that file, which takes precedence over the process
environment. Workers receive the selected key through their environment.
Credentials are not stored in job JSON, source snapshots, caches, result exports,
or worker logs.

For sources outside the bundled inventory, provisional reference screening starts
with the chemical system of components above 2 at%
in each final phase. Candidates must have positive density, be nondeprecated,
match a supported prototype's space group, and differ by at most 0.02 absolute
atomic fraction for every element. Supported constraints include FCC_A1 (225),
BCC_A2 (229), HCP_A3 (194), diamond (227), and Al2Cu C16 / theta (140). The pinned
MatCalc Al, Fe, and Ni assessments also supply source-specific constraints for
FCCAL, H_BCC, Mg2Si (225), and L1₂ gamma prime (221). An explicitly linked
disordered prototype can supply a labeled surrogate with unresolved ordering.
The screening remains provisional because distinct structures can share the
same composition and space group.

Candidates are ranked by composition difference, then energy above hull. Density
uses the highest-ranked candidate. Elasticity checks up to ten ranked candidates
and can select a different material. If none has usable elasticity, a targeted
summary search filters on `has_props=elasticity` and the prototype's space group
for both the original chemical system and the full phase chemistry, including
dilute elements. The same composition and structure checks apply to up to ten
additional candidates. If the initial summary could not supply a density
reference, a successful candidate from the targeted search can supply both
properties. Truncated responses are excluded from selection. Results retain
the individual reference IDs and query payloads.

Reference atomic molar volume is calculated as reference molar mass divided by
reference density. That volume is transferred to the CALPHAD phase as an explicit
approximation. Each phase's actual molar mass uses its equilibrium composition
and TDB atomic masses. With n_i the molar phase fraction, density is
sum(n_i M_i) / sum(n_i V_i), and volume fraction is n_i V_i / sum(n_j V_j).
All phases need density coverage; missing phases are never renormalized away.

Elasticity records must be nondeprecated and have a finite symmetric positive-
definite 6×6 tensor. The raw stiffness takes precedence, with the IEEE-format
stiffness used when raw stiffness is absent. If Hill bulk or shear moduli are
missing, both are calculated from the validated tensor using pymatgen. Reported
nonpositive or invalid moduli still exclude the record. Phase Hill moduli
are combined using volume-weighted Voigt and Reuss bulk/shear averages, then their
Hill mean. Young's modulus is E=9KG/(3K+G), and isotropic Poisson’s ratio is
ν=(3K−2G)/[2(3K+G)]. The result includes the Hill bulk and shear moduli and the
Reuss/Voigt Young's modulus range. Every phase needs elasticity and density
coverage for an aggregate modulus; partial coverage is reported without inventing
the missing contribution.

These are computed reference estimates for a fully dense isotropic aggregate,
with no correction for texture, porosity, processing temperature, pressure,
segregation, or defects. They are not calibrated engineering-property predictions.
The final screen always shows the density/modulus cards, including explicit
unavailable states and per-phase reasons. In particular, a summary record can be
nondeprecated while its elasticity record is deprecated or unstable; the latter
is rejected independently.

Sanitized API payloads, query parameters, retrieval timestamps, API metadata,
selected material IDs, candidate screening, coverage, assumptions, and mixture
inputs are saved with the result. A seven-day cache under
`workspace/reference-cache/materials-project/` avoids repeated queries. Failures
leave equilibrium results usable and do not expose request headers or exception
bodies. Tests use mocked responses and analytical mixture rules; live API checks
are separate. [Materials Project elastic constants](https://docs.materialsproject.org/methodology/materials-methodology/elasticity)

### Solid-solution screening fallback

`allow_screening_estimates` defaults to true and has a separate Processing
checkbox. When the phase-reference estimate is unavailable, screening results
are saved under `properties.screening` with their method and inputs.

Density screening uses the nominal bulk mole fractions and positive ground-state
pure-element densities retrieved from Materials Project. Ground-state candidates
must be nondeprecated and within 0.001 eV/atom of the hull. Reference atomic molar
volumes are mixed ideally: rho = sum(x_i M_i) / sum(x_i M_i / rho_i). Every element
needs coverage. This neglects excess mixing volumes and phase-specific structure;
it is not a matched-alloy or processed-condition density prediction.

The first modulus fallback works offline in the Al, Fe, and Ni families. It
estimates E = sum(x_i E_i) for each supported disordered substitutional FCC, BCC,
or HCP phase using that phase's equilibrium atomic fractions. Separate
composition sets such as `FCC_A1#1` and `FCC_A1#2` each contribute their own
modulus and molar amount. With complete coverage, `properties.screening.modulus`
reports the average weighted by equilibrium molar phase fractions and records
the phase estimates and their inputs. This is a screening approximation using
molar amounts in place of volume fractions and elastic tensors. If coverage is
incomplete and the dominant phase is supported and accounts for at least 50 mol%,
`properties.screening.matrix_modulus` records its estimate and molar phase amount.
Linked models qualify when the solver's substitutional site fractions for the
selected composition set agree across ordering sublattices within 1e-5. Active interstitial sublattices are
outside the model. The elemental inputs use Cu 120 GPa, Ni 207 GPa, and Zn 108 GPa
from the screening specification and pymatgen periodic-table values for other
elements. The export records the actual values and library versions. Mendeleev
lattice data support reference-structure flags. Fe, Co, Ni, Cr, and Mn trigger
magnetic uncertainty flags. Mn also has a reference-source warning. The estimate
omits temperature corrections and alloy interactions, with no validated error
bound.

If elemental interpolation is unavailable and an API key is configured,
Materials Project can supply a **host proxy** for the dominant supported
solution phase (at least 50% molar phase amount). Its reference is the most
abundant element in that phase with the same supported prototype and a
positive-definite, nondeprecated stiffness tensor. It describes the pure host.

Cards identify the method immediately below each number. The expanded section
separates phase-reference coverage from screening references and assumptions.
Disable screening to use phase-reference estimates only. Interpolation requires
an elemental modulus for every element present in the phase.

### Source-specific element choices

Family source metadata includes the actual ELEMENT declarations from its named
TDB (excluding VA). If the configured source file is unavailable, a manifest for that exact
version supplies the declared list while source availability remains false.
The picker hides elements absent from that source and the base metal, and clears
unsupported selected additions and bounds when switching family or source.
Manually imported TDB metadata replaces the family list for the active manual
selection. This is element availability, not assessed interaction coverage.

## Local MatCalc DP density adapter

`use_physical_density` defaults to true and is independent of the Materials Project
checkbox/key. The named `physical_data.pdb` is resolved under the configured
source root, or `RUTILE_PHYSICAL_DATABASE` can specify another local path. Original
bytes and the adjacent source description are copied to the run folder and pinned
by SHA-256. The source collection is never modified. Derived model details are
saved in `physical-density-model.json`; parameter source functions, weights,
annotations, mapping rule, temperature and units are also exported per phase.

The adapter parses FUNCTION and DP records using pycalphad's restricted expression
parser, not arbitrary Python evaluation. It supports single-interval polynomials
and referenced functions, converts kg/m³ to g/cm³, and rejects temperatures outside
any involved function's declared bounds. The known DTMNBCC decimal comma is
recorded as a syntax conversion; an identical duplicate M6C parameter is deduped.
Unknown syntax, conflicting duplicates, unresolved functions, and nonpositive
endmember or resulting densities are unavailable, never zero.

The implemented subset is a CALPHAD-type **density expansion**, not ideal
atomic-volume mixing: rho_phase = sum(x_i rho_i(T)) +
sum[x_i x_j (x_i-x_j)^k L_ij,k(T)]. Only explicit endmembers and applicable binary
Redlich-Kister interactions are used. Generic wildcard defaults (including the
source's Fe-density substitutions for other elements) are deliberately excluded.
This interpolation has not been benchmarked against MatCalc itself or measured
alloy densities; source ranges do not establish experimental applicability.

Initial registry rules support FCC_A1, BCC_A2, HCP_A3, LIQUID, and diamond
substitutional models, plus explicit HCP_ZN and SI_DIAMOND_A4 aliases. Thermodynamic
models must have a unit-ratio substitutional sublattice, optionally followed by
one inert VA-only sublattice with the expected FCC/BCC/HCP ratio. An inert
vacancy sublattice can be collapsed when the thermodynamic source uses a
single-sublattice representation. Interstitial, vacancy-rich, compound-species,
and general multisublattice models are not yet supported. Missing endmember
coverage rejects a phase even if its generic wildcard could provide a number.

When solved site fractions establish a disordered state, the local density
model uses the linked parent at the actual phase composition and temperature.
The result records the ordering evidence and the **solved disordered parent**
mapping. With screening/approximations enabled, an ordered phase can use its explicitly
linked disordered parent's density model at the actual phase composition. This
is labeled **parent-phase approximation** and does not establish its ordering
state or model an ordering-induced volume change. Disabling screening rejects
that approximate mapping. Phase identities remain unchanged in equilibrium
results.

A supported local DP density takes precedence over an MP reference density.
Remaining phases can use existing MP reference densities if enabled. Total
alloy density uses actual phase molar masses and volumes; every phase needs
coverage. Elasticity averaging uses those same volumes where available, but the
PDB supplies no elastic constants and does not fix missing modulus coverage.
There is no pressure, porosity, texture, or defect correction. API-free local
calculations are supported; unsupported phases remain explicit rather than
being replaced by the base metal.

## Alloy Studio density and transformations

The Density node can aggregate assessed phase volumes or use elemental
density records for an additive-volume estimate. On a mass basis,
`density = 1 / sum(mass_fraction_i / elemental_density_i)`. For at%
inputs, elemental molar masses convert atomic fractions to mass fractions.
The elemental route assumes additive volumes at the stated reference condition,
so it does not resolve excess mixing volume or phase-specific density.

Magnesium Starter calculates Mg–3 wt% Al equilibrium at 250 °C and 101325 Pa
using the bundled MatCalc Mg assessment. At that setpoint the assessment
returns one HCP solution phase, and the bundled physical data supply MatCalc
DP density endmembers for its composition. Density uses the calculated phase
mass and volume, as it does for multiphase workflows.

Elasticity can use a single phase’s elastic constants without density data. A
multiphase Voigt–Reuss–Hill estimate uses applicable constants and phase volume
fractions from Phase Assignment.

Martensitic Transformation applies the athermal Koistinen–Marburger relation
to a verified single parent with a configured model label, transformation-start
temperature, coefficient, and cooling-rate range. The parent and product retain
the parent composition because the model assumes no solute partitioning. A
heat-treatment schedule supplies the preceding anneal and the quench target.
The Grade 5 example binds this model to Ti–6 wt% Al–4 wt% V, single disordered
β, and the fast-quench scope above. To transfer it to another system, provide
a matching assessment and calibrate the parent, temperature, pressure, rate,
and composition scope for the new conditions. The output is a Phase Set with a
volume-fraction basis. Phase Viewer can display both the modeled quench and the
equilibrium Phase Set. Phase Assignment and the current equilibrium-based
density, tracer, and optical branches require assessed equilibrium phases.

The Koistinen–Marburger relation was developed for austenite-to-martensite
transformation in Fe–C alloys and plain carbon steels. This node can use a steel
calibration within an applicable fully austenitic, athermal quench regime.
[Koistinen and Marburger](https://doi.org/10.1016/0001-6160(59)90170-1)

The Ni–Al example uses Precipitation Kinetics for normal γ′ formation from the
γ matrix. A separate nickel alloy with a measured, diffusionless
transformation would need its own parent model and fraction calibration.
[Ni-based superalloy γ′ observations](https://pmc.ncbi.nlm.nih.gov/articles/PMC7288281/)
