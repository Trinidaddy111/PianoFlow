import {keys} from './model.js'
import type {Hand,ToneEvent} from './timeline'

export type RollBlock={
  midi:number,hand:Hand|'both',start:number,end:number,center:number,width:number,attack:boolean
}
const epsilon=1e-7

// Resolve collisions in score time, so a held note keeps its width even when
// its neighbour scrolls on or off screen. Playback still uses the original events.
export function layoutRoll(events:ToneEvent[],hand:Hand|'both'){
  const lanes=keys.map(()=>[] as RollBlock[])
  const changes=keys.map(()=>[] as {at:number,side:Hand,delta:number}[])
  for(const n of events){
    if(hand!=='both'&&hand!==n.hand)continue
    changes[n.midi-21].push({at:n.start,side:n.hand,delta:1},{at:n.start+n.duration,side:n.hand,delta:-1})
  }
  changes.forEach((points,i)=>{
    points.sort((a,b)=>a.at-b.at)
    const counts={left:0,right:0},lane=lanes[i],k=keys[i]
    for(let j=0;j<points.length;){
      const at=points[j].at
      let attack=false
      while(j<points.length&&points[j].at-at<epsilon){
        const p=points[j++]
        counts[p.side]+=p.delta
        if(p.delta>0)attack=true
      }
      if(!points[j]||(!counts.left&&!counts.right))continue
      const side=counts.left?(counts.right?'both':'left'):'right'
      const last=lane[lane.length-1],end=points[j].at
      if(!attack&&last&&last.hand===side&&Math.abs(last.end-at)<epsilon)last.end=end
      else lane.push({midi:k.midi,hand:side,start:at,end,attack,center:k.x+k.w/2,width:k.dark?.75:1})
    }
  })
  // Black keys sit half a white key from their neighbours. Only narrow bars
  // that actually sound together, keeping both centered on the matching keys.
  for(let i=1;i<lanes.length;i++){
    const a=lanes[i-1],b=lanes[i]
    if(!a.length||!b.length||b[0].center-a[0].center>.51)continue
    let x=0,y=0
    while(x<a.length&&y<b.length){
      const l=a[x],r=b[y]
      if(l.start<r.end-epsilon&&r.start<l.end-epsilon)l.width=r.width=.5
      if(l.end<=r.end)x++
      else y++
    }
  }
  return lanes.flat().sort((a,b)=>a.start-b.start)
}

// The gap is taken from the tail, never from the note's attack at the strike line.
export function blockBox(n:RollBlock,beat:number,limit:number,height:number,lookAhead:number){
  const scale=height/lookAhead
  const bottom=Math.max(0,(n.start-beat)*scale)
  const gap=Math.min(3,(n.end-n.start)*scale*.18,(Math.min(n.end,limit)-beat)*scale*.25)
  const top=Math.min(height,(Math.min(n.end,limit)-beat)*scale-gap)
  return {bottom,height:Math.max(0,top-bottom)}
}
