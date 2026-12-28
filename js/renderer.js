// A small WebGL2 renderer: instanced lit meshes, planar shadows, and procedural
// shaders for the turf, stands and sky. No libraries, no image files.
//
// The scenery is by far the dearest thing to draw and hardly changes, so once the
// camera is still a snapshot of it is taken and reused. Players, bat and ball are
// drawn over it every frame.
(function (root) {
  const CK = (root.CK = root.CK || {});
  const { V, M4 } = CK;
  const P = CK.P;

  const SUN = V.norm([-0.62, 0.78, 0.42]);

  const NOISE = `
  float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
  // Smooth value noise: one lookup in a tile of random numbers, letting the
  // graphics card do the blending.
  uniform sampler2D uNoise;
  float noise(vec2 p){ vec2 i=floor(p), f=p-i; return texture(uNoise,(i+f*f*(3.-2.*f)+.5)/256.).r; }
  float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+17.1; a*=.5; } return s; }`;

  const COMMON = `
  const vec3 SUN=vec3(${SUN.map((v) => v.toFixed(4)).join(',')});
  // Under cloud the sun goes, the light from the sky evens out and the distance turns grey.
  uniform highp float uCloud;
  #define SUNC (vec3(1.45,1.32,1.08)*(1.-.72*uCloud))
  #define AMB (1.+.42*uCloud)
  #define HAZE mix(vec3(.56,.68,.80),vec3(.60,.64,.68),uCloud)
  vec3 tone(vec3 c){ c=c*1.02; c=c/(1.+c*.28); return pow(clamp(c,0.,1.),vec3(1./2.2)); }
  vec3 haze(vec3 c,float d){ return mix(c,HAZE,1.-exp(-d*.0021)); }`;

  const MESH_VS = `#version 300 es
  layout(location=0) in vec4 aP; layout(location=1) in vec3 aN;
  layout(location=2) in mat4 iM; layout(location=6) in vec4 iC; layout(location=7) in vec4 iE;
  uniform mat4 uVP; uniform float uShadow;
  const vec3 SUN=vec3(${SUN.map((v) => v.toFixed(4)).join(',')});
  out vec3 vN; out vec3 vW; out vec4 vC; out vec4 vE;
  void main(){
    vec3 p=aP.xyz; float tp=mix(1.,iE.x,clamp(p.y,0.,1.)); p.xz*=tp;
    vec3 w=(iM*vec4(p,1.)).xyz;
    w+=normalize(iM[1].xyz)*aP.w*length(iM[0].xyz)*tp;
    mat3 m=mat3(iM); vec3 s=vec3(dot(m[0],m[0]),dot(m[1],m[1]),dot(m[2],m[2]));
    if(aP.w!=0.){ s.y=sqrt(s.y); m[1]=m[1]/s.y; s=vec3(s.x,1.,s.z); float r=length(m[0]); m[0]/=r; m[2]/=length(m[2]); s=vec3(1.); }
    vN=normalize(m*(aN/s));
    if(uShadow>.5){ w-=SUN*(max(w.y,0.)/SUN.y); w.y=.012; }
    vW=w; vC=iC; vE=iE; gl_Position=uVP*vec4(w,1.);
  }`;

  const MESH_FS = `#version 300 es
  precision highp float; in vec3 vN; in vec3 vW; in vec4 vC; in vec4 vE; out vec4 o;
  uniform vec3 uCam; uniform float uShadow; ${COMMON}
  void main(){
    if(uShadow>.5){ o=vec4(.02,.04,.03,.42*(1.-.66*uCloud)); return; }
    vec3 n=normalize(vN), v=normalize(uCam-vW); if(!gl_FrontFacing) n=-n;
    vec3 a=pow(vC.rgb,vec3(2.2));
    float d=max(0.,dot(n,SUN)*.86+.14);
    vec3 amb=mix(vec3(.20,.25,.14),vec3(.46,.55,.68),n.y*.5+.5);
    vec3 c=a*(amb*AMB+SUNC*d);
    c+=SUNC*vE.y*pow(max(0.,dot(n,normalize(SUN+v))),42.);
    c+=a*vE.z;
    c+=HAZE*a*.25*pow(1.-max(0.,dot(n,v)),3.);
    o=vec4(tone(haze(c,length(uCam-vW))),vC.a);
  }`;

  // Stickers on the back of the bat: a picture wrapped round the spine.
  const DECAL_VS = `#version 300 es
  layout(location=0) in vec3 aP; layout(location=1) in vec2 aT; uniform mat4 uVP,uM; out vec3 vW; out vec2 vT;
  void main(){ vec4 w=uM*vec4(aP,1.); vW=w.xyz; vT=aT; gl_Position=uVP*w; }`;
  const DECAL_FS = `#version 300 es
  precision highp float; in vec3 vW; in vec2 vT; out vec4 o;
  uniform sampler2D uArt; uniform vec3 uCam; uniform float uAlpha; ${COMMON}
  void main(){
    vec4 t=texture(uArt,vT); if(t.a<.01) discard;
    vec3 v=normalize(uCam-vW), n=normalize(cross(dFdx(vW),dFdy(vW))); if(dot(n,v)<0.) n=-n;
    vec3 a=pow(t.rgb/t.a,vec3(2.2));
    vec3 amb=mix(vec3(.20,.25,.14),vec3(.46,.55,.68),n.y*.5+.5);
    // Shaded more gently than the wood, so the lettering reads on both sides.
    vec3 c=a*(amb*AMB+SUNC*(max(0.,dot(n,SUN))*.6+.34));
    c+=SUNC*.10*pow(max(0.,dot(n,normalize(SUN+v))),30.);
    float k=t.a*uAlpha; o=vec4(tone(c)*k,k);
  }`;

  const QUAD_VS = `#version 300 es
  layout(location=0) in vec2 a; uniform mat4 uVP; out vec3 vW;
  void main(){ vW=vec3(a.x*260.,0.,a.y*260.); gl_Position=uVP*vec4(vW,1.); }`;

  const GROUND_FS = `#version 300 es
  precision highp float; in vec3 vW; out vec4 o; uniform vec3 uCam; uniform float uWear,uGrass,uDust; ${COMMON} ${NOISE}
  float rect(vec2 p,vec2 c,vec2 h,vec2 aa){ vec2 d=abs(p-c)-h; vec2 m=1.-smoothstep(-aa,aa,d); return m.x*m.y; }
  void main(){
    vec2 p=vW.xz; float dist=length(vW-uCam);
    vec2 aa=max(vec2(.004),fwidth(p)*.75);
    float detail=exp(-dist*.05);
    float n=fbm(p*.35), f=mix(.5,fbm(p*vec2(9.,6.)),detail);
    float band=smoothstep(-.12,.12,sin(p.x*.5712));
    float e=length((p-vec2(0.,${P.BOUND.z}))/vec2(${P.BOUND.a}.,${P.BOUND.b}.));
    vec3 g=mix(vec3(.085,.205,.040),vec3(.135,.285,.060),band);
    g*=.72+.38*n+.28*f;
    g=mix(g,g*vec3(1.35,1.12,.8),smoothstep(.55,.8,fbm(p*.11+4.))*.45);
    if(e>1.) g*=.62;
    // The square: closer-mown strips either side of the pitch.
    float sq=rect(p,vec2(0.,-8.84),vec2(13.,12.6),aa+.25);
    float strip=smoothstep(-.1,.1,sin(p.x*1.03));
    g=mix(g,mix(vec3(.17,.29,.08),vec3(.22,.33,.10),strip)*(.8+.4*f),sq*.75);
    // The pitch itself.
    float ed=(fbm(p*vec2(5.,2.))-.5)*.16;
    float pit=rect(p,vec2(0.,-8.84),vec2(1.50+ed,11.5+ed),aa+.05);
    float grain=fbm(p*vec2(26.,9.)), blot=fbm(p*vec2(1.6,.7)+9.);
    vec3 clay=mix(vec3(.50,.40,.235),vec3(.63,.53,.335),blot)*(.82+.3*mix(.5,grain,detail));
    clay=mix(clay,vec3(.34,.38,.17),.20*(1.-uWear)*smoothstep(.35,.7,blot));
    clay=mix(clay,vec3(.25,.36,.13)*(.75+.5*grain),uGrass*(.40+.35*blot)*(1.-.8*uWear));
    clay=mix(clay,vec3(.66,.50,.32)*(.86+.24*grain),uDust*.6);
    float rough=0.;
    rough+=smoothstep(1.,.2,length((p-vec2(.35,-.5))/vec2(.8,.9)));
    rough+=smoothstep(1.,.2,length((p-vec2(.5,-17.))/vec2(.8,1.3)));
    rough+=smoothstep(1.,.2,length((p-vec2(.62,-3.2))/vec2(.4,1.6)))*.6;
    clay=mix(clay,vec3(.36,.27,.16)*(.7+.6*grain),clamp(rough,0.,1.)*(.35+.45*uWear));
    g=mix(g,clay,pit);
    // Creases.
    float w=0.;
    vec2 l=max(aa,vec2(.006));
    w=max(w,rect(p,vec2(0.,.025),vec2(1.83,.026),l));
    w=max(w,rect(p,vec2(0.,1.22),vec2(1.32,.025),l));
    w=max(w,rect(vec2(abs(p.x),p.y),vec2(1.345,.95),vec2(.025,1.2),l));
    w=max(w,rect(p,vec2(0.,-17.705),vec2(1.83,.026),l));
    w=max(w,rect(p,vec2(0.,-18.90),vec2(1.32,.025),l));
    w=max(w,rect(vec2(abs(p.x),p.y),vec2(1.345,-18.63),vec2(.025,1.2),l));
    g=mix(g,vec3(.86,.86,.82)*(.8+.25*grain),w*(.93-.35*clamp(rough,0.,1.)*grain));
    // Boundary rope and its shade.
    float r=(e-1.)*70.; float ra=max(.02,fwidth(r));
    g*=1.-.35*smoothstep(.5,.1,abs(r-.3));
    g=mix(g,vec3(.88,.87,.82),1.-smoothstep(.10,.10+ra,abs(r)));
    vec3 c=g*(vec3(.40,.47,.56)*AMB+SUNC*SUN.y);
    o=vec4(tone(haze(c,dist)),1.);
  }`;

  const SKY_VS = `#version 300 es
  layout(location=0) in vec2 a; out vec2 vP; void main(){ vP=a; gl_Position=vec4(a,.99999,1.); }`;
  const SKY_FS = `#version 300 es
  precision highp float; in vec2 vP; out vec4 o; uniform vec3 uR,uU,uF; uniform vec2 uTan; uniform float uT; ${COMMON} ${NOISE}
  void main(){
    vec3 d=normalize(uF+uR*vP.x*uTan.x+uU*vP.y*uTan.y);
    float h=max(d.y,0.);
    vec3 c=mix(vec3(.62,.74,.86),vec3(.13,.32,.66),pow(clamp(h*1.5,0.,1.),.62));
    c=mix(c,vec3(.60,.64,.69),uCloud*.8);
    vec2 q=d.xz/(d.y+.11)*1.15+uT*.004;
    float k=smoothstep(.50-.34*uCloud,.80-.20*uCloud,fbm(q)+.16*fbm(q*3.1))*smoothstep(.01,.13,d.y);
    c=mix(c,mix(vec3(.74,.78,.84),vec3(1.12,1.10,1.06),fbm(q*1.7+3.))*(1.-.30*uCloud),k*.85);
    c+=SUNC*.5*pow(max(0.,dot(d,SUN)),220.);
    o=vec4(tone(c),1.);
  }`;

  const STAND_VS = `#version 300 es
  layout(location=0) in vec3 a; layout(location=1) in vec3 b; uniform mat4 uVP; out vec3 vW; out vec3 vU;
  void main(){ vW=a; vU=b; gl_Position=uVP*vec4(a,1.); }`;
  const STAND_FS = `#version 300 es
  precision highp float; in vec3 vW; in vec3 vU; out vec4 o; uniform vec3 uCam; uniform float uT,uCheer; ${COMMON} ${NOISE}
  void main(){
    int k=int(vU.z+.5); vec3 c; float u=vU.x, v=vU.y; float px=fwidth(u);
    if(k==0){ // boundary boards
      float id=floor(u/9.); float h=hash(vec2(id,3.));
      vec3 b=h<.34?vec3(.03,.10,.07):h<.67?vec3(.78,.76,.68):vec3(.05,.08,.20);
      float edge=step(.08,v)*step(v,.95);
      float t=step(.35,v)*step(v,.68)*step(.18,fract(u/9.))*step(fract(u/9.),.82)*step(.28,hash(vec2(floor(u*2.6),id)));
      c=mix(b*.6,b,edge); c=mix(c,h<.34||h>.67?vec3(.72,.70,.60):vec3(.05,.16,.10),t*.8);
    } else if(k==1){ // seats and people
      vec2 s=vec2(u/.62,v/.80); vec2 id=floor(s), f=fract(s)-.5;
      float h=hash(id), h2=hash(id+71.3), h3=hash(id+13.7);
      float aisle=step(.93,fract(u/14.));
      vec3 seat=mix(vec3(.05,.13,.10),vec3(.07,.18,.13),h2)*(.55+.45*smoothstep(-.5,.1,f.y));
      float jump=uCheer*.22*abs(sin(uT*7.+h*6.28));
      vec3 shirt=h2<.40?vec3(.72,.71,.66):h2<.55?vec3(.58,.46,.20):h2<.68?vec3(.16,.24,.42):h2<.80?vec3(.46,.12,.10):h2<.90?vec3(.10,.24,.15):vec3(.40,.50,.60);
      vec3 hat=h3<.5?vec3(.74,.68,.52):h3<.75?vec3(.70,.70,.68):vec3(.14,.10,.07);
      float body=1.-smoothstep(.30,.42,max(abs(f.x)*1.15,abs(f.y+.22-jump)*1.2));
      float head=1.-smoothstep(.13,.21,length((f-vec2(0.,.17+jump))*vec2(1.,.95)));
      float here=step(h,.80)*(1.-aisle);
      c=seat; c=mix(c,shirt,body*here); c=mix(c,vec3(.50,.32,.22),head*here); c=mix(c,hat,head*here*step(.18+jump,f.y));
      c=mix(c,vec3(.42,.41,.38),aisle);
      c*=mix(1.,.42,smoothstep(8.5,13.,v)); // shade under the roof
    } else if(k==2){ c=mix(vec3(.62,.63,.62),vec3(.50,.52,.53),step(.5,fract(u/2.4))); }
    else if(k==3){ c=vec3(.10,.12,.11); }
    else if(k==4){ // grass bank
      float n=fbm(vec2(u,v)*.6); c=mix(vec3(.10,.22,.05),vec3(.17,.31,.08),n);
      vec2 s=vec2(u/1.5,v/1.5); vec2 id=floor(s), f=fract(s)-.5; float h=hash(id+5.);
      vec3 sh=hash(id+9.)<.5?vec3(.75,.73,.68):hash(id+2.)<.5?vec3(.50,.15,.12):vec3(.18,.28,.50);
      float jump=uCheer*.2*abs(sin(uT*7.+h*6.28));
      c=mix(c,sh,step(h,.40)*(1.-smoothstep(.14,.2,length((f+vec2(0.,.05-jump))*vec2(1.2,.9)))));
      c=mix(c,vec3(.52,.34,.24),step(h,.40)*(1.-smoothstep(.07,.11,length(f-vec2(0.,.17+jump)))));
    } else { // pavilion wall behind the sightscreen
      vec2 s=vec2(u/3.2,v/3.4); vec2 f=fract(s);
      c=vec3(.40,.20,.14)*(.8+.3*noise(vec2(u*3.,v*9.)));
      float win=step(.24,f.x)*step(f.x,.76)*step(.28,f.y)*step(f.y,.80);
      float frame=step(.19,f.x)*step(f.x,.81)*step(.23,f.y)*step(f.y,.85);
      c=mix(c,vec3(.80,.79,.73),frame); c=mix(c,vec3(.10,.15,.19),win);
    }
    vec3 l=k==2?vec3(1.5-.3*uCloud):vec3(.95,.95,.92)+.35*SUNC*max(0.,-normalize(vW-vec3(0.,0.,-8.8)).x*.8+.2);
    o=vec4(tone(haze(c*l,length(vW-uCam))),1.);
  }`;

  const COPY_FS = `#version 300 es
  precision highp float; uniform highp sampler2D uPic; out vec4 o;
  void main(){ o=vec4(texelFetch(uPic,ivec2(gl_FragCoord.xy),0).rgb,1.); }`;

  const RIB_VS = `#version 300 es
  layout(location=0) in vec3 a; layout(location=1) in vec4 c; uniform mat4 uVP; out vec4 vC;
  void main(){ vC=c; gl_Position=uVP*vec4(a,1.); }`;
  const RIB_FS = `#version 300 es
  precision mediump float; in vec4 vC; out vec4 o; void main(){ o=vC; }`;

  // ---- meshes ---------------------------------------------------------------
  function sphere(nu, nv) {
    const p = [];
    const n = [];
    const ix = [];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const t = (j / nv) * Math.PI;
        const a = (i / nu) * 2 * Math.PI;
        const v = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)];
        p.push(...v, 0);
        n.push(...v);
      }
    grid(ix, nu, nv);
    return { p, n, ix };
  }
  function grid(ix, nu, nv) {
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = j * (nu + 1) + i;
        ix.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
      }
  }
  // Unit capsule from y=0 to y=1. The w component pushes the round caps out by
  // the radius, so limbs of any length keep hemispherical ends.
  function capsule(nu, nh) {
    const p = [];
    const n = [];
    const ix = [];
    const rows = [];
    for (let j = 0; j <= nh; j++) rows.push([1, (j / nh) * (Math.PI / 2)]);
    for (let j = 0; j <= nh; j++) rows.push([0, Math.PI / 2 + (j / nh) * (Math.PI / 2)]);
    for (const [y, t] of rows)
      for (let i = 0; i <= nu; i++) {
        const a = (i / nu) * 2 * Math.PI;
        const v = [Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)];
        p.push(v[0], y, v[2], v[1] || 1e-5);
        n.push(...v);
      }
    grid(ix, nu, rows.length - 1);
    return { p, n, ix };
  }
  function polys(faces) {
    const p = [];
    const n = [];
    const ix = [];
    for (const f of faces) {
      const nn = V.norm(V.cross(V.sub(f[1], f[0]), V.sub(f[2], f[0])));
      const b = p.length / 4;
      for (const v of f) {
        p.push(...v, 0);
        n.push(...nn);
      }
      for (let i = 1; i < f.length - 1; i++) ix.push(b, b + i, b + i + 1);
    }
    return { p, n, ix };
  }
  function box() {
    const q = [];
    for (let a = 0; a < 3; a++)
      for (const s of [-0.5, 0.5]) {
        const f = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].map(([u, v]) => {
          const o = [0, 0, 0];
          o[a] = s;
          o[(a + 1) % 3] = u;
          o[(a + 2) % 3] = v;
          return o;
        });
        q.push(s > 0 ? f : f.reverse());
      }
    return polys(q);
  }
  function cylinder(nu) {
    const q = [];
    const ring = (y) => Array.from({ length: nu }, (_, i) => [Math.cos((i / nu) * 6.28318), y, Math.sin((i / nu) * 6.28318)]);
    const a = ring(0);
    const b = ring(1);
    for (let i = 0; i < nu; i++) q.push([a[i], b[i], b[(i + 1) % nu], a[(i + 1) % nu]]);
    q.push(b.slice().reverse(), a);
    const m = polys(q);
    for (let i = 0; i < nu * 4; i++) {
      const l = Math.hypot(m.p[i * 4], m.p[i * 4 + 2]);
      m.n[i * 3] = m.p[i * 4] / l;
      m.n[i * 3 + 1] = 0;
      m.n[i * 3 + 2] = m.p[i * 4 + 2] / l;
    }
    return m;
  }
  // Bat blade: y 0 at the shoulder to 1 at the toe, flat face on +z, spine on -z.
  const BLADE = [[0, 0.36, 0.55], [0.035, 0.78, 0.6], [0.09, 1, 0.62], [0.3, 1, 0.72], [0.62, 1, 1], [0.8, 1, 0.95], [0.94, 1, 0.6], [0.985, 0.93, 0.45], [1, 0.8, 0.38]];
  // Its back again, a hair further out, with picture coordinates: x, y, z, u, v.
  function bladeBack() {
    const row = ([y, w, d]) => [[-w / 2, 0.42 - 0.36 * Math.min(1, d + 0.2)], [-w * 0.08, 0.5 - d], [w * 0.08, 0.5 - d], [w / 2, 0.42 - 0.36 * Math.min(1, d + 0.2)]]
      .map(([x, z]) => [x, y, z - 0.035, x + 0.5, y]);
    const rows = BLADE.slice(1).map(row);
    const out = [];
    for (let i = 0; i < rows.length - 1; i++)
      for (let j = 0; j < 3; j++) {
        const [a, b, c, d] = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]];
        for (const v of [a, b, d, b, c, d]) out.push(v); // cut the same way as the blade, or the wood shows through
      }
    return out;
  }
  function blade() {
    const sec = BLADE.map(([y, w, d]) => {
      const h = w / 2;
      return [[-h, y, 0.42], [-h * 0.9, y, 0.5], [h * 0.9, y, 0.5], [h, y, 0.42], [h, y, 0.42 - 0.36 * Math.min(1, d + 0.2)], [h * 0.16, y, 0.5 - d], [-h * 0.16, y, 0.5 - d], [-h, y, 0.42 - 0.36 * Math.min(1, d + 0.2)]];
    });
    const q = [];
    for (let i = 0; i < sec.length - 1; i++)
      for (let j = 0; j < 8; j++) q.push([sec[i][j], sec[i + 1][j], sec[i + 1][(j + 1) % 8], sec[i][(j + 1) % 8]]);
    q.push(sec[0].slice(), sec[sec.length - 1].slice().reverse());
    return polys(q);
  }

  // ---- the ring of stands ---------------------------------------------------
  function stands() {
    const pos = [];
    const uv = [];
    const N = 220;
    const at = (a, k, y) => [Math.sin(a) * P.BOUND.a * k, y, P.BOUND.z - Math.cos(a) * P.BOUND.b * k];
    const quad = (a0, a1, u0, u1, k0, y0, v0, k1, y1, v1, kind) => {
      const A = at(a0, k0, y0), B = at(a1, k0, y0), C = at(a1, k1, y1), D = at(a0, k1, y1);
      for (const [q, u, v] of [[A, u0, v0], [B, u1, v0], [C, u1, v1], [A, u0, v0], [C, u1, v1], [D, u0, v1]]) {
        pos.push(...q);
        uv.push(u, v, kind);
      }
    };
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * 2 * Math.PI;
      const a1 = ((i + 1) / N) * 2 * Math.PI;
      const u0 = a0 * 78;
      const u1 = a1 * 78;
      const mid = (((a0 + a1) / 2) * 180) / Math.PI;
      const deg = mid > 180 ? mid - 360 : mid; // 0 = straight behind the bowler, + = off side
      const ad = Math.abs(deg);
      if (ad > 6.2) quad(a0, a1, u0, u1, 1.075, 0, 0, 1.075, 1.05, 1, 0);
      if (ad < 17) {
        quad(a0, a1, u0, u1, 1.27, 0, 0, 1.27, 9, 9, 5);
        quad(a0, a1, u0, u1, 1.25, 9, 0, 1.42, 12.5, 1, 2);
      } else if (deg < -28 && deg > -112) {
        quad(a0, a1, u0, u1, 1.1, 0.3, 0, 1.36, 6.4, 19, 4);
      } else {
        quad(a0, a1, u0, u1, 1.1, 1.1, 0, 1.36, 11, 21, 1);
        quad(a0, a1, u0, u1, 1.36, 11, 0, 1.36, 15.5, 1, 3);
        quad(a0, a1, u0, u1, 1.2, 14.6, 0, 1.4, 16.2, 1, 2);
        quad(a0, a1, u0, u1, 1.2, 14.6, 0, 1.2, 15.15, 1, 3);
      }
    }
    return { pos, uv, n: pos.length / 3 };
  }

  // ---- renderer -------------------------------------------------------------
  const STRIDE = 24;
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = (this.gl = canvas.getContext('webgl2', { antialias: true, stencil: true, alpha: false, powerPreference: 'high-performance' }));
      if (!gl) throw new Error('WebGL2 is not available in this browser');
      this.wear = 0.3;
      this.cloud = this.grass = this.dust = 0; // the weather and the kind of pitch
      this.cheer = 0;
      this.quality = 1; // lowered by the game on machines that can't keep up
      this.clock = 0; // clouds and crowd: runs only while the scenery is being drawn
      this.sheetArt = null; // the picture for the back of the bat
      this.build();
      // Phones can take the graphics memory back while you are in another app. Everything
      // in it is then gone, and has to be made again once the browser hands it back.
      this.lost = false;
      this.onLost = this.onBack = () => {};
      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault(); // or it never comes back
        this.gone();
      });
      canvas.addEventListener('webglcontextrestored', () => {
        try {
          this.build();
        } catch (e) {
          return console.error(e); // still lost: the game offers to reload
        }
        this.lost = false;
        this.onBack();
      });
    }

    gone() {
      if (this.lost) return;
      this.lost = true;
      this.onLost();
    }

    // Everything that lives in graphics memory.
    build() {
      const gl = this.gl;
      this.prog = {
        mesh: this.program(MESH_VS, MESH_FS),
        ground: this.program(QUAD_VS, GROUND_FS),
        sky: this.program(SKY_VS, SKY_FS),
        stand: this.program(STAND_VS, STAND_FS),
        rib: this.program(RIB_VS, RIB_FS),
        copy: this.program(SKY_VS, COPY_FS),
        decal: this.program(DECAL_VS, DECAL_FS),
      };
      const geo = { sphere: sphere(20, 14), capsule: capsule(12, 4), box: box(), cyl: cylinder(18), blade: blade() };
      this.lists = {};
      for (const list of ['scene', 'main', 'plain', 'ghost']) {
        this.lists[list] = {};
        for (const g in geo) this.lists[list][g] = this.batch(geo[g]);
      }
      this.quad = this.vao([[0, 2, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])]]);
      const st = stands();
      this.stand = this.vao([[0, 3, new Float32Array(st.pos)], [1, 3, new Float32Array(st.uv)]]);
      this.standN = st.n;
      const bb = bladeBack();
      this.back = this.vao([[0, 3, new Float32Array(bb.flatMap((v) => v.slice(0, 3)))], [1, 2, new Float32Array(bb.flatMap((v) => v.slice(3)))]]);
      this.backN = bb.length;
      this.art = null; // the stickers, if there are any
      this.decal = null; // where the bat is this frame
      this.rib = gl.createVertexArray();
      this.ribBuf = gl.createBuffer();
      gl.bindVertexArray(this.rib);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ribBuf);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
      gl.bindVertexArray(null);
      this.ribData = [];
      this.shot = null; // the view the snapshot was taken from
      this.seen = null; // the view last drawn in full
      this.pic = null; // the snapshot
      this.lit = undefined;
      this.noiseTile();
      CK.drawSurrounds(this);
      this.stickers(this.sheetArt);
    }

    noiseTile() {
      const gl = this.gl;
      const rnd = CK.rng(11);
      const data = new Uint8Array(256 * 256).map(() => Math.floor(rnd() * 256));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    // Put a picture on the back of the bat, or take it off with null.
    stickers(canvas) {
      const gl = this.gl;
      this.sheetArt = canvas;
      if (this.lost && gl.isContextLost()) return; // build() will do it
      if (this.art) gl.deleteTexture(this.art);
      this.art = null;
      if (!canvas) return;
      this.art = gl.createTexture();
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.art);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    }

    // Is this view of the scenery, near enough to the dot, the one in `d`?
    same(d, cam, w, h) {
      return (
        d && d.w === w && d.h === h && d.flip === cam.flip && this.cheer < 0.01 && Math.abs(d.wear - this.wear) < 0.004 &&
        d.cloud === this.cloud && d.grass === this.grass && d.dust === this.dust &&
        Math.max(Math.abs(cam.yaw - d.yaw), Math.abs(cam.pitch - d.pitch), Math.abs(cam.fov - d.fov)) < 1.5e-4 &&
        V.len(V.sub(cam.pos, d.pos)) < 1e-3
      );
    }

    // Every shader that is lit needs to know how cloudy it is.
    light() {
      const gl = this.gl;
      if (this.lit === this.cloud) return;
      this.lit = this.cloud;
      for (const k in this.prog) {
        const { p, u } = this.prog[k];
        if (!u.uCloud) continue;
        gl.useProgram(p);
        gl.uniform1f(u.uCloud, this.cloud);
      }
    }

    // Lay down the scenery: from the snapshot if there is one for this view.
    backdrop(cam, vp, ax, aspect, w, h) {
      const gl = this.gl;
      this.light();
      if (this.same(this.shot, cam, w, h)) {
        gl.disable(gl.DEPTH_TEST);
        gl.useProgram(this.prog.copy.p);
        gl.bindVertexArray(this.quad);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.enable(gl.DEPTH_TEST);
        return;
      }
      this.scenery(cam, vp, ax, aspect);
      // Take the snapshot only when the camera has stopped: here on the second frame.
      const still = this.same(this.seen, cam, w, h);
      this.seen = { w, h, flip: cam.flip, pos: cam.pos.slice(), yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov, wear: this.wear, cloud: this.cloud, grass: this.grass, dust: this.dust };
      if (still) {
        gl.activeTexture(gl.TEXTURE1);
        if (!this.pic || this.pic.w !== w || this.pic.h !== h) {
          if (this.pic) gl.deleteTexture(this.pic.tex);
          const tex = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB8, w, h);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
          this.pic = { tex, w, h };
        }
        gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
        this.shot = this.seen;
      }
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }

    scenery(cam, vp, ax, aspect) {
      const gl = this.gl;
      let pr = this.prog.stand;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniform3fv(pr.u.uCam, cam.pos);
      gl.uniform1f(pr.u.uT, this.clock);
      gl.uniform1f(pr.u.uCheer, this.cheer);
      gl.bindVertexArray(this.stand);
      gl.drawArrays(gl.TRIANGLES, 0, this.standN);

      pr = this.prog.mesh;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniform3fv(pr.u.uCam, cam.pos);
      gl.uniform1f(pr.u.uShadow, 0);
      this.drawLists(['scene']);

      pr = this.prog.ground;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniform3fv(pr.u.uCam, cam.pos);
      gl.uniform1f(pr.u.uWear, this.wear);
      gl.uniform1f(pr.u.uGrass, this.grass);
      gl.uniform1f(pr.u.uDust, this.dust);
      gl.bindVertexArray(this.quad);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      pr = this.prog.sky;
      gl.useProgram(pr.p);
      gl.uniform3fv(pr.u.uR, ax.right);
      gl.uniform3fv(pr.u.uU, ax.up);
      gl.uniform3fv(pr.u.uF, ax.fwd);
      const t = Math.tan(cam.fov / 2);
      gl.uniform2f(pr.u.uTan, t * aspect * cam.flip, t);
      gl.uniform1f(pr.u.uT, this.clock);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    program(vs, fs) {
      const gl = this.gl;
      const p = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i).name;
        u[name] = gl.getUniformLocation(p, name);
      }
      gl.useProgram(p);
      if (u.uNoise) gl.uniform1i(u.uNoise, 0);
      if (u.uPic) gl.uniform1i(u.uPic, 1);
      if (u.uArt) gl.uniform1i(u.uArt, 2);
      return { p, u };
    }

    vao(attrs) {
      const gl = this.gl;
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      for (const [loc, size, data] of attrs) {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      }
      gl.bindVertexArray(null);
      return v;
    }

    batch(g) {
      const gl = this.gl;
      const vao = this.vao([[0, 4, new Float32Array(g.p)], [1, 3, new Float32Array(g.n)]]);
      gl.bindVertexArray(vao);
      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(g.ix), gl.STATIC_DRAW);
      const inst = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      for (let i = 0; i < 6; i++) {
        gl.enableVertexAttribArray(2 + i);
        gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
        gl.vertexAttribDivisor(2 + i, 1);
      }
      gl.bindVertexArray(null);
      return { vao, inst, count: g.ix.length, data: new Float32Array(STRIDE * 64), n: 0 };
    }

    // Queue one instance. m: 16 numbers, column-major. c: [r,g,b] 0..1.
    add(mesh, m, c, o) {
      const b = this.lists[(o && o.list) || 'main'][mesh];
      if ((b.n + 1) * STRIDE > b.data.length) {
        const d = new Float32Array(b.data.length * 2);
        d.set(b.data);
        b.data = d;
      }
      const at = b.n++ * STRIDE;
      b.data.set(m, at);
      b.data[at + 16] = c[0];
      b.data[at + 17] = c[1];
      b.data[at + 18] = c[2];
      b.data[at + 19] = (o && o.alpha) || 1;
      b.data[at + 20] = (o && o.taper) || 1;
      b.data[at + 21] = (o && o.spec) || 0;
      b.data[at + 22] = (o && o.glow) || 0;
    }

    limb(a, b, r, c, o) {
      const d = V.sub(b, a);
      const l = V.len(d) || 1e-4;
      const y = V.mul(d, 1 / l);
      const x = V.norm(V.cross(y, Math.abs(y[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0]));
      const z = V.cross(x, y);
      this.add('capsule', M4.basis(V.mul(x, r), d, V.mul(z, r), a), c, o);
    }

    ball(p, r, c, o) {
      const s = Array.isArray(r) ? r : [r, r, r];
      this.add('sphere', [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, p[0], p[1], p[2], 1], c, o);
    }

    block(p, s, c, o) {
      this.add('box', [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, p[0], p[1], p[2], 1], c, o);
    }

    // Ribbon of points facing the camera; width and colour per point.
    ribbon(pts, cam) {
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const dir = V.sub(b.p, a.p);
        const side = V.norm(V.cross(dir, V.sub(cam.pos, a.p)));
        const q = [V.mad(a.p, side, a.w), V.mad(a.p, side, -a.w), V.mad(b.p, side, b.w), V.mad(b.p, side, -b.w)];
        for (const [v, c] of [[q[0], a.c], [q[1], a.c], [q[2], b.c], [q[1], a.c], [q[3], b.c], [q[2], b.c]]) this.ribData.push(...v, ...c);
      }
    }

    sheet(a, b, c, d, c0, c1) {
      for (const [p, k] of [[a, c0], [b, c0], [c, c1], [a, c0], [c, c1], [d, c1]]) this.ribData.push(...p, ...k);
    }

    ring(p, r0, r1, c, n = 28) {
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28318;
        const b = ((i + 1) / n) * 6.28318;
        const v = (t, r) => [p[0] + Math.cos(t) * r, p[1], p[2] + Math.sin(t) * r];
        for (const q of [v(a, r0), v(a, r1), v(b, r1), v(a, r0), v(b, r1), v(b, r0)]) this.ribData.push(...q, ...c);
      }
    }

    resize() {
      const cw = this.canvas.clientWidth;
      const ch = this.canvas.clientHeight;
      // Very large screens gain nothing you can see from more than about 4 million dots.
      const d = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(4.2e6 / Math.max(1, cw * ch))) * this.quality;
      const w = Math.max(1, Math.round(cw * d));
      const h = Math.max(1, Math.round(ch * d));
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      return w / h;
    }

    drawLists(names, prog) {
      const gl = this.gl;
      for (const name of names)
        for (const g in this.lists[name]) {
          const b = this.lists[name][g];
          if (!b.n) continue;
          gl.bindVertexArray(b.vao);
          gl.drawElementsInstanced(gl.TRIANGLES, b.count, gl.UNSIGNED_SHORT, 0, b.n);
        }
    }

    render(cam, time) {
      const gl = this.gl;
      if (this.lost) return this.empty();
      const aspect = this.resize();
      const proj = M4.persp(cam.fov, aspect, 0.08, 420);
      proj[0] *= cam.flip;
      gl.frontFace(cam.flip < 0 ? gl.CW : gl.CCW); // a mirror turns every face round
      const vp = M4.mul(proj, M4.view(cam));
      const ax = cam.axes();
      const { width: w, height: h } = this.canvas;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0.6, 0.72, 0.84, 1);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);

      for (const l in this.lists)
        for (const g in this.lists[l]) {
          const b = this.lists[l][g];
          if (!b.n || (l === 'scene' && b.sent)) continue;
          b.sent = true;
          gl.bindBuffer(gl.ARRAY_BUFFER, b.inst);
          gl.bufferData(gl.ARRAY_BUFFER, b.data.subarray(0, b.n * STRIDE), l === 'scene' ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
        }

      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      if (!this.same(this.shot, cam, w, h)) this.clock += Math.min(0.05, Math.max(0, time - (this.lastT ?? time)));
      this.lastT = time;
      this.backdrop(cam, vp, ax, aspect, w, h);

      let pr = this.prog.mesh;
      gl.useProgram(pr.p);
      gl.uniformMatrix4fv(pr.u.uVP, false, vp);
      gl.uniform3fv(pr.u.uCam, cam.pos);

      // Shadows: every caster squashed onto the turf, stencilled so they don't stack.
      gl.uniform1f(pr.u.uShadow, 1);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.depthMask(false);
      this.drawLists(['main', 'ghost']);
      gl.disable(gl.STENCIL_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);

      gl.uniform1f(pr.u.uShadow, 0);
      this.drawLists(['main', 'plain']);

      // The batter's own body: depth first, then colour, so it reads as one ghost.
      gl.colorMask(false, false, false, false);
      this.drawLists(['ghost']);
      gl.colorMask(true, true, true, true);
      gl.enable(gl.BLEND);
      gl.depthFunc(gl.LEQUAL);
      this.drawLists(['ghost']);

      if (this.art && this.decal) {
        pr = this.prog.decal;
        gl.useProgram(pr.p);
        gl.uniformMatrix4fv(pr.u.uVP, false, vp);
        gl.uniformMatrix4fv(pr.u.uM, false, this.decal.m);
        gl.uniform3fv(pr.u.uCam, cam.pos);
        gl.uniform1f(pr.u.uAlpha, this.decal.alpha);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(this.back);
        gl.drawArrays(gl.TRIANGLES, 0, this.backN);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
      this.decal = null;

      if (this.ribData.length) {
        pr = this.prog.rib;
        gl.useProgram(pr.p);
        gl.uniformMatrix4fv(pr.u.uVP, false, vp);
        gl.bindVertexArray(this.rib);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.ribBuf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.ribData), gl.DYNAMIC_DRAW);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 0, this.ribData.length / 7);
        gl.depthMask(true);
      }
      gl.bindVertexArray(null);
      this.empty();
    }

    // Ready for the next frame.
    empty() {
      this.ribData.length = 0;
      for (const l in this.lists) if (l !== 'scene') for (const g in this.lists[l]) this.lists[l][g].n = 0;
    }
  }

  class Camera {
    constructor() {
      this.pos = [0.25, 1.78, 3.5];
      this.yaw = 0; // 0 looks at the bowler, + turns to the off side
      this.pitch = -0.15;
      this.fov = 0.84;
      this.flip = 1; // -1 shows everything as in a mirror, for a left-hander
    }
    axes() {
      const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
      const fwd = [sy * cp, sp, -cy * cp];
      const right = [cy, 0, sy];
      return { fwd, right, up: V.cross(right, fwd) };
    }
    // Screen position (-1..1) to a point on the plane z = pz.
    toPlane(nx, ny, aspect, pz) {
      const { fwd, right, up } = this.axes();
      const t = Math.tan(this.fov / 2);
      const d = V.mad(V.mad(fwd, right, nx * this.flip * t * aspect), up, ny * t);
      const k = (pz - this.pos[2]) / Math.min(-0.05, d[2]);
      return [this.pos[0] + d[0] * k, this.pos[1] + d[1] * k];
    }
    toScreen(p, aspect) {
      const { fwd, right, up } = this.axes();
      const d = V.sub(p, this.pos);
      const z = V.dot(d, fwd);
      const t = Math.tan(this.fov / 2);
      return [(this.flip * V.dot(d, right)) / (z * t * aspect), V.dot(d, up) / (z * t), z];
    }
  }

  CK.Renderer = Renderer;
  CK.Camera = Camera;
  CK.clampAngle = (a) => {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  };
})(window);
