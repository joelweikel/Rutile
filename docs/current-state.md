# Current capabilities and limits

Rutile is a local CALPHAD and materials-modeling application. The workflows
below describe what is available today; the [roadmap](roadmap.md) describes
remaining work. A completed calculation is not by itself experimental
validation or evidence that the selected assessment applies.

## Phase diagrams

The phase-diagram screen maps a cataloged binary relationship at fixed
pressure. It uses the preferred assessment by default and can open saved
binary results from Data. It supports automatic or manual temperature limits,
live partial previews, cancellation, independent sample checks, interactive
inspection, and JSON export. Unresolved equilibria, unverified regions and
disagreements are reported separately. Published alloy-diagram validation is
still outstanding.
[Methods and limits](phase-diagrams.md)

## Alloy Studio

The native node editor runs connected calculations in separate jobs. It offers:

| Node or input | Available behavior | Main limits |
| --- | --- | --- |
| Composition, Processing Schedule and file inputs | Multicomponent fixed composition in mass or atomic basis, ordered thermal events, and thermodynamic, mobility and physical-data selections. | Source element lists do not establish assessed interaction coverage or compatibility. |
| Equilibrium Along Schedule | Material-point equilibrium at thermal setpoints, including an optional fully liquid melt and sampled equilibrium cooling. | An equilibrium cooling or quench result is not a kinetic solidification or quench prediction. |
| Binary Phase Diagram | Maps a connected two-element system at fixed pressure and saves the result to Data and renders an Image. | The map covers the full binary composition axis using the connected assessment. |
| Composition Optimizer | Samples one addition, refines around competitive local optima, and streams the objective vs composition. Supports density or final equilibrium phase fraction, with an optional minimum phase-fraction constraint. | Rankings cover feasible candidates with complete estimates. Optimized Composition can drive a downstream input. |
| Phase Assignment and Phase Viewer | Inspect phase amounts and compositions and attach screened references or local phase properties. Optional research can find missing density and elasticity evidence. | Identity and property applicability are separate; some phases lack usable properties. |
| Density | Phase-mass and phase-volume aggregation or a composition-based additive-volume estimate from elemental data. Supports sourced porosity. | Requires volumes for all phases or all elemental inputs. The additive-volume route omits excess mixing volume. |
| Elasticity | Isotropic Voigt–Reuss–Hill bulk, shear, and Young’s moduli from a Final Phase Set. | Requires applicable elastic constants and volume fractions in multiphase states. |
| Tracer Diffusivity | Kawin tracer coefficients using the final phase state and a compatible mobility file. | Availability depends on phase models and compatible mobility data; a reference-only fallback is labeled. |
| Scheil Solidification | Classic multicomponent Scheil history, including phase and liquid compositions and amounts. | Assumes a mixed liquid and no solid diffusion. It does not produce grain size, porosity, or a complete cast microstructure. |
| Martensitic Transformation | Athermal Koistinen–Marburger estimate for a configurable single parent, composition, and imposed quench regime. | Competing transformations, heat transfer, and mechanical predictions require other models. |
| Precipitation Kinetics | Kawin isothermal kinetics from a compatible solutionized phase state, an aging hold, mobility and supplied model parameters. | A homogeneous matrix, no initial precipitates, fixed shape and bulk nucleation are assumed. General quenching, heterogeneous nucleation and non-isothermal aging are not modeled. |
| Import Microstructure and Microstructure | Import measured or modeled microstructure records and inspect the samples and output a schematic Image. | Particle positions and section geometry are illustrative, not reconstructed microscopy. |
| Calibrated FCC Mechanical Properties | Conditional flow, proof stress, hardness and other available metrics from a precipitation result or imported microstructure and a matched calibration. | Inputs and model validity are condition-specific. Grain state, particle mechanisms, hardening and fracture data may be missing; no general new-alloy prediction is established. |
| Strengthening Contribution and Strengthening Aggregation | Independently calculate calibrated solid-solution, particle-bypass, grain-boundary, and dislocation increments; combine matching contributions into an initial flow stress estimate. | Parameters, phase, stress basis, and material condition must match. |
| Text to Image and Set Project Icon | Render text as an Image and use any connected Image as the persistent project icon. | Default thumbnails summarize the saved workflow layout. |
| Phase Colors and Spectral Color | Assign reference swatches or calculate polished phase and surface color from supported spectra; optionally run local DFT for supported structures. | Spectrum and structure coverage is limited. Etched colors are assigned references, not predicted etching. |

**Al-Cu Advanced Features** includes separate casting and aging branches. Its mechanical
node consumes the **AA168 microstructure (TEM)** input and bundled AA168
calibration; it is not connected to the Composition or Precipitation Kinetics
nodes. Changing the composition or schedule does not update that measured
microstructure or mark the mechanical branch stale. Use a condition-matched
microstructure and calibration for another case. The exploratory bulk θ′
precipitation run does not reproduce the observed heterogeneous nucleation.
[Aluminum workflow](aluminum-family-modeling.md) ·
[Processing](processing.md) · [Precipitation](precipitation.md) ·
[Spectral color](optical-colors.md)

## Guided setup and tensile analysis

**Project** offers Create alloy and Optimize alloy forms. They
can submit an equilibrium phase simulation using the specified composition or,
in Optimize alloy, a nominal composition. Optimize alloy does not run an optimizer or evaluate the entered objectives and property limits.
[Processing](processing.md)

The standalone Mechanical properties screen is hidden from the main menu.
[Mechanical methods and benchmarks](mechanical-properties.md)

## Sources, results and portability

The bundled MatCalc sources include Al, Fe, Mg, Mo, Ni and Ti assessments,
their named mobility companions, and physical density data. The bundled
Materials Project identity snapshot covers the pinned Al, Fe and Ni
assessments; provisional searches may support other compatible phases.
Identity is not proof that a property transfers to a particular composition
or condition. [Source and reference methods](processing.md)

The browser stores Alloy Studio projects with their graphs, icons, and available
local jobs. A `.rutile` export includes the workflow definition and icon. Run
results and uploaded sources are separate. Use an available assessment or
reselect custom source files before rerunning on another installation. The Data
catalog stores reusable binary diagrams. Interrupted jobs end at server shutdown.
[Interface guide](ui-ux.md#alloy-studio-workflows)

Independent checks and documented synthetic tests establish selected numerical
and software behavior; independent, condition-matched experimental validation
and demonstrated transfer remain necessary for alloy design.
[Verification scope](../backend/tests/README.md)
