import {renderPhaseDiagramImage} from './phase-plot.js';
import {maximumParticleRadius, renderMicrostructureCanvas} from './alloy-microstructure.js';
import {schedulePoints} from './processing-events.js';
import {wireCurve} from './alloy-layout.js';

export function restoreImage(value) {
  if (value?.kind !== 'image' || typeof value.src !== 'string' || value.src.length > 300_000 ||
      !/^data:image\/(?:png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value.src) ||
      ![value.width, value.height].every(size => Number.isInteger(size) && size > 0 && size <= 1600)) return null;
  return {kind: 'image', src: value.src, width: value.width, height: value.height};
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function imageRecord(canvas, quality = .87) {
  return restoreImage({kind: 'image', src: canvas.toDataURL('image/webp', quality), width: canvas.width, height: canvas.height});
}

export function diagramImage(result) {
  const canvas = makeCanvas(640, 480);
  renderPhaseDiagramImage(result, canvas);
  return imageRecord(canvas);
}

export function microstructureImage(value, appearance, grainBoundaries) {
  const size = {width: 500, height: 300};
  const canvas = makeCanvas(size.width, size.height);
  renderMicrostructureCanvas(canvas, value, value.samples.at(-1), maximumParticleRadius(value),
    String, appearance, grainBoundaries, size);
  return imageRecord(canvas);
}

export function textImage({text, size, color, background, alignment}) {
  const canvas = makeCanvas(500, 300), ctx = canvas.getContext('2d');
  const padding = 24, lineHeight = size * 1.2;
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = '600 ' + size + 'px system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = alignment;
  ctx.textBaseline = 'top';
  const width = canvas.width - 2 * padding;
  const x = {left: padding, center: canvas.width / 2, right: canvas.width - padding}[alignment];
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  const fit = Math.min(1, (canvas.height - 2 * padding) / (lines.length * lineHeight));
  ctx.font = '600 ' + size * fit + 'px system-ui, sans-serif';
  let y = (canvas.height - lines.length * lineHeight * fit) / 2;
  for (const line of lines) {
    ctx.fillText(line, x, y, width);
    y += lineHeight * fit;
  }
  return imageRecord(canvas);
}

const pinColors = {
  composition: '#f4c984', schedule: '#f4c984', assessment: '#87b2ff', mobility: '#65bde6',
  physical: '#99d8eb', 'phase-set': '#c1a9e8', 'final-phase-set': '#aa88da', 'phase-record': '#b497f1',
  microstructure: '#f3a1bc', 'phase-colors': '#8edce3', image: '#e1a3f2', solidification: '#c1a9e8',
};
const pinColor = type => pinColors[type] || '#94e0a5';
const groupHues = {input: 220, source: 220, model: 177, property: 144, viewer: 258};
const nodeFont = 'system-ui, sans-serif';

function thumbnailLayout(graph, operations) {
  const cards = new Map();
  for (const node of graph.nodes) {
    const operation = operations[node.type];
    const file = node.type.endsWith('File') || node.type === 'phaseData';
    const schedule = node.type === 'schedule' ? schedulePoints(node.settings).map(point => point.temperature) : null;
    const composition = node.type === 'composition' ? [
      node.settings.base, ...node.settings.additions.map(({element, amount}) => [amount, element].filter(Boolean).join(' ')),
      node.settings.basis === 'mass' ? 'wt%' : 'at%',
    ].filter(Boolean).join(' · ') : '';
    const inputs = {...operation.inputs};
    if (node.type === 'phaseAssignment') {
      for (const [from, , to, input] of graph.edges) {
        if (to === node.id && input.startsWith('record_')) {
          inputs[input] = {type: 'phase-record', label: graph.nodes.find(peer => peer.id === from)?.settings.name || 'Phase Data'};
        }
      }
    }
    const width = file ? 208 : schedule ? 490 : 224;
    const firstPin = node.y + (composition ? 83 : 55);
    const pins = (ports, output) => Object.entries(ports || {}).map(([key, port], i) => ({
      ...port, key, output, x: node.x + (output ? width : 0),
      y: file ? node.y + 18 : schedule ? node.y + 112 + i * 23 :
        firstPin + (i + (output ? Object.keys(inputs).length : 0)) * 22,
    }));
    const ports = [...pins(inputs, false), ...pins(operation.outputs, true)];
    const height = file ? 36 : schedule ? 229 : Math.max(node.y + 59, firstPin, ...ports.map(port => port.y + 15)) - node.y;
    const subtitle = node.settings.file?.name || (node.settings.preset === 'configured' ? 'Configured physical data' : node.settings.preset);
    cards.set(node.id, {x: node.x, y: node.y, width, height, ports, file, schedule, composition,
      title: node.label || (file && subtitle ? subtitle : operation.title), hue: groupHues[operation.group]});
  }
  return cards;
}

function drawThermalPreview(ctx, {x, y, width, schedule}) {
  const left = x + 18, top = y + 55, chartWidth = width - 138, height = 155;
  ctx.fillStyle = '#090e18';
  ctx.fillRect(left, top, chartWidth, height);
  ctx.strokeStyle = '#a0c6f132';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const line = top + i * height / 4;
    ctx.beginPath();
    ctx.moveTo(left, line);
    ctx.lineTo(left + chartWidth, line);
    ctx.stroke();
  }
  const values = schedule.filter(Number.isFinite);
  const maximum = Math.max(100, ...values);
  const points = values.map((value, step) => [left + 16 + (chartWidth - 32) * step / Math.max(1, values.length - 1),
    top + height - 12 - (height - 24) * value / maximum]);
  ctx.strokeStyle = '#ffcf8b';
  ctx.fillStyle = '#ffe4b2';
  ctx.lineWidth = 3;
  ctx.beginPath();
  points.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py));
  ctx.stroke();
  for (const [px, py] of points) {
    ctx.beginPath();
    ctx.arc(px, py, 4, 0, 2 * Math.PI);
    ctx.fill();
  }
}

function drawThumbnailNode(ctx, card, connected) {
  const {x, y, width, height, ports, file, schedule, composition, title, hue} = card;
  const frame = new Path2D();
  frame.roundRect(x, y, width, height, file ? 18 : 12);
  const body = ctx.createLinearGradient(0, y, 0, y + height);
  body.addColorStop(0, '#303d50');
  body.addColorStop(.58, '#121b2a');
  body.addColorStop(1, '#1c2637');
  ctx.fillStyle = body;
  ctx.shadowColor = '#030711bc';
  ctx.shadowBlur = 13;
  ctx.fill(frame);
  ctx.shadowBlur = 0;
  ctx.save();
  ctx.clip(frame);
  const header = ctx.createLinearGradient(x, y, x + width * .42, y + 39);
  header.addColorStop(0, file ? '#6584ab65' : `hsl(${hue} 62% 48%)`);
  header.addColorStop(.57, file ? '#283a5230' : `hsl(${hue} 42% 31%)`);
  header.addColorStop(1, file ? '#739cca46' : `hsl(${hue} 44% 20%)`);
  ctx.fillStyle = header;
  ctx.fillRect(x, y, width, file ? height : 35);
  ctx.fillStyle = '#e3f0ff';
  ctx.font = '650 15px ' + nodeFont;
  ctx.fillText(title, x + 11, y + (file ? 23 : 24), width - 24);
  if (composition) {
    ctx.fillStyle = '#f4cc91';
    ctx.font = '550 13px ' + nodeFont;
    ctx.fillText(composition, x + 11, y + 60, width - 22);
  }
  if (schedule) drawThermalPreview(ctx, card);
  ctx.restore();
  ctx.strokeStyle = file ? pinColor(ports[0]?.type) : '#afcff469';
  ctx.lineWidth = 1.4;
  ctx.stroke(frame);

  ctx.font = '500 12px ' + nodeFont;
  for (const port of ports) {
    ctx.textAlign = port.output ? 'right' : 'left';
    ctx.fillStyle = '#d3e3f8';
    if (!file) ctx.fillText(port.label, port.x + (port.output ? -10 : 10), port.y + 4, schedule ? 98 : width - 20);
    const color = pinColor(port.type);
    ctx.beginPath();
    ctx.arc(port.x, port.y, 4.5, 0, 2 * Math.PI);
    ctx.fillStyle = connected.has(port) ? color : '#101620';
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 5;
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
  ctx.textAlign = 'left';
}

export function graphThumbnail(graph, operations) {
  if (graph.icon) return graph.icon;
  const canvas = makeCanvas(900, 540), ctx = canvas.getContext('2d');
  const background = ctx.createRadialGradient(270, 95, 10, 330, 200, 630);
  background.addColorStop(0, '#2d4564');
  background.addColorStop(.55, '#141f31');
  background.addColorStop(1, '#0a101d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#b5d4ff2d';
  for (let y = 12; y < canvas.height; y += 18) {
    for (let x = 12; x < canvas.width; x += 18) ctx.fillRect(x, y, 1.7, 1.7);
  }
  if (!graph.nodes.length) return imageRecord(canvas);

  const cards = thumbnailLayout(graph, operations);
  const extents = [...cards.values(), ...graph.edges.flatMap(edge => edge[4] || [])];
  const left = Math.min(...extents.map(item => item.x));
  const right = Math.max(...extents.map(item => item.x + (item.width || 0)));
  const top = Math.min(...extents.map(item => item.y));
  const bottom = Math.max(...extents.map(item => item.y + (item.height || 0)));
  const scale = Math.min(1.35, 818 / (right - left), 458 / (bottom - top));
  ctx.translate((canvas.width - (right + left) * scale) / 2, (canvas.height - (bottom + top) * scale) / 2);
  ctx.scale(scale, scale);

  const connected = new Set();
  for (const [from, output, to, input, route = []] of graph.edges) {
    const start = cards.get(from)?.ports.find(port => port.output && port.key === output);
    const end = cards.get(to)?.ports.find(port => !port.output && port.key === input);
    if (!start || !end) continue;
    connected.add(start);
    connected.add(end);
    const color = pinColor(start.type), points = [start, ...route, end];
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], bend = wireCurve(a, b);
      ctx.bezierCurveTo(a.x + bend, a.y, b.x - bend, b.y, b.x, b.y);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2.2, 1.5 / scale);
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = color;
    for (const point of route) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 4.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  for (const card of cards.values()) drawThumbnailNode(ctx, card, connected);
  return imageRecord(canvas) ?? imageRecord(canvas, .68);
}
