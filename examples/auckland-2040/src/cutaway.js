import * as T from 'three';
import { add, box, cyl, beam, mat, drawGroup, lamps, V, gold } from './world.js';
export function cutaway() {
  const s = new T.Scene();
  s.background = new T.Color(0x151d22);
  lamps(s);
  const light = new T.PointLight(0xffb846, 55, 30);
  light.position.set(0, 6, 3);
  s.add(light);
  let bg = new T.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(w,1.);}`,
    fragmentShader: `
 varying vec3 w;uniform float time;
 float h(vec2 v){return fract(sin(dot(v,vec2(13.21,46.17)))*20149.4);}
 float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1)),f.x),f.y);}
 void main(){vec2 p=w.xy;float v=n(p*.64)+n(p*2.8)*.32+n(p*12.)*.19+n(p*40.)*.13;
 float y=p.y+.33*v+.41*sin(p.x*.56+p.y*.24);
 vec3 c=mix(vec3(.09,.062,.055),vec3(.42,.36,.295),n(vec2(p.x*.6,y*4.+v*1.7))*v);
 if(y>10.6){float shafts=n(vec2(p.x*2.-p.y*.94+time*.33,time*.12));c=mix(vec3(.012,.088,.118),vec3(.05,.52,.59),smoothstep(10.,14.,y)*(.5+shafts*.55));}
 gl_FragColor=vec4(c,1.);}`,
  });
  add(s, new T.PlaneGeometry(155, 76), bg, 0, 0, -6.5);
  // Open-sided gallery, light strips and precast segments
  const tunnel = drawGroup(s);
  box(tunnel, 0, -0.5, 0, 105, 1, 10, 0x443e3b);
  box(tunnel, 0, 6.82, 0, 105, 0.68, 10, 0x676359);
  box(tunnel, 0, 3, -4.84, 105, 7, 0.2, 0x875f45);
  for (let i = -20; i < 20; i++) {
    const x = i * 2.7;
    for (let j = 0; j < 3; j++) box(tunnel, x, 1 + j * 1.95, -4.65, 2.67, 1.91, 0.12, 0x9b8a79);
    box(tunnel, x, 5.9, -3.8, 2.5, 0.14, 0.35, 0xffdc8e, true);
    box(tunnel, x, 6.35, 1.5, 2.54, 0.12, 0.38, 0xffdd91, true);
    box(tunnel, x, 0.02, 2.9, 1.55, 0.035, 0.14, 0xffefd0, true);
    box(tunnel, x, 6.85, 5.04, 0.026, 0.62, 0.06, 0x383128);
  }
  for (const y of [0.35, 5.34]) box(tunnel, 0, y, -4.43, 105, 0.085, 0.13, 0xffa22d, true);
  box(tunnel, 0, -0.14, 5, 105, 0.15, 0.14, 0xffcf63, true);
  let bus = drawGroup(s);
  const paint = 0xffb40c,
    dark = 0x101e29;
  box(bus, 0, 1.86, 0, 12.4, 2.75, 2.63, paint);
  box(bus, 0, 3.25, 0, 11.8, 0.21, 2.53, 0xffce47);
  box(bus, 0.6, 3.49, 0, 7.8, 0.35, 2.1, 0x575e67);
  box(bus, -5.62, 3.49, 0, 0.63, 0.14, 2, 0xffcb47);
  box(bus, 0, 2.18, 0, 12.45, 1.52, 2.671, dark);
  box(bus, -6.16, 1.89, 0, 0.22, 2.24, 2.44, 0x142639);
  for (let i = 0; i < 10; i++) {
    const x = -5.42 + i * 1.21;
    box(bus, x, 2.15, 1.346, 1.14, 1.29, 0.016, i === 0 ? 0x375362 : 0x45474a);
    box(bus, x, 2.72, 1.362, 1.08, 0.029, 0.02, 0xffcd7b, true);
    if (i === 1 || i === 6) {
      box(bus, x, 1.61, 1.376, 1.16, 2.26, 0.024, dark);
      for (let dx of [-0.255, 0.255]) box(bus, x + dx, 1.63, 1.401, 0.431, 1.9, 0.018, 0x334650);
    } else {
      let y = 2 + Math.sin(i) * 0.083;
      let head = add(bus, new T.SphereGeometry(0.18, 12, 8), mat(0x172129), x - 0.11, y + 0.12, 1.38);
      head.scale.y = 1.17;
      box(bus, x - 0.02, y - 0.256, 1.385, 0.46, 0.42, 0.048, dark);
      box(bus, x + 0.24, 1.73, 1.4, 0.13, 0.61, 0.04, 0x132331);
    }
  }
  for (let x of [-4.03, 3.93]) {
    for (let [r, z, col] of [
      [0.59, 1.32, 0x0e1216],
      [0.359, 1.46, 0xd2d3cc],
      [0.236, 1.49, 0x46505a],
      [0.118, 1.53, 0xcfcfcf],
    ]) {
      let wheel = cyl(bus, x, 0.61, z, r, r, z < 1.4 ? 0.25 : 0.05, col);
      wheel.rotation.x = Math.PI / 2;
    }
  }
  box(bus, -6.24, 0.82, 0, 0.22, 0.26, 2.51, 0xfff8df, true);
  box(bus, 6.16, 1.12, 1.3, 0.15, 0.91, 0.09, 0xff351a, true);
  box(bus, 0, 0.48, 1.34, 6.28, 0.093, 0.05, dark);
  box(bus, -0.47, 1.17, 1.36, 1.83, 0.085, 0.044, 0xf6efa3, true);
  const shadow = new T.MeshBasicMaterial({ color: 0x010408, transparent: true, opacity: 0.52 });
  add(bus, new T.PlaneGeometry(13.1, 3.85), shadow, 0, 0.042, 0).rotation.x = -Math.PI / 2;
  return {
    s,
    update(t) {
      bg.uniforms.time.value = t;
      tunnel.position.x = (t * 10) % 2.7;
      bus.position.x = 2.25 - 4.8 * t;
      bus.position.y = Math.sin(t * 39) * 0.022;
      light.position.x = bus.position.x;
    },
  };
}
