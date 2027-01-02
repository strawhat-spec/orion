'use strict'
const storageKey='orion.workspace.v1'
// Browser-only recovery; drafts are separate from submitted workspace data.
const draftPrefix=storageKey+'.draft.'
function draftNotice(message){
  const target=document.getElementById('draftStatus')||document.getElementById('status')
  if(target)target.textContent=message
  const comparison=document.getElementById('draftCompare')
  if(comparison)comparison.open=false
}
// Compare the exact saved value last loaded by this editor, separately per draft.
const draftBaseline=new Map()
const retryOwners=new Map()
function bindRetryDraft(run){
  const legacy='retry-'+run.id+'-'+run.revision
  let key=run.instance?legacy+'-'+run.instance:legacy
  // Keep older unfinished edits accessible under their original storage key.
  try{
    if(localStorage.getItem(draftPrefix+legacy)!==null)key=legacy
  }catch{}
  retryOwners.set(key,{id:run.id,revision:run.revision,instance:run.instance})
  return key
}
function retryAvailable(key){
  const owner=retryOwners.get(key)
  if(!owner)return true
  const run=JSON.parse(localStorage.getItem(storageKey))?.runs.find(r=>r.id===owner.id)
  if(run&&run.instance===owner.instance&&run.revision===owner.revision&&['Rejected','Failed'].includes(run.status))return true
  draftNotice('Retry no longer available. Your edits were not saved. Copy them before reloading.')
  return false
}
function draftRead(key,validate,preview=false){
  try{
    if(!retryAvailable(key))return undefined
    const raw=localStorage.getItem(draftPrefix+key)
    const value=JSON.parse(raw)
    if(validate&&raw!==null&&!validate(value))throw Error('Invalid draft')
    if(!preview)draftBaseline.set(key,raw)
    return value
  }catch{draftNotice('Saved draft unavailable.');return undefined}
}
function draftCurrent(key){
  if(draftBaseline.has(key)&&localStorage.getItem(draftPrefix+key)===draftBaseline.get(key))return true
  draftNotice('Draft changed in another tab or storage is unavailable. Copy your edits, then use Load saved draft. Your changes here were not saved.')
  return false
}
function draftWrite(key,value,reviewed){
  try{
    if(!retryAvailable(key))return false
    const raw=JSON.stringify(value)
    if(raw.length>1200000)throw Error('Draft too large')
    if(reviewed!==undefined){
      if(localStorage.getItem(draftPrefix+key)!==JSON.stringify(reviewed)){
        draftNotice('Saved draft changed. Compare again before combining edits.')
        return false
      }
    }else if(!draftCurrent(key))return false
    localStorage.setItem(draftPrefix+key,raw)
    draftBaseline.set(key,raw)
    draftNotice('Unsubmitted draft saved on this device.')
    return true
  }catch{draftNotice('Latest draft not saved. Copy your input before leaving.');return false}
}
function draftRemove(key,expected){
  try{
    if(expected===undefined&&!retryAvailable(key))return false
    if(!draftCurrent(key))return false
    const raw=draftBaseline.get(key)
    if(expected!==undefined&&raw!==null&&raw!==JSON.stringify(expected))return false
    localStorage.removeItem(draftPrefix+key)
    draftBaseline.set(key,null)
    return true
  }catch{draftNotice('Could not clear draft storage.');return false}
}
function draftClear(){
  for(const key of Object.keys(localStorage))if(key.startsWith(draftPrefix))localStorage.removeItem(key)
}
function requireInput(ok,message){if(!ok)throw Error(message)}
function localTime(){return new Date().toISOString().slice(0,19).replace('T',' ')}
async function api(route='state',data,draft){
  const execute=async()=>{
    // Recheck after waiting for the workspace lock, before recording a run.
    // The editor may have changed while this submission waited for the workspace.
    if(draft?.isCurrent)requireInput(draft.isCurrent(),'Editor changed while waiting. Review your edits and submit again.')
    if(draft)requireInput(retryAvailable(draft.key)&&draftCurrent(draft.key),'Draft changed in another tab. Copy your edits and load the saved draft before submitting.')
    const raw=localStorage.getItem(storageKey)
    const db=raw?JSON.parse(raw):{runs:[]}
    const result=await processRequest(db,route,data)
    if(['state', 'trace'].includes(route))return result
    const updated=JSON.stringify(db)
    if(updated!==raw){
      requireInput(updated.length<1800000,'Local storage limit reached. Export your work before clearing it.')
      localStorage.setItem(storageKey,updated)
      dispatchEvent(new Event('workspace-saved'))
    }
    if(draft)draftRemove(draft.key,draft.submitted)
    return result
  }
  requireInput(navigator.locks,'Please use a browser with Web Locks over HTTPS.')
  return navigator.locks.request(storageKey,execute)
}
document.getElementById('eraseLocal').onclick=async()=>{
  if(confirm('Permanently clear this app’s saved data in this browser?')){
    await navigator.locks.request(storageKey,()=>{localStorage.removeItem(storageKey);localStorage.removeItem(storageKey+'.templates');draftClear()})
    location.assign('/')
  }
}
addEventListener('storage',event=>{
  if(event.key===storageKey)document.getElementById('status').textContent='Data changed in another tab. Reload to see the latest version.'
})
function rankEvidence(db,run){
 // Match the local Python verifier's evidence threshold.
 const stop=new Set(['the','and','for','what','are','about'])
 const keywords=s=>new Set((s.toLowerCase().match(/[\p{L}\p{N}_]{3,}/gu)||[]).filter(word=>!stop.has(word)))
 // Branch drafts include generated citation prefixes. Preserve the original
 // notes for inspection, but never count those line numbers as evidence.
 const inherited=new Set()
 for(let ref=run.parent;ref;){
   const parent=db.runs.find(r=>r.id===ref.id)
   if(!parent||parent.revision!==ref.revision||parent.id>=run.id)break
   for(const line of parent.draft.split('\n'))inherited.add(line)
   ref=parent.parent
 }
 function evidence(text){
   while(inherited.has(text)&&/^\[\d+\] /.test(text))text=text.slice(text.indexOf(' ')+1)
   return text
 }
 const goal=keywords(run.goal)
 const unique=new Set(),lines=[]
 const source=run.notes.split('\n')
 let matches=0
 source.forEach((line,i)=>{
   const text=line.trim()
   const passage=evidence(text)
   if(!passage||unique.has(passage))return
   unique.add(passage)
   let score=0
   for(const word of keywords(passage))if(goal.has(word))score++
   if(score){
     matches++
     const pos=lines.findIndex(x=>score>x.score)
     if(pos>=0)lines.splice(pos,0,{text,score,index:i+1})
     else if(lines.length<5)lines.push({text,score,index:i+1})
     if(lines.length>5)lines.pop()
   }
 })
 const chosen=lines
 requireInput(chosen.every(x=>source[x.index-1].trim()===x.text),'Invalid line reference')
 const covered=new Set(chosen.flatMap(x=>[...keywords(evidence(x.text))].filter(w=>goal.has(w))))
 run.missingTerms=[...goal].filter(w=>!covered.has(w))
 run.ranking=chosen.map(({index,score})=>({line:index,score,terms:goal.size}))
 run.draft=chosen.map(x=>'['+x.index+'] '+x.text).join('\n')
 return matches
}
function reviewEvidence(db,run){
 const checked={...run}
 rankEvidence(db,checked)
 return {...run,ranking:checked.ranking,missingTerms:checked.missingTerms,
   evidenceChanged:checked.draft!==run.draft}
}
// Clearing a workspace resets numeric IDs. Keep stale controls bound to the reviewed run.
function checkIdentity(run,data){
 if(Object.hasOwn(data,'instance'))requireInput((run?.instance??null)===data.instance,'Run replaced in another tab. Reload before reviewing.')
}
function processRequest(db,route,data,parentRef){
 if(route==='state')return db.runs.map(({id,revision,goal,status})=>({id,revision,goal,status}))
 if(route==='branch'){
   const parent=db.runs.find(r=>r.id===data.id)
   checkIdentity(parent,data)
   requireInput(parent&&parent.status==='Approved'&&parent.revision===data.revision,
     'Only the current approved revision can start a dependent run.')
   requireInput(typeof data.goal==='string'&&data.goal.trim(),'Enter a goal for the new run.')
   // Read the approved output under the same lock as the child insertion.
   return processRequest(db,'runs',{goal:data.goal,notes:parent.draft},{id:parent.id,revision:parent.revision})
 }
 const first=route==='runs'
 const run=first?{instance:crypto.randomUUID(),id:db.runs.length+1,goal:data.goal.trim(),revision:0,trace:[]}:db.runs.find(x=>x.id===data.id)
 requireInput(run,'Run no longer exists.')
 if(!first)checkIdentity(run,data)
 if(parentRef)run.parent=parentRef
 if(route==='trace'&&run.parent)return {run:reviewEvidence(db,run),trace:run.trace}
 const log=(agent,message)=>run.trace.push({agent,message,created:localTime()})
 if(route!=='trace'&&!first)requireInput(run.revision===data.revision,'Revision changed. Reload the run.')
 if(first||route==='retry'){
   requireInput(first||(['Failed','Rejected'].includes(run.status)&&run.revision<5),'Retry unavailable. Start a new run.')
   requireInput(run.goal&&run.goal.length<=300&&data.notes.trim()&&data.notes.length<=64000,'Provide a goal (300 characters max) and notes (64000 max).')
   run.revision++;run.notes=data.notes
   const matches=rankEvidence(db,run)
   log('Planner','Revision '+run.revision+' · '+run.goal)
   log('Research',matches+' distinct matching lines')
   log('Analysis','Selected '+run.ranking.length+' by word overlap')
   log('Verifier','Checked references against the saved notes. Review factual accuracy separately.')
   run.status=run.ranking.length?'Pending':'Failed'
   log('Reporter',run.draft?'Ready for review':'No matches. Include terms from the goal.')
   if(first)db.runs.unshift(run)
 }else if(route==='decision'){
   requireInput(run.status==='Pending'&&['Approved','Rejected'].includes(data.decision),'Run is no longer pending.')
   if(run.parent&&data.decision==='Approved'){
     requireInput(!reviewEvidence(db,run).evidenceChanged,'Draft evidence changed. Reject and retry before approval.')
   }
   run.status=data.decision;log('Human',run.status)
 }else if(route==='export'){
   requireInput(run.status==='Approved','Approve the current draft first.')
   log('Reporter','Approved text exported.')
   return {text:run.goal+'\nRevision '+run.revision+'\n'+run.draft+'\n\nSources\n'+run.notes}
 }
 return {run,trace:run.trace}
}

// Search saved passages on demand. Keep the normal history filter independent.
function installSemanticSearch(){
 const quick=document.getElementById('quickSearch')
 if(!quick)return
 const node=(tag,text='')=>{
   const el=document.createElement(tag)
   el.textContent=text
   return el
 }
 const panel=node('details'),field=node('input'),label=node('label','Find source lines in saved runs')
 panel.id='semanticSearch'
 field.type='search'
 field.maxLength=400
 field.autocomplete='off'
 field.placeholder='e.g. travel arrangements'
 label.append(field)
 const start=node('button','Search by meaning'),stop=node('button','Cancel search')
 start.type=stop.type='button'
 stop.className='minor'
 stop.hidden=true
 const status=node('p'),results=node('ol')
 status.setAttribute('role','status')
 results.setAttribute('aria-label','Closest saved passages')
 panel.append(node('summary','Search by meaning'),node('p','Compare up to 100 passages from recent runs. This search does not change drafts or approvals. First use downloads about 34 MB. Your search and saved data stay on this device.'),label,start,stop,status,results)
 quick.before(panel)
 function* passages(item){
   if(typeof item.notes!=='string')return
   const lines=item.notes.split('\n')
   for(let line=0;line<lines.length;line++){
     const note=lines[line].trim()
     for(let i=0;i<note.length;i+=400){
       const text=note.slice(i,i+400).trim()
       if(text)yield {id:item.id,title:'Run #'+item.id+' · Revision '+item.revision+' · Line '+(line+1),text}
     }
   }
 }
 function collect(db){
   const rows=[]
   // Give recent entries a first pass before taking more text from a long entry.
   let sources=(db.runs||[]).slice(0,100).map(passages)
   while(sources.length&&rows.length<100){
     const next=[]
     for(const source of sources){
       const step=source.next()
       if(step.done)continue
       rows.push(step.value)
       if(rows.length===100)break
       next.push(source)
     }
     sources=next
   }
   return rows
 }
 let active=null
 function clear(message=''){
   active?.abort()
   active=null
   results.replaceChildren()
   status.textContent=message
   start.disabled=false
   stop.hidden=true
 }
 function changed(){
   if(active||results.childElementCount)clear('History changed. Search again for current results.')
 }
 addEventListener('storage',event=>{
   if(event.key===storageKey||event.key===null)changed()
 })
 addEventListener('workspace-saved',changed)
 addEventListener('pagehide',()=>clear())
 field.oninput=()=>clear()
 field.onkeydown=event=>{
   if(event.isComposing)return
   if(event.key==='Enter'){event.preventDefault();start.click()}
   if(event.key==='Escape'&&active){event.preventDefault();stop.click()}
 }
 stop.onclick=()=>{clear('Search cancelled.');field.focus()}
 panel.ontoggle=()=>{if(!panel.open)clear()}
 start.onclick=async()=>{
   clear()
   const query=field.value.trim()
   if(!query){status.textContent='Enter a search phrase.';field.focus();return}
   const task=new AbortController()
   active=task
   try{
     const raw=localStorage.getItem(storageKey)
     const rows=collect(JSON.parse(raw)||{})
     if(!rows.length){status.textContent='No saved sources yet. Start a workflow with source notes first.';return}
     start.disabled=true
     stop.hidden=false
     status.textContent='Loading local search and comparing passages…'
     const {rank}=await import('/smart.mjs')
     if(task.signal.aborted)return
     const matches=await rank(query,rows.map(row=>row.text),task.signal)
     if(task.signal.aborted)return
     if(localStorage.getItem(storageKey)!==raw){changed();return}
     const focus=matches.slice(0,5).map(m=>rows[m.index])
     const actions=focus.filter(r=>/\b(must|todo|due|urgent|needs? to|follow up|deadline|by tomorrow)\b/i.test(r.text))
     const lead=actions[0]||focus[0]
     const brief=(actions.length?'Action cue':'Key source')+' · '+lead.title+' — '+lead.text.slice(0,140)+(lead.text.length>140?'…':'')
     for(const {index} of matches.slice(0,5)){
       const {id,title,text}=rows[index]
       const li=node('li'),show=node('button','Filter to run #'+id)
       show.type='button'
       show.className='minor'
       show.onclick=async()=>{
         try{
           await refresh()
           if(!li.isConnected)return
           if(localStorage.getItem(storageKey)!==raw){changed();return}
           document.getElementById('quickScope').value=''
           quick.value='#'+id
           quick.dispatchEvent(new Event('input'))
           quick.focus()
         }catch{clear('Cannot open this entry. Refresh the page.')}
       }
       li.append(node('strong',title),node('p',text),show)
       results.append(li)
     }
     status.textContent='Compared '+rows.length+' passages. '+brief
   }catch{
     if(!task.signal.aborted)clear('Search unavailable. Check your connection and retry, or use the standard filter.')
   }finally{
     if(active===task){
       active=null
       start.disabled=false
       stop.hidden=true
     }
   }
 }
}
installSemanticSearch()
