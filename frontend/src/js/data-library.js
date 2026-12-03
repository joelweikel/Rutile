import {studioApi, studioPost} from './api.js';
import {nodeLibrary} from './alloy-graph.js';
import {periodicTable} from './periodic-table.js';
import {elementSymbol, systemLabel, thermodynamicLibrary} from './thermodynamic-library.js';

const categories = {
  thermodynamic: 'Thermodynamic Assessments',
  mobility: 'Mobility data',
  physical: 'Physical data',
  phase_diagram: 'Phase diagram files',
  microstructure: 'Microstructure',
  reference_table: 'Reference tables',
  unclassified: 'Other CALPHAD files',
};
const coverageLabels = {parameters: 'Gibbs parameters', endmembers: 'Gibbs endmembers', extrapolated: 'Extrapolated system'};
const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));

export function initDataLibrary(root, bindImport, openNode, openDiagram) {
  const find = id => root.querySelector(`#data-${id}`);
  const sourceList = find('source-list'), sourceSearch = find('source-search'), category = find('source-kind');
  const nodeList = find('node-list'), nodeSearch = find('node-search');
  const status = find('status'), scanButton = find('scan'), assessmentList = find('assessments');
  const groups = {binary: find('binary'), higher: find('higher')};
  const registerButton = find('root-form').querySelector('button');
  const selected = new Set(), expanded = new Set();
  const pages = {assessment: 0, binary: 0, higher: 0};
  let sources = [], revision = 0, matches = [], preferring = false;

  const colorTable = periodicTable(find('periodic'), changeSelection);
  category.insertAdjacentHTML('beforeend', Object.entries(categories).map(([key, label]) =>
    `<option value="${key}">${label}</option>`).join(''));

  function page(name, rows, render) {
    const size = 36, last = Math.max(0, Math.ceil(rows.length / size) - 1);
    const index = pages[name] = Math.min(last, pages[name]);
    const items = rows.slice(index * size, (index + 1) * size);
    return `<ul>${items.map(render).join('')}</ul>${last ? `<div class="data-pagination">
      <button class="secondary" type="button" data-page="${name}" data-step="-1" ${index ? '' : 'disabled'}>Previous</button>
      <span class="fine">${index * size + 1}–${index * size + items.length} of ${rows.length}</span>
      <button class="secondary" type="button" data-page="${name}" data-step="1" ${index < last ? '' : 'disabled'}>Next</button>
    </div>` : ''}`;
  }

  function sourceRow([index, row]) {
    const details = [row.elements?.map(elementSymbol).join(' · '), row.detail, row.available ? '' : 'Source unavailable'].filter(Boolean);
    return `<li class="data-row"><details>
      <summary>${escape(row.name)}</summary>
      <div class="fine"><code>${escape(row.id)}</code>
      ${(row.locations || []).map(location => `<p>${escape(location.path)}${location.available ? '' : ' · Unavailable'}</p>`).join('')}
      ${row.parse_error ? `<p>${escape(row.parse_error)}</p>` : ''}</div></details>
      ${details.length ? `<p class="fine">${escape(details.join(' · '))}</p>` : ''}
      <div class="data-row-actions">
      ${row.node_type ? `<button class="secondary" type="button" data-use-source="${index}">Add to Studio</button>` : ''}
      ${row.reference ? `<a href="/api/library/references/${encodeURIComponent(row.id)}" download>Download original</a>` : ''}
      </div></li>`;
  }

  function renderSources() {
    const query = sourceSearch.value.trim().toLowerCase();
    const byKind = new Map();
    for (const [index, row] of sources.entries()) {
      if (category.value && category.value !== row.kind) continue;
      if (query && ![row.name, ...(row.elements || [])].some(value => value.toLowerCase().includes(query))) continue;
      if (!byKind.has(row.kind)) byKind.set(row.kind, []);
      byKind.get(row.kind).push([index, row]);
    }
    const entries = byKind.get('thermodynamic') || [];
    assessmentList.hidden = Boolean(category.value && category.value !== 'thermodynamic');
    find('assessment-count').textContent = entries.length.toLocaleString();
    find('assessment-list').innerHTML = assessmentList.open ?
      (entries.length ? page('assessment', entries, sourceRow) : '<p class="fine">No matching assessments.</p>') : '';
    sourceList.innerHTML = Object.entries(categories).map(([kind, label]) => {
      const list = byKind.get(kind);
      return kind === 'thermodynamic' || !list?.length ? '' :
        `<section class="data-group"><h3>${label}</h3><ul>${list.map(sourceRow).join('')}</ul></section>`;
    }).join('');
  }

  function versions(row) {
    const {assessments} = thermodynamicLibrary.snapshot;
    const options = [
      ...row.assessments.map(item => [item.id, assessments.get(item.id).label, coverageLabels[item.coverage]]),
      ...row.diagrams.map(item => [item.id, item.label, [
        item.source_name,
        Number.isFinite(item.temperature_min) ? `${item.temperature_min}–${item.temperature_max} K` : '',
        Number.isFinite(item.pressure) ? `${item.pressure} Pa` : '',
        item.samples ? `${item.samples.toLocaleString()} checks` : '',
        item.mapping_status && item.mapping_status !== 'completed' ? `${item.mapping_status} map` : '',
      ].filter(Boolean).join(' · ')]),
    ];
    options.sort(([id], [other]) => Number(other === row.preferred_id) - Number(id === row.preferred_id));
    return `<ul>${options.map(([id, name, detail]) => `<li>
      <button type="button" class="data-version" data-prefer="${escape(id)}" aria-pressed="${id === row.preferred_id}">
        <span><strong>${escape(name)}</strong>${detail ? `<small>${escape(detail)}</small>` : ''}</span>
        <span class="data-prefer-label">${id === row.preferred_id ? 'Preferred' : 'Set preferred'}</span>
      </button></li>`).join('')}</ul>${row.components.length === 2 ?
      `<button type="button" class="secondary" data-open-diagram>Open in Phase Diagrams</button>` : ''}`;
  }

  function relationshipRow(row) {
    const count = row.assessments.length + row.diagrams.length;
    const open = expanded.has(row.id);
    return `<li><details class="data-relationship" data-relationship="${escape(row.id)}" ${open ? 'open' : ''}>
      <summary>${systemLabel(row.components)} <span>${count} ${count === 1 ? 'version' : 'versions'}</span></summary>
      <div class="data-versions">${open ? versions(row) : ''}</div></details></li>`;
  }

  function renderRelationships() {
    for (const [kind, group] of Object.entries(groups)) {
      const rows = matches.filter(row => (row.components.length === 2) === (kind === 'binary'));
      find(`${kind}-count`).textContent = rows.length.toLocaleString();
      find(`${kind}-list`).innerHTML = group.open ?
        (rows.length ? page(kind, rows, relationshipRow) : '<p class="fine">No matching relationships.</p>') : '';
    }
  }

  function renderElements() {
    const active = [...selected];
    matches = [...thermodynamicLibrary.snapshot.relationships.values()].filter(
      row => active.every(symbol => row.components.includes(symbol)));
    const counts = new Map();
    for (const row of matches) for (const symbol of row.components) counts.set(symbol, (counts.get(symbol) || 0) + 1);
    colorTable(counts, selected);
    find('clear-elements').disabled = !selected.size;
    find('element-status').textContent = `${matches.length.toLocaleString()} ${matches.length === 1 ? 'relationship' : 'relationships'}${selected.size ? ` containing ${systemLabel([...selected].sort())}` : ''}`;
    find('selected-elements').innerHTML = [...selected].map(symbol => `<button class="secondary" type="button"
      data-unselect-element="${symbol}" aria-label="Remove ${elementSymbol(symbol)}">${elementSymbol(symbol)} <span aria-hidden="true">×</span></button>`).join('');
    renderRelationships();
  }

  function changeSelection(symbol) {
    if (selected.has(symbol)) selected.delete(symbol);
    else selected.add(symbol);
    pages.binary = pages.higher = 0;
    expanded.clear();
    renderElements();
    if (selected.size) for (const [kind, group] of Object.entries(groups)) {
      if (matches.some(row => (row.components.length === 2) === (kind === 'binary'))) group.open = true;
    }
  }

  function renderNodes() {
    const query = nodeSearch.value.trim().toLowerCase();
    nodeList.innerHTML = nodeLibrary.map(group => {
      const nodes = group.nodes.filter(([key, node]) =>
        [group.label, node.title, key].some(value => value.toLowerCase().includes(query)));
      if (!nodes.length) return '';
      return `<section class="data-group" data-node-group="${group.id}"><h3>${group.label}</h3><ul>${nodes.map(([key, node]) =>
        `<li><button class="data-node-button" type="button" data-use-node="${key}" aria-label="Add ${escape(node.title)} to Studio">
          ${escape(node.title)}<span aria-hidden="true">＋</span></button></li>`).join('')}</ul></section>`;
    }).join('') || '<p class="fine">No matching nodes.</p>';
  }

  async function refreshSources() {
    const request = ++revision;
    const result = await studioApi('/api/library');
    if (request !== revision) return;
    sources = result.sources.sort((first, second) => first.name.localeCompare(second.name));
    find('roots').innerHTML = result.roots.map(path => `<li>${escape(path)}</li>`).join('');
    find('findings').innerHTML = result.findings.length ? `<h3>Scan findings</h3><ul>${result.findings.map(item =>
      `<li>${escape(item.path)} · ${escape(item.message)}</li>`).join('')}</ul>` : '';
    renderSources();
  }

  async function useSource(index) {
    const row = sources[index];
    if (!row?.node_type) return;
    if (row.kind === 'microstructure') {
      const response = await fetch(`/api/library/references/${encodeURIComponent(row.id)}`);
      if (!response.ok) throw new Error('The microstructure file is unavailable.');
      openNode(row.node_type, {record: JSON.stringify(await response.json())});
    } else {
      openNode(row.node_type, row.preset ? {preset: row.preset} : {file: {id: row.id, name: row.name}});
    }
  }

  const showError = error => { status.textContent = error.message; };
  bindImport(root, find('import'), (imported, message) => {
    status.textContent = message;
    if (imported.length) void refreshSources().catch(showError);
  });
  thermodynamicLibrary.subscribe(renderElements);
  thermodynamicLibrary.subscribeScan(state => {
    scanButton.disabled = registerButton.disabled = state.state === 'running';
    if (state.state === 'running') status.textContent = `Scanning · ${state.processed} files checked`;
    else if (state.state === 'failed') status.textContent = state.error;
    else if (state.state === 'completed' && !root.hidden) {
      void refreshSources().then(() => { status.textContent = `${sources.length} sources in the library`; }).catch(showError);
    }
  });

  scanButton.addEventListener('click', () => { void thermodynamicLibrary.scan().catch(showError); });
  for (const control of [sourceSearch, category]) control.addEventListener('input', () => {
    pages.assessment = 0;
    renderSources();
  });
  assessmentList.addEventListener('toggle', renderSources);
  for (const group of Object.values(groups)) group.addEventListener('toggle', event => {
    if (event.target === group) {
      renderRelationships();
    } else if (event.target.matches('[data-relationship]')) {
      const details = event.target, id = details.dataset.relationship;
      if (details.open) {
        expanded.add(id);
        const destination = details.querySelector('.data-versions');
        if (!destination.children.length) destination.innerHTML = versions(thermodynamicLibrary.snapshot.relationships.get(id));
      } else expanded.delete(id);
    }
  }, true);
  nodeSearch.addEventListener('input', renderNodes);
  find('clear-elements').addEventListener('click', () => {
    selected.clear();
    expanded.clear();
    pages.binary = pages.higher = 0;
    renderElements();
    find('periodic').querySelector('[tabindex="0"]').focus();
  });
  find('root-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await studioPost('/api/databases/roots', {path: form.elements.path.value.trim()});
      form.reset();
      await thermodynamicLibrary.scan();
    } catch (error) { showError(error); }
  });
  root.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    if (data.dataJump) {
      const heading = find(data.dataJump);
      heading.scrollIntoView({block: 'start'});
      heading.focus({preventScroll: true});
    } else if (data.useNode) openNode(data.useNode);
    else if (data.useSource) void useSource(Number(data.useSource)).catch(showError);
    else if (data.unselectElement) {
      changeSelection(data.unselectElement);
      find('periodic').querySelector(`[data-element="${data.unselectElement}"]`).focus();
    } else if (data.page) {
      pages[data.page] += Number(data.step);
      if (data.page === 'assessment') renderSources();
      else renderRelationships();
      find(`${data.page}-list`).querySelector('[data-page]:not(:disabled)')?.focus();
    } else if (data.prefer || Object.hasOwn(data, 'openDiagram')) {
      const id = button.closest('[data-relationship]').dataset.relationship;
      const relationship = thermodynamicLibrary.snapshot.relationships.get(id);
      if (!data.prefer) openDiagram(id);
      else if (!preferring && data.prefer !== relationship.preferred_id) {
        preferring = true;
        try {
          await thermodynamicLibrary.prefer(relationship, data.prefer);
          status.textContent = `Preference saved for ${systemLabel(relationship.components)}`;
          if (!root.hidden && document.activeElement === document.body) {
            find(`${relationship.components.length === 2 ? 'binary' : 'higher'}-list`)
              .querySelector(`[data-relationship="${id}"] [aria-pressed="true"]`)?.focus();
          }
        } catch (error) { showError(error); }
        finally { preferring = false; }
      }
    }
  });
  renderNodes();
  renderElements();
  return {
    open() {
      void thermodynamicLibrary.open().catch(showError);
      void refreshSources().catch(showError);
    },
  };
}
