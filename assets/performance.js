// Build only the functions and landmarks used by this illustration.
// All coordinates are in the illustration's local space, including light receivers.
function performanceShader(face,light){
 const num=x=>Number(x).toFixed(6),vec=v=>'vec'+v.length+'('+v.map(num).join(',')+')'
 const rgb=hex=>vec(hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255))
 const angle=x=>num(x*Math.PI/180)
 const lines=(a,fn)=>(a||[]).map(fn).join('\n')
 const trace=light?.trace
 const pigment=trace?`
    float phase=texture(atlas,p/size).r;
    float affinity=texture(flow,p/size).b*guard;
    float peak=flashPower(t-phase*${num(trace.pulse[0])}*TAU/6.);
    vec3 tint=${rgb(trace.color)};
    float intensity=clamp(peak,0.,1.);
    float fade=affinity*mix(1.,.5,lockWeight)*(1.-intensity)*${num(trace.pulse[2])};
    dark*=1.-fade*(1.-.71*tint)*lightGain;
    c+=affinity*peak*${num(trace.pulse[1])}*tint;
 `:''
 const energy=light?lines(light.events,v=>'s=max(s,flashEnvelope(clock,'+vec(v)+'));'):''
 const muscles=lines(face?.muscles,m=>{
   const [x,y,w,h,rot]=m.area,d={brow:'faceM.x',smile:'faceM.y',jaw:'faceM.z',lid:'faceE.x'}[m.driver]
   return `{
    vec2 local=R(- ${angle(rot)})*(p-${vec([x,y])});
    float w=fall(.27,1.,length(local/${vec([w,h])}));
    vec2 move=${vec(m.move)}+R(${angle(rot)})*vec2(0.,${num(m.split||0)}*(2.*smoothstep(-.28,.28,local.y/${num(h)})-1.));
    delta+=w*${d}*move;
   }`
 })
 const eyes=lines(face?.eyes,eye=>{
   const [x,y,rx,ry,rot]=eye.iris,lid=eye.lid,line=num(eye.line)
   const lo=lid[0][0],hi=lid.at(-1)[0]
   const y0=Math.min(...lid.map(q=>q[1])),y1=Math.max(...lid.map(q=>q[2]))
   // Two smooth boundaries, evaluated independently of iris size.
   const columns=lines(lid.slice(1),(v,i)=>{
     const a=lid[i],b=lid[Math.max(0,i-1)],c=lid[Math.min(lid.length-1,i+2)]
     const m=(a,b)=>vec([1,2].map(k=>(b[k]-a[k])*(v[0]-lid[i][0])/(b[0]-a[0])))
     return `if(p.x>=${num(a[0])} && p.x<=${num(v[0])}){
      float u=(p.x-${num(a[0])})/${num(v[0]-a[0])};
      edge=mix(${vec(a.slice(1))},${vec(v.slice(1))},u*u*(3.-2.*u))
          +u*(1.-u)*((1.-u)*${m(b,v)}-u*${m(a,c)});
     }`
   })
   const covers=lines(eye.cover,b=>`keep*=smoothstep(.90,1.05,length((R(- ${angle(b[4])})*(p-${vec(b.slice(0,2))}))/${vec(b.slice(2,4))}));`)
   return `if(p.x>=${num(lo)}&&p.x<=${num(hi)}&&p.y>=${num(y0-12*eye.line)}&&p.y<=${num(y1+12*eye.line)}){
    vec2 edge=vec2(0.);
    ${columns}
    float L=${line},u=(p.x-${num(lo)})/${num(hi-lo)};
    float keep=smoothstep(0.,.045,min(u,1.-u));
    ${covers}
    float close=faceE.x,span=max(0.,edge.y-edge.x);
    float lower=edge.y-.071*span*close;
    float lid=mix(edge.x,lower,close);
    float reveal=fall(lid-.5,lid+1.,p.y);
    vec3 eyeColor=c;
    // Move the iris as a disk. Refill only the vacated part of the white.
    vec2 center=${vec([x,y])},offset=faceE.yz*${vec(eye.gaze)};
    vec2 z=R(- ${angle(rot)})*(p-center-offset)/${vec([rx,ry])};
    float radius=length(z),orig=length(R(- ${angle(rot)})*(p-center)/${vec([rx,ry])});
    float irisMask=fall(.98,1.095,radius);
    float aperture=smoothstep(edge.x,edge.x+1.5*L,p.y)*fall(edge.y-1.7*L,edge.y-.6*L,p.y);
    float shifted=smoothstep(0.,1.,length(offset));
    if(aperture>0.){
     vec3 white=${rgb(eye.white)}*mix(.87,1.,smoothstep(edge.x,edge.x+.63*span,p.y));
     vec3 cleaned=mix(c,white,fall(.99,1.13,orig));
     vec3 iris=tex(p-offset);
     eyeColor=mix(c,mix(cleaned,iris,irisMask),shifted*aperture);
     if(radianceOn&&${eye.glint?'true':'false'}){
       float glint=spot((z-vec2(.36,-.40))/.145);
       float ring=exp(-sq((radius-.68)/.19));
       eyeColor+=(${rgb(eye.glint||'#ffffff')}*ring*.65+vec3(1.)*glint)*aperture*lightGain*flashPower(t+.07);
     }
    }
    // Lift the lower lash edge without resizing the sclera or the iris.
    float lift=smoothstep(lower-3.*L,lower-1.*L,p.y)*fall(edge.y+3.*L,edge.y+12.*L,p.y);
    if(lift>0.)eyeColor=mix(eyeColor,tex(p+vec2(0.,(edge.y-lower)*lift)),lift*smoothstep(0.,.04,close));
    float activeLid=smoothstep(0.,.085,close);
    float band=smoothstep(edge.x-3.8*L,edge.x-.5*L,p.y);
    float h=clamp((p.y-edge.x)/max(1.,span),0.,1.);
    vec3 skin=mix(${rgb(eye.shadow)},${rgb(eye.skin)},smoothstep(-.08,.94,h));
    skin*=1.-.085*exp(-sq((p.y-lid+L)/(2.3*L)));
    float fold=exp(-sq((p.y-edge.x-.27*(lid-edge.x))/(.56*L)));
    skin=mix(skin,${rgb(eye.ink)},.30*fold);
    eyeColor*=1.-.19*activeLid*exp(-sq((p.y-lid)/(4.*L)));
    eyeColor=mix(eyeColor,skin,band*reveal*activeLid);
    float lash=fall(.42*L,1.10*L,abs(p.y-lid))*activeLid;
    eyeColor=mix(eyeColor,${rgb(eye.ink)},lash);
    c=mix(c,eyeColor,keep);
   }`
 })
 const sprays=lines(light?.sprays,(s,i)=>`c+=sparkFan(p,${vec(s.start)},${vec(s.vector)},${vec(s.fan)},${num(s.delay||0)},${num(i*19.4+1.7)})*${rgb(s.color)};`)
 const bursts=lines(light?.events,v=>`energy=max(energy,${num(v[3])}*flyingSpark(q,vel,rnd,fan,${num(v[0])}+lag));`)
 const strokes=lines(light?.strokes,(s,i)=>`c+=beamLight(p,${vec(s.start)},${vec(s.end)},${vec(s.shape)},${num(s.delay||0)},${num(i*13.71+2.1)})*${rgb(s.color)};`)
 const spills=lines(light?.spills,s=>`c+=castLight(p,${vec(s.area)},${vec(s.light)})*${rgb(s.color)};`)
 const shield=lines(light?.shield,b=>`guard*=smoothstep(.15,1.25,length((p-${vec(b.slice(0,2))})/${vec(b.slice(2))}));`)
 return `
 uniform vec3 faceE,faceM;
 uniform bool expressionOn,radianceOn;
 float flashEnvelope(float clock,vec4 event){
   float dt=mod(clock*6./TAU-event.x+3.,6.)-3.;
   float k=dt<0.?event.y:event.z;
   return event.w*fall(0.,k,abs(dt));
 }
 float flashPower(float clock){float s=0.;${energy}return s;}
 vec2 moveFeatures(vec2 p){vec2 delta=vec2(0.);${muscles}return p-delta;}
 vec3 paintFeatures(vec2 p,vec3 c){${eyes}return c;}
 float beamLight(vec2 p,vec2 start,vec2 finish,vec4 params,float delay,float seed){
   vec2 axis=finish-start,d=p-start;
   float len=length(axis);
   axis/=len;
   float u=dot(axis,d)/len,y=dot(vec2(-axis.y,axis.x),d);
   float w=params.x,j=params.y;
   if(u<0.||u>1.||abs(y)>j*1.7+13.*w)return 0.;
   float clock=t-(delay+params.z*u)*TAU/6.;
   float power=flashPower(clock);
   if(power<.001)return 0.;
   float taper=sin(u*TAU*.5);
   vec2 drift=vec2(sin(t*5.+seed),cos(t*7.-seed));
   vec2 uvb=vec2(u*len/max(5.,j*1.16),seed);
   float arc=(noise(uvb+drift*.84)-.5)*1.8+(noise(uvb*3.+drift)-.5)*.78+(noise(uvb*8.+drift)-.5)*.34;
   float a0=y-j*arc*taper;
   float tip=w*(1.25-.93*u)*(.76+.38*power);
   float core=exp(-sq(a0/tip))*1.65;
   float halo=.45*exp(-abs(a0)/(2.6*tip))+.13*exp(-sq(a0/(7.*tip)));
   float trail=exp(-sq((a0+j*.55*sin(u*9.+seed)*taper)/(.54*tip)));
   return (core+halo+trail*.54)*smoothstep(0.,.095,taper)*params.w*power;
 }
 vec3 castLight(vec2 p,vec4 box,vec3 v){
   vec2 z=(p-box.xy)/box.zw;
   if(dot(z,z)>10.)return vec3(0.);
   float power=flashPower(t-v.x*TAU/6.);
   float glow=spot(z)*v.y;
   vec2 ray=abs(R(.18+.08*sin(3.*t))*z);
   float star=exp(-28.*min(ray.x,ray.y)-length(ray)*3.1);
   return vec3(power*(glow+v.z*(star*2.4+spot(z/.13))));
 }
 float flyingSpark(vec2 q,vec2 vel,vec3 rnd,vec4 fan,float launch){
   float age=mod(t*6./TAU-launch-.18*rnd.z+6.,6.)/(fan.w*(.64+.45*rnd.y));
   if(age>=1.)return 0.;
   float path=age*(1.6-.6*age);
   float speed=.62+.38*rnd.x;
   vec2 off=vec2(q.x-path*length(vel)*speed,q.y);
   float size0=fan.z*(.4+.88*rnd.z);
   vec2 z=off/(size0*vec2(1.6+4.6*rnd.y*(1.-age),1.));
   float fade=smoothstep(.06,.26,age)*fall(.42,1.,age);
   return fade*(2.6*spot(z)+.64*spot(z*.45)+.55*spot(off/(size0*4.5)));
 }
 float sparkFan(vec2 p,vec2 source,vec2 vel,vec4 fan,float lag,float seed){
   vec2 d=p-source;
   float distance0=length(d);
   if(distance0<1.||distance0>1.15*length(vel))return 0.;
   vec2 axis=normalize(vel);
   vec2 s=vec2(dot(d,axis),dot(d,vec2(-axis.y,axis.x)));
   float angle0=atan(s.y,s.x);
   float step0=fan.x*TAU/360./fan.y;
   float slot=angle0/step0+.5*fan.y;
   if(slot<0.||slot>=fan.y)return 0.;
   vec3 rnd=vec3(hash(vec2(seed,floor(slot))),hash(vec2(seed+7.,floor(slot))),hash(vec2(seed+3.,floor(slot))));
   float diff=(fract(slot)-.25-.5*rnd.y)*step0;
   vec2 q=distance0*vec2(cos(diff),sin(diff));
   float energy=0.;
   ${bursts}
   return energy*smoothstep(.0,.15,min(fract(slot),1.-fract(slot)));
 }
 vec3 lightScore(vec2 p,vec3 base,float lockWeight){
   vec3 c=vec3(0.);
   float guard=1.;
   ${shield}
   ${strokes}
   ${spills}
   ${sprays}
   float dim=lightGain*${num(light?.dim||0)}*(1.-.62*clamp(flashPower(t),0.,1.));
   vec3 dark=base*(1.-dim*vec3(1.,1.,.54));
   ${pigment}
   vec3 lit=dark+(1.-exp(-c*lightGain*mix(1.,${num(light?.rigidGain??1)},lockWeight)))*(1.-dark*.87);
   return mix(dark,lit,guard);
 }
 `
}
