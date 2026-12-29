// SPDX-License-Identifier: AGPL-3.0-only
import {getDocument, GlobalWorkerOptions} from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
GlobalWorkerOptions.workerSrc = pdfWorker

const $ = selector => document.querySelector(selector)
const status = message => { $('#status').textContent = message }
const page = $('#page')
const scan = $('#scan')
const save = $('#save')
const embedded = window.parent !== window
const send = data => window.parent.postMessage(data, location.origin)
if (embedded) window.addEventListener('keydown', event => {
  if (event.key === 'Escape') send({type:'reader-close'})
})
let task, pdf, title, worker, timer, result
let busy = false
function lock(value) {
  busy = value
  $('#pick').disabled = page.disabled = scan.disabled = value
  $('progress').hidden = !value
}
function reset() {
  if (save.href) URL.revokeObjectURL(save.href)
  save.removeAttribute('href')
  result = null
  save.hidden = $('#open').hidden = true
  scan.hidden = false
}
async function render(canvas, maxWidth) {
  const sheet = await pdf.getPage(Number(page.value))
  const {width, height} = sheet.getViewport({scale:1})
  const scale = Math.min(maxWidth/width, 4096/height, Math.sqrt(8500000/(width*height)))
  const viewport = sheet.getViewport({scale})
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext('2d')
  await sheet.render({canvasContext:ctx, viewport, background:'white'}).promise
  return ctx
}
async function preview() {
  reset()
  lock(true)
  $('#preview').hidden = true
  status('Opening page…')
  try {
    await render($('canvas'), 1100)
    $('#preview').hidden = false
    if (embedded) send({type:'reader-preview', visible:true})
    $('#preview').scrollTop = 0
    status('')
    lock(false)
  } catch {
    lock(false)
    scan.disabled = true
    status('Could not display this page. Try a different page or PDF.')
  }
}
page.onchange = preview
async function choose(file) {
  if (!file || busy) return
  reset()
  lock(true)
  $('#preview').hidden = page.parentElement.hidden = true
  if (embedded) send({type:'reader-preview', visible:false})
  $('#filename').textContent = file.name
  status('Opening PDF…')
  try {
    await task?.destroy()
    pdf = task = undefined
    if (!/\.pdf$/i.test(file.name) || !file.size || file.size > 15*1024*1024)
      throw Error('Choose a nonempty PDF up to 15 MB.')
    const data = new Uint8Array(await file.arrayBuffer())
    if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-'))
      throw Error('Choose a valid PDF.')
    task = getDocument({data, isEvalSupported:false, maxImageSize:25000000})
    pdf = await task.promise
    if (pdf.numPages > 100) throw Error('Choose a shorter PDF with up to 100 pages.')
    title = file.name.slice(0,-4)
    page.replaceChildren(...Array.from({length:pdf.numPages}, (_,i) => new Option(i+1,i+1)))
    page.parentElement.hidden = false
    await preview()
  } catch (err) {
    lock(false)
    scan.disabled = true
    status(err.name === 'PasswordException' ? 'Choose a PDF without a password.' :
      err.message.startsWith('Choose ') ? err.message : 'Could not open this PDF. Try another file.')
  }
}
$('#pick').onclick = () => $('#pdf').click()
$('#pdf').onchange = event => {
  choose(event.target.files[0])
  event.target.value = ''
}
window.ondragover = event => event.preventDefault()
window.ondrop = event => {
  event.preventDefault()
  choose(event.dataTransfer.files[0])
}

function stop(message) {
  clearTimeout(timer)
  clearInterval(clock)
  worker?.terminate()
  worker = undefined
  lock(false)
  $('#cancel').hidden = true
  scan.hidden = false
  status(message)
}
let clock
function showProgress(message) {
  if (/segnet/i.test(message)) return 'Finding the notes and staff lines…'
  if (/transformer/i.test(message)) return 'Reading pitches and rhythms…'
  if (/CLAHE|cropping|resizing/i.test(message)) return 'Preparing the page…'
  if (/stem|symbol|noise|staffs/i.test(message)) return 'Checking the printed symbols…'
  return message
}
$('#cancel').onclick = () => stop('Scan cancelled.')
scan.onclick = async () => {
  lock(true)
  status('Preparing page ' + page.value + '…')
  try {
    const canvas = document.createElement('canvas')
    const ctx = await render(canvas, 2450)
    const {width,height} = canvas
    const pixels = ctx.getImageData(0,0,width,height).data.buffer
    canvas.width = 0
    const start = Date.now()
    let stage = 'Loading the reader…'
    const tick = () => {
      const elapsed = Math.floor((Date.now()-start)/1000)
      status(stage + ' · ' + Math.floor(elapsed/60) + ':' + String(elapsed%60).padStart(2,'0'))
    }
    tick()
    clock = setInterval(tick, 1000)
    scan.hidden = true
    $('#cancel').hidden = false
    worker = new Worker(new URL('./worker.js', import.meta.url), {type:'module'})
    timer = setTimeout(() => stop('Scan timed out. Try a simpler page or MusicXML.'), 600000)
    worker.onerror = () => stop('Reader unavailable. Check your connection and try a current desktop browser.')
    worker.onmessage = ({data}) => {
      if (data.error) return stop(data.error)
      if (data.message) {
        stage = showProgress(data.message)
        return tick()
      }
      if (!data.xml) return stop('No notes found. Try another page.')
      stop('Page ' + page.value + ' is ready. Check the notes and timing against the original before practising.')
      result = new File([data.xml], title + ' - page ' + page.value + '.musicxml', {type:'application/vnd.recordare.musicxml+xml'})
      save.href = URL.createObjectURL(result)
      save.download = result.name
      save.hidden = false
      scan.hidden = true
      $('#open').hidden = !embedded
    }
    worker.postMessage({pixels, width, height}, [pixels])
  } catch {
    stop('Could not prepare this page. Try a smaller PDF or MusicXML.')
  }
}
$('#open').onclick = () => send({type:'reader-score',file:result})
window.addEventListener('pagehide', () => {
  worker?.terminate()
  task?.destroy()
  reset()
})
