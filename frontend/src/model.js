export const black = m => [1,3,6,8,10].includes(m%12)
export const nameOf = m => 'C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ')[m%12]+(Math.floor(m/12)-1)
let white=0
export const keys=Array.from({length:88},(_,i)=>{
  const midi=i+21, dark=black(midi)
  return {midi,dark,x:dark?white-.31:white++,w:dark?.62:1}
})
// Repeat one basic triad drill at different subdivisions.
export const notes=[4,2,1,4/3].flatMap((step,bar)=>
  Array.from({length:Math.round(4/step)},(_,i)=>
    [48,55,60,64,67].map(midi=>({
      midi,hand:midi<60?'left':'right', start:bar*4+i*step,duration:step*.78
    }))).flat())
export function position(beat,from,to,loop){
  if(beat<to)return Math.max(from,beat)
  return loop?from+(beat-from)%(to-from):to
}
export function active(list,beat,hand){
  return list.filter(n=>(hand==='both'||hand===n.hand)&&n.start<=beat&&beat<n.start+n.duration)
}
