// Compare against t=0 of each layer, so a static filter cannot score as motion.
async function measure(page){
  return page.evaluate(()=>{
    const source=document.querySelector('canvas'),[W,H]=plan.size
    const width=390,height=Math.max(1,Math.min(844,Math.round(H*width/W)))
    const w=Math.max(1,Math.round(Math.min(width,height*W/H))),h=height
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.imageSmoothingQuality='high'
    const read=(time,opt)=>{
      draw(time,opt)
      ctx.drawImage(source,0,0,w,h)
      return ctx.getImageData(0,0,w,h).data
    }
    const [x,y,r]=plan.lead||plan.focus
    const l=Math.max(0,Math.floor((x-r)*w/W)),right=Math.min(w,Math.ceil((x+r)*w/W))
    const top=Math.max(0,Math.floor((y-r)*h/H)),bottom=Math.min(h,Math.ceil((y+r)*h/H))
    const modes={full:{},pose:{solo:true},wind:{solo:true,expression:false,sway:false,cloth:false},cloth:{solo:true,expression:false,sway:false,wind:false},
      fx:{expression:false,sway:false,wind:false,cloth:false,depth:false},camera:{expression:false,sway:false,wind:false,cloth:false,fx:false}}
    if(plan.expression)modes.expression={solo:true,wind:false,cloth:false,sway:false,expression:true}
    if(plan.sway)modes.sway={solo:true,expression:false,sway:true,wind:false,cloth:false}
    const layers={},warnings=[],frames=60
    const round=x=>+x.toFixed(4)
    for(const [key,opt] of Object.entries(modes)){
      const base=read(0,opt),area=[0],leadArea=[0],delta=[0]
      let maxDelta=0
      for(let frame=1;frame<frames;frame++){
        const d=read(frame/10,opt)
        let n=0,m=0,total=0
        for(let j=0,i=0;j<h;j++)for(let k=0;k<w;k++,i+=4){
          const sum=Math.abs(d[i]-base[i])+Math.abs(d[i+1]-base[i+1])+Math.abs(d[i+2]-base[i+2])
          total+=sum
          maxDelta=Math.max(maxDelta,sum)
          if(sum>24){n++;if(k>=l&&k<right&&j>=top&&j<bottom)m++}
        }
        area.push(round(n*100/(w*h)))
        leadArea.push(round(m*100/((right-l)*(bottom-top))))
        delta.push(round(total/(3*w*h)))
      }
      const peak=Math.max(...area),leadPeak=Math.max(...leadArea)
      const peakTime=(peak?area.indexOf(peak):delta.indexOf(Math.max(...delta)))/10
      layers[key]={mean:round(area.reduce((a,b)=>a+b,0)/frames),peak,peakTime,
        leadPeak,leadTime:leadArea.indexOf(leadPeak)/10,maxDelta:round(maxDelta/3),area,leadArea,delta}
    }
    const declared=plan.leadMode||null
    const mode=declared||(plan.parts.some(p=>p.free||p.material==='cloth')?'pose':'full')
    if(!declared||!plan.lead)warnings.push('LEAD_UNDECLARED')
    if(layers[mode].leadPeak<1)warnings.push('WEAK_LEAD')
    if(mode==='pose'&&layers.pose.peak<1)warnings.push('LITTLE_POSE')
    if(mode==='pose'&&layers.pose.maxDelta===0)warnings.push('NO_POSE')
    if(declared&&layers[mode].maxDelta===0)warnings.push('NO_LEAD_MOTION')
    if(mode!=='camera'&&layers.camera.mean>Math.max(1,3*layers.pose.mean))warnings.push('CAMERA_DOMINATES')
    if(mode==='pose'&&layers.fx.mean>Math.max(1,3*layers.pose.mean))warnings.push('FX_DOMINATES')
    if(plan.expression&&!layers.expression.maxDelta)warnings.push('NO_EXPRESSION')
    if(plan.sway&&!layers.sway.peak)warnings.push('NO_SWAY')
    const at=layers[mode].leadPeak?layers[mode].leadTime:layers[mode].peakTime||layers.full.peakTime
    const sheet=document.createElement('canvas'),g=sheet.getContext('2d')
    sheet.width=3*w;sheet.height=h+32
    g.fillStyle='#0d1722';g.fillRect(0,0,sheet.width,sheet.height)
    g.font='14px sans-serif'
    for(const [col,opt,label] of [[0,{still:true},'Source'],[1,modes[mode==='full'?'pose':mode],mode==='full'?'pose':mode],[2,{},'Full']]){
      read(at,opt)
      g.drawImage(canvas,col*w,0)
      g.fillStyle='#e1edf7';g.fillText(label+(col?'   '+at.toFixed(1)+' s':''),col*w+6,h+21)
    }
    return {stats:{frames,stepSeconds:.1,size:[w,h],threshold:'mean absolute RGB difference > 8/255 vs same mode at t=0; area in %',
      lead:[x,y,r],mode,at,layers,warnings},mobile:sheet.toDataURL('image/jpeg',.96).split(',')[1]}
  })
}
module.exports={measure}
