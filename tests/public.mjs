import {spawnSync} from 'node:child_process'
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'

const site=fileURLToPath(new URL('../vercel-site/public/',import.meta.url))
const work=fileURLToPath(new URL('../frontend/dist/public-check/',import.meta.url))
mkdirSync(work,{recursive:true})
assert.deepEqual(readdirSync(site).sort(),['index.html','player.css','player.js'])
const config=JSON.parse(readFileSync(resolve(site,'../vercel.json'),'utf8'))
assert.ok(config.headers[0].headers.some(h=>h.key==='Content-Security-Policy'&&h.value.includes("connect-src 'none'")))
const source=readFileSync(new URL('../examples/Timing-and-ties.musicxml',import.meta.url),'utf8')
const edge=process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
function open(file){
  const result=spawnSync(edge,['--headless=new','--disable-crash-reporter','--disable-gpu','--disable-background-networking',
    '--no-first-run','--user-data-dir='+resolve(work,'profile'),'--window-size=1280,760','--virtual-time-budget=3000',
    '--dump-dom',pathToFileURL(file).href],{timeout:45000,encoding:'utf8',windowsHide:true})
  assert.equal(result.status,0,result.error?.message||result.stderr?.slice(-200))
  return result.stdout
}
const page=open(resolve(site,'index.html'))
assert.ok(page.includes('WEB BETA')&&page.includes('Chord practice')&&!page.includes('id="pdf-open"'))
console.log('PASS: packaged public page boots without a PDF action')
const test=readFileSync(resolve(site,'index.html'),'utf8')
  .replaceAll('./player.',pathToFileURL(site).href+'player.')
  .replace('</body>',`<script>
    let requests=0
    window.fetch=()=>{requests++;throw Error('Unexpected network request')}
    window.addEventListener('DOMContentLoaded',async()=>{
      const input=document.querySelector('#file'),dt=new DataTransfer()
      dt.items.add(new File([${JSON.stringify(source)}],'test.musicxml'))
      input.files=dt.files
      await input.onchange()
      if(document.querySelector('h1').textContent==='Timing & ties'&&requests===0&&document.querySelectorAll('#keyboard button').length===88)
        document.body.dataset.result='pass'
    })
  </script></body>`)
const file=resolve(work,'check.html')
writeFileSync(file,test)
assert.ok(open(file).includes('data-result="pass"'))
console.log('PASS: MusicXML imported locally with no fetch calls')
