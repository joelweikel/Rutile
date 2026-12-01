# Mechanical properties

## Planned prediction for new alloys

Rutile will calculate a plastic flow curve from the processed microstructure.
The same constitutive model will supply yield strength, a hardness estimate,
and the tensile response up to the peak load. A fracture or damage model will
account for premature failure when it can limit that peak.

1. **Calculate phases.** Use an applicable CALPHAD assessment for the phase
   identities, compositions, and amounts at relevant processing stages. Keep
   the fraction basis explicit and use phase molar volumes when converting
   molar amounts to volume fractions.
2. **Calculate the processed state.** Use the thermal and deformation history
   to model the mechanisms relevant to the route. Solidification, grain
   growth and recrystallization, precipitation kinetics, and deformation and
   recovery can determine grain size, matrix solute content, precipitate size
   and spacing, phase morphology, texture, and dislocation density.
   [Kawin precipitation and strengthening example](https://kawin.org/docs/02-examples/strength/)
3. **Calculate the flow curve.** Use the matrix and second-phase state,
   elastic constants, slip geometry, and applicable strengthening mechanisms
   to establish the initial resistance to plastic flow. Evolve that resistance
   with a constitutive hardening law at the specified test temperature and
   strain rate. Reuse equations across alloy families where the same mechanisms
   apply. [Solid-solution strengthening in aluminum](https://doi.org/10.1038/nmat2813) · [Dislocation-based hardening in dilute alloys](https://link.springer.com/article/10.1007/s11661-024-07475-9)

### Yield, hardness, and tensile peak

- **Yield strength.** Use the modeled tensile response and the applicable
  yield definition, such as the 0.2% offset intersection for proof stress.
- **Vickers hardness.** In a suitable plastic indentation regime, estimate
  hardness from the true flow stress at a representative plastic strain.
  A Tabor-type estimate is `HV ≈ C × σ_flow(ε_rep) / 9.80665` with flow
  stress in MPa. Use a constraint factor `C` and representative strain
  `ε_rep` appropriate to the indentation and material response. Values near
  3 and 0.08 are approximations that require validation. [Representative strain in Vickers indentation](https://doi.org/10.1016/j.actamat.2010.08.010)
- **UTS when necking controls.** Calculate the peak engineering stress,
  `max(F / A₀)`, using the original cross-sectional area `A₀`. For
  approximately incompressible, rate-independent uniform tension, the
  Considère criterion identifies the peak when the true work-hardening rate
  falls to the true stress. [Maximum load in a tensile test](https://ocw.mit.edu/courses/3-11-mechanics-of-materials-fall-1999/d4ea545640f151bb66e6d8bc0ba55ed4_MIT3_11F99_ss.pdf)

### UTS estimated from measured hardness

Measured hardness can constrain one point on the flow curve. With an
independently established hardening law for the applicable alloy family and
condition, use that point to set the flow stress scale and calculate the
tensile peak. A published hardness-to-UTS conversion can also provide a
secondary estimate within its validated material, hardness scale, and range.
Record the test method and load, material condition, and conversion uncertainty.
A single hardness value leaves the hardening rate undetermined. When hardness
and UTS are both calculated from the same flow curve, agreement between them
is an internal consistency check. Independent validation requires a
measurement. [ISO 18265 hardness conversions](https://www.iso.org/standard/53810.html)

### Fracture-limited tensile peak

For a known crack under small-scale yielding, use crack size, geometry, and
condition-specific toughness to calculate the load for crack initiation. If
unstable fracture occurs while the tensile load is still rising, that failure
sets the specimen's peak load. With stable crack growth or substantial
plasticity, calculate the load history with an applicable elastic–plastic
fracture or ductile damage model, such as a void nucleation, growth, and
coalescence model. The peak can occur after damage begins. Keep the predicted
specimen peak load and fracture toughness as distinct outputs. [NASA fracture mechanics handbook](https://standards.nasa.gov/sites/default/files/standards/NASA/REVISION/0/2023-12-14-NASA-HDBK-5010-Vol-2-Rev-Final.pdf) · [Ductile tearing experiments and modeling](https://link.springer.com/article/10.1007/s10704-023-00701-2)

### Model inputs and experimental checks

Use published equations and applicable material parameters to build the
model. Use targeted experiments to calibrate physical parameters when needed.
First test the constitutive response with a measured microstructure. Then
test the full workflow using the calculated microstructure for the same
processing history. Compare grain size, phase fractions, and precipitate
sizes against microscopy or diffraction. Compare the flow curve against
tensile tests, hardness against matching indentation tests, and fracture
against tests with documented flaws or specimen geometry. Reserve independent
conditions, chemistries, or routes for testing transfer where relevant.
Record sources, validity ranges, and uncertainty. If a required mechanism or
input is missing, identify the affected output and the gap.

## FCC solid-solution strengthening

Open **Mechanical properties → FCC solid-solution strengthening**. Load the
NiCoCr or CoCrFeNiPd reference, or supply a JSON record for the processed matrix. The
calculation estimates the shear stress needed to move an edge dislocation
through the size fluctuations of a random substitutional FCC solution.
For an isotropic, randomly textured polycrystal it also reports the
tensile strengthening increment using a Taylor factor of 3.06.
The export includes material condition, test rate and temperature, source
for each physical input, model constants, thermal barrier and applicability gaps.
[Yin et al., equations 2–3](https://doi.org/10.1038/s41467-020-16083-1)

Use matrix atomic fractions, lattice parameter in Å, cubic elastic constants
in GPa and a misfit volume in Å³/atom for every matrix species. Each misfit
is the species' partial atomic volume relative to the mean **at that
multicomponent composition**. The concentration-weighted misfits must
sum to zero within rounding. These inputs can capture how a third or fourth
element changes the volumes and stiffness of the other constituents. Pure-element
volumes and binary coefficients alone cannot establish those changes.
The calculation requires evidence for the disordered matrix and dissociated
dislocation core. Grain boundaries, stored dislocations, precipitates and
chemical ordering require separate contributions. The implemented thermal
branch covers stress ratios down to 0.3 and the supported Zener anisotropy
range is 0.5 < A < 4. [Thermal activation](https://doi.org/10.1016/j.actamat.2016.07.040) · [Anisotropic elasticity](https://doi.org/10.1088/1361-651X/ab60e0)

For equiatomic NiCoCr at 300 K and 0.0005 s⁻¹ the shipped record gives
64.0 MPa resolved shear stress and a 195.8 MPa random-polycrystal equivalent.
The published model gives 195 MPa using rounded inputs. An independent
single-crystal experiment reported 69 ± 3 MPa for slip, about 5 MPa above
the calculation. This comparison covers one chemistry and loading condition.
[Published inputs and model result](https://doi.org/10.1038/s41467-020-16083-1) · [Single-crystal tensile tests](https://doi.org/10.1080/21663831.2018.1478331)

For equiatomic CoCrFeNiPd at 293 K and 0.001 s⁻¹ the calculation reproduces
the published random-matrix tensile increment of 495 MPa. The tensile test
gave 410 MPa for a specimen with 135 µm grains, an 85 MPa overestimate
even before adding grain-boundary strengthening. This record uses the authors'
Vegard-law apparent volumes and quinary DFT stiffness. The experiment found
local composition fluctuations. Those fluctuations are outside the random-matrix
model. The UI and exported JSON include the experimental comparison for each
unmodified reference record. [Model and inputs](https://doi.org/10.1080/21663831.2020.1739156) · [Tensile tests and microscopy](https://doi.org/10.1038/s41586-019-1617-1)

`GET /api/mechanical/fcc-strength/nicocr` and
`GET /api/mechanical/fcc-strength/cocrfenipd` return the example requests.
`POST /api/mechanical/fcc-strength` evaluates the supplied record. A
composition or temperature change requires matching material parameters.

## Look up reported strength

**Mechanical properties → Look up reported strength** returns individual
source rows for the requested additions in wt% and processing class when
the pinned Al or steel table is installed. Each row retains its identifier,
reported chemistry and available yield and UTS values. No match leaves
the result unavailable. Different products and test conditions can share
a processing label. The existing `POST /api/mechanical/strength` route now
returns `references` and leaves `strength_mpa` null.
[Aluminum table](https://data.mendeley.com/datasets/b6br4yk6r3/1) · [Steel table](https://data.mendeley.com/datasets/jmwb9ddd43/1)

## Analyze a tensile trace

Open **Mechanical properties → Analyze a tensile trace** from the main menu.

The tensile-analysis API accepts a locally available reference specimen or a
single monotonic uniaxial tensile trace. The local reference
choices use the downloaded 6061-T651 bar, HCT590X sheet, and Inconel 625 specimens
under `workspace/reference-data/` (or the configured workspace). Uploads are available
for any alloy with an engineering tensile curve.

Use UTF-8 CSV or TSV with a header such as `engineering_strain,stress_MPa`.
Select fraction (mm/mm) or percent strain and enter the alloy and processing
condition. Keep the original test sequence. Optional test temperature and strain
rate are recorded as test conditions. A supplied Young’s modulus uses the strain
zero in the input file. Otherwise a linear regression estimates the modulus and
zero from the initial loading segment. Its result depends on the quality of the
strain measurement and the portion of the elastic range recorded. A supplied shear modulus enables isotropic
Poisson’s ratio from the two moduli. Alloy Studio’s equilibrium property results
also derive isotropic Poisson’s ratio from the Hill bulk and shear moduli when
both are available.

The first maximum engineering stress sets the end of the uniform-deformation
approximation. The maximum is labeled UTS when the trace shows a clear subsequent
load drop and a recorded peak otherwise. Proof stress is the interpolated 0.2%
offset intersection. The outputs are exploratory calculations from the test trace.

Through the peak, true stress is engineering stress times one plus engineering
strain. True plastic strain is log(1 + engineering strain) minus true stress
divided by Young’s modulus. The Voce saturation law is fit in the uniform plastic
range. The result includes its parameters, stress RMSE and fit range. Fitted UTS
is available when modeled engineering stress peaks inside that range.
Vickers hardness requires a source, test force in kgf, representative
true plastic strain within the fitted interval and a condition-matched
constraint factor. Without these the trace still supplies its tensile metrics. The fit and
its residual describe the supplied test. Grain evolution and fracture require
additional models and data.
[Voce hardening](https://www.sandia.gov/files/sierra/SM_LAME_5_28/main/models/j2_plasticity.html)
· [Vickers representative strain](https://doi.org/10.1016/j.actamat.2010.08.010)

Each analysis saves the source bytes, SHA-256, material condition, fit settings
and versions with the calculation job. Export JSON preserves the trace,
derived metrics, model estimates, and warnings. The plot supports pointer
inspection and keyboard navigation with the arrow, Home and End keys.

The fitted engineering peak also gives a fitted uniform elongation. To report
measured permanent elongation after fracture, provide the original gauge length
and the gauge length measured after reassembling the fractured pieces.

## Aluminum mechanical workflow

Connect a precipitation result or imported Microstructure to **Aluminum
Mechanical Properties**. Use a process- and test-matched calibration and set
the validity ranges in the downloadable record. Each present particle population
requires a supported obstacle model. For measured or modeled
θ′ disks in binary Al–Cu, set its obstacle `model` to `theta_prime_plate` and
supply the sphere-equivalent radius, disk diameter-to-thickness ratio and volume
fraction in the microstructure. [Plate bypass model, equation 9](https://arxiv.org/abs/1804.09634)

For a dilute dispersion of spheres with documented dislocation looping, use
`spherical_orowan`. It takes the population's 3D mean radius and volume
fraction, the matrix shear modulus, Burgers vector and Poisson's ratio.
`spherical_orowan_scope` carries the evidence source, applicability, confirmation
of random dilute dispersion and glide looping, the orientation, and inclusive
radius (m), volume-fraction, temperature (K) and strain-rate (s⁻¹) ranges.
The equation supplies a shear increment; the flow model applies the Taylor
factor once. The implemented spherical spacing approximation is limited to
the published dilute range, up to 0.75 vol% for a population. Shearable particles, mixed cutting and looping near peak aging,
and high-temperature climb require separate evidence and models.
The observed transition radius in Al–Sc is specific to that system.
[Seidman et al., equations 5–6 and TEM observations](https://doi.org/10.1016/S1359-6454(02)00201-X)

For two or more solutes the flow calibration must also provide
`flow.validity.joint_solute_coverage`. Each entry identifies a source, the
covered `solute_mole_fraction` interval for **each** active solute and a
`total_solute_mole_fraction` interval. Equal lower and upper bounds specify
a single measured matrix chemistry. The source must support the combination
and its processing history. Separate binary maxima cannot establish this
coverage. The solute term still uses Labusch superposition, so a regime
controlled by co-clusters needs a cluster mechanism. [Al–Mg–Si co-cluster strengthening](https://www.sciencedirect.com/science/article/pii/S1359645412002881)

The node calculates a necking-limited or pre-necking-rupture-limited tensile
peak from the calibrated response. Optional inputs add a sourced,
condition-calibrated particle transformation stress and a linear hardening
tail to the Voce law. If the response is still rising at the calibration limit,
the node reports the endpoint separately. With an independently determined mode-I
toughness and specified flaw geometry it also estimates critical remote stress
for crack initiation. [Aluminum coverage and validation](aluminum-family-modeling.md)

## Where additional validation would improve predictions

- **Proof stress and UTS.** The local 6061-T651 archive contains complete
  uniaxial traces across nine lots and six temperatures. Hold out whole lots
  and temperatures when testing a transferable hardening model. Fitting a
  separate Voce law to each held-out trace only tests curve characterization.
  [Shields tensile archive](https://doi.org/10.17632/rd6jm9tyb6.1)
- **Aging and hardness.** EN AW-2618A has tensile tests, measured elastic
  moduli, S-phase radii and Brinell hardness series. Match the starting
  temper and the complete aging schedule before combining these sources.
  Brinell measurements need a Brinell indentation model. For the Vickers
  branch, reserve independent measurements at the calibration load.
  [Tensile data](https://zenodo.org/records/10377164) · [Particle radii](https://zenodo.org/records/7625259) · [Brinell data](https://zenodo.org/records/6787085)
- **Cast aluminum UTS.** Matched A356 experiments found a stronger dependence
  of UTS and elongation on microporosity than of yield stress. A cast-alloy
  peak-load prediction needs defect-sensitive failure inputs and specimen
  geometry when damage precedes diffuse necking. [A356 casting study](https://www.sciencedirect.com/science/article/pii/S0921509307002158)
