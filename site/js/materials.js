// Surfaces: sky, haze, buildings and road. Everything is computed in the
// shaders from position, so there are no texture files to download.
import * as T from '../vendor/three.module.min.js';

export const SUN = new T.Vector3(0.15, 0.62, -0.78).normalize();
const f = (n) => n.toFixed(5);
const NOISE = `
  float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
  float fbm(vec2 p){ float a=.5,s=0.; 
#ifdef LITE
 for(int i=0;i<2;i++)
#else
 for(int i=0;i<4;i++)
#endif
{ s+=a*vn(p); p=p*2.03+17.1; a*=.5; } return s; }
`;
const ATMOS = `
  vec3 atmos(vec3 d){
    const vec3 S=vec3(${f(SUN.x)},${f(SUN.y)},${f(SUN.z)});
    float h=max(d.y,0.), m=dot(d,S), s=max(m,0.);
    vec3 hor=mix(vec3(.47,.55,.68),vec3(1.0,.74,.5),pow(m*.5+.5,2.5));
    vec3 c=mix(hor,vec3(.09,.24,.6),1.-exp(-h*2.6));
    return c+vec3(1.,.62,.3)*pow(s,7.)*.28+vec3(1.,.82,.6)*pow(s,60.)*.5;
  }`;

// Haze takes the colour of the sky behind it, so distant towers melt away.
T.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogD;\n#endif';
T.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogD=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;\n#endif';
T.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n varying vec3 vFogD;\n' + ATMOS + '\n#endif';
T.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  { float fd=length(vFogD); gl_FragColor.rgb=mix(gl_FragColor.rgb,atmos(vFogD/max(fd,.01)),pow(clamp((fd-14.)/218.,0.,1.),1.55)); }
#endif`;

export function skyMaterial() {
  return new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false, uniforms: { time: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float time; varying vec3 d; ${NOISE} ${ATMOS}
      void main(){
        vec3 n=normalize(d), c=atmos(n); float s=max(dot(n,vec3(${f(SUN.x)},${f(SUN.y)},${f(SUN.z)})),0.);
        if(n.y>.015){
          vec2 p=n.xz/(n.y+.12)*1.5+time*.004; float k=fbm(p), k2=fbm(p*2.7+4.);
          float cl=smoothstep(.46,.78,k*.72+k2*.34)*smoothstep(.015,.2,n.y);
          float lit=clamp(1.15-fbm(p+vec2(.05,-.12))*1.1,0.,1.);
          vec3 cc=mix(vec3(.46,.48,.56),vec3(1.25,1.05,.86),lit)+vec3(1.,.6,.3)*pow(s,10.)*.9;
          c=mix(c,cc,cl*.86);
        }
        c+=vec3(26.,20.,13.)*smoothstep(.99955,.9998,s);
        gl_FragColor=vec4(c,1.);
      }`,
  });
}

// What shiny things reflect: the sky above a ring of dark towers.
export function environment(renderer) {
  const s = new T.Scene(), sky = new T.Mesh(new T.SphereGeometry(90, 32, 20), skyMaterial());
  s.add(sky);
  const g = new T.Mesh(new T.CircleGeometry(88, 24).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: new T.Color(0.1, 0.095, 0.09), fog: false })); g.position.y = -3; s.add(g);
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + (i % 3) * 0.05, h = 10 + ((i * 37) % 23), face = 0.5 + 0.5 * Math.cos(a - Math.atan2(-SUN.z, -SUN.x));
    const b = new T.Mesh(new T.BoxGeometry(8, h, 8), new T.MeshBasicMaterial({ color: new T.Color(0.16, 0.15, 0.15).lerp(new T.Color(0.62, 0.5, 0.38), face), fog: false }));
    b.position.set(Math.cos(a) * 50, h / 2 - 3, Math.sin(a) * 50); b.rotation.y = -a; s.add(b);
  }
  const p = new T.PMREMGenerator(renderer), rt = p.fromScene(s, 0, 0.1, 200); p.dispose();
  return rt.texture;
}

// Let a standard material take its colour, shine, glow and shading from GLSL.
function surface(mat, { vertex = '', vpars = '', pars, main, uniforms }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = vpars + '\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vertex);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE + pars + '\nfloat gR,gM,gAO; vec3 gN,gE;')
      .replace('#include <color_fragment>', 'gR=.8; gM=0.; gAO=1.; gE=vec3(0.);\n' + main)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gM;')
      .replace('#include <normal_fragment_maps>', 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gE;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse*=gAO; reflectedLight.indirectSpecular*=mix(gAO,1.,.35);');
  };
  mat.userData.uniforms = uniforms;
  return mat;
}

export function cityMaterial() {
  const V = 'varying vec3 vP,vL,vW; flat varying vec3 vN0,vH; flat varying float vS;';
  return surface(new T.MeshStandardMaterial(), {
    uniforms: { up: { value: new T.Vector3(0, 1, 0) }, tilt: { value: 0 }, time: { value: 0 } },
    vpars: 'attribute float seed;' + V,
    vertex: `vec3 sc=vec3(instanceMatrix[0][0],instanceMatrix[1][1],instanceMatrix[2][2]);
      vL=position*sc; vH=sc*.5; vN0=normal; vS=seed; vP=(instanceMatrix*vec4(position,1.)).xyz; vW=(modelMatrix*vec4(vP,1.)).xyz;`,
    pars: V + `uniform vec3 up; uniform float tilt,time;
      float rect(vec2 p,vec2 lo,vec2 hi,vec2 a){ vec2 k=smoothstep(lo-a,lo+a,p)*(1.-smoothstep(hi-a,hi+a,p)); return k.x*k.y; }
      // a room behind the glass: walk the view ray to the first wall
      vec3 room(vec2 f,vec2 size,vec3 d,float id,float lit){
        vec3 sz=vec3(size,4.5), p=vec3(f*size,0.), t=(step(0.,d)*sz-p)/(d+1e-5*sign(d)+1e-6);
        float k=min(t.x,min(t.y,t.z)); vec3 q=(p+d*k)/sz;
        vec3 wall=mix(vec3(.5,.46,.4),vec3(.36,.42,.48),fract(id*7.3));
        vec3 c=k==t.y?(d.y>0.?vec3(.7):vec3(.2,.15,.11)):k==t.z?wall*.9:wall*.65;
        if(k==t.z){ c*=mix(.4,1.,step(.1,abs(q.x-.3-.4*fract(id*3.1)))); c*=mix(.55,1.,step(.32,q.y)); }
        if(k==t.y&&d.y>0.) c+=lit*3.*step(.3,q.x)*step(q.x,.7)*step(abs(fract(q.z*2.)-.5),.16);
        c*=1.-.55*q.z*(1.-lit*.7);
        return c*mix(.07,.95,lit)*mix(vec3(1.),vec3(1.12,.86,.6),lit);
      }`,
    main: `
      vec3 n=vN0, alb; gN=n; vec3 toP=normalize(vW-cameraPosition); float dist=length(vW-cameraPosition);
      float S4=vS*4., r2=fract(S4*7.13), r3=fract(S4*13.7), y0=vW.y; int st=int(S4);
      if(abs(n.y)>.5){                                  // roof: gravel, seams, stains, parapet
        vec2 p=vP.xz; float e=min(vH.x-abs(vL.x),vH.z-abs(vL.z));
        alb=mix(vec3(.2,.19,.18),vec3(.36,.34,.31),r2)*(.72+.5*fbm(p*.35));
        alb*=.86+.28*h21(floor(p*9.))*exp(-dist*.03); vec2 sm=abs(fract(p/5.)-.5); alb*=1.-.35*smoothstep(.485,.495,max(sm.x,sm.y))*exp(-dist*.012);
        alb=mix(alb,vec3(.5,.47,.43),1.-smoothstep(.45,.5,e)); alb*=mix(.6,1.,smoothstep(.4,1.8,e)+step(e,.45)); gR=.95; if(n.y<0.) alb*=.5;
      } else {
        vec3 U=abs(n.x)>.5?vec3(0.,0.,1.):vec3(1.,0.,0.); float W=2.*dot(vH,U), H=2.*vH.y;
        vec2 q=vec2(dot(vL,U)+W*.5, vL.y+vH.y); bool street=vP.y-q.y<.5; float base=street?4.8:0.;
        float cw=st==0?1.75:st==1?3.2:st==2?4.6:2.4, nx=max(1.,floor((W-.8)/cw)), ny=max(1.,floor((H-base-1.2)/3.6));
        vec2 cs=vec2((W-.8)/nx,(H-base-1.2)/ny), g=vec2((q.x-.4)/cs.x,(q.y-base)/cs.y), f=fract(g), id=floor(g), aa=clamp(fwidth(q)/cs,.002,1.);
        bool shop=q.y<base; vec2 lo,hi;
        if(shop){ cs=vec2(W/max(1.,floor(W/5.)),4.8); g=q/cs; f=fract(g); id=vec2(floor(g.x),-3.); aa=clamp(fwidth(q)/cs,.002,1.); lo=vec2(.05,.1); hi=vec2(.95,.74); }
        else if(st==0){ lo=vec2(.03,.13); hi=vec2(.97,.98); } else if(st==1){ lo=vec2(.27,.2); hi=vec2(.73,.78); }
        else if(st==2){ lo=vec2(.015,.32); hi=vec2(.985,.84); } else { lo=vec2(.22,.1); hi=vec2(.78,.93); }
        float inside=step(.4,q.x)*step(q.x,W-.4)*step(q.y,H-1.2); if(shop) inside=1.;
        float far=smoothstep(.22,.7,max(aa.x,aa.y));
        float win=mix(rect(f,lo,hi,aa*.7),(hi.x-lo.x)*(hi.y-lo.y),far)*inside;
        float dirt=fbm(q*vec2(1.1,.09)+vS*40.), grain=fbm(q*1.7+vS*9.);
        // ---- the wall itself
        if(st==0){ alb=mix(vec3(.05,.055,.06),vec3(.3,.31,.32),r2); gR=.38; gM=.75; }
        else if(st==1){
          alb=mix(vec3(.3,.1,.065),vec3(.42,.27,.17),r2); vec2 b=q/vec2(.46,.15); b.x+=.5*mod(floor(b.y),2.); vec2 bf=fract(b);
          float near=exp(-dist*.045), mort=1.-rect(bf,vec2(.04,.1),vec2(.96,.9),vec2(.03,.08));
          alb*=mix(1.,.7+.6*h21(floor(b)+vS*9.),near); alb=mix(alb,vec3(.42,.38,.33),mort*near*.8); gR=.92;
          float trim=rect(f,vec2(.22,.12),vec2(.78,.2),aa)+rect(f,vec2(.22,.78),vec2(.78,.86),aa); alb=mix(alb,vec3(.5,.45,.37),clamp(trim,0.,1.)*(1.-far)*inside);
        } else if(st==2){ alb=mix(vec3(.4,.39,.37),vec3(.55,.5,.44),r2); vec2 pf=abs(f-.5); alb*=1.-.4*(1.-far)*smoothstep(.492,.498,max(pf.x,pf.y)); gR=.88; }
        else { alb=mix(vec3(.55,.46,.34),vec3(.6,.56,.5),r2); float pier=rect(vec2(f.x,.5),vec2(.16,0.),vec2(.84,1.),aa); alb*=mix(1.,mix(1.12,.78,pier),1.-far); gR=.82; }
        alb*=(.66+.5*dirt)*(.86+.28*grain); if(q.y>H-1.2) alb*=1.12;
        if(shop){ alb=mix(alb*.6,vec3(.05,.05,.055),step(.9,f.y)*0.+.4);
          float sign_=rect(f,vec2(.12,.79),vec2(.88,.93),aa); float hsh=h21(id+vS*77.); vec3 sc3=.5+.5*cos(6.28*(hsh+vec3(0.,.33,.67)));
          sc3=mix(vec3(dot(sc3,vec3(.33))),sc3,.45); sign_*=step(.3,hsh); alb=mix(alb,hsh>.62?sc3*.22+.02:vec3(.04),sign_);
          float let_=sign_*rect(vec2(f.x,(f.y-.79)/.14),vec2(.2,.26),vec2(.2+.6*fract(hsh*9.),.74),vec2(.01))*step(.3,h21(vec2(floor(f.x*26.),hsh*50.)))*step(.22,fract(f.x*26.)); gE+=mix(vec3(1.,.85,.62),sc3*1.6,step(.6,hsh))*let_*(1.-far)*1.7; gR=mix(.7,.4,sign_); }
        // ---- glass, with the room behind it and a slightly different angle per pane
        if(win>.003){
          float rid=h21(id+floor(vS*97.)+(n.x+n.z*2.)*13.), lit=step(shop?.15:.74,rid), two=dot(toP,U);
          vec3 d=vec3(two,toP.y,max(.06,-dot(toP,n))); float fr=pow(1.-clamp(-dot(toP,n),0.,1.),4.);
          #ifdef LITE
 float rd=26.;
#else
 float rd=130.;
#endif
 vec3 in_=dist<rd?room(f,cs,d,rid,lit):vec3(.05)+lit*vec3(.55,.4,.24); in_=mix(in_,vec3(.05)+(shop?.8:.26)*vec3(.5,.37,.22),smoothstep(rd*.5,rd,dist));
          if(!shop&&rid>.3&&rid<.5) in_=mix(in_,vec3(.42,.39,.33)*.3,step(1.-f.y,.2+rid*.9));            // blinds
          vec2 ed=min(f-lo,hi-f)*cs; float reveal=st==0?1.:mix(.35,1.,smoothstep(0.,.32,min(ed.y+.1,ed.x+.16)));
          float frame=(1.-far)*(1.-smoothstep(.05,.05+aa.x*cs.x,min(ed.x,ed.y))); if(st!=0&&!shop) frame=max(frame,(1.-far)*(1.-smoothstep(.035,.035+aa.x*cs.x,abs(f.x-.5)*cs.x)));
          vec3 tint=st==0?mix(vec3(.3,.42,.5),vec3(.5,.44,.36),r3):vec3(.34,.38,.4);
          float gw=win*(1.-frame);
          alb=mix(alb,mix(vec3(.07),tint*.75,st==0?.8:.5)*reveal,win); alb=mix(alb,vec3(.06),frame*win);
          gR=mix(gR,.07,gw); gM=mix(gM,st==0?.82:.62,gw); gE+=in_*gw*(1.-fr)*reveal*(st==0?.42:.62);
          gN=normalize(n+gw*(U*(h21(id+3.)-.5)+vec3(0.,h21(id+8.)-.5,0.))*.035);
        }
        gAO=mix(.3,1.,smoothstep(0.,42.,y0)); alb*=mix(.7,1.,smoothstep(0.,2.5,y0));
      }
      // the wall that is now the road: running lights show the way up
      float fl=step(.9,dot(n,up))*tilt; vec3 A=abs(up.x)>.5?vec3(0.,0.,1.):vec3(1.,0.,0.); float lane=abs(fract(dot(vW,A)/12.)-.5)*12.;
      gE+=fl*vec3(.62,.95,.12)*(1.-smoothstep(.07,.07+fwidth(lane)*1.5,lane))*step(.45,fract(vW.y/7.-time*1.6))*1.5;
      alb*=1.+fl*.25; gAO=mix(gAO,1.,fl*.7);
      diffuseColor.rgb=alb;`,
  });
}

export function groundMaterial() {
  return surface(new T.MeshStandardMaterial(), {
    uniforms: {}, vpars: 'varying vec3 vW;', vertex: 'vW=(modelMatrix*vec4(position,1.)).xyz;', pars: `varying vec3 vW;
      float band(float a,float b,float x,float s){ return smoothstep(a-s,a+s,x)*(1.-smoothstep(b-s,b+s,x)); }`,
    main: `
      vec2 w=vW.xz, p=mod(w+30.,60.)-30., q=abs(p), lp=mod(w,480.); gN=vec3(0.,1.,0.);
      float s=.02+(fwidth(w.x)+fwidth(w.y))*.5, m=min(q.x,q.y), M=max(q.x,q.y), dist=length(vW-cameraPosition), near=exp(-dist*.035);
      float big=fbm(lp*.11), mid=fbm(lp*.9), fine=h21(floor(lp*22.));
      bool vert=q.x<q.y; float along=vert?vW.z:vW.x, off=vert?p.x:p.y;
      // asphalt: aggregate, patches, sealed cracks, tyre-polished lanes
      vec3 c=vec3(.062,.063,.068)*(.65+.75*mid)*(1.+.7*(fine-.5)*near);
      float patch_=step(.62,h21(floor(lp/vec2(7.,11.))))*step(.5,vn(floor(lp/vec2(7.,11.))*3.)); c*=1.-.28*patch_;
      float cr=abs(vn(lp*.42)+.5*vn(lp*1.3)-.75); c*=1.-.5*(1.-smoothstep(.002,.009+s*.05,cr))*exp(-dist*.04)*smoothstep(.5,.62,vn(lp*.07+5.));
      float tyre=exp(-pow((abs(abs(off)-4.2)-.9)*2.2,2.)); c*=1.-.2*tyre; gR=.86-.16*tyre;
      float inRoad=1.-step(9.,m), straight=step(13.5,M), fade=1.-smoothstep(.4,2.2,s), wear=smoothstep(.28,.52,fbm(lp*2.3)+.16);
      float paint=inRoad*straight*(1.-smoothstep(.09,.09+s,abs(abs(off)-.16)))*.95;
      paint=max(paint,inRoad*straight*band(8.35,8.5,abs(off),s)*.6);
      paint=max(paint,inRoad*band(10.2,12.8,M,s)*step(.5,fract((vert?vW.x:vW.z)/1.3)));
      paint=max(paint,inRoad*band(13.1,13.5,M,s)*step(0.,vert?p.x*p.y:-p.x*p.y));
      bool yel=abs(off)<.5&&M>13.5;
      c=mix(c,yel?vec3(.62,.4,.06):vec3(.6,.59,.55),paint*wear*fade*.85); gR=mix(gR,.6,paint);
      float pud=smoothstep(.585,.64,fbm(lp*.16+31.)+.06*mid)*inRoad; c*=1.-.55*pud; gR=mix(gR,.13,pud*.97);
      gN=normalize(gN+vec3(mid-.5,0.,fine-.5)*.12*(1.-pud)*near);
      // kerb and pavement
      vec2 sl=abs(fract(lp/1.5)-.5); vec3 pv=vec3(.34,.325,.3)*(.7+.5*big)*(.88+.24*h21(floor(lp/1.5)))*(1.-.45*smoothstep(.485-s*.3,.492,max(sl.x,sl.y))*exp(-dist*.025));
      float side=smoothstep(9.-s,9.+s,m); c=mix(c,pv,side); gR=mix(gR,.85,side);
      float curb=band(8.85,9.12,m,s); c=mix(c,vec3(.46,.44,.41),curb); c*=1.-.55*band(8.6,8.85,m,s+.06);
      vec3 lot=mix(vec3(.3,.28,.25),vec3(.1,.15,.045)*(.7+.8*mid),smoothstep(.4,.5,big)*step(13.,m)); c=mix(c,lot,smoothstep(11.-s,11.+s,m));
      gAO=mix(.85,.5,smoothstep(2.,11.,m));
      diffuseColor.rgb=c;`,
  });
}

// Cars carry their own surface per vertex: roughness, metalness, paint mask, glow.
export function carMaterial() {
  const m = new T.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 1.25 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute vec4 surf; varying vec4 vSurf;\n' + s.vertexShader.replace('#include <color_vertex>', `vSurf=surf; vColor=color;
      #ifdef USE_INSTANCING_COLOR
        vColor=mix(color,color*instanceColor,surf.z);
      #endif`);
    s.fragmentShader = 'varying vec4 vSurf;\n' + s.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vSurf.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vColor*vSurf.w;');
  };
  return m;
}
