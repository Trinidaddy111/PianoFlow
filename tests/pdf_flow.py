"""Collect local HTTP responses for Edge replay. Substitute just the OMR engine."""
import base64
import json
import http.client
import os
from pathlib import Path
import socket
import tempfile
import threading
import time
from unittest.mock import patch

import uvicorn
from backend import main, recognition
from tests.test_pdf import blank_pdf


CHECK = """
<script>
(async()=>{
  const get=s=>document.querySelector(s)
  try{
    get('#home-pdf').click()
    for(let i=0;i<100 && get('#pdf-import').hidden;i++)await new Promise(r=>setTimeout(r,50))
    if(get('#pdf-import').hidden)throw Error(get('#review-info').textContent)
    if(!get('#upload-pdf').disabled)throw Error('Empty upload allowed')
    let requests=0
    const originalFetch=window.fetch
    window.fetch=(url,opts)=>{if(url==='/api/recognize')requests++;return originalFetch(url,opts)}
    const bad=new DataTransfer()
    bad.items.add(new File(['bad'],'wrong.txt'))
    get('#pick-pdf').dispatchEvent(new DragEvent('drop',{dataTransfer:bad}))
    if(!get('#upload-pdf').disabled)throw Error('Invalid file accepted')
    const files=new DataTransfer()
    files.items.add(new File([Uint8Array.from(atob(PDF_DATA),x=>x.charCodeAt(0))],'actual-test.pdf',{type:'application/pdf'}))
    get('#pdf-file').files=files.files
    await get('#pdf-file').onchange()
    if(requests||get('#upload-pdf').disabled||get('#pdf-name').textContent!=='actual-test.pdf')throw Error('File selection failed')
    get('#pick-pdf').dispatchEvent(new DragEvent('drop',{dataTransfer:files}))
    if(requests||get('#upload-pdf').disabled)throw Error('Drop failed')
    const pending=get('#upload-pdf').onclick()
    get('#upload-pdf').click()
    if(requests!==1||get('#pdf-progress').hidden)throw Error('Expected one request with progress')
    await pending
    if(get('#review').open||get('h1').textContent!=='Timing & ties')throw Error('Automatic load failed '+get('#review-info').textContent)
    get('#review-notes').click()
    for(let i=0;i<100 && !get('#original img').src.startsWith('blob:');i++)await new Promise(r=>setTimeout(r,50))
    if(!get('#original img').src.startsWith('blob:')||get('#accept').hidden)throw Error('Optional review failed')
    document.body.dataset.test='pass'
  }catch(err){document.body.dataset.test='failed '+err.message}
})()
</script>
"""


def run():
    fixture = (main.PAGE.parents[1]/'examples/Timing-and-ties.musicxml').read_bytes()
    html = main.PAGE.read_text(encoding='utf8')
    script = CHECK.replace('PDF_DATA', json.dumps(base64.b64encode(blank_pdf()).decode()))
    with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock:
        index=Path(tmp)/'index.html'
        index.write_text(html.replace('</body>',script+'</body>'),encoding='utf8')
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
        server=uvicorn.Server(uvicorn.Config(main.app,host='127.0.0.1',port=port,log_level='info'))
        with patch.object(main,'PAGE',index), patch.dict(os.environ,{'AUDIVERIS_PATH':str(index)}), \
             patch.object(recognition,'transcribe',return_value=(fixture,'.musicxml')) as mock:
            thread=threading.Thread(target=server.run,kwargs={'sockets':[sock]},daemon=True)
            thread.start()
            try:
                for _ in range(50):
                    if server.started:
                        break
                    time.sleep(.1)
                responses={}
                base=f'http://127.0.0.1:{port}'
                for url in ['/api/status','/api/page/1','/api/recognize']:
                    conn=http.client.HTTPConnection('127.0.0.1',port,timeout=12)
                    if url=='/api/status':
                        conn.request('GET',url)
                    else:
                        conn.request('POST',url,blank_pdf(),{'Content-Type':'application/pdf','Origin':base,'X-PianoFlow':'1'})
                    res=conn.getresponse()
                    assert res.status==200,res.read()
                    responses[url]=[base64.b64encode(res.read()).decode(),dict(res.getheaders())]
                    conn.close()
                mock.assert_called_once()
                playback="""<script>
                const saved=RESPONSES
                window.fetch=async url=>{
                  const [data,headers]=saved[url]
                  return new Response(Uint8Array.from(atob(data),x=>x.charCodeAt(0)),{headers})
                }
                </script>""".replace('RESPONSES',json.dumps(responses))
                page=Path(__file__).resolve().parents[1]/'frontend/dist/http-replay.html'
                page.parent.mkdir(exist_ok=True)
                page.write_text(html.replace("location.protocol === 'file:'","false").replace('</body>',playback+script+'</body>'),encoding='utf8')
                print('PASS: HTTP upload and Poppler preview with substituted OMR. Run node tests/pdf-browser.mjs to replay.')
            finally:
                server.should_exit=True
                thread.join(3)


if __name__=='__main__':
    run()

