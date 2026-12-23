// Standalone check for the two optional plan channels. No project art or custom shader.
const fs=require('fs'),path=require('path'),{execFileSync}=require('child_process'),assert=require('node:assert/strict')
const sk=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]),{launch,openPage}=require(sk+'/scripts/browser.cjs')
;(async()=>{
 const b=await launch()
 try{
 fs.mkdirSync(out,{recursive:true})
 const pg=await b.newPage()
 const data=await pg.evaluate(()=>{
  const c=document.createElement('canvas');c.width=460;c.height=540
  const g=c.getContext('2d')
  const oval=(x,y,w,h,tint)=>{g.fillStyle=tint;g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);g.fill()}
  const arc=(x,y,w,h,a,b,width,color)=>{g.strokeStyle=color;g.lineWidth=width;g.lineCap='round';g.beginPath();g.ellipse(x,y,w,h,0,a,b);g.stroke()}
  g.fillStyle='#102338';g.fillRect(0,0,460,540)
  oval(230,572,200,189,'#216762');oval(230,274,184,198,'#421F2C');oval(230,285,152,169,'#f3bb92')
  oval(159,144,101,49,'#421f2c');oval(296,138,104,53,'#421f2c')
  for(let x of [161,299]){
   oval(x,268,45,26,'#fff8ee');oval(x,268,18,19,'#3d2835');oval(x+5,261,4,4,'#ffffff')
   arc(x,268,45,26,Math.PI,2*Math.PI,3,'#361e29')
   arc(x,251,38,31,3.9,5.55,7,'#55262e')
   oval(x,329,23,13,'#ee8d78')
  }
  arc(230,343,39,22,.2,2.94,4,'#842f39');oval(106,42,7,7,'#ffdf9c')
  return c.toDataURL().split(',')[1]
 })
 const src=out+'/calibration.png'
 fs.writeFileSync(src,Buffer.from(data,'base64'))
 const basic={size:[460,540],title:'测试用图',focus:[230,290,178],lead:[230,267,135],leadMode:'pose',pivot:[230,270,160,160],near:540,parts:[],cameraGain:0,wind:'lift',palette:['#ff9d59','#ffefb6'],lights:[],sweeps:[],emit:[106,42,16,16],particles:false,strength:0}
 const expression={focus:[230,290,170,107],eyes:[161,299].map(x=>({
  iris:[x,268,18.5,19,0],line:2.2,ink:'#361e29',shadow:'#cc876b',skin:'#f3bb92',white:'#fff8ee',glint:'#ffca76',gaze:[7,2],
  lid:[-45,-42,-30,-16,0,16,30,42,45].map(i=>{let k=Math.sqrt(1-(i/45)**2)*26;return [x+i,268-k,268+k]})})),
  muscles:[{area:[161,222,58,22,-5],driver:'brow',move:[0,-5]},{area:[268,350,40,38,5],driver:'smile',move:[8,-8]}],
  keys:[[0,0,0,0,0,0,0],[.8,0,-1,0,1,.7,0],[1.12,1,0,0,0,1,0],[1.3,0,.6,0,.6,1,0],[3,0,1,0,0,.5,0]]}
 const radiance={events:[[.83,.4,.75,1]],spills:[{area:[106,42,70,66],light:[0,1,1],color:'#ff994a'},{area:[125,274,128,141],light:[.12,.48,0],color:'#ffad66'}],sprays:[{start:[106,42],vector:[248,22],fan:[34,9,3,.78],color:'#ffb04f'}]}
 const run=(name,cfg)=>{
    const plan=out+'/'+name+'.json'
    fs.writeFileSync(plan,JSON.stringify({...basic,...cfg},null,2))
    execFileSync(process.env.PYTHON||'python3',[sk+'/scripts/studio.py','--build-only',src,plan,out+'/'+name],{stdio:'pipe'})
 }
 for(const [i,bad] of [{expression:{...expression,keys:[]}}, {radiance:{...radiance,events:[[6,1,1,1]]}}, {radiance:{...radiance,sprays:[{...radiance.sprays[0],fan:[0,0,0,0]}]}}].entries())assert.throws(()=>run('invalid'+i,bad))
 for(const [key,conf] of Object.entries({expression:{expression},warm:{radiance},both:{expression,radiance}})){
  run(key,conf)
  const p=await openPage(b,out+'/'+key)
  const stats=await require(sk+'/scripts/performance.cjs')(p,out+'/'+key)
  assert(!stats.warnings.length)
  const result=await p.evaluate(()=>{
   const c=document.querySelector('canvas'),g=c.getContext('webgl2')
   const read=(t,opt={})=>{draw(t,opt);const d=new Uint8Array(4);g.readPixels(161,540-268,1,1,g.RGBA,g.UNSIGNED_BYTE,d);return [...d]}
   const frame=(t,opt)=>{draw(t,opt);return c.toDataURL()}
   const off={fx:false,expression:false}
   return {open:read(0,{fx:false}),closed:read(1.12,{fx:false}),loop:frame(0)===frame(6),neutral:frame(0,off)===frame(1.12,off),error:g.getError()}
  })
  assert(result.loop&&result.neutral&&!result.error)
  if(conf.expression)assert(result.closed[0]>result.open[0]+60)
  else assert.deepEqual(result.open,result.closed)
  console.log(key,result)
  await p.close()
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e.stderr?.toString()||e);process.exitCode=1})
