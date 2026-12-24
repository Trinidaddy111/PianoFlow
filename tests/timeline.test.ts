import test from 'node:test'
import assert from 'node:assert/strict'
import {tempoClock,indexAt,combineTies} from '../frontend/src/timeline.ts'
import {active} from '../frontend/src/model.js'

test('tempo changes preserve position between seconds and beats',()=>{
  const clock=tempoClock([{at:0,bpm:60},{at:1,bpm:120},{at:4,bpm:90}])
  assert.equal(clock.seconds(4),2.5)
  assert.equal(clock.bpm(4),90)
  for(const t of [0,1/3,1,2,3.9,4,5.5])assert.ok(Math.abs(t-clock.beat(clock.seconds(t)))<1e-8)
})
test('pickup and variable measures select their exact boundary',()=>{
  const bars=[0,.5,3.5,5.5]
  assert.deepEqual([0,.49,.5,3.49,3.5,5.5].map(b=>indexAt(bars,b,x=>x)),[0,0,1,1,2,3])
})
test('tied notes sustain through seeking without merging a unison in another hand',()=>{
  const head={at:0,pitch:60,unit:1,length:1,voice:'1',staff:1,hand:'right' as const,dots:0,tuplet:0}
  const {events,incomplete}=combineTies([
    {start:0,end:1,meter:'1/4',marks:[{...head,tieStart:true}]},
    {start:1,end:2,meter:'1/4',marks:[{...head,tieStop:true},{...head,voice:'2',hand:'left'}]}
  ])
  assert.equal(incomplete,false)
  assert.equal(events.length,2)
  assert.equal(events[0].duration,2)
  assert.equal(active(events,1.5,'both').length,2)
  assert.equal(active(events,1.5,'left').length,1)
  assert.equal(active(events,2,'both').length,0)
})
