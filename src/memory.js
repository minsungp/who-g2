// All display routes use the same two-page, six-row contract.
const unsafe = /[\p{C}\p{Zl}\p{Zp}]/u
const clean=text=>String(text??'').slice(0,2048).normalize('NFC').replace(/\s+/gu,' ').replace(/\p{C}/gu,'').trim()
const width=c=>c.codePointAt(0)>127 ? 28 : " ilI.,'!:|".includes(c) ? 9 : 'WM@%#&'.includes(c) ? 26 : 17

function lines(text,limit) {
  let rest=clean(text)
  const rows=[]
  while(rest && rows.length<limit) {
    let used=0, end=0, space=0
    for (const c of rest) {
      if(used+width(c)>520)break
      used+=width(c)
      end+=c.length
      if(c===' ' && used>260)space=end
    }
    if(end===rest.length) {rows.push(rest);break}
    if(rows.length+1===limit) {
      const chars=Array.from(rest.slice(0,end))
      while(used+width('…')>520)used-=width(chars.pop())
      rows.push(chars.join('').trimEnd()+'…')
      break
    }
    const cut=space||end
    rows.push(rest.slice(0,cut).trimEnd())
    rest=rest.slice(cut).trimStart()
  }
  return rows
}
const short=text=>lines(text,1)[0]||''

export function recallCard({name,date,topic,decision,promise},now,ko=false) {
  const title=short(name)
  if(!title || !clean(topic))throw Error('Enter a name and a conversation')
  const first=[title]
  if(clean(date))first.push(short((ko?'지난 대화  ':'Last talk  ')+date))
  first.push(...lines(topic,6-first.length))
  const second=[title]
  if(clean(decision))second.push(...lines((ko?'결정  ':'Decision  ')+decision,clean(promise)?2:5))
  if(clean(promise))second.push(...lines((ko?'약속  ':'Follow-up  ')+promise,6-second.length))
  return {pages:second.length>1?[first,second]:[first],expires:now+90000}
}

export function parseCard(raw,now) {
  if (typeof raw!=='string' || raw.length > 4096) throw Error('size')
  const data = JSON.parse(raw)
  if (!data || data.v!==1 || Object.keys(data).length!==3 ||
      !Number.isSafeInteger(data.expires) || data.expires*1000<=now || data.expires*1000>now+90000 ||
      !Array.isArray(data.pages) || ![1,2].includes(data.pages.length)) throw Error('invalid')
  const pages = data.pages.map(rows=>{
    if (!Array.isArray(rows) || rows.length<1 || rows.length>6) throw Error('rows')
    return rows.map(text=>{
      if (typeof text!=='string' || unsafe.test(text) || !text.trim() || text.length>120) throw Error('text')
      return short(text)
    })
  })
  if (data.pages.some(rows=>rows[0]!==data.pages[0][0])) throw Error('different people')
  return { pages, expires:data.expires*1000 }
}

export function manualCard({name,role='',place='',note='',social=''},now,korean=false) {
  const title = short(name)
  if (!title) throw Error('name')
  const rows=[title,short(role),short(place),short(social),short(note) && short((korean?'메모  ':'Note  ')+note)].filter(Boolean)
  return {pages:[rows],expires:now+300000}
}
export function demoCard(now,ko) {
  const name=ko?'이하나   /   예시':'Hana Lee   /   Sample'
  return {expires:now+300000, pages:ko?[
    [name,'제품 디자이너   /   Forma','첫 만남   12월 3일   NFC','성수동 디자인 전시','지난 대화   무광 티타늄 반지'],
    [name,'준이 소개해 줌','Instagram @forma.sample','금요일에 시제품 보여 주기']
  ]:[
    [name,'Product designer at Forma','Met Dec 3 by NFC','Seongsu Design Fair','Last topic   Matte titanium'],
    [name,'Introduced by Jun','Instagram @forma.sample','Show prototype on Friday']
  ]}
}

export class Session {
  card=null
  index=0
  until=0
  load(card, now) {
    this.card=card
    this.index=0
    this.until=Math.min(card.expires,now+12000)
  }
  clear() { this.card=null; this.until=0; this.index=0 }
  rows(now) {
    if (this.card && now>=this.card.expires) this.clear()
    return this.card && now<this.until ? this.card.pages[this.index] : null
  }
  tap(now) {
    const visible=this.rows(now)
    if (!this.card) return
    if (!visible) return this.load(this.card,now)
    if (this.index===this.card.pages.length-1) { this.until=0; return }
    this.index++
    this.until=Math.min(this.card.expires,now+12000)
  }
}

export function page(rows) {
  const gap=rows.length===6 ? 44 : 48
  const start=Math.floor((288-(rows.length-1)*gap-42)/2)
  const textObject=rows.map((content,i)=>({
    containerID:i+1,containerName:'line'+i,
    xPosition:12,yPosition:start+i*gap,width:552,height:42,
    content,textColor:i===0?4:i===2?2:3,isEventCapture:i===0?1:0
  }))
  return {containerTotalNum:rows.length,textObject}
}

export function input(event) {
  const text=event.textEvent
  const sys=event.sysEvent
  if(sys && sys.eventType==null && [1,2,3].includes(sys.eventSource) &&
      Object.entries(sys).every(([key,value])=>key==='eventSource' || value==null)) return 'tap'
  // A proto3 text click may omit the ordinal zero. Empty system events are not clicks.
  const code=text ? (text.eventType ?? (text.containerID===1 || text.containerName==='line0'?0:undefined))
                  : event.sysEvent?.eventType
  switch(code) {
    case 0: case 1: case 2: return 'tap'
    case 3: return 'exit'
    case 5: case 9: return 'clear'
    case 6: case 7: return 'stop'
    case 4: return 'resume'
  }
}

function bounded(promise) {
  let timer
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('No G2 reply')),4500)})
  return Promise.race([promise,timeout]).finally(()=>clearTimeout(timer))
}

// Serialize layout changes. Discard superseded cards instead of replaying a queue of names.
export class Glasses {
  constructor(bridge) { this.bridge=bridge }
  started=false
  closed=false
  pending=null
  writing=null
  exiting=false
  render(rows) {
    if(this.closed) return Promise.reject(Error('G2 closed'))
    this.pending=page(rows)
    return this.write()
  }
  exit() {
    if(this.closed) return
    this.exiting=true
    return this.write()
  }
  write() {
    if(!this.writing) this.writing=this.flush()
    return this.writing
  }
  async flush() {
    let prompting=false
    try {
      while((this.pending || this.exiting) && !this.closed) {
        const value=this.pending
        this.pending=null
        if(!value) {
          prompting=true
          if(!await bounded(this.bridge.shutDownPageContainer(1))) throw Error('Exit failed')
          this.exiting=false
          prompting=false
        } else if(!this.started) {
          if(await bounded(this.bridge.createStartUpPageContainer(value))!==0) throw Error('G2 unavailable')
          this.started=true
        } else if(!await bounded(this.bridge.rebuildPageContainer(value))) throw Error('Update failed')
      }
    } catch(error) {
      this.stop()
      if(!prompting) try { await bounded(this.bridge.shutDownPageContainer(0)) } catch {}
      throw error
    } finally {
      // The bridge may throw synchronously, before write() has assigned the returned promise.
      await Promise.resolve()
      this.writing=null
      if(!this.closed && (this.pending || this.exiting)) await this.write()
    }
  }
  stop() { this.closed=true; this.pending=null; this.exiting=false }
}
