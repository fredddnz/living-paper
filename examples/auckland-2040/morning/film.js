import * as T from 'three';
import { motorway } from './motorway.js';
import answer from './answer.json';
import { compare } from '../src/model.mjs';
const hi = 25,
  lo = answer.lowerUptake,
  tests = Array.from({ length: hi + 1 }, (_, shift) => compare({ shift }));
const clamp = (x) => Math.max(0, Math.min(1, x)),
  smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x)),
  lerp = (a, b, u) => a + (b - a) * u;
const mint = '#83f9da',
  orange = '#ffac79',
  gold = '#ffce52',
  ivory = '#fffcf5';
let tunnel;
export function rush(f, w, h, { renderer, cam, city, cut, movie }) {
  const t = f / 30;
  if (movie.width !== w || movie.height !== h) {
    movie.width = w;
    movie.height = h;
  }
  const ctx = movie.getContext('2d');
  ctx.setTransform(w / 1080, 0, 0, h / 1920, 0, 0);
  const canvas = renderer.domElement;
  if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
  renderer.setScissorTest(true);
  function render(scene, eye, target, fov, roll = 0, lo = 0, ht = h) {
    cam.position.set(...eye);
    cam.lookAt(...target);
    cam.rotateZ(roll);
    cam.fov = fov;
    cam.aspect = w / ht;
    cam.updateProjectionMatrix();
    renderer.setViewport(0, lo, w, ht);
    renderer.setScissor(0, lo, w, ht);
    renderer.render(scene, cam);
  }
  function aim(a, b, u) {
    return a.map((n, i) => lerp(n, b[i], u));
  }
  function aerial(a, b, u, target, end, zoom, finish, bank = 0) {
    render(city.s, aim(a, b, u), aim(target, end, u), lerp(zoom, finish, u), bank);
  }
  const phase = (a, b) => clamp((t - a) / (b - a));
  const shift = Math.round(lerp(hi, lo, smooth(phase(7.25, 9.52))));
  const row = tests[shift],
    road = row[2].onTime,
    bus = row[3].onTime;
  const delta = bus - road;
  const marker = delta >= 0 ? 3 : 2;
  city.update(t, t >= 7 && t < 10 ? marker : 0, t < 4 ? 0.99 : 0.58);
  if (t < 2.2) {
    const u = phase(0, 2.2),
      v = 1 - (1 - u) ** 1.7;
    aerial(
      [-508, 123, 111],
      [-1040, 187, -625],
      v,
      [-246, 81, 425],
      [-274, 85, 428],
      39,
      29,
      0.063 * (1 - v),
    );
  } else if (t < 4) {
    const u = phase(2.2, 4);
    aerial(
      [-120, 59, 194],
      [-146, 142, 323],
      u,
      [-198, 55, 447],
      [-223, 44, 520],
      53,
      44,
      0.07 * Math.sin(u * Math.PI),
    );
  } else if (t < 7) {
    const u = phase(4, 7),
      drop = Math.round(h * 0.45 * (1 - smooth(phase(4, 4.55)))),
      H = Math.floor(h * 0.51);
    render(
      city.s,
      [-911 + 130 * u, 139, -448 + 138 * u],
      [856, 57, 1901],
      28,
      0,
      h - H - drop,
      H + drop,
    );
    cut.update(u);
    render(
      cut.s,
      [-11 + 18 * u, 4.2 - 1.5 * u, 19 + 5 * Math.sin(Math.PI * u)],
      [1.4 - 3.7 * u, 3.38, 0],
      43,
      0,
      -drop,
      h - H,
    );
  } else if (t < 10) {
    const u = phase(7, 10),
      a = lerp(-0.75, 0.35, u);
    const rx = lerp(515, 191, smooth(phase(7.45, 8.5)));
    render(
      city.s,
      [rx + Math.sin(a) * 1100, lerp(2900, 1910, u), 550 - Math.cos(a) * 1260],
      [rx, 0, 728],
      49,
      0.09 * (0.5 - u),
    );
  } else if (t < 13.45) {
    const u = phase(10, 13.45);
    tunnel ??= motorway();
    tunnel.update(t - 10);
    const v = smooth(u),
      a = 0.62 - v * 1.09;
    render(
      tunnel.s,
      [-1.81 + Math.sin(a) * (7.1 + 1.5 * u), 1.47 + 2.22 * v, 6.95 + u * 3.25],
      [-1.81, 1.12, -0.35],
      53 + v * 4,
      0.033 * Math.sin(u * Math.PI),
    );
  } else {
    const u = phase(13.45, 15);
    aerial(
      [1140, 590, 910],
      [1590, 368, 1358],
      u,
      [1183, 145, 2346],
      [1228, 201, 2340],
      42,
      34,
      -0.048 * (1 - u),
    );
  }
  renderer.setScissorTest(false);
  ctx.drawImage(canvas, 0, 0, 1080, 1920);
  function grad(y1, y2, a, b) {
    const g = ctx.createLinearGradient(0, y1, 0, y2);
    g.addColorStop(0, 'rgba(2,11,22,' + a + ')');
    g.addColorStop(1, 'rgba(2,11,22,' + b + ')');
    ctx.fillStyle = g;
    ctx.fillRect(0, y1, 1080, y2 - y1);
  }
  function txt(str, y, size, color = ivory, x = 64, align = 'left', weight = 800) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.font = weight + ' ' + size + 'px "Segoe UI",sans-serif';
    ctx.shadowColor = '#0009';
    ctx.shadowBlur = 17;
    ctx.shadowOffsetY = 3;
    ctx.fillText(str, x, y, 950);
    ctx.restore();
  }
  function chip(title) {
    ctx.fillStyle = gold;
    ctx.fillRect(64, 135, 12, 34);
    txt(title, 164, 34, ivory, 96, 'left', 650);
  }
  grad(0, 580, 0.82, 0);
  grad(1300, 1920, 0, 0.86);
  if (t < 2.2) {
    chip('GPT-6.3 ASTRA    /    8:00 AM');
    txt('What if AI', 1348, 111);
    txt('controlled', 1476, 111);
    txt('Auckland?', 1631, 161, gold);
  } else if (t < 4) {
    chip('AUCKLAND    /    MORNING SIMULATION');
    txt('14,000 people.', 317, 112, gold);
    txt('Get them there by 9.', 423, 78);
  } else if (t < 7) {
    chip('GPT-6.3 PICKS THE BUS TUNNEL');
    txt('25% of city drivers', 283, 79, gold);
    txt('switch to the bus.', 373, 76);
    grad(670, 958, 0, 0.79);
    txt('Bus tunnel wins', 822, 78);
    txt(delta + ' more on time', 915, 69, gold);
  } else if (t < 10) {
    chip('GPT-6.3’S SECOND TEST');
    txt('What if fewer switch?', 302, 83);
    grad(1090, 1764, 0, 0.91);
    grad(1764, 1920, 0.91, 0.94);
    txt(shift + '%', 1384, 158, gold);
    txt('of city-bound drivers', 1362, 48, ivory, 997, 'right', 600);
    ctx.fillStyle = '#63717f';
    ctx.fillRect(72, 1442, 916, 12);
    const x = 72 + (916 * (shift - lo)) / (hi - lo);
    ctx.fillStyle = gold;
    ctx.fillRect(72, 1442, x - 72, 12);
    ctx.beginPath();
    ctx.arc(x, 1448, 23, 0, 2 * Math.PI);
    ctx.fill();
    for (const [i, title, n, c] of [
      [0, 'Bus tunnel', bus, gold],
      [1, 'Road tunnel', road, orange],
    ]) {
      const active = (i === 0) === delta > 0,
        y = 1560 + 84 * i;
      txt(title, y, 56, active ? c : ivory, 68, 'left', active ? 800 : 500);
      txt(
        n.toLocaleString('en-NZ') + ' by 9',
        y,
        57,
        active ? c : ivory,
        999,
        'right',
        active ? 800 : 500,
      );
    }
  } else if (t < 13.45) {
    chip('GPT-6.3 CHANGES ITS PICK');
    txt('Only 5% switch', 307, 96, orange);
    grad(1190, 1740, 0, 0.87);
    txt('Road tunnel wins', 1475, 103);
    txt(-delta + ' more on time', 1602, 94, orange);
  } else {
    chip('AUCKLAND    /    8:00 AM');
    txt('Would you', 1452, 113);
    txt('take the bus?', 1585, 124, gold);
  }
  txt('SIMULATED TRIPS    /    © OpenStreetMap contributors', 1801, 27, '#f4f5fb', 64, 'left', 600);
  // Two-frame flare on passage through the road portal.
  if (f >= 300 && f < 304) {
    ctx.fillStyle = 'rgba(255,211,157,' + (0.39 * (304 - f)) / 4 + ')';
    ctx.fillRect(0, 0, 1080, 1920);
  }
}
