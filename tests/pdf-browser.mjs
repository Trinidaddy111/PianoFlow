import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const work=fileURLToPath(new URL('../frontend/dist/',import.meta.url))
const file=new URL('../frontend/dist/http-replay.html',import.meta.url)
const result=spawnSync(process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new','--disable-crash-reporter','--disable-gpu','--disable-background-networking','--no-first-run',
   '--user-data-dir='+resolve(work,'browser-check/profile'),'--window-size=1280,760','--virtual-time-budget=4000','--dump-dom',file.href],
  {timeout:40000,encoding:'utf8',windowsHide:true})
const verdict=result.stdout?.match(/<body data-test="([^"]+)"/)?.[1]
console.log(verdict||result.error||result.stdout?.match(/<p id="review-info"[^>]*>(.*?)<\/p>/)?.[1]||result.stderr?.slice(-250))
assert.equal(verdict,'pass')
