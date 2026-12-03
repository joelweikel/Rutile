import {studioPost} from './api.js';
import {thermodynamicLibrary} from './thermodynamic-library.js';

const formats = {
  tdb: ['assessment', 'CALPHAD database'], tbd: ['assessment', 'CALPHAD database'],
  ddb: ['mobility', 'Mobility data'], pdb: ['physical', 'Physical data'],
  json: ['reference', 'Rutile data record'], csv: ['reference', 'Reference table'], tsv: ['reference', 'Reference table'],
};

export async function sourceFormat(file) {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose a nonempty file of at most 10 MiB.');
  const format = formats[file.name.split('.').at(-1).toLowerCase()];
  if (!Array.isArray(format)) throw new Error('Unsupported source format.');
  if (file.name.toLowerCase().endsWith('.json')) {
    let value;
    try { value = JSON.parse(await file.text()); }
    catch { throw new Error('The JSON file could not be read.'); }
    if (value?.kind === 'microstructure') return ['reference', 'Microstructure'];
    if (value?.settings?.components?.length === 2 && Array.isArray(value.cells)) return ['reference', 'Phase diagram'];
    throw new Error('Choose a Rutile phase-diagram export or a microstructure record.');
  }
  return format;
}

export async function uploadSource(file, role) {
  if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('Choose a nonempty file of at most 10 MiB.');
  const content = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('Cannot read this file.'));
    reader.readAsDataURL(file);
  });
  const path = role === 'assessment' ? '/api/databases' : role === 'reference' ? '/api/library/references' : `/api/workflow/sources/${role}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('Import timed out. Choose the file again to retry.')), 60_000);
  try {
    return await studioPost(path, {filename: file.name, encoding: 'base64', content}, {signal: controller.signal});
  } finally { clearTimeout(timer); }
}

export function initSourceImport() {
  const find = name => document.getElementById(`data-${name}`);
  const files = find('files'), dialog = find('import-dialog'), list = find('import-list');
  const confirm = find('import-confirm'), cancel = find('import-cancel'), status = find('import-status');
  let origin, pending = [], importing = false;

  function render() {
    list.replaceChildren(...pending.map(item => {
      const row = document.createElement('li'), name = document.createElement('strong'), detail = document.createElement('span');
      name.textContent = item.file.name;
      detail.textContent = item.error || (item.result ? 'Imported' : item.label);
      detail.className = item.error ? 'data-import-error' : 'fine';
      row.append(name, detail);
      return row;
    }));
    confirm.disabled = importing || !pending.some(item => item.role && !item.error && !item.result);
    cancel.disabled = importing;
  }

  async function stage(selected, source) {
    if (!selected.length || importing || dialog.open) return;
    origin = source;
    pending = Array.from(selected, file => ({file, label: 'Identifying format…'}));
    status.textContent = '';
    render();
    dialog.showModal();
    await Promise.all(pending.map(async item => {
      try {
        const [role, label] = await sourceFormat(item.file);
        if (source.thermodynamicOnly && role !== 'assessment') throw new Error('Choose a .tdb or .tbd file.');
        Object.assign(item, {role, label});
      } catch (error) { item.error = error.message; }
    }));
    if (dialog.open) render();
  }

  files.addEventListener('change', () => { if (origin) void stage(files.files, origin); files.value = ''; });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { cancel.textContent = 'Cancel'; origin?.button.focus(); });
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') event.stopPropagation(); });
  dialog.addEventListener('cancel', event => { if (importing) event.preventDefault(); });
  confirm.addEventListener('click', async () => {
    importing = true;
    status.textContent = 'Importing files…';
    render();
    const imported = [];
    for (const item of pending.filter(item => item.role && !item.error && !item.result)) {
      try {
        item.result = await uploadSource(item.file, item.role);
        imported.push({role: item.role, value: item.result});
      } catch (error) { item.error = error.message; }
      render();
    }
    let message = `${imported.length} ${imported.length === 1 ? 'file' : 'files'} imported`;
    try { if (imported.length) await thermodynamicLibrary.refresh(); }
    catch (error) { message += `. ${error.message}`; }
    importing = false;
    render();
    if (pending.some(item => item.error)) {
      status.textContent = message;
      cancel.textContent = 'Close';
      cancel.focus();
    } else dialog.close();
    origin.complete(imported, message);
  });

  return function bind(root, button, complete, thermodynamicOnly = false) {
    const source = {button, complete, thermodynamicOnly};
    button.addEventListener('click', () => {
      origin = source;
      files.accept = thermodynamicOnly ? '.tdb,.tbd' : '.tdb,.tbd,.ddb,.pdb,.json,.csv,.tsv';
      files.click();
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
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      root.classList.remove('data-dragging');
      void stage(event.dataTransfer.files, source);
    });
  };
}
