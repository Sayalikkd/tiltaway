// Everything you see: the scene, the camera and what moves in it.
import * as T from '../vendor/three.module.min.js';
import { boxes, trees, L, PITCH, N, raycast, wrap } from './city.js';
import { SUN, skyMaterial, environment, cityMaterial, groundMaterial, carMaterial } from './materials.js';
import { carGeo, wheelGeo, decals, tree, lamp, safe } from './models.js';
import { Post } from './post.js';

const C = (h) => new T.Color(h);
const hot = (h, k) => C(h).multiplyScalar(k);         // brighter than white, so it glows
const LIME = '#d4ff3a', PINK = '#ff35c8', INK = '#14161d';
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const ease = (k, dt) => 1 - Math.exp(-k * dt);

const box = (w, h, d) => new T.BoxGeometry(w, h, d);
const PAINT = ['#d9dadb', '#f0a800', '#1b2a44', '#8d9299', '#16181b', '#5f1216', '#b5aa98'].map(C);
const MODEL = ['traffic', 'traffic', 'suv', 'traffic', 'suv', 'traffic', 'suv'];
const CHAR = C('#1a1716'), WHITE = C('#ffffff');
const CAP = 80, BITS = 420, PUFFS = 360;
export const QUALITY = {
  high: { ratio: 1.75, shadow: 2048, samples: 4, bloom: true },
  medium: { ratio: 1.25, shadow: 1024, samples: 2, bloom: true },
  low: { ratio: 0.85, shadow: 0, samples: 0, bloom: false },
};

export class View {
  constructor(canvas, quality = 'high') {
    const r = (this.r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.shadowMap.type = T.PCFSoftShadowMap; r.info.autoReset = true;
    this.post = new Post(r);
    const s = (this.scene = new T.Scene());
    s.fog = new T.Fog('#ffffff', 1, 232);               // the colour comes from materials.js
    s.environment = environment(r); s.environmentIntensity = 1.25;
    this.cam = new T.PerspectiveCamera(70, 1, 0.3, 520);
    this.sun = new T.DirectionalLight('#ffd3a0', 7); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.06;
    Object.assign(this.sun.shadow.camera, { left: -105, right: 105, top: 105, bottom: -105, near: 1, far: 520 });
    s.add(this.sun, this.sun.target);

    this.sky = new T.Mesh(new T.SphereGeometry(400, 32, 20), skyMaterial()); this.sky.frustumCulled = false; this.sky.renderOrder = -1; s.add(this.sky);
    this.ground = new T.Mesh(new T.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), groundMaterial()); this.ground.receiveShadow = true; s.add(this.ground);

    // one set of building instances, drawn at the four repeats around the player
    const geo = box(1, 1, 1), seeds = new Float32Array(boxes.length), m = new T.Matrix4();
    const still = (g, mat, n, recv = true) => { const x = new T.InstancedMesh(g, mat, n); x.receive = recv; return x; };
    const base = still(geo, (this.cityMat = cityMaterial()), boxes.length);
    boxes.forEach((b, i) => {
      m.makeScale(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0).setPosition((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      base.setMatrixAt(i, m); seeds[i] = b.kind === 'bridge' ? 0.1 : b.kind === 'stone' ? 0.9 : (i * 0.618) % 1;
    });
    geo.setAttribute('seed', new T.InstancedBufferAttribute(seeds, 1));
    const tr = tree(), cm = carMaterial(), trunk = still(tr.trunk, cm, trees.length), leaf = still(tr.leaf, tr.leafMat, trees.length, false);
    trees.forEach(([x, z], i) => { const k = 0.85 + ((i * 0.37) % 0.4); m.makeRotationY(i * 1.7).scale(V(k, k, k)).setPosition(x, 0, z); trunk.setMatrixAt(i, m); leaf.setMatrixAt(i, m); });
    const lamps = still(lamp(), cm, N * N * 4); let li = 0;
    for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) for (const [dx, dz, a] of [[9.6, 22, -Math.PI / 2], [-9.6, 42, Math.PI / 2], [22, -9.6, 0], [42, 9.6, Math.PI]]) lamps.setMatrixAt(li++, m.makeRotationY(a).setPosition(i * PITCH + dx, 0, k * PITCH + dz));
    this.copies = [0, 1, 2, 3].map(() => {
      const g = new T.Group();
      for (const src of [base, trunk, leaf, lamps]) {
        const c = new T.InstancedMesh(src.geometry, src.material, src.count);
        c.instanceMatrix = src.instanceMatrix; c.frustumCulled = false; c.castShadow = true; c.receiveShadow = src.receive; g.add(c);
      }
      s.add(g); return g;
    });

    const inst = (g, mat, n, cast = false) => { const x = new T.InstancedMesh(g, mat, n); x.frustumCulled = false; x.count = 0; x.castShadow = x.receiveShadow = cast; s.add(x); return x; };
    this.fleet = {}; for (const k of ['traffic', 'suv', 'cop', 'mag']) { this.fleet[k] = inst(carGeo(k), cm, CAP, true); for (let i = 0; i < CAP; i++) this.fleet[k].setColorAt(i, WHITE); }
    this.decal = inst(...decals(), CAP);
    this.red = inst(box(.5, .12, .28), new T.MeshBasicMaterial({ color: hot('#ff1020', 9) }), CAP);
    this.blue = inst(box(.5, .12, .28), new T.MeshBasicMaterial({ color: hot('#1a4dff', 11) }), CAP);
    this.strobe = new T.PointLight('#ffffff', 0, 26, 1.6); s.add(this.strobe);
    this.hero = new T.Group(); const body = new T.Mesh(carGeo('player'), cm); this.hero.add(body); this.wheels = [];
    const wg = wheelGeo(.37, .3, '#c9ccd2');
    for (const z of [1.45, -1.42]) for (const x of [-.96, .96]) { const w = new T.Mesh(wg, cm); w.position.set(x, -1.2 + .37, z); w.rotation.order = 'YXZ'; this.hero.add(w); this.wheels.push(w); }
    this.hero.traverse((o) => { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }); s.add(this.hero);

    // blob shadows always land on whatever is "down" right now
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 6, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.shadow = inst(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: new T.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), CAP);

    const lime = (o = 1) => new T.MeshBasicMaterial({ color: hot(LIME, o === 1 ? 2.2 : 1), transparent: o < 1, opacity: o, side: T.DoubleSide, depthWrite: o === 1, fog: false });
    this.ring = new T.Mesh(new T.RingGeometry(1.6, 2.1, 28).rotateX(-Math.PI / 2), lime(.95)); s.add(this.ring);

    this.vault = new T.Group();
    this.vault.add(new T.Mesh(new T.TorusGeometry(5, .16, 8, 48), lime()));
    this.safe = new T.Mesh(safe(), cm);
    this.vault.add(this.safe);
    const beam = new T.Mesh(new T.CylinderGeometry(.5, .5, 60, 6).rotateX(Math.PI / 2).translate(0, 0, 30), lime(.28)); this.vault.add(beam);
    s.add(this.vault);
    // the hideout: a pink column you can see over the rooftops, with a sign at street level
    const pink = (o = 1) => new T.MeshBasicMaterial({ color: hot(PINK, o === 1 ? 2.4 : 1.1), transparent: o < 1, opacity: o, side: T.DoubleSide, depthWrite: o === 1, fog: false });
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
    this.loot = new T.Group(); this.loot.position.set(0, .1, -1.5);   // two holdalls and some loose cash
    const cloth = new T.MeshStandardMaterial({ color: '#20242b', roughness: .9 }), strap = new T.MeshStandardMaterial({ color: '#8a7a55', roughness: .8 }), note = new T.MeshStandardMaterial({ color: '#6f9468', roughness: .85 });
    const part = (g, m, x, y, z) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; this.loot.add(o); };
    for (const z of [-.26, .24]) { part(new T.CapsuleGeometry(.21, .85, 4, 12).rotateZ(Math.PI / 2), cloth, 0, .12, z); for (const x of [-.26, .26]) part(new T.TorusGeometry(.215, .02, 5, 18).rotateY(Math.PI / 2), strap, x, .12, z); }
    for (const [x, y, z, r] of [[-.2, .36, 0, .2], [.14, .36, -.04, -.3], [0, .43, .02, .6]]) part(new T.BoxGeometry(.32, .07, .16).rotateY(r), note, x, y, z);
    this.hero.add(this.loot);
    s.add(this.drop);

    // debris obeys the tilt too
    this.bits = inst(box(1, .35, .7), new T.MeshStandardMaterial({ roughness: .5, metalness: .3 }), BITS);
    this.bit = Array.from({ length: BITS }, () => ({ p: V(), v: V(), life: 0, max: 1, size: 1, smoke: false }));
    for (let i = 0; i < BITS; i++) this.bits.setColorAt(i, WHITE);
    this.bi = 0;
    // smoke and fire: soft round puffs
    const pg = new T.BufferGeometry(); this.pa = { position: new Float32Array(PUFFS * 3), tint: new Float32Array(PUFFS * 4), size: new Float32Array(PUFFS) };
    for (const [k, n] of [['position', 3], ['tint', 4], ['size', 1]]) pg.setAttribute(k, new T.BufferAttribute(this.pa[k], n).setUsage(T.DynamicDrawUsage));
    this.puffs = new T.Points(pg, new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, uniforms: { h: { value: 700 } },
      vertexShader: 'attribute vec4 tint; attribute float size; uniform float h; varying vec4 c; varying float r; void main(){ c=tint; r=size*7.3+position.y; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(700.,size*h/max(.5,-p.z)); }',
      fragmentShader: `varying vec4 c; varying float r; float n(vec2 p){ return sin(p.x*5.+r)*sin(p.y*6.-r*1.7)+.5*sin(p.x*11.-r*2.)*sin(p.y*13.+r); }
        void main(){ vec2 p=gl_PointCoord*2.-1.; float d=length(p)+.13*n(p); float a=smoothstep(1.,.15,d)*c.a; if(a<.004) discard; vec3 k=c.rgb*(.75+.35*(-p.y))*(1.+.14*n(p*1.6)); gl_FragColor=vec4(k*a,a*step(max(c.r,c.g),1.4)+a*.35*step(1.4,max(c.r,c.g))); }`,
    })); this.puffs.frustumCulled = false; s.add(this.puffs);
    this.puff = Array.from({ length: PUFFS }, () => ({ p: V(), v: V(), life: 0, max: 1, size: 1, a: C('#fff'), b: C('#fff'), o: 1 })); this.pi = 0;
    this.bits.count = BITS;

    const n = 90, lp = new Float32Array(n * 6);
    this.streak = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(lp, 3)), new T.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.streak.frustumCulled = false; s.add(this.streak);
    this.seeds = Array.from({ length: n }, () => V(Math.random() * 60, Math.random() * 60, Math.random() * 60));

    this.dust = [C('#8d857b'), C('#b5ada2')];
    this.off = V(0, 5, 10); this.cup = V(0, 1, 0); this.look = V(0, 0, -6); this.fallK = 0; this.shake = 0; this.kick = 0; this.tiltK = 0; this.t = 0;
    this.setQuality(quality);
  }
  setQuality(q) {
    const k = (this.q = QUALITY[this.quality = q]);
    this.ratio = Math.min(devicePixelRatio || 1, k.ratio);
    this.r.shadowMap.enabled = k.shadow > 0; this.sun.castShadow = k.shadow > 0;
    if (k.shadow) { this.sun.shadow.mapSize.set(k.shadow, k.shadow); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    this.strobe.visible = q !== 'low';
    this.scene.traverse((o) => { for (const m of [].concat(o.material || [])) { if (m.userData.uniforms) { m.defines = { ...m.defines }; if (q === 'low') m.defines.LITE = 1; else delete m.defines.LITE; } m.needsUpdate = true; } });
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.r.setPixelRatio(this.ratio); this.r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const z = this.r.getDrawingBufferSize(new T.Vector2()); this.post.size(z.x, z.y, this.q.samples, this.q.bloom); this.puffs.material.uniforms.h.value = z.y * .8;
  }
  smoke(p, n, speed, from, to, size, life, o = 0.6, dir = null) {
    for (let i = 0; i < n; i++) {
      const b = this.puff[this.pi]; this.pi = (this.pi + 1) % PUFFS;
      b.p.copy(p).add(V(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(size * .6)); b.v.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(speed * 1.6); if (dir) b.v.addScaledVector(dir, speed * .5);
      b.max = b.life = life * (.6 + Math.random() * .7); b.size = size * (.6 + Math.random() * .8); b.a.copy(from); b.b.copy(to); b.o = o;
    }
  }
  explode(p, big = 1) {
    this.smoke(p, Math.round(9 * big), 9, hot('#ff9a3c', 4.2), hot('#ff2e06', 1.6), 3.2, .5, .9);
    this.smoke(p, Math.round(8 * big), 5, C('#3a332f'), C('#17161a'), 4.2, 2.1, .6);
    this.burst(p, Math.round(12 * big), 17, ['#2b2d31', '#55585f', '#8f949b', '#191a1d'], .34, 1.1);
    this.burst(p, Math.round(9 * big), 24, ['spark'], .1, .6);
  }
  burst(p, n, speed, colors, size = 0.5, life = 0.9, smoke = false, dir = null) {
    if (colors[0] === 'spark') return this.smoke(p, n, speed * .55, hot('#ffb765', 9), hot('#ff5a14', 3), size * 2.4, life, 1);
    for (let i = 0; i < n; i++) {
      size = Math.min(size, 2); const b = this.bit[this.bi], k = this.bi; this.bi = (this.bi + 1) % BITS;
      b.p.copy(p);
      b.v.set(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize().multiplyScalar(speed * (.4 + Math.random() * .8));
      if (dir) b.v.addScaledVector(dir, speed * .6);
      b.max = b.life = life * (.6 + Math.random() * .7); b.size = size * (.6 + Math.random() * .8); b.smoke = smoke;
      const c = colors[Math.floor(Math.random() * colors.length)]; this.bits.setColorAt(k, C(c));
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
      const falling = !p.ground && !g.over && !g.home && (g.tilted ? high > 5 : high > 13);
      this.fallK += ((falling ? 1 : 0) - this.fallK) * ease(falling ? 6 : 8, dt);
      const k = this.fallK, U = g.U;
      const want = V().addScaledVector(p.f, -9.6 * (1 - k) - 2.5 * k).addScaledVector(U, 4.5 * (1 - k) + 14 * k);
      if (Math.abs(U.y) < .5) want.y += 3 * k;
      this.off.lerp(want, ease(g.home ? 14 : 9, dt));
      const look = V().addScaledVector(p.f, 8 * (1 - k) + 2 * k).addScaledVector(U, -.6 * (1 - k) - 18 * k);
      this.look.lerp(look, ease(10, dt));
      const up = V().copy(U).multiplyScalar(1 - k * .85).addScaledVector(p.f, k).normalize();
      this.cup.lerp(up, ease(g.home ? 15 : 8, dt)).normalize();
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
    const snap = 2, sx = Math.round(p.p.x / snap) * snap, sy = Math.round(p.p.y / snap) * snap, sz = Math.round(p.p.z / snap) * snap;
    this.sun.target.position.set(sx, sy, sz); this.sun.position.set(sx, sy, sz).addScaledVector(SUN, 260);
    const cu = this.cityMat.userData.uniforms; this.sky.material.uniforms.time.value = this.t;
    if (g.tilted) cu.up.value.copy(g.U);
    cu.tilt.value = this.tiltK; cu.time.value = this.t;

    // ---- cars
    this.hero.visible = !g.attract;
    this.hero.position.copy(p.p); this.hero.quaternion.copy(p.q);
    if (p.ground && !g.over) {
      const lat = Math.max(-1, Math.min(1, (input.steer || 0) * speed / 45));
      this.hero.quaternion.multiply(q.setFromEuler(new T.Euler(-(input.gas || 0) * .03, -lat * (p.sliding ? .34 : .08), lat * .07)));
    }
    this.spin = (this.spin || 0) + p.v.dot(p.f) / .37 * dt; this.wheels.forEach((w, i) => w.rotation.set(this.spin, i < 2 ? -(input.steer || 0) * .42 : 0, 0));
    const n = { traffic: 0, suv: 0, cop: 0, mag: 0 }; let nearCop = 999; let sh = 0, rb = 0;
    const shade = (pos, size) => {
      if (sh >= CAP) return;
      const d = g.shadowAt(pos); if (d > 60) return;
      q.setFromUnitVectors(V(0, 1, 0), g.U);
      const s = size * (1 + d * .05) * Math.max(0, 1 - d / 60);
      this.shadow.setMatrixAt(sh++, m.compose(tmp.copy(pos).addScaledVector(g.down, d - .06), q, V(s, s, s)));
    };
    const on = Math.floor(this.t * 7) % 2;
    for (const c of g.cars) {
      const kind = c.type === 'traffic' ? MODEL[c.color] : c.type, f = this.fleet[kind], i = n[kind]++;
      const s = c.state === 'wreck' ? Math.max(.01, Math.min(1, 6 - c.t)) : 1;
      f.setMatrixAt(i, m.compose(c.p, c.q, one.set(s, s, s)));
      f.setColorAt(i, c.state === 'wreck' ? CHAR : c.type === 'traffic' ? PAINT[c.color] : WHITE);
      if (c.p.distanceToSquared(p.p) < 8000) shade(c.p, 5.2);
      if (c.type !== 'traffic' && c.state !== 'wreck') {
        const y = c.type === 'mag' ? .76 : .44;
        if (c.type === 'cop') this.decal.setMatrixAt(this.dn = (this.dn || 0), m.compose(c.p, c.q, V(1, 1, 1))), this.dn++;
        const cd = c.p.distanceTo(p.p); if (cd < nearCop) { nearCop = cd; this.strobe.position.copy(c.p).addScaledVector(g.U, 2.2); }
        for (const [mesh, x, lit] of [[this.red, .38, on], [this.blue, -.38, !on]]) {
          const k = lit ? 1 : .02;
          mesh.setMatrixAt(rb, m.compose(tmp.set(x * .74, y, -.3).applyQuaternion(c.q).add(c.p), c.q, V(k, k, k)));
        }
        rb++;
      }
      if (c.state === 'wreck' && c.t < 4 && Math.random() < .3) { this.smoke(c.p, 1, 1.4, C('#2c2826'), C('#4a4744'), 1.9, 1.8, .5, g.U); if (c.t < 2.2) this.smoke(c.p, 1, 1, hot('#ff9a30', 6), hot('#ff3208', 2), 1.1, .35, .8, g.U); }
    }
    if (!g.attract) shade(p.p, 5.6);
    for (const k in this.fleet) { this.fleet[k].count = n[k]; this.fleet[k].instanceMatrix.needsUpdate = true; this.fleet[k].instanceColor.needsUpdate = true; }
    this.decal.count = this.dn || 0; this.dn = 0; this.decal.instanceMatrix.needsUpdate = true;
    this.strobe.color.set(on ? '#ff2030' : '#2a5cff'); this.strobe.intensity = nearCop < 60 ? 13 : 0;
    for (const x of [this.red, this.blue]) { x.count = rb; x.instanceMatrix.needsUpdate = true; }
    this.shadow.count = sh; this.shadow.instanceMatrix.needsUpdate = true;

    // ---- where you are about to land
    this.ring.visible = !p.ground && !g.home && !g.over && !g.attract && high > 4 && high < 139;
    if (this.ring.visible) {
      this.ring.position.copy(p.p).addScaledVector(g.down, high - .15);
      this.ring.quaternion.setFromUnitVectors(V(0, 1, 0), g.U);
      this.ring.scale.setScalar(1.3 + high * .035 + Math.sin(this.t * 14) * .12);
    }
    if (p.sliding && Math.random() < .8) this.smoke(tmp.copy(p.p).addScaledVector(p.f, -1.7).addScaledVector(p.u, -.9), 2, 1.6, C('#c9c4bd'), C('#e2ddd6'), 1.3, .8, .34, p.u);

    // ---- goals
    this.vault.visible = !!g.vault && !g.over && !g.locked; this.drop.visible = !!g.drop && !g.over;
    if (g.vault) {
      this.vault.position.copy(g.vault.p);
      this.vault.quaternion.setFromUnitVectors(V(0, 0, 1), g.vault.n);
      this.vault.scale.setScalar(1 + Math.sin(this.t * 5) * .06);
      this.safe.rotation.set(0, Math.sin(this.t * 1.3) * .45, 0);
    }
    this.loot.visible = g.bags > 0; this.loot.scale.setScalar(Math.min(1.7, .9 + g.bags * .15));
    if (g.drop) {
      this.drop.position.copy(g.drop.p);
      const k = (this.t * .8) % 1; this.pulse.scale.setScalar(24 - k * 14);
      const far = cam.position.distanceTo(g.drop.p), z = Math.max(1, Math.min(2.6, far / 55)); this.sign.scale.set(15 * z, 7.5 * z, 1); this.sign.position.y = 9 + 4 * z + Math.sin(this.t * 3);
    }
    // ---- the way there
    const guide = g.vault && !g.over && !g.attract; let tn = 0;
    this.arrow.visible = !!guide && !this.ring.visible && !g.home;
    if (guide) {
      const home = g.target === 'hideout', col = home ? PINK : LIME; this.trail.material.color.copy(hot(col, 1.5)); this.arrow.material.color.copy(hot(col, 1.25));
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
    const A = this.pa;
    for (let i = 0; i < PUFFS; i++) {
      const b = this.puff[i]; if (b.life <= 0) { A.size[i] = 0; A.tint[i * 4 + 3] = 0; continue; }
      b.life -= dt; const t = 1 - Math.max(0, b.life / b.max); b.v.multiplyScalar(Math.exp(-2.2 * dt)).addScaledVector(g.down, -2.2 * dt); b.p.addScaledVector(b.v, dt);
      b.p.toArray(A.position, i * 3); A.size[i] = b.size * (.5 + t * 1.3);
      A.tint[i * 4] = b.a.r + (b.b.r - b.a.r) * t; A.tint[i * 4 + 1] = b.a.g + (b.b.g - b.a.g) * t; A.tint[i * 4 + 2] = b.a.b + (b.b.b - b.a.b) * t; A.tint[i * 4 + 3] = b.o * Math.min(1, t * 9) * (1 - t) ** 1.3;
    }
    for (const k in A) this.puffs.geometry.attributes[k].needsUpdate = true;

    // ---- air rushing past
    const a = this.streak.geometry.attributes.position, l = Math.min(.14, speed * .0016);
    const mod = (x) => ((x % 60) + 60) % 60 - 30;
    this.seeds.forEach((s, i) => {
      const x = p.p.x + mod(s.x - p.p.x), y = p.p.y + mod(s.y - p.p.y), z = p.p.z + mod(s.z - p.p.z);
      a.setXYZ(i * 2, x, y, z); a.setXYZ(i * 2 + 1, x - p.v.x * l, y - p.v.y * l, z - p.v.z * l);
    });
    a.needsUpdate = true;
    this.streak.material.opacity = g.attract || g.over ? 0 : Math.min(.22, Math.max(0, (speed - 40) / 160));
    this.blur = (this.blur || 0) + ((g.attract || g.over ? 0 : Math.max(0, Math.min(1, (speed - 24) / 50))) - (this.blur || 0)) * ease(5, dt);
    this.post.render(this.scene, cam, this.blur, this.t);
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
