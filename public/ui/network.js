// The view built for the first work: two road networks side by side, showing where the traffic moved
// and which roads are congested.
// Every number in the picture comes from the outputs of this run (x_old, c_old, T_old, x_new, c_new, T_new).
// The view itself does no scientific computation.
import { h, svg } from './dom.js';
import { fmtNum } from '../core/model.js';

const NODES = { A: [44, 110], C: [160, 40], D: [160, 180], B: [276, 110] };
const NEED = ['x_old', 'c_old', 'T_old', 'x_new', 'c_new', 'T_new'];

export function canRenderNetwork(result) {
  return !!result && result.status === 'ok' && typeof result.inputs?.N === 'number' && NEED.every((n) => typeof result.outputs[n] === 'number');
}

function edge(from, to, { flow, time, kind, maxFlow, pending, labelSide }) {
  const [x1, y1] = NODES[from];
  const [x2, y2] = NODES[to];
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const r = 19;
  const sx = x1 + ux * r;
  const sy = y1 + uy * r;
  const used = flow > 0;
  const width = used ? 3 + 9 * Math.min(1, flow / maxFlow) : 2;
  const headLength = Math.max(8, width * 1.25);
  const headHalf = Math.max(5, width * 0.95);
  const ex = x2 - ux * (r + headLength);
  const ey = y2 - uy * (r + headLength);
  let color = '#b9c0c9';
  if (pending) color = '#8b93a1';
  else if (used && kind === 'jam') color = `hsl(${Math.round(42 - 42 * Math.min(1, time / 40))} 82% 46%)`;
  else if (used && kind === 'fixed') color = '#4a6fa5';
  else if (used && kind === 'shortcut') color = '#7a3fb0';
  const mx = (sx + ex) / 2 + labelSide[0];
  const my = (sy + ey) / 2 + labelSide[1];
  const head = svg('polygon', {
    points: `${x2 - ux * r},${y2 - uy * r} ${ex - uy * headHalf},${ey + ux * headHalf} ${ex + uy * headHalf},${ey - ux * headHalf}`,
    fill: color,
  });
  const text = pending
    ? [svg('tspan', { x: mx, dy: 0 }, 'shortcut'), svg('tspan', { x: mx, dy: 13 }, 'not open')]
    : [
      svg('tspan', { x: mx, dy: 0, 'font-weight': used ? 700 : 400 }, `${fmtNum(flow)} cars`),
      svg('tspan', { x: mx, dy: 13 }, used ? `${fmtNum(time)} min` : 'unused'),
    ];
  return svg('g', { class: `edge ${kind}${used ? ' used' : ''}` },
    svg('line', {
      x1: sx, y1: sy, x2: ex, y2: ey, stroke: color, 'stroke-width': width, 'stroke-linecap': 'butt',
      'stroke-dasharray': pending || !used ? '5 5' : null,
    }),
    head,
    svg('text', { x: mx, y: my, 'text-anchor': 'middle', class: 'edge-label', fill: used || pending ? '#1f2933' : '#7b8794' }, text),
  );
}

function node(name, caption) {
  const [x, y] = NODES[name];
  return svg('g', { class: 'node' },
    svg('circle', { cx: x, cy: y, r: 17, fill: '#fffdf7', stroke: '#1f2933', 'stroke-width': 1.6 }),
    svg('text', { x, y: y + 5, 'text-anchor': 'middle', class: 'node-name' }, name),
    caption ? svg('text', { x, y: y + 34, 'text-anchor': 'middle', class: 'node-caption' }, caption) : null,
  );
}

function panel({ title, total, edges, describe, testid }) {
  return h('figure', { class: 'net-panel', 'data-testid': testid },
    h('figcaption', { class: 'net-title' }, title),
    svg('svg', { viewBox: '0 0 320 226', role: 'img', 'aria-label': describe },
      svg('title', null, describe),
      edges,
      node('A', 'start'), node('C'), node('D'), node('B', 'end'),
    ),
    h('p', { class: 'net-total' }, 'Travel time per driver ', h('strong', null, total)),
    h('p', { class: 'net-desc' }, describe),
  );
}

export function renderNetwork(spec, result, { reveal }) {
  if (!canRenderNetwork(result)) return null;
  const o = result.outputs;
  const N = result.inputs.N;
  const maxFlow = spec.parameters.find((p) => p.name === 'N')?.max ?? N;
  const lower = N - o.x_old;
  const side = { AC: [-38, -14], CB: [38, -14], AD: [-38, 22], DB: [38, 22], CD: [34, -2] };

  const before = panel({
    testid: 'net-before',
    title: 'Shortcut closed',
    total: `${fmtNum(o.T_old)} min`,
    describe: `${fmtNum(N)} cars split evenly over the two routes: ${fmtNum(o.x_old)} on the upper route A→C→B and ${fmtNum(lower)} on the lower route A→D→B. Each congestible road takes ${fmtNum(o.c_old)} min and each fixed road 45 min.`,
    edges: [
      edge('A', 'C', { flow: o.x_old, time: o.c_old, kind: 'jam', maxFlow, labelSide: side.AC }),
      edge('C', 'B', { flow: o.x_old, time: 45, kind: 'fixed', maxFlow, labelSide: side.CB }),
      edge('A', 'D', { flow: lower, time: 45, kind: 'fixed', maxFlow, labelSide: side.AD }),
      edge('D', 'B', { flow: lower, time: o.c_old, kind: 'jam', maxFlow, labelSide: side.DB }),
      edge('C', 'D', { flow: 0, time: 0, kind: 'shortcut', maxFlow, pending: true, labelSide: side.CD }),
    ],
  });

  if (!reveal) {
    return h('div', { class: 'net-pair' }, before,
      h('figure', { class: 'net-panel net-unknown', 'data-testid': 'net-after-hidden' },
        h('figcaption', { class: 'net-title' }, 'After the shortcut opens'),
        h('p', { class: 'net-question' }, '?'),
        h('p', { class: 'net-desc' }, 'Guess first, or just try it. As soon as the shortcut C→D opens, every driver picks again the route that is fastest for them.'),
      ));
  }

  const rest = N - o.x_new;
  const after = panel({
    testid: 'net-after',
    title: 'Shortcut C→D open',
    total: `${fmtNum(o.T_new)} min`,
    describe: `All ${fmtNum(o.x_new)} cars now drive A→C→D→B: A→C and D→B take ${fmtNum(o.c_new)} min each, and the shortcut 0 min. The congestion is on A→C and D→B.`,
    edges: [
      edge('A', 'C', { flow: o.x_new, time: o.c_new, kind: 'jam', maxFlow, labelSide: side.AC }),
      edge('C', 'B', { flow: rest, time: 45, kind: 'fixed', maxFlow, labelSide: side.CB }),
      edge('A', 'D', { flow: rest, time: 45, kind: 'fixed', maxFlow, labelSide: side.AD }),
      edge('D', 'B', { flow: o.x_new, time: o.c_new, kind: 'jam', maxFlow, labelSide: side.DB }),
      edge('C', 'D', { flow: o.x_new, time: 0, kind: 'shortcut', maxFlow, labelSide: side.CD }),
    ],
  });
  return h('div', { class: 'net-pair' }, before, after);
}
