// 首例专用视图：两张路网并排，标出车流改走的路径和拥堵路段。
// 图上每个数字都取自本次运行的输出（x旧、c旧、T旧、x新、c新、T新），视图自己不做科学计算。
import { h, svg } from './dom.js';
import { fmtNum } from '../core/model.js';

const NODES = { A: [44, 110], C: [160, 40], D: [160, 180], B: [276, 110] };
const NEED = ['x旧', 'c旧', 'T旧', 'x新', 'c新', 'T新'];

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
  const ex = x2 - ux * (r + 7);
  const ey = y2 - uy * (r + 7);
  const used = flow > 0;
  const width = used ? 3 + 9 * Math.min(1, flow / maxFlow) : 2;
  let color = '#b9c0c9';
  if (pending) color = '#8b93a1';
  else if (used && kind === 'jam') color = `hsl(${Math.round(42 - 42 * Math.min(1, time / 40))} 82% 46%)`;
  else if (used && kind === 'fixed') color = '#4a6fa5';
  else if (used && kind === 'shortcut') color = '#7a3fb0';
  const mx = (sx + ex) / 2 + labelSide[0];
  const my = (sy + ey) / 2 + labelSide[1];
  const head = svg('polygon', {
    points: `${x2 - ux * r},${y2 - uy * r} ${ex - uy * 5},${ey + ux * 5} ${ex + uy * 5},${ey - ux * 5}`,
    fill: color,
  });
  const text = pending
    ? [svg('tspan', { x: mx, dy: 0 }, '捷径'), svg('tspan', { x: mx, dy: 13 }, '待开放')]
    : [
      svg('tspan', { x: mx, dy: 0, 'font-weight': used ? 700 : 400 }, `${fmtNum(flow)} 辆`),
      svg('tspan', { x: mx, dy: 13 }, used ? `${fmtNum(time)} 分` : '没有车'),
    ];
  return svg('g', { class: `edge ${kind}${used ? ' used' : ''}` },
    svg('line', {
      x1: sx, y1: sy, x2: ex, y2: ey, stroke: color, 'stroke-width': width, 'stroke-linecap': 'round',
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

function panel({ title, total, totalLabel, edges, describe, testid }) {
  return h('figure', { class: 'net-panel', 'data-testid': testid },
    h('figcaption', { class: 'net-title' }, title),
    svg('svg', { viewBox: '0 0 320 226', role: 'img', 'aria-label': describe },
      svg('title', null, describe),
      edges,
      node('A', '起点'), node('C'), node('D'), node('B', '终点'),
    ),
    h('p', { class: 'net-total' }, totalLabel, h('strong', null, total)),
    h('p', { class: 'net-desc' }, describe),
  );
}

export function renderNetwork(spec, result, { reveal }) {
  if (!canRenderNetwork(result)) return null;
  const o = result.outputs;
  const N = result.inputs.N;
  const maxFlow = spec.parameters.find((p) => p.name === 'N')?.max ?? N;
  const up = N - o['x旧'];
  const side = { AC: [-34, -14], CB: [34, -14], AD: [-34, 22], DB: [34, 22], CD: [30, -2] };

  const before = panel({
    testid: 'net-before',
    title: '捷径未开放',
    totalLabel: '每人通行时间 ',
    total: `${fmtNum(o['T旧'])} 分钟`,
    describe: `${fmtNum(N)} 辆车平分两条路线：上线 A→C→B 走 ${fmtNum(o['x旧'])} 辆，下线 A→D→B 走 ${fmtNum(up)} 辆；会堵的路段各 ${fmtNum(o['c旧'])} 分，固定路段 45 分。`,
    edges: [
      edge('A', 'C', { flow: o['x旧'], time: o['c旧'], kind: 'jam', maxFlow, labelSide: side.AC }),
      edge('C', 'B', { flow: o['x旧'], time: 45, kind: 'fixed', maxFlow, labelSide: side.CB }),
      edge('A', 'D', { flow: up, time: 45, kind: 'fixed', maxFlow, labelSide: side.AD }),
      edge('D', 'B', { flow: up, time: o['c旧'], kind: 'jam', maxFlow, labelSide: side.DB }),
      edge('C', 'D', { flow: 0, time: 0, kind: 'shortcut', maxFlow, pending: true, labelSide: side.CD }),
    ],
  });

  if (!reveal) {
    return h('div', { class: 'net-pair' }, before,
      h('figure', { class: 'net-panel net-unknown', 'data-testid': 'net-after-hidden' },
        h('figcaption', { class: 'net-title' }, '开放捷径以后'),
        h('p', { class: 'net-question' }, '？'),
        h('p', { class: 'net-desc' }, '先猜，或者直接试：捷径 C→D 一开放，每个司机都会重新挑对自己最快的路线。'),
      ));
  }

  const rest = N - o['x新'];
  const after = panel({
    testid: 'net-after',
    title: '开放捷径 C→D',
    totalLabel: '每人通行时间 ',
    total: `${fmtNum(o['T新'])} 分钟`,
    describe: `全部 ${fmtNum(o['x新'])} 辆车都改走 A→C→D→B：A→C 与 D→B 两段各 ${fmtNum(o['c新'])} 分，捷径 0 分。拥堵就发生在 A→C 和 D→B 这两段。`,
    edges: [
      edge('A', 'C', { flow: o['x新'], time: o['c新'], kind: 'jam', maxFlow, labelSide: side.AC }),
      edge('C', 'B', { flow: rest, time: 45, kind: 'fixed', maxFlow, labelSide: side.CB }),
      edge('A', 'D', { flow: rest, time: 45, kind: 'fixed', maxFlow, labelSide: side.AD }),
      edge('D', 'B', { flow: o['x新'], time: o['c新'], kind: 'jam', maxFlow, labelSide: side.DB }),
      edge('C', 'D', { flow: o['x新'], time: 0, kind: 'shortcut', maxFlow, labelSide: side.CD }),
    ],
  });
  return h('div', { class: 'net-pair' }, before, after);
}
