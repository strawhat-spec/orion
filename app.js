'use strict';
const $ = id => document.getElementById(id);
const el = (tag, text = '') => {
  const item = document.createElement(tag);
  item.textContent = text;
  return item;
};
async function api(route = 'state', data) {
  const res = await fetch('/api/' + route, data === undefined ? {} : {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data)
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.error || 'Unable to process request');
  return result;
}
function bind(control, action) {
  if (typeof control === 'string') control = $(control);
  control.onclick = async () => {
    control.disabled = true;
    $('status').textContent = 'Working…';
    try {
      const message = await action();
      $('status').textContent = typeof message === 'string' ? message : 'Updated';
    } catch (err) {
      $('status').textContent = err.message;
    } finally {
      control.disabled = control.getAttribute('aria-disabled') === 'true';
    }
  };
}
function button(text, action) {
  const b = el('button', text);
  b.className = 'minor';
  bind(b, action);
  return b;
}
function card(id, heading, text) {
  const item = el('article');
  item.append(el('h3', heading), el('p', text));
  $(id).append(item);
  return item;
}
function bytes(file) {
  if (file.size > 5242880) throw Error('Choose a file up to 5 MiB');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(Error('File read failed'));
    reader.readAsDataURL(file);
  });
}
function save(name, content, type = 'text/plain') {
  const link = el('a');
  link.href = URL.createObjectURL(new Blob([content], {type}));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
// Filter loaded entries in place so the editor and its focus survive a search.
const quickIndex=new Map()
function indexEntry(node,id,terms,scope){
  quickIndex.set(node,{id:'#'+id,text:terms.join(' ').toLowerCase(),scope:String(scope)})
}
const analytics=el('details'),metrics=el('div'),downloadMetrics=el('button','Download run statistics')
analytics.id='analytics'
analytics.append(el('summary','Workflow analytics'),metrics,downloadMetrics)
$('runs').before(analytics)
function summarizeRuns(visible){
  const statuses={Approved:0,Rejected:0,Pending:0,Failed:0}
  let revised=0,retries=0
  for(const run of visible){
    if(Object.hasOwn(statuses,run.status))statuses[run.status]++
    if(run.revision>1){revised++;retries+=run.revision-1}
  }
  const reviewed=statuses.Approved+statuses.Rejected
  const approval=reviewed?Math.round(1000*statuses.Approved/reviewed)/10:null
  metrics.replaceChildren(el('p',visible.length+' visible '+(visible.length===1?'run':'runs')+' · '+revised+' revised · '+retries+(retries===1?' retry':' retries')))
  metrics.append(el('p',reviewed?approval+'% approved among '+reviewed+(reviewed===1?' decided run':' decided runs'):'No approval decisions in this view.'))
  for(const [status,count] of Object.entries(statuses)){
    const bar=el('progress')
    bar.max=visible.length||1
    bar.value=count
    bar.style.width='100%'
    bar.setAttribute('aria-label',status+' runs')
    metrics.append(el('small',status+' · '+count),bar)
  }
  downloadMetrics.disabled=!visible.length
  downloadMetrics.onclick=()=>save('workflow-statistics.json',JSON.stringify({
    visibleRuns:visible.length,statuses,revised,retries,decidedRuns:reviewed,approvalPercent:approval
  },null,2),'application/json')
}
function applySearch(){
  const term=$('quickSearch').value.trim().toLowerCase()
  const scope=$('quickScope').value
  let matches=0
  const visible=[]
  for(const [node,item] of quickIndex){
    const found=/^#\d+$/.test(term)?item.id===term:item.text.includes(term)
    const show=found&&(!scope||item.scope===scope)
    node.style.display=show?'':'none'
    if(show){matches++;visible.push(item.run)}
  }
  summarizeRuns(visible)
  $('quickCount').textContent=(matches||!quickIndex.size)?matches+' of '+quickIndex.size+' runs':'No matching runs'
}
$('quickSearch').oninput=applySearch
$('quickScope').onchange=applySearch
$('quickReset').onclick=()=>{
  $('quickSearch').value=''
  $('quickScope').value=''
  applySearch()
  $('quickSearch').focus()
}
const recovering=typeof draftRead==='function'
const config=()=>({goal:$('goal').value,notes:$('notes').value})
const defaultConfig=config()
let draftKey='workflow',draftFallback=defaultConfig
// Keep the textarea as the canonical source for drafts, templates and runs.
const builder=el('details'),cards=el('div'),notes=$('notes')
builder.id='sourceBuilder'
builder.append(el('summary','Arrange sources'),cards)
notes.parentElement.after(builder)
function renderSources(){
  if(!builder.open)return
  cards.replaceChildren()
  const lines=notes.value.split('\n')
  if(lines.length>100){
    cards.append(el('p','Use the text editor above for more than 100 lines.'))
    return
  }
  function commit(focus){
    notes.value=lines.join('\n')
    notes.dispatchEvent(new Event('input'))
    cards.querySelectorAll('input')[focus]?.focus()
  }
  function control(label,action,disabled=false){
    const item=el('button',label)
    item.type='button'
    item.className='minor'
    item.disabled=disabled
    item.onclick=action
    return item
  }
  lines.forEach((text,i)=>{
    const card=el('article'),input=el('input')
    input.value=text
    input.setAttribute('aria-label','Source line '+(i+1))
    input.oninput=()=>{
      lines[i]=input.value
      notes.value=lines.join('\n')
      if(recovering)saveConfig()
    }
    const move=j=>{
      const [value]=lines.splice(i,1)
      lines.splice(j,0,value)
      commit(j)
    }
    card.append(el('small','Source '+(i+1)),input,
      control('Move up',()=>move(i-1),!i),
      control('Move down',()=>move(i+1),i===lines.length-1),
      control('Remove',()=>{
        if(lines[i].trim()&&!confirm('Remove source line '+(i+1)+' from this draft?'))return
        lines.splice(i,1)
        commit(Math.max(0,Math.min(i,lines.length-1)))
      }))
    cards.append(card)
  })
  cards.append(control('Add source line',()=>{lines.push('');commit(lines.length-1)},lines.length>=100))
}
builder.ontoggle=renderSources
notes.addEventListener('input',renderSources)
function applyConfig(d){
  $('goal').value=d.goal
  $('notes').value=d.notes
  renderSources()
}
function draftLimits(d){
  return d.goal.length>300||d.notes.length>64000
    ?' Shorten the goal to 300 characters and sources to 64,000 before running or exporting.':''
}
function saveConfig(){
  const value=config()
  if(draftWrite(draftKey,value)&&draftLimits(value))draftNotice('Draft saved.'+draftLimits(value))
}
const validDraft=d=>d&&typeof d.goal==='string'&&typeof d.notes==='string'&&JSON.stringify(d).length<=1200000
function installDraftComparison(){
  const panel=el('details'),view=el('div')
  panel.id='draftCompare'
  panel.append(el('summary','Compare saved draft'),view)
  $('draftStatus').before(panel)
  panel.ontoggle=()=>{
    view.replaceChildren()
    if(!panel.open)return
    // Reading for comparison must never grant permission to overwrite another editor.
    const saved=draftRead(draftKey,validDraft,true)
    if(!saved){
      view.textContent=saved===null?'No saved draft for this editor.':'Saved draft unavailable.'
      return
    }
    const current=config(),key=draftKey
    for(const [field,label] of [['goal','Goal differs'],['notes','Sources differ']]){
      if(saved[field]===current[field])continue
      const value=el('textarea')
      value.readOnly=true
      value.rows=field==='goal'?2:6
      value.value=saved[field]
      value.setAttribute('aria-label','Saved '+field)
      const use=el('button',field==='goal'?'Use saved goal':'Use saved sources')
      use.type='button'
      use.className='minor'
      use.onclick=()=>{
        const choice=field==='goal'?'the saved goal and your current sources':'your current goal and the saved sources'
        if(!confirm('Replace the shared draft with '+choice+'? This also replaces your editor contents.'))return
        if(key!==draftKey||JSON.stringify(config())!==JSON.stringify(current)){
          draftNotice('Editor changed. Compare again before combining edits.')
          return
        }
        const merged={...current,[field]:saved[field]}
        if(!draftWrite(key,merged,saved))return
        applyConfig(merged)
        draftNotice('Combined draft saved on this device.'+draftLimits(merged))
      }
      view.append(el('p',label+' · Saved version'),value,use)
    }
    if(!view.childElementCount)view.textContent='Saved draft matches this editor.'
  }
  addEventListener('storage',event=>{
    if(event.key===null||event.key===draftPrefix+draftKey)panel.open=false
  })
}
function recoverConfig(key,fallback,keepOnError=false){
  const d=recovering?draftRead(key,validDraft):null
  if(d===undefined&&keepOnError){draftNotice('Cannot load saved draft. Your edits are unchanged.');return}
  const valid=validDraft(d)
  applyConfig(valid?d:fallback)
  if(recovering)draftNotice(valid?'Unsubmitted '+(key==='workflow'?'workflow':'retry')+' draft restored.'+draftLimits(d):'Unsubmitted edits can be recovered on this browser.')
}
if(recovering){
  recoverConfig(draftKey,defaultConfig)
  installTemplates()
  installDraftBackup()
  installDraftComparison()
  const load=el('button','Load saved draft')
  load.type='button'
  load.id='loadSavedDraft'
  load.className='minor'
  load.onclick=()=>{
    if(confirm('Replace your edits with the latest saved draft on this device? If it was removed, the original values will be restored.')){
      recoverConfig(draftKey,draftFallback,true)
    }
  }
  $('discardDraft').before(load)
  for(const id of ['goal','notes'])$(id).addEventListener('input',saveConfig)
  $('discardDraft').onclick=()=>{if(!draftRemove(draftKey))return;recoverConfig(draftKey,draftFallback);draftNotice('Current draft discarded.')}
}
function installDraftBackup(){
  const panel=el('details'),file=el('input'),notice=el('p')
  panel.id='draftBackup'
  file.type='file'
  file.accept='.json,application/json'
  file.setAttribute('aria-label','Workflow backup file')
  notice.setAttribute('role','status')
  const format='orion.workflow.v1'
  function valid(data){
    return data?.format===format&&typeof data.goal==='string'&&data.goal.length<=300&&
      !/[\r\n]/.test(data.goal)&&typeof data.notes==='string'&&data.notes.length<=64000
  }
  const download=el('button','Download draft JSON')
  download.type='button'
  download.onclick=()=>{
    const data={format,...config()}
    if(!valid(data)){notice.textContent='Limit the goal to 300 characters and sources to 64,000.';return}
    save('orion-draft.json',JSON.stringify(data,null,2),'application/json')
    notice.textContent='Draft download requested.'
  }
  const restore=el('button','Restore workflow draft')
  restore.type='button'
  restore.onclick=async()=>{
    const chosen=file.files[0]
    if(!chosen){notice.textContent='Choose an ORION draft JSON file.';return}
    if(chosen.size>512*1024){notice.textContent='Choose a backup up to 512 KiB.';return}
    restore.disabled=file.disabled=true
    try{
      const data=JSON.parse(await chosen.text())
      if(!valid(data))throw Error()
      if(draftKey!=='workflow'){notice.textContent='Finish the retry or reopen the studio before restoring.';return}
      if(!confirm('Replace the current workflow draft with the goal and sources in this file?')){
        notice.textContent='Draft unchanged.'
        return
      }
      const value={goal:data.goal,notes:data.notes.replace(/\r\n?/g,'\n')}
      if(!draftWrite('workflow',value)){notice.textContent='Restore stopped. Check draft status.';return}
      applyConfig(value)
      file.value=''
      notice.textContent='Workflow draft restored. Review the goal and sources before running.'
    }catch{notice.textContent='Cannot read this ORION draft. Choose a valid backup.'}
    finally{restore.disabled=file.disabled=false}
  }
  panel.append(el('summary','Draft backup and recovery'),
    el('p','The file contains your goal and sources in plain text. Keep it private. Retry edits restore as a new workflow draft. Finishing a retry restores your separate workflow draft. Runs and decisions stay separate. Oversized drafts can be shortened after recovery. If another tab changes your draft, copy your edits and use Load saved draft, even offline.'),
    download,file,restore,notice)
  $('draftStatus').before(panel)
}
function installTemplates(){
  const key=storageKey+'.templates'
  const panel=el('details'),name=el('input'),list=el('select')
  name.placeholder='Template name'
  name.maxLength=60
  name.setAttribute('aria-label','Template name')
  list.setAttribute('aria-label','Saved templates')
  const read=()=>{
    const items=JSON.parse(localStorage.getItem(key)||'[]')
    if(!Array.isArray(items)||items.some(t=>!t||!['id','name','goal','notes'].every(k=>typeof t[k]==='string')))throw Error('Invalid template storage.')
    return items
  }
  function render(id){
    const items=read()
    list.replaceChildren()
    for(const item of items){
      const option=el('option',item.name)
      option.value=item.id
      list.append(option)
    }
    if(items.some(item=>item.id===id))list.value=id
    list.disabled=!items.length
    for(const action of [load,remove]){
      action.setAttribute('aria-disabled',String(!items.length))
      action.disabled=!items.length
    }
  }
  const add=button('Save as template',async()=>{
    const title=name.value.trim(),{goal,notes}=config()
    if(!title||!goal.trim()||!notes.trim()||goal.length>300||notes.length>64000)throw Error('Enter a name, a goal and valid sources.')
    await navigator.locks.request(storageKey,()=>{
      const items=read()
      if(items.length>=20)throw Error('Delete a template before saving more than 20.')
      if(items.some(t=>t.name.toLowerCase()===title.toLowerCase()))throw Error('Choose a different template name.')
      const id=crypto.randomUUID()
      localStorage.setItem(key,JSON.stringify([...items,{id,name:title,goal,notes}]))
      render(id);name.value=''
    })
    return 'Template saved on this device.'
  })
  const load=button('Use template',async()=>{
    const choice=read().find(t=>t.id===list.value)
    if(!choice)throw Error('Template unavailable. Reload this page.')
    if(draftKey!=='workflow')throw Error('Finish the retry or reopen the studio before loading a template.')
    if(!confirm('Replace the current workflow draft with this template?'))return 'Draft unchanged.'
    const value={goal:choice.goal,notes:choice.notes}
    if(!draftWrite('workflow',value))return 'Could not replace this draft. Check draft status.'
    applyConfig(value)
    return 'Template loaded. Review it before starting a workflow.'
  })
  const remove=button('Delete template',async()=>{
    const id=list.value
    if(!confirm('Delete this saved template? Current edits will stay.'))return 'Template kept.'
    await navigator.locks.request(storageKey,()=>{
      localStorage.setItem(key,JSON.stringify(read().filter(t=>t.id!==id)))
      render()
    })
    return 'Template deleted.'
  })
  panel.append(el('summary','Workflow templates'),el('p','Save a copy of your goal and all source lines in this browser.'),name,add,list,load,remove)
  $('run').after(panel)
  function syncTemplates(){
    try{render(list.value);panel.hidden=false}
    catch{panel.hidden=true;draftNotice('Templates unavailable.')}
  }
  addEventListener('storage',event=>{
    if(event.key===key||event.key===null)syncTemplates()
  })
  syncTemplates()
}
async function refresh(){
  const list=await api();
  $('count').textContent=list.length+' recent runs';
  $('runs').replaceChildren();
  quickIndex.clear()
  for(const r of list){
    const entry=button('#'+r.id+' · '+r.status+' · '+r.goal,async()=>show(await api('trace',{id:r.id})))
    indexEntry(entry,r.id,[r.goal,r.status,'revision '+r.revision],r.status)
    quickIndex.get(entry).run=r
    $('runs').append(entry)
  }
  applySearch()
}
function executionTimeline(trace){
  const panel=el('div'),revision=el('select'),stage=el('select'),info=el('p')
  panel.id='execution'
  $('execution')?.remove()
  $('trace').before(panel)
  let current='Earlier'
  const rows=trace.map((event,i)=>{
    const match=event.agent==='Planner'&&/^Revision (\d+)\b/.exec(event.message)
    if(match)current=match[1]
    return {...event,version:current,step:i+1}
  })
  function options(select,title,values){
    select.setAttribute('aria-label',title)
    const all=el('option','All '+title.toLowerCase())
    all.value=''
    select.append(all)
    for(const value of new Set(values)){
      const choice=el('option',select===revision?'Revision '+value:value)
      choice.value=value
      select.append(choice)
    }
  }
  options(revision,'Execution revisions',rows.map(r=>r.version))
  options(stage,'Execution stages',rows.map(r=>r.agent))
  const reset=el('button','Show full timeline')
  reset.className='minor'
  info.setAttribute('role','status')
  panel.append(revision,stage,reset,info)
  function draw(){
    $('trace').replaceChildren()
    const selected=rows.filter(r=>(!revision.value||revision.value===r.version)&&(!stage.value||stage.value===r.agent))
    info.textContent=selected.length+' of '+rows.length+' steps · UTC'
    for(const event of selected){
      const row=card('trace',event.step+' · '+event.agent+' · '+event.created,event.message)
      row.prepend(el('small','Revision '+event.version))
    }
  }
  revision.onchange=stage.onchange=draw
  reset.onclick=()=>{revision.value=stage.value='';draw()}
  draw()
}
function submission(key,submitted){
  return {key,submitted,isCurrent:()=>{
    const current=config()
    return draftKey===key&&current.goal===submitted.goal&&current.notes===submitted.notes
  }}
}
async function show({run,trace}){
  const {id,revision,status}=run;
  const ref={id,revision,instance:run.instance??null}
  if(!['Rejected','Failed'].includes(status)&&draftKey!=='workflow'){
    draftKey='workflow';draftFallback=defaultConfig;recoverConfig(draftKey,defaultConfig)
  }
  $('results').replaceChildren();
  const row=card('results','#'+id+' · '+status+' · revision '+revision,run.draft||run.goal);
  if(run.evidenceChanged)row.append(el('p','Saved draft differs from current evidence. Review the source notes before reuse.'))
  if(recovering&&run.parent){
    const parent=run.parent
    row.append(button('Source run #'+parent.id+' · revision '+parent.revision,
      async()=>show(await api('trace',{id:parent.id}))))
  }
  if(recovering&&status==='Approved'){
    const panel=el('details'),goal=el('input')
    goal.maxLength=300
    goal.value=run.goal
    goal.setAttribute('aria-label','Dependent run goal')
    const start=button('Start dependent run',async()=>{
      const child=await api('branch',{...ref,goal:goal.value})
      await show(child)
      return 'Created run #'+child.run.id+' from approved run #'+id+'.'
    })
    panel.append(el('summary','Branch from approved output'),
      el('p','Only the approved draft becomes the new source. Each branch has its own review and history.'),goal,start)
    row.append(panel)
  }
  if(run.ranking?.length){
    const why=el('details')
    why.append(el('summary','Why these lines?'))
    why.append(el('p','Ranked by distinct goal words found in each line. Short words under three characters and common terms such as “the” are excluded. Ties keep source order.'))
    for(const item of run.ranking){
      why.append(el('p','Line '+item.line+' · '+item.score+' of '+item.terms+' goal words'))
    }
    if(Array.isArray(run.missingTerms))why.append(el('p',run.missingTerms.length?
      'Goal words absent from selected lines: '+run.missingTerms.join(', '):
      'All goal words appear in the selected lines.'))
    row.append(why)
  }
  if(status==='Pending') for(const decision of ['Approved','Rejected']){
    row.append(button(decision,async()=>show(await api('decision',{...ref,decision}))));
  }
  if(status==='Approved') row.append(button('Export report',async()=>{
    const data=await api('export',ref);
    save('run-'+id+'.txt',data.text);
    await show(await api('trace',{id}));
  }));
  if(['Rejected','Failed'].includes(status)){
    const key=recovering?bindRetryDraft(run):'retry-'+id+'-'+revision
    draftKey=key
    draftFallback={goal:run.goal,notes:run.notes}
    recoverConfig(draftKey,draftFallback)
    row.append(button('Retry with edited notes',async()=>{
      const submitted=config()
      const next=await api('retry',{...ref,notes:submitted.notes},submission(key,submitted))
      // Let show() restore the independent workflow before autosave resumes.
      if(!recovering){draftKey='workflow';draftFallback=defaultConfig}
      await show(next)
    }));
  }
  $('trace').replaceChildren();
  $('phase').textContent='Run '+id+' / '+status;
  executionTimeline(trace)
  stages(trace);
  await refresh();
}
bind('run',async()=>{
  const submitted=config(),key=draftKey
  const result=await api('runs',submitted,submission(key,submitted))
  if(!recovering){draftKey='workflow';draftFallback=defaultConfig}
  await show(result)
});

refresh().catch(err => $('status').textContent = err.message);


function stages(trace){
  $('steps').replaceChildren();
  const roles={Planner:'Define the task',Research:'Match sources',Analysis:'Rank passages',Verifier:'Check citations',Reporter:'Prepare draft',Human:'Approve or reject'};
  Object.entries(roles).forEach(([name,description],i)=>{
    const activity=trace.filter(x=>x.agent===name);
    const b=el('button',(activity.length?'✓ ':'0'+(i+1)+'  ')+name);
    if(activity.length)b.className='done';
    b.style.animationDelay=i*100+'ms';
    b.onclick=()=>$('explain').textContent=name+' / '+(activity.at(-1)?.message||description);
    $('steps').append(b);
  });
  $('explain').textContent=trace.at(-1)?.message||'Select a stage to inspect its role. Local agents rank notes by keyword overlap.';
}
stages([]);
