# Backend verification

Run the suite from the repository root with `.venv/Scripts/python.exe -m pytest`
(or `.venv/bin/python` on other platforms). Tests cover catalog selection, API
validation/security, synthetic regular-solution equilibria and binodal boundaries,
mass balance, boundary-distance culling, branch continuity, single-phase coverage,
and job storage/status behavior. A Windows-specific regression exercises an actual
reader lock during JSON replacement. The synthetic benchmark is not validation
against a published alloy diagram.

Hull-seeded tie lines are checked against the analytical symmetric regular
solution at 500 and 1,000 K (1e-4 absolute mole-fraction tolerance), with no
miscibility gap above its critical temperature. Real spawned-worker tests compare
serial and parallel results. A synthetic partitioned order/disorder assessment
checks exact symbolic duplicate removal while retaining a model differing by
0.001 J/mol; equilibrium energies agree within 1e-5 J/mol to allow solver residuals.
Boundary-seed retry tests preserve other solved temperatures after a local failure.

Automatic-temperature tests compare ten liquidus brackets against an analytical
ideal binary solution (0.3 K absolute tolerance, including the 0.25 K numerical
bracket), check the padding and bounded failure cases, and verify that documented
limits and resolved settings survive the worker/API workflow.

Keep fixtures small and redistributable; ordinary tests require neither external
database collections nor credentials. Live browser/worker checks are documented in
`scripts/README.md`.

The workflow optimizer test uses the analytical ideal-melting binary to check a
target liquid fraction against the lever rule with 1e-4 absolute fraction
tolerance. It also checks counted candidates and reuse of the selected composition
in a downstream equilibrium job. The refinement regression checks that a second
competitive local optimum receives samples after the first region is narrowed.

Processing regressions use the synthetic ideal-melting fixture and analytical
Arrhenius tracer diffusion. They check half-maximum
nominal composition, exact fixed-composition amounts and rejection of ranges,
mass/atomic conversion (1e-12 absolute mole-fraction tolerance), phase and elemental balance (1e-5),
complete-melting enforcement, unsupported routes, source conversion/ordering,
mobility fallback overrides and conflicts, API origin checks, and worker artifacts.
Bundled-source regressions verify original-file checksums, default
named mobility pairing, physical-data availability, and isolation of explicit
source overrides. API tests verify that key status reveals only the configuration
source, invalid saves preserve the current key, and clearing a saved key restores any
process-environment key.
Arrhenius diffusivities use a 1e-4 relative tolerance to accommodate Kawin 0.5's
8.314 versus pycalphad's 8.3145 gas constants. See [processing](../../docs/processing.md).

The steel regression uses the bundled MatCalc Fe 2.062 assessment for 0.40 wt%
carbon. It checks liquid at the melt point, austenite during cooling and ferrite
plus cementite at 298.15 K. Carbon balance uses a 1e-5 absolute mole-fraction
tolerance. The final cementite amount must agree with the carbon lever rule
within 1e-4 absolute molar phase fraction. The test also checks source pinning
and the recorded phase exclusions. [Steel phase policy](../../docs/processing.md#plain-carbon-steel-equilibrium)

The Cu–Ni–Sn example regression checks solid, liquid, and mixed phase
assemblages in a schedule for Cu–15 at% Ni–5 at% Sn. The setpoints bracket the
DSC onsets reported by Yu et al. (2019) at that composition.
[Example scope and benchmark](../../examples/README.md#cunisn)

Property-reference tests are offline and check composition plus prototype
screening, deprecated/unstable tensor rejection, analytical density and volume
fractions, Voigt/Reuss/Hill ordering, missing-data behavior, cached API responses,
and credential sanitization. Coverage regressions check separately ranked
elasticity references, filtered search after a truncated summary, source-specific
prototype rules, and stiffness-derived Hill moduli against an isotropic 80 GPa
case to within 1e-4 GPa. Live API data is not used in ordinary tests.
The processing worker also checks that a synthetic FCC miscibility gap exports
separate modulus estimates and a molar-weighted alloy screening value. Linear
atomic interpolation and the lever rule give the bulk interpolation analytically,
with a 1e-3 GPa tolerance for equilibrium balance residuals. The isotropic
reference result also reports Poisson’s ratio from the Hill moduli.

Phase-assignment regressions use two synthetic composition sets with the same
solver model. They check distinct phase instances, condition-matched attached
properties, a 1e-12 g/cm³ numerical tolerance for analytical mixture density,
and preservation of an explicit MP ID when structure screening rejects its
property transfer. The MP response is a fixture.

Physical-density tests use synthetic functions and explicit DP endmembers,
analytical binary interaction terms (1e-12 g/cm³ absolute numerical tolerance),
unit conversion, declared temperature bounds, duplicate handling, wildcard
exclusion, registry compatibility and optional parent approximation rules.
An API-free integration test verifies aggregation and retained derivation.
These are implementation/scientific consistency tests, not a comparison to MatCalc
executables or published alloy measurements.

Additional tests cover Scheil mass conservation, precipitation preset matching
and microstructure exchange, scoped aluminum flow and fracture gates, optical
color calculations, and research proposal and host workflows. These are not
family-wide validation or evidence of transfer to a new alloy condition.

Mechanical tests use a synthetic Voce tensile trace with a known hardening law
to check proof stress, engineering peak stress, fitted hardening and the
conditional Vickers estimate. They also exercise strain units, incomplete
traces and validation of inputs. Reference-lookup tests check that separate
measurements survive and that every reported addition matches. The aluminum
looping test reproduces the first calculated Orowan increment in Seidman et al.
Table 1 within 1 MPa using rounded radius and volume fraction. The FCC tests
reproduce published NiCoCr and CoCrFeNiPd calculations within 1 MPa and
exercise out-of-domain and missing-data paths. The reported experimental
discrepancies are recorded separately. Experimental verification
of the current scoped model and its transfer to new alloys belongs to the [mechanistic workflow](../../docs/mechanical-properties.md#model-inputs-and-experimental-checks).
