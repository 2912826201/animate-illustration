// Capture the actual composited playback. Optional plan lets us audit a previous HTML.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {execFileSync}=require('node:child_process')
const {launch,openPage}=require('./browser.cjs')
async function capture(root,out,python,override,structure=false){
 const b=await launch(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'illustration-'))
 try {
  const page=await openPage(b,path.resolve(root))
  const cfg=override?JSON.parse(fs.readFileSync(override,'utf8')):await page.evaluate(()=>window.plan)
  const regions=[...cfg.rigid||[],...cfg.track||[]]
  if(!regions.length)throw Error('Provide a plan with at least one rigid or track region')
  const meta=await page.evaluate(([size,structure])=>{
   const src=document.querySelector('canvas'),[w,h]=size
   if(w!==src.width||h!==src.height)throw Error('Anatomy review dimensions differ')
   const c=document.createElement('canvas'),s=Math.min(1,1280/Math.max(w,h))
   c.width=Math.round(w*s);c.height=Math.round(h*s)
   const ctx=c.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingQuality='high'
   window.captureReview=t=>{
    draw(Math.max(0,t),t<0?{still:true}:structure?{fx:false,expression:false}:{})
    ctx.drawImage(src,0,0,c.width,c.height)
    return c.toDataURL('image/jpeg',.97).split(',')[1]
   }
   return [c.width,c.height]
  },[cfg.size,structure])
  const keys=[...cfg.sway||[],...cfg.expression?.keys||[],...cfg.radiance?.events||[]].map(r=>r[0])
  const events=(cfg.gusts||[]).flatMap(([t])=>[-.15,0,.15,.35,.55].map(d=>(t+d+6)%6))
  const times=Array.from(new Set([...Array.from({length:60},(_,i)=>i/10),...events,...keys,...cfg.reviewTimes||[]].map(t=>+t.toFixed(4)))).sort((a,b)=>a-b)
  const grab=async(t,file)=>fs.writeFileSync(path.join(dir,file+'.jpg'),Buffer.from(await page.evaluate(t=>window.captureReview(t),t),'base64'))
  await grab(-1,'source')
  for(const [i,t] of times.entries())await grab(t,i)
  fs.writeFileSync(path.join(dir,'config.json'),JSON.stringify({size:cfg.size,meta,regions,times,reviewTimes:cfg.reviewTimes||[]}))
  fs.mkdirSync(out,{recursive:true})
  execFileSync(python,[path.join(__dirname,'anatomy.py'),dir,out],{stdio:'inherit'})
  if(!structure&&(cfg.expression||cfg.radiance)){await b.close();await capture(root,path.join(out,'structure'),python,override,true)}
 }finally{
  await b.close();fs.rmSync(dir,{recursive:true,force:true})
 }
}
capture(...process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
