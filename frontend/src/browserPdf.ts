// The converter owns its own worker and file picker. Receive only the selected MusicXML file.
export function openReader(receive:(file:File)=>void){
  const dialog=document.createElement('dialog')
  dialog.className='pdf-reader'
  dialog.setAttribute('aria-label','Import PDF')
  const frame=document.createElement('iframe')
  frame.title='PDF to MusicXML'
  frame.src='/reader/index.html'
  const exit=document.createElement('button')
  exit.textContent='✕'
  exit.setAttribute('aria-label','Close PDF reader')
  function close(){
    window.removeEventListener('message',onMessage)
    dialog.close()
    dialog.remove()
  }
  function onMessage(event:MessageEvent){
    if(event.origin!==location.origin||event.source!==frame.contentWindow)return
    if(event.data?.type==='reader-close')return close()
    if(event.data?.type==='reader-preview')dialog.classList.toggle('has-page',event.data.visible===true)
    if(event.data?.type==='reader-score'&&event.data.file instanceof File){
      close()
      receive(event.data.file)
    }
  }
  exit.onclick=close
  dialog.oncancel=close
  window.addEventListener('message',onMessage)
  dialog.append(exit,frame)
  document.body.append(dialog)
  dialog.showModal()
  return close
}
