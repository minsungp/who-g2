import {waitForEvenAppBridge} from './sdk.js'
import {Session,demoCard,input,Glasses} from './memory.js'

const el=id=>document.getElementById(id)
let ko=navigator.language.startsWith('ko')
const t=(en,kr)=>ko?kr:en
const session=new Session()
let key=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
try{
  const sessionKey='who.demo.'+location.pathname
  key=sessionStorage.getItem(sessionKey)||key
  sessionStorage.setItem(sessionKey,key)
}catch{}
let output,timer,armed,revision=0
function labels(){
  document.documentElement.lang=ko?'ko':'en'
  el('language').textContent=t('한국어','English')
  el('arm').textContent=armed?t('Pause ring','반지 멈추기'):t('Use SR116','반지 연결')
  el('hint').textContent=t('Fictional sample. Tap to see a card, its details, then hide it. Cards hide after 12 seconds.','가상의 명함입니다. 누를 때마다 명함, 상세 정보, 숨기기 순으로 바뀝니다. 12초 뒤 자동으로 숨깁니다.')
}
function stop(){
  // Ignore the outstanding reply. The next /begin invalidates it on the host.
  armed=null
  el('state').textContent=''
  labels()
}
function lost(){
  output?.stop()
  output=null
  el('status').textContent=t('Phone preview only','휴대폰 미리보기')
}
function update(){
  const now=Date.now()
  const visible=session.rows(now)
  const rows=visible || ['Who',t('Tap for a sample','한 번 눌러 예시 보기')]
  clearTimeout(timer)
  if(visible) timer=setTimeout(update,Math.max(1,session.until-now))
  el('show').textContent=!visible?t('Show sample','예시 보기'):session.index?t('Hide','숨기기'):t('Details','상세 정보')
  el('screen').replaceChildren(...rows.map(text=>{const row=document.createElement('div');row.textContent=text;return row}))
  const token=++revision
  if(output) output.render(rows).then(()=>{
    if(token===revision) {
      el('status').textContent=t('G2 connected','G2 연결됨')
      console.info('[Who] ready')
    }
  }).catch(()=>{if(token===revision) lost()})
  else lost()
}
function next(){
  if(document.hidden)return
  const now=Date.now()
  if(!session.rows(now)) session.load(demoCard(now,ko),now)
  else session.tap(now)
  update()
}
function reset(){session.clear();update()}
async function listen(){
  if(armed){stop();reset();return}
  const reader=armed=new AbortController()
  labels()
  el('state').textContent=t('Waiting for a free tap on this Mac.','맥에서 다른 앱이 쓰지 않는 한 번 누르기를 기다립니다.')
  try{
    let endpoint='./begin'
    while(reader===armed && !document.hidden){
      const limit=setTimeout(()=>reader.abort(),8500)
      let response
      try{
        response=await fetch(endpoint,{headers:{'X-Who-Session':key},signal:reader.signal,cache:'no-store',redirect:'error'})
      }finally{clearTimeout(limit)}
      if(reader!==armed)return
      if(response.status===204){endpoint='./pulse';continue}
      if(response.status!==200 || await response.text()!=='1')throw Error()
      if(reader===armed && !document.hidden){
        el('state').textContent=t('SR116 tap received','SR116 버튼 신호 수신')
        next()
      }
    }
  }catch{
    if(reader!==armed)return
    stop()
    el('state').textContent=t('Session ended. Start again on your Mac.','맥에서 시연을 다시 시작해 주세요.')
  }
}
el('show').onclick=next
el('arm').onclick=listen
el('language').onclick=()=>{ko=!ko;labels();reset()}
function leave(){stop();reset()}
window.addEventListener('pagehide',leave)
document.addEventListener('visibilitychange',()=>{if(document.hidden)leave()})
labels()
update()
waitForEvenAppBridge().then(bridge=>{
  output=new Glasses(bridge)
  bridge.onEvenHubEvent(event=>{
    const action=input(event)
    if(action==='tap')next()
    if(action==='clear')leave()
    if(action==='resume')update()
    if(action==='stop'){stop();lost();reset()}
    if(action==='exit'){leave();output?.exit()?.catch(lost)}
  })
  update()
}).catch(lost)
