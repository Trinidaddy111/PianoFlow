import {layoutRoll,blockBox,type RollBlock} from './roll'
import {keys,nameOf,notes,active,position} from './model.js'
import {indexAt,tempoClock,type Score,type ToneEvent,type Hand} from './timeline'
import {readMusic} from './importer'
import {scoreStrip} from './notation'
import {reviewPanel} from './review'
import {tones,type Tone} from './audio'
import {welcome,wordmark,previews,toneMenu,soundKey,paintCover} from './welcome'

export interface Engine {
  now():number
  resume():Promise<unknown>
  sound(midi:number,tone?:Tone):()=>void
}
function exercise():Score{
  const events=notes.map(n=>({...n,hand:n.hand as Hand}))
  const bars=[4,2,1,4/3].map((length,i)=>({
    start:4*i,end:4*i+4,meter:'4/4',
    marks:events.filter(n=>Math.floor(n.start/4)===i).map(n=>({
      at:n.start-4*i,length,hand:n.hand,voice:n.hand,staff:n.hand==='left'?2:1,
      pitch:n.midi,step:Math.floor(n.midi/12-1)*7+'CDEFGAB'.indexOf(nameOf(n.midi)[0]),
      alter:0,dots:0,unit:i===3?2:length,tuplet:i===3?3:0
    }))
  }))
  return {title:'C major · Chord practice',bars,events,tempos:[{at:0,bpm:80}],notice:''}
}

type PDFReader=(receive:(file:File)=>void)=>()=>void
export function mount(root:HTMLElement,audio:Engine,publicBeta=false,browserPDF?:PDFReader){
  let closeReader:(()=>void)|undefined
  root.innerHTML=`
  ${welcome(!publicBeta||!!browserPDF)}
  <header><button id="home" class="brand" title="Return home" aria-label="PianoFlow home">${wordmark}</button>
    <div class="files">
      <button id="demo" hidden>Load drill</button>
      <button id="review-notes" hidden>Review notes</button>
      <input id="file" type="file" accept=".xml,.musicxml,.mxl" hidden>
      <button id="import">Import MusicXML</button>
      <button id="pdf-open">↑ Import PDF</button>
    </div>
  </header>
  <main>
    <section class="summary"><div class="track"><h1></h1><div id="message" role="status"></div></div>
      <div id="hands"><button data-hand="both">Both hands</button><button data-hand="left">● Left</button><button data-hand="right">● Right</button></div>
    </section>
    <article class="transport">
      <section class="navigation">
        <div><b id="measure"></b><span id="tempo"></span><button id="show-sheet" aria-pressed="false">Sheet music</button></div>
        <div><label>Range <select id="from" aria-label="First measure"></select> – <select id="to" aria-label="Last measure"></select></label>
        <button id="single">One bar</button><button id="all">All bars</button></div>
      </section>
      <div id="sheet" aria-label="Sheet music" hidden></div>
      <input type="range" id="seek" aria-label="Playback position" min="0" step="any" value="0">
      <section class="controls">
        <div><button id="prev" title="Previous measure">❮</button><button id="restart" title="Restart">↺</button>
          <button id="play">▶ Play</button><button id="stop" title="Stop">■</button><button id="next" title="Next measure">❯</button></div>
        <div><button id="lead" aria-pressed="true" title="Give the first notes time to fall before playing">Lead-in</button>
          <button id="loop" aria-pressed="false">↻ Loop</button>
          <select id="speed" aria-label="Playback speed"><option>0.5×</option><option>0.75×</option><option selected>1×</option><option>1.25×</option></select></div>
      </section>
    </article>
    <section class="preferences">
      <div><label>See ahead <select id="ahead">${previews.map(s=>`<option value="${s}">${s} sec</option>`).join('')}</select></label>
      <label>Sound <select id="tone">${toneMenu}</select></label>
      <button id="preview">Preview</button></div>
      <span id="countdown"></span>
    </section>
    <article class="instrument"><div id="scroll"><div id="stage"><div id="roll"></div><div id="keyboard"></div></div></div></article>
    <section class="footer">
      <div class="view-options">
        <label><input type="checkbox" id="labels" checked> Key labels</label>
        <select id="fit" aria-label="Keyboard view"><option value="piece">Fit piece</option><option value="full">88 keys</option></select>
        <button id="focus" aria-pressed="false">Focus view</button>
      </div>
      <div id="sounding" aria-label="Current pitches"><span id="left-pitches"></span><span id="right-pitches"></span></div>
      <span id="status"></span>
    </section>
  </main>`
  const el=(id:string)=>root.querySelector<HTMLInputElement>('#'+id)!
  const landscape=root.querySelector<HTMLCanvasElement>('#landscape')!
  if(publicBeta){
    if(!browserPDF){
      el('pdf-open').remove()
      el('import').classList.add('primary-import')
    }
    el('home').insertAdjacentHTML('afterend','<small class="beta">WEB BETA</small>')
  }
  let score=exercise(),clock=tempoClock(score.tempos)
  let beat=0,base=0,time=0,speed=1,playing=false,loop=false,first=0,last=0,frame=0
  let hand:Hand|'both'='both'
  let follow:(index:number,beat:number)=>void
  let pending=0,loadId=0,swapped=false,dirty=true
  const voices=new Map<ToneEvent,()=>void>(),held=new Map<number,()=>void>()
  const blocks=new Map<RollBlock,HTMLElement>()
  let rollNotes:RollBlock[]=[],lookAhead=6
  let tone:Tone='warm',pieceKey='',lead=true,remaining=0,ready=true
  let previewTimer=0,previewId=0,previewStops:(()=>void)[]=[]
  function saved(key:string){
    try{return localStorage.getItem(key)}catch{return null}
  }
  function remember(key:string,value:string){
    try{localStorage.setItem(key,value)}catch{/* Private mode may disable storage. */}
  }
  function setTone(value:string,save=true){
    tone=Object.hasOwn(tones,value)?value as Tone:'warm'
    el('tone').value=el('home-tone').value=tone
    if(save)remember(pieceKey,tone)
  }
  function stopPreview(){
    previewId++
    clearTimeout(previewTimer)
    previewStops.forEach(stop=>stop())
    previewStops=[]
  }
  async function preview(){
    pause()
    const id=++previewId
    try{
      await audio.resume()
      if(id!==previewId)return
      previewStops=[60,64,67].map(m=>audio.sound(m,tone))
      previewTimer=window.setTimeout(stopPreview,1500)
    }catch{update(el('welcome').hidden?'message':'home-message','Enable audio in your browser and try again.')}
  }
  function enter(){
    stopPreview()
    el('welcome').hidden=true
    root.classList.remove('at-home')
    fitKeyboard()
  }
  function home(){
    silence()
    el('welcome').hidden=false
    root.classList.add('at-home')
    update('start',el('demo').hidden?'Start practice →':'Resume practice →')
    update('home-message','')
    paintCover(landscape)
  }
  const from=()=>score.bars[first].start,to=()=>score.bars[last].end
  const current=()=>Math.min(last,indexAt(score.bars,beat,b=>b.start))
  function off(){voices.forEach(stop=>stop());voices.clear()}
  function anchor(value:number,prepare=false,delay=0){
    dirty=true
    beat=value
    ready=prepare&&!playing
    remaining=prepare&&playing&&lead?lookAhead:delay
    base=clock.seconds(value)-remaining*speed
    time=audio.now()
    off()
  }
  function range(a:number,b:number){
    first=a;last=b
    el('from').value=String(a);el('to').value=String(b)
    el('seek').min=String(from());el('seek').max=String(to())
    anchor(from(),true)
  }
  function jump(i:number){
    if(i<0||i>=score.bars.length)return
    if(i<first||i>last){
      if(first===last)range(i,i)
      else range(0,score.bars.length-1)
    }
    anchor(score.bars[i].start,true)
  }
  function pause(){pending++;playing=false;dirty=true;off();stopPreview()}
  function selectHand(){
    rollNotes=layoutRoll(score.events,hand)
    dirty=true
    root.querySelectorAll<HTMLButtonElement>('[data-hand]').forEach(b=>{
      b.classList.toggle('on',hand===b.dataset.hand)
      b.setAttribute('aria-pressed',String(hand===b.dataset.hand))
    })
    el('sheet').dataset.hand=hand
  }
  function showSheet(){
    follow=scoreStrip(el('sheet'),score.bars,jump)
    selectHand()
  }
  let originalPDF:File|undefined
  function load(next:Score,imported:boolean,file?:File,editing=false){
    pause()
    originalPDF=file
    el('review-notes').hidden=!imported
    score=next;clock=tempoClock(score.tempos)
    if(!editing)pieceKey=soundKey(score)
    setTone(saved(pieceKey)??(imported?tone:'warm'))
    hand='both';swapped=false
    root.querySelector('h1')!.textContent=score.title
    el('message').textContent=score.notice||(publicBeta&&!imported
      ?browserPDF?'Press Play to try the drill, or import MusicXML or a printed PDF on this device.'
        :'Press Play to try the drill, or open a MusicXML file on this device. PDF recognition is available in the desktop version.'
      :'')
    el('message').classList.toggle('intro',publicBeta&&!imported)
    el('demo').hidden=!imported
    const options=score.bars.map((_,i)=>`<option value="${i}">${i+1}</option>`).join('')
    el('from').innerHTML=options;el('to').innerHTML=options
    range(0,score.bars.length-1)
    showSheet()
    el('status').innerHTML=imported?'Hands by staff · <button id="swap">Swap hands</button>':'Practice drill · 88 keys'
    if(imported)el('swap').onclick=()=>{
      const flip=(h:Hand)=>h==='left'?'right':'left'
      off()
      for(const e of score.events)e.hand=flip(e.hand)
      for(const bar of score.bars)for(const m of bar.marks)m.hand=flip(m.hand)
      swapped=!swapped
      el('swap').textContent=swapped?'Restore hands':'Swap hands'
      el('roll').replaceChildren();blocks.clear()
      showSheet()
    }
    if(imported)enter()
    else fitKeyboard()
  }
  const review=reviewPanel(root,(next,file,index)=>{
    load(next,true,file,reviewing)
    jump(index)
  })
  let reviewing=false
  if(!publicBeta||browserPDF)el('home-pdf').onclick=el('pdf-open').onclick=()=>{
    pause();stopPreview();reviewing=false;loadId++
    if(browserPDF)closeReader=browserPDF(file=>void importMusic(file,true))
    else void review.openPDF()
  }
  el('review-notes').onclick=()=>{pause();reviewing=true;loadId++;review.openEditor(score,originalPDF,current())}
  el('home-xml').onclick=()=>el('file').click()
  el('start').onclick=enter
  el('home').onclick=home
  el('import').onclick=()=>el('file').click()
  el('file').onchange=()=>{
    const file=el('file').files?.[0]
    if(file)return importMusic(file)
  }
  async function importMusic(file:File,recognized=false){
    const id=++loadId
    el('file').value='';pause()
    el('message').classList.remove('intro')
    el('message').textContent='Reading score locally…'
    update('home-message','Reading score locally…')
    try{
      const next=await readMusic(file)
      if(recognized)next.notice=('PDF beta · Check pitches and timing. Use Review notes to fix pitches or hands. '+next.notice).trim()
      if(id===loadId)load(next,true)
    }catch(error){
      if(id===loadId){
        const message=error instanceof Error?error.message:'Could not read the score.'
        update('message',message);update('home-message',message)
      }
    }
  }
  el('demo').onclick=()=>{loadId++;load(exercise(),false)}
  el('from').onchange=()=>range(+el('from').value,Math.max(+el('from').value,last))
  el('to').onchange=()=>range(Math.min(first,+el('to').value),+el('to').value)
  el('single').onclick=()=>range(current(),current())
  el('all').onclick=()=>range(0,score.bars.length-1)
  el('prev').onclick=()=>jump(current()-1)
  el('next').onclick=()=>jump(current()+1)
  el('restart').onclick=()=>anchor(from(),true)
  el('stop').onclick=()=>{pause();anchor(from(),true)}
  el('play').onclick=async()=>{
    if(playing)return pause()
    stopPreview()
    const id=++pending
    try{
      await audio.resume()
      if(id===pending){
        playing=true
        anchor(beat>=to()?from():beat,ready||beat>=to(),remaining)
      }
    }catch{el('message').textContent='Enable audio in your browser and try again.'}
  }
  el('loop').onclick=()=>{
    loop=!loop
    el('loop').classList.toggle('on',loop)
    el('loop').setAttribute('aria-pressed',String(loop))
  }
  el('speed').onchange=()=>{speed=parseFloat(el('speed').value);anchor(beat,ready,remaining)}
  el('seek').oninput=()=>anchor(Math.max(from(),Math.min(to(),+el('seek').value)))
  root.querySelectorAll<HTMLButtonElement>('[data-hand]').forEach(b=>{
    b.onclick=()=>{hand=b.dataset.hand as Hand|'both';off();selectHand()}
  })
  el('labels').onchange=()=>{
    el('keyboard').classList.toggle('hide',!el('labels').checked)
    el('roll').classList.toggle('no-labels',!el('labels').checked)
  }
  function fitKeyboard(){
    const scroll=el('scroll'),stage=el('stage')
    const fit=el('fit').value==='piece'
    let low=52,high=0
    for(const n of score.events){
      const k=keys[n.midi-21]
      low=Math.min(low,k.x);high=Math.max(high,k.x+k.w)
    }
    const count=fit?Math.min(52,Math.max(24,Math.ceil(high-low)+4)):52
    // Keep the entire instrument scrollable while enlarging the score's register.
    stage.style.width=Math.max(fit?20*52:884,scroll.clientWidth*52/count)+'px'
    const center=fit?(low+high)/2:26
    scroll.scrollLeft=center*stage.offsetWidth/52-scroll.clientWidth/2
    dirty=true
  }
  el('fit').onchange=fitKeyboard
  function setAhead(value:number){
    lookAhead=previews.includes(value)?value:6
    el('ahead').value=String(lookAhead)
    el('roll').style.setProperty('--beat-height',100/lookAhead+'%')
    for(const b of root.querySelectorAll<HTMLButtonElement>('#times button'))b.setAttribute('aria-pressed',String(+b.value===lookAhead))
    remember('pianoflow.ahead',String(lookAhead))
    if(remaining>0)anchor(beat,false,Math.min(lookAhead,remaining))
    dirty=true
  }
  for(const b of root.querySelectorAll<HTMLButtonElement>('#times button'))b.onclick=()=>setAhead(+b.value)
  el('ahead').onchange=()=>setAhead(+el('ahead').value)
  el('home-tone').onchange=()=>{setTone(el('home-tone').value);void preview()}
  el('tone').onchange=()=>{stopPreview();off();setTone(el('tone').value);if(!playing)void preview()}
  el('listen').onclick=el('preview').onclick=preview
  el('lead').onclick=()=>{
    lead=!lead
    el('lead').setAttribute('aria-pressed',String(lead))
    if(!lead&&remaining>0)anchor(beat)
    if(lead&&!playing&&beat===from())ready=true
    dirty=true
  }
  el('show-sheet').onclick=()=>{
    const show=el('sheet').hidden
    el('sheet').hidden=!show
    el('show-sheet').setAttribute('aria-pressed',String(show))
    if(show)showSheet()
    dirty=true
  }
  el('focus').onclick=()=>{
    const focus=root.classList.toggle('focused')
    el('focus').setAttribute('aria-pressed',String(focus))
    update('focus',focus?'Exit focus':'Focus view')
    fitKeyboard()
  }
  const buttons=keys.map(k=>{
    const b=document.createElement('button')
    b.style.left=k.x*100/52+'%'
    b.style.width=k.w*100/52+'%'
    b.className=k.dark?'black':'white'
    b.title=nameOf(k.midi)
    b.setAttribute('aria-label',b.title)
    if(k.midi%12===0)b.textContent=b.title
    b.onpointerdown=e=>{
      b.setPointerCapture(e.pointerId)
      void audio.resume()
      held.set(e.pointerId,audio.sound(k.midi,tone))
      b.classList.add('held')
    }
    b.onlostpointercapture=e=>{
      held.get(e.pointerId)?.();held.delete(e.pointerId);b.classList.remove('held')
    }
    el('keyboard').append(b)
    return b
  })
  function paintRoll(){
    const roll=el('roll'),height=roll.clientHeight,whiteWidth=roll.clientWidth/52
    const seconds=clock.seconds(beat)-remaining*speed
    const until=Math.min(to(),clock.beat(seconds+lookAhead*speed))
    const keep=new Set<RollBlock>()
    for(const n of rollNotes){
      if(n.start>=until-1e-7)break
      if(n.end<=beat+1e-7)continue
      keep.add(n)
      let d=blocks.get(n)
      const pitch=nameOf(n.midi)
      if(!d){
        d=document.createElement('div')
        d.className=n.hand
        d.dataset.midi=String(n.midi)
        d.title=pitch+' · '+(n.hand==='both'?'Both hands':n.hand==='left'?'Left hand':'Right hand')
        d.style.left='calc('+((n.center-n.width/2)*100/52)+'% + 1px)'
        d.style.width='calc('+(n.width*100/52)+'% - 2px)'
        roll.append(d);blocks.set(n,d)
      }
      // Use the tempo map for both endpoints so tempo changes never move the strike.
      const start=clock.seconds(Math.max(n.start,remaining>0?beat:from()))
      const box=blockBox({...n,start,end:clock.seconds(n.end)},seconds,clock.seconds(to()),height,lookAhead*speed)
      d.style.height=box.height+'px'
      d.style.bottom=box.bottom+'px'
      d.classList.toggle('striking',!remaining&&n.start<=beat)
      const width=n.width*whiteWidth-2
      const sharp=keys[n.midi-21].dark
      const label=box.height<16||width<(sharp?16:10)?'':
        width>=(sharp?27:22)?pitch:pitch.slice(0,-1)
      if(d.textContent!==label)d.textContent=label
    }
    blocks.forEach((d,n)=>{if(!keep.has(n)){d.remove();blocks.delete(n)}})
  }
  function update(id:string,text:string){
    if(el(id).textContent!==text)el(id).textContent=text
  }
  function draw(){
    if(!playing&&!dirty){frame=requestAnimationFrame(draw);return}
    dirty=false
    if(playing){
      const seconds=base+(audio.now()-time)*speed
      const end=clock.seconds(to())
      const next=position(seconds,clock.seconds(from()),end,loop)
      remaining=Math.max(0,(clock.seconds(beat)-seconds)/speed)
      if(remaining>0){/* Hold the score cursor while the initial notes descend. */}
      else if(!loop&&seconds>=end){beat=to();pause()}
      else{
        beat=clock.beat(next)
        if(seconds>=end){off();base=next;time=audio.now()}
      }
    }
    const live:ToneEvent[]=remaining>0||beat>=to()?[]:active(score.events,beat,hand)
    voices.forEach((stop,n)=>{if(!live.includes(n)){stop();voices.delete(n)}})
    if(playing)for(const n of live)if(!voices.has(n))voices.set(n,audio.sound(n.midi,tone))
    const colors=new Map<number,string>()
    for(const n of live){
      const prev=colors.get(n.midi)
      colors.set(n.midi,prev&&prev!==n.hand?'both':n.hand)
    }
    buttons.forEach((b,i)=>{
      const color=colors.get(i+21)||''
      if(b.dataset.active!==color){
        b.dataset.active=color
        const k=keys[i]
        b.textContent=color?(k.dark?b.title.slice(0,-1):b.title):k.midi%12===0?b.title:''
      }
    })
    for(const side of ['left','right']){
      const pitches=[...colors.keys()].filter(m=>colors.get(m)===side||colors.get(m)==='both').sort((a,b)=>a-b)
      update(side+'-pitches',pitches.length?(side==='left'?'L  ':'R  ')+pitches.map(nameOf).join('  '):'')
    }
    paintRoll()
    const i=current()
    follow(i,beat)
    update('measure','Measure '+(i+1)+' / '+score.bars.length)
    update('countdown',remaining>0?'Starts in '+Math.ceil(remaining)+'s':ready&&lead?lookAhead+'s lead-in':'')
    update('tempo',Math.round(clock.bpm(beat)*speed)+' BPM · '+score.bars[i].meter)
    update('play',playing?'Ⅱ Pause':'▶ Play')
    el('seek').value=String(beat)
    frame=requestAnimationFrame(draw)
  }
  function silence(){pause();held.forEach(stop=>stop());held.clear();buttons.forEach(b=>b.classList.remove('held'))}
  function resize(){if(el('welcome').hidden)fitKeyboard();else paintCover(landscape)}
  window.addEventListener('resize',resize)
  window.addEventListener('blur',silence)
  setAhead(Number(saved('pianoflow.ahead')))
  load(score,false)
  home()
  draw()
  if(!publicBeta&&location.protocol==='http:'&&location.hash==='#import-pdf'){
    history.replaceState(null,'',location.pathname+location.search)
    void review.openPDF()
  }
  return ()=>{loadId++;closeReader?.();review.destroy();cancelAnimationFrame(frame);silence();window.removeEventListener('blur',silence);window.removeEventListener('resize',resize)}
}
