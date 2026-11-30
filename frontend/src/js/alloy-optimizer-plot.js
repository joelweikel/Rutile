const tick = value => Number(value.toPrecision(6)).toString();

export function optimizationValue(row, settings) {
  const value = row.objective_value ?? row.phase_mole_fraction;
  return Number.isFinite(value) ? value * (settings.objective === 'density' ? 1 : 100) : null;
}

export function optimizationUnit(settings) {
  return settings.objective === 'density' ? 'g/cm³' : 'mol%';
}

export function renderOptimizationPlot(svg, data, {elapsed = false, thermal = false} = {}) {
  const {settings, candidates = [], density_schedule: schedule = [], best, best_amount_percent: liveBest,
    active_amount_percent: active, region_percent: region, sampling_stage: stage} = data;
  const density = settings.objective === 'density';
  const unit = optimizationUnit(settings);
  const compositionUnit = (settings.processing?.composition_basis ?? settings.basis) === 'atomic' ? 'at%' : 'wt%';
  const width = Math.max(250, svg.clientWidth || 375);
  const height = Math.max(175, svg.clientHeight || 218);
  const left = 52, right = width - 20, top = 25, bottom = height - 48;
  const caption = density ? 'Density' : 'Phase fraction';
  const xLabel = elapsed ? 'Search elapsed (s)' : thermal ? 'Equilibrium step' : `${settings.element} (${compositionUnit})`;
  const plots = thermal ? schedule.map((step, index) => ({row: {...step, amount_percent: index + 1},
    value: step.density.value_g_cm3})) : candidates.map(row => ({row, value: optimizationValue(row, settings)}));
  let points = plots;
  if (elapsed) {
    let lowest = Infinity;
    points = plots.filter(({row, value}) => {
      if (value === null || row.feasible === false || !Number.isFinite(row.elapsed_seconds) || value >= lowest) return false;
      lowest = value;
      return true;
    });
  }
  const values = points.map(point => point.value).filter(Number.isFinite);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const pad = Math.max((max - min) * .12, density ? .00001 : .001);
  const floor = min === max ? Math.max(0, min - 5 * pad) : Math.max(0, min - pad);
  const ceil = max + (min === max ? 5 : 1) * pad;
  const xMin = elapsed ? 0 : thermal ? 1 : settings.minimum;
  const xMax = elapsed ? Math.max(1, ...candidates.map(row => row.elapsed_seconds || 0)) :
    thermal ? Math.max(2, schedule.length) : settings.maximum;
  const x = value => left + (right - left) * (value - xMin) / (xMax - xMin || 1);
  const y = value => bottom - (bottom - top) * (value - floor) / (ceil - floor);
  const bestAmount = thermal ? null : best?.amount_percent ?? liveBest;
  const hasRegion = !elapsed && !thermal && Array.isArray(region) && region.every(Number.isFinite);
  const sequence = elapsed ? points.map(({row, value}, i) => i
    ? `H${x(row.elapsed_seconds)}V${y(value)}` : `M${x(row.elapsed_seconds)} ${y(value)}`).join('') : '';
  const yTicks = Array.from({length: 4}, (_, i) => floor + (ceil - floor) * i / 3);
  const xTicks = thermal ? points.filter((_, i) => i % Math.ceil(points.length / 6) === 0 || i === points.length - 1)
    .map(({row}) => row.amount_percent) : Array.from({length: 5}, (_, i) => xMin + (xMax - xMin) * i / 4);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.innerHTML = `<title>${elapsed ? 'Lowest feasible density over search time' :
    thermal ? 'Winner density by equilibrium step' : `${caption} by composition`}</title>
    <text x="8" y="14">${caption} (${unit})</text>
    ${hasRegion ? `<rect class="optimizer-region" data-working-region x="${x(region[0])}" y="${top}"
      width="${x(region[1]) - x(region[0])}" height="${bottom - top}"/>` : ''}
    ${yTicks.map(value => `<path class="thermal-grid" d="M${left} ${y(value)}H${right}"/>
      <text x="${left - 6}" y="${y(value) + 4}" text-anchor="end">${values.length ? tick(value) : ''}</text>`).join('')}
    ${hasRegion && Number.isFinite(active) ? `<path class="optimizer-active" d="M${x(active)} ${top}V${bottom}"/>
      <text x="${right}" y="14" text-anchor="end">${stage === 'refinement' ? 'Refining' : 'Initial samples'}</text>` : ''}
    ${xTicks.map(value => `<text x="${x(value)}" y="${bottom + 21}" text-anchor="middle">${tick(value)}</text>`).join('')}
    <text x="${(left + right) / 2}" y="${height - 8}" text-anchor="middle">${xLabel}</text>
    ${elapsed && sequence ? `<path class="optimizer-history-line" d="${sequence}H${x(xMax)}"/>` : ''}
    ${points.map(({row, value}) => {
      const cx = x(elapsed ? row.elapsed_seconds : row.amount_percent);
      const missing = value === null;
      const cy = missing ? bottom - 1 : y(value);
      const rejected = row.feasible === false;
      const condition = thermal ? `Step ${row.amount_percent} · ${tick(row.temperature_k)} K` :
        `${tick(row.amount_percent)} ${compositionUnit}`;
      const label = `${condition} · ${missing ? 'Unavailable' : `${tick(value)} ${unit}`}${rejected ? ' · Below FCC limit' : ''}`;
      if (missing) return `<path data-sample class="optimizer-gap${rejected ? ' optimizer-rejected' : ''}" d="M${cx - 3} ${cy - 3}l6 6m0 -6l-6 6"><title>${label}</title></path>`;
      const winner = row.amount_percent === bestAmount;
      return `<circle data-sample class="optimizer-point${winner ? ' optimizer-best' : ''}${rejected ? ' optimizer-rejected' : ''}"
        cx="${cx}" cy="${cy}" r="${winner ? 5 : 3.2}"><title>${label}</title></circle>`;
    }).join('')}
    ${!points.length ? `<text x="${(left + right) / 2}" y="${(top + bottom) / 2}" text-anchor="middle">${elapsed ? 'No feasible density yet' : 'Awaiting samples'}</text>` : ''}`;
}
