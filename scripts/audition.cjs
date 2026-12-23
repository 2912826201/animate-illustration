// Render alternate takes and a compact review sheet from the actual offline player.
const {launch,openPage}=require('./browser.cjs')
const fs=require('node:fs'),path=require('node:path')
async function main(){
  if(process.argv.includes('--help')||process.argv.length<3){
    console.log('Usage: node scripts/audition.cjs OUT [REVIEW_DIR]')
    if(!process.argv.includes('--help'))process.exitCode=2
    return
  }
 const root=path.resolve(process.argv[2]),out=path.resolve(process.argv[3]||path.join(root,'audition'))
 fs.mkdirSync(out,{recursive:true})
 const browser=await launch()
 try{
  const errors=[]
  const page=await openPage(browser,root,errors)
  const motion=path.join(root,'qa','motion.json')
  const at=fs.existsSync(motion)?JSON.parse(fs.readFileSync(motion)).layers.pose.peakTime:1.33
  const result=await page.evaluate(peakTime=>{
    const source=document.querySelector('canvas')
    const canvas=(w,h)=>{let c=document.createElement('canvas');c.width=w;c.height=h;return c}
    const [W,H]=plan.size, [x,y,r]=plan.focus
    const options=[[.74,.78],[1,1],[1.24,1.23]]
    const sw=352,sh=Math.round(sw*H/W)
    const sheet=canvas(sw*3,sh+244),ctx=sheet.getContext('2d')
    const probe=canvas(204,Math.round(204*H/W)),small=probe.getContext('2d',{willReadFrequently:true})
    const cycle=canvas(168*6,Math.round(168*H/W)*2),film=cycle.getContext('2d')
    const read=()=>{
     small.drawImage(source,0,0,probe.width,probe.height)
     const d=small.getImageData(0,0,probe.width,probe.height).data
     let count=0,bright=0
     for(let i=0;i<d.length;i+=4){
      if(Math.min(d[i],d[i+1],d[i+2])>246)count++
      bright+=d[i]*.213+d[i+1]*.715+d[i+2]*.072
     }
     return [count*400/d.length,bright*4/d.length]
    }
    draw(0,{solo:true,expression:false,sway:false,wind:false,cloth:false})
    const base=read()[0]
    let results=[]
    ctx.imageSmoothingQuality='high'
    for(let i=0;i<3;i++){
     const [windGain,lightGain]=options[i]
     let peak=-1,best=0,low=255,high=0
     for(let frame=0;frame<24;frame++){
       const t=frame/4
       draw(t,{windGain,lightGain})
       const [whites,luma]=read()
       if(whites>peak){peak=whites;best=t}
       low=Math.min(low,luma);high=Math.max(high,luma)
     }
     draw(best,{windGain,lightGain})
     ctx.drawImage(source,sw*i,0,sw,sh)
     draw(peakTime,{solo:true,windGain})
     ctx.drawImage(source,x-r,y-r*.78,r*2,r*1.15,sw*i,sh,sw,202)
     ctx.fillStyle='#081423';ctx.fillRect(sw*i,sh+202,sw,42)
     ctx.fillStyle='#d6ebff';ctx.font='15px sans-serif'
     ctx.fillText('ABC'[i]+'   '+best.toFixed(2)+'s    wind '+windGain+'    light '+lightGain,sw*i+14,sh+228)
     results.push({id:'ABC'[i],windGain,lightGain,peakTime:best,peakWhite:peak,addedWhite:peak-base,low,high})
    }
    for(let i=0;i<12;i++){
     draw(i/2)
     film.drawImage(source,168*(i%6),Math.floor(i/6)*cycle.height/2,168,cycle.height/2)
    }
    const jpg=c=>c.toDataURL('image/jpeg',.94).split(',')[1]
    return {stats:{base,results,windTime:peakTime},takes:jpg(sheet),cycle:jpg(cycle)}
  },at)
  for(const n of ['takes','cycle'])fs.writeFileSync(path.join(out,n+'.jpg'),Buffer.from(result[n],'base64'))
  fs.writeFileSync(path.join(out,'takes.json'),JSON.stringify(result.stats,null,2))
  await page.close()
  const live=await openPage(browser,root,errors,true)
  const {sheet,...playback}=await live.evaluate(async()=>{
    if(!window.playbackTime)return {complete:false,reason:'custom player without playbackTime'}
    const src=document.querySelector('canvas'),c=document.createElement('canvas')
    const g=c.getContext('2d'),[x,y,r]=plan.lead||plan.focus
    c.width=6*216;c.height=4*182
    g.fillStyle='#0a1420';g.fillRect(0,0,c.width,c.height)
    g.fillStyle='white';g.font='13px sans-serif';g.imageSmoothingQuality='high'
    const times=[],start=performance.now()
    let last=playbackTime(),elapsed=0,frames=0
    // Observe the normal playback clock, without draw() or synthetic time.
    while(elapsed<6&&performance.now()-start<20000){
      await new Promise(requestAnimationFrame)
      const now=playbackTime()
      elapsed+=(now-last+6)%6;last=now;frames++
      if(times.length<24&&elapsed>=times.length/4){
        const j=times.length,dx=j%6*216,dy=Math.floor(j/6)*182
        g.drawImage(src,x-r,y-.74*r,r*2,r*1.48,dx,dy,216,160)
        g.fillText(now.toFixed(2)+' s',dx+6,dy+176)
        times.push(+now.toFixed(3))
      }
    }
    return {complete:elapsed>=6&&times.length===24,frames,times,wallSeconds:(performance.now()-start)/1000,
      sheet:c.toDataURL('image/jpeg',.95).split(',')[1]}
  })
  if(errors.length)throw Error(errors.join('\n'))
  if(sheet)fs.writeFileSync(path.join(out,'playback.jpg'),Buffer.from(sheet,'base64'))
  fs.writeFileSync(path.join(out,'playback.json'),JSON.stringify(playback,null,2))
  console.log(result.stats)
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e.message.slice(0,360));process.exitCode=1})
