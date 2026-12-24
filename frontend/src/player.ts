import {layoutRoll,blockBox,type RollBlock} from './roll'
import {keys,nameOf,notes,active,position} from './model.js'
import {indexAt,tempoClock,type Score,type ToneEvent,type Hand} from './timeline'
import {readMusic} from './importer'
import {scoreStrip} from './notation'
import {reviewPanel} from './review'

export interface Engine {
  now():number
  resume():Promise<unknown>
  sound(midi:number):()=>void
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

export function mount(root:HTMLElement,audio:Engine,publicBeta=false){
  root.innerHTML=`
  <header><strong><i>▥</i> Piano<span>Flow</span></strong>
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
        <div><b id="measure"></b><span id="tempo"></span></div>
        <div><label>Range <select id="from" aria-label="First measure"></select> – <select id="to" aria-label="Last measure"></select></label>
        <button id="single">One bar</button><button id="all">All bars</button></div>
      </section>
      <div id="sheet" aria-label="Sheet music"></div>
      <input type="range" id="seek" aria-label="Playback position" min="0" step="any" value="0">
      <section class="controls">
        <div><button id="prev" title="Previous measure">❮</button><button id="restart" title="Restart">↺</button>
          <button id="play">▶ Play</button><button id="stop" title="Stop">■</button><button id="next" title="Next measure">❯</button></div>
        <div><button id="loop" aria-pressed="false">↻ Loop</button>
          <select id="speed" aria-label="Playback speed"><option>0.5×</option><option>0.75×</option><option selected>1×</option><option>1.25×</option></select></div>
      </section>
    </article>
    <article class="instrument"><div id="scroll"><div id="stage"><div id="roll"></div><div id="keyboard"></div></div></div></article>
    <section class="footer">
      <div class="view-options">
        <label><input type="checkbox" id="labels" checked> Key labels</label>
        <select id="fit" aria-label="Keyboard view"><option value="piece">Fit piece</option><option value="full">88 keys</option></select>
        <select id="ahead" aria-label="Falling note spacing"><option value="4">4 beats</option><option value="2">2 beats · Wider spacing</option></select>
      </div>
      <div id="sounding" aria-label="Current pitches"><span id="left-pitches"></span><span id="right-pitches"></span></div>
      <span id="status"></span>
    </section>
  </main>`
  const el=(id:string)=>root.querySelector<HTMLInputElement>('#'+id)!
  if(publicBeta){
    el('pdf-open').remove()
    el('import').classList.add('primary-import')
    root.querySelector('strong')!.insertAdjacentHTML('afterend','<small class="beta">WEB BETA</small>')
  }
  let score=exercise(),clock=tempoClock(score.tempos)
  let beat=0,base=0,time=0,speed=1,playing=false,loop=false,first=0,last=0,frame=0
  let hand:Hand|'both'='both'
  let follow:(index:number,beat:number)=>void
  let pending=0,loadId=0,swapped=false,dirty=true
  const voices=new Map<ToneEvent,()=>void>(),held=new Map<number,()=>void>()
  const blocks=new Map<RollBlock,HTMLElement>()
  let rollNotes:RollBlock[]=[],lookAhead=4
  const from=()=>score.bars[first].start,to=()=>score.bars[last].end
  const current=()=>Math.min(last,indexAt(score.bars,beat,b=>b.start))
  function off(){voices.forEach(stop=>stop());voices.clear()}
  function anchor(value:number){
    dirty=true
    beat=value
    base=clock.seconds(value)
    time=audio.now()
    off()
  }
  function range(a:number,b:number){
    first=a;last=b
    el('from').value=String(a);el('to').value=String(b)
    el('seek').min=String(from());el('seek').max=String(to())
    anchor(from())
  }
  function jump(i:number){
    if(i<0||i>=score.bars.length)return
    if(i<first||i>last){
      if(first===last)range(i,i)
      else range(0,score.bars.length-1)
    }
    anchor(score.bars[i].start)
  }
  function pause(){pending++;playing=false;dirty=true;off()}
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
  function load(next:Score,imported:boolean,file?:File){
    pause()
    originalPDF=file
    el('review-notes').hidden=!imported
    score=next;clock=tempoClock(score.tempos)
    hand='both';swapped=false
    root.querySelector('h1')!.textContent=score.title
    el('message').textContent=score.notice||(publicBeta&&!imported
      ?'Press Play to try the drill, or open a MusicXML file on this device. PDF recognition is available in the desktop version.'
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
    fitKeyboard()
  }
  const review=reviewPanel(root,(next,file,index)=>{
    load(next,true,file)
    jump(index)
  })
  if(!publicBeta)el('pdf-open').onclick=()=>{pause();loadId++;void review.openPDF()}
  el('review-notes').onclick=()=>{pause();loadId++;review.openEditor(score,originalPDF,current())}
  el('import').onclick=()=>el('file').click()
  el('file').onchange=async()=>{
    const file=el('file').files?.[0]
    if(!file)return
    const id=++loadId
    el('file').value='';pause()
    el('message').classList.remove('intro')
    el('message').textContent='Reading score locally…'
    try{
      const next=await readMusic(file)
      if(id===loadId)load(next,true)
    }catch(error){
      if(id===loadId)el('message').textContent=error instanceof Error?error.message:'Could not read the score.'
    }
  }
  el('demo').onclick=()=>{loadId++;load(exercise(),false)}
  el('from').onchange=()=>range(+el('from').value,Math.max(+el('from').value,last))
  el('to').onchange=()=>range(Math.min(first,+el('to').value),+el('to').value)
  el('single').onclick=()=>range(current(),current())
  el('all').onclick=()=>range(0,score.bars.length-1)
  el('prev').onclick=()=>jump(current()-1)
  el('next').onclick=()=>jump(current()+1)
  el('restart').onclick=()=>anchor(from())
  el('stop').onclick=()=>{pause();anchor(from())}
  el('play').onclick=async()=>{
    if(playing)return pause()
    const id=++pending
    try{
      await audio.resume()
      if(id===pending){anchor(beat>=to()?from():beat);playing=true}
    }catch{el('message').textContent='Enable audio in your browser and try again.'}
  }
  el('loop').onclick=()=>{
    loop=!loop
    el('loop').classList.toggle('on',loop)
    el('loop').setAttribute('aria-pressed',String(loop))
  }
  el('speed').onchange=()=>{anchor(beat);speed=parseFloat(el('speed').value)}
  el('seek').oninput=()=>anchor(Math.max(from(),Math.min(to(),+el('seek').value)))
  root.querySelectorAll<HTMLButtonElement>('[data-hand]').forEach(b=>{
    b.onclick=()=>{hand=b.dataset.hand as Hand|'both';off();selectHand()}
  })
  el('labels').onchange=()=>el('keyboard').classList.toggle('hide',!el('labels').checked)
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
  el('ahead').onchange=()=>{
    lookAhead=+el('ahead').value
    el('roll').style.setProperty('--beat-height',100/lookAhead+'%')
    dirty=true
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
      held.set(e.pointerId,audio.sound(k.midi))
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
    const until=Math.min(to(),beat+lookAhead)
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
      const box=blockBox(n,beat,to(),height,lookAhead)
      d.style.height=box.height+'px'
      d.style.bottom=box.bottom+'px'
      d.classList.toggle('striking',n.start<=beat)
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
      if(!loop&&seconds>=end){beat=to();pause()}
      else{
        beat=clock.beat(next)
        if(seconds>=end){off();base=next;time=audio.now()}
      }
    }
    const live:ToneEvent[]=beat>=to()?[]:active(score.events,beat,hand)
    voices.forEach((stop,n)=>{if(!live.includes(n)){stop();voices.delete(n)}})
    if(playing)for(const n of live)if(!voices.has(n))voices.set(n,audio.sound(n.midi))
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
    update('tempo',Math.round(clock.bpm(beat)*speed)+' BPM · '+score.bars[i].meter)
    update('play',playing?'Ⅱ Pause':'▶ Play')
    el('seek').value=String(beat)
    frame=requestAnimationFrame(draw)
  }
  function silence(){pause();held.forEach(stop=>stop());held.clear();buttons.forEach(b=>b.classList.remove('held'))}
  function resize(){fitKeyboard()}
  window.addEventListener('resize',resize)
  window.addEventListener('blur',silence)
  load(score,false)
  draw()
  if(!publicBeta&&location.protocol==='http:'&&location.hash==='#import-pdf'){
    history.replaceState(null,'',location.pathname+location.search)
    void review.openPDF()
  }
  return ()=>{loadId++;review.destroy();cancelAnimationFrame(frame);silence();window.removeEventListener('blur',silence);window.removeEventListener('resize',resize)}
}
