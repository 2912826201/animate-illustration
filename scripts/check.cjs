const {chromium}=require('playwright')
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
async function main(){
 const root=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]||root)
 fs.mkdirSync(out,{recursive:true})
 const b=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:process.platform==='darwin'?['--use-angle=metal','--enable-gpu']:[]})
 try{
 const p=await b.newPage({viewport:{width:540,height:960}})
 await p.context().setOffline(true)
 const errors=[]
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,500))})
 p.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.log(m.text().slice(0,500))}})
 await p.addInitScript(()=>{window.externalClock=true})
 await p.goto(pathToFileURL(path.join(root,'index.html')).href)
 await p.waitForFunction(()=>!!window.draw,null,{timeout:6000})
 for(const [name,t,options] of [['map',0,{map:true}],['peak',1.2,{}],['low',2.84,{}],['wind',1.2,{solo:true}],['fixed',1.2,{solo:true,wind:false,cloth:false}]]){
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
    draw(t,{solo:true,wind:flag,cloth:flag})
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
  return {protected:max,loop:hash(0)===hash(6),motion:hash(1)!==hash(2),gl:gl.getError()}
 })
 result.detail=await require('./inspect.cjs')(p,out)
 console.log(result)
 fs.writeFileSync(path.join(out,'test.json'),JSON.stringify(result))
 assert(result.loop&&result.motion&&!result.gl&&result.protected.every(x=>x===0))
 assert(!result.detail.jump,'Inspect the loop boundary for discontinuities')
 assert(!errors.length)
 }finally{await b.close()}
}
main().catch(e=>{console.error(String(e).slice(0,500));process.exitCode=1})
