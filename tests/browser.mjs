// Windows smoke test for the actual generated standalone page, using an
// isolated headless Edge profile. No user scores, profile or network required.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {deflateRawSync,crc32} from 'node:zlib'
import assert from 'node:assert/strict'

const folder=fileURLToPath(new URL('../frontend/',import.meta.url))
const work=resolve(folder,'dist/browser-check')
mkdirSync(work,{recursive:true})
const xml=readFileSync(new URL('../examples/Timing-and-ties.musicxml',import.meta.url),'utf8')
// Construct a two-entry deflated MusicXML archive in memory.
function mxl(){
  const local=[],directory=[]
  let offset=0
  for(const [name,source] of [['META-INF/container.xml','<container><rootfiles><rootfile full-path="score.xml"/></rootfiles></container>'],['score.xml',xml]]){
    const bytes=Buffer.from(source),data=deflateRawSync(bytes),head=Buffer.alloc(30),record=Buffer.alloc(46)
    head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(8,8)
    head.writeUInt32LE(crc32(bytes),14);head.writeUInt32LE(data.length,18);head.writeUInt32LE(bytes.length,22)
    head.writeUInt16LE(name.length,26)
    record.writeUInt32LE(0x02014b50);record.writeUInt16LE(20,4);head.copy(record,6,4,30);record.writeUInt32LE(offset,42)
    directory.push(record,Buffer.from(name));local.push(head,Buffer.from(name),data)
    offset+=30+name.length+data.length
  }
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(2,8);end.writeUInt16LE(2,10)
  end.writeUInt32LE(Buffer.concat(directory).length,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...local,...directory,end]).toString('base64')
}
async function verify(source,zip){
  const get=s=>document.querySelector(s)
  const check=(ok,why)=>{if(!ok)throw Error(why)}
  function checkRoll(){
    const boxes=[]
    for(const node of get('#roll').children){
      const r=node.getBoundingClientRect()
      const k=get('#keyboard').children[Number(node.dataset.midi)-21].getBoundingClientRect()
      check(Math.abs((r.left+r.right-k.left-k.right)/2)<.1,'bar must stay centred on its key')
      if(node.textContent)check(node.scrollWidth<=node.clientWidth&&node.scrollHeight<=node.clientHeight,'clipped note name')
      for(const other of boxes){
        const w=Math.min(r.right,other.right)-Math.max(r.left,other.left)
        const h=Math.min(r.bottom,other.bottom)-Math.max(r.top,other.top)
        check(w<=.01||h<=.01,'falling bars overlap')
      }
      boxes.push(r)
    }
  }
  async function loadFile(body,name){
    const dt=new DataTransfer()
    dt.items.add(new File([body],name))
    get('#file').files=dt.files
    await get('#file').onchange()
    window.tick()
  }
  try{
    check(get('#welcome').clientHeight>0&&!get('main').clientHeight,'start page')
    check(document.body.scrollWidth<=innerWidth,'home layout width')
    get('#times [value="8"]').click()
    check(get('#home-tone').options.length===5,'sound choices')
    get('#home-tone').value='felt'
    get('#home-tone').onchange()
    get('#start').click()
    window.tick()
    check(get('#tone').value==='felt'&&get('#ahead').value==='8','home preferences')
    check(get('#welcome').hidden&&get('#sheet').hidden,'room for roll')
    await get('#play').onclick();window.tick()
    check(!window.sounding.size&&get('#countdown').textContent.includes('8s'),'silent lead-in')
    window.seconds=4;window.tick()
    const first=get('#roll div')
    check(first&&Math.abs(parseFloat(first.style.bottom)-get('#roll').clientHeight/2)<1,'halfway through lead-in')
    get('#play').click()
    window.seconds=9;window.tick()
    await get('#play').onclick()
    window.seconds=12.9;window.tick()
    check(!window.sounding.size,'resume countdown')
    window.seconds=13;window.tick()
    check(window.sounding.size===5,'first chord after countdown')
    get('#stop').click()
    get('#speed').selectedIndex=0;get('#speed').onchange()
    await get('#play').onclick()
    window.seconds=20.99;window.tick()
    check(!window.sounding.size,'half speed preserves preview time')
    window.seconds=21;window.tick()
    check(window.sounding.size===5,'first chord at half speed')
    get('#stop').click()
    get('#speed').selectedIndex=2;get('#speed').onchange()
    get('#lead').click()
    get('#show-sheet').click();window.tick()
    check(!get('#sheet').hidden,'sheet music toggle')
    window.seconds=0
    check(get('#keyboard').children.length===88,'keyboard')
    check(get('.paper').children.length===4,'drill')
    check(document.body.scrollWidth<=innerWidth,'layout width')
    if(innerWidth>800)check(get('#keyboard').getBoundingClientRect().bottom<=innerHeight,
      'keyboard cropped at '+innerWidth+' x '+innerHeight+', bottom '+get('#keyboard').getBoundingClientRect().bottom)
    const parsed=parseScore(source)
    check(parsed.events.length===3&&parsed.events[0].duration===2,'tie')
    check(parsed.events[1].midi===63&&parsed.events[2].hand==='left','accidental and voice')
    check(parsed.bars[1].start===.5&&parsed.bars[2].end===5.5,'pickup or meter')
    await loadFile(source,'timing.musicxml')
    get('#tone').value='electric';get('#tone').onchange()
    get('#home').click();get('#start').click();window.tick()
    check(get('h1').textContent==='Timing & ties','plain XML')
    check(get('#roll').children.length===3,'chord rendering')
    for(const mode of ['full','piece']){
      get('#fit').value=mode;get('#fit').onchange()
      for(const ahead of ['3','6','8','10']){
        get('#ahead').value=ahead;get('#ahead').onchange()
        for(const beat of [.25,.49,1.25,0]){
          get('#seek').value=beat;get('#seek').oninput();window.tick()
          checkRoll()
        }
      }
    }
    get('[data-hand=left]').click();window.tick()
    check(get('#roll').children.length===1,'hand isolation')
    get('#swap').click();window.tick()
    check(get('#roll').children.length===2,'swap')
    await loadFile(Uint8Array.from(atob(zip),x=>x.charCodeAt(0)),'example.mxl')
    check(get('#message').textContent===''&&get('#roll').children.length===3,'MXL '+get('#message').textContent)
    await get('#play').onclick();window.tick()
    check(window.sounding.size===3,'parallel attacks')
    window.seconds=.75;window.tick()
    check(get('.paper button:nth-child(2)').hasAttribute('aria-current')&&get('#tempo').textContent.includes('120'),'cursor & tempo')
    check(window.sounding.size===1&&window.sounding.has(60),'tie after measure change')
    get('#single').click();get('#loop').click();window.tick()
    window.seconds=2.3;window.tick()
    check(Math.abs(+get('#seek').value-.6)<1e-6&&window.sounding.has(60),'one-measure loop')
    get('#stop').click();get('#all').click();get('.paper button:last-child').click();window.tick()
    check(+get('#seek').value===3.5&&get('#tempo').textContent.includes('2/4')&&!window.sounding.size,'seek to rest')
    await loadFile('<broken>','bad.xml')
    check(get('#message').textContent.includes('malformed')&&get('h1').textContent==='Timing & ties','invalid import')
    get('#demo').click();window.tick()
    check(get('.paper').children.length===4,'restore drill')
    check(get('#tone').value==='felt','remember sound per piece')
    get('#pdf-open').click()
    check(get('#review').open&&get('#review-info').textContent.includes('StartPianoFlow.cmd'),'offline instructions')
    check(!get('#server-link').hidden&&get('#server-link').href==='http://127.0.0.1:8765/#import-pdf','local PDF link')
    get('#dismiss').click()
    await loadFile(source,'review.musicxml')
    check(get('#tone').value==='electric','imported score remembers its voice')
    get('#review-notes').click()
    const change=(node,v)=>{node.value=v;node.onchange()}
    change(get('[aria-label="Pitch 1"]'),'61')
    change(get('[aria-label="Hand 1"]'),'left')
    change(get('#review-bar'),'1')
    check(get('[aria-label="Pitch 1"]').value==='61'&&get('[aria-label="Hand 1"]').value==='left','ties edited together')
    get('#cancel-review').click();window.tick()
    check(get('#keyboard [title="C4"]').dataset.active==='right','cancel leaves score intact')
    get('#review-notes').click()
    change(get('[aria-label="Pitch 1"]'),'61')
    change(get('[aria-label="Hand 1"]'),'left')
    get('#accept').click();window.tick()
    check(get('#keyboard [title="C♯4"]').dataset.active==='left','apply correction')
    await get('#play').onclick();window.tick()
    check(window.sounding.has(61)&&!window.sounding.has(60),'corrected playback')
    document.body.dataset.verdict='pass'
  }catch(e){document.body.dataset.verdict='FAIL '+e.message}
}

const page=readFileSync(resolve(folder,'PianoFlow.html'),'utf8')
  .replace('mount(document.getElementById("root"),synth())',`
    window.requestAnimationFrame=fn=>{window.tick=fn;return 1}
    window.seconds=0;window.sounding=new Set()
    mount(document.getElementById('root'),{now:()=>window.seconds,resume:async()=>{},sound:m=>{sounding.add(m);return ()=>sounding.delete(m)}})
    ;(${verify.toString()})(${JSON.stringify(xml)},${JSON.stringify(mxl())})
  `)
const file=resolve(work,'index.html')
writeFileSync(file,page)
for(const size of ['1280,760','1024,680','390,844']){
  const result=spawnSync(process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ['--headless=new','--disable-crash-reporter','--disable-gpu','--disable-background-networking','--no-first-run','--user-data-dir='+resolve(work,'profile'),'--window-size='+size,'--virtual-time-budget=3000','--dump-dom',pathToFileURL(file).href],
    {timeout:45000,encoding:'utf8',windowsHide:true})
  const verdict=result.stdout?.match(/data-verdict="([^"]+)"/)?.[1]
  console.log(size,verdict||result.error||result.stderr?.slice(-300))
  assert.equal(verdict,'pass')
}
