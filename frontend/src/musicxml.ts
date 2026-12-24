import {combineTies,type Score,type Mark,type Bar,type Tempo} from './timeline'

function childrenOf(parent:Element,name:string){
  return Array.from(parent.children).filter(e=>e.localName===name)
}
function child(parent:Element|undefined,name:string){
  return parent&&Array.from(parent.children).find(e=>e.localName===name)
}
function value(parent:Element|undefined,name:string){
  return child(parent,name)?.textContent?.trim()||''
}
function numeric(raw:string,description:string,min=0,max=1e8){
  const n=Number(raw)
  if(!raw.trim()||!Number.isFinite(n)||n<min||n>max)throw Error('Invalid '+description+'. Check the MusicXML export.')
  return n
}
export function xmlRoot(xml:string){
  if(/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml))throw Error('XML entity declarations are unsupported.')
  const doc=new DOMParser().parseFromString(xml.replace(/<!DOCTYPE[^>]*>/i,''),'application/xml')
  if(doc.getElementsByTagName('parsererror').length)throw Error('The XML is malformed. Export the score again as MusicXML.')
  return doc.documentElement
}
const units:Record<string,number>={breve:8,whole:4,half:2,quarter:1,eighth:.5,'16th':.25,'32nd':.125,'64th':.0625,'128th':.03125}
function unitLength(name:string){
  return Object.hasOwn(units,name)?units[name]:0
}
function tempoIn(el:Element){
  const raw=(el.localName==='sound'?el:child(el,'sound'))?.getAttribute('tempo')
  if(raw&&Number(raw)!==0)return numeric(raw,'tempo',1,1000)
  const met=child(child(el,'direction-type'),'metronome')
  if(!met)return
  const unit=unitLength(value(met,'beat-unit')),rate=value(met,'per-minute')
  if(unit&&Number(rate)>0)return numeric(rate,'tempo',1,1000)*unit*(child(met,'beat-unit-dot')?1.5:1)
}
type PartialBar={length:number,meter:string,nominal:number,marks:Mark[],tempos:Tempo[]}

export function parseScore(xml:string,filename='Imported score'):Score{
  const root=xmlRoot(xml)
  if(root.localName!=='score-partwise')throw Error('Choose a partwise MusicXML piano score (.musicxml, .xml or .mxl).')
  const parts=childrenOf(root,'part')
  if(!parts.length||parts.length>2)throw Error('Export the piano alone, as one part or two separate hand parts.')
  const warnings=new Set<string>()
  let count=0
  const all=parts.map((part,partIndex)=>{
    let divisions=0,beats=4,denominator=4
    const measures=childrenOf(part,'measure')
    if(!measures.length||measures.length>2000)throw Error('Choose a score with 1 to 2,000 measures.')
    const label=Array.from(root.getElementsByTagNameNS('*','score-part')).find(e=>e.id===part.id)
    const partName=value(label,'part-name')
    const lower=/\b(left|lh|bass)\b/i.test(partName)||(!/\b(right|rh|treble)\b/i.test(partName)&&partIndex===1)
    let bassOnly=false,staves=1
    return measures.map((measure,index):PartialBar=>{
      let cursor=0,extent=0,last=-1
      const marks:Mark[]=[],tempos:Tempo[]=[]
      const duration=(el:Element)=>{
        if(!divisions)throw Error('Missing timing divisions in measure '+(index+1)+'.')
        return numeric(value(el,'duration'),'duration in measure '+(index+1),.000001)/divisions
      }
      for(const el of Array.from(measure.children)){
        const tag=el.localName
        if(tag==='attributes'){
          if(child(el,'divisions'))divisions=numeric(value(el,'divisions'),'divisions',1)
          if(child(el,'staves'))staves=numeric(value(el,'staves'),'staff count',1,2)
          if(child(el,'clef'))bassOnly=value(child(el,'clef'),'sign')==='F'
          const time=child(el,'time')
          if(time){
            if(childrenOf(time,'beats').length!==1)throw Error('Unsupported meter in measure '+(index+1)+'.')
            beats=value(time,'beats').split('+').reduce((sum,b)=>sum+numeric(b,'meter',1,128),0)
            denominator=numeric(value(time,'beat-type'),'beat type',1,128)
          }
          if(child(el,'transpose'))throw Error('Please export the piano in concert pitch.')
        }else if(tag==='backup'||tag==='forward'){
          cursor+=(tag==='backup'?-1:1)*duration(el)
          if(cursor< -1e-6)throw Error('Invalid voice timing in measure '+(index+1)+'.')
          cursor=Math.max(0,cursor);extent=Math.max(extent,cursor);last=-1
        }else if(tag==='sound'||tag==='direction'){
          const bpm=tempoIn(el)
          if(bpm){
            const offset=numeric(value(el,'offset')||'0','tempo offset',-1e8)/(divisions||1)
            tempos.push({at:Math.max(0,cursor+offset),bpm})
          }
        }else if(tag==='barline'&&child(el,'repeat')){
          warnings.add('Repeats play once in written order.')
        }else if(tag==='note'){
          if(child(el,'grace')){warnings.add('Grace notes omitted.');continue}
          if(++count>30000)throw Error('Please export a shorter section (up to 30,000 notes and rests).')
          const length=duration(el),chord=!!child(el,'chord')
          if(!chord)last=cursor
          if(last<0)throw Error('Chord missing its first note in measure '+(index+1)+'.')
          if(!chord)cursor+=length
          extent=Math.max(extent,last+length)
          const staffNo=numeric(value(el,'staff')||'1','staff',1,2)
          const staff=staffNo===2||(staves===1&&(lower||(parts.length===1&&bassOnly)))?2:1
          const voice=partIndex+'/'+staffNo+'/'+(value(el,'voice')||'1')
          const mod=child(el,'time-modification'),dots=childrenOf(el,'dot').length
          const tuplet=mod?numeric(value(mod,'actual-notes'),'tuplet',1,128):0
          const factor=mod?numeric(value(mod,'normal-notes'),'tuplet',1,128)/tuplet:1
          const unit=unitLength(value(el,'type'))||length/(2-2**-dots)/factor
          const mark:Mark={at:last,length,staff,hand:staff===2?'left':'right',voice,dots,tuplet,unit}
          if(!child(el,'rest')){
            const pitch=child(el,'pitch'),letter=value(pitch,'step'),octave=numeric(value(pitch,'octave'),'octave',0,9)
            const step='CDEFGAB'.indexOf(letter),alter=numeric(value(pitch,'alter')||'0','accidental',-2,2)
            if(letter.length!==1||step<0||!Number.isInteger(alter)||!Number.isInteger(octave))throw Error('Unsupported pitch in measure '+(index+1)+'.')
            mark.pitch=12*(octave+1)+[0,2,4,5,7,9,11][step]+alter
            if(mark.pitch<21||mark.pitch>108)throw Error('Measure '+(index+1)+' has a pitch outside A0–C8.')
            mark.step=7*octave+step
            mark.alter=alter
            const ties=[...childrenOf(el,'tie'),...Array.from(el.getElementsByTagNameNS('*','tied'))].map(t=>t.getAttribute('type'))
            mark.tieStart=ties.includes('start')||ties.includes('continue')
            mark.tieStop=ties.includes('stop')||ties.includes('continue')
          }
          marks.push(mark)
        }
      }
      const nominal=beats*4/denominator
      if(extent>1024)throw Error('Invalid measure length in measure '+(index+1)+'.')
      return {length:extent||nominal,meter:beats+'/'+denominator,nominal,marks,tempos}
    })
  })
  if(all.some(part=>part.length!==all[0].length))throw Error('The piano parts have different measure counts.')
  const tempos:Tempo[]=[]
  let start=0
  const bars=all[0].map((base,i):Bar=>{
    const slices=all.map(part=>part[i])
    const length=Math.max(...slices.map(s=>s.length))
    if(i&&i<all[0].length-1&&Math.abs(length-base.nominal)>1e-6)warnings.add('Uneven measures use their written durations.')
    for(const slice of slices)for(const t of slice.tempos)tempos.push({at:start+Math.min(length,t.at),bpm:t.bpm})
    const marks=slices.flatMap(s=>s.marks).sort((a,b)=>a.at-b.at)
    const bar={start,end:start+length,meter:base.meter,marks}
    start=bar.end
    return bar
  })
  const {events,incomplete}=combineTies(bars)
  if(!events.length)throw Error('This score has no playable piano notes.')
  if(incomplete)warnings.add('Some ties did not match. Check the sustained notes.')
  if(!tempos.some(t=>t.at===0))warnings.add('No opening tempo. Starting at 80 BPM.')
  const title=value(child(root,'work'),'work-title')||value(root,'movement-title')||filename
  return {title:title.slice(0,120),bars,events,tempos,notice:[...warnings].join(' ')}
}
