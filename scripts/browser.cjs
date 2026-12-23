// Shared offline renderer for local Node clients. No downloads at run time.
const path=require('node:path'),{pathToFileURL}=require('node:url')
async function launch(){
  let chromium
  try{({chromium}=require('playwright'))}
  catch{throw Error('Install Playwright in this skill: npm install --prefix "'+path.resolve(__dirname,'..')+'" --no-save --no-package-lock playwright')}
  const {CHROME_CHANNEL:channel,CHROME_PATH:executablePath}=process.env
  const choices=executablePath?[{executablePath}]:channel?[{channel}]:[{channel:'chrome'},{}]
  const failures=[]
  for(const choice of choices){
    try{return await chromium.launch({...choice,args:process.platform==='darwin'?['--use-angle=metal','--enable-gpu']:[]})}
    catch(e){failures.push(e.message.split('\n')[0])}
  }
  throw Error(failures.join(' / ')+'. Set CHROME_PATH to a local browser or install Playwright Chromium.')
}
async function openPage(browser,root,errors=[],live=false){
  const page=await browser.newPage({viewport:{width:390,height:844}})
  await page.context().setOffline(true)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  if(!live)await page.addInitScript(()=>{window.externalClock=true})
  await page.goto(pathToFileURL(path.join(root,'index.html')).href)
  await page.waitForFunction(()=>!!window.draw||window.renderError,null,{timeout:30000})
  const problem=await page.evaluate(()=>window.renderError)
  if(problem||errors.length)throw Error(problem||errors.join('\n'))
  return page
}
module.exports={launch,openPage}
if(require.main===module)(async()=>{
  const b=await launch()
  try{
    const p=await b.newPage()
    if(!await p.evaluate(()=>!!document.createElement('canvas').getContext('webgl2')))throw Error('WebGL 2 unavailable')
    console.log(JSON.stringify({node:process.version,browser:b.version(),webgl2:true}))
  }finally{await b.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1})
