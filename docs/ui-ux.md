# Rutile interface

See [current capabilities](current-state.md) for implemented workflows and the [roadmap](roadmap.md) for remaining work.

## Implemented screens

- **Loading.** A one-second black-screen intro reveals the connected Joeltech JT monogram diagonally in Joeltech blue before fading it out. The lab-grown rutile then spins and zooms in, with prismatic rays around the crystal and the white Rutile title appearing over it. There is no Skip intro button; reduced motion bypasses the intro.
- **Title.** Use **Start** or press a character key, Enter, or Space to open the main menu. The gem responds to dragging and arrow keys, with no hint on the title screen. Vertical drag and arrow controls follow the requested direction; the controls also work on the main menu backdrop. Settings is also available here. The JT monogram appears during the loading sequence.
- **Main menu.** The crystal approaches and rotates behind the glass tiles. **Alloy Studio** is the featured left tile. **Phase Diagrams**, **Data**, and **Settings** follow it.
- **Alloy Studio.** The crystal dives to black before the fullscreen dotted
  canvas and nodes fade in. The toolbar and run bar slide in from the top and
  bottom while the Inspector enters from the right on desktop. Nodes have
  bevelled category headers, rounded dark glass bodies, and typed pins. Fully
  disconnected nodes use a dimmer header. The Inspector groups inputs, results,
  and connections in separate cards with source and status colors.
- **Data.** The periodic table colors elements by the number of shared
  relationships. Select or remove elements to filter the lists. Use the arrow
  keys to move between cells and Enter or Space to select an element.
  Thermodynamic Assessments and Binary Relationships start collapsed.
  The preferred version of an expanded relationship appears in white.
- **Settings background.** The camera accelerates into a facet as the TiO₂ lattice comes into view. The two scenes overlap during the dive. The lens widens during the move and eases into the final field of view. Near, middle, and far atoms scale at different rates to give the lattice depth. The close framing shows fewer atoms, with space between the red O and blue Ti spheres. Each sphere has a luminous rim, soft bloom, and reflections tinted by nearby bonded neighbours. The lattice holds its orientation after the camera arrives, and atoms and bonds fade into black at the sides and in the distance. The browser caches each depth layer beyond the viewport at its widest point and renders the gem at a lower resolution during the move. When the GPU is busy, the next frame uses the current camera pose and draws the gem and lattice together. The scene uses a repeated tetragonal unit cell and simplified bonds. [Rutile crystallographic coordinates](https://github.com/cryos/avogadro/blob/master/crystals/oxides/TiO2-Rutile.cif)
- **Settings.** Natural rutile is the default: a single irregular, oblong red crystal with steady reflections and no prismatic rays. The selection applies when returning to the title or menu and on subsequent launches at the same app address. **Reduce motion** also persists there and skips the logo intro, holds the camera still, and suppresses rays and transitions. The app honors the operating system’s reduced-motion preference.
- **Materials Project settings.** Settings saves the masked key to Rutile’s local Git-ignored `.env` and clears the field after submission. Clear saved key removes that entry and restores any process environment key. The status shows the active source. Save checks the format. Reference lookup checks authentication.
- **Reference research.** Settings guides Codex and other MCP clients through setup. The widescreen research overlay places agent activity and output beside phase findings, with a stacked layout on small screens. A manual batch waits for handoff until Rutile sees MCP activity. Host output and usage appear as the launcher reports them.
- **Phase diagrams.** The shared entry zoom moves into the crystal and settles onto black, without a Ti/O lattice. The desktop workspace uses a compact header and the full window width. The center plot fits the available viewport height on typical desktop displays, and completed sidebars end after their content. Choose a binary relationship in System setup. Its preferred assessment or saved diagram opens by default. Import or drop a TDB to add it to Data. Temperature in K, pressure in Pa, quality, and boundary tolerance are under **Calculation settings**, with Detailed selected by default. Creating a diagram reveals a second panel from the right, splitting the full workspace equally. It reports the current stage, boundary point count or independent check rows, and elapsed time. Continuation has indeterminate progress; mapping batches and checks report counted progress. There is no pulsing calculation banner. Real partial boundaries and completed sample rows appear as they become available, labeled as an incomplete preview. On completion the panel becomes the diagram and the inspector enters on the right. Narrow screens stack the panels, and reduced motion suppresses transitions. Cancellation or failure preserves an explicitly incomplete preview without enabling export. The workspace keeps job state when returning to the menu.
- **Diagram inspection.** Solids use vibrant colors and liquid is always black; mixed fields blend by molar phase amounts. Phase labels use compact text with a contrast halo. Labels fit inside their phase field where possible. Narrow fields use short nearby leaders with anchor dots, with the right margin available for labels that cannot fit locally. Drag a label to move it; keyboard focus plus arrow keys moves it too, with Shift for larger steps. The anchor remains fixed at its phase location. Reset label positions restores automatic placement. Positions last for the current run and do not change exported scientific data. Red crosses identify independent sample disagreements outside the boundary tolerance (0.25% of axis span by default). Ignored differences remain inspectable. Calculation conditions, check counts, sample overlay, warnings and provenance sit below System setup. Independent checks and warnings keep their summaries visible when collapsed. Phase colors sits below the inspector and opens to beveled chips with contrasting text. Changing the relationship or assessment clears the previous result and legend. Previews retain assigned colors within a run. The sample overlay, keyboard inspection, and textual check summary provide alternatives to color alone. Hover or tap to inspect, use arrow keys to move when the plot has focus, and Enter or Escape to pin or unpin. Bold composition and temperature labels track the inspected location along the axes. The inspector leads with the selected structures and point coordinates. It uses conventional FCC, BCC and HCP names and documented prototypes for the bundled examples. Other phases retain their assessment names. Phase cards show amounts in mol% and compositions in at%. Expand the point details to see the calculation source, nearest sample and comparisons. The tracking marker fades over labels and reappears at the new pointer location when inspection resumes. The pinned marker and Unpin button fade during a label drag and return to the pinned point. JSON exports preserve boundaries, checks, settings, warnings, and provenance.

Use **Back** to move from a submenu to its entry screen. Escape also goes back when focus is outside form fields and the plot. The menu and workspace reflow on narrow screens.

New subpages must retain the shared crystal-to-lattice zoom and delayed content
entrance. Use a `.screen` section with `id="screen-<name>"` and a matching
`data-open="<name>"` menu button. The scene automatically applies the dive to
screens beyond loading, title, and menu; the generic `[data-dive] .screen` rule
synchronizes their content. Reduced motion continues to bypass the animation.

Workspace panels share three interpolated grid tracks, so the existing panel
contracts smoothly as space opens for another panel. The new panel unfolds from
its upper-left corner. The submenu lens widening and lattice zoom are more
pronounced; both still settle into a stationary view and honor reduced motion.
The wide lattice cache is used only during the dive. On arrival, visible layers
are rebuilt at the settled view's pixel density, with a separate 24-million-pixel
budget across the three layers, so the stronger FOV does not blur the resting view.

Generation steps occupy the full row at equal widths. Their backgrounds fill
using reported work counts: 22 melting-probe steps (10 brackets, 10 refinements, hull screening, and confirmation), four equilibrium edge searches, batches within each adaptive
mapping pass, and independent samples. Mapping-pass counts reset for each pass;
they are not an estimated percentage of the entire adaptive calculation. Boundary
continuation has no known total and uses an indeterminate fill. Counts are also
included in accessible labels. Finished stages remain filled. The inspector shows
an independent-check badge only for disagreement; nearest-sample values and
source information remain available for all points.

The temperature control defaults to **Auto · melting range + 30 K**. Manual
temperature inputs are hidden and disabled until **Manual limits** is selected;
their values are preserved when switching modes. Auto adds a **Find melting
range** step before boundary tracing. Placeholder request limits are not drawn
during estimation. Previews use the resolved limits, and the final range remains
visible beside the plot. Files without usable liquid coverage report an explicit
failure with guidance to choose Manual. Cancellation works during this preflight.

## Visual design

Use black backgrounds, mostly grayscale surfaces, white type, and JoelTech blue `#0A3D62` for selected controls and primary actions. The glass controls blur the scene behind them and add reflective rims and a soft bloom. Rim highlights follow the pointer where motion is enabled. The frost and edge lighting take cues from iPhone Liquid Glass and Windows Vista and 7. The Wii U reference informs the rounded tile menu. Keep headings and labels short, with supporting text where a control or scientific result needs explanation. [Apple’s Liquid Glass design overview](https://developer.apple.com/videos/play/wwdc2025/219/)

Use Momo Trust Display for titles and accents and Estedad for body, control, and plot text. Both fonts ship locally under the SIL Open Font License. [Momo Trust Display](https://github.com/typeassociates/MomoTrustDisplay) · [Estedad](https://github.com/aminabedi68/Estedad)

The lab-grown gem uses a round brilliant cut with a table, crown, girdle, pavilion, and culet. The natural specimen uses irregular red crystal faces with procedural surface texture and wavelength-dependent absorption. These are artistic effects rather than measured material properties. The WebGL renderer uses virtual studio lights and traces internal reflections and refraction through the gem facets. The Canvas fallback uses the same geometry with simpler lighting. Both scenes support pointer and keyboard rotation and pause when the tab is hidden. The scene runs in native JavaScript without downloaded artwork or a graphics library. [GIA round brilliant anatomy](https://4cs.gia.edu/en-us/diamond-cut/)

## Alloy Studio workflows

The project picker opens after the entrance animation on the first visit
during a browser session. **Project** reopens it. User and example projects
have separate horizontally scrolling rows. Choose **New** to start a blank
graph, or open **Magnesium Starter** to calculate equilibrium and estimate the
density of Mg–3 wt% Al at 250 °C from the calculated phases. The picker shows a graph thumbnail for each
project unless a workflow has set a custom icon.

Drag a header to move a node and drag empty canvas to pan. Scroll or use the zoom buttons to zoom. **Fit graph**
fits the current layout. Right-click or press Enter on the focused canvas to
open Add Node. The groups match the Data screen and start collapsed. Select a
group to expand it, or type to reveal matching nodes. Use arrow keys and Enter
to navigate and select.
Dragging a pin into empty space filters the same menu and connects the new
node near the release point. Start from an input to find producers, or from
an output to find consumers. While dragging, compatible pins light up and the
wire snaps to a nearby target. A wire indicates when dropping will replace
an existing input connection.
Right-click a wire to disconnect it. Double-click a wire to add a reroute dot,
then drag the dot or use the arrow keys when it is focused. Right-click a dot
or press Delete on it to remove that point. Routes are saved with the graph.
With a keyboard, activate either pin, then activate a highlighted match or
open Add Node. Select a node and press X, Delete, or Backspace to remove it
with its wires. Use **Undo removal** or Ctrl+Z (Cmd+Z on macOS) before the next
graph edit to restore the node and wires. The Inspector also offers remove
and disconnect actions.

Composition supplies a base element and any number of distinct additions in
wt% or at%. Add or remove rows in the Inspector. The base balance updates from
the total of the additions. Each schedule
previews temperature in °C by event.
Open **Edit schedule** to adjust temperatures, pressure in Pa, cooling
points, and the starting route, or add and reorder events. The chart uses
event order on its horizontal axis. The solver calculates equilibrium at
thermal setpoints and records hold durations, quench media, and cold work
as processing inputs.

Open **Project → Cu-rich Al–Cu Density Optimization** for a wired search, or add a
**Composition Optimizer** and connect its seed, thermodynamic file and schedule.
The Cu-rich starter uses the bundled Kroupa–Zobač–Richter Al–Cu binary assessment
and MatCalc DP density data. It minimizes equilibrium density at 1250 K from
90 to 99.9 wt% Cu with a 50 mol% disordered FCC minimum. Its high-temperature
schedule starts and ends at 1250 K and melts at 1500 K. It uses 17 evenly spaced samples and up
to 12 refinement samples. Refinement bisects intervals near the best and
comparable local optima. The objective can also be a named phase fraction,
with maximize, minimize, or match-target goals. The search varies one addition
with other additions, pressure, and schedule fixed.

The card highlights the working interval and plots each finished sample. The
Inspector shows the lowest feasible density over elapsed search time and the
winner's estimated density at each thermal setpoint. Changing the schedule
changes the equilibrium snapshots. Only the supplied schedule defines elapsed
processing durations. Density uses supported phase volumes and requires
coverage of every final phase. Crosses mark unavailable samples. Amber marks
compositions below the configured phase-fraction limit. Wider graph cards place their connections on
the sides of the optimizer, schedule, and microstructure previews.

Wire **Optimized Composition** to a downstream **Composition** pin or to **Candidate
override** on a separate Composition node. The optimizer shows the best sample,
all tested amounts, and any failed evaluations. Use **Apply to seed composition**
to copy the result to the original editable input. Applying a different amount
changes the seed and makes that search stale.

**Thermodynamic File**, **Mobility File**, and **Physical Data File** each show
their selected file in a compact pill with one output. Phase Data uses the
same shape. Click the pill to open its settings, or drag the body to move it.
**Al-Cu Advanced Features** preselects the MatCalc Al assessment, its
named mobility companion, and configured physical data. Use the Inspector to
choose a library assessment, change a preset, or upload a file. Wire each
file directly to its consumer. Dragging from an Assessment input offers the
connected composition's assessments first, with the preferred version at
the top. Menus expand their groups when they contain eight or fewer options.

Connect Composition and Assessment to **Binary Phase Diagram**. Set pressure,
temperature limits and quality in the Inspector. A completed run saves the
diagram to Data. **Open in Phase Diagrams** opens that result for inspection.
**Binary Phase Diagram** and **Microstructure** provide Image outputs. The
microstructure image uses the final sample and configured phase colors and
grain-boundary setting. **Text to Image** renders typed text with a chosen size,
alignment, and colors. Connect an Image to **Set Project Icon** and run that
node or the graph to update the project card.
Missing required files appear on the affected node and in its Inspector
before you run it.

**Run graph** runs connected calculations with ready inputs in dependency order.
Nodes awaiting inputs show the missing inputs in the Inspector. Each
play button runs its branch and any stale prerequisite. Editing scientific
inputs marks dependent results stale. Independent branches are unaffected: the
Al–Cu example’s calibrated FCC mechanical node uses a separate measured AA168 microstructure,
so composition and schedule edits do not invalidate it. Equilibrium publishes a **Phase Set** at the
last thermal setpoint. **Phase Assignment** shows up to five named inputs on
the card and every phase in the Inspector. Connect a **Phase Data** node to
an individual row and enter a Materials Project ID or material-page link.
Use **Local phase properties** for condition-matched data and its source.
**Add phase data** prepopulates the solved composition, temperature, and
pressure. The row's separate MP ID field can override the connected
reference. Assignment edits reuse the equilibrium result.

The **Final Phase Set** carries the original balance and composition data,
screened Materials Project references, local model results, applicable
attached properties, and coverage reasons. Phase Viewer accepts both Phase Set
and Final Phase Set records. It displays the martensitic quench output in vol.%
and equilibrium phase amounts in mol%. Calculation nodes have JSON export. Final Phase Set pins and wires
use a darker violet than Phase Set. Density reports missing
phase-volume coverage as a completed result with gaps. It accepts a Phase Set
or Final Phase Set, or a Composition with Elemental Density Data for an
additive-volume estimate. The Inspector labels any linked disordered-parent
density approximation. **Elasticity** uses applicable phase elastic constants
and, for multiphase mixtures, phase volumes for its isotropic average.
Tracer results show the selected phase,
temperature, pressure, and coefficients in m²/s.

The browser stores each project’s graph, custom icon, and available run
references at this app address. **Project → Export workflow** includes the graph
definition and its custom icon. Run results and uploaded thermodynamic, mobility,
and physical-data files are separate. Reopen it
from Project or drop it onto the
canvas. Use the same available catalog and workspace sources or reselect custom
files on another installation, then rerun calculations as needed. The Inspector stacks
below the graph on narrow screens. The app's reduced-motion setting applies to
the transitions.

**Project → Guided setup** opens Create Alloy and Optimize Alloy forms. Both
can run an equilibrium phase simulation; Optimize uses a nominal composition
and does not run an optimizer or evaluate its goals and limits. The graph starter also includes
Scheil, precipitation, optical and conditional mechanical branches. See
[current capabilities](current-state.md) for the implemented nodes and limits.

## Mechanical properties

The standalone **Mechanical properties** screen is hidden from the main menu.
Alloy Studio has a conditional aluminum mechanical node using a calculated or
imported microstructure and a condition-matched calibration.
[Mechanical properties and model requirements](mechanical-properties.md)
