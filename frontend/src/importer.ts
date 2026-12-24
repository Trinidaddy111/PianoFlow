import {parseScore,xmlRoot} from './musicxml'

const maxBytes=8*1024*1024
const utf8=new TextDecoder('utf-8',{fatal:true})

// MusicXML archives carry a manifest naming the score. Read only those two
// entries in memory, with a hard cap on decompressed output.
async function archiveScore(data:ArrayBuffer){
  const view=new DataView(data)
  const u16=(n:number)=>view.getUint16(n,true),u32=(n:number)=>view.getUint32(n,true)
  let end=data.byteLength-22
  while(end>=Math.max(0,data.byteLength-65557)&&u32(end)!==0x06054b50)end--
  if(end<0||u32(end)!==0x06054b50||u16(end+10)>1000)throw Error('Unsupported MXL archive.')
  const entries=new Map<string,number>()
  let offset=u32(end+16)
  for(let i=0;i<u16(end+10);i++){
    if(u32(offset)!==0x02014b50)throw Error('Broken MXL directory.')
    const size=u16(offset+28)
    entries.set(utf8.decode(new Uint8Array(data,offset+46,size)),offset)
    offset+=46+size+u16(offset+30)+u16(offset+32)
  }
  async function readEntry(path:string,limit:number){
    const p=entries.get(path)
    if(p===undefined)throw Error('Missing MusicXML file in archive.')
    const method=u16(p+10),length=u32(p+24),local=u32(p+42)
    if(length>limit||u16(p+8)&1||![0,8].includes(method)||u32(local)!==0x04034b50)throw Error('Unsupported MXL entry.')
    const start=local+30+u16(local+26)+u16(local+28)
    const bytes=new Uint8Array(data,start,u32(p+20))
    if(method===0&&bytes.length===length)return utf8.decode(bytes)
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
    const result=new Uint8Array(length)
    let pos=0
    while(true){
      const chunk=await reader.read()
      if(chunk.done)break
      if(pos+chunk.value.length>length){await reader.cancel();throw Error('Invalid decompressed size.')}
      result.set(chunk.value,pos);pos+=chunk.value.length
    }
    if(pos!==length)throw Error('Truncated MXL file.')
    return utf8.decode(result)
  }
  const manifest=xmlRoot(await readEntry('META-INF/container.xml',65536))
  const path=manifest.getElementsByTagNameNS('*','rootfile')[0]?.getAttribute('full-path')
  if(!path)throw Error('No root score in MXL.')
  return readEntry(path,maxBytes)
}

export async function readMusic(file:File){
  if(!/\.(musicxml|xml|mxl)$/i.test(file.name))throw Error('Choose .musicxml, .xml or .mxl. PDF recognition is not available yet.')
  if(!file.size||file.size>maxBytes)throw Error('Choose a nonempty file up to 8 MB.')
  let xml:string
  try{
    const data=await file.arrayBuffer()
    xml=/\.mxl$/i.test(file.name)?await archiveScore(data):utf8.decode(data)
  }catch{
    throw Error('Cannot open this file. Try exporting uncompressed MusicXML in UTF-8 (up to 8 MB).')
  }
  return parseScore(xml,file.name.replace(/\.[^.]*$/,''))
}
