import { waitForEvenAppBridge } from './sdk.js'
import { parseCard, recallCard, manualCard, demoCard, Session, input, Glasses } from './memory.js'

const el=id=>document.getElementById(id)
let ko=navigator.language.startsWith('ko')
try {
  const saved=localStorage.getItem('who.language')
  if(saved) ko=saved==='ko'
} catch {}
const t=(en,kr)=>ko?kr:en
const session=new Session()
let display,unsubscribe,clock,startTimer,revision=0,manual=false,offline=false
let lastDraw=''
const now=()=>Date.now()
function copy() {
  document.documentElement.lang=ko?'ko':'en'
  const labels={
    language:t('한국어','English'),sample:t('Try a sample','예시 보기'),manual:manual?t('Cancel','취소'):t('Add a person','직접 입력'),
    recall:el('conversation').hidden?t('Add a conversation','지난 대화 입력'):t('Cancel','취소'),
    personLabel:t('Who did you meet?','만난 사람'),dateLabel:t('When','만난 날짜'),
    topicLabel:t('What did you talk about?','나눈 이야기'),decisionLabel:t('Decision (optional)','결정한 일 (선택)'),
    promiseLabel:t('Follow-up (optional)','약속한 일 (선택)'),showMemory:t('Show on G2','안경에 띄우기'),
    from:t('ARCA Connect','ARCA Connect'),clear:t('Forget','지우기'),show:t('Show on G2','안경에 띄우기'),
    retry:t('Reconnect','다시 연결'),nameLabel:t('Name','이름'),roleLabel:t('Role and company','직함과 회사'),
    placeLabel:t('When and where you met','만난 때와 장소'),socialLabel:t('Social handle','소셜 계정'),noteLabel:t('What to remember','기억할 내용'),
    hint:t('Tap to advance or recall. Hold to forget. Double tap to exit.','한 번 누르면 다음 장을 보거나 다시 불러옵니다. 길게 누르면 지우고 두 번 누르면 종료합니다.'),
    privacy:t('Conversations hide after 12 seconds. Recall them for 90 seconds, or up to five minutes for manual contact cards.','12초 뒤 화면이 숨겨집니다. 대화는 90초 동안, 직접 적은 명함은 5분 동안 다시 볼 수 있습니다.')
  }
  for(const [id,value] of Object.entries(labels)) el(id).textContent=value
  el('import').placeholder=t('Paste a card from Connect','Connect에서 복사한 명함 붙여넣기')
}
function status(value,error=false) {
  el('status').textContent=value
  el('status').classList.toggle('error',error)
}
function resetInput() {
  el('import').value=''
  el('conversation').reset()
  el('conversation').hidden=true
  el('create').reset()
  el('create').hidden=true
  manual=false
  copy()
}
function forget() {
  session.clear()
  resetInput()
}
function arrange(time) {
  const visible=session.rows(time)
  const selected=!!session.card
  el('entry').hidden=selected
  el('selected').hidden=!selected
  el('count').textContent=selected ? (visible?(session.index+1)+' / '+session.card.pages.length+'    ':'')+
    Math.ceil((session.card.expires-time)/1000)+t('s','초') : ''
  el('advance').textContent=!visible?t('Show again','다시 보기'):session.index+1<session.card.pages.length?t('Next','다음'):t('Hide','숨기기')
  return visible || (selected?['Who',t('Tap to recall','한 번 눌러 다시 보기')]:
    ['Who',t('Paste a card on your phone','휴대폰에서 명함 붙여넣기'),t('Tap for a sample','한 번 눌러 예시 보기')])
}
function unavailable() {
  offline=true
  revision++
  unsubscribe?.()
  display?.stop()
  clearTimeout(startTimer)
  forget()
  el('retry').hidden=false
  draw(true)
  status(t('G2 unavailable. Phone preview only.','G2에 연결할 수 없습니다. 휴대폰 미리보기입니다.'),true)
}
function draw(force=false) {
  const time=now()
  const rows=arrange(time)
  clearTimeout(clock)
  if(session.card) clock=setTimeout(()=>draw(),Math.max(1,Math.min(1000,session.card.expires-time,
    session.until>time?session.until-time:Infinity)))
  const encoded=JSON.stringify(rows)
  if(!force && encoded===lastDraw) return
  lastDraw=encoded
  el('screen').replaceChildren(...rows.map(text=>{
    const row=document.createElement('div')
    row.textContent=text
    return row
  }))
  if(!display || offline) return
  const sent=++revision
  status(t('Updating G2…','안경 화면 갱신 중…'))
  display.render(rows).then(()=>{
    if(sent!==revision) return
    status(t('G2 connected','G2 연결됨'))
    console.info('[Who] ready')
  }).catch(()=>{if(sent===revision) unavailable()})
}
function choose(card) {
  resetInput()
  session.load(card,now())
  draw(true)
}
function tap() {
  const time=now()
  session.rows(time)
  if(!session.card) { choose(demoCard(time,ko)); return }
  session.tap(time)
  draw()
}
function leave() {
  forget()
  draw()
}
async function handle(event) {
  if(offline) return
  const action=input(event)
  switch(action) {
    case 'tap': tap(); break
    case 'clear': leave(); break
    case 'resume': draw(true); break
    case 'stop': unavailable(); break
    case 'exit':
      forget()
      draw()
      try { await display.exit() } catch { unavailable() }
      break
  }
}

el('language').onclick=()=>{
  ko=!ko
  try {localStorage.setItem('who.language',ko?'ko':'en')} catch {}
  copy()
  draw(true)
  if(offline) status(t('Phone preview only.','휴대폰 미리보기입니다.'))
}
el('manual').onclick=()=>{
  if(manual) { resetInput(); return }
  resetInput()
  manual=true
  copy()
  el('create').hidden=false
  el('create').elements.namedItem('name').focus()
}
el('recall').onclick=()=>{
  const open=el('conversation').hidden
  resetInput()
  if(!open)return
  el('conversation').hidden=false
  copy()
  el('conversation').elements.namedItem('name').focus()
}
el('conversation').onsubmit=event=>{
  event.preventDefault()
  try{choose(recallCard(Object.fromEntries(new FormData(event.target)),now(),ko))}
  catch{status(t('Enter a name and a conversation.','이름과 나눈 이야기를 적어 주세요.'),true)}
}
el('sample').onclick=()=>choose(demoCard(now(),ko))
el('advance').onclick=tap
el('clear').onclick=leave
el('retry').onclick=()=>location.reload()
el('create').onsubmit=event=>{
  event.preventDefault()
  try { choose(manualCard(Object.fromEntries(new FormData(event.target)),now(),ko)) }
  catch { status(t('Enter a name.','이름을 입력해 주세요.'),true) }
}
el('import').oninput=()=>{
  const raw=el('import').value
  el('import').value=''
  if(!raw) return
  try { choose(parseCard(raw,now())) }
  catch { status(t('Copy a fresh card in Connect.','Connect에서 명함을 다시 복사해 주세요.'),true) }
}
document.addEventListener('visibilitychange',()=>{if(document.hidden) leave(); else draw(true)})
window.addEventListener('pagehide',leave)
window.addEventListener('pageshow',event=>{ if(event.persisted) leave() })
copy()
draw()
status(t('Connecting to G2…','G2 연결 중…'))
startTimer=setTimeout(unavailable,7000)
waitForEvenAppBridge().then(bridge=>{
  if(offline) return
  clearTimeout(startTimer)
  display=new Glasses(bridge)
  unsubscribe=bridge.onEvenHubEvent(handle)
  draw(true)
}).catch(unavailable)
