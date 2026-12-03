import {alloyAdditions, families, materialId} from './alloy-graph.js';
import {phaseDataRequest} from './alloy-phase-data.js';
import {scheduleIssue} from './processing-events.js';
import {readMicrostructure} from './alloy-microstructure.js';
import {studioApi, studioPost} from './api.js';
import {thermodynamicLibrary} from './thermodynamic-library.js';

export {studioApi, studioPost} from './api.js';

export function createStudioRuns(getGraph, changed, report, getSourceCatalog) {
  const results = new Map();
  const optimizationPreviews = new Map();
  let activeJob = null, cancelled = false;
  const nodeById = id => getGraph().nodes.find(node => node.id === id);
  const upstream = (node, pin) => nodeById(getGraph().edges.find(edge => edge[2] === node.id && edge[3] === pin)?.[0]);

  function sourceInput(node, role) {
    const {file, preset: choice} = node.settings;
    if (file) return {name: file.name, file};
    const catalog = getSourceCatalog();
    const preset = catalog?.sources.find(item => item.family === choice);
    if (role === 'assessment') {
      if (!families.includes(choice)) return {issue: 'Choose a thermodynamic file.'};
      return {preset: choice, name: preset?.thermodynamic || `MatCalc ${choice} assessment`,
        issue: preset?.available === false ? `${preset.thermodynamic} is unavailable.` : null};
    }
    if (role === 'mobility') {
      if (!families.includes(choice)) return {issue: 'Choose a compatible mobility file.'};
      return {preset: choice, name: preset?.mobility || `MatCalc ${choice} mobility`,
        issue: preset?.mobility_available === false ? `${preset.mobility} is unavailable.` : null};
    }
    if (choice !== 'configured') return {issue: 'Choose a physical data file.'};
    return {preset: choice, name: catalog?.physical?.name || 'Configured physical data',
      issue: catalog?.physical?.available === false ? `${catalog.physical.name} is unavailable.` : null};
  }

  function requiredSource(node, role) {
    const input = sourceInput(node, role);
    if (input.issue) throw new Error(input.issue);
    return input;
  }

  function compositionSource(node) {
    const source = upstream(node, 'composition');
    return (source?.type === 'composition' && upstream(source, 'candidate')) || source;
  }

  function compositionRequest(node, preview) {
    const source = compositionSource(node);
    if (!source) throw new Error('Connect Composition.');
    if (source.type === 'optimizer') {
      const saved = current(source);
      const best = saved?.result.best;
      if (best) {
        const seed = saved.result.settings.processing;
        return {family: seed.family, composition_basis: seed.composition_basis, additions: best.additions,
          optimization_job: saved.job};
      }
      if (!saved && preview) return compositionRequest(source, true);
      throw new Error(saved ? 'The connected optimizer returned no usable candidate.' : 'Run the connected optimizer.');
    }
    const alloy = source.settings;
    return {family: alloy.base, composition_basis: alloy.basis, additions: alloyAdditions(alloy)};
  }

  function compositionElements(node, preview = true) {
    const {family, additions} = compositionRequest(node, preview);
    return [family, ...additions.map(row => row.element)].sort();
  }

  function binaryRequest(node, preview) {
    const components = compositionElements(node, preview);
    if (components.length !== 2) throw new Error('Connect a composition containing exactly two elements.');
    const source = upstream(node, 'assessment');
    if (!source) throw new Error('Connect a thermodynamic assessment.');
    const assessment = requiredSource(source, 'assessment');
    const databaseId = assessment.file?.id ?? getSourceCatalog()?.sources.find(row => row.family === assessment.preset)?.thermodynamic_sha256;
    if (!databaseId || (assessment.preset && !thermodynamicLibrary.snapshot.assessments.has(databaseId))) {
      throw new Error('Scan the Data library to index this assessment.');
    }
    const {temperatureMode, minimum, maximum, pressure, resolution} = node.settings;
    if (temperatureMode !== 'auto' && !(maximum > minimum)) throw new Error('Maximum temperature must exceed minimum temperature.');
    const [composition_points, temperature_points, boundary_steps] = resolution.split(',').map(Number);
    return {components, database_id: databaseId, temperature_mode: temperatureMode, temperature_min: minimum,
      temperature_max: maximum, pressure, composition_points, temperature_points, boundary_steps,
      uncertainty_note: 'Exploratory Alloy Studio binary section. Documented assessment coverage may be incomplete.'};
  }

  function processingRequest(node, preview) {
    const schedule = upstream(node, 'schedule')?.settings;
    const source = upstream(node, 'assessment');
    const composition = compositionRequest(node, preview);
    if (!source) throw new Error('Connect a thermodynamic assessment.');
    if (!schedule) throw new Error('Connect Processing Schedule.');
    const assessment = requiredSource(source, 'assessment');
    const {family, composition_basis, additions, optimization_job} = composition;
    if (assessment.preset && family !== assessment.preset) throw new Error('The composition base element must match the assessment family.');
    if (!/^[A-Z]{1,2}$/.test(family)) throw new Error('Choose a valid base element.');
    const issue = scheduleIssue(schedule);
    if (issue) throw new Error(issue);
    return {
      family, database_id: assessment.file?.id ?? null, composition_mode: 'fixed', composition_basis,
      additions, route: schedule.route,
      initial_temperature_k: schedule.initial,
      ...(schedule.route === 'arc_melting' ? {melt_temperature_k: schedule.melt, final_temperature_k: schedule.final} : {}),
      pressure_pa: schedule.pressure,
      ...(schedule.route === 'arc_melting' ? {cooling_points: schedule.points} : {}),
      ...(schedule.events.length ? {events: schedule.events} : {}),
      include_reference_properties: false, allow_screening_estimates: false, use_physical_density: false,
      ...(optimization_job ? {optimization_job} : {}),
    };
  }

  function jobInputs(node, preview = false) {
    if (node.type === 'equilibrium') return {...processingRequest(node, preview), source_only: true};
    if (node.type === 'binaryDiagram') return binaryRequest(node, preview);
    if (node.type === 'optimizer') {
      const {optimization_job, ...processing} = processingRequest(node, preview);
      const {minimum, maximum, points, refinement, objective, goal, target, fccMinimum} = node.settings;
      const element = node.settings.element.trim().toUpperCase();
      const phase = node.settings.phase.trim().toUpperCase();
      if (!processing.additions.some(row => row.element === element)) throw new Error('Choose an element in Seed Composition.');
      if (!(minimum > 0 && maximum > minimum && maximum + processing.additions.reduce(
        (sum, row) => sum + (row.element === element ? 0 : row.maximum), 0) < 100)) {
        throw new Error('Enter increasing positive bounds that leave a positive base balance.');
      }
      if (!Number.isInteger(points) || points < 3 || points > 41) throw new Error('Choose 3 to 41 initial samples.');
      if (!Number.isInteger(refinement) || refinement < 0 || refinement > 32) throw new Error('Choose 0 to 32 refinement samples.');
      if (objective === 'phase_fraction' && !/^[A-Z0-9_:+.-]{1,64}$/.test(phase)) throw new Error('Enter the CALPHAD phase model name.');
      if (!['maximize', 'minimize', 'target'].includes(goal) || !(target >= 0 && target <= 100)) {
        throw new Error('Choose a goal and a target from 0 to 100 mol%.');
      }
      const limit = fccMinimum.trim() ? Number(fccMinimum) : null;
      if (limit !== null && !(limit >= 0 && limit <= 100)) throw new Error('Choose an FCC limit from 0 to 100 mol%.');
      const file = upstream(node, 'physical');
      const physical = objective === 'density' && file && requiredSource(file, 'physical');
      return {processing, seed_optimization_job: optimization_job, element, minimum, maximum, points,
        refinement_points: refinement, objective, phase: objective === 'phase_fraction' ? phase : undefined,
        goal: objective === 'density' && goal === 'target' ? 'minimize' : goal, target_mole_percent: target,
        minimum_disordered_fcc_mole_percent: limit, physical_id: physical?.file?.id};
    }
    if (node.type === 'aluminumMechanical') {
      const model = upstream(node, 'microstructure');
      if (!model) throw new Error('Connect a processed or imported Microstructure.');
      if (!node.settings.parameters.trim()) throw new Error('Supply a mechanical calibration record.');
      const parameters = jsonObject(node.settings.parameters, 'mechanical calibration');
      const saved = current(model);
      return {parameters, ...(model.type === 'microstructureInput'
        ? {microstructure: saved?.result.microstructure ?? null} : {microstructure_job: saved?.job ?? null})};
    }
    const parent = upstream(node, 'phase');
    if (node.type === 'solidification') {
      if (!parent) throw new Error('Connect an aluminum equilibrium workflow with an arc melt.');
      const equilibrium = processingRequest(parent, preview);
      if (equilibrium.family !== 'AL' || equilibrium.route !== 'arc_melting') {
        throw new Error('Use an aluminum composition and an arc-melting schedule.');
      }
      return {equilibrium_job: current(parent)?.job ?? null, temperature_step_k: node.settings.temperatureStep};
    }
    if (node.type === 'opticalColors') {
      const assigned = upstream(node, 'assigned');
      if (Boolean(parent) === Boolean(assigned)) throw new Error('Connect one Phase Set or Final Phase Set.');
      const saved = current(parent ?? assigned);
      let measuredSpectra;
      if (node.settings.measuredSpectra.trim()) {
        try { measuredSpectra = JSON.parse(node.settings.measuredSpectra); } catch {}
        if (!Array.isArray(measuredSpectra)) throw new Error('Enter measured spectra as a JSON array.');
      }
      return {equilibrium_job: (assigned ? saved?.result.equilibrium_job : saved?.job) ?? null,
        ...(assigned ? {assignment_job: saved?.job ?? null} : {}),
        ...(node.settings.surface.trim() ? {surface: jsonObject(node.settings.surface, 'exposed area record')} : {}),
        ...(measuredSpectra ? {measured_spectra: measuredSpectra} : {}),
        ...(node.settings.firstPrinciples ? {first_principles: true, denser_mesh: node.settings.denserMesh} : {})};
    }
    if (node.type === 'precipitation') {
      if (!parent) throw new Error('Connect a starting Phase Set from Equilibrium Along Schedule.');
      const schedule = upstream(node, 'schedule')?.settings;
      if (!schedule) throw new Error('Connect a separate aging schedule.');
      const event = schedule.events[0];
      if (schedule.route !== 'heat_treatment' || schedule.events.length !== 1 || event?.kind !== 'anneal') {
        throw new Error('Use a heat-treatment schedule with one anneal for isothermal aging.');
      }
      const issue = scheduleIssue(schedule);
      if (issue) throw new Error(issue);
      const source = upstream(node, 'mobility');
      const input = source && requiredSource(source, 'mobility');
      const raw = node.settings.parameters.trim();
      if (!raw && compositionRequest(parent, preview).family === 'AL') {
        throw new Error('Supply an aluminum precipitation parameter record.');
      }
      const parameters = raw ? jsonObject(raw, 'precipitation parameters') : null;
      return {equilibrium_job: current(parent)?.job ?? null,
        aging: {temperature_k: event.temperature_k, duration_s: event.hold_s, pressure_pa: schedule.pressure},
        companion_id: input?.file?.id ?? null, companion_preset: input?.preset ?? null, parameters};
    }
    if (node.type === 'phaseAssignment') {
      if (!parent) throw new Error('Connect a Phase Set from equilibrium.');
      const saved = current(parent);
      const source = upstream(node, 'physical');
      const input = source && requiredSource(source, 'physical');
      const choices = {};
      for (const phase of saved?.result.phase_set?.phases || []) {
        const key = phase.instance_id;
        const material_id = node.settings.materialIds[key] || null;
        const manual = upstream(node, key);
        try {
          if (material_id && !materialId.test(material_id)) throw new Error('Enter a valid Materials Project ID.');
          const record = manual && phaseDataRequest(manual.settings);
          if (material_id || record) choices[key] = {material_id: material_id || record?.material_id || null, data: record?.data || null};
        } catch (error) { throw new Error(`${phase.label} · ${error.message}`); }
      }
      return {equilibrium_job: saved?.job ?? null, choices, include_reference_properties: node.settings.references,
        companion_id: input?.file?.id ?? null, companion_preset: input?.preset ?? null, use_physical_density: Boolean(source)};
    }
    if (!parent) throw new Error('Connect a Final Phase Set from Phase Assignment.');
    const equilibrium = upstream(parent, 'phase');
    if (!equilibrium) throw new Error('Connect a Phase Set to Phase Assignment.');
    const phaseSource = upstream(equilibrium, 'assessment');
    const role = node.type === 'density' ? 'physical' : 'mobility';
    const source = upstream(node, role);
    if (node.type === 'tracer' && !source) throw new Error('Connect Mobility Data or a Mobility File.');
    const input = source && requiredSource(source, role);
    if (role === 'mobility' && input?.preset && phaseSource?.settings.preset && input.preset !== phaseSource.settings.preset) {
      throw new Error('Use the assessment’s named mobility companion or connect an explicit mobility file.');
    }
    const saved = current(parent);
    const porosity = node.type === 'density' && node.settings.porosity.trim() ? Number(node.settings.porosity) : null;
    if (porosity !== null && (!(porosity >= 0 && porosity < 100) || !node.settings.porositySource.trim())) {
      throw new Error('Enter porosity from 0 to below 100 vol% and a source.');
    }
    return {equilibrium_job: saved?.result.equilibrium_job ?? null, assignment_job: saved?.job ?? null, operation: node.type,
      companion_id: input?.file?.id ?? null, companion_preset: input?.preset ?? null, use_physical_density: node.type === 'density',
      allow_parent_density: node.type === 'density' && node.settings.parentDensity,
      ...(porosity !== null ? {porosity_volume_fraction: porosity / 100, porosity_source: node.settings.porositySource} : {}),
      include_reference_properties: node.type === 'density' && node.settings.references};
  }

  function jsonObject(raw, label) {
    try {
      const value = JSON.parse(raw);
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {}
    throw new Error('Enter a valid JSON object for the ' + label + '.');
  }

  function calculationParent(node) {
    if (['equilibrium', 'optimizer', 'binaryDiagram'].includes(node.type)) {
      const source = compositionSource(node);
      return source?.type === 'optimizer' ? source : null;
    }
    return upstream(node, node.type === 'aluminumMechanical' ? 'microstructure' : 'phase') ??
      (node.type === 'opticalColors' ? upstream(node, 'assigned') : null);
  }

  function signature(node) {
    return JSON.stringify(jobInputs(node));
  }

  function inputIssue(node) {
    try {
      if (node.type === 'phaseData') phaseDataRequest(node.settings);
      else if (node.type === 'microstructureInput') {
        if (!readMicrostructure(node.settings.record)) return 'Choose a microstructure JSON file.';
      } else if (node.type === 'microstructureViewer') {
        const parent = upstream(node, 'microstructure');
        if (!parent) return 'Connect a Microstructure output.';
        return inputIssue(parent);
      }
      else {
        const parent = calculationParent(node);
        if (node.type === 'viewer' && !parent) return 'Connect a Final Phase Set from Phase Assignment.';
        if (node.type !== 'viewer') jobInputs(node, true);
        if (parent) return inputIssue(parent);
      }
      return null;
    } catch (error) { return error.message; }
  }

  function current(node) {
    if (node.type === 'microstructureInput') {
      const microstructure = readMicrostructure(node.settings.record);
      return microstructure && {result: {microstructure}};
    }
    const saved = results.get(node.id);
    if (!saved) return null;
    if (node.type === 'aluminumMechanical' && saved.result.provenance?.model !== 'fcc_aluminum_voce_v2') return null;
    if (node.type === 'equilibrium' && saved.result.phase_set?.phases.some(
      phase => phase.linked_disordered_phase && !phase.substitutional_disorder)) return null;
    try { return saved.key === signature(node) ? saved : null; }
    catch { return null; }
  }

  async function perform(node, force = false) {
    if (cancelled) return;
    const issue = inputIssue(node);
    if (issue) throw new Error(issue);
    const parent = calculationParent(node);
    if (parent && !current(parent)) await perform(parent);
    if (cancelled || (!force && current(node))) return;
    const input = jobInputs(node);
    const key = JSON.stringify(input);
    const path = node.type === 'equilibrium' ? '/api/workflow/equilibrium' :
      node.type === 'binaryDiagram' ? '/api/workflow/binary-diagram' :
      node.type === 'optimizer' ? '/api/workflow/optimization' :
      node.type === 'phaseAssignment' ? '/api/workflow/phase-assignment' :
      node.type === 'precipitation' ? '/api/workflow/precipitation' :
      node.type === 'solidification' ? '/api/workflow/solidification' :
      node.type === 'aluminumMechanical' ? '/api/workflow/aluminum-mechanical' :
      node.type === 'opticalColors' ? '/api/workflow/optical-colors' : '/api/workflow/branch';
    report(node, 'Submitting…');
    const job = await studioPost(path, input);
    activeJob = job.id;
    let previewRevision = 0;
    try {
      if (cancelled) await studioApi(`/api/jobs/${activeJob}`, {method: 'DELETE'});
      while (true) {
        const status = await studioApi(`/api/jobs/${activeJob}`);
        if (status.state === 'cancelled') {
          cancelled = true;
          report(node, 'Canceled');
          return;
        }
        if (status.state === 'failed') throw new Error(status.error || 'Calculation failed.');
        if (status.state === 'completed') {
          const result = await studioApi(`/api/jobs/${activeJob}/result`);
          results.set(node.id, {job: activeJob, key, result});
          optimizationPreviews.delete(node.id);
          changed();
          let message = 'Complete';
          if (node.type === 'binaryDiagram') {
            void thermodynamicLibrary.refresh().catch(() => {});
            message = 'Diagram saved to Data';
          }
          if (node.type === 'optimizer') {
            message = {completed: 'Search complete', partial: 'Search complete · some candidates unavailable',
              unavailable: 'No usable candidate'}[result.state];
          } else if (node.type === 'phaseAssignment') {
            const unresolved = result.phase_set.phases.filter(phase => !phase.reference && phase.phase_data?.state !== 'applicable');
            if (unresolved.length) message = `Complete · ${unresolved.length} phases need reference data`;
          } else if (node.type === 'density' && result.properties?.density?.state !== 'estimated') {
            message = 'Complete · phase volume data missing';
          } else if (node.type === 'tracer' && result.kawin?.state === 'unavailable') {
            message = 'Complete · tracer data unavailable';
          }
          report(node, message, 100);
          return;
        }
        if (node.type === 'optimizer' && status.preview_revision > previewRevision) {
          try {
            optimizationPreviews.set(node.id, await studioApi(`/api/jobs/${activeJob}/preview`));
            previewRevision = status.preview_revision;
          } catch { /* The next poll can recover an interrupted preview read. */ }
        }
        report(node, status.message || 'Preparing calculation…', status.percent);
        await new Promise(resolve => setTimeout(resolve, 320));
      }
    } finally {
      optimizationPreviews.delete(node.id);
      activeJob = null;
    }
  }

  return {
    results, current, upstream, inputIssue, sourceInput, compositionElements, optimizationPreviews,
    async run(targets, force) {
      cancelled = false;
      for (const node of targets) {
        if (cancelled) break;
        try { await perform(node, force); }
        catch (error) { report(node, error.message, undefined, true); }
      }
    },
    async cancel() {
      cancelled = true;
      if (activeJob) await studioApi(`/api/jobs/${activeJob}`, {method: 'DELETE'});
    },
    async restore(entries) {
      for (const [id, saved] of entries) {
        if (!nodeById(id) || typeof saved?.job !== 'string' || typeof saved.key !== 'string' ||
            !/^[a-f0-9-]{36}$/.test(saved.job)) continue;
        try {
          const result = await studioApi(`/api/jobs/${saved.job}/result`);
          results.set(id, {...saved, result});
        } catch {
          // Graphs remain editable when an earlier run was removed from disk.
        }
      }
    },
  };
}
