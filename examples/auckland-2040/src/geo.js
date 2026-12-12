import * as T from 'three';
import data from './harbour.json';
const { S, water, ways, blocks } = data;
export function landscape(scene) {
  const c = document.createElement('canvas');
  c.width = c.height = 4096;
  let ctx = c.getContext('2d');
  ctx.scale(1024 / S, 1024 / S);
  ctx.translate(2 * S, S);
  ctx.fillStyle = '#192f3a';
  ctx.fillRect(-2 * S, -S, 4 * S, 4 * S);
  function path(p) {
    ctx.moveTo(p[0], p[1]);
    for (let j = 2; j < p.length; j += 2) ctx.lineTo(p[j], p[j + 1]);
  }
  for (let [k, b, p] of ways) {
    if (b) continue;
    ctx.beginPath();
    path(p);
    ctx.strokeStyle = ['#304454', '#385261', '#46525a', '#756450', '#956542', '#da934c'][k];
    ctx.lineWidth = [4, 6, 7, 8, 10, 12][k];
    ctx.stroke();
    if (k > 1) {
      ctx.strokeStyle = '#fff0ae';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }
  for (let a = -2; a <= 1; a++)
    for (let b = -1; b <= 2; b++) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(a * S - 0.6, b * S - 0.6, S + 1.2, S + 1.2);
      ctx.clip();
      ctx.beginPath();
      for (const [x, y, p] of water)
        if (x === a && y === b) {
          path(p);
          ctx.closePath();
        }
      ctx.strokeStyle = '#82b2b6';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#0000ff';
      ctx.fill('nonzero');
      ctx.restore();
    }
  const map = new T.CanvasTexture(c);
  map.flipY = false;
  map.anisotropy = 4;
  const uni = { time: { value: 0 }, map: { value: map }, line: { value: 0 } };
  const ground = new T.Mesh(
    new T.PlaneGeometry(45000, 45000),
    new T.ShaderMaterial({
      uniforms: uni,
      vertexShader: `
 varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
      fragmentShader: `uniform sampler2D map;uniform float time;varying vec3 w;
 float hash(vec2 p){return fract(sin(dot(p,vec2(31.431,57.421)))*42123.11);}
 float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);}
 void main(){
 vec2 u=w.xz/7831.238+vec2(.5,.25);
 vec3 m=texture2D(map,u).rgb;
 float d=distance(w,cameraPosition);float fog=smoothstep(2300.,7600.,d);
 float water=step(.67,m.b);
 if(any(lessThan(u,vec2(0)))||any(greaterThan(u,vec2(1))))water=1.;
 vec3 v=normalize(w-cameraPosition);
 float n=noise(w.xz*vec2(.061,.124)+vec2(time*.53,time))*.65+noise(w.zx*vec2(.051,.013)-time*.4)*.35;
 float band=pow(max(dot(normalize(v.xz),normalize(vec2(.52,1.))),0.),22.);
 vec3 ocean=mix(vec3(.027,.15,.212),vec3(.16,.345,.43),n*n)+vec3(.23,.20,.21)*pow(1.-abs(v.y),4.);
 ocean+=vec3(.91,.44,.23)*band*pow(n,4.)*1.35;
 vec3 col=mix(m,ocean,water);gl_FragColor=vec4(mix(col,vec3(.98,.638,.42),fog),1.);
 }`,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const sky = new T.Mesh(
    new T.SphereGeometry(20500, 48, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `
 varying vec3 w;void main(){vec3 d=normalize(w);float h=max(0.,d.y);vec3 c=mix(vec3(.98,.638,.42),vec3(.27,.39,.56),smoothstep(0.,.20,h));c=mix(c,vec3(.022,.095,.17),smoothstep(.18,.69,h));float sun=distance(d,normalize(vec3(.52,.081,1.)));c+=smoothstep(.0,.04,h)*vec3(1.,.67,.36)*(.38*exp(-sun*6.)+1.-smoothstep(.021,.022,sun)); float a=atan(d.x,d.z);float clouds=sin(a*8.+h*88.)*.14+sin(a*21.-h*40.)*.15+sin(a*35.+h*240.)*.11+sin(a*4.+h*30.)*.35;c+=vec3(.098,.072,.069)*smoothstep(.02,.07,h)*(clouds);gl_FragColor=vec4(c,1.);}`,
    }),
  );
  scene.add(sky);
  const pos = [],
    attr = [],
    uv = [];
  function v(x, y, z, u, col, shade) {
    pos.push(x, y, z);
    uv.push(u, y);
    attr.push(col, shade);
  }
  for (let [h, x, z, p] of blocks) {
    if (Math.hypot(x - 1216, z - 2403) < 24 || p.length > 500) continue;
    const f = Math.abs(Math.sin(x * 0.78 + z * 0.023)),
      base =
        h + Math.max(0, Math.min(36, (z - 1950) * 0.058)) * Math.max(0, 1 - Math.abs(x - 1300) / 1300);
    const points = [];
    for (let j = 0; j < p.length; j += 2) points.push(new T.Vector2(p[j], p[j + 1]));
    const roof = T.ShapeUtils.triangulateShape(points, []);
    for (let tri of roof) for (let i of tri) v(points[i].x, base, points[i].y, 0, f, 2);
    for (let j = 0; j < p.length; j += 2) {
      let a = p[j],
        b = p[j + 1],
        c = p[(j + 2) % p.length],
        d = p[(j + 3) % p.length];
      const len = Math.hypot(c - a, d - b);
      if (len < 0.2) continue;
      const s = ((c - a) * 0.25) / len + ((d - b) * 0.35) / len + 0.5;
      for (let k of [0, 1, 2, 0, 2, 3]) {
        let right = k === 1 || k === 2;
        v(right ? c : a, k > 1 ? base : 0, right ? d : b, right ? len : 0, f, s);
      }
    }
  }
  let g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('data', new T.Float32BufferAttribute(attr, 2));
  let mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader: `attribute vec2 data;varying vec2 U,A;varying vec3 w;
 void main(){w=position;U=uv;A=data;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 U,A;varying vec3 w;
 void main(){float f=A.x; vec3 c=mix(vec3(.055,.09,.145),vec3(.33,.446,.51),A.y*(.52+.45*f));vec2 cell=U/vec2(3.1,3.75);vec2 q=fract(cell);
 if(A.y>1.5)c=vec3(.23,.31,.357)+vec3(.19,.13,.06)*f;
 else{float r=fract(sin(dot(floor(cell),vec2(21.21,67.8))+f*200.)*4301.);float win=step(.17,q.x)*step(.24,q.y)*step(q.y,.86);
 c+=win*vec3(.044,.08,.11);if(r>.72)c=mix(c,mix(vec3(.67,.84,.95),vec3(1.,.72,.36),step(.28,f)),win*(.5+.5*r));
 c*=.68+.32*smoothstep(0.,22.,w.y);}
 gl_FragColor=vec4(mix(c,vec3(.98,.638,.42),smoothstep(2300.,7600.,distance(cameraPosition,w))),1.);}`,
  });
  scene.add(new T.Mesh(g, mat));
  return uni;
}
