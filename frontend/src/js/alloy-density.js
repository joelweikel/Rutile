export function elementalDensityData(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('Enter a valid elemental density data record.'); }
  if (typeof data?.source !== 'string' || !data.source.trim() || typeof data.condition !== 'string' ||
      !data.condition.trim() || !data.elements || Array.isArray(data.elements) || typeof data.elements !== 'object') {
    throw new Error('Supply the data source, reference condition, and elemental densities in g/cm³.');
  }
  return data;
}

export function elementalDensity({family, composition_basis, additions, data, porosity, porositySource}) {
  const balance = 100 - additions.reduce((total, row) => total + row.maximum, 0);
  const fractions = [[family, balance], ...additions.map(row => [row.element, row.maximum])];
  let mass = 0, volume = 0;
  for (const [element, percent] of fractions) {
    const record = data.elements[element];
    if (!Number.isFinite(record?.density_g_cm3) || record.density_g_cm3 <= 0) {
      throw new Error('Supply positive density data for ' + element + '.');
    }
    if (composition_basis === 'atomic' && (!Number.isFinite(record.molar_mass_g_mol) || record.molar_mass_g_mol <= 0)) {
      throw new Error('Supply a positive molar mass for ' + element + ' to use at%.');
    }
    const weight = percent / 100 * (composition_basis === 'mass' ? 1 : record.molar_mass_g_mol);
    mass += weight;
    volume += weight / record.density_g_cm3;
  }
  const density = mass / volume;
  return {kind: 'elemental-density', properties: {
    density: {state: 'estimated', value_g_cm3: density, source: data.source},
    assumptions: ['Additive pure-element specific volumes at ' + data.condition + '. Excess volume and phase-specific effects are unresolved.'],
    ...(porosity === null ? {} : {bulk_density: {
      state: 'estimated', value_g_cm3: (1 - porosity) * density,
      porosity_volume_fraction: porosity, porosity_source: porositySource,
    }}),
  }};
}
