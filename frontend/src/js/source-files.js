import {studioPost} from './alloy-runs.js';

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
  return studioPost(path, {filename: file.name, encoding: 'base64', content});
}
