// The camera: light is kept unclamped until the end, then bright things bleed
// a little, speed smears the edges, and the result is toned like film.
import * as T from '../vendor/three.module.min.js';

const VS = 'varying vec2 v; void main(){ v=uv; gl_Position=vec4(position.xy,0.,1.); }';
const pass = (uniforms, fs, extra = {}) => new T.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: 'varying vec2 v;\n' + fs, depthTest: false, depthWrite: false, ...extra });
const LEVELS = 5;

export class Post {
  constructor(r) {
    this.r = r; this.cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.s = new T.Scene();
    this.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.s.add(this.quad);
    this.down = pass({ t: { value: null }, px: { value: new T.Vector2() }, first: { value: 0 } }, `uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 g(vec2 o){ vec3 c=min(texture2D(t,v+o*px).rgb,vec3(24.)); if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-1.15)/max(l,.001); } return c; }
      void main(){ gl_FragColor=vec4((g(vec2(-1.,-1.))+g(vec2(1.,-1.))+g(vec2(-1.,1.))+g(vec2(1.,1.)))*.25,1.); }`);
    this.upm = pass({ t: { value: null }, px: { value: new T.Vector2() } }, `uniform sampler2D t; uniform vec2 px;
      void main(){ vec3 c=texture2D(t,v).rgb*4.; for(int x=-1;x<2;x+=2)for(int y=-1;y<2;y+=2) c+=texture2D(t,v+vec2(x,y)*px).rgb*1.+texture2D(t,v+(x<0?vec2(float(y),0.):vec2(0.,float(y)))*px).rgb*2.; gl_FragColor=vec4(c/16.,1.); }`, { blending: T.AdditiveBlending, transparent: true });
    this.final = pass({ t: { value: null }, b: { value: null }, bloom: { value: 0 }, blur: { value: 0 }, time: { value: 0 }, asp: { value: 1 } }, `uniform sampler2D t,b; uniform float bloom,blur,time,asp;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      void main(){
        vec2 d=v-.5; vec3 c=texture2D(t,v).rgb; float k=blur*smoothstep(.12,.62,length(d*vec2(min(asp,1.3),1.)));
        if(k>.002){ float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.2)))*43758.5); for(int i=1;i<7;i++) c+=texture2D(t,v-d*k*(float(i)-1.+j)*.013).rgb; c/=7.; }
        c+=texture2D(b,v).rgb*bloom; c*=1.-.42*smoothstep(.35,.95,length(d*vec2(1.15,1.)));
        c=aces(c*.94); c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,1.1); c=pow(c,vec3(1./2.2));
        c+=(fract(sin(dot(gl_FragCoord.xy+time,vec2(12.98,78.2)))*43758.5)-.5)*.014;
        gl_FragColor=vec4(c,1.);
      }`);
  }
  size(w, h, samples, bloom) {
    this.free(); const o = { type: T.HalfFloatType, depthBuffer: false };
    this.main = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples }); this.mips = []; this.bloom = bloom;
    for (let i = 0, a = w >> 1, b = h >> 1; bloom && i < LEVELS && a > 4 && b > 4; i++, a >>= 1, b >>= 1) this.mips.push(new T.WebGLRenderTarget(a, b, o));
    this.final.uniforms.asp.value = w / h;
  }
  free() { if (this.main) { this.main.dispose(); this.mips.forEach((m) => m.dispose()); } }
  blit(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.s, this.cam); }
  render(scene, cam, blur, time) {
    const r = this.r, m = this.mips; r.autoClear = true; r.setRenderTarget(this.main); r.render(scene, cam);
    const shadows = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; r.autoClear = false;
    let src = this.main;
    for (const t of m) { const u = this.down.uniforms; u.t.value = src.texture; u.px.value.set(1 / src.width, 1 / src.height); u.first.value = src === this.main ? 1 : 0; this.blit(this.down, t); src = t; }
    for (let i = m.length - 1; i > 0; i--) { const u = this.upm.uniforms; u.t.value = m[i].texture; u.px.value.set(1 / m[i].width, 1 / m[i].height); this.blit(this.upm, m[i - 1]); }
    const u = this.final.uniforms; u.t.value = this.main.texture; u.b.value = m.length ? m[0].texture : this.main.texture; u.bloom.value = m.length ? .16 : 0; u.blur.value = blur; u.time.value = time % 10;
    this.blit(this.final, null); r.shadowMap.autoUpdate = shadows;
  }
}
