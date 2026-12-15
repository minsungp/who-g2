import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calendar} from '../field/calendar.js'

const item={person:'이하나',promise:'금요일까지 착용 사진 보내기',day:'2027-01-01'}
const now=new Date('2026-12-15T05:00:00Z')
test('an explicit day is required even for a Friday promise',()=>{
  for(const day of [null,undefined,'','Friday','2026-02-29','2026-00-11','2027-01-01\r\nATTENDEE:x'])
    assert.throws(()=>calendar({...item,day},now))
  for (const field of ['person','promise']) assert.throws(()=>calendar({...item,[field]:' \u200b '},now))
})
test('all-day local calendar event, exclusive end date, no outbound invitation or personal metadata',()=>{
  const event=calendar(item,now)
  assert.match(event,/DTSTART;VALUE=DATE:20270101\r\nDTEND;VALUE=DATE:20270102/)
  assert.match(event,/SUMMARY:이하나 · 금요일까지 착용 사진 보내기/)
  assert.match(event,/DTSTAMP:20261215T050000Z/)
  assert.doesNotMatch(event,/ATTENDEE|ORGANIZER|mailto:|TRIGGER|METHOD:REQUEST/)
  assert.ok(event.endsWith('END:VCALENDAR\r\n'))
  assert.match(calendar({...item,day:'2028-02-29'},now),/DTEND;VALUE=DATE:20280301/)
  assert.match(calendar({...item,day:'2026-12-31'},now),/DTEND;VALUE=DATE:20270101/)
})
test('Unicode folding, ICS injection, and stable IDs across retries',()=>{
  const awkward={...item,person:'봄, 여름; x\\y\nATTENDEE:bad',promise:'리뷰 🕶️ '.repeat(40)}
  const event=calendar(awkward,now)
  assert.ok(event.split('\r\n').every(row=>Buffer.byteLength(row)<=75))
  assert.ok(event.replaceAll('\r\n ','').includes('봄\\, 여름\\; x\\\\y ATTENDEE:bad · 리뷰 🕶️'))
  assert.doesNotMatch(event,/\r\nATTENDEE:|\uFFFD/)
  const uid=e=>e.match(/^UID:(.+)/m)[1]
  assert.equal(uid(calendar(item,now)),uid(calendar(item,new Date(now.getTime()+1000))))
  assert.notEqual(uid(calendar(item,now)),uid(calendar({...item,day:'2026-12-21'},now)))
})
