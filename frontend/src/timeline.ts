export type Hand='left'|'right'
export type ToneEvent={midi:number,hand:Hand,start:number,duration:number}
export type Mark={
  at:number,length:number,hand:Hand,voice:string,staff:number,
  pitch?:number,step?:number,alter?:number,dots:number,unit:number,
  tuplet:number,tieStart?:boolean,tieStop?:boolean
}
export type Bar={start:number,end:number,meter:string,marks:Mark[]}
export type Tempo={at:number,bpm:number}
export type Score={title:string,bars:Bar[],events:ToneEvent[],tempos:Tempo[],notice:string}

export function indexAt<T>(items:T[],value:number,point:(item:T)=>number){
  let low=0,high=items.length
  while(low<high){
    const mid=(low+high)>>>1
    if(point(items[mid])<=value+1e-9)low=mid+1
    else high=mid
  }
  return Math.max(0,low-1)
}

// A segment starts at the same instant in beat space and in clock seconds.
export function tempoClock(changes:Tempo[]){
  const unique=new Map<number,number>([[0,80]])
  for(const change of changes)unique.set(change.at,change.bpm)
  const segments=[...unique].sort((a,b)=>a[0]-b[0]).map(([at,bpm])=>({at,bpm,seconds:0}))
  for(let i=1;i<segments.length;i++){
    const prev=segments[i-1]
    segments[i].seconds=prev.seconds+(segments[i].at-prev.at)*60/prev.bpm
  }
  const atBeat=(beat:number)=>segments[indexAt(segments,beat,s=>s.at)]
  return {
    bpm:(beat:number)=>atBeat(beat).bpm,
    seconds(beat:number){
      const s=atBeat(beat)
      return s.seconds+(beat-s.at)*60/s.bpm
    },
    beat(seconds:number){
      const s=segments[indexAt(segments,seconds,t=>t.seconds)]
      return s.at+(seconds-s.seconds)*s.bpm/60
    }
  }
}

// Retain each printed notehead, but sustain a tied sound across bar lines.
export function combineTies(bars:Bar[]){
  const open=new Map<string,ToneEvent>(),events:ToneEvent[]=[]
  const sounds=new Map<Mark,ToneEvent>()
  let incomplete=false
  for(const bar of bars)for(const m of bar.marks){
    if(m.pitch===undefined)continue
    const key=m.voice+'/'+m.pitch
    const prior=open.get(key),start=bar.start+m.at
    let event:ToneEvent
    if(m.tieStop&&prior&&Math.abs(prior.start+prior.duration-start)<1e-6){
      prior.duration+=m.length
      event=prior
    }else{
      if(m.tieStop||prior)incomplete=true
      event={start,duration:m.length,hand:m.hand,midi:m.pitch}
      events.push(event)
    }
    sounds.set(m,event)
    if(m.tieStart)open.set(key,event)
    else open.delete(key)
  }
  return {events:events.sort((a,b)=>a.start-b.start),incomplete:incomplete||open.size>0,sounds}
}
