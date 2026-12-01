const $ = id => document.getElementById(id);
const stress = value => Number.isFinite(value) ? `${value.toFixed(1)} MPa` : 'Unavailable';

export function initFccStrength(api) {
  const form = $('fcc-form'), record = $('fcc-record'), output = $('fcc-result'), status = $('fcc-status');
  let result;
  function busy(value) {
    for (const control of form.elements) control.disabled = value;
  }
  record.addEventListener('input', () => { output.hidden = true; status.textContent = ''; });
  $('fcc-example').addEventListener('click', async () => {
    busy(true);
    try {
      const reference = await api('/api/mechanical/fcc-strength/' + $('fcc-benchmark').value);
      record.value = JSON.stringify(reference, null, 2);
      output.hidden = true;
      status.textContent = 'Loaded ' + $('fcc-benchmark').selectedOptions[0].textContent + '.';
    } catch (error) { status.textContent = error.message; }
    finally { busy(false); }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    output.hidden = true;
    busy(true);
    try {
      const input = JSON.parse(record.value);
      result = await api('/api/mechanical/fcc-strength', {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(input)});
      $('fcc-condition').textContent = `${result.inputs.material_condition} · ${result.inputs.temperature_k} K · ${result.inputs.strain_rate_s} s⁻¹`;
      $('fcc-crss').textContent = stress(result.crss_mpa);
      $('fcc-increment').textContent = stress(result.solid_solution_increment_mpa);
      const comparison = result.reference_comparison, benchmark = $('fcc-comparison');
      benchmark.hidden = !comparison;
      if (comparison) {
        const link = document.createElement('a');
        link.href = comparison.source;
        link.textContent = 'Experimental source';
        const spread = comparison.reported_spread_mpa ? ` ± ${comparison.reported_spread_mpa}` : '';
        benchmark.replaceChildren(`${comparison.quantity} measured ${comparison.measured_mpa}${spread} MPa. ${comparison.condition} `, link);
      }
      $('fcc-gaps').replaceChildren(...result.gaps.map(gap => {
        const li = document.createElement('li');
        li.textContent = gap.message;
        return li;
      }));
      const source = document.createElement('a');
      source.href = result.model.reference;
      source.textContent = 'Yin et al., equations 2–3';
      $('fcc-method').replaceChildren(source, ...Object.entries(result.sources).map(([name, evidence]) => {
        const p = document.createElement('p');
        p.textContent = `${name.replaceAll('_', ' ')} (${evidence.kind}) · ${evidence.reference}`;
        return p;
      }));
      output.hidden = false;
      status.textContent = result.crss_mpa == null ? 'Outside model coverage.' : 'Calculation complete.';
      if ($('mechanical-mode').value === 'fcc' && !$('screen-mechanical').hidden) $('fcc-heading').focus();
    } catch (error) { status.textContent = error instanceof SyntaxError ? 'Enter a valid JSON parameter record.' : error.message; }
    finally { busy(false); }
  });
  $('fcc-export').addEventListener('click', () => {
    if (!result) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2)], {type: 'application/json'}));
    link.download = 'rutile-fcc-strength.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
}
