// Render one isolated key per preset in Edge without using the system speakers.
import {spawnSync} from 'node:child_process'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'

async function checkSounds(){
  const profiles=[]
  for(const tone of Object.keys(tones)){
    document.body.dataset.result='rendering '+tone
    const context=new OfflineAudioContext(1,24000,24000)
    const resume=context.resume.bind(context)
    context.resume=async()=>{}
    window.AudioContext=function(){return context}
    const engine=synth()
    await engine.resume()
    const stop=engine.sound(60,tone)
    const release=context.suspend(.55).then(()=>{stop();return resume()})
    const result=await context.startRendering()
    await release
    const data=result.getChannelData(0)
    const rms=values=>Math.sqrt(values.reduce((s,v)=>s+v*v,0)/values.length)
    const peak=data.reduce((s,v)=>Math.max(s,Math.abs(v)),0)
    if(!(peak<1&&rms(data.slice(0,10000))>.005&&rms(data.slice(-1200))<.001))throw Error(tone+' signal or release')
    for(const other of profiles){
      if(rms(data.map((v,i)=>v-other[i]))<.001)throw Error(tone+' duplicates an earlier tone')
    }
    profiles.push(data)
  }
  document.body.dataset.result='pass-'+profiles.length
}
const folder=fileURLToPath(new URL('../frontend/',import.meta.url))
const work=resolve(folder,'dist/sound-check')
mkdirSync(work,{recursive:true})
const template=readFileSync(resolve(folder,'PianoFlow.html'),'utf8')
const file=resolve(work,'sounds.html')
writeFileSync(file,template.replace('mount(document.getElementById("root"),synth())',
  ';const keepAlive=setInterval(()=>{},2);('+checkSounds.toString()+')().catch(e=>document.body.dataset.result=e.message).finally(()=>clearInterval(keepAlive))'))
const output=spawnSync(process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new','--disable-gpu','--disable-background-networking','--no-first-run',
   '--user-data-dir='+resolve(work,'profile'),'--virtual-time-budget=180000','--dump-dom',pathToFileURL(file).href],
  {encoding:'utf8',timeout:45000,windowsHide:true})
const verdict=output.stdout?.match(/<body[^>]*data-result="([^"]+)/)?.[1]
console.log(verdict||output.error||output.stderr?.slice(-300))
assert.equal(verdict,'pass-5')
