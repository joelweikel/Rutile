import {restoreScheduleEvents} from './processing-events.js';
import {appearanceModes, phaseColorRecord, restorePhaseColorRecord} from './alloy-phase-colors.js';
import {agedMicrostructure, agingDuration, agingParameters, mechanicalCalibration} from './al-cu-starter.js';

const pin = (label, type) => ({label, type});
const composition = pin('Composition', 'composition');
const phase = pin('Phase Set', 'phase-set');
const finalPhase = pin('Final Phase Set', 'final-phase-set');
const phaseRecord = pin('Phase Data', 'phase-record');
const assessment = pin('Assessment', 'assessment');
const physical = pin('Physical Data', 'physical');
const mobility = pin('Mobility Data', 'mobility');
const microstructure = pin('Microstructure', 'microstructure');
const phaseColors = pin('Phase Colors', 'phase-colors');
const schedule = pin('Schedule', 'schedule');
export const families = ['AL', 'FE', 'MG', 'MO', 'NI', 'TI'];
export const operations = {
  composition: {title: 'Composition', group: 'input', inputs: {candidate: pin('Candidate override', 'composition')}, outputs: {composition},
    settings: {base: 'AL', element: 'CU', amount: 4, basis: 'mass', additionalElements: ''}},
  sources: {title: 'Data Sources', group: 'source', inputs: {
    assessment: pin('Thermodynamic File', 'assessment'), physical: pin('Physical Data File', 'physical'),
    mobility: pin('Mobility File', 'mobility')}, outputs: {assessment, physical, mobility},
    settings: {family: '', namedMobility: false, configuredPhysical: false}},
  assessmentFile: {title: 'Thermodynamic File', group: 'source', outputs: {file: assessment}, settings: {file: null, preset: ''}},
  physicalFile: {title: 'Physical Data File', group: 'source', outputs: {file: physical}, settings: {file: null, preset: ''}},
  mobilityFile: {title: 'Mobility File', group: 'source', outputs: {file: mobility}, settings: {file: null, preset: ''}},
  schedule: {title: 'Processing Schedule', group: 'input', outputs: {schedule},
    settings: {initial: 298.15, melt: 1873.15, final: 298.15, pressure: 101325, points: 21, route: 'arc_melting', events: []}},
  equilibrium: {title: 'Equilibrium Along Schedule', group: 'model', run: true, inputs: {
    composition, assessment, schedule},
    outputs: {phase}, settings: {}},
  binaryDiagram: {title: 'Binary Phase Diagram', group: 'model', run: true,
    inputs: {composition, assessment}, settings: {temperatureMode: 'manual', minimum: 300, maximum: 1200,
      pressure: 101325, resolution: '31,25,120'}},
  optimizer: {title: 'Composition Optimizer', group: 'model', run: true,
    inputs: {composition: pin('Seed Composition', 'composition'), assessment, schedule, physical},
    outputs: {candidate: pin('Best Composition', 'composition')},
    settings: {element: 'CU', minimum: 90, maximum: 99.9, points: 17, refinement: 12, objective: 'density',
      phase: 'THETA_AL2CU', goal: 'minimize', target: 50, fccMinimum: '50'}},
  phaseAssignment: {title: 'Phase Assignment', group: 'model', run: true, inputs: {phase, physical},
    outputs: {phase: finalPhase}, settings: {references: true, materialIds: {}}},
  phaseData: {title: 'Phase Data', group: 'source', outputs: {data: phaseRecord}, settings: {
    name: '', materialId: '', source: '', origin: 'sourced', temperature_k: '', pressure_pa: '', composition_mole_fraction: '',
    density_g_cm3: '', bulk_modulus_gpa: '', shear_modulus_gpa: '', properties: '', research: '',
  }},
  density: {title: 'Density and Elasticity', group: 'property', run: true, inputs: {
    phase: finalPhase, physical: {...physical, label: 'Physical Data Override'}},
    outputs: {result: pin('Density and Elasticity', 'density')}, settings: {
      references: true, parentDensity: false, porosity: '', porositySource: ''}},
  tracer: {title: 'Tracer Diffusivity', group: 'property', run: true, inputs: {phase: finalPhase, mobility},
    outputs: {result: pin('Tracer Diffusivities', 'tracer')}, settings: {}},
  viewer: {title: 'Phase Viewer', group: 'viewer', inputs: {phase: finalPhase}, settings: {}},
  precipitation: {title: 'Precipitation Kinetics', group: 'model', run: true, inputs: {
    phase: {...phase, label: 'Starting Phase Set'}, schedule: {...schedule, label: 'Aging Schedule'}, mobility},
    outputs: {microstructure}, settings: {parameters: ''}},
  solidification: {title: 'Scheil Solidification', group: 'model', run: true, inputs: {phase},
    outputs: {result: pin('Solidification History', 'solidification')}, settings: {temperatureStep: 5}},
  microstructureInput: {title: 'Import Microstructure', group: 'source', outputs: {microstructure}, settings: {record: ''}},
  aluminumMechanical: {title: 'Aluminum Mechanical Properties', group: 'property', run: true, inputs: {microstructure},
    outputs: {result: pin('Mechanical Properties', 'aluminum-mechanical')}, settings: {parameters: ''}},
  phaseColors: {title: 'Phase Colors', group: 'source', outputs: {colors: phaseColors}, settings: {
    palette: phaseColorRecord(), polishedPalette: phaseColorRecord(), etchedPalette: phaseColorRecord(),
    appearance: 'schematic', etchant: '', etchConditions: '', etchSource: ''}},
  opticalColors: {title: 'Spectral Color', group: 'property', run: true,
    inputs: {phase, assigned: finalPhase}, outputs: {colors: phaseColors}, settings: {
      firstPrinciples: false, denserMesh: false, surface: '', measuredSpectra: ''}},
  microstructureViewer: {title: 'Microstructure Viewer', group: 'viewer', inputs: {microstructure, colors: phaseColors},
    settings: {grainBoundaries: true}},
};

export const nodeLibrary = Object.entries({
  input: 'Inputs', source: 'Data Sources', model: 'Models', property: 'Properties', viewer: 'Viewers',
}).map(([id, label]) => ({
  id, label, nodes: Object.entries(operations).filter(([key, operation]) => key !== 'sources' && operation.group === id)
    .sort(([, first], [, second]) => first.title.localeCompare(second.title)),
}));

const phaseKey = /^record_[a-f0-9]{64}$/;
export const materialId = /^(?:(?:mp|mvc)-[0-9]{1,20}|mp-[a-z]{1,20})$/;

export function alloyAdditions(settings) {
  const rows = [[settings.element.trim(), settings.amount]];
  if (settings.additionalElements.trim()) {
    for (const entry of settings.additionalElements.trim().split(',')) {
      const fields = entry.trim().split(/\s+/);
      if (fields.length !== 2) throw new Error('Enter additional elements as element and percentage, separated by commas.');
      rows.push([fields[0], Number(fields[1])]);
    }
  }
  const elements = new Set([settings.base]);
  let total = 0;
  if (rows.length > 8) throw new Error('Enter up to eight alloying elements.');
  return rows.map(([symbol, amount]) => {
    const element = symbol.toUpperCase();
    total += amount;
    if (!/^[A-Z]{1,2}$/.test(element) || elements.has(element) || !(amount > 0 && total < 100)) {
      throw new Error('Use distinct addition elements and positive percentages that total less than 100%.');
    }
    elements.add(element);
    return {element, minimum: amount, maximum: amount};
  });
}

export function inputPort(node, key) {
  if (node?.type === 'phaseAssignment' && phaseKey.test(key)) return phaseRecord;
  const inputs = operations[node?.type]?.inputs;
  return inputs && Object.hasOwn(inputs, key) ? inputs[key] : undefined;
}

export function nodeOf(type, x, y, id = crypto.randomUUID()) {
  return {id, type, x, y, settings: structuredClone(operations[type].settings)};
}

const starterSourceY = 234;
const starterScheduleY = 365;
const fileTypes = {assessment: 'assessmentFile', mobility: 'mobilityFile', physical: 'physicalFile'};

function presetFile(role, preset, x, y, id) {
  const node = nodeOf(fileTypes[role], x, y, id);
  node.settings.preset = preset;
  return node;
}

export function precipitationStarter() {
  const composition = nodeOf('composition', 0, 0, 'composition');
  Object.assign(composition.settings, {base: 'NI', element: 'AL', amount: 12.5, basis: 'atomic'});
  const solution = nodeOf('schedule', 0, 325, 'solution');
  const aging = nodeOf('schedule', 314, 370, 'aging');
  const colors = nodeOf('phaseColors', 628, 408, 'phase-colors');
  colors.settings.palette = phaseColorRecord({FCC_A1: '#565e63', GAMMA_PRIME: '#bdc0bc'});
  for (const [node, temperature] of [[solution, 1473.15], [aging, 823]]) {
    Object.assign(node.settings, {initial: 1473.15, route: 'heat_treatment',
      events: [{kind: 'anneal', temperature_k: temperature, hold_s: 3600}]});
  }
  return {version: 3, name: 'Ni–Al γ′ precipitation', nodes: [
    composition, presetFile('assessment', 'NI', 0, 250, 'assessment-file'), solution,
    nodeOf('equilibrium', 560, 120, 'equilibrium'), {...aging, x: 560},
    nodeOf('precipitation', 1120, 180, 'precipitation'), {...colors, x: 1120}, nodeOf('microstructureViewer', 1420, 180, 'microstructure-viewer'),
  ], edges: [
    ['composition', 'composition', 'equilibrium', 'composition'],
    ['assessment-file', 'file', 'equilibrium', 'assessment'],
    ['solution', 'schedule', 'equilibrium', 'schedule'],
    ['equilibrium', 'phase', 'precipitation', 'phase'],
    ['aging', 'schedule', 'precipitation', 'schedule'],
    ['precipitation', 'microstructure', 'microstructure-viewer', 'microstructure'],
    ['phase-colors', 'colors', 'microstructure-viewer', 'colors'],
  ]};
}

export function starter() {
  const casting = nodeOf('schedule', 270, 32, 'schedule');
  casting.label = 'Casting schedule';
  casting.settings.melt = 1000;
  const solution = nodeOf('schedule', 270, 400, 'solution');
  solution.label = 'Solutionizing schedule';
  Object.assign(solution.settings, {route: 'heat_treatment',
    events: [[723, 21600], [773, 21600], [813, 36000]].map(([temperature_k, hold_s]) =>
      ({kind: 'anneal', temperature_k, hold_s}))});
  const aging = nodeOf('schedule', 270, 768, 'aging');
  aging.label = 'Aging schedule';
  Object.assign(aging.settings, {route: 'heat_treatment', initial: 813,
    events: [{kind: 'anneal', temperature_k: 453, hold_s: agingDuration}]});
  const kinetics = nodeOf('precipitation', 900, 648, 'precipitation');
  kinetics.label = 'Bulk θ′ precipitation';
  kinetics.settings.parameters = JSON.stringify(agingParameters, null, 2);
  const measured = nodeOf('microstructureInput', 900, 895, 'measured-microstructure');
  measured.label = 'AA168 microstructure (TEM)';
  measured.settings.record = JSON.stringify(agedMicrostructure, null, 2);
  const mechanical = nodeOf('aluminumMechanical', 1200, 620, 'aluminum-mechanical');
  mechanical.settings.parameters = JSON.stringify(mechanicalCalibration, null, 2);
  const graph = {version: 3, name: 'Al–Cu modeling', nodes: [
    nodeOf('composition', 0, 220, 'composition'),
    presetFile('assessment', 'AL', 0, 470, 'assessment-file'),
    casting, presetFile('physical', 'configured', 600, 8, 'physical-file'),
    {...nodeOf('equilibrium', 600, 154, 'equilibrium'), label: 'Casting equilibrium'},
    nodeOf('phaseAssignment', 900, 160, 'phase-assignment'),
    nodeOf('viewer', 1200, 10, 'viewer'), nodeOf('density', 1200, 160, 'density'),
    presetFile('mobility', 'AL', 600, 405, 'mobility-file'), nodeOf('tracer', 1200, 386, 'tracer'),
    nodeOf('solidification', 900, 0, 'solidification'), nodeOf('opticalColors', 900, 436, 'optical'),
    measured, mechanical, nodeOf('microstructureViewer', 1200, 827, 'microstructure-viewer'),
    solution, {...nodeOf('equilibrium', 600, 530, 'solution-equilibrium'), label: 'Solutionizing equilibrium'},
    aging, kinetics,
  ], edges: [
    ['composition', 'composition', 'equilibrium', 'composition'],
    ['assessment-file', 'file', 'equilibrium', 'assessment'],
    ['schedule', 'schedule', 'equilibrium', 'schedule'],
    ['equilibrium', 'phase', 'phase-assignment', 'phase'],
    ['phase-assignment', 'phase', 'viewer', 'phase'],
    ['phase-assignment', 'phase', 'density', 'phase'],
    ['phase-assignment', 'phase', 'tracer', 'phase'],
    ['physical-file', 'file', 'phase-assignment', 'physical'],
    ['mobility-file', 'file', 'tracer', 'mobility'],
    ['equilibrium', 'phase', 'solidification', 'phase'],
    ['phase-assignment', 'phase', 'optical', 'assigned'],
    ['composition', 'composition', 'solution-equilibrium', 'composition'],
    ['assessment-file', 'file', 'solution-equilibrium', 'assessment'],
    ['solution', 'schedule', 'solution-equilibrium', 'schedule'],
    ['solution-equilibrium', 'phase', 'precipitation', 'phase'],
    ['aging', 'schedule', 'precipitation', 'schedule'],
    ['mobility-file', 'file', 'precipitation', 'mobility'],
    ['measured-microstructure', 'microstructure', 'aluminum-mechanical', 'microstructure'],
    ['measured-microstructure', 'microstructure', 'microstructure-viewer', 'microstructure'],
  ]};
  for (const node of graph.nodes) if (node.x >= 600) node.x += 180;
  return graph;
}

export function optimizationStarter() {
  const graph = starter();
  const seed = graph.nodes.find(node => node.id === 'composition');
  const schedule = graph.nodes.find(node => node.id === 'schedule');
  const assessment = graph.nodes.find(node => node.id === 'assessment-file');
  const physicalFile = graph.nodes.find(node => node.id === 'physical-file');
  Object.assign(seed, {x: 0, y: 0, label: 'Seed composition'});
  seed.settings.amount = 96;
  Object.assign(assessment, {x: 0, y: 264});
  Object.assign(physicalFile, {x: 0, y: 328});
  Object.assign(schedule, {x: 0, y: 405});
  schedule.label = 'High-temperature casting schedule';
  Object.assign(schedule.settings, {points: 7, initial: 1250, melt: 1500, final: 1250});
  const optimizer = nodeOf('optimizer', 540, 116, 'optimizer');
  const output = nodeOf('composition', 1090, 35, 'optimized-composition');
  output.label = 'Optimized composition';
  const equilibrium = nodeOf('equilibrium', 1090, 295, 'optimized-equilibrium');
  return {version: 3, name: 'Cu-rich Al–Cu density optimization', nodes: [seed, assessment, physicalFile, schedule, optimizer, output, equilibrium],
    edges: [
      ['composition', 'composition', 'optimizer', 'composition'],
      ['assessment-file', 'file', 'optimizer', 'assessment'],
      ['schedule', 'schedule', 'optimizer', 'schedule'],
      ['physical-file', 'file', 'optimizer', 'physical'],
      ['optimizer', 'candidate', 'optimized-composition', 'candidate'],
      ['optimized-composition', 'composition', 'optimized-equilibrium', 'composition'],
      ['assessment-file', 'file', 'optimized-equilibrium', 'assessment'],
      ['schedule', 'schedule', 'optimized-equilibrium', 'schedule'],
    ]};
}

function addStarterReferences(graph, assignment) {
  // IDs bind the pinned Al assessment and the individual solver model label.
  const references = [
    ['GP_MAT · FCC parent', 'mp-134', 'record_a68a97315e99b77ae366f74ee1b7e46a89f7e2fd6acb4150e892d707c92c298c'],
    ['THETA_AL2CU · C16', 'mp-998', 'record_d68245b6f1c476719db7fac0c5aa32b009d06b9a5ba70b54edd206f6f3e4415f'],
  ];
  references.forEach(([name, materialId, key], index) => {
    if (graph.nodes.length >= 200 || graph.edges.length >= 500 || assignment.settings.materialIds[key] ||
        graph.edges.some(edge => edge[2] === assignment.id && edge[3] === key)) return;
    const node = nodeOf('phaseData', Math.max(-10000, assignment.x - 314), Math.min(10000, assignment.y + 220 + index * 67));
    Object.assign(node.settings, {name, materialId});
    graph.nodes.push(node);
    graph.edges.push([node.id, 'data', assignment.id, key]);
  });
}

export function accepts(graph, edge) {
  const [from, output, to, input] = edge;
  const source = graph.nodes.find(node => node.id === from);
  const target = graph.nodes.find(node => node.id === to);
  const outputs = operations[source?.type]?.outputs;
  const left = outputs && Object.hasOwn(outputs, output) ? outputs[output] : undefined;
  const right = inputPort(target, input);
  if (!left || !right || left.type !== right.type) return false;
  if (target.type === 'composition' && source.type !== 'optimizer') return false;
  const pending = [to], seen = new Set();
  while (pending.length) {
    const id = pending.pop();
    if (id === from) return false;
    if (seen.has(id)) continue;
    seen.add(id);
    pending.push(...graph.edges.filter(wire => wire[0] === id).map(wire => wire[2]));
  }
  return true;
}

export function restoreGraph(data) {
  if (![1, 2, 3].includes(data?.version) || typeof data.name !== 'string' || !Array.isArray(data.nodes) ||
      !Array.isArray(data.edges) || data.nodes.length > 200 || data.edges.length > 500) throw new Error('Invalid Alloy Studio workflow.');
  const researchProject = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(data.researchProject)
    ? data.researchProject : crypto.randomUUID();
  const graph = {version: 3, name: data.name.slice(0, 100), nodes: [], edges: [], researchProject};
  for (const node of data.nodes) {
    if (!Object.hasOwn(operations, node.type) || typeof node.id !== 'string' || !/^[\w-]{1,64}$/.test(node.id) ||
        graph.nodes.some(peer => peer.id === node.id) || !Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      throw new Error('The workflow has an invalid node.');
    }
    const restored = nodeOf(node.type, Math.max(-10000, Math.min(10000, node.x)), Math.max(-10000, Math.min(10000, node.y)), node.id);
    if (node.type === 'optimizer' && !Object.hasOwn(node.settings ?? {}, 'objective')) {
      Object.assign(restored.settings, {objective: 'phase_fraction', fccMinimum: ''});
    }
    if (typeof node.label === 'string' && node.label.trim()) restored.label = node.label.trim().slice(0, 80);
    for (const [key, initial] of Object.entries(restored.settings)) {
      const value = node.settings?.[key];
      if (key === 'events') {
        restored.settings.events = restoreScheduleEvents(value);
      } else if (['palette', 'polishedPalette', 'etchedPalette'].includes(key)) {
        restored.settings[key] = restorePhaseColorRecord(value);
      } else if (node.type === 'phaseColors' && key === 'appearance') {
        if (typeof value === 'string' && Object.hasOwn(appearanceModes, value)) restored.settings[key] = value;
      } else if (node.type === 'phaseColors') {
        if (typeof value === 'string') restored.settings[key] = value.slice(0, key === 'etchant' ? 120 : 480);
      } else if (key === 'materialIds') {
        restored.settings.materialIds = Object.fromEntries(Object.entries(value || {}).filter(
          ([key, id]) => phaseKey.test(key) && typeof id === 'string').slice(0, 100).map(
          ([key, id]) => [key, id.trim().toLowerCase().slice(0, 24)]));
      } else if (node.type === 'phaseData' && typeof value === 'string') {
        const limits = {research: 24000, properties: 10000, composition_mole_fraction: 2000};
        restored.settings[key] = value.slice(0, limits[key] || 240);
      } else if (['record', 'parameters', 'surface', 'measuredSpectra'].includes(key)) {
        const limit = ['record', 'measuredSpectra'].includes(key) ? 128 * 1024 : 24 * 1024;
        if (typeof value === 'string' && value.length <= limit) restored.settings[key] = value;
      } else if (key === 'route') {
        if (value === 'heat_treatment') restored.settings.route = value;
      } else if (node.type === 'schedule' && typeof initial === 'number' && value === null) {
        restored.settings[key] = null;
      } else if (initial === null) {
        if (typeof value?.id === 'string' && /^[a-f0-9]{64}$/.test(value.id) && typeof value.name === 'string') {
          restored.settings[key] = {id: value.id, name: value.name.slice(0, 240)};
        }
      } else if (typeof value === typeof initial && (typeof value !== 'number' || Number.isFinite(value))) {
        restored.settings[key] = value;
      }
    }
    if (node.type === 'sources' && families.includes(restored.settings.family)) {
      restored.settings.namedMobility = node.settings?.namedMobility !== false;
      restored.settings.configuredPhysical = node.settings?.configuredPhysical !== false;
    }
    graph.nodes.push(restored);
  }
  const edges = data.version === 1 ? migratePhaseOutputs(graph, data.edges) : data.edges;
  for (const edge of edges) {
    if (!Array.isArray(edge) || edge.length < 4 || edge.length > 5 || !accepts(graph, edge) ||
        graph.edges.some(wire => wire[2] === edge[2] && wire[3] === edge[3])) throw new Error('The workflow has an invalid connection.');
    const [from, output, to, input, route = []] = edge;
    if (!Array.isArray(route) || route.length > 100 ||
        route.some(point => !Number.isFinite(point?.x) || !Number.isFinite(point?.y))) {
      throw new Error('The workflow has an invalid wire route.');
    }
    const wire = [from, output, to, input];
    if (route.length) wire.push(route.map(({x, y}) => ({
      x: Math.max(-10000, Math.min(10000, x)), y: Math.max(-10000, Math.min(10000, y)),
    })));
    graph.edges.push(wire);
  }
  // Older starters used shorter summary-only cards. Expand the original
  // left column when those cards still occupy their original positions.
  const original = (id, ys) => graph.nodes.find(node => node.id === id && node.type === id && node.x === 0 && ys.includes(node.y));
  const source = original('sources', [129]);
  const schedule = original('schedule', [313, 363]);
  if (original('composition', [0]) && source && schedule) {
    source.y = starterSourceY;
    schedule.y = starterScheduleY;
  }
  migrateFileNodes(graph);
  if (data.version < 3 && graph.name === 'Al–Cu equilibrium') {
    const link = graph.edges.find(edge => edge[0] === 'equilibrium' && edge[1] === 'phase');
    const assessment = graph.edges.find(edge => edge[2] === 'equilibrium' && edge[3] === 'assessment');
    const assignment = graph.nodes.find(node => node.id === link?.[2] && node.type === 'phaseAssignment');
    if (assignment && graph.nodes.some(node => node.id === assessment?.[0] && node.settings.preset === 'AL')) {
      addStarterReferences(graph, assignment);
    }
  }
  return graph;
}

function migrateFileNodes(graph) {
  const legacy = graph.nodes.filter(node => node.type === 'sources');
  for (const node of legacy) {
    const {family, namedMobility, configuredPhysical} = node.settings;
    const incoming = role => {
      const id = graph.edges.find(edge => edge[2] === node.id && edge[3] === role)?.[0];
      return graph.nodes.find(file => file.id === id && file.type === fileTypes[role])?.id;
    };
    const assessmentOverride = incoming('assessment');
    const presets = {assessment: family, mobility: namedMobility && !assessmentOverride ? family : '',
      physical: configuredPhysical ? 'configured' : ''};
    const positions = {assessment: [node.x, node.y], mobility: [node.x, node.y + 129], physical: [node.x + 314, node.y - 234]};
    for (const role of Object.keys(fileTypes)) {
      const outgoing = graph.edges.filter(edge => edge[0] === node.id && edge[1] === role);
      let id = incoming(role);
      if (!id && (presets[role] || outgoing.length)) {
        const [x, y] = positions[role].map(value => Math.max(-10000, Math.min(10000, value)));
        const file = presetFile(role, presets[role], x, y);
        graph.nodes.push(file);
        id = file.id;
      }
      for (const edge of outgoing) {
        edge[0] = id;
        edge[1] = 'file';
      }
    }
    graph.edges = graph.edges.filter(edge => edge[2] !== node.id);
    graph.nodes = graph.nodes.filter(peer => peer !== node);
  }
  if (graph.nodes.length > 200) throw new Error('The migrated workflow exceeds the graph size limit.');
}

function migratePhaseOutputs(graph, edges) {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const assignments = new Map();
  const migrated = edges.map(edge => {
    if (!Array.isArray(edge) || edge.length < 4 || edge.length > 5) return edge;
    const [from, output, to, input, route] = edge;
    const source = nodes.get(from), target = nodes.get(to);
    if (source?.type !== 'equilibrium' || output !== 'phase' || input !== 'phase' ||
        !['density', 'tracer', 'viewer'].includes(target?.type)) return edge;
    let assignment = assignments.get(from);
    if (!assignment) {
      assignment = nodeOf('phaseAssignment', Math.min(10000, source.x + 314), source.y);
      assignments.set(from, assignment);
      graph.nodes.push(assignment);
    }
    if (source.id === 'equilibrium' && source.x === 314 && target.x === 628) target.x += 314;
    return route === undefined ? [assignment.id, 'phase', to, input] : [assignment.id, 'phase', to, input, route];
  });
  for (const [equilibrium, assignment] of assignments) {
    migrated.push([equilibrium, 'phase', assignment.id, 'phase']);
    const density = migrated.find(edge => edge?.[0] === assignment.id && nodes.get(edge[2])?.type === 'density');
    const physical = density && edges.find(edge => edge?.[2] === density[2] && edge[3] === 'physical');
    if (physical) migrated.push([physical[0], physical[1], assignment.id, 'physical']);
  }
  if (graph.nodes.length > 200 || migrated.length > 500) throw new Error('The migrated workflow exceeds the graph size limit.');
  return migrated;
}
