import type {Engine} from './player'

export const tones={
  warm:'Warm grand',felt:'Soft felt',bright:'Bright piano',electric:'Electric piano',classic:'Classic synth'
}
export type Tone=keyof typeof tones

// Short-lived upper partials give the initial hammer sound. The two slightly
// detuned strings beneath them ring out for longer, especially on bass keys.
const voices={
  warm:{attack:.005,hammer:.43,decay:1.44,detune:2.2},
  felt:{attack:.014,hammer:.10,decay:1.05,detune:1.4},
  bright:{attack:.003,hammer:.82,decay:1.75,detune:3.6}
}

export function synth():Engine {
  let ctx:AudioContext,output:DynamicsCompressorNode,body:PeriodicWave,hammer:PeriodicWave
  function init(){
    ctx=new AudioContext({latencyHint:'interactive'})
    output=ctx.createDynamicsCompressor()
    output.threshold.value=-13
    output.ratio.value=5
    output.attack.value=.003
    output.release.value=.18
    output.connect(ctx.destination)
    const wave=(amps:number[])=>ctx.createPeriodicWave(new Float32Array(amps.length),new Float32Array(amps))
    body=wave([0,1,.38,.15,.043,.018])
    hammer=wave([0,0,.65,.55,.33,.1,.19,.07,.04,.032,.026,.02,.012])
  }
  return {
    now:()=>ctx?.currentTime??0,
    resume(){if(!ctx)init();return ctx.resume()},
    sound(midi,tone='warm'){
      const start=ctx.currentTime,f=440*2**((midi-69)/12)
      const gate=ctx.createGain(),sources:OscillatorNode[]=[]
      gate.connect(output)
      function layer(level:number,attack:number,decay:number){
        const osc=ctx.createOscillator(),env=ctx.createGain()
        osc.frequency.value=f
        env.gain.setValueAtTime(0,start)
        env.gain.linearRampToValueAtTime(level,start+attack)
        env.gain.setTargetAtTime(0,start+attack,decay)
        osc.connect(env).connect(gate)
        sources.push(osc)
        return osc
      }
      if(tone==='classic'){
        // Preserve the original triangle voice and envelope.
        const osc=ctx.createOscillator()
        gate.disconnect()
        gate.connect(ctx.destination)
        gate.gain.setValueAtTime(0,start)
        gate.gain.linearRampToValueAtTime(.085,start+.006)
        gate.gain.exponentialRampToValueAtTime(.009,start+2)
        osc.type='triangle'
        osc.frequency.value=f
        osc.connect(gate)
        sources.push(osc)
      }else if(tone==='electric'){
        const carrier=layer(.11,.004,2.1)
        const mod=ctx.createOscillator(),depth=ctx.createGain()
        mod.frequency.value=f*2.001
        depth.gain.setValueAtTime(f*1.3,start)
        depth.gain.setTargetAtTime(0,start,.19)
        mod.connect(depth).connect(carrier.frequency)
        sources.push(mod)
      }else{
        const p=voices[tone],decay=p.decay*Math.min(2,(260/f)**.4)
        const direct=layer(.097,p.attack,decay),second=layer(.043,p.attack,decay*.78)
        direct.setPeriodicWave(body)
        second.setPeriodicWave(body)
        second.detune.value=p.detune
        const strike=layer(.14*p.hammer,.002,decay*.16)
        strike.setPeriodicWave(hammer)
        strike.detune.value=-1.2
      }
      for(const source of sources)source.start(start)
      let stopped=false
      return ()=>{
        if(stopped)return
        stopped=true
        const t=ctx.currentTime,release=tone==='classic'?.012:tone==='felt'?.03:.055
        if(typeof gate.gain.cancelAndHoldAtTime==='function')gate.gain.cancelAndHoldAtTime(t)
        else{
          const level=gate.gain.value
          gate.gain.cancelScheduledValues(t)
          gate.gain.setValueAtTime(level,t)
        }
        gate.gain.setTargetAtTime(0,t,release)
        for(const source of sources)source.stop(t+release*7)
      }
    }
  }
}
