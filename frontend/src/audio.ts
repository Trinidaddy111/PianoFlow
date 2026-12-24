import type {Engine} from './player'
export function synth():Engine {
 let ctx:AudioContext
 return {
   now:()=>ctx?.currentTime??0,
   resume:()=>{ctx??=new AudioContext();return ctx.resume()},
   sound(midi){
     const start=ctx.currentTime, gain=ctx.createGain()
     gain.connect(ctx.destination)
     gain.gain.setValueAtTime(0,start)
     gain.gain.linearRampToValueAtTime(.085,start+.006)
     gain.gain.exponentialRampToValueAtTime(.009,start+2)
     const osc=ctx.createOscillator()
     osc.type='triangle'
     osc.frequency.value=440*2**((midi-69)/12)
     osc.connect(gain);osc.start()
     return ()=>{
       const t=ctx.currentTime
       gain.gain.cancelScheduledValues(t)
       gain.gain.setTargetAtTime(0,t,.012)
       osc.stop(t+.08)
     }
   }
 }
}
