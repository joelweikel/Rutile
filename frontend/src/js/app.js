import {studioApi as api, studioPost} from './api.js';
import {createPhasePlot} from './phase-plot.js';
import {elementSymbol as symbol, systemKey, systemLabel, thermodynamicLibrary} from './thermodynamic-library.js';
import {periodicTable} from './periodic-table.js';
const $ = id => document.getElementById(id);
const phasePlot = createPhasePlot();
let previewRevision = 0, startedAt = 0;
let cancelRequested = false;
let diagram = null, job = null;
const format = (v,d=1) => Number.isFinite(v) ? v.toLocaleString(undefined,{maximumFractionDigits:d}) : 'Not available';
function html(tag,cls,text=''){const n=document.createElement(tag);if(cls)n.className=cls;n.textContent=text;return n;}
function status(message, error = false, target = $('status')) {
  target.textContent = message;
  target.classList.toggle('error', error);
}
const search = $('diagram-search'), systems = $('diagram-system'), assessments = $('diagram-assessment');
let selectedSystem = '', override = '', displayedSystem = '', displayedVersion = '', loadRevision = 0;
let binaries = [];
let busy = false;
const elementPicker = $('diagram-element-picker'), elementDialog = $('diagram-elements');
const picked = new Set();
const colorTable = periodicTable($('diagram-periodic'), element => {
  if (!picked.delete(element)) {
    if (picked.size === 2) picked.clear();
    picked.add(element);
  }
  applyElementSelection();
});

function renderElementPicker() {
  const counts = new Map();
  for (const row of binaries) {
    if ([...picked].every(element => row.components.includes(element))) {
      for (const element of row.components) counts.set(element, (counts.get(element) || 0) + 1);
    }
  }
  colorTable(counts, picked);
  $('diagram-elements-selection').textContent = picked.size ? systemLabel([...picked]) : '';
  $('diagram-elements-clear').disabled = !picked.size;
}

function applyElementSelection() {
  const components = [...picked];
  const match = components.length === 2 && binaries.find(row => row.id === systemKey(components));
  search.value = systemLabel(components);
  selectedSystem = match ? match.id : '';
  override = '';
  updateRelationships();
  renderElementPicker();
  if (match) elementDialog.close();
}

elementPicker.addEventListener('click', () => {
  picked.clear();
  for (const element of search.value.toUpperCase().split(/[\s–-]+/)) {
    if (/^[A-Z]{1,2}$/.test(element) && picked.size < 2) picked.add(element);
  }
  renderElementPicker();
  elementDialog.showModal();
});
$('diagram-elements-clear').addEventListener('click', () => {
  picked.clear();
  applyElementSelection();
  $('diagram-periodic').querySelector('[tabindex="0"]').focus();
});
$('diagram-elements-close').addEventListener('click', () => elementDialog.close());
elementDialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
elementDialog.addEventListener('close', () => elementPicker.focus());

function showStageProgress(state = {}) {
  const order = ['temperature', 'seeding', 'mapping', 'validation'];
  const current = order.indexOf(state.stage);
  for (const step of document.querySelectorAll('[data-calc-step]')) {
    const name = step.dataset.calcStep, index = order.indexOf(name);
    const active = index === current, done = current >= 0 && index < current;
    const work = state.stage_progress?.[name] || (active ? state : {});
    const total = work.total_steps, completed = work.completed_steps || 0;
    const known = Number.isFinite(total) && total > 0;
    step.classList.toggle('active', active);
    step.classList.toggle('done', done);
    step.classList.toggle('indeterminate', active && !known);
    step.style.setProperty('--step-fill', `${done ? 100 : known ? Math.min(100, 100*completed/total) : 0}%`);
    step.querySelector('.step-count').textContent = done ? 'Done' : known
      ? `${work.progress_label ? work.progress_label+' · ' : ''}${completed.toLocaleString()} / ${total.toLocaleString()}`
      : active ? 'In progress' : '';
    if(active)step.setAttribute('aria-current', 'step');else step.removeAttribute('aria-current');
    step.setAttribute('aria-label', `${step.querySelector('.step-name').textContent}: ${done ? 'done' : known ? `${completed} of ${total} ${work.step_unit || 'steps'}` : active ? 'in progress' : 'waiting'}`);
  }
}

function calculationSettings() {
  const [nx, nt] = $('resolution').value.split(',').map(Number);
  const auto = $('temperature-mode').value === 'auto';
  $('temperature-help').hidden = !auto;
  return {
    components: thermodynamicLibrary.snapshot.relationships.get(systems.value).components,
    database_id: thermodynamicLibrary.snapshot.assessments.get(assessments.value).file_id,
    uncertainty_note: 'Exploratory calculation with the selected assessment. Documented coverage may be incomplete.',
    temperature_mode: auto ? 'auto' : 'manual',
    temperature_min: auto ? 300 : Number($('tmin').value), temperature_max: auto ? 1200 : Number($('tmax').value),
    pressure: Number($('pressure').value), composition_points: nx, temperature_points: nt,
    boundary_steps: Number($('resolution').selectedOptions[0].dataset.steps),
    boundary_tolerance: Number($('boundary-tolerance').value)/100,
    cpu_workers: Number($('cpu-workers').value)
  };
}

function updateControls() {
  const saved = assessments.value.startsWith('diagram:');
  search.disabled = busy || !binaries.length;
  elementPicker.disabled = search.disabled;
  systems.disabled = busy || systems.options.length <= 1;
  assessments.disabled = busy || !systems.value;
  $('calculate').disabled = busy || !assessments.value || saved;
  $('calculate').hidden = saved;
  $('calculation-settings').hidden = saved;
  const auto = $('temperature-mode').value === 'auto';
  $('manual-temperatures').hidden = auto;
  $('tmin').disabled = busy || auto;
  $('tmax').disabled = busy || auto;
}
$('temperature-mode').addEventListener('change', updateControls);

function resetDisplay() {
  diagram = null;
  phasePlot.reset();
  $('workspace').dataset.stage = 'setup';
  $('diagram-panel').hidden = true;
  $('inspector').hidden = true;
  $('export').disabled = true;
}

function updateRelationships() {
  if (busy) return;
  const library = thermodynamicLibrary.snapshot;
  const terms = search.value.toLowerCase().split(/[\s–-]+/).filter(Boolean);
  const filtered = binaries.filter(row => row.id === selectedSystem ||
    terms.every(term => row.components.some(element => element.toLowerCase().startsWith(term))));
  const placeholder = !binaries.length ? 'Import a thermodynamic file' :
    filtered.length ? 'Choose a relationship' : 'No matching relationships';
  systems.replaceChildren(new Option(placeholder, ''),
    ...filtered.map(row => new Option(systemLabel(row.components), row.id)));
  const row = library.relationships.get(selectedSystem);
  systems.value = row ? selectedSystem : '';
  const versions = row ? [
    ...row.assessments.map(item => [item.id, library.assessments.get(item.id).label]),
    ...row.diagrams.map(item => [item.id, [item.label, item.source_name, item.temperature_min && item.temperature_max
      ? `${format(item.temperature_min)}–${format(item.temperature_max)} K` : ''].filter(Boolean).join(' · ')]),
  ] : [];
  versions.sort(([id], [other]) => Number(other === row.preferred_id) - Number(id === row.preferred_id));
  assessments.replaceChildren(...(versions.length ? versions.map(([id, name]) =>
    new Option(`${name}${id === row.preferred_id ? ' · Preferred' : ''}`, id)) : [new Option('Choose a relationship first', '')]));
  assessments.value = versions.some(([id]) => id === override) ? override : row?.preferred_id || '';
  updateControls();
  if (displayedSystem === systems.value && displayedVersion === assessments.value) return;
  displayedSystem = systems.value;
  displayedVersion = assessments.value;
  const request = ++loadRevision;
  resetDisplay();
  status('');
  if (displayedVersion.startsWith('diagram:')) {
    status('Opening saved diagram…');
    void api(`/api/library/diagrams/${displayedVersion.slice(8)}`).then(value => {
      if (request !== loadRevision) return;
      showResult(value);
    }).catch(error => { if (request === loadRevision) status(error.message, true); });
  }
}

thermodynamicLibrary.subscribe(library => {
  binaries = [...library.relationships.values()].filter(row => row.components.length === 2);
  updateRelationships();
  if (elementDialog.open) renderElementPicker();
});
search.addEventListener('input', updateRelationships);
systems.addEventListener('change', () => {
  selectedSystem = systems.value;
  override = '';
  updateRelationships();
});
assessments.addEventListener('change', () => {
  const preferred = thermodynamicLibrary.snapshot.relationships.get(selectedSystem)?.preferred_id;
  override = assessments.value === preferred ? '' : assessments.value;
  updateRelationships();
});

export function openPhaseDiagrams(selection) {
  if (selection) {
    selectedSystem = selection.system;
    override = selection.option || '';
    search.value = '';
  }
  updateRelationships();
  void thermodynamicLibrary.open().catch(error => status(error.message, true));
}

export function initDiagramImport(bindImport) {
  bindImport($('screen-diagrams'), $('diagram-import'), (imported, message) => {
    const first = imported.flatMap(({value}) => Object.keys(value.relationships || {}))
      .find(key => key.split('-').length === 2);
    if (first) {
      selectedSystem = first;
      override = '';
      search.value = '';
      updateRelationships();
    }
    if (!assessments.value.startsWith('diagram:')) {
      status(imported.length && !first ? 'Imported. No supported binary relationship was detected.' : message);
    }
  }, true);
}

$('diagram-form').addEventListener('invalid', event => {
  const settings = event.target.closest('details');
  if (settings) settings.open = true;
}, true);

function setBusy(value) {
  busy = value;
  for (const control of $('diagram-form').elements) control.disabled = value;
  $('cancel').disabled = false;
  $('cancel').hidden = !value;
  $('diagram-import').disabled = value;
  if (value) updateControls();
  else updateRelationships();
}

$('diagram-form').addEventListener('submit', async event => {
  event.preventDefault();
  if ($('calculate').disabled) return;
  const settings = calculationSettings();
  if (settings.temperature_mode === 'manual' && settings.temperature_max <= settings.temperature_min) {
    $('calculation-settings').open = true;
    $('tmax').focus();
    status('Maximum temperature must exceed minimum temperature.', true);
    return;
  }
  setBusy(true);
  startedAt = performance.now();
  cancelRequested = false;
  previewRevision = 0;
  $('workspace').dataset.stage = 'running';
  phasePlot.reset();
  $('quality-summary').textContent = '';
  $('plot-note').textContent = '';
  $('temperature-summary').textContent = '';
  $('plot-conditions').hidden = true;
  $('temperature-step').hidden = settings.temperature_mode !== 'auto';
  showStageProgress();
  $('calculation-live').hidden = false;
  $('inspector').hidden = true;
  $('diagram-panel').hidden = false;
  $('diagram-panel').setAttribute('aria-busy', 'true');
  $('export').disabled = true;
  $('system-title').textContent = settings.components.map(symbol).join(' — ');
  $('live-stage').textContent = 'Preparing the thermodynamic models';
  $('live-detail').textContent = 'Preparing the worker…';
  $('live-counts').textContent = '';
  $('legend').replaceChildren();
  $('warnings').hidden = true;
  $('warnings').open = false;
  $('provenance').hidden = true;
  $('provenance').open = false;
  $('plot').replaceChildren();
  $('empty').hidden = false;
  $('empty').textContent = 'Waiting for the first boundary preview.';
  status('');
  try {
    job = (await studioPost('/api/diagrams', settings)).id;
    if (cancelRequested) await api(`/api/jobs/${job}`, {method:'DELETE'});
    poll();
  } catch (error) {
    job = null;
    setBusy(false);
    status(error.message, true);
    finishInterrupted('Could not start calculation');
  }
});

function finishInterrupted(message) {
  $('diagram-panel').setAttribute('aria-busy','false');
  $('calculation-live').hidden = false;
  $('live-stage').textContent = message;
  $('live-detail').textContent = 'Partial previews are incomplete. Adjust the settings or create a new diagram.';
  $('workspace').dataset.stage = 'interrupted';
}

async function poll() {
  if (!job) return;
  const current = job;
  try {
    const state = await api(`/api/jobs/${current}`);
    if (current !== job) return;
    if (state.state === 'running') {
      if (!cancelRequested) status('');
      $('live-stage').textContent = ({temperature:'Finding the melting range', seeding:'Finding starting equilibria', mapping:'Tracing phase boundaries', validation:'Checking the boundary map'})[state.stage] || 'Preparing calculation';
      $('live-detail').textContent = state.message || 'Loading the database and preparing thermodynamic models';
      const counts = state.checks || {};
      $('live-counts').textContent = [state.boundary_points ? `${state.boundary_points.toLocaleString()} boundary points` : '', counts.disagreement ? `${counts.disagreement} disagreements` : '', `${Math.round((performance.now()-startedAt)/1000)} s elapsed`].filter(Boolean).join(' · ');
      showStageProgress(state);
      if (state.preview_revision && state.preview_revision !== previewRevision) {
        const preview = await api(`/api/jobs/${current}/preview`);
        if (current !== job) return;
        // No axes until the auto range is resolved; placeholder request limits
        // must not be presented as a calculated temperature range.
        if (state.stage !== 'temperature') phasePlot.render(preview, false);
        if (state.stage !== 'temperature') showConditions(preview.settings);
        previewRevision = preview.revision;
      }
      setTimeout(poll, 1000);
      return;
    }
    if (state.state === 'completed') {
      const result = await api(`/api/jobs/${current}/result`);
      if (current !== job) return;
      showResult(result);
    } else {
      const message=state.state === 'failed' ? state.error : 'Calculation cancelled.';
      status(message,state.state === 'failed');
      finishInterrupted(message);
    }
    job = null;
    setBusy(false);
  } catch (error) {
    // Retain the job ID and cancellation control after a transient poll failure.
    status(`Connection interrupted: ${error.message}. Retrying…`, true);
    setTimeout(poll, 2000);
  }
}
function showResult(value) {
  phasePlot.render(value);
  diagram = value;
  $('calculation-live').hidden = true;
  $('diagram-panel').hidden = false;
  $('inspector').hidden = false;
  $('workspace').dataset.stage = 'complete';
  $('diagram-panel').setAttribute('aria-busy', 'false');
  $('export').disabled = false;
  $('system-title').textContent = `${diagram.settings.components.map(symbol).join(' — ')} equilibrium`;
  showConditions(diagram.settings);
  const warnings = Array.isArray(diagram.warnings) ? diagram.warnings : [];
  $('warning-content').replaceChildren(...warnings.map(warning => html('p', '', warning)));
  $('warning-count').textContent = warnings.length;
  $('warnings').hidden = !warnings.length;
  $('provenance').hidden = false;
  $('provenance-content').replaceChildren();
  const {method, notes, fallback_reason} = diagram.boundaries;
  for (const [key, detail] of Object.entries({...diagram.provenance, boundary_mapping: method,
    mapping_notes: notes, fallback_reason, validation: diagram.validation})) {
    if (detail !== undefined) $('provenance-content').append(html('p', '', `${key.replaceAll('_', ' ')}: ${typeof detail === 'object' ? JSON.stringify(detail) : detail}`));
  }
  status('');
}
function showConditions(settings) {
  $('plot-note').textContent = `${format(settings.pressure/1000,3)} kPa`;
  $('temperature-summary').textContent = settings.temperature_mode === 'auto'
    ? `Auto range: ${format(settings.temperature_min,0)}–${format(settings.temperature_max,0)} K` : '';
  $('plot-conditions').hidden = false;
}
$('cancel').addEventListener('click', async()=> {
  if(!busy)return;
  cancelRequested = true;
  status('Requesting cancellation…');
  if(job)try {await api(`/api/jobs/${job}`,{method:'DELETE'});}catch(error){status(error.message,true);}
});
$('export').addEventListener('click',()=> {
  if(!diagram)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(diagram,null,2)],{type:'application/json'})),link=document.createElement('a');
  link.href=url;link.download=`rutile-${diagram.settings.components.join('-')}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
updateControls();
