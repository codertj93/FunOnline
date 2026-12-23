import test from 'node:test'
import assert from 'node:assert/strict'
import {selectScenario,scenario,mockSubmission,noFeed} from '../src/data/scenarios.ts'
test('P2 · simulated timeout keeps one local receipt and sends no personal data',()=>{
 const send=mockSubmission()
 selectScenario('offline')
 assert.equal(send(),null)
 selectScenario('timeout')
 assert.equal(send(),null)
 assert.equal(send(),'DEMO-0001')
 assert.equal(send(),'DEMO-0001')
 selectScenario('normal')
 assert.equal(mockSubmission()(),'DEMO-0002')
})
test('S1 · offline remains readable, timed failures recover and cannot override later choices',t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 selectScenario('limited')
 assert.equal(noFeed(scenario()),true)
 t.mock.timers.tick(10000)
 assert.equal(scenario(),'normal')
 selectScenario('loading')
 selectScenario('offline')
 t.mock.timers.tick(6000)
 assert.equal(scenario(),'offline')
 assert.equal(noFeed(scenario()),false)
 selectScenario('normal')
})
