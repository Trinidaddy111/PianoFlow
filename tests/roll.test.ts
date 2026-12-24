import test from 'node:test'
import assert from 'node:assert/strict'
import {layoutRoll,blockBox} from '../frontend/src/roll.ts'
import type {ToneEvent} from '../frontend/src/timeline.ts'
function note(midi:number,start=0,duration=1,hand:'left'|'right'='right'):ToneEvent{
  return {midi,start,duration,hand}
}

test('adjacent white and black keys have independent, centred bars',()=>{
  const bars=layoutRoll([note(60),note(61),note(62)],'both')
  assert.deepEqual(bars.map(n=>n.width),[.5,.5,.5])
  for(let i=1;i<bars.length;i++){
    const a=bars[i-1],b=bars[i]
    assert.ok(a.center+a.width/2<=b.center-b.width/2)
  }
  assert.equal(layoutRoll([note(60),note(61,1)],'both')[0].width,1)
})
test('shared pitch retains both hand colours without stacking bars',()=>{
  const notes=[note(60,0,3),note(60,1,1,'left')]
  const bars=layoutRoll(notes,'both')
  assert.deepEqual(bars.map(b=>[b.start,b.end,b.hand]),[[0,1,'right'],[1,2,'both'],[2,3,'right']])
  assert.equal(layoutRoll(notes,'right')[0].end,3)
  assert.equal(layoutRoll(notes,'left')[0].start,1)
  assert.equal(notes[0].duration,3)
})
test('duplicate voices coalesce, repeated attacks leave a gap at every spacing',()=>{
  const bars=layoutRoll([note(60),note(60),note(60,1)],'both')
  assert.equal(bars.length,2)
  for(const ahead of [2,4]){
    const a=blockBox(bars[0],0,4,200,ahead),b=blockBox(bars[1],0,4,200,ahead)
    assert.equal(a.bottom,0)
    assert.ok(a.height<b.bottom)
    assert.equal(blockBox(bars[1],1,4,200,ahead).bottom,0)
  }
})
test('repeated voices preserve sustained tails and range clipping',()=>{
  const bars=layoutRoll([note(60,0,4),note(60,1,.5)],'both')
  assert.deepEqual(bars.map(n=>[n.start,n.end]),[[0,1],[1,4]])
  assert.ok(blockBox(bars[1],1,2,200,2).height<=100)
})
