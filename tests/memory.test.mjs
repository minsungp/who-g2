import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCard, manualCard, demoCard, Session, page, input, Glasses } from '../src/memory.js'

const now = Date.UTC(2026,11,15,1)
const payload = {v:1, expires:Math.floor(now/1000)+90, pages:[['Ari','Paper','Met at the studio'],['Ari','LinkedIn test-ari']]}
const parse = (extra={}) => parseCard(JSON.stringify({...payload,...extra}),now)

test('Connect handoff accepts only the current short-lived display contract', () => {
  assert.deepEqual(parse().pages, payload.pages)
  for (const extra of [{v:2},{extra:'secret'},{expires:now/1000},{expires:now/1000+91},{expires:'abc'},
    {pages:[]},{pages:[[]]},{pages:[['Ari','A\nB']]},{pages:[['Ari','X\u202eY']]},
    {pages:[['Jim'],['Ari']]},{pages:[['Ari'],['Ari'],['Ari']]},{pages:[['Ari',{}]]},
    {pages:[['Ari','A','B','C','D','E','F']]},{pages:[['W'.repeat(201)]]}]) assert.throws(()=>parse(extra))
  for (const bad of ['','{','null','[]',' '.repeat(4097)]) assert.throws(()=>parseCard(bad, now))
})

test('manual cards keep lines short and never fabricate a meeting date or a job', () => {
  const p = manualCard({name:'홍\n길동', place:'Garage',note:'a'.repeat(299),social:'@test'}, now, true)
  assert.equal(p.pages[0][0], '홍 길동')
  assert(p.pages[0].includes('Garage'))
  assert(p.pages.flat().every(s=>s.length <= 60))
  assert(!p.pages.flat().join().includes('2026'))
  assert.throws(()=>manualCard({name:' \u200b'},now))
})

test('hidden cards can be recalled only within their original lease, even after a suspended timer', () => {
  const s = new Session()
  s.load(parse(),now)
  assert.equal(s.rows(now)[0],'Ari')
  s.tap(now+1000)
  assert.deepEqual(s.rows(now+1000),payload.pages[1])
  assert.equal(s.rows(now+13000),null)
  assert(s.card)
  s.tap(now+14000)
  assert.equal(s.rows(now+14000)[0],'Ari')
  s.tap(now+89000)
  assert.equal(s.rows(now+90000),null)
  assert.equal(s.card,null)
  s.load(parse(),now)
  s.clear()
  assert.equal(s.rows(now+1),null)
  assert.equal(s.card,null)
})

test('different people never share a page or timeout', () => {
  const s = new Session()
  s.load(parse(),now)
  s.tap(now)
  s.load(manualCard({name:'Bo'},now+3000),now+3000)
  assert.deepEqual(s.rows(now+12001),['Bo'])
  s.tap(now+12002)
  assert.equal(s.rows(now+12002),null)
  const sample=demoCard(now,false)
  assert(sample.pages.every(rows=>rows[0].includes('Sample')))
})

test('G2 pages fit the panel, expose just one input target and have no overlapping rows', () => {
  for(const rows of [Array(6).fill('text'), ...demoCard(now,true).pages,...demoCard(now,false).pages]) {
    const p=page(rows)
    assert.equal(p.containerTotalNum,rows.length)
    assert.equal(p.textObject.filter(r=>r.isEventCapture===1).length,1)
    for (const [i,r] of p.textObject.entries()) {
      assert(r.xPosition+r.width<=576 && r.yPosition+r.height<=288)
      if(i) assert(r.yPosition>=p.textObject[i-1].yPosition+p.textObject[i-1].height)
    }
  }
})

test('touch events include zero and protobuf-default clicks without treating system noise as taps', () => {
  assert.equal(input({textEvent:{containerID:1}}),'tap')
  assert.equal(input({sysEvent:{eventType:0}}),'tap')
  assert.equal(input({textEvent:{eventType:3}}),'exit')
  assert.equal(input({sysEvent:{eventType:9}}),'clear')
  assert.equal(input({sysEvent:{eventType:5}}),'clear')
  assert.equal(input({sysEvent:{eventType:7}}),'stop')
  for (const event of [{},{sysEvent:{}},{audioEvent:{}},{textEvent:{eventType:19}},{sysEvent:{eventType:10}}])
    assert.equal(input(event),undefined)
})

test('one startup, no simultaneous writes, latest change wins, double tap asks the system to exit',async()=>{
  let release
  const calls=[]
  const driver=new Glasses({
    createStartUpPageContainer:async p=>{calls.push(p.textObject[0].content);return 0},
    rebuildPageContainer:async p=>{calls.push(p.textObject[0].content); if(calls.length===2)await new Promise(r=>{release=r}); return true},
    shutDownPageContainer:async mode=>{calls.push(mode);return true}
  })
  await driver.render(['Who'])
  const first=driver.render(['One'])
  driver.render(['Two'])
  driver.render(['Hidden'])
  assert.deepEqual(calls,['Who','One'])
  release()
  await first
  await driver.exit()
  assert.deepEqual(calls,['Who','One','Hidden',1])
})

test('startup or update failure never reports a successful render and tries to remove private data',async()=>{
  const calls=[]
  const driver=new Glasses({
    createStartUpPageContainer:async()=>0,
    rebuildPageContainer:async()=>false,
    shutDownPageContainer:async mode=>{calls.push(mode);return true}
  })
  await driver.render(['Who'])
  await assert.rejects(driver.render(['private']))
  assert.deepEqual(calls,[0])
  await assert.rejects(driver.render(['do not retry']))
  const broken=new Glasses({createStartUpPageContainer:async()=>2})
  await assert.rejects(broken.render(['Who']))
})

test('Even Hub simulator 0.9.5 emits a system click as eventSource alone',()=>{
  assert.equal(input({jsonData:{eventSource:1},sysEvent:{eventSource:1}}),'tap')
  assert.equal(input({sysEvent:{eventSource:1,eventType:3}}),'exit')
  assert.equal(input({sysEvent:{eventSource:1,exitReasonCode:2}}),undefined)
  assert.equal(input({sysEvent:{eventSource:88}}),undefined)
})

test('when double-tapping mid-update, redact the person before the system can cancel exit',async()=>{
  let complete
  const sent=[]
  const display=new Glasses({
    createStartUpPageContainer:async()=>0,
    rebuildPageContainer:async p=>{
      const name=p.textObject[0].content
      sent.push(name)
      if(name==='Private') await new Promise(r=>{complete=r})
      return true
    },
    shutDownPageContainer:async mode=>{sent.push(mode);return true}
  })
  await display.render(['Who'])
  const work=display.render(['Private'])
  display.render(['Who'])
  const leaving=display.exit()
  complete()
  await Promise.all([work,leaving])
  assert.deepEqual(sent,['Private','Who',1])
})

test('an interrupted exit never falls back to a forced exit or repeats the request',async()=>{
  const seen=[]
  const display=new Glasses({
    createStartUpPageContainer:async()=>0,
    shutDownPageContainer:async mode=>{seen.push(mode); return false}
  })
  await display.render(['Who'])
  await assert.rejects(display.exit())
  assert.deepEqual(seen,[1])
})

test('a rejected or missing startup never leaves a private page unaccounted for',async()=>{
  const calls=[]
  const display=new Glasses({
    createStartUpPageContainer:()=>{throw Error('transport failed')},
    shutDownPageContainer:async mode=>{calls.push(mode);return true}
  })
  await assert.rejects(display.render(['Private']))
  assert.equal(display.writing,null)
  assert.deepEqual(calls,[0])
})

test('a silent bridge passes an explicit foreground exit on the real SDK wire',async()=>{
  const wire=[]
  globalThis.window={setTimeout,setInterval,clearTimeout,clearInterval,addEventListener(){},removeEventListener(){},
    flutter_inappwebview:{async callHandler(name,json){wire.push([name,JSON.parse(json)]);return true}}}
  globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){}}
  try {
    const {waitForEvenAppBridge}=await import('@evenrealities/even_hub_sdk')
    const display=new Glasses(await waitForEvenAppBridge())
    await display.exit()
    assert.deepEqual(wire,[['evenAppMessage',{type:'call_even_app_method',method:'shutDownPageContainer',data:{exitMode:1}}]])
  } finally { delete globalThis.document;delete globalThis.window }
})
