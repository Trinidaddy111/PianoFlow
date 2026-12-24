import {keys,nameOf} from './model.js'
import {readMusic} from './importer'
import {scoreStrip} from './notation'
import {combineTies,type Score,type Mark} from './timeline'

export function correctNote(score:Score,mark:Mark,pitch:number,hand:'left'|'right'){
  const {sounds}=combineTies(score.bars)
  const target=sounds.get(mark)
  if(!target||!Number.isInteger(pitch)||pitch<21||pitch>108)throw Error('Select a piano note.')
  // An edit to a tied continuation also updates the attack in the earlier bar.
  for(const [m,event] of sounds){
    if(event!==target)continue
    if(m.pitch!==pitch){
      m.pitch=pitch
      m.step=(Math.floor(pitch/12)-1)*7+'CDEFGAB'.indexOf(nameOf(pitch)[0])
      m.alter=Number(keys[pitch-21].dark)
    }
    m.hand=hand
  }
  score.events=combineTies(score.bars).events
}

async function sendPDF(file:File,path:string,signal:AbortSignal){
  const result=await fetch(path,{method:'POST',headers:{'Content-Type':'application/pdf','X-PianoFlow':'1'},body:file,signal})
  if(!result.ok){
    const detail=await result.json().catch(()=>null)
    throw Error(detail?.detail||'The local PDF service could not process this file.')
  }
  return result
}

export function reviewPanel(root:HTMLElement,apply:(score:Score,source:File|undefined,index:number)=>void){
  const panel=document.createElement('dialog')
  panel.id='review'
  panel.setAttribute('aria-labelledby','review-title')
  panel.innerHTML=`
    <section><div><small>PIANOFLOW · LOCAL IMPORT</small><h2 id="review-title">Import PDF</h2></div>
    <button id="dismiss" aria-label="Close">✕</button></section>
    <p id="review-info" role="status"></p>
    <div id="pdf-import" hidden>
      <button id="pick-pdf" type="button" aria-describedby="pdf-hint">
        <svg width="36" height="36" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21V4M9 11l7-7 7 7M5 19v6a3 3 0 0 0 3 3h16a3 3 0 0 0 3-3v-6"/></svg>
        <span id="pdf-name">Drop a PDF here</span>
        <span id="pdf-hint">Up to 24 pages · 15 MiB maximum</span>
        <span id="pdf-browse">Choose PDF</span>
      </button>
      <progress id="pdf-progress" aria-label="Recognizing sheet music" hidden></progress>
    </div>
    <div class="review-grid">
      <div id="original" hidden>
        <section><b>Original PDF</b><label>Page <select id="source-page"></select></label></section>
        <div class="page-image"><img alt="Selected sheet music page"><span id="page-error" role="status"></span></div>
      </div>
      <div id="correction" hidden>
        <section><b>Practice score</b><label>Measure <select id="review-bar"></select></label></section>
        <div id="review-staff"></div>
        <div class="note-list"><table><thead><tr><th>Position ♩</th><th>Note</th><th>Hand</th></tr></thead><tbody></tbody></table></div>
        <p>Position counts quarter notes from the start of this measure. Tied notes change together.</p>
      </div>
    </div>
    <section class="review-actions"><button id="cancel-review">Cancel</button>
    <a id="server-link" href="http://127.0.0.1:8765/#import-pdf" target="_blank" rel="noopener noreferrer" hidden>Open local PianoFlow ↗</a>
    <button id="upload-pdf" hidden disabled>Upload &amp; import</button>
    <button id="pair" hidden>Pair with MusicXML</button>
    <button id="accept" hidden>Apply &amp; practise</button></section>
    <input id="pdf-file" type="file" accept="application/pdf,.pdf" hidden>
    <input id="paired-file" type="file" accept=".xml,.musicxml,.mxl" hidden>`
  root.append(panel)
  const get=(id:string)=>panel.querySelector<HTMLInputElement>('#'+id)!
  const info=get('review-info'),img=panel.querySelector('img')!
  let draft:Score|undefined,source:File|undefined,request=new AbortController(),imageURL='',pageId=0
  let tools={audiveris:false,pdfinfo:false,pdftoppm:false}
  function clearImage(){
    if(imageURL)URL.revokeObjectURL(imageURL)
    imageURL='';img.removeAttribute('src');img.hidden=true
  }
  function reset(){
    request.abort();pageId++;clearImage()
    draft=undefined;source=undefined
    panel.querySelector('tbody')!.replaceChildren()
    get('review-staff').replaceChildren()
    for(const id of ['accept','pair','pdf-import','upload-pdf','pdf-progress','correction','original','server-link'])get(id).hidden=true
    get('pick-pdf').classList.remove('dragging')
    get('pick-pdf').disabled=false
    get('upload-pdf').disabled=true
    get('pdf-name').textContent='Drop a PDF here'
    get('pdf-hint').textContent='Up to 24 pages · 15 MiB maximum'
    get('pdf-browse').textContent='Choose PDF'
    panel.classList.remove('wide')
    info.textContent=''
  }
  function close(){reset();panel.close()}
  get('dismiss').onclick=close
  get('cancel-review').onclick=close
  panel.oncancel=e=>{e.preventDefault();close()}
  function start(title:string){
    reset();request=new AbortController()
    get('review-title').textContent=title
    panel.showModal()
  }
  function fail(err:unknown){
    info.textContent=err instanceof Error?err.message:'Could not read the score.'
  }
  function drawBar(){
    if(!draft)return
    const i=Number(get('review-bar').value),bar=draft.bars[i]
    const follow=scoreStrip(get('review-staff'),[bar],()=>{})
    follow(0,bar.start)
    const label=get('review-staff').querySelector('text')
    if(label)label.textContent=String(i+1)
  }
  function drawRows(){
    if(!draft)return
    drawBar()
    const bar=draft.bars[+get('review-bar').value]
    const body=panel.querySelector('tbody')!
    body.replaceChildren()
    let rowIndex=0
    for(const m of bar.marks){
      if(m.pitch===undefined)continue
      const row=body.insertRow()
      row.insertCell().textContent=String(+m.at.toFixed(3))+(m.tieStop||m.tieStart?' · tie':'')
      const pitch=document.createElement('select'),side=document.createElement('select')
      pitch.setAttribute('aria-label','Pitch '+(++rowIndex))
      side.setAttribute('aria-label','Hand '+rowIndex)
      for(const k of keys)pitch.add(new Option(nameOf(k.midi),String(k.midi)))
      side.add(new Option('Left','left'));side.add(new Option('Right','right'))
      side.value=m.hand;pitch.value=String(m.pitch)
      side.dataset.side=m.hand
      row.insertCell().append(pitch);row.insertCell().append(side)
      pitch.onchange=side.onchange=()=>{
        if(!draft)return
        correctNote(draft,m,+pitch.value,side.value==='left'?'left':'right')
        side.dataset.side=m.hand
        if(m.tieStart||m.tieStop)drawRows()
        else drawBar()
      }
    }
    if(!rowIndex)body.insertRow().insertCell().textContent='Rest'
  }
  function edit(score:Score,index:number){
    draft=structuredClone(score)
    get('review-title').textContent='Review notes'
    panel.classList.add('wide')
    get('correction').hidden=get('accept').hidden=false
    get('pair').hidden=get('pdf-import').hidden=get('upload-pdf').hidden=true
    info.textContent=(source?'Check the pitches and hands against your PDF. ':'Changes stay in this session. ')+draft.notice
    get('review-bar').innerHTML=draft.bars.map((_,i)=>`<option value="${i}">${i+1}</option>`).join('')
    get('review-bar').value=String(index)
    drawRows()
  }
  get('review-bar').onchange=drawRows
  get('accept').onclick=()=>{
    if(!draft)return
    const next=draft,file=source,i=+get('review-bar').value
    close();apply(next,file,i)
  }
  async function preview(page:number){
    if(!source)return
    const id=++pageId,signal=request.signal
    get('original').hidden=false
    panel.classList.add('wide')
    clearImage()
    get('page-error').textContent='Rendering page…'
    get('source-page').disabled=true
    try{
      const result=await sendPDF(source,'/api/page/'+page,signal)
      const blob=await result.blob()
      if(signal.aborted||id!==pageId)return
      const count=Number(result.headers.get('X-Page-Count'))
      get('source-page').innerHTML=Array.from({length:count},(_,i)=>`<option>${i+1}</option>`).join('')
      get('source-page').value=String(page)
      imageURL=URL.createObjectURL(blob)
      img.src=imageURL;img.hidden=false
      get('page-error').textContent=''
    }catch(err){
      if(!signal.aborted&&pageId===id)get('page-error').textContent=err instanceof Error?err.message:'Preview unavailable.'
    }finally{if(id===pageId)get('source-page').disabled=false}
  }
  get('source-page').onchange=()=>void preview(+get('source-page').value)
  get('pick-pdf').onclick=()=>get('pdf-file').click()
  get('pair').onclick=()=>get('paired-file').click()
  get('paired-file').onchange=async()=>{
    const file=get('paired-file').files?.[0],signal=request.signal
    get('paired-file').value=''
    if(!file)return
    try{
      const score=await readMusic(file)
      if(!signal.aborted){
        edit(score,0)
        if(source&&tools.pdftoppm)void preview(1)
      }
    }catch(error){if(!signal.aborted)fail(error)}
  }
  const picker=get('pick-pdf'),upload=get('upload-pdf')
  function selectPDF(files:FileList|null){
    if(picker.disabled||!files?.length)return
    const file=files[0]
    reset();request=new AbortController()
    get('pdf-import').hidden=false
    upload.hidden=!tools.audiveris
    upload.textContent='Upload & import'
    if(files.length!==1){
      info.textContent='Select one piano score at a time.'
      return
    }
    if(!/\.pdf$/i.test(file.name)||!file.size||file.size>15*1024*1024){
      info.textContent='Choose a nonempty .pdf up to 15 MiB.'
      return
    }
    source=file
    get('pdf-name').textContent=file.name
    get('pdf-hint').textContent=file.size<1048576?Math.ceil(file.size/1024)+' KiB':(file.size/1048576).toFixed(1)+' MiB'
    get('pdf-browse').textContent='Change PDF'
    info.textContent=tools.audiveris?'Ready to import. The score will open in the player when recognition finishes.':'Choose the matching MusicXML file to review it alongside this PDF.'
    get('pair').hidden=tools.audiveris
    upload.disabled=!tools.audiveris
    if(tools.audiveris)upload.focus()
  }
  get('pdf-file').onchange=()=>{
    selectPDF(get('pdf-file').files)
    get('pdf-file').value=''
  }
  picker.ondragover=e=>{e.preventDefault();if(!picker.disabled)picker.classList.add('dragging')}
  picker.ondragleave=()=>picker.classList.remove('dragging')
  picker.ondrop=e=>{
    e.preventDefault();picker.classList.remove('dragging')
    selectPDF(e.dataTransfer?.files||null)
  }
  upload.onclick=async()=>{
    if(!source||upload.disabled)return
    const file=source,signal=request.signal
    picker.disabled=upload.disabled=true
    get('pair').hidden=true
    get('pdf-progress').hidden=false
    upload.textContent='Importing…'
    get('pdf-browse').textContent='Processing locally'
    info.textContent='Checking the PDF on your computer…'
    try{
      info.textContent='Recognizing the printed score with Audiveris. This can take up to four minutes…'
      const result=await sendPDF(file,'/api/recognize',signal)
      const data=await result.blob()
      const ext=result.headers.get('X-Score-Extension')||'.mxl'
      const score=await readMusic(new File([data],file.name.slice(0,-4)+ext))
      if(signal.aborted)return
      close()
      apply(score,file,0)
    }catch(error){
      if(signal.aborted)return
      fail(error)
      get('pair').hidden=false
      picker.disabled=upload.disabled=false
      get('pdf-progress').hidden=true
      upload.textContent='Retry import'
      get('pdf-browse').textContent='Change PDF'
    }
  }
  return {
    async openPDF(){
      start('Import PDF')
      const signal=request.signal
      if(location.protocol==='file:'){
        info.textContent='This is the offline player. For PDF recognition, run SetupPDF.cmd once and StartPianoFlow.cmd in your PianoFlow folder. Keep its terminal open. If the server is already running, use the link below.'
        get('server-link').hidden=false
        return
      }
      info.textContent='Checking local PDF tools…'
      try{
        const result=await fetch('/api/status',{signal})
        if(!result.ok)throw Error()
        const status=await result.json()
        if(signal.aborted)return
        tools=status
        if(!tools.pdfinfo){info.textContent='Run SetupPDF.cmd to install Poppler, then restart PianoFlow.';return}
        get('pdf-import').hidden=false
        upload.hidden=!tools.audiveris
        upload.textContent='Upload & import'
        info.textContent=tools.audiveris?'Select a printed piano score, up to 24 pages and 15 MiB. Recognition runs on this computer.':'Audiveris is missing. Run SetupPDF.cmd to enable automatic recognition. You can preview a PDF and pair it with MusicXML now.'
      }catch{if(!signal.aborted)info.textContent='Start the local server with StartPianoFlow.cmd and use the tab it opens.'}
    },
    openEditor(score:Score,file:File|undefined,index:number){
      start('Review notes');source=file
      if(file)void preview(1)
      edit(score,index)
    },
    destroy(){close();panel.remove()}
  }
}
