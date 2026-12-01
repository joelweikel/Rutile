# Included equilibrium examples

## Al–Cu

[`AlCu-21Kro.tdb`](AlCu-21Kro.tdb) encodes the binary Al–Cu thermodynamic reassessment by A. Kroupa, O. Zobac, and K. W. Richter, *Journal of Materials Science* 56 (2021), 3430–3443. It includes liquid, solid solutions, and intermetallic phases. [Original assessment](https://doi.org/10.1007/s10853-020-05423-7)

Bengt Hallstedt prepared the TDB for the SGTE binary collection. Rutile includes an unmodified copy under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The SHA-256 is `bd06016e51db2bef626a65b9f3a00b660e9b1c8a7c8c10e4d0ad8867809c62e4`. [SGTE collection publication](https://doi.org/10.1016/j.calphad.2025.102833)

See the [Al–Cu walkthrough](../docs/phase-diagrams.md#included-alcu-example).

## Cu–Ni–Sn

[`CuNiSn-03Mie-rutile.tdb`](CuNiSn-03Mie-rutile.tdb) encodes the ten-phase,
Cu–Ni-rich thermodynamic assessment by J. Miettinen, *Calphad* 27 (2003),
309–318. Rutile transcribed the numerical parameters and phase models from
Table 3 and §4 and used SGTE unary functions. The source scopes the model to
the Cu–Ni side, up to 38 wt% Sn (approximately 0.25 mole fraction). Its
low-temperature phase equilibria and very-high-temperature gamma stability
have documented limitations. This example covers equilibrium phase amounts and
compositions. Mobility, aging kinetics, and mechanical properties require
additional sources and models.
[Miettinen assessment](https://doi.org/10.1016/j.calphad.2003.10.001) ·
[Later reassessment](https://doi.org/10.1016/j.calphad.2021.102344)

**Run in Alloy Studio.** Import the TDB using a **Thermodynamic File** node
and connect it to the **Assessment** input on **Equilibrium Along Schedule**.
Set **Composition** to Cu balance, 15 at% Ni, and 5 at% Sn. Choose **Arc melt,
then cool**, with initial and cool-to temperatures of 926.85 °C (1200 K),
a melt temperature of 1126.85 °C (1400 K), and three cooling points.
At 101,325 Pa the melt is liquid, the 1026.85 °C (1300 K) state contains
FCC and liquid, and the final state contains FCC and gamma.

For that composition, a material-point sweep at 101,325 Pa gives incipient
melting at about 945.5 °C and complete melting at about 1098.8 °C. Yu et al.
report DSC onsets of 942 °C on heating and 1096 °C on cooling. The DSC
values come from finite-rate experiments. This comparison covers one
composition. [Yu et al., Table 2](https://doi.org/10.1016/j.matdes.2019.107641)

**Provenance.** Dinsdale's unary functions come from Bengt Hallstedt's SGTE
encodings `CuNi-87Jan.tdb` and `NiSn-03Mie.tdb`. Two apparent print errors
follow the cited binary datasets. The Ni–Sn liquid L0 coefficient uses
`386.8963*T` from `NiSn-99Gho.tdb`, and the Cu–Sn gamma L1 term uses
`135.367*T` from `CuSn-02Mie.tdb`. The SGTE files are distributed
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Retain attribution to the source assessments and Hallstedt and indicate
changes when reusing this transcription. The journal article retains its
publisher's terms. The TDB SHA-256 is
`261aa1e60ce5da6bfab08cc0200d825e3cbcf33a9ddb5dcf50cf4c3d9933df15`.
[SGTE collection publication](https://doi.org/10.1016/j.calphad.2025.102833)

## Re–W

[`ReW-00Liu-LB.tdb`](ReW-00Liu-LB.tdb) encodes the Re–W thermodynamic assessment by Z.-K. Liu and Y. A. Chang, *Journal of Alloys and Compounds* 299 (2000), 153–162, included in Landolt–Börnstein Volume 5. Bengt Hallstedt prepared the dataset on March 20, 2016, and updated it for GES6 on February 5, 2021, according to its header.

Rutile includes an unmodified copy from the SGTE binary collection under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit the original assessment and Bengt Hallstedt's [SGTE collection publication](https://doi.org/10.1016/j.calphad.2025.102833) when reusing the dataset, retain attribution, and indicate any changes. The SHA-256 is `d374ef87267bcebeb4c0bc9329c20dea5b669ed49fa13d9894c0ce8af135c4b0`.

The file warns that it uses older Re unary data for HCP, BCC, and liquid. Its inclusion supports reproducing the display example and does not establish suitability for every calculation or experimental accuracy. See the [Re–W walkthrough](../README.md#try-the-included-refractory-phase-diagram).
