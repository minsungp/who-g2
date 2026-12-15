// Local, deliberately conservative rules for first-person captions. No voice or face ID.
export const story={
  lines:["I'm Hana.",'I design jewelry at Forma.','We met at Seongsu Design Fair.','Remember that titanium ring we tried on at the fair?'],
  promise:'Send silver ring photos by Friday.'
}
const clean=s=>String(s).normalize('NFC').replace(/\s+/gu,' ').replace(/\p{C}/gu,'').trim().slice(0,240)
const trim=s=>Array.from(clean(s)).slice(0,/[가-힣]/.test(s)?17:30).join('')
export function clues(lines){
  const names=new Set()
  const facts=new Map()
  for(const raw of lines.slice(-30)){
    for(const sentence of clean(raw).split(/(?<=[.!?])\s+/u)){
      const s=sentence.replace(/[.!?]+$/,'')
      const name=s.match(/^(?:I['’]m|I am|My name is) ([A-Z][a-z'-]+(?: [A-Z][a-z'-]+){0,2})$/)?.[1]
        ??s.match(/^(?:저는|제 이름은|전)\s*([가-힣]{2,5}?)(?:입니다|이에요|예요|라고 합니다)$/)?.[1]
      if(name&&!/^(?:Here|Happy|Ready|Fine|Sorry|Good|Great|Back|Thanks|Excited|Lost|Okay|New|Glad|Sure|Nice|From|Busy|Tired|Late|Interested|Grateful|Available|Right|Curious|Done|Free|Hungry|Well|Early|Cold|Hot|Home|Sick|Confused|Waiting|Going|Just|Looking|Trying|Visiting|Working|Speaking|Leaving|Not|Still|Also|With|In|At|On|The|A|An)(?: |$)/.test(name))names.add(trim(name))
      let m
      if((m=s.match(/^I design jewelry at (.+)$/i)))facts.set('role','Jewelry designer at '+m[1])
      else if((m=s.match(/^I (?:work|teach|study|design|build|run|lead|make|research) .+$/i)))facts.set('role',s)
      else if((m=s.match(/^(?:I['’]m|I am) an? (.+)$/i)))facts.set('role',m[1])
      else if((m=s.match(/^We met (?:at|in) (.+)$/i)))facts.set('where',m[1])
      else if((m=s.match(/^Remember (?:that |the )?(.+?) (?:we |at the )/i)))facts.set('topic',m[1])
      else if(/에서 .+(?:해요|합니다|있어요|있습니다|만들어요)$/.test(s))facts.set('role',sentence)
      else if(/에서 (?:처음 )?만났/.test(s))facts.set('where',s.split('에서')[0])
    }
  }
  return names.size===1?[...names,...[...facts.values()].slice(0,3).map(trim)]:[]
}
export function glance(lines,promise=''){
  const first=clues(lines)
  if(!first.length)return []
  const task=clean(promise)
  if(!task)return [first]
  const rows=[first[0],/[가-힣]/.test(task)?'약속':'Follow-up']
  let line=''
  for(const word of task.split(' ')){
    if(line&&trim(line+' '+word)!==line+' '+word){rows.push(line);line=''}
    if(trim(word)!==word)throw Error('Shorten the follow-up')
    line=line?line+' '+word:word
  }
  if(line)rows.push(line)
  if(rows.length>6)throw Error('Shorten the follow-up')
  return [first,rows]
}

// A fictional reunion. A place alone must never unlock a person's private task.
export const reunion={
 lines:['We met at the design fair in Seoul.','Last Friday?','You let me try on that titanium ring.','Hana?'],
 notes:[{name:'Hana',place:'Design fair in Seoul',when:'Last Friday',topic:'titanium ring',promise:story.promise},
        {name:'Jay',place:'Design fair in Seoul',when:'Last Friday',topic:'silver bracelet',promise:'Share the booth map.'}]
}
export function recallClues(lines,notes,confirmed=''){
 const text=lines.map(clean).join(' ').toLowerCase()
 const fields=['place','when','topic']
 const matches=notes.map(note=>({note,found:fields.filter(k=>note[k]&&text.includes(note[k].toLowerCase()))}))
 const count=Math.max(0,...matches.map(m=>m.found.length))
 if(!count)return []
 const best=matches.filter(m=>m.found.length===count)
 const shared=best[0].found.filter(k=>best.every(m=>m.found.includes(k)&&m.note[k]===best[0].note[k]))
 const {note}=best[0],facts=shared.map(k=>trim(note[k]))
 if(best.length!==1||count<2)return [['Past conversations',...facts]]
 if(confirmed!==note.name)return [[trim(note.name)+'?',...facts]]
 const pages=glance(['My name is '+note.name+'.'],note.promise)
 if(!pages.length)return []
 return [[trim(note.name),...facts],...pages.slice(1)]
}
export const reunionFrames=()=>reunion.lines.map((_,i)=>recallClues(reunion.lines.slice(0,i+1),reunion.notes,i===3?'Hana':''))
