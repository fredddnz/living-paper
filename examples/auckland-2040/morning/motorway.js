import * as T from 'three';
import { box, drawGroup, beam, add, V, mat } from '../src/world.js';
// Closed, illuminated road tunnel. Positions are in metres.
function coupe(scene, paint) {
  const car = drawGroup(scene),
    wheels = [];
  const skin = new T.MeshPhysicalMaterial({
    color: paint,
    metalness: 0.32,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.13,
  });
  const glass = new T.MeshStandardMaterial({ color: 0x12202a, roughness: 0.16, metalness: 0.34 });
  function loft(rings, m) {
    const verts = [],
      indices = [];
    for (const [z, w, b, h] of rings) {
      for (const [k, j] of [
        [-1, 0],
        [-1, 0.4],
        [-0.95, 0.81],
        [-0.83, 0.96],
        [-0.55, 1],
        [0.55, 1],
        [0.83, 0.96],
        [0.95, 0.81],
        [1, 0.4],
        [1, 0],
      ])
        verts.push(k * w, b + j * h, z);
    }
    for (let j = 0; j < rings.length - 1; j++)
      for (let i = 0; i < 9; i++) {
        const a = j * 10 + i;
        indices.push(a, a + 10, a + 1, a + 1, a + 10, a + 11);
      }
    let g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    m.side = T.DoubleSide;
    add(car, g, m, 0, 0, 0);
  }
  loft(
    [
      [-2.31, 0.84, 0.2, 0.02],
      [-2.3, 0.94, 0.2, 0.44],
      [-2, 0.99, 0.2, 0.53],
      [-1.18, 1, 0.2, 0.68],
      [0.15, 0.94, 0.18, 0.71],
      [1.34, 1.02, 0.19, 0.76],
      [2.05, 0.97, 0.21, 0.71],
      [2.22, 0.93, 0.25, 0.54],
      [2.23, 0.9, 0.25, 0.02],
    ],
    skin,
  );
  loft(
    [
      [-1.22, 0.878, 0.73, 0.04],
      [-0.4, 0.78, 0.775, 0.534],
      [0.6, 0.78, 0.775, 0.557],
      [1.74, 0.91, 0.78, 0.05],
    ],
    glass,
  );
  loft(
    [
      [-0.42, 0.71, 1.24, 0.07],
      [0.15, 0.736, 1.22, 0.15],
      [0.69, 0.72, 1.24, 0.098],
    ],
    skin,
  );
  const lamp = 0xff3117;
  box(car, 0, 0.72, 2.219, 1.86, 0.23, 0.075, 0x100d13);
  box(car, 0, 0.738, 2.265, 1.85, 0.042, 0.05, lamp, true);
  box(car, 0, 0.33, 2.227, 1.63, 0.18, 0.09, 0x0d141c);
  box(car, 0, 0.55, 2.237, 0.44, 0.107, 0.047, 0xf7eee2, true);
  for (let sign of [-1, 1]) {
    box(car, sign * 0.72, 0.766, 2.271, 0.37, 0.109, 0.04, lamp, true);
    box(car, sign * 0.74, 0.617, -2.29, 0.34, 0.068, 0.052, 0xa6edff, true);
    box(car, sign * 0.65, 0.343, 2.29, 0.19, 0.072, 0.04, 0x697984);
    beam(car, V(sign * 0.84, 0.834, -1.06), V(sign * 0.693, 1.31, -0.37), 0.065, paint);
    beam(car, V(sign * 0.69, 1.31, 0.52), V(sign * 0.88, 0.926, 1.67), 0.085, paint);
    box(car, sign * 1.048, 0.926, -0.58, 0.231, 0.094, 0.15, paint);
    for (let z of [-1.44, 1.46]) {
      let hub = drawGroup(car, sign * 0.928, 0.373, z);
      wheels.push(hub);
      for (let [r, l, off, c] of [
        [0.368, 0.24, 0, 0x0c1014],
        [0.269, 0.034, 0.128, 0x677580],
        [0.24, 0.035, 0.145, 0x0e1e29],
        [0.083, 0.04, 0.16, 0xc6ced4],
      ]) {
        let a = add(hub, new T.CylinderGeometry(r, r, l, 32), mat(c), sign * off, 0, 0);
        a.rotation.z = Math.PI / 2;
      }
      for (let i = 0; i < 5; i++) {
        box(hub, sign * 0.166, 0, 0, 0.023, 0.5, 0.024, 0xc5ced8).rotation.x = (i * Math.PI) / 5;
      }
    }
  }
  const shadow = add(
    car,
    new T.PlaneGeometry(2.12, 4.79),
    new T.MeshBasicMaterial({ color: 0x03070b, transparent: true, opacity: 0.79 }),
    0,
    0.016,
    0,
  );
  shadow.rotation.x = -Math.PI / 2;
  const glow = new T.PointLight(0xff2812, 3.5, 4);
  glow.position.set(0, 0.4, 2.59);
  car.add(glow);
  return { car, wheels };
}
export function motorway() {
  const s = new T.Scene();
  s.background = new T.Color(0xffd49d);
  s.fog = new T.FogExp2(0x5c7081, 0.016);
  s.add(new T.HemisphereLight(0xeef7ff, 0x606986, 1.2));
  const a = new T.DirectionalLight(0xffeac7, 2.65);
  a.position.set(3, 5, -7);
  s.add(a);
  const lining = drawGroup(s);
  const bore = add(
    s,
    new T.CylinderGeometry(6.3, 6.3, 265, 56, 1, true),
    new T.MeshStandardMaterial({ color: 0x384455, side: T.BackSide }),
    0,
    1.6,
    -97,
  );
  bore.rotation.x = Math.PI / 2;
  box(s, 0, -0.25, -97, 13, 0.5, 265, 0x202735);
  for (let side of [-1, 1]) {
    box(s, side * 5.25, 1.41, -97, 0.3, 3.1, 265, 0x71808a);
    for (let [x, y, c] of [
      [5, 0.4, 0xffb347],
      [5, 2.65, 0x56c6e5],
      [4.55, 0.01, 0xacc4d4],
      [2.75, 7.15, 0xc9f9ff],
    ]) {
      box(s, side * x, y, -97, 0.085, 0.085, 265, c, true);
    }
  }
  for (let i = -27; i < 5; i++) {
    let z = i * 6;
    for (let side of [-1, 1]) {
      box(lining, side * 5.07, 1.3, z, 0.1, 2.6, 0.12, 0x142535);
      box(lining, side * 3.46, 6.63, z, 0.52, 0.125, 3.9, 0xfff5d6, true);
      box(lining, side * 4.97, 1.1, z, 0.15, 0.45, 0.19, 0xff6e29, true);
    }
    box(lining, 0, 0.022, z, 0.15, 0.019, 2.8, 0xd1e7f1, true);
  }
  const main = coupe(s, 0xffac09),
    others = [0x99afcc, 0xdb4431, 0xcacbd5, 0x237586, 0x495564].map((c) => coupe(s, c));
  main.car.position.x = -1.81;
  const highlight = new T.PointLight(0xfffee1, 68, 14);
  s.add(highlight);
  return {
    s,
    update(t) {
      lining.position.z = (19 * t) % 6;
      highlight.position.set(-1.6, 4.2, -3 + ((19 * t) % 6));
      others.forEach(({ car }, i) =>
        car.position.set(i === 4 ? -1.8 : 1.75, 0, i === 4 ? -20 : -43 + 13 * i + t * 5.6),
      );
      for (const o of [main, ...others]) for (const wheel of o.wheels) wheel.rotation.x = -t * 51;
    },
  };
}
