import {waitForEvenAppBridge} from './sdk.js'
import {parseCard, Session, Glasses, input} from './memory.js'
import {chacha20poly1305} from './cipher/chacha.js'
import {bytesToHex,hexToBytes} from './cipher/utils.js'

const el=id=>document.getElementById(id)
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const text=new TextEncoder()
const bytes=new TextDecoder()
const session=new Session()
const client=bytesToHex(random(16))
const fragment=location.hash.slice(1)
const key=/^[0-9a-f]{64}$/.test(fragment)?hexToBytes(fragment):null
try{history.replaceState(null,'',location.pathname)}catch{}
let display,clock,timer,request,rev=0,seq=0,mode=0,drawID=0,generation=0,alive=true
let ko=navigator.language.startsWith('ko')
const t=(en,kr)=>ko?kr:en
function render(){
  const now=Date.now()
  const visible=session.rows(now)
  const card=session.card
  const rows=visible||(card?['Who',t('Tap to recall','한 번 눌러 다시 보기')]:['Who',t('Choose a conversation on Mac','맥에서 대화를 골라 주세요')])
  clearTimeout(clock)
  if(card)clock=setTimeout(render,Math.max(1,(visible?session.until:card.expires)-now))
  document.documentElement.lang=ko?'ko':'en'
  el('screen').replaceChildren(...rows.map(s=>{const div=document.createElement('div');div.textContent=s;return div}))
  el('language').textContent=t('한국어','English')
  el('count').textContent=visible?(session.index+1)+' / '+card.pages.length:''
  el('next').disabled=el('clear').disabled=!card
  el('next').textContent=!visible?t('Show again','다시 보기'):session.index+1<card.pages.length?t('Next','다음'):t('Hide','숨기기')
  el('clear').textContent=t('Forget','지우기')
  el('hint').textContent=t('Tap the temple or SR116 to advance. The display hides after 12 seconds. Hold to forget.','안경 다리나 SR116을 누르면 다음 장이 보입니다. 12초 뒤에 숨겨지고 안경 다리를 길게 누르면 지워집니다.')
  const id=++drawID
  if(!display){el('status').textContent=t('Phone preview only','휴대폰 미리보기');return}
  el('status').textContent=t('Updating G2…','안경 화면 갱신 중…')
  display.render(rows).then(()=>{
    if(id!==drawID)return
    if(visible&&card===session.card)mode=2
    el('status').textContent=t('G2 connected','G2 연결됨')
    console.info('[Who] ready')
  }).catch(()=>{if(id===drawID){display=null;forget()}})
}
function next(){
  if(document.hidden||!session.card)return
  session.tap(Date.now())
  render()
}
function forget(){
  mode=3
  session.clear()
  render()
}
function leave(){
  generation++
  request?.abort()
  request=null
  clearTimeout(timer)
  timer=null
  forget()
}
function handle(event){
  switch(input(event)){
    case 'tap':next();break
    case 'clear':forget();break
    case 'resume':if(!alive)return;render();pollIfIdle();break
    case 'stop':alive=false;leave();display?.stop();display=null;break
    case 'exit':leave();display?.exit()?.catch(()=>{});break
  }
}
async function poll(){
  if(!key||!alive||document.hidden)return
  const iteration=generation
  const controller=request=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),3000)
  const nonce=random(12)
  const serial=++seq
  try{
    const proof=chacha20poly1305(key,nonce,text.encode('poll')).encrypt(text.encode([client,serial,rev,mode].join('/')))
    const response=await fetch('./poll',{headers:{'X-Recall':bytesToHex(nonce)+bytesToHex(proof)},signal:controller.signal,redirect:'error',cache:'no-store'})
    if([403,404].includes(response.status)){alive=false;throw Error('Expired')}
    if(!response.ok)throw Error('Disconnected')
    const raw=new Uint8Array(await response.arrayBuffer())
    if(iteration!==generation||document.hidden)return
    const data=JSON.parse(bytes.decode(chacha20poly1305(key,raw.slice(0,12),nonce).decrypt(raw.slice(12))))
    if(data.seq!==serial||data.rev<rev)throw Error('Out of sequence')
    if(data.rev!==rev){
      if(mode===3&&data.card)return
      rev=data.rev
      mode=0
      session.clear()
      if(data.card){
        const now=Date.now()
        session.load(parseCard(data.card,now),now)
        mode=1
      }
      render()
    }else if(mode===3)mode=0
    else if(data.tap)next()
    el('state').textContent=t('Mac connected','맥 연결됨')
  }catch{
    if(iteration!==generation)return
    forget()
    el('state').textContent=alive?t('Reconnecting to Mac…','맥에 다시 연결 중…'):t('Open a new QR on your Mac.','맥에서 새 QR을 열어 주세요.')
  }finally{
    clearTimeout(timeout)
    if(iteration===generation&&alive)timer=setTimeout(poll,260)
  }
}
el('language').onclick=()=>{ko=!ko;render()}
el('next').onclick=next
el('clear').onclick=forget
function pollIfIdle(){
  if(!timer&&!request)poll()
}
function resume(){
  if(document.hidden)return
  leave()
  poll()
}
window.addEventListener('pagehide',leave)
window.addEventListener('pageshow',event=>{if(event.persisted)resume()})
document.addEventListener('visibilitychange',()=>document.hidden?leave():resume())
render()
if(key)poll()
else el('state').textContent=t('Scan the full QR again.','QR을 다시 스캔해 주세요.')
waitForEvenAppBridge().then(bridge=>{
  display=new Glasses(bridge)
  bridge.onEvenHubEvent(handle)
  render()
}).catch(()=>{display=null;render()})
