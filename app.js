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
      control.disabled = false;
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
function applySearch(){
  const term=$('quickSearch').value.trim().toLowerCase()
  const scope=$('quickScope').value
  let matches=0
  for(const [node,item] of quickIndex){
    const found=/^#\d+$/.test(term)?item.id===term:item.text.includes(term)
    const show=found&&(!scope||item.scope===scope)
    node.style.display=show?'':'none'
    if(show)matches++
  }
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
function applyConfig(d){
  $('goal').value=d.goal
  $('notes').value=d.notes
}
function recoverConfig(key,fallback){
  const d=recovering?draftRead(key):null
  const valid=d&&typeof d.goal==='string'&&d.goal.length<=300&&typeof d.notes==='string'&&d.notes.length<=64000
  applyConfig(valid?d:fallback)
  if(recovering)draftNotice(valid?'Unsubmitted '+(key==='workflow'?'workflow':'retry')+' draft restored.':'Unsubmitted edits can be recovered on this browser.')
}
if(recovering){
  recoverConfig(draftKey,defaultConfig)
  for(const id of ['goal','notes'])$(id).addEventListener('input',()=>draftWrite(draftKey,config()))
  $('discardDraft').onclick=()=>{if(!draftRemove(draftKey))return;recoverConfig(draftKey,draftFallback);draftNotice('Current draft discarded.')}
}
async function refresh(){
  const list=await api();
  $('count').textContent=list.length+' recent runs';
  $('runs').replaceChildren();
  quickIndex.clear()
  for(const r of list){
    const entry=button('#'+r.id+' · '+r.status+' · '+r.goal,async()=>show(await api('trace',{id:r.id})))
    indexEntry(entry,r.id,[r.goal,r.status,'revision '+r.revision],r.status)
    $('runs').append(entry)
  }
  applySearch()
}
async function show({run,trace}){
  const {id,revision,status}=run;
  if(!['Rejected','Failed'].includes(status)&&draftKey!=='workflow'){
    draftKey='workflow';draftFallback=defaultConfig;recoverConfig(draftKey,defaultConfig)
  }
  $('results').replaceChildren();
  const row=card('results','#'+id+' · '+status+' · revision '+revision,run.draft||run.goal);
  if(run.ranking?.length){
    const why=el('details')
    why.append(el('summary','Why these lines?'))
    why.append(el('p','Ranked by distinct goal words found in each line. Ties keep source order.'))
    for(const item of run.ranking){
      why.append(el('p','Line '+item.line+' · '+item.score+' of '+item.terms+' goal words'))
    }
    if(Array.isArray(run.missingTerms))why.append(el('p',run.missingTerms.length?
      'Goal words absent from selected lines: '+run.missingTerms.join(', '):
      'All goal words appear in the selected lines.'))
    row.append(why)
  }
  if(status==='Pending') for(const decision of ['Approved','Rejected']){
    row.append(button(decision,async()=>show(await api('decision',{id,revision,decision}))));
  }
  if(status==='Approved') row.append(button('Export report',async()=>{
    const data=await api('export',{id,revision});
    save('run-'+id+'.txt',data.text);
    await show(await api('trace',{id}));
  }));
  if(['Rejected','Failed'].includes(status)){
    draftKey='retry-'+id+'-'+revision
    draftFallback={goal:run.goal,notes:run.notes}
    recoverConfig(draftKey,draftFallback)
    row.append(button('Retry with edited notes',async()=>{
      const submitted=config(),key='retry-'+id+'-'+revision
      const next=await api('retry',{id,revision,notes:submitted.notes})
      if(recovering)draftRemove(key,submitted)
      draftKey='workflow';draftFallback=defaultConfig
      await show(next)
    }));
  }
  $('trace').replaceChildren();
  $('phase').textContent='Run '+id+' / '+status;
  for(const [i,e] of trace.entries()) card('trace',e.agent+' · '+e.created,e.message).style.animationDelay=(i*80)+'ms';
  stages(trace);
  await refresh();
}
bind('run',async()=>{
  const submitted=config(),key=draftKey
  const result=await api('runs',submitted)
  if(recovering)draftRemove(key,submitted)
  draftKey='workflow';draftFallback=defaultConfig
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
