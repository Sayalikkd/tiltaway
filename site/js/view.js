// Everything you see. Facades are coloured by the direction they face, so
// whichever colour fills the bottom of the screen tells you which way is down.
import * as T from '../vendor/three.module.min.js';
import { boxes, trees, L, PITCH, raycast, wrap } from './city.js';

const C = (h) => new T.Color(h);
export const FACE = { px: '#ff6f59', nx: '#14a697', pz: '#ffbd33', nz: '#4a5be0' };
const FOG = '#ffdcc4', LIME = '#d4ff3a', PINK = '#ff35c8', INK = '#1d1a33';
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const ease = (k, dt) => 1 - Math.exp(-k * dt);

// ---------- small geometry kit: coloured parts merged into one mesh ----------
function merge(parts) {
  const pos = [], nor = [], col = [];
  for (const [g0, color, x = 0, y = 0, z = 0] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0; g.translate(x, y, z);
    const c = C(color), a = g.attributes.position;
    for (let i = 0; i < a.count; i++) {
      pos.push(a.getX(i), a.getY(i), a.getZ(i));
      nor.push(g.attributes.normal.getX(i), g.attributes.normal.getY(i), g.attributes.normal.getZ(i));
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  return g;
}
const box = (w, h, d) => new T.BoxGeometry(w, h, d);
function profile(pts, width, bevel = 0.12) {           // side view (z forward, y up) pulled across the car
  const s = new T.Shape(pts.map(([z, y]) => new T.Vector2(z, y)));
  const g = new T.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.translate(0, 0, -(width - bevel * 2) / 2); g.rotateY(-Math.PI / 2);
  return g;
}
const wheel = (r = 0.46, w = 0.42) => { const g = new T.CylinderGeometry(r, r, w, 12); g.rotateZ(Math.PI / 2); return g; };
function carGeo(kind) {
  const b = -1.2, parts = [];                          // ground sits at -1.2
  const hero = kind === 'player', mag = kind === 'mag', cop = kind === 'cop';
  const paint = '#ffffff';
  if (hero) {
    parts.push([profile([[-2.25, b + .35], [-2.3, b + .95], [-1.2, b + 1.08], [1.0, b + .86], [2.35, b + .52], [2.35, b + .32]], 2.1), '#fff8ec']);
    parts.push([profile([[-1.7, b + 1.0], [-.95, b + 1.5], [.15, b + 1.48], [1.2, b + .84]], 1.6), INK]);
    parts.push([box(.5, .03, 2.1), INK, 0, b + .99, 1.3], [box(.5, .05, 1.2), LIME, 0, b + 1.6, -.4]);
    parts.push([box(2.2, .08, .5), INK, 0, b + 1.42, -2.15], [box(.1, .4, .3), INK, .8, b + 1.2, -2.1], [box(.1, .4, .3), INK, -.8, b + 1.2, -2.1]);
    parts.push([box(1.9, .14, .06), '#ff3d5a', 0, b + .82, -2.44]);
    parts.push([box(.5, .12, .06), '#ffffff', .7, b + .58, 2.48], [box(.5, .12, .06), '#ffffff', -.7, b + .58, 2.48]);
  } else {
    const h = mag ? .25 : 0;
    parts.push([profile([[-2.2, b + .35], [-2.25, b + 1.0 + h], [2.05, b + .95 + h], [2.25, b + .7], [2.25, b + .35]], mag ? 2.2 : 2), mag ? '#2a2740' : paint]);
    parts.push([profile([[-1.6, b + .95 + h], [-1.2, b + 1.55 + h], [.35, b + 1.55 + h], [1.05, b + .95 + h]], 1.7), mag ? '#12101f' : '#2c3350']);
    if (cop) parts.push([box(2.12, .34, 1.5), '#2b4bd6', 0, b + .72, 0]);
    if (mag) parts.push([box(2.35, .2, 3.4), '#ff3d5a', 0, b + .72, 0], [box(1.9, .5, .3), '#55506e', 0, b + .6, 2.45]);
    if (cop || mag) parts.push([box(1.3, .1, .4), '#111', 0, b + 1.6 + h, -.4]);
    parts.push([box(.5, .16, .06), '#fff6d0', .65, b + .75, 2.38], [box(.5, .16, .06), '#fff6d0', -.65, b + .75, 2.38]);
    parts.push([box(.5, .16, .06), '#e0314d', .65, b + .82, -2.38], [box(.5, .16, .06), '#e0314d', -.65, b + .82, -2.38]);
  }
  for (const x of [-.95, .95]) for (const z of [-1.4, 1.4]) {
    parts.push([wheel(), '#17152a', x, b + .46, z], [wheel(.24, .46), hero ? LIME : mag ? '#ff3d5a' : '#b9b4c8', x, b + .46, z]);
  }
  return merge(parts);
}

// ---------- shaders ----------
const cityMat = () => new T.ShaderMaterial({
  uniforms: {
    px: { value: C(FACE.px) }, nx: { value: C(FACE.nx) }, pz: { value: C(FACE.pz) }, nz: { value: C(FACE.nz) },
    roof: { value: C('#fff1dc') }, fog: { value: C(FOG) }, up: { value: V(0, 1, 0) }, tilt: { value: 0 }, time: { value: 0 },
  },
  vertexShader: `
    attribute float seed; varying vec3 vP, vN, vH, vL, vW; varying float vS;
    void main(){
      vec3 sc = vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]);
      vL = position * sc; vH = sc * .5; vN = normal; vS = seed;
      vec4 p = instanceMatrix * vec4(position,1.); vP = p.xyz;
      vec4 w = modelMatrix * p; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform vec3 px,nx,pz,nz,roof,fog,up; uniform float tilt,time;
    varying vec3 vP,vN,vH,vL,vW; varying float vS;
    float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
    void main(){
      vec3 n = vN, c; vec2 uv; float edge, top=1e3;
      if(abs(n.y)>.5){ c = roof*(n.y>0.?1.:.6); uv = vP.xz; edge=min(vH.x-abs(vL.x),vH.z-abs(vL.z)); }
      else if(abs(n.x)>.5){ c = n.x>0.?px:nx; uv = vP.zy; edge=vH.z-abs(vL.z); top=vH.y-vL.y; }
      else { c = n.z>0.?pz:nz; uv = vP.xy; edge=vH.x-abs(vL.x); top=vH.y-vL.y; }
      if(abs(n.y)<.5){
        c *= .9 + .2*vS;
        vec2 cs = vec2(3.1 + floor(vS*3.)*.6, 3.7), g = uv/cs, f = fract(g), id = floor(g);
        float a = fwidth(g.x)+fwidth(g.y), s = .02 + a*.7;
        vec2 w = smoothstep(vec2(.17,.24)-s, vec2(.17,.24)+s, f) * (1.-smoothstep(vec2(.83,.8)-s, vec2(.83,.8)+s, f));
        float win = mix(w.x*w.y, .36, smoothstep(.45,1.1,a));
        float lit = step(.86, hash(id+floor(vS*91.)));
        vec3 glass = mix(c*.5+vec3(.01,.01,.05), vec3(1.,.93,.74), lit*(1.-smoothstep(.3,.9,a)));
        c = mix(c, glass, win*.85*step(1.1,top)*step(.8,edge));
        if(top<1.1) c = mix(roof,c,.15);
        float gy = vW.y; c *= mix(.62,1.,smoothstep(0.,9.,gy));
      } else {
        c = mix(c*.8, c, smoothstep(.5,.75,edge));
        vec2 f=abs(fract(uv/6.)-.5); c *= 1.-.05*smoothstep(.47,.49,max(f.x,f.y));
      }
      float floorK = step(.9,dot(n,up));
      float along = dot(vW, abs(up.x)>.5?vec3(0.,1.,0.):vec3(0.,1.,0.));
      vec3 lift = c*1.22+.04;
      lift += .16*smoothstep(.94,1.,fract(along/22.-time*.9));
      c = mix(c, mix(c*.7, lift, floorK), tilt);
      float d = length(vW-cameraPosition);
      c = mix(c, fog, smoothstep(60.,232.,d));
      gl_FragColor = vec4(c,1.);
      #include <colorspace_fragment>
    }`,
});
const groundMat = () => new T.ShaderMaterial({
  uniforms: { fog: { value: C(FOG) }, road: { value: C('#3d3956') }, walk: { value: C('#d9cad0') }, lot: { value: C('#efdccb') }, line: { value: C('#fff1dc') }, tilt: { value: 0 }, sh: { value: V(0, 1, 0) } },
  vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
  fragmentShader: `
    uniform vec3 fog,road,walk,lot,line; uniform float tilt; varying vec3 vW;
    float band(float a,float b,float x,float s){ return smoothstep(a-s,a+s,x)*(1.-smoothstep(b-s,b+s,x)); }
    void main(){
      vec2 p = mod(vW.xz+30.,60.)-30., q = abs(p);
      float s = .03 + fwidth(vW.x)*.5 + fwidth(vW.z)*.5;
      float m = min(q.x,q.y), M = max(q.x,q.y);
      vec3 c = mix(road, walk, smoothstep(9.-s,9.+s,m));
      c = mix(c, lot, smoothstep(11.-s,11.+s,m));
      float curb = band(8.8,9.15,m,s); c = mix(c, line*.9, curb);
      float fade = 1.-smoothstep(.5,2.5,s);
      float inRoad = 1.-step(9.,m), out1 = step(13.5,M);
      float alongC = q.x<q.y ? vW.z : vW.x;
      c = mix(c, line, inRoad*out1*fade*(1.-smoothstep(.13-s*.3,.13+s,m))*step(.5,fract(alongC/6.)));
      float zebra = inRoad*band(10.2,12.8,M,s)*step(.5,fract((q.x<q.y?vW.x:vW.z)/1.8));
      c = mix(c, line, zebra*fade*.9);
      c *= 1.-.28*tilt;
      c = mix(c, fog, smoothstep(60.,232.,length(vW-cameraPosition)));
      gl_FragColor = vec4(c,1.);
      #include <colorspace_fragment>
    }`,
});
const skyMat = () => new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false,
  uniforms: { fog: { value: C(FOG) }, mid: { value: C('#ffc3a8') }, top: { value: C('#6db5ea') } },
  vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform vec3 fog,mid,top; varying vec3 d;
    void main(){ vec3 n=normalize(d); float h=n.y;
      vec3 c=mix(fog,mid,smoothstep(.02,.2,h)); c=mix(c,top,smoothstep(.16,.75,h));
      float s=dot(n,normalize(vec3(.45,.34,-.82))); c=mix(c,vec3(1.,.95,.8),smoothstep(.985,.988,s));
      c+=vec3(.3,.14,.02)*pow(max(s,0.),14.);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`,
});

const PAINT = ['#f4efe6', '#ffd166', '#ef6f6c', '#7bb8c9', '#a7c957', '#b9a7d9', '#5b5f7a'].map(C);
const DARK = C('#2a2632'), WHITE = C('#ffffff');
const CAP = 80, BITS = 420;

export class View {
  constructor(canvas) {
    const r = (this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    this.ratio = Math.min(devicePixelRatio || 1, 1.75);
    r.setPixelRatio(this.ratio);
    const s = (this.scene = new T.Scene());
    s.fog = new T.Fog(FOG, 60, 232);
    this.cam = new T.PerspectiveCamera(70, 1, 0.3, 520);
    s.add(new T.HemisphereLight('#ffffff', '#b58fa8', 2.1));
    const sun = new T.DirectionalLight('#fff0d8', 2.2); sun.position.set(0.45, 0.8, -0.5); s.add(sun);

    this.sky = new T.Mesh(new T.SphereGeometry(400, 24, 16), skyMat()); this.sky.frustumCulled = false; this.sky.renderOrder = -1; s.add(this.sky);
    this.ground = new T.Mesh(new T.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), groundMat()); s.add(this.ground);

    // one set of building instances, drawn at the four repeats around the player
    const geo = box(1, 1, 1);
    const seeds = new Float32Array(boxes.length);
    const base = new T.InstancedMesh(geo, (this.cityMat = cityMat()), boxes.length);
    const m = new T.Matrix4();
    boxes.forEach((b, i) => {
      m.makeScale(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0).setPosition((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      base.setMatrixAt(i, m); seeds[i] = (i * 0.618) % 1;
    });
    geo.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 1));
    const tg = merge([[new T.CylinderGeometry(.2, .3, 2.4, 5), '#6b4a4a', 0, 1.2, 0], [new T.IcosahedronGeometry(2.1, 0), '#3f9d6b', 0, 4, 0], [new T.IcosahedronGeometry(1.4, 0), '#57b87d', .8, 5.2, .4]]);
    const tb = new T.InstancedMesh(tg, new T.MeshLambertMaterial({ vertexColors: true, flatShading: true }), trees.length);
    trees.forEach(([x, z], i) => tb.setMatrixAt(i, m.makeRotationY(i).setPosition(x, 0, z)));
    this.copies = [0, 1, 2, 3].map(() => {
      const g = new T.Group();
      for (const src of [base, tb]) {
        const c = new T.InstancedMesh(src.geometry, src.material, src.count);
        c.instanceMatrix = src.instanceMatrix; c.frustumCulled = false; g.add(c);
      }
      s.add(g); return g;
    });

    const cm = new T.MeshLambertMaterial({ vertexColors: true });
    const inst = (g, mat, n) => { const x = new T.InstancedMesh(g, mat, n); x.frustumCulled = false; x.count = 0; s.add(x); return x; };
    this.fleet = { traffic: inst(carGeo('traffic'), cm, CAP), cop: inst(carGeo('cop'), cm, CAP), mag: inst(carGeo('mag'), cm, CAP) };
    for (const k in this.fleet) for (let i = 0; i < CAP; i++) this.fleet[k].setColorAt(i, WHITE);
    this.red = inst(box(.55, .28, .4), new T.MeshBasicMaterial({ color: '#ff2348' }), CAP);
    this.blue = inst(box(.55, .28, .4), new T.MeshBasicMaterial({ color: '#2f7bff' }), CAP);
    this.hero = new T.Mesh(carGeo('player'), cm); this.hero.frustumCulled = false; s.add(this.hero);

    // blob shadows always land on whatever is "down" right now
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 6, 32, 32, 32);
    gr.addColorStop(0, 'rgba(20,14,40,.62)'); gr.addColorStop(1, 'rgba(20,14,40,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.shadow = inst(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), CAP);

    const lime = (o = 1) => new T.MeshBasicMaterial({ color: LIME, transparent: o < 1, opacity: o, side: T.DoubleSide, depthWrite: o === 1, fog: false });
    this.ring = new T.Mesh(new T.RingGeometry(1.6, 2.1, 28).rotateX(-Math.PI / 2), lime(.95)); s.add(this.ring);

    this.vault = new T.Group();
    this.vault.add(new T.Mesh(new T.TorusGeometry(5, .45, 6, 28), lime()));
    this.safe = new T.Mesh(merge([[box(3, 3, 3), INK], [box(3.2, .5, 3.2), LIME], [box(.5, 3.2, 3.2), LIME]]), new T.MeshBasicMaterial({ vertexColors: true, fog: false }));
    this.vault.add(this.safe);
    const beam = new T.Mesh(new T.CylinderGeometry(.5, .5, 60, 6).rotateX(Math.PI / 2).translate(0, 0, 30), lime(.28)); this.vault.add(beam);
    s.add(this.vault);
    // the hideout: a pink column you can see over the rooftops, with a sign at street level
    const pink = (o = 1) => new T.MeshBasicMaterial({ color: PINK, transparent: o < 1, opacity: o, side: T.DoubleSide, depthWrite: o === 1, fog: false });
    this.drop = new T.Group();
    this.drop.add(new T.Mesh(new T.CylinderGeometry(9, 9, 170, 28, 1, true).translate(0, 85, 0), pink(.24)));
    this.drop.add(new T.Mesh(new T.CylinderGeometry(3, 3, 170, 16, 1, true).translate(0, 85, 0), pink(.3)));
    this.drop.add(new T.Mesh(new T.RingGeometry(9, 11, 40).rotateX(-Math.PI / 2).translate(0, .12, 0), pink()));
    this.pulse = new T.Mesh(new T.RingGeometry(.86, 1, 40).rotateX(-Math.PI / 2).translate(0, .14, 0), pink(.8)); this.drop.add(this.pulse);
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 256;
    const tex = new T.CanvasTexture(sc); tex.colorSpace = T.SRGBColorSpace;
    const paint = () => {
      const c = sc.getContext('2d'); c.clearRect(0, 0, 512, 256); c.fillStyle = PINK; c.beginPath(); c.roundRect(8, 8, 496, 196, 34); c.fill();
      c.beginPath(); c.moveTo(216, 200); c.lineTo(296, 200); c.lineTo(256, 252); c.fill();
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = INK; c.font = '84px Bungee, sans-serif'; c.fillText('CASH IN', 256, 84); c.font = '42px Bungee, sans-serif'; c.fillText('HIDEOUT', 256, 158); tex.needsUpdate = true;
    };
    paint(); if (document.fonts) document.fonts.load('84px Bungee').then(paint).catch(() => {});
    this.sign = new T.Sprite(new T.SpriteMaterial({ map: tex, fog: false, depthTest: false })); this.sign.scale.set(15, 7.5, 1); this.sign.position.y = 13; this.sign.renderOrder = 5; this.drop.add(this.sign);
    // arrows painted on the road, and one over the car
    const chev = new T.Shape([[0, 2], [2.3, -.4], [2.3, -2], [0, .4], [-2.3, -2], [-2.3, -.4]].map(([x, y]) => new T.Vector2(x, y)));
    this.trail = inst(new T.ShapeGeometry(chev).rotateX(-Math.PI / 2).rotateY(Math.PI), new T.MeshBasicMaterial({ color: LIME, side: T.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -6 }), 30);
    const ar = new T.Shape([[0, 1.5], [1.15, .1], [.45, .1], [.45, -1.2], [-.45, -1.2], [-.45, .1], [-1.15, .1]].map(([x, y]) => new T.Vector2(x, y)));
    this.arrow = new T.Mesh(new T.ExtrudeGeometry(ar, { depth: .3, bevelEnabled: false }).rotateX(Math.PI / 2), new T.MeshBasicMaterial({ color: LIME, fog: false }));
    const edge = new T.Mesh(this.arrow.geometry, new T.MeshBasicMaterial({ color: INK, side: T.BackSide, fog: false })); edge.scale.set(1.22, 1.6, 1.22); edge.position.y = .08; this.arrow.add(edge); this.arrow.scale.setScalar(.74); s.add(this.arrow);
    this.loot = new T.Mesh(merge([[box(1.1, .7, .9), '#3a7d44'], [box(1.14, .16, .94), LIME]]), new T.MeshLambertMaterial({ vertexColors: true })); this.loot.position.set(0, .85, -1.1); this.hero.add(this.loot);
    s.add(this.drop);

    // debris obeys the tilt too
    this.bits = inst(box(1, 1, 1), new T.MeshBasicMaterial(), BITS);
    this.bit = Array.from({ length: BITS }, () => ({ p: V(), v: V(), life: 0, max: 1, size: 1, smoke: false }));
    for (let i = 0; i < BITS; i++) this.bits.setColorAt(i, WHITE);
    this.bi = 0;
    this.bits.count = BITS;

    const n = 90, lp = new Float32Array(n * 6);
    this.streak = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(lp, 3)), new T.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.streak.frustumCulled = false; s.add(this.streak);
    this.seeds = Array.from({ length: n }, () => V(Math.random() * 60, Math.random() * 60, Math.random() * 60));

    this.off = V(0, 5, 10); this.cup = V(0, 1, 0); this.look = V(0, 0, -6); this.fallK = 0; this.shake = 0; this.kick = 0; this.tiltK = 0; this.t = 0;
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
  }
  burst(p, n, speed, colors, size = 0.5, life = 0.9, smoke = false, dir = null) {
    for (let i = 0; i < n; i++) {
      size = Math.min(size, 2); const b = this.bit[this.bi], k = this.bi; this.bi = (this.bi + 1) % BITS;
      b.p.copy(p);
      b.v.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize().multiplyScalar(speed * (.4 + Math.random() * .8));
      if (dir) b.v.addScaledVector(dir, speed * .6);
      b.max = b.life = life * (.6 + Math.random() * .7); b.size = size * (.6 + Math.random() * .8); b.smoke = smoke;
      this.bits.setColorAt(k, C(colors[Math.floor(Math.random() * colors.length)]));
    }
    this.bits.instanceColor.needsUpdate = true;
  }
  snapCamera(g) { this.fallK = 0; this.off.copy(g.player.f).multiplyScalar(-8.5).addScaledVector(g.U, 3.8); this.cup.copy(g.U); this.look.copy(g.player.f).multiplyScalar(7); }

  render(g, dt, input) {
    this.t += dt;
    const p = g.player, cam = this.cam, m = new T.Matrix4(), q = new T.Quaternion(), one = V(1, 1, 1), tmp = V();
    this.tiltK += ((g.tilted ? 1 : 0) - this.tiltK) * ease(9, dt);

    // ---- camera
    const speed = p.v.length();
    const high = p.ground ? 0 : g.shadowAt(p.p);
    if (g.attract) {
      const a = this.t * 0.07;
      const want = V(Math.sin(a) * 34, 20 + Math.sin(a * 1.7) * 6, Math.cos(a) * 34);
      cam.position.copy(p.p).add(want);
      const up = V(0, 1, 0).addScaledVector(g.U, g.tilted ? .55 : 0).normalize();
      this.cup.lerp(up, ease(2.5, dt)).normalize();
      cam.up.copy(this.cup); cam.lookAt(tmp.copy(p.p).add(V(0, 16, 0)));
      this.off.copy(want);
    } else {
      const falling = !p.ground && !g.over && (g.tilted ? high > 5 : high > 13);
      this.fallK += ((falling ? 1 : 0) - this.fallK) * ease(falling ? 6 : 8, dt);
      const k = this.fallK, U = g.U;
      const want = V().addScaledVector(p.f, -9.6 * (1 - k) - 2.5 * k).addScaledVector(U, 4.5 * (1 - k) + 14 * k);
      if (Math.abs(U.y) < .5) want.y += 3 * k;
      this.off.lerp(want, ease(9, dt));
      const look = V().addScaledVector(p.f, 8 * (1 - k) + 2 * k).addScaledVector(U, -.6 * (1 - k) - 18 * k);
      this.look.lerp(look, ease(10, dt));
      const up = V().copy(U).multiplyScalar(1 - k * .85).addScaledVector(p.f, k).normalize();
      this.cup.lerp(up, ease(8, dt)).normalize();
      const d = tmp.copy(this.off); d.y = Math.max(d.y, 1 - p.p.y); const len = d.length(); d.divideScalar(len);
      const free = raycast(p.p, d, len + .8);
      cam.position.copy(p.p).addScaledVector(d, Math.max(1.6, Math.min(len, free - .8)));
      if (cam.position.y < .8) cam.position.y = .8;
      if (this.shake > .01) cam.position.add(V(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(this.shake));
      cam.up.copy(this.cup);
      cam.lookAt(tmp.copy(p.p).add(this.look));
      if (p.ground) cam.rotateZ(-(input.steer || 0) * Math.min(1, speed / 40) * .05);
    }
    this.shake *= Math.exp(-6 * dt); this.kick *= Math.exp(-3.5 * dt);
    const fov = (cam.aspect < 1 ? 80 : 66) + Math.min(30, speed * .33) + this.kick;
    cam.fov += (fov - cam.fov) * ease(6, dt); cam.updateProjectionMatrix();

    // ---- world follows the player
    const cx = Math.floor((p.p.x - L / 2) / L), cz = Math.floor((p.p.z - L / 2) / L);
    this.copies.forEach((c, i) => c.position.set((cx + (i & 1)) * L, 0, (cz + (i >> 1)) * L));
    this.sky.position.copy(cam.position);
    this.ground.position.set(Math.round(p.p.x / PITCH) * PITCH, 0, Math.round(p.p.z / PITCH) * PITCH);
    const cu = this.cityMat.uniforms;
    if (g.tilted) cu.up.value.copy(g.U);
    cu.tilt.value = this.tiltK; cu.time.value = this.t; this.ground.material.uniforms.tilt.value = this.tiltK;

    // ---- cars
    this.hero.visible = !g.attract;
    this.hero.position.copy(p.p); this.hero.quaternion.copy(p.q);
    if (p.ground && !g.over) {
      const lat = Math.max(-1, Math.min(1, (input.steer || 0) * speed / 45));
      this.hero.quaternion.multiply(q.setFromEuler(new T.Euler(-(input.gas || 0) * .03, -lat * (p.sliding ? .34 : .08), lat * .07)));
    }
    const n = { traffic: 0, cop: 0, mag: 0 }; let sh = 0, rb = 0;
    const shade = (pos, size) => {
      if (sh >= CAP) return;
      const d = g.shadowAt(pos); if (d > 60) return;
      q.setFromUnitVectors(V(0, 1, 0), g.U);
      const s = size * (1 + d * .05) * Math.max(0, 1 - d / 60);
      this.shadow.setMatrixAt(sh++, m.compose(tmp.copy(pos).addScaledVector(g.down, d - .06), q, V(s, s, s)));
    };
    const on = Math.floor(this.t * 7) % 2;
    for (const c of g.cars) {
      const f = this.fleet[c.type], i = n[c.type]++;
      const s = c.state === 'wreck' ? Math.max(.01, Math.min(1, 6 - c.t)) : 1;
      f.setMatrixAt(i, m.compose(c.p, c.q, one.set(s, s, s)));
      f.setColorAt(i, c.state === 'wreck' ? DARK : c.type === 'traffic' ? PAINT[c.color] : WHITE);
      if (c.p.distanceToSquared(p.p) < 8000) shade(c.p, 5.2);
      if (c.type !== 'traffic' && c.state !== 'wreck') {
        const y = c.type === 'mag' ? .85 : .6;
        for (const [mesh, x, lit] of [[this.red, .38, on], [this.blue, -.38, !on]]) {
          const k = lit ? 1.5 : .6;
          mesh.setMatrixAt(rb, m.compose(tmp.set(x, y, -.4).applyQuaternion(c.q).add(c.p), c.q, V(k, k, k)));
        }
        rb++;
      }
      if (c.state === 'wreck' && c.t < 3 && Math.random() < .25) this.burst(c.p, 1, 2, ['#5a5268', '#8b8296'], 1.1, 1.3, true);
    }
    if (!g.attract) shade(p.p, 5.6);
    for (const k in this.fleet) { this.fleet[k].count = n[k]; this.fleet[k].instanceMatrix.needsUpdate = true; this.fleet[k].instanceColor.needsUpdate = true; }
    for (const x of [this.red, this.blue]) { x.count = rb; x.instanceMatrix.needsUpdate = true; }
    this.shadow.count = sh; this.shadow.instanceMatrix.needsUpdate = true;

    // ---- where you are about to land
    this.ring.visible = !p.ground && !g.over && !g.attract && high > 4 && high < 139;
    if (this.ring.visible) {
      this.ring.position.copy(p.p).addScaledVector(g.down, high - .15);
      this.ring.quaternion.setFromUnitVectors(V(0, 1, 0), g.U);
      this.ring.scale.setScalar(1.3 + high * .035 + Math.sin(this.t * 14) * .12);
    }
    if (p.sliding && Math.random() < .8) this.burst(tmp.copy(p.p).addScaledVector(p.f, -1.8).addScaledVector(p.u, -1), 1, 2.5, ['#fff6ea', '#e6d8dc'], .8, .6, true);

    // ---- goals
    this.vault.visible = !!g.vault && !g.over && !g.locked; this.drop.visible = !!g.drop && !g.over;
    if (g.vault) {
      this.vault.position.copy(g.vault.p);
      this.vault.quaternion.setFromUnitVectors(V(0, 0, 1), g.vault.n);
      this.vault.scale.setScalar(1 + Math.sin(this.t * 5) * .06);
      this.safe.rotation.set(this.t * 1.1, this.t * 1.6, 0);
    }
    this.loot.visible = g.bags > 0; this.loot.scale.setScalar(Math.min(1.7, .9 + g.bags * .15));
    if (g.drop) {
      this.drop.position.copy(g.drop.p);
      const k = (this.t * .8) % 1; this.pulse.scale.setScalar(24 - k * 14);
      const far = cam.position.distanceTo(g.drop.p), z = Math.max(1, Math.min(2.6, far / 55)); this.sign.scale.set(15 * z, 7.5 * z, 1); this.sign.position.y = 9 + 4 * z + Math.sin(this.t * 3);
    }
    // ---- the way there
    const guide = g.vault && !g.over && !g.attract; let tn = 0;
    this.arrow.visible = !!guide && !this.ring.visible;
    if (guide) {
      const home = g.target === 'hideout', col = home ? PINK : LIME; this.trail.material.color.set(col); this.arrow.material.color.set(col);
      const way = g.route(), goal = home ? g.drop.p : g.vault.p; let next = goal;
      if (!g.tilted) {
        let carry = 10 - (this.t * 9) % 10, gone = 0;
        for (let i = 1; i < way.length; i++) {
          const a = way[i - 1], b = way[i], dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
          if (len < .5) continue;
          q.setFromAxisAngle(V(0, 1, 0), Math.atan2(dx, dz));
          for (; carry < len && tn < 30; carry += 10) if (gone + carry > 6) this.trail.setMatrixAt(tn++, m.compose(tmp.set(a.x + dx * carry / len, .1, a.z + dz * carry / len), q, V(1, 1, 1)));
          carry -= len; gone += len;
        }
        next = way.find((w, i) => i && Math.hypot(w.x - p.p.x, w.z - p.p.z) > 14) || goal;
      }
      tmp.set(next.x - p.p.x, g.tilted ? goal.y - p.p.y : 0, next.z - p.p.z);
      if (g.tilted) tmp.addScaledVector(g.U, -tmp.dot(g.U));
      if (tmp.lengthSq() > 1) {                       // lean it towards the camera, so it reads from any angle
        const nrm = V().copy(cam.position).sub(p.p).normalize().multiplyScalar(.9).addScaledVector(g.U, .45).normalize(), dir = tmp.clone().normalize();
        dir.addScaledVector(nrm, -dir.dot(nrm));
        if (dir.lengthSq() > .002) { dir.normalize(); m.makeBasis(V().crossVectors(nrm, dir), nrm, dir); this.arrow.quaternion.slerp(q.setFromRotationMatrix(m), ease(12, dt)); }
      }
      this.arrow.position.copy(p.p).addScaledVector(g.U, 3.3 + Math.sin(this.t * 5) * .12);
    }
    this.trail.count = tn; this.trail.instanceMatrix.needsUpdate = true;

    // ---- debris
    for (let i = 0; i < BITS; i++) {
      const b = this.bit[i];
      if (b.life > 0) {
        b.life -= dt;
        if (b.smoke) { b.v.multiplyScalar(Math.exp(-2 * dt)); b.v.addScaledVector(g.down, -3 * dt); }
        else { b.v.addScaledVector(g.down, 30 * dt); if (b.p.y < .2 && b.v.y < 0) { b.v.y *= -.4; } }
        b.p.addScaledVector(b.v, dt);
      }
      const a = Math.max(0, b.life / b.max), s = b.life > 0 ? b.size * (b.smoke ? (1.6 - a) * Math.min(1, a * 3) : a) : 0;
      q.setFromAxisAngle(V(.6, .8, 0), i + this.t * (b.smoke ? 1 : 7));
      this.bits.setMatrixAt(i, m.compose(b.p, q, V(s, s, s)));
    }
    this.bits.instanceMatrix.needsUpdate = true;

    // ---- air rushing past
    const a = this.streak.geometry.attributes.position, l = Math.min(.14, speed * .0016);
    const mod = (x) => ((x % 60) + 60) % 60 - 30;
    this.seeds.forEach((s, i) => {
      const x = p.p.x + mod(s.x - p.p.x), y = p.p.y + mod(s.y - p.p.y), z = p.p.z + mod(s.z - p.p.z);
      a.setXYZ(i * 2, x, y, z); a.setXYZ(i * 2 + 1, x - p.v.x * l, y - p.v.y * l, z - p.v.z * l);
    });
    a.needsUpdate = true;
    this.streak.material.opacity = g.attract || g.over ? 0 : Math.min(.75, Math.max(0, (speed - 34) / 45));
    this.r.render(this.scene, cam);
  }
  // Screen position of a world point: x and y in 0..1, and whether it is in view.
  project(p) {
    const v = V().copy(p).project(this.cam), behind = V().copy(p).sub(this.cam.position).dot(this.cam.getWorldDirection(V())) < 0;
    let x = v.x, y = v.y;
    if (behind) { x = -x; y = -y; }
    const out = behind || Math.abs(x) > .86 || Math.abs(y) > .72;
    if (out) { const k = Math.max(Math.abs(x) / .86, Math.abs(y) / .72, 1e-4); x /= k; y /= k; }
    return { x: (x + 1) / 2, y: (1 - y) / 2, out, a: Math.atan2(-y, x) };
  }
}
export { wrap };
