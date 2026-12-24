import test from 'node:test'
import assert from 'node:assert/strict'
import {keys,nameOf,notes,active,position} from '../frontend/src/model.js'
test('88 keys and 52 whites',()=>{
 assert.equal(keys.length,88)
 assert.equal(keys.filter(k=>!k.dark).length,52)
 assert.deepEqual([0,39,87].map(i=>nameOf(keys[i].midi)),['A0','C4','C8'])
})
test('simultaneous hands and isolation',()=>{
 assert.equal(active(notes,0,'both').length,5)
 assert.equal(active(notes,0,'left').length,2)
 assert.equal(active(notes,0,'right').length,3)
})
test('rests and triplets',()=>{
 assert.equal(active(notes,3.9,'both').length,0)
 assert.equal(active(notes,12+4/3,'both').length,5)
})
test('seek and wrap with overshoot',()=>{
 assert.equal(position(0,4,8,false),4)
 assert.equal(position(8.25,4,8,true),4.25)
 assert.equal(position(9,4,8,false),8)
})
