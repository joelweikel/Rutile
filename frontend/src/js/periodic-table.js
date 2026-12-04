import {elementSymbol} from './thermodynamic-library.js';

const fewRelationships = [22, 57, 145];
const manyRelationships = [174, 222, 255];

const rows = [
  'H . . . . . . . . . . . . . . . . HE',
  'LI BE . . . . . . . . . . B C N O F NE',
  'NA MG . . . . . . . . . . AL SI P S CL AR',
  'K CA SC TI V CR MN FE CO NI CU ZN GA GE AS SE BR KR',
  'RB SR Y ZR NB MO TC RU RH PD AG CD IN SN SB TE I XE',
  'CS BA LA HF TA W RE OS IR PT AU HG TL PB BI PO AT RN',
  'FR RA AC RF DB SG BH HS MT DS RG CN NH FL MC LV TS OG',
  '. . . CE PR ND PM SM EU GD TB DY HO ER TM YB LU',
  '. . . TH PA U NP PU AM CM BK CF ES FM MD NO LR',
];

const elements = rows.flatMap((row, y) => row.split(' ').flatMap((symbol, x) =>
  symbol === '.' ? [] : [{symbol, x: x + 1, y: y + 1}]));
export const elementOptions = elements.map(({symbol}) => symbol).sort().map(symbol => [symbol, elementSymbol(symbol)]);

export function periodicTable(root, select) {
  const buttons = new Map();
  let active;
  for (const element of elements) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = elementSymbol(element.symbol);
    button.dataset.element = element.symbol;
    button.style.gridArea = `${element.y} / ${element.x}`;
    button.tabIndex = -1;
    if (element.y >= 8) button.classList.add('data-f-element');
    buttons.set(element.symbol, button);
    root.append(button);
  }

  function focus(symbol) {
    if (active) buttons.get(active).tabIndex = -1;
    active = symbol;
    buttons.get(symbol).tabIndex = 0;
  }

  focus(elements[0].symbol);
  root.addEventListener('focusin', event => {
    if (event.target.dataset.element) focus(event.target.dataset.element);
  });
  root.addEventListener('click', event => {
    if (event.target.dataset.element) select(event.target.dataset.element);
  });
  root.addEventListener('keydown', event => {
    const direction = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
    if (!direction || !event.target.dataset.element) return;
    event.preventDefault();
    const current = elements.find(element => element.symbol === active), [dx, dy] = direction;
    const next = elements.filter(element => dx
      ? element.y === current.y && (element.x - current.x) * dx > 0
      : (element.y - current.y) * dy > 0).sort((a, b) => dx
      ? (a.x - b.x) * dx
      : Math.abs(a.x - current.x) - Math.abs(b.x - current.x) || (a.y - b.y) * dy)[0];
    if (next) buttons.get(next.symbol).focus();
  });

  return (counts, selected) => {
    const maximum = Math.max(1, ...[...counts].filter(([symbol]) => !selected.has(symbol) && buttons.has(symbol)).map(([, count]) => count));
    for (const [symbol, button] of buttons) {
      const count = counts.get(symbol) || 0;
      const intensity = maximum > 1 && count > 0 ? Math.log(Math.min(count, maximum)) / Math.log(maximum) : 0;
      const rgb = fewRelationships.map((dark, index) => Math.round(dark + (manyRelationships[index] - dark) * intensity));
      button.style.backgroundColor = count ? `rgb(${rgb.join(', ')})` : '#000';
      const [r, g, b] = rgb.map(value => ((value / 255 + .055) / 1.055) ** 2.4);
      const luminance = .2126 * r + .7152 * g + .0722 * b;
      button.style.color = !count || luminance <= .18 ? '#fff' : '#000';
      button.dataset.count = count;
      button.setAttribute('aria-pressed', String(selected.has(symbol)));
      const description = `${elementSymbol(symbol)} · ${count} ${count === 1 ? 'relationship' : 'relationships'}`;
      button.setAttribute('aria-label', description);
      button.title = description;
    }
  };
}
