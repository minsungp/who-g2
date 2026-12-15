import {recallCard} from './memory.js'
import {downloadEvent} from './calendar.js'

const el=id=>document.getElementById(id)
const sample={
  date:'2026. 12. 03',people:['이하나  /  예시'],hints:[],
  topics:['성수 전시에서 무광 티타늄 반지를 함께 껴 봤어요. 한 치수 작은 걸 원했어요.'],
  decisions:['실버 색상으로 시제품 만들기'],promises:['금요일까지 착용 사진 보내기']
}
let current=null, page=0, connected=false, busy=false, searchID=0, selectionID=0, debounce
let writing=Promise.resolve()
const fields=['topic','decision','promise']

function node(tag,text){
  const n=document.createElement(tag)
  n.textContent=text
  return n
}
async function api(name,data={}){
  const response=await fetch('./'+name,{method:'POST',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json','X-Who-Desk':'1'},body:JSON.stringify(data)})
  if(!response.ok)throw Error(String(response.status))
  return response.json()
}
// Serialize sends and clears, even when the presenter switches people rapidly.
function write(name,data){
  writing=writing.catch(()=>{}).then(()=>api(name,data))
  return writing
}
function message(text,error=false){
  el('notice').textContent=text
  el('notice').dataset.error=String(error)
}
function preview(){
  try{
    return recallCard({name:el('person').value,date:current?.date,topic:el('topic').value,
      decision:el('decision').value,promise:el('promise').value},Date.now(),true).pages
  }catch{return null}
}
let previousEvent=''
function updateEvent(pages){
  const promise=el('promise').value.trim()
  const person=el('person').value.trim()
  const token=JSON.stringify([selectionID,person,promise])
  if(token!==previousEvent){
    previousEvent=token
    el('day').value=''
    el('saved').textContent='직접 날짜를 고르세요. 초대는 보내지 않습니다.'
  }
  el('follow').hidden=!pages || !promise || !person
  el('reminder').textContent=el('follow').hidden?'':person+' · '+promise
}
el('follow').onsubmit=event=>{
  event.preventDefault()
  if(el('follow').hidden || !preview())return
  try{
    downloadEvent({person:el('person').value,promise:el('promise').value,day:el('day').value})
    el('saved').textContent='받은 .ics 파일을 열고 캘린더에서 저장하세요.'
  }catch{el('saved').textContent='이름과 약속, 날짜를 다시 확인하세요.'}
}
function draw(){
  const pages=preview()
  updateEvent(pages)
  if(!pages?.[1])page=0
  el('pager').hidden=!pages?.[1]
  el('one').setAttribute('aria-pressed',String(!page))
  el('two').setAttribute('aria-pressed',String(!!page))
  el('extras').textContent=pages?.[1]?'· 두 번째 장':''
  el('send').disabled=!pages||busy
  const rows=pages?.[page]||(!el('topic').value.trim()?['Who','지난 대화를 선택해 주세요']:['만난 사람을 확인해 주세요','이름을 고르거나 직접 적어 주세요'])
  el('lens').replaceChildren(...rows.map(row=>node('div',row)))
}
function show(record=null){
  current=record
  page=0
  el('more').open=false
  el('date').textContent=record?.date||'맥에서 내용을 확인한 뒤 안경에 띄우세요.'
  el('heading').textContent=record===sample?'예시 미리보기':'기억 미리보기'
  el('person').value=record?.people.length===1?record.people[0]:''
  el('hints').replaceChildren()
  const candidates=[...new Set([...(record?.people||[]),...(record?.hints||[])])].filter(v=>v!==el('person').value)
  if(candidates.length){
    el('hints').append(node('span','기록에 나온 이름입니다. 실제로 만난 사람을 골라 주세요.'))
    for(const name of candidates){
      const button=node('button',name)
      button.type='button'
      button.onclick=()=>{el('person').value=name;page=0;draw();message('')}
      el('hints').append(button)
    }
  }
  const words=el('query').value.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  for(const key of fields){
    const select=el(key+'s')
    const choices=record?.[key+'s']||[]
    select.replaceChildren()
    for(const [index,item] of choices.entries())select.add(new Option(item,index))
    if(key!=='topic')select.add(new Option('표시 안 함',''))
    select.hidden=choices.length<(key==='topic'?2:1)
    const score=v=>words.filter(word=>v.toLocaleLowerCase().includes(word)).length
    const best=choices.reduce((a,b)=>score(b)>score(a)?b:a,'')
    const start=best||choices[0]||''
    select.value=start?String(choices.indexOf(start)):''
    el(key).value=start.slice(0,el(key).maxLength)
    select.onchange=()=>{
      el(key).value=select.value===''?'':choices[Number(select.value)].slice(0,el(key).maxLength)
      page=key==='topic'?0:1
      draw()
      message('')
    }
  }
  draw()
  message('')
}
function reset(){
  clearIntro()
  selectionID++
  document.querySelectorAll('[aria-current]').forEach(n=>n.removeAttribute('aria-current'))
  show()
  return write('clear').catch(()=>message('맥 연결이 끊겼습니다. 휴대폰에서도 지워 주세요.',true))
}
async function select(row,button){
  if(button.getAttribute('aria-current')==='true'&&current)return
  reset()
  const ticket=selectionID
  button.setAttribute('aria-current','true')
  try{
    const record=await api('record',{scope:el('scope').value,id:row.id})
    if(ticket===selectionID)show({...record,id:row.id})
  }catch{if(ticket===selectionID)message('기록을 열 수 없습니다. 목록을 새로고침해 주세요.',true)}
}
async function search(){
  const ticket=++searchID
  const scope=el('scope').value
  el('results').replaceChildren()
  if(!scope){el('matches').textContent='이 맥에 저장된 Arca 대화가 없습니다.';return}
  el('matches').textContent='대화를 찾고 있습니다…'
  try{
    const rows=await api('search',{scope,q:el('query').value})
    if(ticket!==searchID)return
    el('matches').textContent=rows.length?'최근 대화 '+rows.length+'건':'일치하는 대화가 없습니다.'
    for(const row of rows){
      const button=node('button','')
      button.append(node('span',row.title),node('small',[row.date,row.time,...row.people].join(' · ')))
      if(current?.id===row.id)button.setAttribute('aria-current','true')
      button.onclick=()=>select(row,button)
      el('results').append(button)
    }
  }catch{if(ticket===searchID)el('matches').textContent='대화를 불러올 수 없습니다.'}
}
const statuses={
  disconnected:'휴대폰 재연결 대기',waiting:'연결 대기 중',ready:'휴대폰 연결됨',sending:'전송 중',phone:'휴대폰 수신 · G2 미확인',
  shown:'G2 표시 확인',expired:'연결 종료',offline:'맥 미리보기',lost:'맥 연결 끊김'
}
async function state(){
  let value
  try{value=await api('state')}catch{value='lost'}
  connected=['ready','sending','phone','shown'].includes(value)
  el('state').textContent=statuses[value]
  el('state').dataset.ready=String(connected)
  el('pair').disabled=value!=='waiting'
  el('pair').textContent=connected?'연결됨':'G2 연결'
  if(value==='waiting'&&!el('code').hasAttribute('src'))el('code').src='./pair.png'
  if(value==='disconnected')message('휴대폰에서 Even Hub를 다시 여세요. 새 기기를 연결하려면 Recall.command를 다시 여세요.')
  if(connected&&el('qr').open)el('qr').close()
  if(['expired','lost','offline'].includes(value)){
    if(el('qr').open)el('qr').close()
    if(value!=='offline'){
      clearIntro()
      el('results').replaceChildren()
      el('query').value=''
      el('matches').textContent='Recall.command를 다시 열어 주세요.'
      searchID++
      selectionID++
      show()
    }
    message(value==='offline'?'개인 Wi-Fi에 연결한 뒤 Recall.command를 다시 열어 주세요.':'맥에서 Recall.command를 다시 열어 주세요.',true)
    return
  }
  setTimeout(state,800)
}
el('editor').onsubmit=async event=>{
  event.preventDefault()
  const pages=preview()
  if(!pages||busy)return
  if(!connected){
    if(!el('pair').disabled)el('qr').showModal()
    message('연결한 뒤 안경에 띄우기를 다시 눌러 주세요.')
    return
  }
  const ticket=selectionID
  busy=true
  draw()
  try{
    await write('send',{pages,...(current?.id?{id:current.id,scope:el('scope').value}:{})})
    if(ticket===selectionID)message('전송했습니다. 위에서 G2 표시 여부를 확인하세요.')
  }catch(e){
    if(ticket===selectionID)message(e.message==='404'?'저장된 대화가 사라졌습니다. 새로고침해 주세요.':'전송하지 못했습니다. 연결을 확인해 주세요.',true)
  }finally{busy=false;draw()}
}
el('editor').oninput=event=>{
  if(event.target.tagName==='SELECT')return
  const key=event.target.id
  if(fields.includes(key))el(key+'s').selectedIndex=-1
  page=['decision','promise'].includes(key)?1:0
  draw()
  message('')
}
el('scope').onchange=()=>{el('query').value='';reset();search()}
el('query').oninput=()=>{
  searchID++
  clearTimeout(debounce)
  el('results').replaceChildren()
  debounce=setTimeout(search,220)
}
el('refresh').onclick=()=>{reset();search()}
el('clear').onclick=()=>{reset()}
el('sample').onclick=()=>{reset();show(sample)}
el('one').onclick=()=>{page=0;draw()}
el('two').onclick=()=>{page=1;draw()}
el('pair').onclick=()=>el('qr').showModal()
el('close').onclick=()=>el('qr').close()
show()
state()
api('scopes').then(scopes=>{
  scopes.forEach((id,index)=>el('scope').add(new Option('Arca '+id+(index?'':' · 현재'),id)))
  el('scope').hidden=scopes.length<2
  search()
}).catch(()=>{el('matches').textContent='계정을 불러올 수 없습니다.'})

import {clues, story} from './clues.js'
function clearIntro(){
  el('intro').open=false
  el('captions').value=''
  readIntro()
}
function readIntro(){
  const text=el('captions').value
  const lines=text.trim()?text.trim().split(/\n/):[]
  const rows=clues(lines)
  el('addLine').disabled=lines.length>=story.lines.length||lines.some((line,i)=>line!==story.lines[i])
  el('useClues').disabled=rows.length<2
  el('facts').textContent=rows.length?rows.join(' · '):text?'한 사람의 자기소개와 이름을 확인해 주세요.':''
  return rows
}
el('addLine').onclick=()=>{
  const box=el('captions')
  const prefix=box.value.trim()
  box.value=prefix?prefix+'\n'+story.lines[prefix.split('\n').length]:story.lines[0]
  readIntro()
}
el('captions').oninput=readIntro
el('useClues').onclick=()=>{
  const [name,...facts]=readIntro()
  if(!facts.length)return
  reset()
  el('person').value=name
  el('topic').value=facts.join(' · ')
  draw()
  message('이름과 단서를 확인해 주세요. 지난 약속은 따로 입력하세요.')
}
readIntro()
