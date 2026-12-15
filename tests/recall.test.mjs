import {test} from 'node:test'
import assert from 'node:assert/strict'
import {recallCard, demoCard, parseCard, page, Session} from '../src/memory.js'

const now=Date.now()
const record={name:'이하나',date:'2026. 12. 03',topic:'성수 전시에서 무광 티타늄 반지의 착용감과 크기를 같이 확인했어요.',decision:'실버 모델로 시제품을 만들기로 함',promise:'나 / 금요일까지 도면을 보내기'}

test('a glance identifies the person, date and conversation, with a second page for decisions and commitments',()=>{
  const result=recallCard(record,now,true)
  const [one,two]=result.pages
  assert.equal(one[0],record.name)
  assert.equal(one[1].includes(record.date),true)
  assert.equal(one.slice(2).join('').replaceAll(' ',''),record.topic.replaceAll(' ',''))
  assert.equal(two[0],record.name)
  assert.match(two.join(' '),/결정.*실버.*약속.*금요일/)
  assert.deepEqual(parseCard(JSON.stringify({v:1,expires:Math.floor(result.expires/1000),pages:result.pages}),now).pages,result.pages)
  const s=new Session()
  s.load(result,now);s.tap(now+100)
  assert.deepEqual(s.rows(now+300),two)
  assert.equal(s.rows(now+12100),null)
  s.tap(now+12200)
  assert.deepEqual(s.rows(now+12201),one)
  assert.equal(s.rows(now+90000),null)
})
test('no name inference, invented date, made-up task or blank summary',()=>{
  for (const name of ['', '  ','\u200b']) assert.throws(()=>recallCard({...record,name},now))
  assert.throws(()=>recallCard({...record,topic:'   '},now))
  assert.deepEqual(recallCard({name:'Soo',topic:'Met at dinner'},now).pages,[['Soo','Met at dinner']])
})
test('long CJK, emoji, ASCII and mixed-script conversations round-trip without clipped glyphs or extra pages',()=>{
  for(const value of ['가'.repeat(600),'🟢'.repeat(600),'WWW Wide i'.repeat(120),'회의한 날 결정한 것 '.repeat(100)]){
    const {pages}=recallCard({name:'Kim',date:record.date,topic:value,promise:value,decision:value},now,true)
    assert.equal(pages.length,2)
    for(const rows of pages){
      assert(rows.length<=6)
      assert(rows.every(row=>row.isWellFormed()&&row.trim()))
      assert(page(rows).textObject.every(r=>r.yPosition+r.height<=288))
      assert(rows.at(-1).endsWith('…'))
    }
    assert.deepEqual(parseCard(JSON.stringify({v:1,pages,expires:Math.floor(now/1000)+80}),now).pages,pages)
  }
})
test('a manual conversation stays unambiguously distinct from fictional sample cards',()=>{
  for(const ko of [true,false]){
    const sample=demoCard(now,ko)
    assert(sample.pages[0].join(' ').includes(ko?'대화':'Last'))
    assert(sample.pages.every(p=>p[0].includes(ko?'예시':'Sample')))
  }
})
