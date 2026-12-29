import {tones} from './audio'
import type {Score} from './timeline'

export const previews=[3,6,8,10]
export const toneMenu=Object.entries(tones).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')
export const wordmark=`<svg viewBox="0 0 36 36" width="34" height="34" aria-hidden="true" fill="none" stroke-linecap="round" stroke-width="6">
  <path stroke="#83cdff" d="M4 15v14M13 6v19"/><path stroke="#ffd076" d="M22 11v19M31 6v14"/></svg>PianoFlow`

export function welcome(local:boolean){
  return `<div id="welcome">
    <div class="brand">${wordmark}</div>
    <div class="intro">
      <div class="eyebrow">Piano practice</div>
      <h2>Play at <em>your</em><br>own pace.</h2>
      <p>See the notes coming, find the keys, and play along with one hand or both.</p>
      <fieldset><legend>How far ahead do you want to see?</legend>
        <div id="times">${previews.map(s=>`<button value="${s}" aria-pressed="false">${s} sec</button>`).join('')}</div>
      </fieldset>
      <div class="sound-row"><label for="home-tone">Piano sound</label><select id="home-tone">${toneMenu}</select>
        <button id="listen" title="Preview a C major chord"><svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8M19 5q7 7 0 14"/></svg>Preview</button>
      </div>
      <button id="start">Start practice <span aria-hidden="true">→</span></button>
      <div class="start-files">Open a score <button id="home-xml">MusicXML</button>${local?'<button id="home-pdf">PDF</button>':''}</div>
      <div id="home-message" role="status"></div>
    </div>
    <div class="hero"><canvas id="landscape" aria-hidden="true"></canvas></div>
  </div>`
}

// Keep only a short piece identifier and a preset name in browser storage.
export function soundKey(score:Score){
  let id=0
  function add(v:number){id=(Math.imul(id,31)+v)|0}
  for(const c of score.title)add(c.charCodeAt(0))
  for(const n of score.events){add(n.midi);add(Math.round(n.start*960));add(Math.round(n.duration*960))}
  return 'pianoflow.tone.'+id
}

// Original, offline artwork. Generate it only when the home screen changes size.
export function paintCover(canvas:HTMLCanvasElement){
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1)
  if(!w||!h)return
  canvas.width=w*dpr;canvas.height=h*dpr
  const g=canvas.getContext('2d')!
  g.scale(dpr,dpr)
  let seed=342
  const random=()=>((seed=seed*16807%2147483647)/2147483647)
  function gradient(y:number,depth:number,...colors:string[]){
    const fill=g.createLinearGradient(0,y,0,y+depth)
    colors.forEach((c,i)=>fill.addColorStop(i/(colors.length-1),c))
    return fill
  }
  function rect(x:number,y:number,width:number,height:number,r:number,fill:string|CanvasGradient){
    g.fillStyle=fill;g.beginPath();g.roundRect(x,y,width,height,r);g.fill()
  }
  g.fillStyle=gradient(0,h,'#0a1020','#192d55','#646b99','#e9a980','#26385d','#080e1b')
  g.fillRect(0,0,w,h)
  const x=w*.66,y=h*.279,r=Math.min(w,h)*.061
  const halo=g.createRadialGradient(x,y,r*.4,x,y,r*5)
  halo.addColorStop(0,'#ffdeaabe');halo.addColorStop(.35,'#fbc69838');halo.addColorStop(1,'#ffdb9900')
  g.fillStyle=halo;g.fillRect(0,0,w,h)
  for(let i=0;i<480;i++){
    g.fillStyle='rgba(236,241,255,'+random()*.8+')'
    const size=random()*1.8
    g.fillRect(random()*w,random()*h*.53,size,size)
  }
  g.fillStyle='#ffedc9'
  g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fill()
  for(let j=0;j<4;j++){
    g.fillStyle=['#6a6783','#454f75','#27385c','#14233f'][j]
    g.beginPath();g.moveTo(0,h)
    let noise=0
    for(let i=0;i<=w+3;i+=3){
      const t=i/w
      noise=noise*.89+(random()-.5)*.011
      const ridge=.043*Math.sin(15*t+5*j)+.016*Math.cos(32*t+j)+.009*Math.sin(60*t)
      g.lineTo(i,h*(.565+j*.053-.31*Math.abs(t-.56)+ridge+noise))
    }
    g.lineTo(w,h);g.fill()
  }
  g.fillStyle='#0c182e'
  for(let i=0;i<w*.52;i++){
    const cx=random()*w,edge=Math.abs(cx/w-.55)
    const base=h*(.82-.38*edge),size=h*(.06+random()*.21)*(edge*1.7+.12)
    for(let k=0;k<9;k++){
      const half=size*(k+1)*.02
      g.beginPath();g.moveTo(cx,base-size+size*k*.1)
      g.lineTo(cx+half,base-size*.69+size*k*.1);g.lineTo(cx-half,base-size*.69+size*k*.1);g.fill()
    }
  }
  g.fillStyle=gradient(h*.54,h*.3,'#0d1a3200','#0b1428','#080e1b');g.fillRect(0,h*.54,w,h*.46)
  const step=w/21,line=.81*h
  for(let i=0;i<21;i++){
    g.fillStyle='#caddff15';g.fillRect(i*step,0,1,line)
    const white=gradient(line,h-line,'#bcc6d6','#e5ebf3','#fafbff')
    rect(i*step,line,step-1,h-line,3,i===6?'#83ccff':i===11||i===14?'#ffd078':white)
  }
  for(let i=0;i<21;i++)if(![2,6].includes(i%7)){
    rect((i+.7)*step,line,.6*step,(h-line)*.61,3,gradient(line,h*.12,'#05070c','#1e2532','#05070c'))
  }
  for(const [i,t,d] of [[6,.67,.14],[8,.53,.09],[10,.37,.119],[8,.23,.07],[6,.1,.086],[11,.63,.18],[14,.63,.18],[16,.51,.066],[15,.4,.064],[17,.29,.067],[18,.13,.11],[15,.02,.06],[12,.48,.086],[10,.06,.085]]){
    const color=i<11?'#83ccff':'#ffd078'
    g.shadowBlur=12;g.shadowColor=color+'55'
    rect((i+.085)*step,h*t,step*.83,h*d,6,gradient(h*t,h*d,color,i<11?'#4396f2':'#e99a35'))
    g.shadowBlur=0
    rect((i+.16)*step,h*t+2,step*.68,1.5,1,'#ffffff88')
  }
}
