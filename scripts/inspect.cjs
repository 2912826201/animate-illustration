// Called on the actual draw function in the offline page by check.cjs.
module.exports=async function inspect(p,out,posePeak,fullPeak){
 const path=require('path'),fs=require('fs')
 const {before,after,sheet,boxes}=await p.evaluate(([posePeak,fullPeak])=>{
  const src=document.querySelector('canvas'),c=document.createElement('canvas')
  c.width=src.width;c.height=src.height
  const g=c.getContext('2d',{willReadFrequently:true})
  const frame=t=>{draw(t);g.drawImage(src,0,0);return g.getImageData(0,0,c.width,c.height).data}
  const base=frame(0)
  function diff(t){
   const b=frame(t);let n=0,peak=0,sum=0
   for(let j=0;j<b.length;j+=4){
    const d=Math.max(...[0,1,2].map(i=>Math.abs(b[j+i]-base[j+i])))
    n+=d>15;peak=Math.max(peak,d);sum+=d
   }
   return {above15:n,peak,mean:sum/(c.width*c.height)}
  }
  const before=diff(5.999),after=diff(.001)
  const boxes=[...(plan.inspect||[])]
  for(const a of plan.parts)if(a.axis&&a.free){
    const [x,y]=a.axis.at(-1)
    if(!boxes.some(([i,j,r])=>Math.hypot(i-x,j-y)<.65*r))boxes.push([x,y,126])
  }
  if(!boxes.length)boxes.push(plan.focus)
  boxes.splice(8)
  c.width=5*288;c.height=boxes.length*230
  g.fillStyle='#0a0d13';g.fillRect(0,0,c.width,c.height)
  g.imageSmoothingQuality='high'
  for(const [j,t] of [-1,posePeak,fullPeak,posePeak,(posePeak+.6)%6].entries()){
    draw(Math.max(0,t),t<0?{still:true}:j===1?{solo:true}:{})
    boxes.forEach(([x,y,r],i)=>{
     g.drawImage(src,x-r,y-.72*r,2*r,1.44*r,j*288,i*230,288,207)
     g.fillStyle='#f1f4fb';g.font='13px system-ui';g.fillText((t<0?'Source':(j===1?'Solo ':'Full ')+t.toFixed(2)+' s')+'   ('+x+', '+y+')',j*288+9,i*230+223)
    })
  }
  return {before,after,boxes,sheet:c.toDataURL('image/jpeg',.97).split(',')[1]}
 },[posePeak,fullPeak])
 fs.writeFileSync(path.join(out,'crossings.jpg'),Buffer.from(sheet,'base64'))
 const jump=Math.max(before.above15,after.above15)>Math.max(64,6*Math.min(before.above15,after.above15))
 return {before,after,boxes,jump}
}
