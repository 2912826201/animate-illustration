// One row per eligible tip. Pick times from the actual rendered patch; a
// global peak can miss a strand moving on a different phase.
const fs=require('node:fs'),path=require('node:path')
const {launch,openPage}=require('./browser.cjs')
async function main(){
  if(process.argv.includes('--help')||process.argv.length<5){
    console.log('Usage: node scripts/compare.cjs OUT SPLIT_DIR SHARED_DIR')
    if(!process.argv.includes('--help'))process.exitCode=2
    return
  }
  const [root,split,shared]=process.argv.slice(2)
  const browser=await launch()
  try{
    const parts=JSON.parse(fs.readFileSync(path.join(root,'fit.json'))).parts
    const errors=[]
    const A=await openPage(browser,split,errors), B=await openPage(browser,shared,errors)
    const tips=await A.evaluate(parts=>plan.parts.flatMap((part,i)=>{
      if(!parts[i].compare)return []
      const [x,y]=part.axis.at(-1)
      const r=Math.ceil(Math.max(36,Math.min(140,2.8*parts[i].width)))
      return [{i,x,y,r,name:part.name,selected:parts[i].action}]
    }),parts)
    const scan=page=>page.evaluate(tips=>{
      const src=document.querySelector('canvas'),c=document.createElement('canvas')
      c.width=80;c.height=64*tips.length
      const g=c.getContext('2d',{willReadFrequently:true})
      const read=()=>{
        g.clearRect(0,0,c.width,c.height)
        tips.forEach(({x,y,r},j)=>g.drawImage(src,x-r,y-.8*r,2*r,1.6*r,0,j*64,80,64))
        return g.getImageData(0,0,c.width,c.height).data
      }
      draw(0,{still:true})
      const base=read(),best=tips.map(()=>({time:0,delta:-1}))
      for(let frame=0;frame<60;frame++){
        draw(frame/10,{solo:true,expression:false,sway:false,cloth:false})
        const data=read()
        best.forEach((row,j)=>{
          let diff=0
          for(let i=j*20480;i<(j+1)*20480;i+=4)
            for(let k=0;k<3;k++)diff+=Math.abs(data[i+k]-base[i+k])
          diff/=15360
          if(diff>row.delta){row.delta=diff;row.time=frame/10}
        })
      }
      return best
    },tips)
    const a=await scan(A),b=await scan(B)
    const rows=tips.map((item,i)=>({...item,split:a[i],shared:b[i]}))
    const crops=page=>page.evaluate(rows=>{
      const src=document.querySelector('canvas'),c=document.createElement('canvas')
      c.width=240;c.height=192
      const g=c.getContext('2d')
      return rows.map(({x,y,r,split,shared})=>{
        return [[0,{still:true}],[split.time,{solo:true,expression:false,sway:false,cloth:false}],[split.time,{}],[shared.time,{}]].map(([t,o])=>{
          draw(t,o)
          g.fillStyle='#0d1722';g.fillRect(0,0,240,192)
          g.drawImage(src,x-r,y-.8*r,2*r,1.6*r,0,0,240,192)
          return c.toDataURL()
        })
      })
    },rows)
    const left=await crops(A),right=await crops(B)
    const sheet=await A.evaluate(async({left,right,rows})=>{
      const c=document.createElement('canvas')
      c.width=7*240;c.height=rows.length*248
      const g=c.getContext('2d')
      g.fillStyle='#0d1722';g.fillRect(0,0,c.width,c.height)
      g.fillStyle='#f1f4fb';g.font='15px sans-serif'
      for(const [i,{name,x,y,selected,split,shared}] of rows.entries()){
        const top=i*248
        g.fillText(name+'   ('+x+', '+y+')    selected: '+selected,8,top+18)
        for(let k=0;k<7;k++){
          const col=Math.ceil(k/2),side=k>0&&k%2===0
          const img=new Image()
          img.src=(side?right:left)[i][col]
          await img.decode()
          g.drawImage(img,k*240,top+26)
          const time=col===3?shared.time:split.time
          g.fillText(k===0?'Source':(side?'Shared':'Split')+(col===1?' / Solo ':' / Full ')+time.toFixed(1)+' s',8+k*240,top+238)
        }
      }
      return c.toDataURL('image/jpeg',.98).split(',')[1]
    },{left,right,rows})
    if(errors.length)throw Error(errors.join('\n'))
    fs.writeFileSync(path.join(root,'review','tips.jpg'),Buffer.from(sheet,'base64'))
    fs.writeFileSync(path.join(root,'review','tips.json'),JSON.stringify(rows,null,2))
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
