// SPDX-License-Identifier: AGPL-3.0-only
import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import {Pipeline} from './dist/homr/pipeline'
import {loadOpenCV, describeError} from './dist/homr/opencv'
import {fetchModelFromZip, getModelUrls, MODEL_NAMES} from './dist/homr/model_cache'

ort.env.wasm.numThreads = 1
ort.env.wasm.proxy = false
ort.env.wasm.wasmPaths = {wasm:new URL(wasm, self.location.href).href}
const progress = message => self.postMessage({message})
self.onmessage = async ({data:{pixels, width, height}}) => {
  let phase = 'download'
  try {
    const urls = getModelUrls()
    const weights = []
    for (const kind of ['segnet', 'encoder', 'decoder']) {
      const name = MODEL_NAMES[kind]
      const label = 'Loading model ' + (weights.length + 1) + ' of 3'
      progress(label)
      let last = -1
      weights.push(await fetchModelFromZip(name, urls[kind], name, loaded => {
        const mb = Math.floor(loaded / 1000000)
        if (mb !== last) progress(label + ' · ' + mb + ' MB')
        last = mb
      }))
    }
    phase = 'startup'
    progress('Starting the reader on this device…')
    await loadOpenCV()
    const reader = new Pipeline()
    await reader.loadModels(...weights)
    weights.length = 0
    phase = 'recognition'
    const xml = await reader.processImage(new Uint8Array(pixels), width, height, {onProgress:progress})
    if (!xml.includes('<pitch>')) throw Error('No pitched notes')
    self.postMessage({xml})
  } catch (error) {
    console.error(phase, describeError(error))
    self.postMessage({error:{
      download:'Could not load the reader. Check your connection and allow browser storage, then try again.',
      startup:'The reader could not start. Try a recent desktop browser with other tabs closed.',
      recognition:'Could not read the notes. Try a clearer page of printed piano music or open a MusicXML file.'
    }[phase]})
  }
}
