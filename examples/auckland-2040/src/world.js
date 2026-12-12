import * as T from 'three';
import { landscape } from './geo.js';
const V = (x, y, z) => new T.Vector3(x, y, z);
const cube = new T.BoxGeometry(1, 1, 1),
  mats = new Map();
function mat(c, lit = false) {
  const key = c + ':' + lit;
  if (!mats.has(key))
    mats.set(
      key,
      lit
        ? new T.MeshBasicMaterial({ color: c })
        : new T.MeshStandardMaterial({ color: c, roughness: 0.48, metalness: 0.29 }),
    );
  return mats.get(key);
}
function add(g, geom, m, x, y, z) {
  let a = new T.Mesh(geom, m);
  a.position.set(x, y, z);
  g.add(a);
  return a;
}
function box(g, x, y, z, w, h, d, c, l = false) {
  let a = add(g, cube, mat(c, l), x, y, z);
  a.scale.set(w, h, d);
  return a;
}
function cyl(g, x, y, z, r, R, h, c, l = false) {
  return add(g, new T.CylinderGeometry(r, R, h, 28), mat(c, l), x, y, z);
}
function beam(g, a, b, r, c, l = false) {
  const p = a.clone().lerp(b, 0.5);
  const m = box(g, p.x, p.y, p.z, r, r, a.distanceTo(b), c, l);
  m.quaternion.setFromUnitVectors(V(0, 0, 1), b.clone().sub(a).normalize());
  return m;
}
function drawGroup(g, x = 0, y = 0, z = 0) {
  let a = new T.Group();
  a.position.set(x, y, z);
  g.add(a);
  return a;
}
function lamps(s) {
  s.add(new T.HemisphereLight(0xfff4eb, 0x5b7c9d, 1.85));
  let sun = new T.DirectionalLight(0xffd09a, 2.3);
  sun.position.set(-7, 8, 4);
  s.add(sun);
}
const gold = 0xffc642,
  mint = 0x55ffd9,
  red = 0xff3d18,
  steel = 0x536477;
function tower(s) {
  let g = drawGroup(s, 1216, 33, 2404);
  for (const [y, r, R, h, c, l] of [
    [85, 7, 13, 170, 0xcacbd2],
    [173, 18, 7, 15, 0xd9dadd],
    [183, 19, 18, 6, 0x162737],
    [187, 19, 19, 1.4, gold, 1],
    [192, 16, 18, 8, 0x394962],
    [198, 13, 17, 4, 0xd6dfdc],
    [208, 7, 7, 14, 0x9faebc],
    [216, 13, 7, 6, 0xcecfd4],
    [221, 12, 13, 5, 0x193342],
    [224, 12, 12, 1, 0xff5647, 1],
    [238, 4, 6, 28, 0xe3ecf0],
    [262, 2.1, 4, 22, 0x667989],
    [300, 0.6, 1.6, 56, 0xfef9f0, 1],
    [328, 1.7, 1.7, 3, red, 1],
  ])
    cyl(g, 0, y, 0, r, R, h, c, l);
  for (let i = 0; i < 8; i++) {
    let a = (i * Math.PI) / 4;
    beam(
      g,
      V(23 * Math.cos(a), 0, 23 * Math.sin(a)),
      V(7 * Math.cos(a), 160, 7 * Math.sin(a)),
      3.3,
      0xe6f1fc,
    );
  }
}
function bridge(s) {
  const group = drawGroup(s, 33, 0, -144);
  group.rotation.y = -0.478;
  const deck = (t) => 8 + 41 * Math.sin((Math.PI * t) / 1280);
  const roof = (t) => deck(t) + Math.max(0, 56 * (1 - ((t - 638) / 155) ** 2));
  const m = new Map(),
    o = new T.Object3D();
  function solid(a, b, width, h, color, lit = false) {
    let c = mat(color, lit);
    if (!m.has(c)) m.set(c, []);
    o.position.copy(a).lerp(b, 0.5);
    o.lookAt(b);
    o.scale.set(width, h, a.distanceTo(b) + 0.04);
    o.updateMatrix();
    m.get(c).push(o.matrix.clone());
  }
  function bar(x, a, b, r, c, l = false) {
    solid(V(x, deck(a) + 0.15, a), V(x, deck(b) + 0.15, b), r, 0.09, c, l);
  }
  for (let z = 0; z < 1280; z += 16) {
    const y = deck(z),
      k = deck(z + 16);
    solid(V(0, y - 1.2, z), V(0, k - 1.2, z + 16), 37, 2.4, 0x243344);
    for (let i = -4; i <= 4; i++)
      bar(i * 4.35, z, z + (i === 0 || Math.abs(i) === 4 ? 16 : 6), 0.17, 0xbdc2ae, true);
    for (let sign of [-1, 1]) {
      const x = sign * 10;
      for (let h of [0, -7]) solid(V(x, y + h, z), V(x, k + h, z + 16), 1.15, 1.4, steel);
      solid(V(x, y - 7, z), V(x, k, z + 16), 0.8, 0.8, steel);
      solid(V(x, y, z), V(x, k - 7, z + 16), 0.8, 0.8, steel);
      solid(V(sign * 18, y + 0.6, z), V(sign * 18, k + 0.6, z + 16), 0.55, 1, 0x9bb0bc);
      if (z >= 480 && z < 800) {
        let a = V(x, roof(z), z),
          b = V(x, roof(z + 16), z + 16);
        solid(a, b, 1.3, 1.55, steel);
        solid(a, V(x, y, z), 0.82, 0.82, steel);
        solid(z < 640 ? a : b, z < 640 ? V(x, k, z + 16) : V(x, y, z), 0.85, 0.85, steel);
        if (z > 496 && z < 784) solid(a, V(-x, b.y, z + 16), 0.67, 0.7, steel);
      }
      if (z % 48 === 0) {
        let a = V(sign * 17.6, y + 9, z);
        solid(a, V(sign * 17.6, y, z), 0.22, 0.22, 0x909ca8);
        solid(a, V(sign * 15, y + 9, z), 0.6, 0.5, 0xffbb65, true);
      }
    }
    if ([96, 192, 288, 384, 480, 800, 896, 992, 1088, 1184].includes(z)) {
      box(group, 0, (y - 8) / 2, z, 13, y - 6, 8, 0x86969d);
      box(group, 0, y - 8, z, 28, 3, 9, 0x97a5b8);
      box(group, 0, 1, z, 20, 4, 14, 0x505f69);
    }
  }
  for (let [a, arr] of m) {
    let ins = new T.InstancedMesh(cube, a, arr.length);
    arr.forEach((v, i) => ins.setMatrixAt(i, v));
    group.add(ins);
  }
  const count = 720,
    body = new T.InstancedMesh(cube, mat(0xffffff), count),
    glass = new T.InstancedMesh(cube, mat(0x142433), count);
  const tail = new T.InstancedMesh(cube, mat(0xffffff, true), count * 2);
  const colors = [0xcbcbcf, 0xa6b3c3, 0x38475c, 0xb9b5ac, 0x356598, 0x525d69, 0xc64d3e];
  for (let i = 0; i < count; i++) {
    body.setColorAt(i, new T.Color(i === 43 ? 0xffc009 : colors[i % 7]));
    tail.setColorAt(i * 2, new T.Color(red));
    tail.setColorAt(i * 2 + 1, new T.Color(0xfff1b3));
  }
  group.add(body, glass, tail);
  for (let obj of [body, glass, tail]) obj.frustumCulled = false;
  function put(mesh, i, x, y, z, w, h, d) {
    o.position.set(x, y, z);
    o.scale.set(w, h, d);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  }
  return (t, pressure) => {
    let per = Math.round(36 + 52 * pressure);
    o.rotation.set(0, 0, 0);
    for (let i = 0; i < per * 8; i++) {
      let lane = Math.floor(i / per),
        dir = lane < 4 ? 1 : -1;
      const z =
          (((i % per) * 1280) / per +
            t * dir * (24 - 20 * pressure) +
            lane * 113 +
            12800 +
            Math.sin(i) * 2) %
          1280,
        x = (3.5 - lane) * 4.35,
        y = deck(z),
        bus = i === 43 || i === per + 27;
      o.rotation.x = -Math.atan(((41 * Math.PI) / 1280) * Math.cos((Math.PI * z) / 1280));
      put(body, i, x, y + (bus ? 1.53 : 0.83), z, bus ? 2.78 : 2.05, bus ? 2.85 : 1.29, bus ? 11 : 4.65);
      put(glass, i, x, y + (bus ? 2 : 1.46), z, bus ? 2.81 : 1.83, bus ? 1.22 : 0.64, bus ? 10 : 2.5);
      for (let k = 0; k < 2; k++) {
        let zz = z + (k ? 1 : -1) * dir * (bus ? 5.54 : 2.38);
        put(tail, 2 * i + k, x, deck(zz) + 0.88, zz, 2.09, 0.55, 0.34);
      }
    }
    body.count = glass.count = per * 8;
    tail.count = per * 16;
    for (const obj of [body, glass, tail]) obj.instanceMatrix.needsUpdate = true;
  };
}
function ferry(s) {
  let f = drawGroup(s);
  for (let side of [-1, 1]) {
    box(f, side * 4, 1, 0, 2.8, 2.6, 33, 0xefeff0);
    let a = box(f, side * 10, 0.45, -36, 1, 0.09, 53, 0x8fcbdd, true);
    a.rotation.y = -side * 0.24;
  }
  box(f, 0, 3, 0, 13, 2, 30, 0xefeae2);
  box(f, 0, 5, 1, 12, 2.6, 24, 0x214667);
  box(f, 0, 6.7, 1, 13, 0.85, 26, 0xfbfcfe);
  box(f, 0, 8, 5, 9, 2.3, 10, 0x365267);
  box(f, 0, 9.4, 5, 10, 0.53, 11, 0xffffff);
  cyl(f, 0, 11, 3, 0.18, 0.18, 6, 0xffffff);
  return f;
}
function route(s, knots, c) {
  let curve = new T.CatmullRomCurve3(knots.map((p) => V(...p))),
    g = drawGroup(s);
  for (let r of [6, 14, 25]) {
    let m = new T.MeshBasicMaterial({
      color: c,
      transparent: true,
      opacity: r === 6 ? 0.98 : r === 14 ? 0.22 : 0.09,
      depthWrite: false,
    });
    add(g, new T.TubeGeometry(curve, 100, r, 8, false), m, 0, 0, 0);
  }
  const dots = Array.from({ length: 7 }, () =>
    add(g, new T.SphereGeometry(10, 10, 8), mat(0xffffff, true), 0, 0, 0),
  );
  return (t, v) => {
    g.visible = v;
    if (v) dots.forEach((a, i) => a.position.copy(curve.getPointAt((t * 0.16 + i / 7) % 1)));
  };
}
export function world() {
  let s = new T.Scene();
  lamps(s);
  let water = landscape(s);
  tower(s);
  let drive = bridge(s);
  let boat = ferry(s),
    second = ferry(s);
  let lines = [
    route(
      s,
      [
        [2200, 60, -1870],
        [1750, 48, -790],
        [1580, 45, -511],
        [1510, 40, 600],
        [1480, 42, 1260],
        [1730, 42, 1650],
      ],
      mint,
    ),
    route(
      s,
      [
        [280, 56, -1350],
        [140, 43, -290],
        [130, 43, 530],
        [30, 54, 1210],
        [200, 54, 1840],
        [435, 60, 2710],
      ],
      0xff865d,
    ),
    route(
      s,
      [
        [1140, 65, -1850],
        [818, 65, -740],
        [524, 65, 60],
        [640, 63, 740],
        [746, 64, 1475],
        [832, 78, 1950],
        [1390, 105, 2610],
      ],
      gold,
    ),
  ];
  return {
    s,
    update(t, plan, pressure = 0.9) {
      water.time.value = t;
      drive(t, pressure);
      boat.position.set(-635 + ((t * 18) % 350), 0, 198 + ((t * 5) % 100));
      boat.rotation.y = 1.31;
      second.position.set(-1100 + ((t * 12) % 400), 0, 460);
      second.rotation.y = 1.6;
      lines.forEach((l, i) => l(t, plan === i + 1 || (plan === 4 && i !== 1)));
    },
  };
}
export { add, box, cyl, beam, mat, drawGroup, lamps, V, gold, mint };
