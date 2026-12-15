import {glance,story,reunionFrames} from '../field/clues.js'
import {Session} from '../src/memory.js'
import {downloadEvent} from '../field/calendar.js'
const $=id=>document.getElementById(id), session=new Session()
let step=0, custom=false, task='', timer
function paint(){
 clearTimeout(timer)
 const now=Date.now(), rows=session.rows(now), card=session.card
 const second=!!rows&&session.index===1
 $('screen').textContent=rows?.join('\n')|| (card?'Tap to recall':'Who')
 $('screen').hidden=!step
 $('title').hidden=!!step
 $('stage').classList.toggle('on',!!step)
 $('art').src='./demo/'+(second?'together':step===4&&!custom?'tap':'hello')+'.jpg'
 $('art').alt=second?'다시 만난 두 사람':step===4&&!custom?'반지를 누르는 손':'인사하는 하나'
 $('label').textContent=step?'EVEN G2　 /　 WEB PREVIEW':'EVEN G2　 /　 INTERACTIVE DEMO'
 $('step').textContent=custom?'YOUR CAPTIONS':'0'+(second?5:step)+'　 /　 05'
 $('line').textContent=!step?'“저, 기억하세요?”':second?'“사진 준비해 뒀어요. 실버였죠?”':custom?'직접 입력한 대화': ['“우리 서울 디자인 페어에서 만났잖아요.”','“지난 금요일에요.”','“그때 티타늄 반지 껴 보게 해주셨잖아요.”','“하나 씨, 맞죠?”'][step-1]
 if(custom&&second)$('line').textContent='확인한 약속'
 $('again').hidden=!step
 $('event').hidden=!second
 const more=step>0&&!custom&&step<4
 $('next').textContent=!step?'대화 시작　→':more?(step===3?'하나 씨 맞아요　→':'다음 대화　→'):!card?'다시 시작':!rows?'다시 보기':second||!task?'숨기기':'반지 탭하기　◎'
 $('help').textContent=!step?'예시 대화를 한 줄씩 읽고 안경에 어떤 단서가 뜨는지 보세요.':more?(step===3?'반지 이야기가 일치합니다. 상대가 맞는지 확인해 주세요.':'같은 행사에서 두 사람을 만났어요. 단서가 더 필요합니다.'):!card?'90초가 지나 화면에서 지웠습니다.':!rows?'다시 누르면 첫 장을 볼 수 있어요.':second?'직접 고른 날짜로 일정 파일을 받을 수 있어요. 초대는 보내지 않습니다.':task?'반지를 한 번 눌러 지난 약속을 확인하세요.':'약속을 따로 입력하면 두 번째 장에 표시합니다.'
 if(card)timer=setTimeout(paint,Math.max(10,(rows?session.until:card.expires)-now+5))
}
function show(pages){const now=Date.now();session.load({pages,expires:now+90000},now);paint()}
$('again').onclick=()=>{step=0;custom=false;task='';session.clear();$('date').value='';$('captions').value=$('promise').value=$('error').textContent='';paint()}
$('next').onclick=()=>{
 if(!custom&&step<4){step++;task=step===4?story.promise:'';show(reunionFrames()[step-1])}
 else if(!session.card)$('again').click()
 else {session.tap(Date.now());paint()}
}
$('custom').onclick=()=>{
 try{
  const value=$('promise').value.trim(),pages=glance($('captions').value.split('\n'),value)
  if(!pages.length){$('error').textContent='자기소개에서 이름 하나를 확인할 수 있어야 합니다.';return}
  custom=true;step=1;task=value;$('date').value='';$('error').textContent='';show(pages)
  document.querySelector('details').open=false;$('stage').scrollIntoView()
 }catch{$('error').textContent='약속을 더 짧게 적어 주세요.'}
}
$('event').onsubmit=e=>{e.preventDefault();const rows=session.rows(Date.now());if(rows&&session.index===1)downloadEvent({person:rows[0],promise:task,day:$('date').value})}
paint()
