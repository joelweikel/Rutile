# Database management

The catalog records source identities, suitability evidence, and selection decisions.
See the [roadmap](roadmap.md) for remaining browser controls and validation.

**Data** is the catalog for all three screens. Drop files onto Data or choose
**Import files** to review the batch. **Phase Diagrams** offers the same
dialog for TDBs, and Studio's Thermodynamic File node also registers its
uploads here. **Source folders** registers an external directory and
**Scan folders** refreshes it. Scans index `.tdb`, `.tbd`, `.ddb`, and `.pdb`
files. **Add to Studio** inserts a compatible source or node into the graph.

Select elements on the periodic table to see systems containing every selected
element. Each cell counts distinct matching systems that contain that element.
Black means zero and baby blue means one. Higher counts darken toward deep
blue. Expand **Thermodynamic Assessments** to see source files or expand a
relationship to choose its preferred version. The first available version
gets a default that later imports preserve. A preferred saved diagram can
coexist with a preferred TDB for new Studio calculations.

Each immutable TDB is identified by its source checksum. The parsed file
supplies one integrated solver assessment. Multiple relationships reference
that assessment and its original bytes. The index uses exact mixed Gibbs
energy terms and modeled Gibbs endmembers. It also lists the full modeled
higher-order phase systems inferred from endmembers as extrapolations.
Declared elements alone do not create relationships. The index describes
detected model coverage. Applicability evidence and validation are separate.

**Phase Diagrams** starts with a binary relationship and uses its preferred
assessment or saved result. Choose a different version for the current view
in the assessment menu. New calculations pin the original assessment checksum
and record their source and coverage assumptions. Alloy Studio assessment
menus use the actual elements on the connected Composition input.

The Studio **Binary Phase Diagram** node saves its completed result under
the relationship, including warnings and independent checks. The saved result
can be opened in Phase Diagrams even after its run folder is removed. Data
also retains imported diagram JSON, microstructure records, and CSV/TSV tables.
[Processing methods](processing.md)

The catalog defaults to a per-workspace directory under `%LOCALAPPDATA%\Rutile3` on Windows and `~/.local/share/Rutile3` elsewhere. Set `RUTILE_CATALOG_PATH` to a SQLite file on a local disk to override it. Scan results, user preferences, and coverage evidence persist across restarts.

### Curating coverage

Use `PUT /api/databases/{sha256}/coverage` to record coverage for a specific version, exact element system, and calculation capability. The request accepts an assessment status (`assessed`, `extrapolated`, or `unknown`), an evidence reference, optional citation and terms, assessed phases, documented year, validation and reference compatibility, and applicability limits. Limits use `temperature_k`, `pressure_pa`, and per-element `composition_mole_fraction` bounds. The binary map checks the full composition interval. Evidence entry is available through the API. A fresh catalog has no curated evidence for the external collection.

The catalog groups and checksums the original bytes of browser imports. A run keeps a copy of a user-imported source or a source whose evidence records permission to retain it. For other external sources, it records the location and checksum and verifies the content again in the worker. Reproducing those runs requires access to matching source content.

## Source selection API

`POST /api/databases/selection` evaluates a system and reports eligible
candidates, documented limits, and coverage warnings. A pinned source with
unresolved coverage requires a recorded assumption. The resolver can apply
saved selections and preferences by project ID. The resolver checks a saved
project selection, an explicit database ID, a project preference, a library
preference, then automatic selection, in that order. Preferences apply to an
exact element system and capability. Uncertain pinned coverage requires a
recorded assumption; an ineligible source cannot be selected. Automatic
selection requires eligible candidates without coverage warnings, and can
remain unresolved when evidence or phase coverage does not distinguish them.
Project preference and coverage editing controls in the browser are planned.

## Import and catalog

1. Register a source directory or import a selected file without changing the original.
2. Calculate a content checksum to identify duplicates and versions.
3. Parse metadata and validate syntax using the appropriate scientific adapter.
4. Record elements, phases, phase models, parameter families, source citation, license, and assessed limits where known.
5. Keep validation findings and compatibility status separate from scientific accuracy claims.
6. Make usable sources available to selection workflows; show actionable reasons for excluded sources.

The existing `Y:\ThermodynamicDatabases` inventory is useful input, but its quality labels are not a substitute for validation. Volume-only and mobility-only files can be valuable supporting datasets.

## Selection rules

Match requested elements, relevant phases, calculation capability, composition/temperature applicability, and compatible model/reference conventions. Unknown assessed limits remain unknown. Do not treat all listed element combinations as validated. Do not automatically merge unrelated binary assessments.

Record thermodynamic, mobility, molar-volume, and mechanical-property sources separately. A successful TDB parse does not prove density, diffusion, or strength support.

## Experimental imports

Manual NIST downloads and selected literature data should retain the original file and map into normalized records containing property, value, unit, composition and basis, phase, temperature, pressure, sample processing, measurement method, uncertainty, and citation. Preserve missing fields explicitly. Record redistribution terms and import transformations.

Materials Project is supplementary; cache selected records with retrieval date, record ID, structure, calculation metadata, and available properties. Credentials stay on the backend. NIST's public website is available without registration, while its documented API access is available upon request; no live NIST API integration is assumed.
