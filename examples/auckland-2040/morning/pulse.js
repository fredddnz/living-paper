import { run } from '../src/model.mjs';
import vision from './vision.json';
import { rush } from './film.js';
import { V, box, mat, add, beam, cyl, drawGroup } from '../src/world.js';
import * as T from 'three';
const orange = '#ffa270',
  teal = '#78ffe1',
  gold = '#ffce52';
const lo = 5,
  road = run(2, { shift: lo }),
  bus = run(3, { shift: lo }),
  joined = run(3, { shift: lo, pulse: vision });
const clamp = (x) => Math.min(1, Math.max(0, x)),
  ease = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mix = (a, b, t) => a + (b - a) * t;
let ship;
function makeFerry() {
  const g = new T.Group(),
    navy = 0x113042,
    white = 0xfaf4e8;
  const hull = (x, wide, col) => {
    const path = new T.Shape();
    path.moveTo(-wide, -17);
    path.lineTo(wide, -17);
    path.lineTo(wide, 9);
    path.quadraticCurveTo(wide, 16, 0, 20);
    path.quadraticCurveTo(-wide, 16, -wide, 9);
    path.closePath();
    const m = add(
      g,
      new T.ExtrudeGeometry(path, { bevelSize: 0.16, bevelThickness: 0.15, depth: 2 }),
      mat(col),
      x,
      2,
      0,
    );
    m.rotation.x = Math.PI / 2;
  };
  for (const sign of [-1, 1]) {
    hull(sign * 4, 1.3, white);
    for (let i = 0; i < 12; i++) {
      const wake = new T.MeshBasicMaterial({
        color: 0xc7f5f4,
        transparent: true,
        opacity: 0.11 + 0.23 * (1 - i / 12),
      });
      const p = add(
        g,
        new T.PlaneGeometry(1 + i * 0.17, 60 + i * 3.5),
        wake,
        sign * (8 + i * 0.8),
        0.14,
        -22 - i * 2,
      );
      p.rotation.order = 'YXZ';
      p.rotation.x = -Math.PI / 2;
      p.rotation.y = -sign * (0.15 + i * 0.012);
    }
  }
  box(g, 0, 2.21, 0, 12, 0.72, 32, white);
  for (let k = 0; k < 2; k++) {
    const w = 11 - k * 2,
      d = 26 - k * 7,
      y = 2.63 + 3 * k;
    box(g, 0, y + 1.27, 0, w, 2.54, d, white);
    box(g, 0, y + 1.57, 0, w + 0.1, 1.5, d + 0.15, navy);
    box(g, 0, y + 2.61, 0, w + 0.94, 0.37, d + 0.9, white);
    for (let sign of [-1, 1]) {
      for (let z = -d / 2; z <= d / 2; z += 1.55)
        box(g, sign * (w / 2 + 0.095), y + 1.57, z, 0.15, 1.52, 0.115, white);
      for (let x = -w / 2; x <= w / 2; x += 1.34)
        box(g, x, y + 1.57, sign * (d / 2 + 0.08), 0.09, 1.52, 0.1, white);
      box(g, sign * (w / 2 + 0.09), y + 0.6, 0, 0.09, 0.21, d, 0x00bcb6, true);
      box(g, sign * (w / 2 + 0.1), y + 2.22, 0, 0.06, 0.08, d, 0xffcf6c, true);
    }
  }
  box(g, 0, 9.19, 4, 6.2, 1.57, 5.6, navy);
  box(g, 0, 10.06, 4, 7.15, 0.24, 6.7, white);
  cyl(g, 0, 10.81, 0, 0.19, 0.29, 5.9, white);
  box(g, 0, 12, 0, 4, 0.25, 0.25, white);
  for (let side of [-1, 1]) {
    box(g, side * 3.06, 9.24, -5, 1.38, 2, 2.08, 0x147581);
    box(g, side * 3.06, 10.3, -5, 1.45, 0.43, 2.1, navy);
  }
  for (const k of [-1, 1]) {
    box(g, k * 5.27, 1.24, 0, 0.17, 0.8, 31, 0x0a344d);
    box(g, k * 5.37, 1.69, 0, 0.14, 0.18, 31, 0x46dad0, true);
    for (let z = -13; z <= 13; z += 4) box(g, k * 5.38, 1.33, z, 0.17, 0.45, 2.22, 0x214c5e);
  }
  for (let z = -15; z <= 15; z += 2)
    for (let k of [-1, 1]) box(g, k * 5.89, 3.18, z, 0.067, 1.48, 0.068, white);
  for (let k of [-1, 1]) box(g, k * 5.89, 3.84, 0, 0.09, 0.094, 30, white);
  return g;
}
function pin(ctx, cam, point, str, col) {
  let p = V(...point).project(cam);
  const x = (p.x + 1) * 540,
    y = (1 - p.y) * 960;
  ctx.beginPath();
  ctx.arc(x, y, 17, 0, 2 * Math.PI);
  ctx.fillStyle = col;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#072539';
  ctx.stroke();
  ctx.font = '700 39px "Segoe UI", sans-serif';
  const w = ctx.measureText(str).width;
  const bx = Math.max(45, Math.min(1030 - w - 34, x - w / 2 - 17));
  ctx.fillStyle = '#05172bea';
  ctx.fillRect(bx, y - 100, w + 34, 66);
  ctx.fillStyle = col;
  ctx.fillText(str, bx + 17, y - 53);
}
export function harbourFilm(f, w, h, o) {
  const { canvas, renderer, cam, movie, city } = o;
  if (ship) ship.visible = false;
  if (f < 390) return rush(f, w, h, o);
  const t = f / 30;
  const ctx = movie.getContext('2d');
  if (movie.width !== w || movie.height !== h) {
    movie.width = w;
    movie.height = h;
  }
  ctx.setTransform(w / 1080, 0, 0, h / 1920, 0, 0);
  if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false);
  function pose(a, b, fov, roll = 0) {
    cam.position.set(...a);
    cam.lookAt(...b);
    cam.rotateZ(roll);
    cam.aspect = w / h;
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }
  const map = t < 15.95,
    ferry = t >= 15.95 && t < 19.58,
    compare = t >= 19.58 && t < 23.05;
  city.update(t, map || compare ? 4 : 0, 0.72);
  if (map) {
    const u = (t - 13) / 2.95;
    pose([990, 3110 - 95 * u, -390], [990, 0, -100], 86, 0.12 * (1 - u));
  } else if (ferry) {
    const u = (t - 15.95) / 3.63;
    if (!ship) {
      ship = makeFerry();
      city.s.add(ship);
    }
    ship.visible = true;
    const x = 1460 + u * 13,
      z = 415 + u * 66;
    ship.position.set(x, 0.25 + 0.16 * Math.sin(7 * u), z);
    ship.rotation.y = 0.19;
    ship.rotation.z = 0.016 * Math.sin(t * 3);
    const a = -1.04 + 1.22 * u;
    pose(
      [x + Math.sin(a) * (79 + u * 20), 10 + u * 31, z - Math.cos(a) * (79 + u * 20)],
      [x, 7 + u * 8, z],
      49,
      -0.04 + 0.04 * u,
    );
  } else if (compare) {
    const u = (t - 19.58) / 3.47;
    pose([1700 + u * 470, 930 - u * 320, -1580 + u * 805], [900, 55, 835], 54, -0.05 + u * 0.06);
  } else {
    let u = (t - 23.05) / 1.95;
    pose(
      [1040 + 465 * u, 478 - 135 * u, 1062 + 300 * u],
      [1200, 167, 2370],
      40 - u * 6,
      -0.035 * (1 - u),
    );
  }
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
  renderer.render(city.s, cam);
  ctx.drawImage(canvas, 0, 0, 1080, 1920);
  const shade = (a, b, c, d) => {
    let g = ctx.createLinearGradient(0, a, 0, b);
    g.addColorStop(0, 'rgba(2,12,25,' + c + ')');
    g.addColorStop(1, 'rgba(2,12,25,' + d + ')');
    ctx.fillStyle = g;
    ctx.fillRect(0, a, 1080, b - a);
  };
  shade(0, 624, 0.89, 0);
  shade(compare ? 836 : 1080, 1920, 0, 0.97);
  function label(str, y, size, c = '#fff', x = 64, weight = 800) {
    ctx.save();
    ctx.font = weight + ' ' + size + 'px "Segoe UI",sans-serif';
    ctx.fillStyle = c;
    ctx.shadowColor = '#021126cc';
    ctx.shadowBlur = 16;
    ctx.fillText(str, x, y, 945);
    ctx.restore();
  }
  function chip(title) {
    ctx.fillStyle = gold;
    ctx.fillRect(64, 135, 12, 34);
    label(title, 164, 34, '#fff', 96, 650);
  }
  if (map) {
    chip('GPT-6.3’S REDESIGN');
    label('The Harbour Pulse', 306, 96, gold);
    pin(ctx, cam, [1012, 63, -1420], 'Akoranga', gold);
    pin(ctx, cam, [1580, 45, -511], 'Bayswater', teal);
    pin(ctx, cam, [708, 62, 1420], 'Wynyard', gold);
    label('Bus tunnel', 1530, 82, gold);
    label('+ express ferries', 1632, 82, teal);
  } else if (ferry) {
    chip('TAKAPUNA  →  BAYSWATER  →  CBD');
    label('Time the buses', 290, 87);
    label('to the ferries.', 390, 87, teal);
    label('A sailing every', 1455, 73);
    label(vision.ferryHeadway + ' minutes', 1603, 128, teal);
  } else if (compare) {
    chip('ASSUMED SHARE OF CITY DRIVERS');
    label('5% to the bus', 292, 81, gold);
    label('+ 12% to the ferry', 390, 81, teal);
    label('Gap to the road tunnel', 1192, 66);
    const u = ease((t - 19.8) / 1.25);
    const start = road.onTime - bus.onTime,
      end = road.onTime - joined.onTime;
    label(start + ' → ' + Math.round(mix(start, end, u)), 1392, 176, teal);
    label('fewer on time', 1492, 75);
    if (u === 1) label('Combined 13,834     Road 13,842', 1622, 50, '#ffffff', 64, 600);
  } else {
    chip('AUCKLAND    /    MORNING RUSH');
    label('Would you', 1432, 110);
    label('leave the car?', 1579, 119, gold);
  }
  label('SIMULATED TRIPS    /    © OpenStreetMap contributors', 1801, 27, '#f4f5fa', 64, 600);
}
