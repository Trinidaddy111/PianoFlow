// Standalone PDF to MusicXML converter. SPDX-License-Identifier: AGPL-3.0-only
import {build} from 'vite'
import {createHash} from 'node:crypto'
import {mkdir, readFile, writeFile, copyFile, appendFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {unzipSync, zipSync} from 'fflate'

const root = fileURLToPath(new URL('.', import.meta.url))
const cache = resolve(root, '../dist/reader-cache')
const out = resolve(root, '../dist/app/reader')
const commit = '6ccbbd6f0c97fb28795547093c38102d311d0f21'
const release = 'https://github.com/liebharc/homr/releases/download/onnx_checkpoints/'
const models = {
  'segnet_308-3296ccd40960f90ca6ab9c035cca945675d30a0f.zip': '1d4277354a8397a6830ef1279232e6d989c2d254b7451525e53ff3d3754b1f70',
  'encoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903.zip': '9d9bc44da68c1180c85173d739edb2d703d90c0dbbdfadc9ebf6636685a5489b',
  'decoder_pytorch_model_396-f6feedb42ff90087d898b0941a55d040fa6b2903.zip': '0a2f023e1ecf41f5f969f2ed4ef80c050ce29a4996c6655056cf36c6104677e8'
}

await mkdir(cache, {recursive:true})
async function asset(name, url, digest) {
  const path = resolve(cache, name)
  const valid = bytes => createHash('sha256').update(bytes).digest('hex') === digest
  const cached = await readFile(path).catch(() => null)
  if (cached && valid(cached)) return cached
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      console.log('Fetching', name)
      const response = await fetch(url, {signal:AbortSignal.timeout(120000)})
      if (!response.ok) throw Error(name + ' HTTP ' + response.status)
      const data = new Uint8Array(await response.arrayBuffer())
      if (!valid(data)) throw Error('Unexpected checksum for ' + name)
      await writeFile(path, data)
      return data
    } catch (err) {
      if (attempt === 3) throw err
      await new Promise(done => setTimeout(done, 2000 * attempt))
    }
  }
}

const archive = await asset('reader.zip', 'https://codeload.github.com/pllopis/pdf2music/zip/' + commit,
  '7be5f496ad8bb8a3cb44cda49c9f4ab3b49139721cab9f96d420cf98572bf912')
const source = {}
const prefix = 'pdf2music-' + commit + '/webapp/src/homr/'
await mkdir(resolve(root, 'dist/homr'), {recursive:true})
for (const [path, data] of Object.entries(unzipSync(archive))) {
  if (!path.startsWith(prefix)) continue
  const file = path.slice(prefix.length)
  if (!/^[\w-]+\.ts$/.test(file) || file === 'midi_convert.ts') continue
  const dest = 'dist/homr/' + file
  source[dest] = data
  await writeFile(resolve(root, dest), data)
}
await build({
  root, base:'/reader/', configFile:false, publicDir:false, envDir:false,
  resolve:{alias:[{find:/^onnxruntime-web$/, replacement:'onnxruntime-web/wasm'}]},
  define:{'import.meta.env.VITE_MODEL_BASE_URL':JSON.stringify('/reader/models/')},
  worker:{format:'es'},
  build:{
    target:'esnext', outDir:out, emptyOutDir:true, license:{fileName:'licenses.md'}, reportCompressedSize:false,
    // Some Windows static servers deliver .mjs as plain text, which breaks PDF.js.
    rolldownOptions:{output:{assetFileNames:asset =>
      asset.names[0]?.endsWith('.mjs') ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]'}}
  }
})
await mkdir(resolve(out, 'models'), {recursive:true})
for (const [name, hash] of Object.entries(models)) {
  await asset(name, release + name, hash)
  await copyFile(resolve(cache, name), resolve(out, 'models', name))
}
// Vite's main bundle report does not cover the separately compiled worker.
for (const name of ['@techstark/opencv-js','fflate','delaunator','robust-predicates','onnxruntime-web']) {
  const path = name === 'onnxruntime-web' ? 'ONNX-LICENSE.txt' : 'node_modules/' + name + '/LICENSE'
  const license = await readFile(resolve(root,path),'utf8')
  await appendFile(resolve(out,'licenses.md'), '\n\n## ' + name + '\n\n' + license)
}
for (const file of ['index.html','main.js','style.css','worker.js','build.mjs','package.json','package-lock.json','LICENSE.txt','ONNX-LICENSE.txt','README.md']) {
  source[file] = await readFile(resolve(root, file))
}
await writeFile(resolve(out,'source.zip'), zipSync(source))
await copyFile(resolve(root,'LICENSE.txt'), resolve(out,'LICENSE.txt'))
