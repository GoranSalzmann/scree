/* Scree demo: GLSL. One full-screen ray march, a light-grid update, a cube pass for debris,
   a temporal resolve, bloom, and the final lens pass. */
const SCREE_GLSL = (() => {
  const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp usampler3D;
`;
  const FULL = HEAD + `out vec2 uv; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); uv=p*.5+.5; gl_Position=vec4(p,0,1); }`;

  /* Where the camera is, shared by every pass that draws a view. */
  const VIEW = `layout(std140) uniform View{ mat3 uRot; vec3 uCam; vec2 uTan; vec2 uShift; vec2 uJit; };`;

  /* The ray march, written out twice: once returning what it hit, once for shadow rays that only need yes or no.
     uBrk holds, for each brick and each way a ray can lean, how many bricks ahead are empty. uMask holds a brick's
     64 voxels as bits, so crossing an occupied brick (up to ten steps) costs one read. */
  const march = (name, out, init, count, hit) => `bool ${name}(vec3 ro, vec3 rd, float t0, float tmax, int maxS${out}){
  ${init}
  rd=mix(rd,vec3(1e-5),lessThan(abs(rd),vec3(1e-5)));
  vec3 inv=1./rd, ai=abs(inv), s=sign(rd), a=-ro*inv, b=(vec3(N.x,uTop,N.z)-ro)*inv, lo=min(a,b), hi=max(a,b);
  float t=max(max(lo.x,lo.y),max(lo.z,t0)), t1=min(min(hi.x,hi.y),min(hi.z,tmax));
  if(t>=t1) return false;
  vec3 mask=t>t0?vec3(equal(lo,vec3(t))):vec3(0), tt; // t0 must be open space, or the ray's own origin
  ivec3 up=ivec3(greaterThan(rd,vec3(0))), is=(up*2-1)*ivec3(1,256,16), v=clamp(ivec3(floor(ro+rd*t+mask*s*.5)),ivec3(0),N-1); int sh=(up.x|up.y<<1|up.z<<2)<<2;
  for(int i=0;i<maxS;i++){
    ${count}
    ivec3 c=v>>2; int e=int(texelFetch(uBrk,c.xzy,0).r>>sh)&15;
    if(e==0){
      // Place inside the brick, packed as x, z, y in four bits each and biased by 4, so leaving it shows up in one test.
      uvec2 q=texelFetch(uMask,c.xzy,0).rg; tt=vec3(v+up)*inv+a; v&=3; int p=(v.x|v.z<<4|v.y<<8)+0x444; bvec3 g=greaterThan(mask,vec3(0));
      for(int j=0;j<10;j++){
        int n=(p&3)|((p>>2)&12)|((p>>4)&48);
        if((((n<32?q.x:q.y)>>(n&31))&1u)!=0u){ if(t>=t1) return false; mask=vec3(g); v=c*4+ivec3(p&3,(p>>8)&3,(p>>4)&3); ${hit} return true; }
        t=min(tt.x,min(tt.y,tt.z)); g=lessThanEqual(tt,vec3(t)); tt+=mix(vec3(0),ai,g); p+=(g.x?is.x:0)+(g.y?is.y:0)+(g.z?is.z:0);
        ${count}
        if((p&0x444)!=0x444) break;
      }
      mask=vec3(g); v=c*4+ivec3(p&15,(p>>8)&15,(p>>4)&15)-4;
    } else {
      tt=vec3((c+up*(2*e-1)-(e-1))*4)*inv+a; t=min(tt.x,min(tt.y,tt.z)); mask=vec3(lessThanEqual(tt,vec3(t)));
      v=ivec3(floor(ro+rd*t+mask*s*.5));
    }
    if(t>=t1) return false; // t1 is never past the edge of the world
  }
  return false;
}`;

  /* Everything that needs to know about the world shares this block. */
  const WORLD = `
const ivec3 N=ivec3(320,112,320); const float WL=14.0;
uniform usampler3D uVox,uBrk,uMask; uniform sampler3D uLamp; uniform sampler2D uGI,uPal,uNoise;
layout(std140) uniform World{ vec3 uSun; float uLampI; vec3 uSunX; float uNight; vec3 uSunY; float uTime; vec3 uSunCol; float uBounce; vec3 uZen; float uSunOn; vec3 uHor; float uTop; vec3 uGlow; vec3 uDeep; };
${VIEW}

struct Hit{ float t; ivec3 v; vec3 n; uint m; int steps; };

${march('trace', ', out Hit h', 'h.t=tmax; h.n=vec3(0,1,0); h.v=ivec3(0); h.m=0u; h.steps=0;', 'h.steps++;', 'h.t=t; h.v=v; h.m=texelFetch(uVox,v.xzy,0).r; h.n=mask.x>0.?vec3(-s.x,0,0):mask.y>0.?vec3(0,-s.y,0):vec3(0,0,-s.z);')}
${march('blocked', '', '', '', '')}
float h31(ivec3 v){ uint h=uint(v.x)*374761393u+uint(v.y)*668265263u+uint(v.z)*2246822519u; h=(h^(h>>13))*1274126177u; return float((h^(h>>16))&0xffffu)/65535.; }
vec3 lin(vec3 c){ return c*c*(c*.305+.695); }
vec3 albedo(uint m, ivec3 v){
  vec4 a=texelFetch(uPal,ivec2(int(m),0),0), b=texelFetch(uPal,ivec2(int(m),1),0);
  float k=(h31(v)-.5)*b.g*2.+(h31(v>>2)-.5)*b.g*.9;
  return lin(clamp(a.rgb*(1.+k),0.,1.));
}
/* emissive: x = strength, y = 1 for lamps that follow the time of day */
float glowOf(uint m){ vec4 a=texelFetch(uPal,ivec2(int(m),0),0), b=texelFetch(uPal,ivec2(int(m),1),0); return a.a*(b.b>.5?uLampI*1.5:7.); }
/* The light grid's 56 layers lie side by side in one flat texture, 8 across, so a single draw can update all of them. */
ivec2 slot(ivec3 c){ return c.xz+ivec2(c.y&7,c.y>>3)*160; }
vec4 cell(ivec3 c){ return texelFetch(uGI,slot(clamp(c,ivec3(0),N/2-1)),0); }
vec4 gi(vec3 p){
  float y=clamp(p.y*.5-.5,0.,55.), f=floor(y); vec2 q=clamp(p.xz*.5,vec2(.5),vec2(159.5)), px=1./vec2(1280,1120); int a=int(f), b=min(a+1,55);
  return mix(texture(uGI,(q+vec2(a&7,a>>3)*160.)*px),texture(uGI,(q+vec2(b&7,b>>3)*160.)*px),y-f);
}
vec3 lampAt(vec3 p){ vec3 l=texture(uLamp,(p/vec3(N)).xzy).rgb; return l*l*uLampI; }
vec3 sky(vec3 d){
  float y=max(d.y,0.), s=max(dot(d,uSun),0.);
  vec3 c=mix(uHor,uZen,1.-exp(-y*3.4));
  c+=uGlow*(pow(s,5.)*.3+pow(s,40.)*.7)*exp(-y*1.5);
  return c;
}
`;

  /* ------------------------------------------------ light grid: one bounce ray and one sun ray per cell */
  const GI = HEAD + WORLD + `
uniform int uSweep; uniform vec3 uDir,uSunJ; uniform float uAlpha; uniform vec4 uEdit; out vec4 o;
void main(){
  ivec2 f=ivec2(gl_FragCoord.xy), g0=f/160; ivec3 c=ivec3(f.x%160,g0.x+g0.y*8,f.y%160), v0=c*2, v=v0; vec4 prev=texelFetch(uGI,f,0);
  uint w=texelFetch(uBrk,(v0>>2).xzy,0).r; float al=uAlpha; bool open=false;
  // Open air with no brick around it is only ever seen through haze: a quarter of those cells per sweep, at matching weight.
  bool air=((w>>1|w>>2|w>>3)&0x11111111u)==0x11111111u&&abs(v0.y-14)>2;
  if(air){ if(((c.y+uSweep)&3)!=0){ o=prev; return; } al=1.-pow(1.-uAlpha,4.); }
  if((w&15u)!=0u){ open=true; v=v0+ivec3(uSweep&1,(uSweep>>1)&1,(uSweep>>2)&1); }
  else { uvec2 m=texelFetch(uMask,(v0>>2).xzy,0).rg; ivec3 r=v0&3; for(int i=0;i<8;i++){ int k=(i+uSweep)&7; ivec3 q=r+ivec3(k&1,(k>>1)&1,k>>2); int n=q.x|q.z<<2|q.y<<4; if((((n<32?m.x:m.y)>>(n&31))&1u)==0u){ v=v0-r+q; open=true; break; } } }
  if(!open){ // solid cell: borrow light from its neighbours so filtering never pulls in black
    vec4 s=cell(c+ivec3(1,0,0))+cell(c-ivec3(1,0,0))+cell(c+ivec3(0,1,0))*2.+cell(c-ivec3(0,1,0))*.5+cell(c+ivec3(0,0,1))+cell(c-ivec3(0,0,1));
    o=s/6.5; return;
  }
  vec3 p=vec3(v)+.5, dir=normalize(uDir+(vec3(h31(c+uSweep),h31(c.yzx+uSweep),h31(c.zxy+uSweep))-.5)*.5), L; Hit h;
  if(trace(p,dir,0.,420.,96,h)){
    vec3 q=p+dir*h.t+h.n*1.2; vec4 g=gi(q);
    L=albedo(h.m,h.v)*(uSunCol*uSunOn*max(dot(h.n,uSun),0.)*g.a+g.rgb+lampAt(q));
    if(h.m==23u) L+=vec3(2.6,.7,.12);
  } else L=dir.y>0.?sky(dir):uDeep*1.4+uHor*.10;
  if(dir.y<0.&&p.y>WL){ float tw=(WL-p.y)/dir.y; if(tw<h.t) L=mix(L,uDeep*1.4+uHor*.12,.6); }
  float sv=blocked(p,uSunJ,0.,360.,80)?0.:1.;
  float a=al; if(uEdit.w>0.&&distance(p,uEdit.xyz)<uEdit.w) a=max(a,.14);
  o=mix(prev,vec4(min(L,vec3(24)),sv),a);
}`;

  /* ------------------------------------------------ beam: one thick ray per 8x8 pixels crosses the empty space they share */
  const BEAM = HEAD + WORLD + `
uniform vec2 uRes; out vec4 o;
void main(){
  vec2 ndc=gl_FragCoord.xy*8./uRes*2.-1.-uShift; vec3 rd=normalize(uRot*vec3(ndc*uTan,1.));
  float k=5.2*1.4143*2.*max(uTan.x/uRes.x,uTan.y/uRes.y), t=0.; // k: how fast the beam widens, jitter included
  for(int i=0;i<40;i++){
    vec3 p=uCam+rd*t, q=clamp(p,vec3(.01),vec3(N)-.01); ivec3 c=ivec3(q)>>2; uint w=texelFetch(uBrk,c.xzy,0).r; int m=15; for(int j=0;j<32;j+=4) m=min(m,int(w>>j)&15);
    vec3 f=q-vec3(c*4), e=min(f,4.-f), d=abs(p-q); float open=max(float(m-1)*4.+min(e.x,min(e.y,e.z)),max(d.x,max(d.y,d.z))), s=(open-t*k)/(1.+k);
    if(m==0&&open<4.||s<.5) break; t+=s; if(t>3000.) break;
  }
  o=vec4(max(t-.05,0.));
}`;

  /* ------------------------------------------------ main view */
  const TRACE = HEAD + WORLD + `
uniform vec2 uRes; uniform vec4 uCur,uRip[8]; uniform vec2 uDep;
uniform float uSweepY,uMist,uSplit,uFrame,uFogOn; uniform vec3 uAbs; uniform sampler3D uAir; uniform sampler2D uBeam; uniform int uRefl,uRipN; MODE; out vec4 o;

float solid(ivec3 v){ return float(min(texelFetch(uVox,v.xzy,0).r,1u)); }
/* corner occlusion from the eight voxels around the face, plus a lit bevel on open edges */
vec2 corners(Hit h, vec3 p, float near){
  ivec3 n=ivec3(h.n), c=h.v+n, U=n.x!=0?ivec3(0,0,1):ivec3(1,0,0), V=n.y!=0?ivec3(0,0,1):ivec3(0,1,0);
  vec3 f=p-vec3(h.v); float u=clamp(dot(f,vec3(U)),0.,1.), w=clamp(dot(f,vec3(V)),0.,1.);
  float a=solid(c-U), b=solid(c+U), d=solid(c-V), e=solid(c+V);
  vec4 k=vec4(a+d+max(solid(c-U-V),a*d), b+d+max(solid(c+U-V),b*d), a+e+max(solid(c-U+V),a*e), b+e+max(solid(c+U+V),b*e));
  k=1.-k*.235; float ao=mix(mix(k.x,k.y,u),mix(k.z,k.w,u),w), bev=0.;
  if(near>0.){
    float s=.13;
    bev=max(max((1.-solid(h.v-U))*(1.-a)*smoothstep(s,0.,u),(1.-solid(h.v+U))*(1.-b)*smoothstep(1.-s,1.,u)),
            max((1.-solid(h.v-V))*(1.-d)*smoothstep(s,0.,w),(1.-solid(h.v+V))*(1.-e)*smoothstep(1.-s,1.,w)))*near;
    float seam=max(smoothstep(.07,0.,min(u,1.-u)),smoothstep(.07,0.,min(w,1.-w)));
    bev-=seam*(bev>0.?0.:.22)*near;
  }
  return vec2(ao,bev);
}
float cloudAt(ivec2 c){ vec4 n=texelFetch(uNoise,(c/2)&255,0); vec4 m=texelFetch(uNoise,(c+77)&255,0); return n.r*.86+m.r*.3; }
vec4 clouds(vec3 ro, vec3 rd){
  if(rd.y<.015) return vec4(0);
  const float Y=175., T=9., C=13.; float t0=(Y-ro.y)/rd.y, t1=(Y+T-ro.y)/rd.y; if(t0>3400.) return vec4(0);
  vec2 org=ro.xz+vec2(uTime*1.3,uTime*.4), p=(org+rd.xz*t0)/C, d=rd.xz/C, s=sign(d), inv=1./max(abs(d),1e-6); ivec2 c=ivec2(floor(p));
  vec2 side=(s*(vec2(c)-p)+s*.5+.5)*inv; float t=0.; vec3 n=vec3(0,-1,0);
  for(int i=0;i<9;i++){
    if(cloudAt(c)>.72){
      float lit=n.y<0.?.42:.5+.5*max(dot(n,uSun),0.); float fade=exp(-(t0+t)*.0011);
      return vec4(mix(uHor*.85+uZen*.3+uSunCol*.05,uSunCol*.5+uHor*.7,lit),fade*smoothstep(.015,.08,rd.y));
    }
    if(side.x<side.y){ t=side.x; side.x+=inv.x; c.x+=int(s.x); n=vec3(-s.x,0,0); } else { t=side.y; side.y+=inv.y; c.y+=int(s.y); n=vec3(0,0,-s.y); }
    if(t0+t>t1) break;
  }
  return vec4(0);
}
vec3 skyFull(vec3 ro, vec3 rd){
  vec3 c=sky(rd);
  if(uNight>.01){ vec3 q=rd*150.; ivec3 iq=ivec3(floor(q)); float h=h31(iq); if(h>.9965&&rd.y>.02) c+=uNight*vec3(.75,.85,1.)*(.25+.75*fract(h*7919.))*smoothstep(.02,.3,rd.y); }
  // the sun and moon are discs drawn in whole blocks
  float f=dot(rd,uSun);
  if(f>.9){ vec2 q=vec2(dot(rd,uSunX),dot(rd,uSunY))/f/.0085; q=floor(q)+.5; if(length(q)<4.6) c+=mix(uSunCol*7.,vec3(1.2,1.35,1.5)*(.75+.25*h31(ivec3(q*3.,7))),uNight)*smoothstep(-.02,.03,rd.y); }
  vec4 k=clouds(ro,rd); return mix(c,k.rgb,k.a);
}
vec3 waveN(vec2 p, float t){
  float fade=1./(1.+t*.011); vec2 q=floor(p*2.)*.5+.25; q=mix(q,p,smoothstep(120.,260.,t));
  vec2 n=(textureLod(uNoise,q*.021+uTime*vec2(.011,.007),0.).ba-.5)*.17+(textureLod(uNoise,q*.055-uTime*vec2(.017,.021),0.).ab-.5)*.12;
  for(int i=0;i<uRipN;i++){ vec4 r=uRip[i]; if(r.w<=0.) continue; float age=uTime-r.z; vec2 d=q-r.xy; float l=length(d)+.001, w=l-age*15.; n+=d/l*sin(w*.9)*exp(-w*w*.03-age*1.1)*r.w; }
  return normalize(vec3(n.x*fade,1,n.y*fade));
}
vec3 heat(float x){ x=clamp(x,0.,1.); return x<.33?mix(vec3(.01,.06,.08),vec3(.05,.42,.42),x*3.):x<.66?mix(vec3(.05,.42,.42),vec3(.96,.62,.12),x*3.-1.):mix(vec3(.96,.62,.12),vec3(1.,.2,.08),x*3.-2.); }
void main(){
  vec2 ndc=(gl_FragCoord.xy+uJit)/uRes*2.-1.-uShift; vec3 rd=normalize(uRot*vec3(ndc*uTan,1.));
  float ign=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))+uFrame*.61803399);
  // The sea is opaque 9.8 voxels down, so rays stop there, and a bed too murky to see is not shaded.
  float tw=rd.y<0.&&uCam.y>WL?(WL-uCam.y)/rd.y:1e9;
  Hit h; bool hit=trace(uCam,rd,texelFetch(uBeam,ivec2(gl_FragCoord.xy)>>3,0).r,tw<1e8?tw+9.9/max(-rd.y,1e-4):3000.,260,h); int steps=h.steps;
  bool wet=tw<(hit?h.t:1e8), seen=hit; if(hit&&wet) seen=exp(-(h.t-tw)*min(uAbs.x,min(uAbs.y,uAbs.z)))*(1.-smoothstep(3.5,9.8,WL-(uCam.y+rd.y*h.t)))>.003; float t=hit?h.t:1e8;
  vec3 c=vec3(0), alb=vec3(0), amb=vec3(0); float ao=1.;
  if(seen){
    vec3 p=uCam+rd*h.t, q=p+h.n*1.15; vec4 g=gi(q); alb=albedo(h.m,h.v);
    float near=1.-smoothstep(60.,210.,h.t); vec2 k=corners(h,p,near); ao=k.x;
    vec2 r=vec2(sqrt(fract(ign*7.13+.37)),ign*6.2831853);
    vec3 sj=normalize(uSun+(uSunX*cos(r.y)+uSunY*sin(r.y))*r.x*.011); float ndl=max(dot(h.n,uSun),0.)*uSunOn, sh=0.;
    if(ndl>0.&&uSunCol.r+uSunCol.b>.004)sh=blocked(p+h.n*.02,sj,0.,380.,150)?0.:1.;
    amb=g.rgb*(.96+.2*h.n.y);
    vec3 l=uSunCol*ndl*sh+amb*ao*uBounce+lampAt(q)*ao;
    float gls=texelFetch(uPal,ivec2(int(h.m),1),0).r;
    if(h.m==24u) alb*=.85+.3*step(.55,texelFetch(uNoise,(ivec2(h.v.x*3+h.v.z*5,h.v.y*4+int(uTime*14.)))&255,0).g);
    c=alb*l*(1.+k.y*.55);
    if(gls>.05){ vec3 rf=reflect(rd,h.n); float F=gls*(.05+.95*pow(1.-max(dot(-rd,h.n),0.),5.)); c=mix(c,sky(vec3(rf.x,abs(rf.y),rf.z))*(.3+.7*g.a),F); c+=uSunCol*sh*pow(max(dot(rf,uSun),0.),60.)*gls*2.; }
    float e=glowOf(h.m); if(h.m==23u) e*=.55+.7*texelFetch(uNoise,(ivec2(h.v.xz)+ivec2(uTime*3.,h.v.y))&255,0).r; c+=alb*e;
    if(h.v.y>=int(uSweepY)-2&&h.v.y<=int(uSweepY)+1&&uSweepY<float(N.y)) c+=vec3(2.6,.75,.35);
    if(uCur.w>0.&&abs(length(vec3(h.v)+.5-uCur.xyz)-uCur.w)<.72) c=mix(c,vec3(1.6,1.55,1.4),.75);
  } 
  // The sky is worked out once per pixel at most: seen directly, or mirrored in the water with weight skyW.
  float skyW=hit||wet?0.:1.; vec3 so=uCam, sd=rd;
  if(wet){
    vec3 p=uCam+rd*tw; vec3 n=waveN(p.xz,tw); vec3 rf=reflect(rd,n); rf.y=max(rf.y,.004); rf=normalize(rf);
    bool in_=p.x>0.&&p.z>0.&&p.x<float(N.x)&&p.z<float(N.z); vec4 g=vec4(uHor*.42+uZen*.3,1.);
    if(in_) g=mix(g,gi(p+vec3(0,1.5,0)),smoothstep(0.,46.,min(min(p.x,float(N.x)-p.x),min(p.z,float(N.z)-p.z))));
    float path=hit?h.t-tw:220.; float sea=hit?WL-(uCam.y+rd.y*h.t):99.; vec3 T=exp(-path*uAbs)*(1.-smoothstep(3.5,9.8,sea)), deep=uDeep*(.35+dot(g.rgb,vec3(.8))+.5*g.a*uSunOn);
    vec3 body=(hit?c:vec3(0))*T+deep*(1.-T); if(in_) body+=deep*lampAt(p+vec3(0,1.5,0))*2.;
    vec3 rc=vec3(0); Hit e; bool rh=false;
    if(uRefl>0&&in_||uRefl>0&&tw<500.) rh=trace(p+vec3(0,.02,0),rf,0.,420.,uRefl,e);
    if(rh){ vec3 q=p+rf*e.t+e.n*1.2; vec4 k=gi(q); rc=albedo(e.m,e.v)*(uSunCol*uSunOn*max(dot(e.n,uSun),0.)*k.a+k.rgb*uBounce+lampAt(q))+albedo(e.m,e.v)*glowOf(e.m); }
    float F=.03+.97*pow(1.-max(dot(-rd,n),0.),4.6); c=mix(body,rc,F); if(!rh){ skyW=F; so=p; sd=rf; }
    if(hit){ float dp=WL-(uCam.y+rd.y*h.t); vec4 z=texture(uNoise,floor(p.xz)*.031+uTime*.012); float f=smoothstep(1.9,.2,dp+z.r*1.5-.35+sin(uTime*.9+z.a*9.)*.35); c=mix(c,(uSunCol*g.a*.42*uSunOn+g.rgb)*.95,f*.8); skyW*=1.-f*.8; }
    t=tw; alb=mix(alb*T,uDeep*2.,.5); amb=g.rgb; ao=1.;
    if(uMode==2) h.n=n;
  }
  if(skyW>0.){ vec3 k=skyFull(so,sd); c+=(wet?min(k*(uRefl>0?1.:.75),vec3(9)):k)*skyW; }
  /* participating haze, read from the volume the AIR pass filled */
  if(uFogOn>0.){
    vec4 g=texture(uAir,vec3((gl_FragCoord.xy+uJit)/uRes,sqrt(min(t,460.)/460.))); c=c*g.a+g.rgb;
    if(t>260.&&t<1e7) c=mix(c,sky(normalize(vec3(rd.x,.02,rd.z))),1.-exp(-(t-260.)*.00085));
  }
  if(uMode>0&&gl_FragCoord.x/uRes.x>uSplit){
    bool any_=hit||wet;
    if(uMode==1) c=any_?alb*1.15:vec3(.02,.1,.1); else if(uMode==2) c=any_?lin(h.n*.5+.5):vec3(.02,.1,.1);
    else if(uMode==3) c=any_?vec3(ao*ao):vec3(.6); else if(uMode==4) c=(any_?amb:sky(rd))*1.1, c=c/(1.+c*.8); else c=heat(float(steps)/64.);
  }
  c=clamp(c,vec3(0),vec3(50)); if(any(isnan(c))) c=vec3(0);
  o=vec4(c,min(t,30000.)); float z=max(min(t,3900.)*dot(rd,uRot[2]),.6); gl_FragDepth=clamp((uDep.x+uDep.y/z)*.5+.5,0.,1.);
}`;

  /* ------------------------------------------------ haze: light gathered along the view, for every depth at once.
     One low-resolution volume in front of the camera; it samples the light grid, so shafts and lamp halos come for free. */
  const AIR = HEAD + WORLD + `
uniform vec2 uRes; uniform float uMist,uFrame; uniform int uFirst,uSlices; layout(location=0) out vec4 o[SLICES];
void main(){
  vec2 ndc=gl_FragCoord.xy/uRes*2.-1.-uShift; vec3 rd=normalize(uRot*vec3(ndc*uTan,1.));
  float ign=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))+uFrame*.61803399), S=float(uSlices), T=1., s0=0., mu=max(dot(rd,uSun),0.), ph=.45+1.9*pow(mu,6.)+.5*mu*mu;
  vec3 acc=vec3(0); vec4 r[SLICES];
  for(int i=0;i<uFirst+SLICES;i++){ // slice i holds everything up to its centre
    float k=(float(i)+.5)/S, s1=460.*k*k, dt=s1-s0; vec3 p=uCam+rd*(s0+dt*ign); s0=s1;
    bool in_=all(greaterThan(p,vec3(0)))&&all(lessThan(p,vec3(N))); vec4 g=in_?gi(p):vec4(uHor*.7,1.);
    float d=uMist*exp(-max(p.y-WL,0.)*.05)+.00018, a=1.-exp(-d*dt);
    acc+=T*a*(uSunCol*uSunOn*ph*g.a*.42+g.rgb*.7*uBounce+(in_?lampAt(p)*1.7:vec3(0))); T*=1.-a;
    if(i>=uFirst) r[i-uFirst]=vec4(acc,T);
  }
  ${Array.from({ length: 8 }, (_, i) => `\n#if SLICES>${i}\n  o[${i}]=r[${i}];\n#endif`).join('')}
}`;

  /* ------------------------------------------------ loose cubes: debris and leaves */
  const CUBE_V = HEAD + WORLD + `
layout(location=0) in vec4 aPos; layout(location=1) in vec4 aRot; uniform mat4 uVP; uniform vec2 uRes; out vec3 col; out float far;
void main(){
  int f=gl_VertexID/6, k=gl_VertexID%6; vec2 q=vec2(k==1||k==2||k==4?1.:-1.,k==2||k==4||k==5?1.:-1.); if(k==3) q=vec2(-1,-1);
  vec3 n=f==0?vec3(1,0,0):f==1?vec3(-1,0,0):f==2?vec3(0,1,0):f==3?vec3(0,-1,0):f==4?vec3(0,0,1):vec3(0,0,-1);
  vec3 u=f<2?vec3(0,1,0):vec3(1,0,0), v=cross(n,u), p=(n+u*q.x+v*q.y)*.5*aPos.w;
  vec3 ax=normalize(vec3(aRot.x,aRot.y,.35)); float a=aRot.z, s=sin(a), co=cos(a);
  p=p*co+cross(ax,p)*s+ax*dot(ax,p)*(1.-co); n=n*co+cross(ax,n)*s+ax*dot(ax,n)*(1.-co);
  vec3 wp=aPos.xyz+p; far=distance(wp,uCam); vec4 g=gi(aPos.xyz); uint m=uint(aRot.w+.5); vec3 al=albedo(m,ivec3(gl_InstanceID,3,5));
  col=al*(uSunCol*uSunOn*max(dot(n,uSun),0.)*g.a+g.rgb*uBounce*(.95+.2*n.y)+lampAt(aPos.xyz))+al*glowOf(m);
  gl_Position=uVP*vec4(wp,1); gl_Position.xy-=uJit*2./uRes*gl_Position.w;
}`;
  const CUBE_F = HEAD + `in vec3 col; in float far; uniform float uCut; out vec4 o; void main(){ if(gl_FragCoord.x>uCut) discard; o=vec4(col,far); }`;

  /* ------------------------------------------------ temporal resolve and upscale */
  const TAA = HEAD + VIEW + `in vec2 uv; out vec4 o; uniform sampler2D uCurT,uHis; uniform vec2 uCurRes,uOutRes; uniform mat4 uPrev; uniform float uBlend,uK;
vec3 T(vec3 c){ return c/(1.+max(c.r,max(c.g,c.b))); } vec3 I(vec3 c){ return c/max(1.-max(c.r,max(c.g,c.b)),.012); }
vec3 hist(vec2 u){ // five-tap Catmull-Rom keeps moving edges sharp
  vec2 p=u*uOutRes, c=floor(p-.5)+.5, f=p-c, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w=w1+w2;
  vec2 a=(c-1.)/uOutRes, b=(c+w2/w)/uOutRes, d=(c+2.)/uOutRes;
  vec4 s=vec4(T(texture(uHis,vec2(b.x,a.y)).rgb),1)*w.x*w0.y+vec4(T(texture(uHis,vec2(a.x,b.y)).rgb),1)*w0.x*w.y+vec4(T(texture(uHis,b).rgb),1)*w.x*w.y+vec4(T(texture(uHis,vec2(d.x,b.y)).rgb),1)*w3.x*w.y+vec4(T(texture(uHis,vec2(b.x,d.y)).rgb),1)*w.x*w3.y;
  return max(s.rgb/s.a,vec3(0));
}
void main(){
  vec2 px=uv*uCurRes; ivec2 ip=ivec2(px), mx=ivec2(uCurRes)-1; vec3 m1=vec3(0), m2=vec3(0), cur=vec3(0); float ws=0., wc=0., t=1e9, tc=0.;
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    ivec2 q=clamp(ip+ivec2(x,y),ivec2(0),mx); vec4 s=texelFetch(uCurT,q,0); vec3 c=T(s.rgb); m1+=c; m2+=c*c; t=min(t,s.a);
    vec2 d=vec2(q)+.5+uJit-px; float w=exp(-uK*dot(d,d)); cur+=c*w; ws+=w; wc=max(wc,w); if(x==0&&y==0) tc=s.a;
  }
  cur/=ws; m1/=9.; vec3 sd=sqrt(max(m2/9.-m1*m1,0.));
  vec3 rd=normalize(uRot*vec3((uv*2.-1.-uShift)*uTan,1.)); vec4 pc=uPrev*vec4(uCam+rd*min(t,20000.),1.); vec2 pu=pc.xy/pc.w*.5+.5;
  float a=uBlend*mix(.35,1.,wc); vec3 r;
  if(pc.w<=0.||any(lessThan(pu,vec2(0)))||any(greaterThan(pu,vec2(1)))) r=cur;
  else { vec3 hc=hist(pu); hc=clamp(hc,m1-sd*1.35,m1+sd*1.35); r=mix(hc,cur,clamp(a,0.,1.)); }
  o=vec4(I(r),tc);
}`;

  const DOWN = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uSrc; uniform vec2 uPx;
void main(){ vec3 c=vec3(0); c+=texture(uSrc,uv+uPx*vec2(-1,-1)).rgb+texture(uSrc,uv+uPx*vec2(1,-1)).rgb+texture(uSrc,uv+uPx*vec2(-1,1)).rgb+texture(uSrc,uv+uPx*vec2(1,1)).rgb; o=vec4(c*.25,1); }`;
  const UP = HEAD + `in vec2 uv; out vec4 o; uniform sampler2D uSrc; uniform vec2 uPx;
void main(){ vec3 c=texture(uSrc,uv).rgb*4.; c+=(texture(uSrc,uv+uPx*vec2(1,0)).rgb+texture(uSrc,uv-uPx*vec2(1,0)).rgb+texture(uSrc,uv+uPx*vec2(0,1)).rgb+texture(uSrc,uv-uPx*vec2(0,1)).rgb)*2.;
  c+=texture(uSrc,uv+uPx).rgb+texture(uSrc,uv-uPx).rgb+texture(uSrc,uv+uPx*vec2(1,-1)).rgb+texture(uSrc,uv+uPx*vec2(-1,1)).rgb; o=vec4(c/16.,1); }`;

  /* ------------------------------------------------ focus blur. Wide blur is soft by nature, so it is gathered at half size;
     that pass also picks out the highlights for bloom. LENS falls back to gathering at full size along focus edges. */
  const FOCUS = `uniform sampler2D uSrc; uniform vec2 uRes; uniform float uFocus,uDof; uniform int uTaps;
float coc(float t){ return clamp(uDof*abs(1.-uFocus/max(t,1.))*uRes.y,0.,uRes.y*.011); }
vec3 blur(vec3 c, vec2 uv, float r){
  int n=clamp(int(r*1.2)+3,5,uTaps); float w=1.; vec2 e=vec2(max(r,1.),0);
  for(int i=0;i<n;i++){ float f=sqrt((float(i)+.5)/float(n)); vec4 q=texture(uSrc,uv+e*f/uRes); e=vec2(e.x*-.7373688-e.y*.6754903,e.x*.6754903-e.y*.7373688); float k=min(coc(q.a)+.5,r)>f*r*.75?1.:0.; c+=min(q.rgb,vec3(18))*k; w+=k; }
  return c/w;
}`;
  const HALF = HEAD + FOCUS + `in vec2 uv; layout(location=0) out vec4 o; layout(location=1) out vec4 o2; uniform float uFirst;
void main(){
  vec4 s=texture(uSrc,uv); vec3 c=min(s.rgb,vec3(14)); float l=max(c.r,max(c.g,c.b)); o=vec4(c*max(l-uFirst,0.)/max(l,1e-4),1);
  float r=coc(s.a); o2=vec4(uTaps>0&&r>.4?blur(s.rgb,uv,r):s.rgb,r);
}`;

  /* ------------------------------------------------ lens: focus, bloom, exposure, tone curve */
  const LENS = HEAD + FOCUS + `in vec2 uv; out vec4 o; uniform sampler2D uBloom,uHalf; uniform float uExp,uBl,uSplit,uSharp; uniform int uMode;
vec3 aces(vec3 v){ v=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777)*v; vec3 a=v*(v+.0245786)-.000090537,b=v*(.983729*v+.432951)+.238081; return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*(a/b),0.,1.); }
void main(){
  vec4 s=texelFetch(uSrc,ivec2(gl_FragCoord.xy),0); vec3 c=s.rgb; bool raw=uMode>0&&uv.x>uSplit;
  if(!raw){
    float r=coc(s.a);
    if(uTaps>0&&r>.4){ vec4 h=texture(uHalf,uv); c=mix(c,r>2.4&&abs(h.a-r)<.35+r*.12?h.rgb:blur(c,uv,r),smoothstep(.4,1.4,r)); }
    if(uSharp>0.&&r<1.){ vec2 p=1./uRes; vec3 b=(texture(uSrc,uv+vec2(p.x,0)).rgb+texture(uSrc,uv-vec2(p.x,0)).rgb+texture(uSrc,uv+vec2(0,p.y)).rgb+texture(uSrc,uv-vec2(0,p.y)).rgb)*.25; c=max(c+(c-b)*uSharp,min(c,b)*.6); }
    c+=texture(uBloom,uv).rgb*uBl; vec2 v=uv-.5; c*=1.-dot(v,v)*.42; c=aces(c*uExp);
    float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.07);
  }
  c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));
  c+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
  o=vec4(c,1);
}`;
  return { FULL, GI, AIR, BEAM, TRACE, CUBE_V, CUBE_F, TAA, HALF, DOWN, UP, LENS };
})();
