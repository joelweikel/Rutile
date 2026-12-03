import {studioApi, studioPost} from './api.js';

export const elementSymbol = value => value[0] + value.slice(1).toLowerCase();
export const systemKey = components => [...components].sort().join('-');
export const systemLabel = components => components.map(elementSymbol).join('–');

const listeners = new Set(), scanListeners = new Set();
let snapshot = {assessments: new Map(), relationships: new Map()};
let revision = 0, latest, scanTask, opened = false;
let scanState = {state: 'idle', processed: 0};

function labelVersions(versions) {
  const names = new Map();
  for (const {name} of versions) names.set(name, (names.get(name) || 0) + 1);
  return versions.map(version => ({...version, label: names.get(version.name) > 1
    ? `${version.name} · ${version.id.split(':').at(-1).slice(0, 8)}` : version.name}));
}

function refresh() {
  const request = ++revision;
  latest = studioApi('/api/library/relationships').then(value => {
    if (request !== revision) return latest;
    snapshot = {
      assessments: new Map(labelVersions(value.assessments).map(row => [row.id, row])),
      relationships: new Map(value.relationships.map(row => [row.id, {...row, diagrams: labelVersions(row.diagrams)}])),
    };
    for (const listener of listeners) listener(snapshot);
    return snapshot;
  });
  return latest;
}

function updateScan(value) {
  scanState = value;
  for (const listener of scanListeners) listener(value);
}

function scan() {
  if (scanTask) return scanTask;
  opened = true;
  updateScan({state: 'running', processed: 0});
  scanTask = (async () => {
    let state = await studioPost('/api/databases/scan', {});
    while (state.state === 'running') {
      updateScan(state);
      await new Promise(resolve => setTimeout(resolve, 400));
      state = await studioApi('/api/databases/scan');
    }
    await refresh();
    updateScan(state);
    return state;
  })().catch(error => {
    updateScan({state: 'failed', error: error.message});
    throw error;
  }).finally(() => { scanTask = undefined; });
  return scanTask;
}

export const thermodynamicLibrary = {
  get snapshot() { return snapshot; },
  refresh,
  scan,
  open() {
    if (!opened) void scan().catch(() => {});
    return refresh();
  },
  subscribe(listener) {
    listeners.add(listener);
  },
  subscribeScan(listener) {
    scanListeners.add(listener);
    listener(scanState);
  },
  async prefer(relationship, option) {
    await studioApi('/api/library/relationships/preference', {
      method: 'PUT', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({components: relationship.components, option}),
    });
    return refresh();
  },
};
