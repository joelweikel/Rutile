import {nodeLibrary} from './alloy-graph.js';
import {studioApi, studioPost} from './alloy-runs.js';
import {sourceFormat, uploadSource} from './source-files.js';

const categories = {
  thermodynamic: 'Thermodynamic assessments',
  mobility: 'Mobility data',
  physical: 'Physical data',
  phase_diagram: 'Phase diagrams',
  microstructure: 'Microstructure',
  reference_table: 'Reference tables',
  unclassified: 'Other CALPHAD files',
};
const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));

export function initDataLibrary(root, openNode) {
  const find = id => root.querySelector(`#data-${id}`);
  const files = find('files'), dialog = find('import-dialog'), importList = find('import-list');
  const confirm = find('import-confirm'), cancel = find('import-cancel'), importStatus = find('import-status');
  const sourceList = find('source-list'), sourceSearch = find('source-search'), category = find('source-kind');
  const nodeList = find('node-list'), nodeSearch = find('node-search');
  const status = find('status'), scanButton = find('scan');
  const registerButton = find('root-form').querySelector('button');
  let sources = [], pending = [], scanning = false, opened = false, importing = false, revision = 0;

  category.insertAdjacentHTML('beforeend', Object.entries(categories).map(([key, label]) =>
    `<option value="${key}">${label}</option>`).join(''));

  function renderSources() {
    const query = sourceSearch.value.trim().toLowerCase();
    const groups = new Map();
    for (const [index, row] of sources.entries()) {
      if (category.value && category.value !== row.kind) continue;
      const hints = [row.name, ...(row.elements || [])];
      if (query && !hints.some(value => value.toLowerCase().includes(query))) continue;
      if (!groups.has(row.kind)) groups.set(row.kind, []);
      groups.get(row.kind).push([index, row]);
    }
    sourceList.innerHTML = Object.entries(categories).map(([kind, label]) => {
      const entries = groups.get(kind);
      if (!entries?.length) return '';
      return `<section class="data-group"><h3>${label}</h3><ul>${entries.map(([index, row]) => {
        const details = [row.elements?.join(' · '), row.detail, row.available ? '' : 'Source unavailable'].filter(Boolean);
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
      }).join('')}</ul></section>`;
    }).join('') || '<p class="fine">No matching sources.</p>';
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

  async function refresh() {
    const request = ++revision;
    const result = await studioApi('/api/library');
    if (request !== revision) return;
    sources = result.sources.sort((first, second) => first.name.localeCompare(second.name));
    find('roots').innerHTML = result.roots.map(path => `<li>${escape(path)}</li>`).join('');
    find('findings').innerHTML = result.findings.length ? `<h3>Scan findings</h3><ul>${result.findings.map(item =>
      `<li>${escape(item.path)} · ${escape(item.message)}</li>`).join('')}</ul>` : '';
    renderSources();
  }

  async function scan() {
    if (scanning) return;
    scanning = true;
    scanButton.disabled = true;
    registerButton.disabled = true;
    status.textContent = 'Scanning source folders…';
    try {
      let result = await studioPost('/api/databases/scan', {});
      await refresh();
      while (result.state === 'running') {
        status.textContent = `Scanning · ${result.processed} files checked`;
        await new Promise(resolve => setTimeout(resolve, 400));
        result = await studioApi('/api/databases/scan');
      }
      await refresh();
      status.textContent = result.state === 'failed' ? result.error : `${sources.length} sources in the library`;
    } catch (error) { status.textContent = error.message; }
    finally { scanning = false; scanButton.disabled = false; registerButton.disabled = false; }
  }

  function renderImport() {
    importList.innerHTML = pending.map(item => `<li><strong>${escape(item.file.name)}</strong>
      <span class="${item.error ? 'data-import-error' : 'fine'}">${escape(item.error || item.status || item.label)}</span></li>`).join('');
    confirm.disabled = importing || !pending.some(item => item.role && !item.error && !item.status);
    cancel.disabled = importing;
  }

  async function stage(selected) {
    if (!selected.length || importing || dialog.open) return;
    pending = Array.from(selected, file => ({file, label: 'Identifying format…'}));
    importStatus.textContent = '';
    renderImport();
    dialog.showModal();
    await Promise.all(pending.map(async item => {
      try { [item.role, item.label] = await sourceFormat(item.file); }
      catch (error) { item.error = error.message; }
    }));
    if (dialog.open) renderImport();
  }

  async function importFiles() {
    if (importing) return;
    importing = true;
    importStatus.textContent = 'Importing files…';
    renderImport();
    let count = 0;
    for (const item of pending.filter(item => item.role && !item.error && !item.status)) {
      try {
        await uploadSource(item.file, item.role);
        item.status = 'Imported';
        count++;
      } catch (error) { item.error = error.message; }
      renderImport();
    }
    importing = false;
    renderImport();
    const message = `${count} ${count === 1 ? 'file' : 'files'} imported`;
    if (pending.some(item => item.error)) {
      importStatus.textContent = message;
      cancel.textContent = 'Close';
      cancel.focus();
    } else dialog.close();
    try { await refresh(); status.textContent = message; }
    catch (error) { status.textContent = `${message}. ${error.message}`; }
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

  find('import').addEventListener('click', () => files.click());
  files.addEventListener('change', () => { void stage(files.files); files.value = ''; });
  scanButton.addEventListener('click', scan);
  sourceSearch.addEventListener('input', renderSources);
  category.addEventListener('change', renderSources);
  nodeSearch.addEventListener('input', renderNodes);
  cancel.addEventListener('click', () => dialog.close());
  confirm.addEventListener('click', importFiles);
  dialog.addEventListener('close', () => { cancel.textContent = 'Cancel'; find('import').focus(); });
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  dialog.addEventListener('cancel', event => { if (importing) event.preventDefault(); });
  find('root-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await studioPost('/api/databases/roots', {path: form.elements.path.value.trim()});
      form.reset();
      await scan();
    } catch (error) { status.textContent = error.message; }
  });
  root.addEventListener('click', event => {
    const jump = event.target.closest('[data-data-jump]');
    if (jump) {
      const heading = find(jump.dataset.dataJump);
      heading.scrollIntoView({block: 'start'});
      heading.focus({preventScroll: true});
      return;
    }
    const button = event.target.closest('[data-use-node], [data-use-source]');
    if (button?.dataset.useNode) openNode(button.dataset.useNode);
    else if (button) void useSource(Number(button.dataset.useSource)).catch(error => { status.textContent = error.message; });
  });
  root.addEventListener('dragover', event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    root.classList.add('data-dragging');
  });
  root.addEventListener('dragleave', event => {
    if (!root.contains(event.relatedTarget)) root.classList.remove('data-dragging');
  });
  root.addEventListener('drop', event => {
    event.preventDefault();
    root.classList.remove('data-dragging');
    void stage(event.dataTransfer.files);
  });
  renderNodes();
  return {
    open() {
      if (!opened) { opened = true; void scan(); }
      else void refresh().catch(error => { status.textContent = error.message; });
    },
  };
}
