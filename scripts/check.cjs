const {launch,openPage}=require('./browser.cjs')
const fs=require('node:fs'),path=require('node:path')
const assert=require('node:assert/strict')
async function main(){
  if(process.argv.includes('--help')||process.argv.length<3){
    console.log('Usage: node scripts/check.cjs OUT [QA_DIR]')
    if(!process.argv.includes('--help'))process.exitCode=2
    return
  }
 const root=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]||root)
 fs.mkdirSync(out,{recursive:true})
 const b=await launch()
 try{
 const errors=[]
 const p=await openPage(b,root,errors)
 const motion=await require('./motion.cjs').measure(p)
 fs.writeFileSync(path.join(out,'motion.json'),JSON.stringify(motion.stats,null,2))
 fs.writeFileSync(path.join(out,'mobile.jpg'),Buffer.from(motion.mobile,'base64'))
 const {pose,full}=motion.stats.layers
 for(const [name,t,options] of [['map',0,{map:true}],['peak',full.peakTime,{}],['low',0,{}],['wind',pose.peakTime,{solo:true}],['fixed',pose.peakTime,{solo:true,expression:false,sway:false,wind:false,cloth:false}]]){
 const frame=await p.evaluate(([t,o,name])=>{
  draw(t,o)
  const [x,y,r]=plan.focus
  const c=document.createElement('canvas'),ctx=c.getContext('2d')
  const src=document.querySelector('canvas')
  if(name==='wind'||name==='fixed'||name==='map'){
   c.width=r*2;c.height=Math.round(r*1.5)
   ctx.drawImage(src,Math.round(r-x),Math.round(r*.85-y))
  }else{
   c.width=540;c.height=Math.round(c.width*src.height/src.width)
   ctx.imageSmoothingQuality='high';ctx.drawImage(src,0,0,c.width,c.height)
  }
  return c.toDataURL('image/jpeg',.96).split(',')[1]
 },[t,options,name])
 fs.writeFileSync(path.join(out,name+'.jpg'),Buffer.from(frame,'base64'))
 }
 const result=await p.evaluate(()=>{
  const c=document.querySelector('canvas'),gl=c.getContext('webgl2')
  const pts=plan.protect||[],max=pts.map(()=>0)
  const at=(t,flag)=>{
    draw(t,{solo:true,expression:false,sway:false,wind:flag,cloth:flag})
    return pts.map(([x,y,w,h])=>{
      const r=Math.floor(.6*Math.min(x,c.width-x,w)),s=Math.floor(.6*Math.min(y,c.height-y,h))
      let data=new Uint8Array(16*r*s)
      gl.readPixels(x-r,c.height-y-s,2*r,2*s,gl.RGBA,gl.UNSIGNED_BYTE,data)
      return data
    })
  }
  for(let j=0;j<36;j++){
   const u=at(j/6,true),v=at(j/6,false)
   u.forEach((arr,i)=>{for(let k=0;k<arr.length;k++)max[i]=Math.max(max[i],Math.abs(arr[k]-v[i][k]))})
  }
  const hash=t=>{draw(t);return c.toDataURL('image/jpeg',.8)}
  return {protected:max,loop:hash(0)===hash(6),gl:gl.getError()}
 })
 result.rigidCount=await p.evaluate(()=>(plan.rigid?.length||0)+(plan.track?.length||0))
 result.performance=await require('./performance.cjs')(p,out)
 result.motion=full.maxDelta>0
 result.visualReview='pending'
 result.warnings=motion.stats.warnings.concat(result.performance?.warnings||[])
 result.detail=await require('./inspect.cjs')(p,out,pose.peakTime,full.peakTime)
 result.htmlSha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'index.html'))).digest('hex')
 console.log(result)
 fs.writeFileSync(path.join(out,'test.json'),JSON.stringify(result))
 assert(result.loop,'Loop mismatch')
 assert(result.motion,'No motion detected on the 390px full-frame samples')
 assert(!result.gl,'WebGL error')
 assert(result.protected.every(x=>x===0),'Protected region changed in solo mode')
 assert(!result.detail.jump,'Inspect the loop boundary for discontinuities')
 assert(!errors.length)
 }finally{await b.close()}
}
main().catch(e=>{console.error(String(e).slice(0,500));process.exitCode=1})
