import {test} from 'node:test'
import assert from 'node:assert/strict'
import {clues,glance,story} from '../field/clues.js'
import {Session,parseCard} from '../src/memory.js'
test('a stranger can introduce themselves one utterance at a time',()=>{
 const a=clues(["I'm Hana."])
 assert.deepEqual(a,['Hana'])
 assert.deepEqual(clues(["I'm Hana.","I design jewelry at Forma."]),['Hana','Jewelry designer at Forma'])
 assert.deepEqual(clues(['저는 이하나입니다.','포르마에서 주얼리를 디자인해요.']),['이하나','포르마에서 주얼리를 디자인해요.'])
 assert.deepEqual(clues(["I'm excited about the fair.","I met Hana yesterday."]),[])
 assert.deepEqual(clues(['Hana is my colleague.','I have a ring.']),[])
})
test('prior promises are separate, explicitly selected and only on the second page',()=>{
 const rows=glance(story.lines)
 assert.equal(rows.length,1)
 assert.ok(!JSON.stringify(rows).includes('Friday'))
 const full=glance(story.lines,story.promise)
 assert.equal(full[0].length,4)
 assert.equal(full[0][0],full[1][0])
 assert.deepEqual(full[0],rows[0])
 assert.match(full[1].join(' '),/Friday/)
 const now=Date.now(),s=new Session()
 s.load(parseCard(JSON.stringify({v:1,expires:Math.floor(now/1000)+90,pages:full}),now),now)
 s.tap(now+1)
 assert.deepEqual(s.rows(now+2),full[1])
 assert.equal(s.rows(now+12001),null)
 assert.equal(s.rows(now+90000),null)
})
test('no cross-person carryover, empty or invented identity',()=>{
 assert.deepEqual(glance([],'Secret'),[])
 assert.deepEqual(glance(['I design jewelry at Forma.'],'Secret'),[])
 assert.deepEqual(glance(["I'm Hana.","I'm Eve."],'Secret'),[])
 assert.deepEqual(clues(["I'm Hana.","I'm Hana."]),['Hana'])
 assert.deepEqual(clues(['안녕하세요. 저는 이하나예요.']),['이하나'])
})
import {readFileSync} from 'node:fs'
test('the simulator fixture is exactly the progressive output',()=>{
 const fixture=JSON.parse(readFileSync(new URL('../fixtures/clues.json',import.meta.url)))
 assert.deepEqual(fixture,story.lines.map((_,i)=>glance(story.lines.slice(0,i+1),i===3?story.promise:'')))
})
import {reunion,reunionFrames,recallClues} from '../field/clues.js'
test('a shared event never discloses a name or promise, a specific detail suggests a person, and confirmation unlocks the tap',()=>{
 const frames=reunionFrames()
 assert.deepEqual(frames,JSON.parse(readFileSync(new URL('../fixtures/reunion.json',import.meta.url))))
 assert.doesNotMatch(JSON.stringify(frames.slice(0,2)),/Hana|Jay|silver|photos/)
 assert.equal(frames[2][0][0],'Hana?')
 assert.equal(frames[2].length,1)
 assert.equal(frames[3][0][0],'Hana')
 assert.match(frames[3][1].join(' '),/silver ring photos/)
 assert.equal(recallClues(reunion.lines,reunion.notes,'Jay').length,1)
 assert.deepEqual(recallClues(['Hey! Remember me?'],reunion.notes),[])
 assert.equal(recallClues(reunion.lines,[...reunion.notes,{...reunion.notes[0],name:'Alice'}],'Hana').length,1)
})
