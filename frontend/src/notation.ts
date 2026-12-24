import type {Bar,Mark} from './timeline'

// The SVG uses a fixed grand staff, with one diatonic step per half space.
// Only internal numbers and fixed symbols are interpolated into SVG.
const ink='#233046'
function line(x:number,y:number,x2:number,y2:number,width=1){
  return `<path d="M${x} ${y} L${x2} ${y2}" stroke="currentColor" stroke-width="${width}"/>`
}
function stave(width:number){
  return [38,110].map(top=>[0,8,16,24,32].map(y=>line(0,top+y,width,top+y,.8)).join('')).join('')
}
function clefs(){
  return `<svg viewBox="0 0 46 176" aria-hidden="true">${stave(46)}
    <path d="M5 38V142" stroke="currentColor" stroke-width="2"/>
    <g fill="none" stroke="currentColor" stroke-linecap="round">
    <path d="M24 69 C9 58 36 46 36 62 C36 79 10 76 13 58 C14 45 36 41 26 23 C15 33 29 56 29 81 C29 92 16 89 20 83" stroke-width="2"/>
    <path d="M14 56 Q16 51 23 45 T28 28 M21 66 C16 57 34 51 35 63" stroke-width="3"/>
    <path d="M14 119 C13 108 29 107 29 118 Q30 130 14 137" stroke-width="2"/>
    <path d="M26 113 Q33 122 21 132" stroke-width="3"/></g>
    <g fill="currentColor"><circle cx="20" cy="84" r="3"/><circle cx="17" cy="119" r="3.6"/><circle cx="35" cy="114" r="1.7"/><circle cx="35" cy="122" r="1.7"/></g></svg>`
}
function octaveShift(m:Mark){
  // Fold extreme ledger lines into the staff and print the octave direction.
  const raw=m.staff===1?70+(30-m.step!)*4:142+(18-m.step!)*4
  const middle=m.staff===1?54:126
  return Math.sign(middle-raw)*Math.ceil(Math.max(0,Math.abs(raw-middle)-32)/28)
}
const yOf=(m:Mark)=>(m.staff===1?70+(30-m.step!)*4:142+(18-m.step!)*4)+28*octaveShift(m)
function restShape(x:number,y:number,unit:number){
  if(unit>=1.99)return `<rect x="${x-5}" y="${y-(unit>=3.99?8:4)}" width="10" height="4"/>`
  if(unit>=.99)return `<path transform="translate(${x} ${y})" d="M-4 -13 L4 -5 L0 1 L5 7 Q-4 4 1 13 Q-9 4 1 4 L-4 -1 L0 -7Z"/>`
  return line(x+4,y-7,x-2,y+11,1.5)+Array.from({length:Math.min(5,Math.round(-Math.log2(unit)))},(_,i)=>
    `<circle cx="${x-2-i*2}" cy="${y-6+i*5}" r="2.5"/>`+line(x-2-i*2,y-5+i*5,x+4-i*2,y-7+i*5,1.4)).join('')
}
function groupShape(marks:Mark[],x:number,next:number,accidentals:Map<number,number>){
  const first=marks[0],middle=first.staff===1?54:126
  const color=first.hand==='left'?'#2369cf':'#108143'
  let svg=''
  const notes=marks.filter(m=>m.pitch!==undefined).sort((a,b)=>yOf(a)-yOf(b))
  if(!notes.length){
    svg+=restShape(x,middle,first.unit)
    if(first.dots)svg+=`<circle cx="${x+10}" cy="${middle-4}" r="1.5"/>`
    return '<g fill="currentColor">'+svg+'</g>'
  }
  const top=yOf(notes[0]),bottom=yOf(notes[notes.length-1])
  const up=(top+bottom)/2>=middle,dir=up?-1:1
  const stem=x-dir*4.5,tip=(up?top:bottom)+dir*25
  if(first.unit<3.99){
    svg+=line(stem,up?bottom:top,stem,tip,1.35)
    for(let f=0;f<Math.min(5,Math.round(-Math.log2(first.unit)));f++)
      svg+=`<path d="M${stem} ${tip-dir*f*5} q13 ${-dir*8} 6 ${-dir*17} q3 ${dir*8} -6 ${dir*11}Z"/>`
  }
  let shifted=false,previous=-100,accLane=0
  for(const m of notes){
    const y=yOf(m)
    shifted=y-previous===4&&!shifted;previous=y
    const cx=x+(shifted?-dir*9:0)
    const shift=octaveShift(m)
    if(shift){
      const label=(7*Math.abs(shift)+1)+(shift>0?'va':'vb')
      svg+=`<text x="${cx}" y="${shift>0?middle-37:middle+43}" font-size="10" text-anchor="middle">${label}</text>`
    }
    for(let j=24;j<=Math.abs(y-middle);j+=8){
      const ly=middle+Math.sign(y-middle)*j
      svg+=line(cx-8,ly,cx+8,ly,1)
    }
    if((accidentals.get(m.step!)||0)!==m.alter){
      const sign=['𝄫','♭','♮','♯','𝄪'][m.alter!+2]
      svg+=`<text x="${x-17-8*accLane++}" y="${y+6}" font-size="18">${sign}</text>`
      accidentals.set(m.step!,m.alter!)
    }
    svg+=`<ellipse transform="translate(${cx} ${y}) rotate(-18)" rx="${m.unit>=3.99?6:4.7}" ry="3.35" stroke="currentColor" stroke-width="1.45" fill="${m.unit>=1.99?'#fff':'currentColor'}"/>`
    for(let d=0;d<Math.min(m.dots,3);d++)svg+=`<circle cx="${cx+9+d*4}" cy="${y-(y%8===6?4:0)}" r="1.5"/>`
    if(m.tieStart)svg+=`<path d="M${cx+4} ${y-dir*5} Q${(cx+next)/2} ${y-dir*14} ${next-3} ${y-dir*5}" fill="none" stroke="currentColor" stroke-width="1.4"/>`
    if(m.tieStop&&m.at===0)svg+=`<path d="M1 ${y-dir*5} Q${cx/2} ${y-dir*14} ${cx-4} ${y-dir*5}" fill="none" stroke="currentColor"/>`
  }
  if(first.tuplet)svg+=`<text x="${x}" y="${up?Math.min(top-29,middle-21):Math.max(bottom+35,middle+27)}" font-size="11" text-anchor="middle">${first.tuplet}</text>`
  return `<g data-side="${first.hand}" color="${color}" fill="currentColor">${svg}</g>`
}

export function scoreStrip(host:HTMLElement,bars:Bar[],jump:(index:number)=>void){
  host.innerHTML='<div class="clefs">'+clefs()+'</div><div class="paper"></div>'
  const paper=host.querySelector<HTMLElement>('.paper')!
  const cellWidth=paper.clientWidth*176/Math.max(1,host.clientHeight)/Math.min(4,bars.length)
  const measures=bars.map((bar,index)=>{
    const button=document.createElement('button')
    button.type='button'
    button.setAttribute('aria-label','Select measure '+(index+1)+', '+bar.meter)
    button.onclick=()=>jump(index)
    const groups=new Map<string,Mark[]>(),acc=[new Map<number,number>(),new Map<number,number>()]
    let smallest=bar.end-bar.start,last=0
    for(const m of bar.marks){
      const id=m.at.toFixed(6)+'/'+m.voice+'/'+m.staff+'/'+m.hand
      if(!groups.has(id))groups.set(id,[])
      groups.get(id)!.push(m)
      if(m.at-last>1e-5)smallest=Math.min(smallest,m.at-last)
      last=m.at
    }
    const showMeter=!index||bar.meter!==bars[index-1].meter
    const indent=showMeter?53:32,span=bar.end-bar.start
    const width=Math.max(200,Math.floor(cellWidth*.94),Math.min(3000,Math.ceil(span/smallest*33)+indent+16))
    const xAt=(beat:number)=>indent+(width-indent-8)*beat/span
    const [num,den]=bar.meter.split('/').map(Number)
    let svg=stave(width)+line(width-1,38,width-1,142,1.4)
    if(showMeter)for(const y of [54,126])svg+=`<g text-anchor="middle" font-family="Georgia" font-size="19" font-weight="bold"><text x="14" y="${y-1}">${num}</text><text x="14" y="${y+14}">${den}</text></g>`
    for(const group of groups.values()){
      const m=group[0]
      svg+=groupShape(group,xAt(m.at),xAt(m.at+m.length),acc[m.staff-1])
    }
    button.style.minWidth=width/176*1.02+'em'
    button.innerHTML=`<svg viewBox="0 0 ${width} 176" preserveAspectRatio="none" aria-hidden="true" color="${ink}"><text x="8" y="15" font-size="12" font-weight="bold" fill="#596979">${index+1}</text>${svg}<rect class="cursor" x="0" y="21" width="2" height="138" fill="#139672"/></svg>`
    paper.append(button)
    return {button,cursor:button.querySelector('rect.cursor')!,xAt,width}
  })
  let previous=-1
  return (index:number,beat:number)=>{
    const {button,cursor,xAt,width}=measures[index]
    const x=xAt(beat-bars[index].start)
    cursor.setAttribute('x',String(x))
    const left=button.offsetLeft,px=left+x/width*button.offsetWidth
    if(index!==previous){
      measures[previous]?.button.removeAttribute('aria-current')
      button.setAttribute('aria-current','true')
      if(left<paper.scrollLeft||left+button.offsetWidth>paper.scrollLeft+paper.clientWidth)paper.scrollLeft=left
      previous=index
    }
    if(button.offsetWidth>paper.clientWidth&&(px<paper.scrollLeft||px>paper.scrollLeft+paper.clientWidth-8))paper.scrollLeft=px-30
  }
}
