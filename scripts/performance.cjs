// Compare matched poses with a channel disabled and enabled, including narrow blinks.
const fs=require('node:fs'),path=require('node:path')
module.exports=async(page,out)=>{
 const data=await page.evaluate(()=>{
   if(!plan.expression&&!plan.radiance)return null
   const src=document.querySelector('canvas'),stats={warnings:[],sheets:[]},images={}
   for(const name of ['expression','radiance']){
     const spec=plan[name];if(!spec)continue
     const face=name==='expression'
     const focus=face?spec.focus:[src.width/2,src.height/2,src.width/2,src.height/2]
     const [x,y,rx,ry]=focus
     const times=new Set()
     const add=v=>times.add(+((v+6)%6).toFixed(4))
     if(face){
       for(const k of spec.keys){
         add(k[0])
         if(k[1]>.94){add(k[0]-.06);add(k[0]+.06)}
       }
     }else{
       const length=Math.max(.18,...(spec.strokes||[]).map(s=>s.shape[2]+(s.delay||0)),...(spec.spills||[]).map(s=>s.light[0]))
       for(const [t,rise,decay] of spec.events)for(const v of [-rise*.75,0,length*.5,length,length+decay*.7])add(t+v)
     }
     const ordered=[...times].sort((a,b)=>a-b)
     const w=face?376:448,h=Math.max(60,Math.min(420,Math.round(w*ry/rx)))
     const c=document.createElement('canvas');c.width=w;c.height=h
     const g=c.getContext('2d',{willReadFrequently:true});g.imageSmoothingQuality='high'
     const sheet=document.createElement('canvas'),ctx=sheet.getContext('2d'),samples=[]
     sheet.width=w*3;sheet.height=(h+24)*Math.min(6,ordered.length)
     for(let i=0;i<ordered.length;i++){
       const sec=ordered[i],row=i%6
       if(!row){ctx.fillStyle='#100e20';ctx.fillRect(0,0,sheet.width,sheet.height);ctx.fillStyle='#fff';ctx.font='15px system-ui'}
       const base={wind:false,cloth:false,depth:false,sway:false,fx:!face,expression:face}
       const pixels=[]
       for(const [j,mode] of [{...base,[name]:false},{...base,[name]:true},{}].entries()){
         draw(sec,mode)
         g.fillStyle='black';g.fillRect(0,0,w,h)
         const scale=Math.min(w/(2*rx),h/(2*ry))
         g.drawImage(src,x-rx,y-ry,2*rx,2*ry,w/2-rx*scale,h/2-ry*scale,2*rx*scale,2*ry*scale)
         if(j<2)pixels.push(g.getImageData(0,0,w,h).data)
         ctx.drawImage(c,w*j,row*(h+24))
         ctx.fillText(sec.toFixed(3)+' s     '+[name+' off',name+' on','full'][j],w*j+8,row*(h+24)+h+18)
       }
       let changed=0,white=0
       for(let q=0;q<pixels[0].length;q+=4){
         let a=pixels[0],b=pixels[1]
         if(Math.abs(a[q]-b[q])+Math.abs(a[q+1]-b[q+1])+Math.abs(a[q+2]-b[q+2])>24)changed++
         if(Math.min(b[q],b[q+1],b[q+2])>246&&Math.min(a[q],a[q+1],a[q+2])<=246)white++
       }
       samples.push({sec,changed,addedWhite:white})
       if(row===5||i===ordered.length-1){
         let file=name+'-'+Math.floor(i/6)
         stats.sheets.push(file);images[file]=sheet.toDataURL('image/jpeg',.95).split(',')[1]
       }
     }
     stats[name]={size:[w,h],samples}
     if(!samples.some(s=>s.changed))stats.warnings.push('INVISIBLE_'+name.toUpperCase())
   }
   return {stats,images}
 })
 if(!data)return null
 for(const [file,image] of Object.entries(data.images))fs.writeFileSync(path.join(out,file+'.jpg'),Buffer.from(image,'base64'))
 return data.stats
}
