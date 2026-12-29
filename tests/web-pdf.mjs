// Run against the local production build. The PDF argument is a local test fixture.
// Example: node tests/web-pdf.mjs exercise.pdf 2 --scan
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const {chromium}=createRequire(import.meta.url)('playwright')
const [path,number='1',mode]=process.argv.slice(2)
assert.ok(path && /^\d+$/.test(number),'Supply a local piano PDF and a page number')
const origin='http://127.0.0.1:18764'
const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']})
try{
  const page=await browser.newPage()
  const requests=[]
  await page.route('**/*', async route=>{
    const request=route.request()
    const url=new URL(request.url())
    if(url.protocol==='blob:'||url.protocol==='data:')return route.continue()
    requests.push({url,method:request.method()})
    if(url.origin!==origin || request.method()!=='GET')return route.abort()
    return route.continue()
  })
  await page.goto(origin)
  assert.ok(!requests.some(r=>r.url.pathname.startsWith('/reader/')))
  await page.click('#home-pdf')
  const reader=page.frameLocator('iframe')
  const file=reader.locator('#pdf')
  await file.setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('invalid')})
  await reader.getByText('Choose a valid PDF.').waitFor()
  await file.setInputFiles(resolve(path))
  await reader.locator('#preview').waitFor()
  await reader.locator('#page').selectOption(number)
  assert.ok(!requests.some(r=>r.url.pathname.includes('/models/')))
  await reader.locator('#scan').click()
  if(mode==='--scan'){
    await reader.locator('#status').filter({hasText:/is ready|could not|unavailable|timed out|no notes/i}).waitFor({timeout:620000})
    assert.ok(await reader.locator('#open').isVisible(),await reader.locator('#status').textContent())
    await reader.locator('#open').click()
    await page.locator('#review-notes').waitFor()
    assert.match(await page.locator('#message').textContent(),/PDF beta/)
    await page.locator('#play').click()
    await page.locator('#play').filter({hasText:'Pause'}).waitFor()
    console.log('Opened',await page.locator('#to option').count(),'measures and started playback')
    await page.click('#pdf-open')
    await reader.locator('#pick').waitFor()
  }else{
    await reader.locator('#cancel').click()
    await reader.getByText('Scan cancelled.').waitFor()
  }
  await page.keyboard.press('Escape')
  await page.locator('.pdf-reader').waitFor({state:'detached'})
  await page.locator('#file').setInputFiles(fileURLToPath(new URL('../examples/Timing-and-ties.musicxml',import.meta.url)))
  await page.getByText('Timing & ties').waitFor()
  assert.ok(requests.every(({url,method})=>url.origin===origin&&method==='GET'))
  console.log('PASS PDF reader, local requests, dismissal and MusicXML import')
}finally{
  await browser.close()
}
