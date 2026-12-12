import { rush } from '../morning/film.js';
import { harbourFilm } from '../morning/pulse.js';
import pulse from '../morning/vision.json';
import { run } from './model.mjs';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { world, V } from './world.js';
import { cutaway } from './cutaway.js';
import { compare, defaults, names } from './model.mjs';
const canvas = document.getElementById('view');
const renderer = new T.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance',
});
const city = world(),
  cut = cutaway(),
  cam = new T.PerspectiveCamera(48, 1, 0.24, 40000);
function pose(x, y, z, X, Y, Z, fov = 48) {
  cam.position.set(x, y, z);
  cam.lookAt(X, Y, Z);
  cam.fov = fov;
}
function draw(w, h, mode, t, p, pressure, phase = 0, renderFilm = false) {
  if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
  renderer.setScissorTest(true);
  function render(s, x, y, a, b) {
    renderer.setViewport(x, y, a, b);
    renderer.setScissor(x, y, a, b);
    cam.aspect = a / b;
    cam.updateProjectionMatrix();
    renderer.render(s, cam);
  }
  city.update(t, p, pressure);
  if (mode === 'section') {
    const a = Math.round(h * 0.5),
      drop = renderFilm ? Math.round(h * 0.35 * (1 - clamp(phase * 3)) ** 3) : 0;
    pose(-911, 106, -446, 877, 44, 1880, 27);
    render(city.s, 0, h - a - drop, w, a + drop);
    cut.update(phase);
    pose(-5 + 6 * phase, 4.9, 23, 0, 4, 0, 42);
    render(cut.s, 0, -drop, w, h - a);
  } else render(city.s, 0, 0, w, h);
  renderer.setScissorTest(false);
}
const views = [
  [-950, 150, -505, -235, 68, 430, 29],
  [-580, 99, 12, -250, 76, 454, 34],
  [-1570, 640, -740, 318, 0, 974, 42],
  [-134, 75, -182, -246, 68, 475, 34],
];
const movie = document.getElementById('frame');
const result = compare(defaults);
import policyData from './policy.json';
function predict({ demand, event, shift, adaptive }) {
  const x = [demand, event, shift, +adaptive];
  let t = policyData.policy;
  while (Array.isArray(t)) t = t[x[t[0]] < t[1] ? 2 : 3];
  return t;
}
const stress = compare({ ...defaults, event: 1 });
const forecast = [predict(defaults), predict({ ...defaults, event: 1 })];
const clamp = (t) => Math.max(0, Math.min(1, t)),
  mix = (a, b, t) => a + (b - a) * t;
function press(row) {
  const n = row.snap[30].q[0];
  return Math.min(1, 0.34 + n / 1950);
}
function fly(a, b, t) {
  pose(...a.map((x, i) => mix(x, b[i], clamp(t))));
}
const palette = ['#afbecc', '#68edce', '#ff9767', '#ffcf49'];
const fmt = (n) => n.toLocaleString('en-NZ');
function frame(f, w, h) {
  if (location.hash !== '#original') {
    return (location.hash === '#short' ? rush : harbourFilm)(f, w, h, {
      canvas,
      renderer,
      cam,
      city,
      cut,
      movie,
    });
  }
  const t = f / 30;
  const ctx = movie.getContext('2d');
  movie.width = w;
  movie.height = h;
  ctx.scale(w / 1080, h / 1920);
  const shot = (mode, plan, phase = 0, stressCase = false, dy = 0, height = 1920, pressure = null) => {
    draw(
      w,
      Math.round((height * w) / 1080),
      mode,
      t,
      plan,
      pressure ?? press((stressCase ? stress : result)[plan]),
      phase,
      true,
    );
    ctx.drawImage(canvas, 0, dy, 1080, height);
  };
  function shade(y, l, a, b) {
    const g = ctx.createLinearGradient(0, y, 0, y + l);
    g.addColorStop(0, 'rgba(2,11,24,' + a + ')');
    g.addColorStop(1, 'rgba(2,11,24,' + b + ')');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 1080, l);
  }
  function label(str, x, y, size, colour = '#fff', weight = 750, align = 'left') {
    ctx.save();
    ctx.fillStyle = colour;
    ctx.font = weight + ' ' + size + 'px "Segoe UI",sans-serif';
    ctx.textAlign = align;
    ctx.shadowColor = '#020918bb';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 3;
    ctx.fillText(str, x, y, 948);
    ctx.restore();
  }
  function strap(str, y = 154) {
    ctx.fillStyle = palette[3];
    ctx.fillRect(64, y - 25, 47, 8);
    label(str, 130, y, 32, '#fff', 650);
  }
  const gold = palette[3];
  if (t < 2.55) {
    const a = t / 2.55;
    fly([-1100, 210, -691, -241, 94, 396, 32], [-550, 99, 9, -241, 60, 424, 32], a);
    shot('city', 0, 0, false, 0, 1920, 0.99);
    shade(0, 490, 0.71, 0);
    shade(1140, 780, 0, 0.91);
    strap('08:00    /    WAITEMATĀ HARBOUR');
    label('What if AI', 60, 1340, 114);
    label('controlled', 60, 1467, 114);
    label('Auckland?', 55, 1617, 157, gold, 900);
  } else if (t < 4.65) {
    let a = (t - 2.55) / 2.1;
    fly([-139, 110, -237, -244, 64, 449, 38], [-184, 61, 163, -275, 58, 460, 42], a);
    shot('city', 0, 0, false, 0, 1920, 0.97);
    shade(0, 620, 0.86, 0);
    strap('SIMULATED MORNING RUSH');
    label('14,000 people.', 60, 302, 97, gold);
    label('One deadline.', 60, 410, 97);
    shade(1370, 550, 0, 0.75);
    label('Arrive by 9am.', 60, 1626, 80);
  } else if (t < 8.0) {
    let a = (t - 4.65) / 3.35;
    shot('section', 0, a);
    shade(0, 380, 0.8, 0);
    strap('CONCEPT   /   UNDER THE HARBOUR');
    label('A bus tunnel?', 62, 284, 94, gold);
    shade(1640, 280, 0, 0.91);
  } else if (t < 10.55) {
    let a = (t - 8) / 2.55;
    fly([-798, 78, -88, -512, 0, 238, 26], [-660, 45, 12, -475, 2, 226, 28], a);
    shot('city', 1, 0, false, 0, 640);
    fly([-314, 375, -549, -10, 34, 576, 40], [-195, 246, -321, 9, 42, 790, 43], a);
    shot('city', 2, 0, false, 640, 640);
    fly([243, 1050, -962, 570, 0, 1204, 53], [607, 820, -530, 677, 0, 1152, 48], a);
    shot('city', 3, 0, false, 1280, 640);
    for (let i = 0; i < 3; i++) {
      shade(i * 640 + 258, 382, 0, 0.93);
      let y = 560 + 640 * i - (i === 2 ? 125 : 0);
      label(
        ['A   Better connections', 'B   Road tunnel', 'C   Bus tunnel'][i],
        56,
        y,
        67,
        palette[i + 1],
      );
      ctx.fillStyle = '#061b29';
      ctx.fillRect(0, 638 + i * 640, 1080, 5);
    }
    shade(0, 230, 0.84, 0);
    strap('THREE FUTURES    /    SAME TRIPS');
  } else {
    let a = (t - 10.55) / 4.45;
    let bad = t >= 12.7;
    const p = forecast[+bad],
      rows = bad ? stress : result;
    fly([-1324, 920, -972, 426, 0, 951, 44], [-638, 584, 131, 784, 130, 1521, 46], a);
    if (bad)
      fly(
        [-1110, 1050, -1466, 200, 21, 928, 47],
        [-883, 800, -1008, 280, 41, 893, 45],
        (t - 12.7) / 2.3,
      );
    shot('city', p, 0, bad);
    shade(0, 610, 0.93, 0);
    shade(725, 681, 0, 0.9);
    shade(1404, 516, 0.9, 0.97);
    strap(bad ? 'TEST 02    /    BRIDGE RESTRICTED' : 'TEST 01    /    NORMAL CAPACITY');
    label('AI picks the', 62, 291, 81);
    label(names[p].toLowerCase() + '.', 60, 410, 114, palette[p], 870);
    label('ON TIME BY 9 AM    /    SIMULATION', 65, 1122, 39);
    for (let i = 1; i < 4; i++) {
      const y = 1168 + (i - 1) * 130;
      let value = rows[i].onTime;
      ctx.fillStyle = '#ffffff33';
      ctx.fillRect(68, y + 74, 925, 8);
      ctx.fillStyle = palette[i];
      ctx.fillRect(68, y + 74, (925 * value) / 14000, 8);
      label(
        ['', 'Connections', 'Road tunnel', 'Bus tunnel'][i],
        65,
        y + 51,
        52,
        p === i ? palette[i] : '#f7f9ff',
        p === i ? 750 : 500,
      );
      label(fmt(value), 998, y + 51, 58, p === i ? palette[i] : '#f7f9ff', 800, 'right');
    }
    label(bad ? 'Which would you build?' : 'Now restrict the bridge.', 65, 1661, 60, gold);
  }
  label('CONCEPT STUDY   /   © OpenStreetMap contributors', 63, 1806, 27, '#f3f5fa', 600);
  if (t > 14.72) {
    ctx.fillStyle = 'rgba(1,10,21,' + clamp((t - 14.72) / 0.28) + ')';
    ctx.fillRect(0, 0, 1080, 1920);
  }
}
async function exportFilm() {
  const r = await fetch('/options');
  const { frames, w, h } = await r.json();
  for (let f of frames) {
    frame(f, w, h);
    const blob = await new Promise((r) => movie.toBlob(r, 'image/jpeg', 0.965));
    const response = await fetch('/f/' + f, { method: 'POST', body: blob });
    if (!response.ok) throw Error('Frame write');
  }
  await fetch('/done');
  window.close();
}
if (location.pathname === '/render') exportFilm().catch((e) => window.report(e.stack));
else interactive();
import mapData from './harbour.json';
function interactive() {
  const $ = (id) => document.getElementById(id),
    stage = $('stage');
  const controls = new OrbitControls(cam, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.maxPolarAngle = 1.535;
  controls.minPolarAngle = 0.02;
  controls.minDistance = 275;
  controls.maxDistance = 4700;
  let state,
    rows,
    index = 0,
    mode = 0,
    t = 0,
    paused = false,
    play = false,
    start = 0,
    last = 0,
    seen = -1;
  const texts = [
    'Current layout with assumed service rates. Drag to orbit or scroll to zoom.',
    'Match the ferry to the bus. The green line is a conceptual feeder and water connection.',
    'Move through traffic to a new crossing. The orange line illustrates a possible bypass.',
    'Give buses a separate crossing toward Wynyard. The gold line traces a possible route.',
  ];
  const cards = names.map((name, i) => {
    let b = document.createElement('button');
    b.className = 'row';
    b.style.setProperty('--c', palette[i]);
    b.onclick = () => {
      select(i);
      view(i === 0 ? 0 : i === 3 ? 3 : 2);
    };
    $('comparison').append(b);
    return b;
  });
  function select(i) {
    index = i;
    cards.forEach((b, k) => b.setAttribute('aria-pressed', k === i));
    const row = rows[i];
    $('place').textContent = mode === 3 ? 'Below Waitematā' : names[i];
    $('about').textContent =
      mode === 3 ? 'Electric bus tunnel · illustrative section, not to scale' : texts[i];
    $('caption').textContent =
      mode === 3 ? 'C  /  Section view' : '08:00  /  ' + (i ? 'Option ' + 'ABC'[i - 1] : 'Reference');
    $('total').textContent =
      names[i] +
      ' · ' +
      row.mean.toFixed(1) +
      ' min average · ' +
      fmt(row.used[1]) +
      ' by bus · ' +
      row.extra +
      ' reserve runs';
  }
  function view(v) {
    mode = v;
    document
      .querySelectorAll('[data-v]')
      .forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.v) === v));
    const k = [
      [-950, 150, -505, -235, 68, 430, 35],
      [-105, 100, -254, -262, 63, 546, 42],
      [525, 2130, -780, 316, 0, 852, 58],
    ][v];
    controls.enabled = v !== 3;
    if (k) {
      pose(...k);
      controls.target.set(...k.slice(3, 6));
      controls.update();
    }
    select(v === 3 ? 3 : index);
  }
  function update() {
    state = {
      demand: +$('people').value,
      shift: +$('shift').value,
      event: $('stress').selectedIndex,
      adaptive: $('dispatch').checked,
    };
    $('peopleO').value = fmt(state.demand);
    $('shiftO').value = state.shift + '%';
    rows = compare(state);
    const combined = run(3, { ...state, pulse: { ...pulse, extraFerryShare: +$('ferryShare').value } });
    $('ferryO').value = $('ferryShare').value + '%';
    const gap = combined.onTime - rows[2].onTime;
    $('pair').textContent = fmt(combined.onTime) + ' by 9am';
    $('gap').textContent =
      gap === 0
        ? 'Tied with the road tunnel.'
        : fmt(Math.abs(gap)) + (gap < 0 ? ' fewer' : ' more') + ' on time than the road tunnel.';
    const k = predict(state),
      best = Math.max(...rows.map((o) => o.onTime)),
      diff = best - rows[k].onTime,
      winners = rows.filter((r) => r.onTime === best);
    $('pick').textContent = names[k];
    $('pick').style.color = palette[k];
    $('audit').textContent = diff
      ? 'Simulation favours ' + names[winners[0].plan] + ' by ' + fmt(diff) + ' on-time trips.'
      : winners.length > 1
        ? winners.length + ' options tied in the simulator.'
        : 'Confirmed by replay · ' +
          fmt(best) +
          ' on time (' +
          ((best / state.demand) * 100).toFixed(1) +
          '%).';
    cards.forEach(
      (b, i) =>
        (b.innerHTML =
          '<span>' +
          ['Base', 'A', 'B', 'C'][i] +
          ' · ' +
          ['Reference', 'Connections', 'Road tunnel', 'Bus tunnel'][i] +
          '</span><b>' +
          fmt(rows[i].onTime) +
          '</b><span>' +
          rows[i].p95 +
          '</span><i style="width:calc((100% - 20px) * ' +
          rows[i].onTime / state.demand +
          ');background:var(--c)"></i>'),
    );
    if (mode === 3 && k !== 3) mode = 2;
    if (mode === 2 && controls.enabled === false) view(2);
    select(k);
  }
  function save(name, content, type) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([content], { type }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }
  $('csv').onclick = () =>
    save(
      'Auckland2040-synthetic.csv',
      [
        'plan,demand,shiftPercent,event,adaptive,aiChoice,onTime,meanMinutes,p95Minutes,meanQueueMinutes,bridgeCars,busRiders,ferryRiders,bypassCars,reserveRuns',
        ...rows.map((r) =>
          [
            names[r.plan],
            state.demand,
            state.shift,
            state.event,
            state.adaptive,
            r.plan === predict(state),
            r.onTime,
            r.mean.toFixed(3),
            r.p95,
            r.queue.toFixed(3),
            ...r.used,
            r.extra,
          ].join(','),
        ),
      ].join('\r\n'),
      'text/csv',
    );
  $('mapdata').onclick = () => save('harbour-ODbL.json', JSON.stringify(mapData), 'application/json');
  for (let id of ['stress', 'people', 'shift', 'dispatch']) $(id).oninput = update;
  document.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => view(+b.dataset.v)));
  $('reset').onclick = () => {
    $('people').value = 14000;
    $('ferryShare').value = 12;
    $('shift').value = 25;
    $('dispatch').checked = true;
    $('stress').selectedIndex = 0;
    update();
    view(0);
  };
  $('pause').onclick = () => {
    paused = !paused;
    $('pause').textContent = paused ? 'Resume' : 'Pause';
  };
  $('ferryShare').oninput = update;
  $('challenge').onclick = () => {
    $('reset').click();
    $('shift').value = 5;
    update();
    view(2);
  };
  $('watch').onclick = () => {
    seen = -1;
    play = true;
    start = performance.now();
    $('film').showModal();
    controls.enabled = false;
  };
  $('stop').onclick = () => $('film').close();
  $('film').onclose = () => {
    play = false;
    view(mode);
  };
  $('explain').onclick = () => $('info').showModal();
  $('dismiss').onclick = () => $('info').close();
  update();
  view(0);
  function loop(ms) {
    requestAnimationFrame(loop);
    if (play) {
      const limit = ['#original', '#short'].includes(location.hash) ? 450 : 750;
      const f = Math.min(limit, Math.floor((ms - start) * 0.03));
      if (f >= limit) {
        $('film').close();
        return;
      }
      if (f !== seen && f >= 0) {
        frame(f, 540, 960);
        seen = f;
      }
      return;
    }
    if (ms - last < 31) return;
    if (!paused) t += Math.max(0, Math.min(0.1, (ms - last) / 1000));
    last = ms;
    if (mode !== 3) controls.update();
    const ratio = Math.min(window.devicePixelRatio, 1.5, 1750 / stage.clientWidth);
    draw(
      Math.floor(stage.clientWidth * ratio),
      Math.floor(stage.clientHeight * ratio),
      mode === 3 ? 'section' : 'city',
      t,
      index,
      press(rows[index]),
      0.5 - 0.45 * Math.cos(t * 0.74),
    );
  }
  requestAnimationFrame(loop);
}
