import {accepts, alloyAdditions, compatiblePorts, families, inputPort, materialId, magnesiumStarter, nodeLibrary, nodeOf, operations, optimizationStarter, precipitationStarter, restoreGraph, starter, titaniumQuenchStarter} from './alloy-graph.js';
import {graphThumbnail} from './alloy-images.js';
import {uploadSource} from './source-files.js';
import {createStudioRuns, phaseReferenceMissing, studioApi, studioPost} from './alloy-runs.js';
import {nearestPosition, wireSegment} from './alloy-layout.js';
import {mergeResearchPhaseData, phaseDataMarkup, removeEditedResearch} from './alloy-phase-data.js';
import {phaseAssignmentMarkup, phaseProperties} from './alloy-phase-inspector.js';
import {createReferenceResearch, researchTargets} from './alloy-reference-research.js';
import {importPrecipitationParameters, maximumParticleRadius, microstructureMarkup, microstructureSample, phaseColor, renderMicrostructureCanvas} from './alloy-microstructure.js';
import {appearancePaletteKey, colorPhaseKey, phaseColorLimit, phaseColorRecord, phaseColorsMarkup, polishedReferences} from './alloy-phase-colors.js';
import {opticalResultMarkup, opticalScreenMarkup, spectralMatrixColors} from './alloy-optical.js';
import {optimizationUnit, optimizationValue, renderOptimizationPlot} from './alloy-optimizer-plot.js';
import {initProcessingEvents, processingScheduleMarkup, renderSchedulePlot, restoreScheduleEvents, scheduleIssue, schedulePoints} from './processing-events.js';
import {elementOptions} from './periodic-table.js';
import {systemKey, systemLabel, thermodynamicLibrary} from './thermodynamic-library.js';

const storageKey = 'rutile.alloy-studio.v1';
const projectPrefix = storageKey + '.project.';
const examples = new Map([
  ['magnesium', magnesiumStarter], ['al-cu', starter], ['ni-al', precipitationStarter],
  ['ti64', titaniumQuenchStarter], ['optimization', optimizationStarter],
]);

function restoreWorkspace(saved) {
  const graph = restoreGraph(saved.graph);
  const runs = Array.isArray(saved.runs) ? saved.runs.slice(0, 200) : [];
  const project = typeof saved.project === 'string' && (examples.has(saved.project) || saved.project === graph.researchProject)
    ? saved.project : graph.researchProject;
  const assessment = project === 'optimization' && graph.nodes.find(node => node.id === 'assessment-file');
  if (assessment?.type === 'assessmentFile' && assessment.settings.preset === 'AL' && !assessment.settings.file) {
    const starterGraph = restoreGraph(optimizationStarter());
    const starterAssessment = starterGraph.nodes.find(node => node.id === 'assessment-file');
    const nodeSettings = nodes => nodes.map(({id, type, settings}) => [id, type, settings]);
    if (graph.name === starterGraph.name && JSON.stringify(graph.edges) === JSON.stringify(starterGraph.edges) &&
        JSON.stringify(nodeSettings(graph.nodes)) === JSON.stringify(nodeSettings(starterGraph.nodes.map(node =>
          node === starterAssessment ? {...node, settings: assessment.settings} : node)))) {
      assessment.settings = starterAssessment.settings;
      return {graph, runs: [], project};
    }
  }
  if (project === 'magnesium' && graph.name === 'Magnesium Starter' && !graph.icon &&
      graph.nodes.length === 3 && graph.edges.length === 2) {
    const [composition, data, density] = graph.nodes;
    if (composition.id === 'composition' && composition.type === 'composition' &&
        data.id === 'elemental-density' && data.type === 'elementalDensity' &&
        density.id === 'density' && density.type === 'density' &&
        [composition.x, composition.y, data.x, data.y, density.x, density.y].join(',') === '0,0,0,165,330,70' &&
        graph.nodes.every(node => !node.label) &&
        JSON.stringify(composition.settings) === JSON.stringify(magnesiumStarter().nodes[0].settings) &&
        JSON.stringify(density.settings) === JSON.stringify(operations.density.settings) &&
        JSON.stringify(graph.edges) === JSON.stringify([
          ['composition', 'composition', 'density', 'composition'], ['elemental-density', 'data', 'density', 'elemental'],
        ]) && data.settings.record === JSON.stringify({
          condition: 'Room temperature, ambient pressure, pure solids',
          source: 'Royal Society of Chemistry Periodic Table and CIAAW abridged standard atomic weights',
          elements: {MG: {density_g_cm3: 1.74, molar_mass_g_mol: 24.305}, AL: {density_g_cm3: 2.70, molar_mass_g_mol: 26.982}},
        }, null, 2)) {
      return {graph: {...magnesiumStarter(), researchProject: graph.researchProject}, runs: [], project};
    }
  }
  return {graph, runs, project};
}
const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
const format = value => Number(value).toLocaleString(undefined, {maximumSignificantDigits: 6});
const fileKinds = {
  assessmentFile: ['assessment', '.tdb,.tbd'], physicalFile: ['physical', '.pdb'], mobilityFile: ['mobility', '.ddb'],
};
const variableKinds = {assessmentFile: 'TDB', mobilityFile: 'DDB', physicalFile: 'PDB', phaseData: 'Phase'};

function assessmentGroups(components) {
  const {assessments, relationships} = thermodynamicLibrary.snapshot;
  const relationship = relationships.get(systemKey(components));
  const linked = new Map(relationship?.assessments.map(item => [item.id, item.coverage]));
  const preferred = relationship?.preferred_assessment_id;
  const related = [], others = [];
  const choices = [...assessments.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const value of choices) {
    const item = {...value, preferred: value.id === preferred, coverage: linked.get(value.id)};
    (item.coverage ? related : others).push(item);
  }
  related.sort((a, b) => Number(b.preferred) - Number(a.preferred) ||
    Number(a.coverage === 'extrapolated') - Number(b.coverage === 'extrapolated'));
  return [
    {id: 'relevant', label: components.length ? `Assessments for ${systemLabel(components)}` : 'Thermodynamic assessments', choices: related},
    {id: 'other', label: components.length ? 'Other assessments' : 'Thermodynamic assessments', choices: others},
  ];
}

function assessmentTitle(item) {
  return [item.label, item.preferred ? 'Preferred' : '', item.coverage === 'extrapolated' ? 'Extrapolated' : ''].filter(Boolean).join(' · ');
}

function savedWorkspace() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return restoreWorkspace(saved.graph ? saved : JSON.parse(localStorage.getItem(projectPrefix + saved.project)));
  } catch {
    return {graph: restoreGraph(starter()), runs: [], project: 'al-cu'};
  }
}

function phaseTable(value) {
  const set = value.phase_set || value.final;
  const volume = set.phase_fraction_basis === 'volume';
  return `<div class="studio-condition"><span>${format(set.temperature_k)} K</span>
    <span>${format(set.pressure_pa ?? value.settings.pressure_pa)} Pa</span>
    ${set.phase_state === 'martensitic_transformation' ? '<span>Modeled quench</span>' : ''}
    ${value.quench?.state === 'unavailable' ? '<span>Equilibrium at quench target</span>' : ''}</div>
    ${value.quench?.state === 'unavailable' ? `<p class="fine">${esc(value.quench.reason)}</p>` : ''}
    <table><thead><tr><th>Phase</th><th>${volume ? 'vol.%' : 'mol%'}</th><th>Composition (at%)</th></tr></thead><tbody>
    ${set.phases.map(phase => {
      const evidence = phase.substitutional_disorder;
      const parent = evidence?.state === 'disordered' && evidence.parent === phase.linked_disordered_phase && evidence.parent;
      const label = parent ? `${esc(parent)} (disordered)<br><span class="fine">${esc(phase.label)} model</span>` : esc(phase.label);
      return `<tr><td>${label}</td><td>${format(phase.fraction * 100)}</td>
        <td>${Object.entries(phase.composition).map(([element, amount]) => `${esc(element)} ${format(amount * 100)}`).join('<br>')}</td></tr>`;
    }).join('')}
    </tbody></table>${set.kind === 'final_phase_set' ? set.phases.map(phase =>
      `<details><summary>${esc(phase.label)} properties</summary>${phaseProperties(phase, esc, format)}</details>`).join('') : ''}
    <details><summary>Source and assumptions</summary><p>${esc(value.provenance.source_name)}</p>
    <code>${esc(value.provenance.source_sha256)}</code>
    <ul>${(set.assumptions ?? value.assumptions ?? []).map(note => `<li>${esc(note)}</li>`).join('')}</ul></details>`;
}

function resultMarkup(node, saved, appearance) {
  if (!saved) return '';
  const result = saved.result;
  if (result.microstructure) return microstructureMarkup(result, esc, format, appearance,
    node.type === 'microstructureViewer' ? node.settings : null);
  if (node.type === 'opticalColors') return surfaceMarkup(result.surface_color) + opticalResultMarkup(result, esc, format);
  if (node.type === 'solidification') return solidificationMarkup(result.solidification);
  if (node.type === 'transformation') return result.quench.state === 'unavailable' ? phaseTable(result) : transformationMarkup(result.quench);
  if (node.type === 'fccMechanical') return mechanicalMarkup(result);
  if (node.type === 'optimizer') return optimizationMarkup(result);
  if (node.type === 'binaryDiagram') {
    const {components, temperature_min, temperature_max, pressure} = result.settings;
    return `<p>${systemLabel(components)} · ${format(temperature_min)}–${format(temperature_max)} K · ${format(pressure)} Pa</p>
      ${result.mapping_status !== 'completed' ? `<p class="fine">Boundary coverage is ${esc(result.mapping_status)}.</p>` : ''}
      <button type="button" class="secondary" data-view-binary>Open in Phase Diagrams</button>`;
  }
  if (['viewer', 'equilibrium', 'phaseAssignment'].includes(node.type)) return phaseTable(result);
  if (node.type === 'elasticity') {
    const value = result.properties.modulus;
    return value.state === 'estimated' ? `<p class="studio-metric">${format(value.young_modulus_gpa)} <span>GPa</span></p>
      <p>Young’s modulus · isotropic Voigt–Reuss–Hill average</p>
      <p>K ${format(value.hill_bulk_gpa)} GPa · G ${format(value.hill_shear_gpa)} GPa · ν ${format(value.poisson_ratio)}</p>` :
      `<p class="studio-warning">Unavailable · ${esc(value.reason)}</p>`;
  }
  if (node.type === 'strengthening' || node.type === 'strengtheningSum') {
    const value = result.increment ?? result;
    const scope = result.increment ?? result.settings;
    return `<p class="studio-metric">${format(value.value_mpa)} <span>MPa</span></p>
      <p>${value.basis === 'crss' ? 'Critical resolved shear stress increment' :
        node.type === 'strengtheningSum' ? 'Initial tensile flow stress' : 'Tensile stress increment'}</p>
      <p>${esc(scope.phase)} · ${esc(scope.condition)}</p>
      <p class="fine">${esc(scope.applicability)} ${esc(result.assumption)}</p><p>${esc(scope.source)}</p>`;
  }
  if (node.type === 'projectIcon') return `<img class="studio-image-result" src="${esc(result.image.src)}" alt="Project icon">`;
  if (node.type === 'density') {
    const properties = result.properties;
    const density = properties?.density;
    return densityMarkup(properties, density);
  }
  if (node.type === 'tracer') {
    const tracer = result.kawin;
    if (tracer.state !== 'completed') return `<p>Unavailable · ${esc(tracer.reason)}</p>`;
    return `<p>${esc(tracer.phase)} · ${format(tracer.temperature_k)} K · ${format(tracer.pressure_pa)} Pa</p>
      <ul>${Object.entries(tracer.tracer_diffusivity_m2_s).map(([element, value]) =>
        `<li>${esc(element)} · ${Number(value).toExponential(4)} m²/s</li>`).join('')}</ul><p class="fine">${esc(tracer.role)}</p>`;
  }
  return '';
}

function transformationMarkup(quench) {
  const celsius = kelvin => format(kelvin - 273.15);
  const fractionRows = (phases, amount) => phases.map(phase =>
    `<tr><th scope="row">${esc(phase.phase)}</th><td>${format(100 * phase[amount])}</td></tr>`).join('');
  return `<p>${celsius(quench.solution_state.temperature_k)} → ${celsius(quench.temperature_k)} °C ·
    ${format(quench.cooling_rate_k_s)} K/s imposed</p>
    <table><caption>Fast-quench estimate</caption><thead><tr><th>Phase</th><th>vol.%</th></tr></thead>
    <tbody>${fractionRows(quench.phases, 'volume_fraction')}</tbody></table>
    <details><summary>Equilibrium comparison at ${celsius(quench.temperature_k)} °C</summary>
    <table><thead><tr><th>Solver phase</th><th>mol%</th></tr></thead>
    <tbody>${fractionRows(quench.target_equilibrium.phases, 'fraction')}</tbody></table></details>
    ${quench.reference ? `<details><summary>Published comparison</summary>
      <p>${esc(quench.reference.condition)}. ${esc(quench.reference.observation ?? quench.reference.microstructure)}</p>
      <ul>${Object.entries(quench.reference.measurements).map(([label, row]) =>
        `<li>${esc(label)} · ${format(row.value)} ${esc(row.unit)}</li>`).join('')}</ul>
      <p>${esc(quench.reference.source)}</p></details>` : ''}
    <p class="fine">${esc(quench.mechanical.reason)}</p>
    <details><summary>Model inputs and assumptions</summary>
    <p>Martensite start ${celsius(quench.martensite_start_k)} °C · coefficient ${format(quench.coefficient_per_k)} K⁻¹</p>
    <p>Parent composition (at.%) · ${Object.entries(quench.solution_state.phases[0].composition).map(
      ([el, amount]) => `${esc(el)} ${format(100 * amount)}`).join(' · ')}</p>
    <ul>${quench.assumptions.map(note => `<li>${esc(note)}</li>`).join('')}</ul>
    <p>${esc(quench.sources.transformation)}</p><p>${esc(quench.sources.fast_cooling_regime)}</p></details>`;
}

function candidateComposition(candidate) {
  const {input_basis, nominal_percent} = candidate.composition;
  const unit = input_basis === 'mass' ? 'wt%' : 'at%';
  return Object.entries(nominal_percent).map(([element, amount]) => `${esc(element)} ${format(amount)} ${unit}`).join(' · ');
}

function optimizationMarkup(result) {
  const {best, candidates, settings, density_schedule = []} = result;
  const evaluated = candidates.filter(row => row.state === 'evaluated').length;
  const compositionUnit = settings.processing.composition_basis === 'mass' ? 'wt%' : 'at%';
  const unit = optimizationUnit(settings);
  const phase = esc(settings.phase);
  const density = settings.objective === 'density';
  const limit = settings.minimum_phase_mole_percent ?? settings.minimum_disordered_fcc_mole_percent;
  const constraint = esc(settings.minimum_phase || 'Disordered FCC');
  const constrainedFraction = row => row.constraint_mole_fraction ?? row.disordered_fcc_mole_fraction;
  const objective = density ? 'density' : phase;
  const goal = settings.goal === 'target' ? `Target ${format(settings.target_mole_percent)} mol% ${phase}` :
    `${settings.goal === 'maximize' ? 'Maximize' : 'Minimize'} ${objective}`;
  return `<p>${goal} · ${evaluated} of ${candidates.length} candidates evaluated</p>
    ${limit == null ? '' : `<p>${constraint} minimum ${format(limit)} mol%</p>`}
    ${result.state === 'partial' ? '<p class="studio-warning">Some potentially feasible compositions lack a complete estimate. The best result is limited to the available samples.</p>' : ''}
    ${best ? `<p class="studio-metric">${format(optimizationValue(best, settings))} <span>${unit}${density ? '' : ' ' + phase}</span></p>
      ${limit == null ? '' : `<p>${format(100 * constrainedFraction(best))} mol% ${constraint}</p>`}
      <p>${candidateComposition(best)}</p><p>${format(best.final.temperature_k)} K · ${format(settings.processing.pressure_pa)} Pa</p>` :
      '<p class="studio-warning">No usable candidate.</p>'}
    <details><summary>Sampled compositions</summary><table><thead><tr><th scope="col">${esc(settings.element)} (${compositionUnit})</th>
      <th scope="col">${objective} (${unit})</th>${limit == null ? '' : '<th scope="col">${constraint} (mol%)</th>'}</tr></thead>
      <tbody>${[...candidates].sort((a, b) => a.amount_percent - b.amount_percent).map(row => `<tr>
      <th scope="row">${format(row.amount_percent)}${row.amount_percent === best?.amount_percent ? ' · Best' : ''}</th>
      <td>${row.state === 'evaluated' ? format(optimizationValue(row, settings)) : esc(row.reason)}</td>
      ${limit == null ? '' : `<td>${constrainedFraction(row) == null ? 'Unavailable' :
        format(100 * constrainedFraction(row))}${row.feasible === false ? ' · Below limit' : ''}</td>`}</tr>`).join('')}
    </tbody></table></details>
    ${density_schedule.length ? `<details><summary>Winner density along the thermal schedule</summary>
      <svg data-optimizer-thermal class="studio-optimizer-plot" role="img" aria-label="Winner density by equilibrium step"></svg>
      <table><thead><tr><th scope="col">Equilibrium step</th><th scope="col">Temperature (K)</th><th scope="col">Density (g/cm³)</th></tr></thead>
      <tbody>${density_schedule.map(row => `<tr><th scope="row">${esc(row.stage.replaceAll('_', ' '))}</th>
        <td>${format(row.temperature_k)}</td><td>${row.density.state === 'estimated' ? format(row.density.value_g_cm3) : esc(row.density.reason)}</td></tr>`).join('')}
      </tbody></table></details>` : ''}`;
}

function surfaceMarkup(surface) {
  if (!surface) return '';
  if (surface.state !== 'estimated') return `<p class="studio-warning">Surface color unavailable · ${esc(surface.reason)}
    ${surface.missing_labels?.length ? esc(surface.missing_labels.join(', ')) : ''}</p>`;
  return `<p><span class="studio-optical-swatch" style="--phase-color:${esc(surface.srgb_hex)}" aria-hidden="true"></span>
    Polished surface · <strong>${esc(surface.srgb_hex)}</strong> · CIELAB
    ${surface.lab.map(format).join(', ')} · ${esc(surface.source)}</p>`;
}

function solidificationMarkup(value) {
  const final = value.samples.at(-1);
  return `<p class="studio-metric">${format(100 * final.solid_fraction_mole)} <span>mol% solid</span></p>
    <p>${format(final.temperature_k)} K · ${format(value.pressure_pa)} Pa · ${value.equilibrium_solves} equilibria</p>
    ${value.state === 'partial' ? `<p class="studio-warning">${esc(value.termination_reason)}</p>` : ''}
    <table><thead><tr><th scope="col">Solid</th><th scope="col">mol% of alloy</th><th scope="col">Mean composition (at%)</th></tr></thead>
    <tbody>${value.solids.map(row => `<tr><th scope="row">${esc(row.phase)}</th><td>${format(100 * row.mole_fraction)}</td>
      <td>${Object.entries(row.mean_composition_mole_fraction).map(([el, amount]) => `${esc(el)} ${format(100 * amount)}`).join('<br>')}</td></tr>`).join('')}</tbody></table>
    <details><summary>Assumptions</summary><ul>${value.assumptions.map(note => `<li>${esc(note)}</li>`).join('')}</ul></details>`;
}

function mechanicalMarkup(result) {
  const value = result.mechanical;
  const endpoint = value.properties.tensile_strength.rising_curve_endpoint;
  const metrics = [
    ['proof_stress', '0.2% proof stress', 'value_mpa', 'MPa'],
    ['tensile_strength', 'Tensile strength', 'value_mpa', 'MPa'],
    ['tensile_strength', 'Uniform elongation', 'uniform_elongation_fraction', '%'],
    ['hardness', 'Vickers hardness', 'value_hv', 'HV'],
    ['crack_initiation', 'Mode-I crack initiation stress', 'critical_remote_stress_mpa', 'MPa'],
    ['elongation_at_break', 'Elongation at break', 'value_fraction', '%'],
  ];
  return `${result.provenance && !result.provenance.microstructure_job ? '<p class="fine">This result uses a fixed imported microstructure. Changing the graph composition or schedule requires a new matched input.</p>' : ''}
    ${value.gaps?.length ? `<ul class="studio-warning">${value.gaps.map(gap => `<li>${esc(gap)}</li>`).join('')}</ul>` : ''}
    <dl>${metrics.map(([key, label, field, unit]) => {
      const row = value.properties[key];
      return `<dt>${label}</dt><dd>${Number.isFinite(row[field])
        ? `${format(row[field] * (unit === '%' ? 100 : 1))} ${unit}${key === 'hardness' ? ` ${format(row.force_kgf)}` : ''}${row.mode && field === 'value_mpa' ? ` · ${esc(row.mode)}` : ''}`
        : esc(row.reason || 'Unavailable for this failure mode.')}</dd>`;
    }).join('')}</dl>
    ${endpoint ? `<p class="fine">Curve still rising at the calibration limit · ${format(endpoint.engineering_stress_mpa)} MPa
      at ${format(100 * endpoint.engineering_strain)}% engineering strain</p>` : ''}
    ${result.provenance?.microstructure_source ? `<details><summary>Input sources</summary>
      <p>${esc(result.provenance.microstructure_source)}</p><p>${esc(result.settings?.flow?.source)}</p>
      <p>${esc(result.settings?.flow?.applicability)}</p></details>` : ''}`;
}

function densityMarkup(properties, density) {
  const summary = density?.state === 'estimated'
    ? `<p class="studio-metric">${format(density.value_g_cm3)} <span>g/cm³</span></p><p>${esc(density.source)}</p>`
    : `<p class="studio-warning">Unavailable · ${esc(density?.reason || properties?.reason || 'Missing phase-volume data.')}</p>`;
  const bulk = properties?.bulk_density;
  const derived = `${bulk ? `<p>Bulk density · ${bulk.state === 'estimated'
    ? `${format(bulk.value_g_cm3)} g/cm³ · ${format(100 * bulk.porosity_volume_fraction)} vol% porosity`
    : esc(bulk.reason)}</p>` : ''}`;
  if (!properties?.phases) return summary + derived + (properties?.assumptions ?? []).map(note => `<p class="fine">${esc(note)}</p>`).join('');
  const coverage = 100 * properties.density_coverage_mole_fraction;
  return `${summary}${derived}
    <div class="studio-coverage"><span>Density coverage</span><strong>${format(coverage)} mol%</strong>
    <meter min="0" max="100" value="${coverage}" aria-label="Density coverage in mol%"></meter></div>
    <ul class="studio-phase-coverage">${properties.phases.map(phase => {
      const model = phase.density_model;
      const detail = model?.state === 'estimated' ?
        `${format(model.value_g_cm3)} g/cm³ · ${model.source || `MatCalc DP · ${model.mapping?.mapping || 'local model'}`}` :
        phase.density_source || phase.phase_data?.reason || model?.reason || phase.reason || 'No applicable density reference';
      return `<li><strong>${esc(phase.label)}</strong><span>${esc(detail)}</span>
        </li>`;
    }).join('')}</ul>`;
}

function selectField(settings, key, label, options) {
  return `<label><span>${label}</span><select data-field="${key}">${options.map(([value, title]) =>
    `<option value="${esc(value)}" ${value === settings[key] ? 'selected' : ''}>${esc(title)}</option>`).join('')}</select></label>`;
}

function balanceText(settings) {
  try {
    const total = alloyAdditions(settings).reduce((sum, row) => sum + row.maximum, 0);
    return `Balance · ${settings.base} ${format(100 - total)} ${settings.basis === 'mass' ? 'wt%' : 'at%'}`;
  } catch { return 'Check composition'; }
}

function compositionFields(settings) {
  const options = [['', 'Choose element'], ...elementOptions];
  const reserved = new Set(settings.additions.map(row => row.element));
  return selectField(settings, 'base', 'Base element', elementOptions.filter(([value]) => !reserved.has(value) || value === settings.base)) +
    selectField(settings, 'basis', 'Composition basis', [['mass', 'wt%'], ['atomic', 'at%']]) +
    `<div class="studio-composition-rows">${settings.additions.map(({element, amount}, index) => `
      <div class="studio-composition-row">
        <select aria-label="Addition ${index + 1} element" data-addition="${index}" data-addition-field="element">
          ${options.filter(([value]) => !value || value === element || (value !== settings.base && !reserved.has(value)))
            .map(([value, label]) => `<option value="${value}" ${value === element ? 'selected' : ''}>${label}</option>`).join('')}
        </select>
        <input type="number" step="any" min="0" max="100" aria-label="Addition ${index + 1} (${settings.basis === 'mass' ? 'wt%' : 'at%'})"
          data-addition="${index}" data-addition-field="amount" value="${esc(amount)}">
        <button type="button" class="glass-button" data-remove-addition="${index}" aria-label="Remove addition ${index + 1}">×</button>
      </div>`).join('')}</div>
      <button type="button" class="secondary" data-add-element ${settings.additions.length >= 117 ? 'disabled' : ''}>Add element</button>
      <output class="studio-balance" data-balance>${esc(balanceText(settings))}</output>`;
}

function settingsMarkup(node, catalog, components) {
  const s = node.settings;
  if (node.type === 'composition') return compositionFields(s);
  if (node.type === 'elementalDensity') return `<label>Elemental density data (JSON)
    <textarea data-field="record" rows="9" maxlength="24576" spellcheck="false">${esc(s.record)}</textarea></label>
    <p class="fine">Include the source, reference condition, and elements keyed by symbol. Each record uses density_g_cm3 and, for at%, molar_mass_g_mol.</p>`;
  if (node.type === 'strengthening' || node.type === 'strengtheningSum') {
    const fields = {solid_solution: 'solvent, solute_crss_mpa, maximum_mole_fraction, joint_solute_coverage',
      particle_bypass: 'young_modulus_gpa, shear_modulus_gpa, burgers_vector_m, obstacles, test_condition (for spherical Orowan)',
      grain_boundary: 'hall_petch_mpa_sqrt_m, grain_size_m',
      dislocations: 'coefficient, shear_modulus_gpa, burgers_vector_m, dislocation_density_m2'};
    return (node.type === 'strengthening' ? selectField(s, 'model', 'Mechanism', [
      ['solid_solution', 'Solid solution (Labusch)'], ['particle_bypass', 'Precipitate bypass'],
      ['grain_boundary', 'Grain boundary (Hall–Petch)'], ['dislocations', 'Dislocations (Taylor)'],
    ]) : '') + `<label>Calibration and state parameters (JSON)
      <textarea data-field="parameters" rows="8" maxlength="24576" spellcheck="false">${esc(s.parameters)}</textarea></label>
      <p class="fine">Include phase, condition, source, applicability, and ${esc(fields[s.model] ||
        'taylor_factor, matrix_friction_crss_mpa')}. Use matched coefficients and state inputs.</p>`;
  }
  if (node.type === 'textImage') return `<label>Text<textarea data-field="text" maxlength="1000" rows="4">${esc(s.text)}</textarea></label>
    <label>Text size (px)<input data-field="size" type="number" min="12" max="120" value="${s.size}"></label>
    <label>Text color<input data-field="color" type="color" value="${esc(s.color)}"></label>
    <label>Background<input data-field="background" type="color" value="${esc(s.background)}"></label>` +
    selectField(s, 'alignment', 'Alignment', [['left', 'Left'], ['center', 'Center'], ['right', 'Right']]);
  if (node.type === 'schedule') return `<fieldset class="studio-schedule-editor">
      ${processingScheduleMarkup('studio-', s)}
      <p class="fine">Equilibrium at each thermal setpoint. Hold duration, quench medium, and cold work are recorded conditions.</p>
      <div class="studio-schedule-options">
        <label>Pressure (Pa)<input data-schedule-option="pressure" type="number" min="0" max="1000000000" step="any" value="${esc(s.pressure)}" required></label>
        <label data-cooling-controls ${s.route === 'arc_melting' ? '' : 'hidden'}>Cooling points<input data-schedule-option="points" type="number" min="3" max="61" value="${esc(s.points)}" required></label>
      </div>
    </fieldset>`;
  if (Object.hasOwn(fileKinds, node.type)) {
    const [role, accept] = fileKinds[node.type];
    const available = role === 'physical' ? [['configured', catalog?.physical?.name || 'Configured physical data']] :
      families.map(key => {
        const source = catalog?.sources.find(item => item.family === key);
        return [key, source?.[role === 'assessment' ? 'thermodynamic' : 'mobility'] || `MatCalc ${key}`];
      });
    const library = role === 'assessment' ? assessmentGroups(components).filter(group => group.choices.length) : [];
    const choices = library.length ? `<label>Library assessment
      <select data-assessment-file><option value="">Choose an assessment</option>${library.map(group =>
        `<optgroup label="${esc(group.label)}">${group.choices.map(item =>
          `<option value="${item.id}" ${s.file?.id === item.file_id ? 'selected' : ''}>${esc(assessmentTitle(item))}</option>`).join('')}</optgroup>`).join('')}
      </select></label>` : '';
    return choices + selectField(s, 'preset', 'File preset', [['', s.file ? 'Selected file' : 'Select a file preset'], ...available]) +
      `<label>Upload file<input type="file" data-source-file accept="${accept}"></label>
      ${s.file ? `<p>${esc(s.file.name)}</p><code>${esc(s.file.id)}</code>` : ''}`;
  }
  if (node.type === 'binaryDiagram') return selectField(s, 'temperatureMode', 'Temperature range',
    [['manual', 'Manual limits'], ['auto', 'Auto · melting range + 30 K']]) +
    (s.temperatureMode === 'auto' ? '' : `<label>Minimum (K)<input data-field="minimum" type="number" min="1" max="6000" value="${s.minimum}"></label>
      <label>Maximum (K)<input data-field="maximum" type="number" min="1" max="6000" value="${s.maximum}"></label>`) +
    `<label>Pressure (Pa)<input data-field="pressure" type="number" min="1" max="1000000000" step="any" value="${s.pressure}"></label>` +
    selectField(s, 'resolution', 'Diagram quality', [['31,25,120', 'Quick · 775 checks'], ['51,41,200', 'Balanced · 2,091 checks'],
      ['81,61,320', 'Detailed · 4,941 checks'], ['101,101,640', 'Fine · 10,201 checks']]);
  if (node.type === 'phaseData') return phaseDataMarkup(s, esc);
  if (node.type === 'optimizer') return `<label>Vary addition
      <input data-field="element" maxlength="2" spellcheck="false" value="${esc(s.element)}"></label>
    <label>Minimum (% in seed basis)<input data-field="minimum" type="number" min="0" max="100" step="any" value="${esc(s.minimum)}"></label>
    <label>Maximum (% in seed basis)<input data-field="maximum" type="number" min="0" max="100" step="any" value="${esc(s.maximum)}"></label>
    <label>Initial samples<input data-field="points" type="number" min="3" max="41" step="1" value="${esc(s.points)}"></label>
    <label>Refinement samples<input data-field="refinement" type="number" min="0" max="32" step="1" value="${esc(s.refinement)}"></label>
    ${selectField(s, 'objective', 'Objective', [['density', 'Density'], ['phase_fraction', 'Phase fraction']])}
    ${s.objective === 'phase_fraction' ? `<label>Final equilibrium phase model
      <input data-field="phase" maxlength="64" spellcheck="false" value="${esc(s.phase)}"></label>` : ''}
    ${selectField(s, 'goal', 'Goal', [['minimize', 'Minimize'], ['maximize', 'Maximize'],
      ...(s.objective === 'phase_fraction' ? [['target', 'Match a target']] : [])])}
    ${s.objective === 'phase_fraction' && s.goal === 'target' ? `<label>Target (mol%)<input data-field="target" type="number" min="0" max="100" step="any" value="${esc(s.target)}"></label>` : ''}
    <label>Constraint phase (optional)
      <input data-field="minimumPhase" maxlength="64" spellcheck="false" value="${esc(s.minimumPhase)}"></label>
    <label>Constraint minimum (mol%)
      <input data-field="minimumPhasePercent" inputmode="decimal" maxlength="8" value="${esc(s.minimumPhasePercent)}"></label>
    <label>Minimum disordered FCC (mol%, optional)
      <input data-field="fccMinimum" inputmode="decimal" maxlength="8" value="${esc(s.fccMinimum)}"></label>
    <p class="fine">Samples the full range evenly, then refines the best and similar local optima.</p>`;
  if (node.type === 'phaseAssignment') return `<label><input type="checkbox" data-field="references"
    ${s.references ? 'checked' : ''}> Use compatible reference properties</label>
    <label><input type="checkbox" data-field="online" ${s.online ? 'checked' : ''}> Allow Materials Project lookups</label>`;
  if (node.type === 'tracer') return `<label>Final phase or phase instance (optional)
    <input data-field="phase" maxlength="240" placeholder="Automatic" value="${esc(s.phase)}"></label>`;
  if (node.type === 'density') return `<label><input type="checkbox" data-field="references" ${s.references ? 'checked' : ''}> Use compatible reference volumes</label>
    <label><input type="checkbox" data-field="parentDensity" ${s.parentDensity ? 'checked' : ''}> Allow disordered parent density</label>
    <label>Porosity (vol%)<input data-field="porosity" inputmode="decimal" value="${esc(s.porosity)}" maxlength="20"></label>
    <label>Porosity source<input data-field="porositySource" value="${esc(s.porositySource)}" maxlength="240"></label>`;
  if (node.type === 'solidification') return `<label>Temperature step (K)
    <input data-field="temperatureStep" type="number" min="1" max="25" step="any" value="${esc(s.temperatureStep)}"></label>`;
  if (node.type === 'transformation') return `<label>Imposed cooling rate (K/s)
    <input data-field="coolingRate" type="number" min="0" step="any" value="${esc(s.coolingRate)}"></label>
    <label>Koistinen–Marburger model and calibration (JSON)
      <textarea data-field="parameters" rows="10" maxlength="24576" spellcheck="false">${esc(s.parameters)}</textarea></label>
    <p class="fine">Requires a verified single parent phase and a matching composition, pressure and thermal history.</p>`;
  if (node.type === 'fccMechanical') return `<label>Condition and calibration JSON
    <textarea data-field="parameters" rows="8" maxlength="24576" spellcheck="false">${esc(s.parameters)}</textarea></label>
    <button type="button" class="secondary" data-mechanical-template>Download calibration template</button>`;
  if (node.type === 'precipitation') return `<p class="fine">A matching preset loads automatically.</p>
    <details ${s.parameters ? 'open' : ''}><summary>Parameter overrides</summary>
      <label>Load parameters<input type="file" data-precipitation-file accept=".json,.kdb"></label>
      <label>Parameter JSON<textarea data-field="parameters" rows="7" maxlength="24576"
        spellcheck="false">${esc(s.parameters)}</textarea></label>
      <button type="button" class="secondary" data-precipitation-template>Download parameter template</button>
      <p class="fine">KDB import drafts constant energies and volumes. Verify phase names and volume basis, then supply Kawin nucleation inputs.</p>
    </details>`;
  if (node.type === 'microstructureInput') return `<label>Microstructure JSON<input type="file"
    data-microstructure-file accept=".json"></label>
    <button type="button" class="secondary" data-microstructure-template>Download microstructure template</button>`;
  if (node.type === 'opticalColors') return `<label><input type="checkbox" data-field="firstPrinciples"
    ${s.firstPrinciples ? 'checked' : ''}> Calculate missing spectra with DFT</label>
    ${s.firstPrinciples ? `<label><input type="checkbox" data-field="denserMesh"
      ${s.denserMesh ? 'checked' : ''}> Use denser electronic sampling</label>` : ''}
    <label>Exposed area fractions (optional JSON)
      <textarea data-field="surface" rows="3" maxlength="8192" spellcheck="false"
        placeholder='{"source":"Polished section","area_fractions":{"FCC_A1":1}}'>${esc(s.surface)}</textarea></label>
    <p class="fine">With a Final Phase Set, the default uses phase volume fractions for a representative polished section.</p>
    <details ${s.measuredSpectra ? 'open' : ''}><summary>Measured phase spectra</summary>
      <label>Reflectance records (JSON)<textarea data-field="measuredSpectra" rows="4" maxlength="131072"
        spellcheck="false">${esc(s.measuredSpectra)}</textarea></label>
      <button type="button" class="secondary" data-optical-template>Download reflectance template</button>
    </details>
    <button type="button" class="secondary" data-screen-optics>Screen optical library</button>`;
  return '';
}

export function initAlloyStudio(root, openDiagram) {
  const saved = savedWorkspace();
  let graph = saved.graph, activeProject = saved.project, selected = graph.nodes.find(node => node.type === 'composition')?.id;
  let busy = false, opened = false, sourceCatalog, camera = {x: 24, y: 24, scale: 1};
  let gesture, armed, menuState, drawFrame, entryTimer, logEntries = [], suppressClick = false;
  let scheduleEditor, microstructureResize, drawMicrostructureSample, removedNode, opticalScreen;
  const messages = new Map();
  const name = document.getElementById('studio-project-name');
  root.innerHTML = `<section class="studio-workspace" aria-label="Alloy workflow">
    <div class="studio-bar"><button class="glass-button" type="button" data-action="project" aria-expanded="false">Project</button>
      <button class="glass-button" type="button" data-action="add" aria-expanded="false">Add node</button>
      <button class="glass-button" type="button" data-action="fit">Fit graph</button>
      <button class="glass-button" type="button" data-action="zoom-out" aria-label="Zoom out">−</button>
      <button class="glass-button" type="button" data-action="zoom-in" aria-label="Zoom in">+</button>
      <button class="glass-button studio-right" type="button" data-action="inspector" aria-expanded="true">Inspector</button>
      <button class="primary" type="button" data-action="run">▶ Run graph</button></div>
    <div class="studio-body"><div class="studio-viewport" tabindex="0" aria-label="Workflow canvas">
      <div class="studio-world"><svg aria-hidden="true" class="studio-wires"></svg><div class="studio-nodes"></div><div class="studio-reroutes"></div></div>
      <div class="studio-library" hidden><input type="search" placeholder="Search nodes…" aria-label="Search nodes"><div class="studio-matches"></div></div>
    </div><aside class="studio-inspector" aria-label="Node inspector"></aside>
    </div>
    <dialog class="studio-project panel" aria-labelledby="studio-project-heading">
      <header><h2 id="studio-project-heading">Projects</h2>
        <button type="button" class="glass-button" data-project-close autofocus aria-label="Close projects">×</button></header>
      <section aria-labelledby="studio-user-projects"><h3 id="studio-user-projects">User Projects</h3>
        <div class="studio-project-scroll"><div class="studio-project-row" data-user-projects></div></div></section>
      <section aria-labelledby="studio-example-projects"><h3 id="studio-example-projects">Example Projects</h3>
        <div class="studio-project-scroll"><div class="studio-project-row" data-example-projects></div></div></section>
      <footer><label data-project-name-field hidden>Project name<input type="text" maxlength="100" data-project-name></label>
        <label class="glass-button studio-project-import">Open workflow<input type="file" data-open-graph accept=".rutile,.json"></label>
        <button type="button" class="glass-button" data-action="save">Export workflow</button>
        <button type="button" class="glass-button" data-open="optimize" data-alloy-mode="create">Create alloy</button>
        <button type="button" class="glass-button" data-open="optimize" data-alloy-mode="optimize">Optimize alloy</button>
      </footer>
    </dialog>
    <div class="studio-status"><output aria-live="polite">Ready</output><progress max="100" hidden aria-label="Calculation progress"></progress>
      <button type="button" class="glass-button" data-action="undo-remove" hidden>Undo removal</button>
      <button type="button" class="glass-button" data-action="cancel" hidden>Cancel</button>
      <button type="button" class="glass-button" data-action="log" aria-expanded="false">Run log</button></div>
    <section class="studio-drawer studio-log" aria-label="Run log" hidden><h2>Run log</h2><ol></ol></section>
    <dialog class="studio-research" aria-labelledby="studio-research-heading">
      <header><h2 id="studio-research-heading">Reference research</h2>
      <button type="button" class="secondary" data-research-close title="Close this view and let the agent keep running">Close view</button></header>
      <p class="fine" role="status" data-research-notice></p>
      <div data-research-body></div>
    </dialog>
    </section>`;
  const find = selector => root.querySelector(selector);
  const toolbar = find('.studio-bar');
  toolbar.prepend(name.closest('.studio-heading'));
  const viewport = find('.studio-viewport'), world = find('.studio-world'), nodes = find('.studio-nodes');
  const wires = find('.studio-wires'), reroutes = find('.studio-reroutes'), inspector = find('.studio-inspector'), library = find('.studio-library');
  const search = library.querySelector('input'), matches = find('.studio-matches'), progress = find('progress');
  const status = find('.studio-status output'), projectPicker = find('.studio-project');
  const action = key => find(`[data-action="${key}"]`);
  const byId = id => graph.nodes.find(node => node.id === id);
  const runs = createStudioRuns(() => graph, () => { persist(true); renderNodes(); renderInspector(); }, report, () => sourceCatalog, viewerAppearance);
  const openResearch = createReferenceResearch(find('.studio-research'), {
    escape: esc, format, apply: applyResearch, message: value => { status.textContent = value; },
  });

  function persist(keepRemoval = false, savedEntries) {
    if (!keepRemoval) removedNode = null;
    action('undo-remove').hidden = !removedNode;
    const entries = savedEntries ?? [...runs.results.entries()].flatMap(([id, {job, key, result}]) => {
      if (job) return [[id, {job, key}]];
      return ['elemental-density', 'strength-increment', 'strength-sum'].includes(result.kind) ? [[id, {key, local: true}]] : [];
    });
    const savedProject = JSON.stringify({graph, runs: entries, project: activeProject});
    try {
      localStorage.setItem(projectPrefix + activeProject, savedProject);
      // Keep a small active-project pointer and the prior format readable during migration.
      localStorage.setItem(storageKey, JSON.stringify({project: activeProject}));
    } catch { status.textContent = 'Browser storage unavailable. Export the workflow to keep it.'; }
  }

  function projectWorkspace(id) {
    try { return restoreWorkspace(JSON.parse(localStorage.getItem(projectPrefix + id))); }
    catch { return null; }
  }

  function projectCards() {
    const card = (id, value) => {
      const thumb = graphThumbnail(value, operations);
      return `<button class="glass-button studio-project-card" type="button" data-project-id="${id}" aria-pressed="${id === activeProject}">
        ${thumb ? `<img src="${esc(thumb.src)}" alt="">` : '<span></span>'}<span>${esc(value.name)}</span></button>`;
    };
    const users = new Map();
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(projectPrefix)) continue;
      const id = key.slice(projectPrefix.length);
      if (examples.has(id) || !/^[a-f0-9-]{36}$/.test(id)) continue;
      const savedProject = projectWorkspace(id);
      if (savedProject) users.set(id, savedProject.graph);
    }
    if (!examples.has(activeProject)) users.set(activeProject, graph);
    find('[data-user-projects]').innerHTML = '<button class="glass-button studio-project-card studio-project-new" type="button" data-project-id="new">' +
      '<span aria-hidden="true">+</span><span>New</span></button>' +
      [...users].map(([id, value]) => card(id, value)).join('');
    find('[data-example-projects]').innerHTML = [...examples].map(([id, create]) =>
      card(id, id === activeProject ? graph : projectWorkspace(id)?.graph ?? create())).join('');
    for (const button of projectPicker.querySelectorAll('[data-project-id]')) button.disabled = busy;
    find('[data-project-name-field]').hidden = examples.has(activeProject);
    find('[data-project-name]').value = graph.name;
  }

  let pickerTimer;
  function openProjects() {
    clearTimeout(pickerTimer);
    if (projectPicker.open && !projectPicker.classList.contains('closing')) return;
    projectCards();
    projectPicker.classList.remove('closing');
    if (!projectPicker.open) projectPicker.showModal();
    action('project').setAttribute('aria-expanded', 'true');
    try { sessionStorage.setItem(storageKey + '.pickerSeen', 'true'); } catch { /* Session storage is optional. */ }
  }

  function closeProjects() {
    if (!projectPicker.open || projectPicker.classList.contains('closing')) return;
    projectPicker.classList.add('closing');
    action('project').setAttribute('aria-expanded', 'false');
    const delay = document.body.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180;
    pickerTimer = setTimeout(() => {
      projectPicker.close();
      projectPicker.classList.remove('closing');
      action('project').focus({preventScroll: true});
    }, delay);
  }

  projectPicker.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  projectPicker.addEventListener('cancel', event => { event.preventDefault(); closeProjects(); });
  projectPicker.addEventListener('click', event => {
    if (event.target !== projectPicker) return;
    const bounds = projectPicker.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeProjects();
  });

  function title(node) {
    return node.label || operations[node.type].title;
  }

  function resultNode(node) {
    if (node.type === 'viewer') return runs.upstream(node, 'phase');
    if (node.type === 'microstructureViewer') {
      const input = runs.upstream(node, 'microstructure');
      return input && resultNode(input);
    }
    return node;
  }

  function valueFor(node) {
    const target = resultNode(node);
    return target && (target.type === 'microstructureInput' ? runs.current(target) : runs.results.get(target.id));
  }

  function viewerAppearance(node, sample) {
    const sourceNode = runs.upstream(node, 'colors');
    if (sourceNode?.type === 'opticalColors') {
      const optical = runs.current(sourceNode)?.result;
      const result = valueFor(node)?.result;
      const microstructure = result?.microstructure;
      const selectedSample = sample ?? microstructure?.samples.at(-1);
      const gray = Object.fromEntries((selectedSample?.precipitates ?? []).map(phase => [phase.phase, '#aaa9a8']));
      if (microstructure) gray[microstructure.matrix_phase] = '#57595a';
      return {mode: 'spectral', colors: {...gray, ...spectralMatrixColors(optical, result, selectedSample)}};
    }
    const settings = sourceNode?.settings;
    const mode = settings?.appearance ?? 'schematic';
    const record = settings?.[appearancePaletteKey(mode)];
    const etchant = settings?.etchant?.trim(), conditions = settings?.etchConditions?.trim(), source = settings?.etchSource?.trim();
    const hasEtchReference = Boolean(etchant && conditions && source);
    return {mode, etchant, conditions, source, hasEtchReference, references: record?.references ?? {},
      colors: mode === 'etched' && !hasEtchReference ? {} : record?.colors ?? {}};
  }

  function activePhasePalette(node) {
    return node.settings[appearancePaletteKey(node.settings.appearance)];
  }

  function connectedPhaseKeys(node) {
    const phases = new Set();
    for (const [from, output, to] of graph.edges) {
      if (from !== node.id || output !== 'colors') continue;
      const value = valueFor(byId(to))?.result.microstructure;
      if (!value) continue;
      phases.add(value.matrix_phase);
      for (const sample of value.samples) for (const phase of sample.precipitates) phases.add(phase.phase);
    }
    return [...phases].filter(phase => colorPhaseKey.test(phase) && !Object.hasOwn(activePhasePalette(node).colors, phase))
      .sort().slice(0, phaseColorLimit);
  }

  function updatePhaseColors(node, colors, references = activePhasePalette(node).references) {
    node.settings[appearancePaletteKey(node.settings.appearance)] = phaseColorRecord(colors, references);
    persist();
    renderMicrostructurePreviews();
    refreshStatuses();
  }

  function rawPhaseSet(node) {
    const source = runs.upstream(node, 'phase');
    return source && runs.results.get(source.id)?.result.phase_set;
  }

  function note(node) {
    const stored = valueFor(node);
    const current = stored && runs.current(resultNode(node));
    const recent = messages.get(node.id);
    if (recent?.state === 'running' || recent?.state === 'failed') return recent;
    if (Object.hasOwn(fileKinds, node.type)) {
      const input = runs.sourceInput(node, fileKinds[node.type][0]);
      return input.issue ? {text: input.issue, state: 'blocked'} : {text: input.name};
    }
    const override = node.type === 'composition' && runs.upstream(node, 'candidate');
    if (override) {
      const candidate = runs.current(override)?.result.best;
      return candidate ? {text: `From optimizer · ${candidateComposition(candidate)}`, state: 'complete'} :
        {text: 'Waiting for a current optimizer candidate'};
    }
    const issue =
      node.type === 'schedule' ? scheduleIssue(node.settings) :
      operations[node.type].run || operations[node.type].group === 'viewer' ||
      ['composition', 'phaseData', 'microstructureInput', 'elementalDensity'].includes(node.type) ? runs.inputIssue(node) : null;
    if (issue) return {text: issue, state: 'blocked'};
    if (stored && !current) return {text: 'Stale result', state: 'stale'};
    if (current) {
      const result = current.result;
      if (node.type === 'binaryDiagram') return {text: 'Saved to Data', state: result.mapping_status === 'completed' ? 'complete' : 'coverage'};
      if (node.type === 'optimizer') return result.best ?
        {text: `${format(optimizationValue(result.best, result.settings))} ${optimizationUnit(result.settings)} · ${result.state === 'partial' ? 'partial coverage' : 'best sampled'}`,
          state: 'complete'} : {text: 'No usable candidate', state: 'unavailable'};
      if (result.microstructure) {
        const {samples, matrix_phase: matrix} = result.microstructure;
        const final = samples.at(-1);
        const fraction = final.precipitates.every(phase => Number.isFinite(phase.volume_fraction))
          ? final.precipitates.reduce((sum, phase) => sum + phase.volume_fraction, 0) : null;
        return {text: `${fraction === null ? matrix : `${format(fraction * 100)} vol.% precipitates`} · ${format(final.time_s)} s`, state: 'complete'};
      }
      if (node.type === 'opticalColors') {
        const count = result.optical_phases.filter(phase => phase.color).length;
        return {text: `${count} of ${result.optical_phases.length} phase spectra available`, state: count ? 'complete' : 'coverage'};
      }
      if (node.type === 'solidification') {
        const value = result.solidification;
        return {text: `${format(100 * value.samples.at(-1).solid_fraction_mole)} mol% solid`,
          state: value.state === 'completed' ? 'complete' : 'coverage'};
      }
      if (node.type === 'transformation') return result.quench.state === 'unavailable'
        ? {text: 'Quench estimate unavailable · equilibrium shown', state: 'coverage'}
        : {text: `${format(100 * result.quench.phases[0].volume_fraction)} vol.% ${result.quench.phases[0].phase}`, state: 'complete'};
      if (node.type === 'fccMechanical') {
        const properties = Object.values(result.mechanical.properties);
        const count = properties.filter(row => row.state === 'estimated').length;
        return {text: `${count} of ${properties.length} properties estimated`,
          state: count === properties.length ? 'complete' : 'coverage'};
      }
      if (node.type === 'strengthening' || node.type === 'strengtheningSum') {
        const value = result.increment ?? result;
        return {text: `${format(value.value_mpa)} MPa · ${value.basis === 'crss' ? 'CRSS' : 'tensile'}`, state: 'complete'};
      }
      if (node.type === 'projectIcon') return {text: 'Project icon set', state: 'complete'};
      if (node.type === 'elasticity') {
        const value = result.properties.modulus;
        return value.state === 'estimated' ? {text: `E ${format(value.young_modulus_gpa)} GPa`, state: 'complete'} :
          {text: value.reason, state: 'coverage'};
      }
      if (node.type === 'density') {
        const density = result.properties?.density;
        return density?.state === 'estimated' ? {text: `${format(density.value_g_cm3)} g/cm³`, state: 'complete'}
          : {text: `${format(100 * (result.properties?.density_coverage_mole_fraction || 0))} mol% covered · Phase data needed`, state: 'coverage'};
      }
      if (node.type === 'tracer') return result.kawin.state === 'completed'
        ? {text: `${result.kawin.phase} · ${format(result.kawin.temperature_k)} K${result.kawin.reference_only ? ' · reference only' : ''}`, state: 'complete'}
        : {text: 'Unavailable · inspect inputs', state: 'unavailable'};
      const set = result.phase_set || result.final;
      const count = set.phases.length;
      if (node.type === 'phaseAssignment') {
        const unresolved = set.phases.filter(phaseReferenceMissing).length;
        if (unresolved) return {text: `${unresolved} of ${count} phases need reference data`, state: 'coverage'};
      }
      return {text: `${count} ${count === 1 ? 'phase' : 'phases'} · ${format(set.temperature_k)} K`, state: 'complete'};
    }
    if (node.type === 'phaseData') return {text: [node.settings.materialId, node.settings.name].filter(Boolean).join(' · ')};
    if (node.type === 'phaseColors') {
      const count = Object.keys(activePhasePalette(node).colors).length;
      return {text: `${count} phase ${count === 1 ? 'color' : 'colors'}`};
    }
    return {text: ''};
  }

  function renderNodes() {
    name.textContent = graph.name;
    const existing = new Set([...nodes.children].map(element => element.dataset.node));
    nodes.innerHTML = graph.nodes.map(node => {
      const operation = operations[node.type];
      const variable = variableKinds[node.type];
      const fields = node.type === 'composition' && !runs.upstream(node, 'candidate')
        ? `<output class="studio-balance" data-balance>${esc(balanceText(node.settings))}</output>` : '';
      const pinRows = (io, direction) => Object.entries(io || {}).map(([key, pin]) => {
        const connected = graph.edges.some(edge => direction === 'output' ? edge[0] === node.id && edge[1] === key : edge[2] === node.id && edge[3] === key);
        return `<button type="button" class="studio-pin ${direction}${connected ? ' connected' : ''}${variable ? ' studio-variable-port' : ''}" data-pin="${key}"
          data-direction="${direction}" data-type="${pin.type}"
          aria-label="${esc(`${title(node)} ${pin.label} ${direction}`)}"><i aria-hidden="true"></i>${variable ?
            `<span class="visually-hidden">${pin.label}</span>` : pin.label}</button>`;
      }).join('');
      const connected = graph.edges.some(edge => edge[0] === node.id || edge[2] === node.id);
      const attributes = `data-node="${node.id}" data-group="${operation.group}" style="left:${node.x}px;top:${node.y}px"`;
      const classes = `studio-node${connected ? '' : ' detached'}${existing.has(node.id) ? '' : ' introduced'}`;
      if (variable) return `<article class="${classes} studio-variable" ${attributes} data-type="${Object.values(operation.outputs)[0].type}">
        <header><button type="button" class="studio-title" data-title>
          <span class="studio-variable-kind">${variable}</span><span class="studio-node-note"></span>
        </button></header>
        ${pinRows(operation.outputs, 'output')}
      </article>`;
      const configured = node.type === 'optimizer' ? `<button type="button" class="studio-optimizer-preview" data-inspect-optimizer aria-label="Inspect optimization plots">
          <svg class="studio-optimizer-plot" data-optimizer-card role="img" aria-label="Objective vs composition"></svg></button>` :
        node.type === 'schedule' ? `<button type="button" class="studio-schedule-preview" data-edit-schedule aria-label="Edit processing schedule">
          <svg class="thermal-plot" role="img" aria-label="Planned temperature by event"></svg>
          <span>Edit schedule</span></button>` : node.type === 'microstructureViewer' ?
        `<button type="button" class="studio-microstructure-preview" data-inspect-microstructure aria-label="Inspect microstructure">
          <canvas class="studio-microstructure-canvas" aria-hidden="true"></canvas>
          <span data-preview-caption></span></button>` : '';
      const phases = node.type === 'phaseAssignment' ? rawPhaseSet(node)?.phases || graph.edges
        .filter(edge => edge[2] === node.id && inputPort(node, edge[3])?.type === 'phase-record')
        .map(edge => ({instance_id: edge[3], label: byId(edge[0]).settings.name || 'Configured Phase Data'})) : [];
      const phaseRows = node.type === 'phaseAssignment' ? `<div class="studio-phase-lines">
        ${phases.length ? phases.slice(0, 5).map(phase => {
          const key = phase.instance_id;
          const connected = Boolean(runs.upstream(node, key));
          return `<button type="button" class="studio-pin input${connected ? ' connected' : ''}" data-pin="${key}"
            data-direction="input" data-type="phase-record" aria-label="Phase Data input for ${esc(phase.label)}">
            <i aria-hidden="true"></i>${esc(phase.label)}</button>`;
        }).join('') : '<p class="fine">Run equilibrium to list phases.</p>'}
        ${phases.length > 5 ? `<button type="button" class="studio-pin input studio-more-phases" data-phase-overflow data-type="phase-record">
          <i aria-hidden="true"></i>+${phases.length - 5} in Inspector</button>` : ''}
      </div>` : '';
      return `<article class="${classes}${configured ? ' studio-visual-node' : ''}" ${attributes}>
        <header><button type="button" class="studio-title" data-title>${esc(title(node))}</button>${operation.run ?
          `<button type="button" class="studio-play" aria-label="Run ${esc(title(node))}" data-play>▶</button>` : ''}</header>
        ${fields ? `<div class="studio-inline-fields" data-inline="${node.type}">${fields}</div>` : ''}
        ${configured ? `<div class="studio-visual-content"><div class="studio-side-input">${pinRows(operation.inputs, 'input')}</div>
          ${configured}<div class="studio-side-output">${pinRows(operation.outputs, 'output')}</div></div>` :
          `<div class="studio-pins">${pinRows(operation.inputs, 'input')}${phaseRows}${pinRows(operation.outputs, 'output')}</div>`}
        <p class="studio-node-note" ${fields ? 'hidden' : ''}></p><div class="studio-node-rail" hidden><span></span></div></article>`;
    }).join('');
    renderReroutes();
    for (const plot of nodes.querySelectorAll('.studio-schedule-preview svg')) {
      const node = byId(plot.closest('[data-node]').dataset.node);
      renderSchedulePlot(plot, schedulePoints(node.settings), {preview: true});
    }
    renderMicrostructurePreviews();
    for (const node of graph.nodes.filter(node => node.type === 'optimizer')) renderOptimizerPlots(node);
    refreshPinHints();
    refreshStatuses();
    draw();
  }

  function renderOptimizerPlots(node) {
    const searching = messages.get(node.id)?.state === 'running';
    const live = runs.optimizationPreviews.get(node.id);
    const data = live || (searching ? null : runs.current(node)?.result) || {settings: {...node.settings,
      element: /^[A-Za-z]{1,2}$/.test(node.settings.element) ? node.settings.element.toUpperCase() : 'Addition',
      basis: runs.upstream(node, 'composition')?.settings.basis}};
    const cardPlot = nodes.querySelector(`[data-node="${node.id}"] [data-optimizer-card]`);
    if (cardPlot) renderOptimizationPlot(cardPlot, data);
    if (selected !== node.id) return;
    const plot = inspector.querySelector('[data-optimizer-inspector]');
    if (plot) renderOptimizationPlot(plot, data);
    const history = inspector.querySelector('[data-optimizer-history]');
    if (history) {
      history.closest('details').hidden = data.settings.objective !== 'density' || data.settings.goal === 'maximize';
      renderOptimizationPlot(history, data, {elapsed: true});
    }
    const thermal = inspector.querySelector('[data-optimizer-thermal]');
    const saved = runs.results.get(node.id);
    if (thermal && saved) renderOptimizationPlot(thermal, saved.result, {thermal: true});
  }

  function renderMicrostructurePreviews() {
    for (const preview of nodes.querySelectorAll('[data-inspect-microstructure]')) {
      const node = byId(preview.closest('[data-node]').dataset.node);
      const value = valueFor(node)?.result.microstructure;
      const message = renderMicrostructureCanvas(preview.querySelector('canvas'), value, value?.samples.at(-1),
        value ? maximumParticleRadius(value) : 0, format, viewerAppearance(node), node.settings.grainBoundaries);
      preview.querySelector('[data-preview-caption]').textContent = value ? message || 'Final sample · synthetic micrograph' : 'Awaiting microstructure';
    }
  }

  function renderReroutes() {
    reroutes.innerHTML = graph.edges.flatMap(([from, output, to, input, route = []], index) => {
      if (!wireInput(to, input)) return [];
      const port = operations[byId(from).type].outputs[output];
      return route.map((_, pointIndex) => `<button type="button" class="studio-reroute" data-wire="${index}"
        data-route-point="${pointIndex}" data-type="${port.type}"
        aria-label="Reroute point ${pointIndex + 1} on ${port.label}" title="Drag to reroute · right-click to remove point"></button>`);
    }).join('');
  }

  function refreshStatuses() {
    for (const element of nodes.children) {
      const node = byId(element.dataset.node);
      const value = note(node), label = element.querySelector('.studio-node-note');
      element.classList.toggle('selected', node.id === selected);
      const titleButton = element.querySelector('[data-title]');
      titleButton.setAttribute('aria-pressed', String(node.id === selected));
      if (element.classList.contains('studio-variable')) {
        titleButton.setAttribute('aria-label', [title(node), value.text].filter(Boolean).join(' · '));
        label.title = value.text;
      }
      label.textContent = value.text;
      label.hidden = !value.text;
      label.dataset.status = value.state || 'ready';
      const play = element.querySelector('[data-play]');
      if (play) play.disabled = busy;
      for (const control of element.querySelectorAll('[data-field]')) control.disabled = busy;
      const rail = element.querySelector('.studio-node-rail');
      if (rail) {
        rail.hidden = !Number.isFinite(value.percent);
        if (!rail.hidden) rail.firstElementChild.style.width = `${value.percent}%`;
      }
    }
    action('run').disabled = busy;
    action('cancel').hidden = !busy;
    action('undo-remove').disabled = busy;
    for (const control of inspector.querySelectorAll('[data-field], [data-addition], [data-add-element], [data-remove-addition], [data-source-file], [data-assessment-file], [data-disconnect], [data-remove], [data-mp-phase], [data-add-phase-data], [data-owner], fieldset, [data-phase-color-editor] :is(input, button)')) {
      control.disabled = busy;
    }
    for (const button of projectPicker.querySelectorAll('[data-project-id]')) button.disabled = busy;
    find('[data-open-graph]').disabled = busy;
    updateInspectorState();
    draw();
  }

  function updateInspectorState() {
    const badge = inspector.querySelector('[data-inspector-state]');
    const node = byId(selected);
    if (!badge || !node) return;
    const value = note(node);
    const state = value.state || 'ready';
    badge.dataset.status = state;
    badge.textContent = {complete: 'Complete', failed: 'Error', stale: 'Stale', unavailable: 'Unavailable', blocked: 'Needs input', coverage: 'Missing data',
      running: 'Running', ready: 'Ready'}[state];
    const issue = inspector.querySelector('[data-input-issue]');
    issue.hidden = state !== 'blocked';
    issue.textContent = state === 'blocked' ? value.text : '';
    const apply = inspector.querySelector('[data-apply-candidate]');
    if (apply) apply.disabled = busy || !runs.current(node)?.result.best;
  }

  function renderInspector() {
    scheduleEditor?.dispose();
    scheduleEditor = null;
    microstructureResize?.disconnect();
    microstructureResize = null;
    drawMicrostructureSample = null;
    const node = byId(selected);
    if (!node) {
      inspector.innerHTML = `<div class="studio-inspector-heading"><h2>Inspector</h2></div>
        <section class="studio-inspector-card"><p class="fine">Select a node.</p>${nodeList()}</section>`;
      return;
    }
    const result = valueFor(node);
    const target = resultNode(node);
    const inputs = graph.edges.filter(edge => edge[2] === node.id);
    const outgoing = graph.edges.filter(edge => edge[0] === node.id);
    const wiresMarkup = [...inputs, ...outgoing].map(edge => {
      const target = byId(edge[2]);
      const port = inputPort(target, edge[3]);
      const label = port.type === 'phase-record' ? rawPhaseSet(target)?.phases.find(p => p.instance_id === edge[3])?.label || port.label : port.label;
      return `<li>${esc(title(byId(edge[0])))} → ${esc(title(target))}
        <button type="button" class="secondary" data-disconnect="${graph.edges.indexOf(edge)}" ${busy ? 'disabled' : ''}>Disconnect ${esc(label)}</button></li>`;
    }).join('');
    const override = node.type === 'composition' && runs.upstream(node, 'candidate');
    const seed = node.type === 'optimizer' && runs.upstream(node, 'composition');
    const manualSeed = seed?.type === 'composition' && !runs.upstream(seed, 'candidate');
    const context = node.type === 'assessmentFile' ? compositionContext(byId(outgoing.find(edge => edge[3] === 'assessment')?.[2])) : [];
    const settings = override ? `<p>Using Optimized Composition from ${esc(title(override))}.</p>` :
      node.type === 'phaseColors' ? phaseColorsMarkup(node.settings, connectedPhaseKeys(node), esc)
      : settingsMarkup(node, sourceCatalog, context);
    const appearance = viewerAppearance(node);
    const assignment = node.type === 'phaseAssignment' ? runs.current(node) : null;
    const missing = researchTargets(assignment?.result.phase_set).length;
    inspector.innerHTML = `<div class="studio-inspector-heading" data-group="${operations[node.type].group}">
        <h2 tabindex="-1">${esc(title(node))}</h2><span class="studio-badge" data-inspector-state></span></div>
      <p class="fine studio-warning" data-input-issue hidden></p>
      ${settings ? `<section class="studio-inspector-card studio-settings">${node.type === 'schedule' ? '' : '<h3>Inputs</h3>'}${settings}</section>` : ''}
      ${node.type === 'optimizer' ? `<section class="studio-inspector-card studio-search-plots">
        <h3 tabindex="-1">Search progress</h3><svg data-optimizer-inspector class="studio-optimizer-plot" role="img" aria-label="Objective vs composition"></svg>
        <p class="fine">Cyan band · working interval. Green ring · best feasible sample. Amber · below phase-fraction limit. × · unavailable value.</p>
        <details open><summary>Best feasible density over search time</summary>
          <svg data-optimizer-history class="studio-optimizer-plot" role="img" aria-label="Best feasible density vs elapsed time"></svg></details></section>` : ''}
      ${node.type === 'phaseAssignment' ? `<section class="studio-inspector-card"><h3>Phases</h3>
      ${assignment ? `<div class="studio-research-actions">${missing ?
        '<button type="button" class="secondary" data-research-start>Find missing data</button>' : ''}
        <button type="button" class="secondary" data-research-history>Reference research</button></div>` : ''}
      ${phaseAssignmentMarkup(node, rawPhaseSet(node), assignment?.result.phase_set, runs.upstream, esc, format)}</section>` : ''}
      ${result ? `<section class="studio-inspector-card studio-results">${result.result.microstructure ? '' : '<h3>Result</h3>'}
      <p class="fine" data-stale ${runs.current(target) ? 'hidden' : ''}>Stale · values describe the previous run.</p>
      ${resultMarkup(node, result, appearance)}
      ${manualSeed && result.result.best ? '<button type="button" class="secondary" data-apply-candidate>Apply to seed composition</button>' : ''}
      <button type="button" class="secondary" data-export-result>Export result JSON</button></section>` : ''}
      ${node.type === 'opticalColors' && opticalScreen ? `<section class="studio-inspector-card"><h3>Intermetallic screen</h3>
        ${opticalScreenMarkup(opticalScreen, esc, format)}</section>` : ''}
      ${messages.get(node.id)?.state === 'failed' ? `<p class="error">${esc(messages.get(node.id).text)}</p>` : ''}
      <details><summary>Connections (${inputs.length + outgoing.length})</summary><ul>${wiresMarkup}</ul></details>
      <details><summary>Nodes (${graph.nodes.length})</summary>${nodeList()}</details>
      <button type="button" class="secondary studio-remove" data-remove ${busy ? 'disabled' : ''}>Remove node</button>`;
    if (node.type === 'textImage' && !runs.inputIssue(node)) {
      const image = runs.imageOutput(node);
      if (image) inspector.querySelector('.studio-settings').insertAdjacentHTML('beforeend',
        `<img class="studio-image-result" src="${esc(image.src)}" alt="Rendered text preview">`);
    }
    updateInspectorState();
    if (node.type === 'schedule') {
      scheduleEditor = initProcessingEvents(values => editSchedule(node, values),
        {root: inspector, prefix: 'studio-', settings: node.settings, live: true});
      inspector.querySelector('.studio-schedule-options').addEventListener('input', event => {
        const {target} = event;
        editSchedule(node, {[target.dataset.scheduleOption]: target.valueAsNumber});
      });
    }
    const microstructure = result?.result.microstructure;
    if (microstructure) {
      const canvas = inspector.querySelector('[data-microstructure-canvas]');
      const slider = inspector.querySelector('[data-microstructure-sample]');
      const empty = inspector.querySelector('[data-microstructure-empty]');
      const maximum = maximumParticleRadius(microstructure);
      drawMicrostructureSample = () => {
        const sample = microstructure.samples[slider?.valueAsNumber ?? 0];
        const sampleAppearance = viewerAppearance(node, sample);
        const message = renderMicrostructureCanvas(canvas, microstructure, sample, maximum, format, sampleAppearance,
          node.type === 'microstructureViewer' && node.settings.grainBoundaries);
        inspector.querySelector('[data-matrix-swatch]')?.style.setProperty('--phase-color',
          phaseColor(microstructure.matrix_phase, sampleAppearance.colors, true));
        empty.textContent = message;
        empty.hidden = !message;
      };
      drawMicrostructureSample();
      microstructureResize = new ResizeObserver(drawMicrostructureSample);
      microstructureResize.observe(canvas);
    }
    if (busy) for (const control of inspector.querySelectorAll('[data-field], [data-addition], [data-add-element], [data-remove-addition], [data-source-file], [data-assessment-file], [data-precipitation-file], [data-microstructure-file], [data-mp-phase], [data-add-phase-data], [data-owner], fieldset, [data-phase-color-editor] :is(input, button)')) control.disabled = true;
    if (node.type === 'optimizer') renderOptimizerPlots(node);
    refreshPinHints();
  }

  function editSchedule(node, values) {
    if (busy) return;
    const next = Object.fromEntries(Object.entries(values).map(([key, value]) =>
      [key, key === 'events' ? restoreScheduleEvents(value) : Number.isNaN(value) ? null : value]));
    if (Object.entries(next).every(([key, value]) => JSON.stringify(node.settings[key]) === JSON.stringify(value))) return;
    Object.assign(node.settings, next);
    messages.clear();
    persist();
    inspector.querySelector('[data-cooling-controls]').hidden = node.settings.route !== 'arc_melting';
    const plot = nodes.querySelector(`[data-node="${node.id}"] .studio-schedule-preview svg`);
    renderSchedulePlot(plot, schedulePoints(node.settings), {preview: true});
    refreshStatuses();
  }

  function nodeList() {
    return graph.nodes.map(node => `<button type="button" data-select="${node.id}">${esc(title(node))}</button>`).join('');
  }

  function select(id) {
    selected = id;
    togglePanel('inspector', true);
    refreshStatuses();
    renderInspector();
  }

  function togglePanel(panel, visible) {
    const region = panel === 'inspector' ? inspector : find(`.studio-${panel}`);
    region.hidden = !(visible ?? region.hidden);
    action(panel).setAttribute('aria-expanded', String(!region.hidden));
    if (panel === 'inspector') find('.studio-body').classList.toggle('inspector-closed', region.hidden);
    draw();
  }

  function translate() {
    world.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`;
    viewport.style.setProperty('--major-grid', `${100 * camera.scale}px`);
    viewport.style.setProperty('--minor-grid', `${20 * camera.scale}px`);
    viewport.style.setProperty('--grid-x', `${camera.x}px`);
    viewport.style.setProperty('--grid-y', `${camera.y}px`);
    world.style.setProperty('--reroute-scale', Math.max(1, 1 / camera.scale));
    draw();
  }

  function point(event) {
    const box = viewport.getBoundingClientRect();
    return {x: event.clientX - box.left, y: event.clientY - box.top};
  }

  function graphPoint(x, y) {
    return {x: (x - camera.x) / camera.scale, y: (y - camera.y) / camera.scale};
  }

  function fit() {
    if (!nodes.children.length || !viewport.clientWidth) return;
    const x = Math.min(...graph.nodes.map(node => node.x)), y = Math.min(...graph.nodes.map(node => node.y));
    const cards = [...nodes.children];
    const width = Math.max(...cards.map(el => byId(el.dataset.node).x + el.offsetWidth)) - x;
    const height = Math.max(...cards.map(el => byId(el.dataset.node).y + el.offsetHeight)) - y;
    const scale = Math.max(.25, Math.min(1.1, (viewport.clientWidth - 54) / width, (viewport.clientHeight - 52) / height));
    camera = {scale, x: (viewport.clientWidth - width * scale) / 2 - x * scale, y: (viewport.clientHeight - height * scale) / 2 - y * scale};
    translate();
  }

  function zoom(factor, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
    const scale = Math.max(.25, Math.min(2, camera.scale * factor));
    const ratio = scale / camera.scale;
    camera = {scale, x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio};
    translate();
  }

  function pinElement(id, key, direction) {
    return nodes.querySelector(`[data-node="${id}"] [data-pin="${key}"][data-direction="${direction}"]`);
  }

  function wireInput(id, key) {
    return pinElement(id, key, 'input') ||
      (inputPort(byId(id), key)?.type === 'phase-record' && rawPhaseSet(byId(id))?.phases.some(phase => phase.instance_id === key)
        ? nodes.querySelector(`[data-node="${id}"] [data-phase-overflow]`) : null);
  }

  const pinOwner = pin => pin.dataset.owner || pin.closest('[data-node]')?.dataset.node;
  const endpoint = pin => ({id: pinOwner(pin), pin: pin.dataset.pin, type: pin.dataset.type, direction: pin.dataset.direction});
  function wireBetween(first, second) {
    const [output, input] = first.direction === 'output' ? [first, second] : [second, first];
    return [output.id, output.pin, input.id, input.pin];
  }

  function pinCenter(element, bounds) {
    const pin = element.querySelector('i').getBoundingClientRect();
    return {x: (pin.left + pin.width / 2 - bounds.left) / camera.scale,
      y: (pin.top + pin.height / 2 - bounds.top) / camera.scale};
  }

  function refreshPinHints() {
    const from = gesture?.kind === 'wire' && gesture.moved ? gesture.origin : armed;
    for (const pin of root.querySelectorAll('[data-pin]')) {
      const target = endpoint(pin);
      const edge = from && from.direction !== target.direction && wireBetween(from, target);
      const compatible = Boolean(edge && !pin.hidden && accepts(graph, edge));
      const replaces = compatible && graph.edges.some(wire => wire[2] === edge[2] && wire[3] === edge[3] &&
        (wire[0] !== edge[0] || wire[1] !== edge[1]));
      pin.classList.toggle('armed', Boolean(from && from.direction === target.direction && from.id === target.id && from.pin === target.pin));
      pin.classList.toggle('compatible', compatible);
      pin.toggleAttribute('data-replaces', replaces);
      if (replaces) pin.setAttribute('aria-description', 'Replaces the existing connection');
      else pin.removeAttribute('aria-description');
    }
  }

  function wireTarget(event, target) {
    if (!target || (!viewport.contains(target) && !inspector.contains(target)) || target.closest('.studio-library')) return null;
    const direct = target.closest('[data-pin]');
    if (direct) return direct.classList.contains('compatible') ? direct : null;
    let nearest = null, distance = event.pointerType === 'touch' ? 26 : 18;
    for (const pin of nodes.querySelectorAll('.studio-pin.compatible')) {
      const icon = pin.querySelector('i').getBoundingClientRect();
      const x = icon.left + icon.width / 2, y = icon.top + icon.height / 2;
      const gap = Math.hypot(event.clientX - x, event.clientY - y);
      if (gap < distance && pin.contains(document.elementFromPoint(x, y))) {
        nearest = pin;
        distance = gap;
      }
    }
    return nearest;
  }

  function updateWireTarget(event) {
    const target = wireTarget(event, document.elementFromPoint(event.clientX, event.clientY));
    if (target === gesture.target) return;
    gesture.target?.classList.remove('snapped');
    gesture.target = target;
    target?.classList.add('snapped');
    status.textContent = target ? `${target.hasAttribute('data-replaces') ? 'Replace' : 'Connect'} ${target.textContent.trim()}` : gesture.status;
  }

  function draw() {
    if (drawFrame) return;
    drawFrame = requestAnimationFrame(() => {
      drawFrame = null;
      const bounds = world.getBoundingClientRect();
      const parts = graph.edges.map(([from, output, to, input, route = []], index) => {
        const a = pinElement(from, output, 'output'), b = wireInput(to, input);
        if (!a || !b) return '';
        const stops = [pinCenter(a, bounds), ...route, pinCenter(b, bounds)];
        const segments = stops.slice(1).map((end, segment) => wireSegment(stops[segment], end));
        return `<g data-type="${a.dataset.type}">
          <path class="studio-wire" d="${segments.join(' ')}"/>
          ${segments.map((segment, at) => `<path class="studio-wire-hit" data-wire="${index}" data-segment="${at}" d="${segment}"/>`).join('')}
        </g>`;
      });
      if (gesture?.kind === 'wire' && gesture.end) {
        const start = pinCenter(gesture.element, bounds);
        const end = gesture.target?.isConnected ? pinCenter(gesture.target, bounds) : graphPoint(gesture.end.x, gesture.end.y);
        const [a, b] = gesture.origin.direction === 'output' ? [start, end] : [end, start];
        parts.push(`<path class="studio-wire pending${gesture.target ? ' snapped' : ''}" data-type="${gesture.origin.type}"
          d="${wireSegment(a, b)}"/>`);
      }
      wires.innerHTML = parts.join('');
      for (const dot of reroutes.children) {
        const position = graph.edges[dot.dataset.wire][4][dot.dataset.routePoint];
        dot.style.left = `${position.x}px`;
        dot.style.top = `${position.y}px`;
      }
    });
  }

  function disconnect(index) {
    if (busy || !graph.edges[index]) return;
    graph.edges.splice(index, 1);
    messages.clear();
    persist(); renderNodes(); renderInspector();
  }

  function removeReroute(dot) {
    const edge = graph.edges[dot.dataset.wire];
    edge[4].splice(Number(dot.dataset.routePoint), 1);
    if (!edge[4].length) edge.pop();
    persist(); renderReroutes(); draw();
    viewport.focus({preventScroll: true});
  }

  function connect(edge) {
    if (busy || !accepts(graph, edge)) {
      status.textContent = byId(edge[0])?.type === 'optimizer' && edge[3] === 'candidate'
        ? 'Choose a downstream Composition node, or use Apply to seed composition.'
        : 'Choose a compatible downstream input.';
      return;
    }
    armed = null;
    const previous = graph.edges.find(wire => wire[2] === edge[2] && wire[3] === edge[3]);
    if (previous?.[0] !== edge[0] || previous?.[1] !== edge[1]) {
      graph.edges = graph.edges.filter(wire => wire !== previous);
      graph.edges.push(edge);
      messages.clear();
      persist();
      renderNodes();
    } else refreshPinHints();
    select(edge[2]);
    status.textContent = `Connected ${inputPort(byId(edge[2]), edge[3]).label}.`;
  }

  function removeNode() {
    const node = byId(selected);
    if (busy || !node || gesture) return;
    removedNode = {node, index: graph.nodes.indexOf(node), edges: graph.edges, result: runs.results.get(selected)};
    graph.nodes = graph.nodes.filter(item => item !== node);
    graph.edges = graph.edges.filter(edge => edge[0] !== selected && edge[2] !== selected);
    runs.results.delete(selected);
    messages.clear();
    selected = undefined;
    armed = null;
    persist(true); renderNodes(); renderInspector();
    status.textContent = `Removed ${title(node)}.`;
    viewport.focus({preventScroll: true});
  }

  function undoRemoval() {
    if (busy || !removedNode || gesture) return;
    const {node, index, edges, result} = removedNode;
    graph.nodes.splice(index, 0, node);
    graph.edges = edges;
    if (result) runs.results.set(node.id, result);
    messages.clear();
    persist(); renderNodes();
    select(node.id);
    nodes.querySelector(`[data-node="${node.id}"] [data-title]`).focus({preventScroll: true});
    status.textContent = `Restored ${title(node)}.`;
  }

  function openLibrary(x = 16, y = 16, from = null) {
    if (busy) return;
    menuState = {anchor: graphPoint(x, y), from, x, y};
    library.hidden = false;
    action('add').setAttribute('aria-expanded', 'true');
    search.value = '';
    filterLibrary();
    search.focus({preventScroll: true});
  }

  function positionLibrary() {
    if (!menuState) return;
    const {x, y} = menuState;
    library.style.left = `${Math.max(7, Math.min(x, viewport.clientWidth - library.offsetWidth - 7))}px`;
    library.style.top = `${Math.max(7, Math.min(y, viewport.clientHeight - library.offsetHeight - 7))}px`;
  }

  function closeLibrary(restoreFocus = false) {
    library.hidden = true;
    action('add').setAttribute('aria-expanded', 'false');
    menuState = null;
    if (restoreFocus) viewport.focus();
  }

  function compositionContext(node) {
    try { return node ? runs.compositionElements(node) : []; }
    catch { return []; }
  }

  function filterLibrary() {
    const from = menuState?.from;
    const owner = from && byId(from.id);
    const origin = from?.direction === 'input' ? inputPort(owner, from.pin) : operations[owner?.type]?.outputs?.[from?.pin];
    const query = search.value.trim().toLowerCase();
    const groups = nodeLibrary.map(group => ({
      ...group,
      buttons: group.nodes.flatMap(([key, operation]) => {
        const ports = from ? Object.entries((from.direction === 'input' ? operation.outputs : operation.inputs) || {})
          .filter(([pin, port]) => from.direction === 'input'
            ? compatiblePorts(port, origin) && (from.pin !== 'candidate' || key === 'optimizer')
            : compatiblePorts(origin, port) && (pin !== 'candidate' || owner.type === 'optimizer')) : [['', null]];
        return (operation.title.toLowerCase().includes(query) || key.toLowerCase().includes(query))
          ? ports.map(([pin, port]) => `<button type="button" data-add="${key}" data-to-pin="${pin}">${operation.title}${port ? ` · ${port.label}` : ''}</button>`)
          : [];
      }),
    }));
    if (from?.direction === 'input' && from.type === 'assessment') {
      const catalog = assessmentGroups(compositionContext(byId(from.id))).map(group => ({
        ...group,
        buttons: group.choices.filter(item => [assessmentTitle(item), systemLabel(item.elements)].some(
          text => text.toLowerCase().includes(query))).map(item => `<button type="button" data-add="assessmentFile"
            data-to-pin="file" data-assessment-option="${item.id}">${esc(assessmentTitle(item))}</button>`),
      }));
      groups.unshift(...catalog);
    }
    const count = groups.reduce((total, group) => total + group.buttons.length, 0);
    const previous = menuState?.query === query && menuState.count === count
      ? new Map([...matches.querySelectorAll('[data-menu-group]')].map(group => [group.dataset.menuGroup, group.open]))
      : new Map();
    if (menuState) Object.assign(menuState, {query, count});
    matches.innerHTML = groups.filter(group => group.buttons.length).map(group =>
      `<details data-menu-group="${group.id}" ${(previous.get(group.id) ?? count <= 8) ? 'open' : ''}>
        <summary>${esc(group.label)}</summary>${group.buttons.join('')}</details>`).join('') || '<p class="fine">No matching nodes</p>';
    positionLibrary();
  }

  function insert(button) {
    if (!menuState || busy || graph.nodes.length >= 200 || (menuState.from && graph.edges.length >= 500)) return;
    const {anchor, from} = menuState;
    const node = nodeOf(button.dataset.add, anchor.x, anchor.y);
    if (button.dataset.assessmentOption) {
      const choice = thermodynamicLibrary.snapshot.assessments.get(button.dataset.assessmentOption);
      if (!choice) return;
      node.settings.file = {id: choice.file_id, name: choice.name};
    }
    const direction = from?.direction === 'input' ? 'output' : 'input';
    const match = {id: node.id, pin: button.dataset.toPin, direction};
    const edge = from && wireBetween(from, match);
    if (edge && node.type === 'phaseData' && from.type === 'phase-record') seedPhaseData(node, byId(from.id), from.pin);
    graph.nodes.push(node);
    closeLibrary();
    if (edge && accepts(graph, edge)) {
      graph.edges = graph.edges.filter(wire => wire[2] !== edge[2] || wire[3] !== edge[3]);
      graph.edges.push(edge);
      messages.clear();
    }
    armed = null;
    renderNodes();
    const element = nodes.querySelector(`[data-node="${node.id}"]`);
    const ideal = {...anchor};
    if (edge) {
      const pin = pinCenter(pinElement(node.id, match.pin, match.direction), element.getBoundingClientRect());
      ideal.x -= pin.x;
      ideal.y -= pin.y;
    }
    placeNode(node, ideal);
  }

  function placeNode(node, ideal) {
    const element = nodes.querySelector(`[data-node="${node.id}"]`);
    const obstacles = [...nodes.children].filter(peer => peer !== element).map(peer => ({
      x: peer.offsetLeft, y: peer.offsetTop, width: peer.offsetWidth, height: peer.offsetHeight,
    }));
    const start = graphPoint(8, 8), end = graphPoint(viewport.clientWidth - 8, viewport.clientHeight - 8);
    const position = nearestPosition(ideal, {width: element.offsetWidth, height: element.offsetHeight}, obstacles,
      {left: start.x, top: start.y, right: end.x, bottom: end.y});
    Object.assign(node, position || ideal);
    element.style.left = `${node.x}px`;
    element.style.top = `${node.y}px`;
    persist();
    select(node.id);
    element.querySelector('[data-title]').focus({preventScroll: true});
  }

  function addPhaseData(assignment, key) {
    if (busy || graph.nodes.length >= 200 || graph.edges.length >= 500) return;
    if (runs.upstream(assignment, key)) return;
    const ideal = {x: assignment.x - 284, y: assignment.y + 212};
    const node = nodeOf('phaseData', ideal.x, ideal.y);
    if (!seedPhaseData(node, assignment, key)) return;
    graph.nodes.push(node);
    graph.edges.push([node.id, 'data', assignment.id, key]);
    armed = null;
    renderNodes();
    placeNode(node, ideal);
  }

  function seedPhaseData(node, assignment, key) {
    const set = rawPhaseSet(assignment);
    const phase = set?.phases.find(phase => phase.instance_id === key);
    if (!phase) return false;
    Object.assign(node.settings, {name: phase.label, temperature_k: String(set.temperature_k), pressure_pa: String(set.pressure_pa),
      composition_mole_fraction: JSON.stringify(phase.composition)});
    return true;
  }

  function beginResearch(phase, recent) {
    const node = byId(selected);
    const parent = node?.type === 'phaseAssignment' && runs.upstream(node, 'phase');
    const assignment = parent && runs.current(node);
    const equilibrium = parent && runs.current(parent);
    if (!assignment || !equilibrium || busy) return;
    persist(true);
    void openResearch({project_id: graph.researchProject, assignment_node: node.id, equilibrium_job: equilibrium.job,
      assignment_job: assignment.job, targets: researchTargets(assignment.result.phase_set)}, phase, recent);
  }

  async function applyResearch(anchor, submit, rerun, close) {
    const assignment = byId(anchor.assignment_node);
    const validTarget = () => {
      const parent = assignment && runs.upstream(assignment, 'phase');
      return !busy && graph.researchProject === anchor.project_id && byId(anchor.assignment_node) === assignment &&
        assignment?.type === 'phaseAssignment' && parent && runs.current(parent)?.job === anchor.equilibrium_job;
    };
    if (!validTarget()) throw new Error('The graph changed. Return to the current phase assignment.');
    const approved = await submit();
    if (!validTarget()) throw new Error('The graph changed while reviewing the proposals.');
    const updated = structuredClone(graph);
    for (const {phase_id, data} of approved.records) {
      const wire = updated.edges.find(edge => edge[2] === assignment.id && edge[3] === phase_id);
      const existing = wire && updated.nodes.find(node => node.id === wire[0]);
      const shared = existing && updated.edges.filter(edge => edge[0] === existing.id).length > 1;
      let node = existing;
      if (!node || shared) {
        if (updated.nodes.length >= 200 || (!wire && updated.edges.length >= 500)) {
          throw new Error('The graph has reached its node or connection limit.');
        }
        node = nodeOf('phaseData', assignment.x - 285, Math.min(10000, assignment.y + 214 + 96 *
          updated.edges.filter(edge => edge[2] === assignment.id && edge[1] === 'data').length));
        if (shared) node.settings = structuredClone(existing.settings);
        updated.nodes.push(node);
        if (wire) wire[0] = node.id;
        else updated.edges.push([node.id, 'data', assignment.id, phase_id]);
      }
      mergeResearchPhaseData(node.settings, data);
    }
    graph = updated;
    messages.clear();
    persist(true);
    close();
    renderNodes();
    renderInspector();
    status.textContent = 'Phase Data applied';
    if (rerun) {
      const currentAssignment = byId(assignment.id);
      const properties = graph.nodes.filter(node => node.type === 'density' &&
        runs.upstream(node, 'phase')?.id === assignment.id);
      await runTargets([currentAssignment, ...properties], false);
    }
  }

  function report(node, message, percent, failed = false) {
    status.textContent = `${title(node)} · ${message}`;
    progress.hidden = !busy;
    if (Number.isFinite(percent)) progress.value = percent;
    else progress.removeAttribute('value');
    const state = failed ? 'failed' : percent === 100 ? 'complete' : message === 'Canceled' ? 'canceled' : 'running';
    messages.set(node.id, {text: message, state, percent});
    if (logEntries.at(-1) !== status.textContent) {
      logEntries = [...logEntries.slice(-39), status.textContent];
      find('.studio-log ol').innerHTML = logEntries.map(entry => `<li>${esc(entry)}</li>`).join('');
    }
    refreshStatuses();
    if (node.type === 'optimizer') renderOptimizerPlots(node);
  }

  async function run(target) {
    if (busy) return;
    if (target) {
      await runTargets([target], true);
      return;
    }
    const connected = graph.nodes.filter(node => operations[node.type].run &&
      (node.type === 'strengthening' || graph.edges.some(edge => edge[2] === node.id)));
    const ready = connected.filter(node => !runs.inputIssue(node));
    if (!ready.length && connected.length) {
      status.textContent = `${title(connected[0])} · ${runs.inputIssue(connected[0])}`;
      return;
    }
    await runTargets(ready, false);
  }

  async function runTargets(targets, force) {
    if (!targets.length) { status.textContent = 'Connect a calculation node to run the graph.'; return; }
    busy = true;
    closeLibrary();
    refreshStatuses();
    try { await runs.run(targets, force); }
    finally {
      busy = false; progress.hidden = true; refreshStatuses(); renderInspector();
      for (const node of targets.filter(node => node.type === 'optimizer')) renderOptimizerPlots(node);
    }
  }

  function setGraph(next, project = null, entries = []) {
    if (busy) return;
    persist();
    next.researchProject ||= crypto.randomUUID();
    graph = next;
    activeProject = project ?? graph.researchProject;
    selected = graph.nodes[0]?.id;
    armed = null;
    closeLibrary();
    runs.results.clear();
    messages.clear();
    logEntries = [];
    find('.studio-log ol').replaceChildren();
    persist(false, entries);
    renderNodes();
    renderInspector();
    fit();
    status.textContent = 'Ready';
    closeProjects();
    restoreRuns(entries);
  }

  function restoreRuns(entries) {
    if (!entries.length) return;
    busy = true;
    refreshStatuses();
    restorePending = runs.restore(entries).finally(() => { busy = false; renderNodes(); renderInspector(); });
  }

  function download(filename, value) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function openFile(file) {
    if (!file || busy) return;
    try {
      if (file.size > 1024 * 1024) throw new Error('Choose a workflow file of at most 1 MiB.');
      const value = JSON.parse(await file.text());
      if (value.format !== 'rutile' || value.schema_version !== 1 || value.kind !== 'workflow') throw new Error('Choose a Rutile workflow.');
      const imported = restoreGraph(value.payload);
      imported.researchProject = crypto.randomUUID();
      setGraph(imported);
    } catch (error) { status.textContent = error.message; }
  }

  async function uploadFile(node, file) {
    if (!file) return;
    try {
      const role = fileKinds[node.type][0];
      const data = await uploadSource(file, role);
      if (busy || byId(node.id) !== node) return;
      node.settings.file = {id: data.id, name: data.name || file.name};
      node.settings.preset = '';
      messages.clear();
      persist(); renderNodes(); renderInspector();
      status.textContent = `Imported ${file.name}`;
      if (role === 'assessment') void thermodynamicLibrary.refresh().catch(() => {});
    } catch (error) { status.textContent = error.message; }
  }

  root.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || suppressClick) return;
    const node = byId(pinOwner(button));
    if (button.hasAttribute('data-title')) select(node.id);
    else if (button.hasAttribute('data-edit-schedule') || button.hasAttribute('data-inspect-microstructure') ||
        button.hasAttribute('data-inspect-optimizer')) {
      select(node.id);
      inspector.querySelector(button.hasAttribute('data-inspect-optimizer') ? '.studio-search-plots h3' : 'h2').focus();
    } else if (button.hasAttribute('data-play')) { select(node.id); await run(node); }
    else if (button.hasAttribute('data-phase-overflow')) select(node.id);
    else if (button.dataset.addPhaseData) addPhaseData(byId(selected), button.dataset.addPhaseData);
    else if (button.hasAttribute('data-research-start') || button.hasAttribute('data-research-history') ||
        button.dataset.researchPhase) beginResearch(button.dataset.researchPhase, button.hasAttribute('data-research-history'));
    else if (button.dataset.pin && !busy) {
      const target = endpoint(button);
      if (armed && armed.direction !== target.direction) connect(wireBetween(armed, target));
      else {
        if (target.type === 'phase-record' && target.direction === 'input' && !button.dataset.owner) select(node.id);
        armed = target;
        refreshPinHints();
        status.textContent = `Choose a matching ${target.direction === 'input' ? 'output' : 'input'}, or open Add node.`;
      }
    } else if (button.dataset.add) insert(button);
    else if (button.dataset.select) {
      const target = byId(button.dataset.select);
      camera.x = 26 - target.x * camera.scale;
      camera.y = 26 - target.y * camera.scale;
      translate();
      select(target.id);
      nodes.querySelector(`[data-node="${target.id}"] [data-title]`).focus({preventScroll: true});
    } else if (button.dataset.disconnect !== undefined && !busy) {
      disconnect(Number(button.dataset.disconnect));
    } else if (button.hasAttribute('data-remove')) {
      removeNode();
    } else if (button.hasAttribute('data-export-result')) {
      const result = valueFor(byId(selected));
      if (result) download('rutile-node-result.json', result.result);
    } else if (button.hasAttribute('data-view-binary')) {
      const result = valueFor(byId(selected))?.result;
      if (result?.saved_diagram_id) openDiagram(systemKey(result.settings.components), `diagram:${result.saved_diagram_id}`);
    } else if (button.hasAttribute('data-apply-candidate')) {
      const optimizer = byId(selected);
      const best = runs.current(optimizer)?.result.best;
      const seed = runs.upstream(optimizer, 'composition');
      if (busy || !best || seed?.type !== 'composition' || runs.upstream(seed, 'candidate')) return;
      seed.settings.additions = best.additions.map(row => ({element: row.element, amount: row.maximum}));
      messages.clear();
      persist();
      renderNodes();
      select(seed.id);
      inspector.querySelector('h2').focus();
      status.textContent = 'Best sampled composition applied to the seed.';
    } else if (button.hasAttribute('data-screen-optics')) {
      button.disabled = true;
      try {
        opticalScreen ??= await studioApi('/api/workflow/optical-library');
        if (byId(selected)?.type === 'opticalColors') renderInspector();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    } else if (button.hasAttribute('data-remove-phase-color')) {
      const source = byId(selected);
      if (busy || source?.type !== 'phaseColors') return;
      const colors = {...activePhasePalette(source).colors};
      delete colors[button.dataset.removePhaseColor];
      updatePhaseColors(source, colors);
      renderInspector();
      inspector.querySelector('[data-phase-color-form] input')?.focus();
    } else if (button.hasAttribute('data-add-element') || button.dataset.removeAddition !== undefined) {
      const node = byId(selected);
      if (busy || node?.type !== 'composition') return;
      const rows = node.settings.additions;
      if (button.hasAttribute('data-add-element')) {
        if (rows.length >= 117) return;
        rows.push({element: '', amount: null});
      }
      else rows.splice(Number(button.dataset.removeAddition), 1);
      messages.clear();
      persist();
      renderNodes();
      renderInspector();
      const focus = button.hasAttribute('data-add-element') ?
        inspector.querySelector(`[data-addition="${rows.length - 1}"][data-addition-field="element"]`) : inspector.querySelector('[data-add-element]');
      focus?.focus();
    } else if (button.hasAttribute('data-precipitation-template')) {
      download('rutile-precipitation-parameters.json', {schema_version: 1, source: '',
        matrix_molar_volume_m3_mol_atoms: null, matrix_atoms_per_cell: null, bulk_nucleation_sites_m3: null,
        precipitates: [{phase: '', interfacial_energy_j_m2: null, molar_volume_m3_mol_atoms: null}]});
    } else if (button.hasAttribute('data-optical-template')) {
      download('rutile-phase-reflectance.json', [{label: '', source: '', surface_condition: '',
        temperature_k: null, composition_mole_fraction: {}, reflectance: [[380, null], [780, null]]}]);
    } else if (button.hasAttribute('data-mechanical-template')) {
      download('rutile-fcc-calibration.json', {schema_version: 1, matrix_element: '', matrix_phase: '',
        condition: {temperature_k: null, strain_rate_per_s: null, orientation: '', specimen: '',
          gauge_length_mm: null, gauge_cross_section_mm2: null},
        flow: {source: '', applicability: '', validity: {temperature_k: [null, null],
          strain_rate_per_s: [null, null], solute_mole_fraction: {}, joint_solute_coverage: []}, young_modulus_gpa: null, shear_modulus_gpa: null,
          base_crss_mpa: null, taylor_factor: null, burgers_vector_m: null, hall_petch_mpa_sqrt_m: null,
          taylor_dislocation_coefficient: null, solute_crss_mpa: {}, saturation_increment_mpa: null,
          characteristic_plastic_strain: null, maximum_plastic_strain: null},
        deformation: {grain_size_m: null, dislocation_density_m2: null, particle_obstacles: [],
          source: '', fcc_matrix_confirmed: null},
        vickers: null, crack: null, uniform_fracture: null});
    } else if (button.hasAttribute('data-microstructure-template')) {
      download('rutile-microstructure.json', {schema_version: 1, kind: 'microstructure', origin: 'measured', source: '',
        matrix_phase: '', pressure_pa: null, samples: [{time_s: 0, temperature_k: null,
          matrix_composition_mole_fraction: null, precipitates: [{phase: '', mean_radius_m: null,
            number_density_m3: null, volume_fraction: null}]}]});
    } else {
      const key = button.dataset.action;
      if (button.hasAttribute('data-project-close') || button.dataset.open === 'optimize' && projectPicker.contains(button)) closeProjects();
      else if (button.dataset.projectId && !busy) {
        const id = button.dataset.projectId;
        if (id === activeProject) closeProjects();
        else if (id === 'new') setGraph({version: 4, name: 'Untitled workflow', nodes: [], edges: []});
        else {
          const stored = projectWorkspace(id);
          if (stored) setGraph(stored.graph, id, stored.runs);
          else if (examples.has(id)) setGraph(restoreGraph(examples.get(id)()), id);
        }
      }
      else if (key === 'project') openProjects();
      else if (['inspector', 'log'].includes(key)) togglePanel(key);
      else if (key === 'undo-remove') undoRemoval();
      else if (key === 'add') { if (library.hidden) openLibrary(viewport.clientWidth * .45, 16, armed); else closeLibrary(); }
      else if (key === 'fit') fit();
      else if (key === 'zoom-in') zoom(1.25);
      else if (key === 'zoom-out') zoom(.8);
      else if (key === 'run') await run();
      else if (key === 'cancel') {
        try { await runs.cancel(); } catch (error) { status.textContent = error.message; }
      } else if (key === 'save') {
        download('alloy-workflow.rutile', {format: 'rutile', schema_version: 1, kind: 'workflow',
          document_id: crypto.randomUUID(), created_at_utc: new Date().toISOString(), name: graph.name, payload: graph, attachments: []});
      }
    }
  });

  root.addEventListener('input', event => {
    const control = event.target;
    if (control.closest('[data-phase-color-form]')) control.setCustomValidity('');
    if (!control.hasAttribute('data-microstructure-sample')) return;
    const node = byId(selected);
    const sample = valueFor(node)?.result.microstructure?.samples[control.valueAsNumber];
    if (sample) {
      control.setAttribute('aria-valuetext', `${format(sample.time_s)} seconds`);
      inspector.querySelector('[data-microstructure-table]').innerHTML = microstructureSample(sample, esc, format, viewerAppearance(node, sample).colors);
      drawMicrostructureSample?.();
    }
  });

  root.addEventListener('submit', event => {
    if (!event.target.hasAttribute('data-phase-color-form')) return;
    event.preventDefault();
    const node = byId(selected);
    if (busy || node?.type !== 'phaseColors') return;
    const input = event.target.elements.phase;
    const phase = input.value.trim().toUpperCase();
    const colors = activePhasePalette(node).colors;
    if (!colorPhaseKey.test(phase) || Object.hasOwn(colors, phase)) {
      input.setCustomValidity(colorPhaseKey.test(phase) ? 'This phase already has a color.' : 'Enter a CALPHAD phase key such as FCC_A1.');
      input.reportValidity();
      return;
    }
    const isMatrix = graph.edges.some(([from, output, to]) => from === node.id && output === 'colors' &&
      valueFor(byId(to))?.result.microstructure?.matrix_phase === phase);
    updatePhaseColors(node, {...colors, [phase]: phaseColor(phase, {}, isMatrix)});
    renderInspector();
    inspector.querySelector(`[data-phase-color="${phase}"]`).focus();
  });

  async function loadMicrostructureFile(node, file, parameters) {
    if (!file) return;
    try {
      const limit = parameters ? 24 * 1024 : 128 * 1024;
      if (file.size > limit) throw new Error(`Choose a file of at most ${limit / 1024} KiB.`);
      const raw = await file.text();
      const key = parameters ? 'parameters' : 'record';
      let value;
      if (parameters) {
        value = importPrecipitationParameters(raw, file.name);
      } else {
        const parsed = JSON.parse(raw);
        value = JSON.stringify(await studioPost('/api/workflow/microstructure/validate', parsed?.microstructure ?? parsed));
      }
      if (value.length > limit) throw new Error('The parsed record exceeds the node size limit.');
      if (busy || byId(node.id) !== node) return;
      node.settings[key] = value;
      messages.clear();
      persist();
      if (!parameters) renderNodes();
      else refreshStatuses();
      renderInspector();
      status.textContent = parameters && file.name.toLowerCase().endsWith('.kdb')
        ? 'KDB draft loaded · verify phase names and enter missing parameters.' : 'File loaded';
    } catch (error) { status.textContent = error.message; }
  }

  root.addEventListener('change', event => {
    const control = event.target;
    if (control.hasAttribute('data-project-name')) {
      graph.name = control.value.trim() || graph.name;
      control.value = graph.name;
      projectPicker.querySelector('[data-project-id][aria-pressed="true"] span:last-child').textContent = graph.name;
      name.textContent = graph.name;
      persist(true);
      return;
    }
    if (control.hasAttribute('data-open-graph')) { void openFile(control.files[0]); control.value = ''; return; }
    const card = control.closest('[data-node]');
    const node = byId(card?.dataset.node ?? selected);
    if (!node || busy) return;
    if (node.type === 'phaseColors' && control.dataset.phaseColor) {
      updatePhaseColors(node, {...activePhasePalette(node).colors, [control.dataset.phaseColor]: control.value});
      const reference = inspector.querySelector(`[data-polished-reference="${control.dataset.phaseColor}"]`);
      if (reference) reference.value = activePhasePalette(node).references?.[control.dataset.phaseColor] ?? '';
      return;
    }
    if (node.type === 'phaseColors' && control.dataset.polishedReference) {
      const phase = control.dataset.polishedReference;
      const record = activePhasePalette(node);
      const reference = polishedReferences[control.value];
      const colors = {...record.colors, [phase]: reference?.color ?? record.colors[phase]};
      updatePhaseColors(node, colors, {...record.references, [phase]: control.value});
      inspector.querySelector(`[data-phase-color="${phase}"]`).value = colors[phase];
      return;
    }
    if (control.hasAttribute('data-source-file')) { void uploadFile(node, control.files[0]); return; }
    if (control.hasAttribute('data-assessment-file')) {
      const item = thermodynamicLibrary.snapshot.assessments.get(control.value);
      if (!item) { control.value = node.settings.file?.id || ''; return; }
      node.settings.file = {id: item.file_id, name: item.name};
      node.settings.preset = '';
      messages.clear();
      persist();
      renderNodes();
      renderInspector();
      inspector.querySelector('[data-assessment-file]').focus({preventScroll: true});
      return;
    }
    if (control.hasAttribute('data-precipitation-file') || control.hasAttribute('data-microstructure-file')) {
      void loadMicrostructureFile(node, control.files[0], control.hasAttribute('data-precipitation-file'));
      control.value = '';
      return;
    }
    if (node.type === 'phaseAssignment' && control.dataset.mpPhase) {
      const key = control.dataset.mpPhase;
      const id = control.value.trim().toLowerCase();
      if (id) node.settings.materialIds[key] = id;
      else delete node.settings.materialIds[key];
      control.value = id;
      control.setAttribute('aria-invalid', String(Boolean(id) && !materialId.test(id)));
      messages.clear(); persist(); refreshStatuses();
      return;
    }
    if (control.dataset.additionField && node.type === 'composition') {
      const row = node.settings.additions[Number(control.dataset.addition)];
      if (!row) return;
      if (control.type === 'number') {
        const amount = control.valueAsNumber;
        const others = node.settings.additions.reduce((sum, other) => sum + (other === row ? 0 : other.amount ?? 0), 0);
        if (Number.isFinite(amount) && (!(amount > 0) || amount + others >= 100)) {
          control.value = row.amount ?? '';
          status.textContent = 'Enter a positive addition that leaves a positive base balance.';
          return;
        }
        row.amount = Number.isFinite(amount) ? amount : null;
      } else {
        if (control.value && (control.value === node.settings.base ||
            node.settings.additions.some(other => other !== row && other.element === control.value))) {
          control.value = row.element;
          return;
        }
        row.element = control.value;
      }
      const balance = inspector.querySelector('[data-balance]');
      balance.textContent = balanceText(node.settings);
      persist();
      messages.clear();
      renderNodes();
      if (control.type !== 'number') {
        renderInspector();
        inspector.querySelector(`[data-addition="${control.dataset.addition}"][data-addition-field="element"]`)?.focus();
      }
      return;
    }
    if (!control.dataset.field) return;
    const key = control.dataset.field;
    if (node.type === 'phaseData') {
      removeEditedResearch(node.settings, key);
      node.settings[key] = control.value;
      messages.clear(); persist(); refreshStatuses();
      return;
    }
    if (control.type === 'number' && (!Number.isFinite(control.valueAsNumber) || !control.validity.valid)) {
      control.value = node.settings[key];
      const label = control.labels[0]?.textContent.trim() || 'Value';
      status.textContent = control.min && control.max
        ? `${label} · enter a number between ${control.min} and ${control.max}.` : `${label} · enter a number.`;
      return;
    }
    node.settings[key] = control.type === 'checkbox' ? control.checked : control.type === 'number' ? control.valueAsNumber : control.value;
    if (node.type === 'optimizer' && key === 'objective' && node.settings.goal === 'target') node.settings.goal = 'minimize';
    if (node.type === 'phaseColors' || (node.type === 'microstructureViewer' && key === 'grainBoundaries')) {
      persist();
      renderMicrostructurePreviews();
      if (key === 'appearance') {
        renderInspector();
        inspector.querySelector('[data-field="appearance"]')?.focus();
      } else if (key === 'grainBoundaries') {
        drawMicrostructureSample?.();
      }
      refreshStatuses();
      return;
    }
    const filePreset = key === 'preset' && Object.hasOwn(fileKinds, node.type);
    if (filePreset) node.settings.file = null;
    messages.clear();
    persist();
    if (filePreset || (node.type === 'composition' && ['base', 'basis'].includes(key)) || node.type === 'textImage' || key === 'model' || key === 'firstPrinciples' || key === 'temperatureMode' ||
        (node.type === 'optimizer' && ['goal', 'objective'].includes(key))) {
      if (filePreset || node.type === 'composition') renderNodes();
      renderInspector();
      inspector.querySelector(`[data-field="${key}"]`)?.focus({preventScroll: true});
    } else {
      const graphCard = nodes.querySelector(`[data-node="${node.id}"]`);
      const other = card ? (selected === node.id ? inspector : null) : graphCard;
      const peer = other?.querySelector(`[data-field="${key}"]`);
      if (peer) peer.value = control.value;
      const visibleForms = selected === node.id ? [graphCard, inspector] : [graphCard];
      for (const form of visibleForms) {
        const balance = form.querySelector('[data-balance]');
        if (balance) balance.textContent = balanceText(node.settings);
      }
      const inspected = byId(selected);
      const stale = inspector.querySelector('[data-stale]');
      if (stale && inspected) {
        const target = resultNode(inspected);
        stale.hidden = Boolean(target && runs.current(target));
      }
      refreshStatuses();
      if (inspected?.type === 'optimizer') renderOptimizerPlots(inspected);
    }
  });

  viewport.addEventListener('contextmenu', event => {
    const dot = event.target.closest('.studio-reroute');
    const wire = event.target.closest('.studio-wire-hit');
    if (dot || wire) {
      event.preventDefault();
      if (dot) removeReroute(dot);
      else disconnect(Number(wire.dataset.wire));
      return;
    }
    if (event.target.closest('.studio-node, .studio-library')) return;
    event.preventDefault();
    const {x, y} = point(event);
    openLibrary(x, y, armed);
  });
  viewport.addEventListener('dblclick', event => {
    const wire = event.target.closest('.studio-wire-hit');
    if (!wire) return;
    const edge = graph.edges[wire.dataset.wire];
    const route = edge[4] ?? (edge[4] = []);
    if (route.length >= 100) return;
    const {x, y} = point(event);
    const click = graphPoint(x, y);
    const length = wire.getTotalLength();
    const step = length / 40;
    let nearest = 0, distance = Infinity;
    const measure = at => {
      const p = wire.getPointAtLength(at);
      const squared = (p.x - click.x) ** 2 + (p.y - click.y) ** 2;
      if (squared < distance) { distance = squared; nearest = at; }
    };
    for (let i = 0; i <= 40; i++) measure(i * step);
    const start = Math.max(0, nearest - step);
    const end = Math.min(length, nearest + step);
    for (let i = 0; i <= 16; i++) measure(start + (end - start) * i / 16);
    const p = wire.getPointAtLength(nearest);
    route.splice(Number(wire.dataset.segment), 0, {x: p.x, y: p.y});
    persist(); renderReroutes(); draw();
  });
  viewport.addEventListener('wheel', event => {
    if (event.target.closest('.studio-library, input, select')) return;
    event.preventDefault();
    const {x, y} = point(event);
    zoom(event.deltaY < 0 ? 1.12 : .89, x, y);
  }, {passive: false});
  root.addEventListener('pointerdown', event => {
    if (event.button !== 0 || gesture || event.target.closest('.studio-library, [data-play], .studio-visual-content > button, .studio-wire-hit, input, select, label')) return;
    const dot = event.target.closest('.studio-reroute');
    const pin = event.target.closest('[data-pin]');
    if (!viewport.contains(event.target) && !pin?.dataset.owner) return;
    const node = byId(event.target.closest('[data-node]')?.dataset.node);
    const at = point(event);
    if (dot) {
      const route = graph.edges[dot.dataset.wire][4][dot.dataset.routePoint];
      gesture = {kind: 'reroute', route, at, x: route.x, y: route.y};
    } else if (pin && !busy) gesture = {kind: 'wire', origin: endpoint(pin), element: pin, at};
    else if (node && event.target.closest('header')) gesture = {kind: 'node', node, at, x: node.x, y: node.y};
    else if (!node) {
      if (!library.hidden) closeLibrary();
      gesture = {kind: 'pan', at, x: camera.x, y: camera.y};
    } else {
      if (!pin) {
        select(node.id);
        viewport.focus({preventScroll: true});
      }
      return;
    }
    gesture.pointer = event.pointerId;
  });
  root.addEventListener('pointermove', event => {
    if (gesture?.pointer !== event.pointerId) return;
    const at = point(event), dx = at.x - gesture.at.x, dy = at.y - gesture.at.y;
    if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
    if (!gesture.moved) {
      gesture.moved = true;
      viewport.setPointerCapture(event.pointerId);
      if (gesture.kind === 'wire') {
        armed = null;
        gesture.status = `Choose a compatible ${gesture.origin.direction === 'input' ? 'output' : 'input'}.`;
        status.textContent = gesture.status;
        refreshPinHints();
      } else if (gesture.kind === 'node') select(gesture.node.id);
    }
    if (gesture.kind === 'wire') {
      gesture.end = at;
      updateWireTarget(event);
      draw();
    }
    else if (gesture.kind === 'reroute') {
      gesture.route.x = gesture.x + dx / camera.scale;
      gesture.route.y = gesture.y + dy / camera.scale;
      draw();
    }
    else if (gesture.kind === 'pan') {
      camera.x = gesture.x + dx; camera.y = gesture.y + dy;
      viewport.classList.add('panning');
      translate();
    } else {
      const {node} = gesture;
      node.x = gesture.x + dx / camera.scale; node.y = gesture.y + dy / camera.scale;
      const el = nodes.querySelector(`[data-node="${node.id}"]`);
      el.style.left = `${node.x}px`; el.style.top = `${node.y}px`;
      draw();
    }
  });
  function endGesture(event) {
    if (gesture?.pointer !== event.pointerId) return;
    const previous = gesture;
    gesture = null;
    viewport.classList.remove('panning');
    if (!previous.moved) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    if (previous.kind === 'node' || previous.kind === 'reroute') persist();
    if (previous.kind === 'wire') {
      previous.target?.classList.remove('snapped');
      status.textContent = 'Ready';
      if (event.type === 'pointerup') {
        const target = document.elementFromPoint(event.clientX, event.clientY);
        const pin = wireTarget(event, target);
        if (pin) connect(wireBetween(previous.origin, endpoint(pin)));
        else if (target?.closest('[data-pin]')) status.textContent = previous.status;
        else if (target && viewport.contains(target) && !target.closest('.studio-node, .studio-reroute, .studio-library')) {
          const {x, y} = point(event);
          openLibrary(x, y, previous.origin);
        }
      }
      refreshPinHints();
    }
    draw();
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) viewport.addEventListener(event, endGesture);
  window.addEventListener('pointerup', endGesture);
  search.addEventListener('input', filterLibrary);
  matches.addEventListener('toggle', positionLibrary, true);
  root.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input[data-field]:not([type="checkbox"]), input[data-mp-phase], .studio-schedule-editor input[type="number"]')) {
      event.preventDefault();
      event.target.blur();
      return;
    }
    const dot = event.target.closest('.studio-reroute');
    const editing = event.target.closest('input, textarea, select, [contenteditable]');
    const key = event.key.toLowerCase();
    const direction = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
    if (dot && (direction || event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      if (direction) {
        const route = graph.edges[dot.dataset.wire][4][dot.dataset.routePoint];
        const step = event.shiftKey ? 20 : 5;
        route.x += direction[0] * step;
        route.y += direction[1] * step;
        persist(); draw();
      } else removeReroute(dot);
    } else if (event.key === 'Escape' && gesture?.kind === 'wire' && gesture.moved) {
      event.preventDefault();
      viewport.releasePointerCapture(gesture.pointer);
    } else if (event.key === 'Escape' && (!library.hidden || armed)) {
      event.preventDefault(); armed = null; closeLibrary(true);
      refreshPinHints();
      status.textContent = 'Ready';
    } else if (!library.hidden && library.contains(event.target)) {
      const choices = [...matches.querySelectorAll('summary, details[open] [data-add]')];
      const firstResult = matches.querySelector('details[open] [data-add]');
      const index = choices.indexOf(event.target);
      if (event.key === 'ArrowDown' && choices.length) {
        event.preventDefault();
        (event.target === search && search.value.trim() && firstResult ? firstResult : choices[(index + 1) % choices.length]).focus();
      }
      else if (event.key === 'ArrowUp' && index >= 0) { event.preventDefault(); (choices[index - 1] || search).focus(); }
      else if (event.key === 'Enter' && event.target === search && firstResult) { event.preventDefault(); insert(firstResult); }
    } else if (!editing && !dot && !busy && !gesture && (viewport.contains(event.target) || inspector.contains(event.target)) &&
        removedNode && key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      undoRemoval();
    } else if (!editing && !dot && !busy && !gesture && selected && (viewport.contains(event.target) || inspector.contains(event.target)) &&
        !event.ctrlKey && !event.metaKey && !event.altKey && ['x', 'delete', 'backspace'].includes(key)) {
      event.preventDefault();
      removeNode();
    } else if (event.target === viewport) {
      const steps = {ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, 30], ArrowDown: [0, -30]};
      if (Object.hasOwn(steps, event.key)) {
        event.preventDefault();
        camera.x += steps[event.key][0]; camera.y += steps[event.key][1]; translate();
      } else if (event.key === 'Enter') { event.preventDefault(); openLibrary(16, 16, armed); }
      else if (event.key === '+' || event.key === '-') zoom(event.key === '+' ? 1.25 : .8);
    }
  });
  viewport.addEventListener('dragover', event => { event.preventDefault(); });
  viewport.addEventListener('drop', event => { event.preventDefault(); void openFile(event.dataTransfer.files[0]); });
  nodes.addEventListener('animationend', draw);
  new ResizeObserver(draw).observe(viewport);
  renderNodes();
  renderInspector();
  thermodynamicLibrary.subscribe(() => {
    if (!opened || root.closest('[hidden]')) return;
    if (!library.hidden) filterLibrary();
    if (byId(selected)?.type === 'assessmentFile' && !inspector.contains(document.activeElement)) renderInspector();
    refreshStatuses();
  });
  let restorePending;
  return {
    async addFromLibrary(type, settings = {}) {
      await restorePending;
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (busy || graph.nodes.length >= 200) {
        status.textContent = busy ? 'Wait for Alloy Studio to finish before adding a node.' : 'This workflow has reached its node limit.';
        return;
      }
      closeLibrary();
      const ideal = graphPoint(32, 36);
      const node = nodeOf(type, ideal.x, ideal.y);
      Object.assign(node.settings, settings);
      graph.nodes.push(node);
      renderNodes();
      placeNode(node, ideal);
    },
    mountBack(button) {
      toolbar.prepend(button);
    },
    open() {
      clearTimeout(entryTimer);
      inspector.classList.remove('entry-settled');
      entryTimer = setTimeout(() => inspector.classList.add('entry-settled'), 2050);
      void thermodynamicLibrary.open().catch(error => { status.textContent = error.message; });
      if (opened) return;
      opened = true;
      let showPicker = true;
      try { showPicker = !sessionStorage.getItem(storageKey + '.pickerSeen'); } catch { /* Browser-local session storage is optional. */ }
      if (showPicker) setTimeout(() => {
        if (root.closest('[hidden]')) { opened = false; return; }
        try { if (sessionStorage.getItem(storageKey + '.pickerSeen')) return; } catch { /* Session storage is optional. */ }
        openProjects();
      }, document.body.dataset.motion === 'reduced' ? 0 : 2100);
      requestAnimationFrame(fit);
      void studioApi('/api/processing/sources').then(value => {
        sourceCatalog = value;
        refreshStatuses();
        if (Object.hasOwn(fileKinds, byId(selected)?.type)) renderInspector();
      }).catch(() => {});
      restoreRuns(saved.runs);
    },
  };
}
