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

const route=location.pathname.slice(1);
const feedback=message=>$('status').textContent=message;
function option(select,label,value){
  const opt=el('option',label); opt.value=value; select.append(opt);
}
function renderList(items,draw){
  $('list').replaceChildren();
  for(const item of items)draw(item);
}
async function start(){
  const state=await api();

  function render(){
    const query=($('find')?.value||'').trim().toLowerCase();
    const revision=$('revisionFilter')?.value
    const stage=$('stageFilter')?.value
    const exact=/^#\d+$/.test(query)
    const items=state.filter(r=>{
      if(route==='approvals'&&r.status!=='Pending')return false
      if(stage&&r.status!==stage)return false
      if(revision==='first'&&r.revision!==1)return false
      if(revision==='retry'&&r.revision<2)return false
      if(exact)return '#'+r.id===query;
      return [r.goal,r.status,'Revision '+r.revision].join(' ').toLowerCase().includes(query);
    });
    feedback(items.length?'':route==='approvals'?((query||revision)?'No matching pending runs.':'No runs awaiting approval.'):state.length?'No matching runs. Try a goal, status or #ID.':'Create a workflow to see your first run.');
    $('count').textContent=items.length+' runs';
    if($('summary')){
      $('summary').disabled=!items.length
      $('summary').onclick=()=>{
        const rows=items.map(({id,status,revision})=>({id,status,revision}))
        save('run-index.json',JSON.stringify(rows,null,2),'application/json')
      }
    }
    renderList(items,r=>{
      const a=card('list',r.goal,'#'+r.id+' · '+r.status+' · Revision '+r.revision);
      const inspect=button('Inspect run',async()=>{
        const {run,trace}=await api('trace',{id:r.id});
        const close=el('button','Close inspection')
        close.className='minor'
        close.onclick=()=>{
          while(a.lastChild!==close)a.lastChild.remove()
          close.replaceWith(inspect)
          inspect.focus()
        }
        inspect.replaceWith(close)
        close.focus()
        a.append(el('h3','Draft'),el('p',run.draft||'No draft'),el('h3','Source notes'),el('p',run.notes));
        if(run.evidenceChanged)a.append(el('p','Saved draft differs from current evidence. Review the source notes before reuse.'))
        if(Array.isArray(run.missingTerms)){
          const coverage=el('section')
          coverage.append(el('h3','Goal coverage'),el('p',run.missingTerms.length?
            'Missing from selected lines: '+run.missingTerms.join(', '):
            'All goal words appear in selected lines.'))
          const lines=run.notes.split('\n'),context=el('section')
          context.setAttribute('aria-live','polite')
          for(const item of run.ranking||[]){
            const i=item.line-1
            if(!Number.isInteger(i)||i<0||i>=lines.length)continue
            const inspect=el('button','Inspect source line '+item.line)
            inspect.className='minor'
            inspect.onclick=()=>read(i)
            function read(at){
              const back=el('button','Previous source line'),next=el('button','Next source line')
              const reset=el('button','Return to match')
              back.disabled=at===0
              next.disabled=at===lines.length-1
              reset.disabled=at===i
              const move=(target,control)=>{
                read(target)
                const buttons=context.querySelectorAll('button')
                ;(buttons[control].disabled?buttons[control===0?1:0]:buttons[control]).focus()
              }
              back.onclick=()=>move(at-1,0)
              next.onclick=()=>move(at+1,1)
              reset.onclick=()=>move(i,2)
              context.replaceChildren(el('h3','Source context · line '+(at+1)+' of '+lines.length),
                el('p','Ranked match · line '+item.line),back,next,reset)
              for(let j=Math.max(0,at-1);j<=Math.min(at+1,lines.length-1);j++){
                const row=el('p',(j+1)+' · ')
                row.append(el(j===at?'mark':'span',lines[j]))
                context.append(row)
              }
            }
            coverage.append(inspect)
            coverage.append(el('p','Source line '+item.line+' · '+item.score+' of '+item.terms+' goal words'))
          }
          coverage.append(context)
          a.append(coverage)
        }else if(run.goal&&run.draft){
          // Historical runs lack rankings. Leave saved revisions untouched.
          const words=text=>new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[])
          const draftWords=words(run.draft.replace(/^\[\d+\]\s*/gm,''))
          const missing=[...words(run.goal)].filter(word=>!draftWords.has(word))
          a.append(el('h3','Goal coverage'),el('p','Reconstructed from saved draft · '+
            (missing.length?'Missing words: '+missing.join(', '):'All goal words appear in the draft.')))
        }
        const log=el('details');log.append(el('summary','Execution trace'));
        const filter=el('select'),events=el('div')
        filter.setAttribute('aria-label','Trace agent')
        option(filter,'All agents','')
        for(const agent of new Set(trace.map(t=>t.agent)))option(filter,agent,agent)
        const query=el('input'),count=el('p')
        query.type='search'
        query.placeholder='Search trace messages'
        query.setAttribute('aria-label','Search trace messages')
        count.setAttribute('role','status')
        const revisionSelect=el('select')
        revisionSelect.setAttribute('aria-label','Trace revision')
        option(revisionSelect,'All revisions','')
        let active=''
        const revisions=trace.map(event=>{
          const marker=event.agent==='Planner'&&/^Revision (\d+)\b/.exec(event.message)
          if(marker)active=marker[1]
          return active
        })
        for(const key of new Set(revisions))if(key)option(revisionSelect,'Revision '+key,key)
        revisionSelect.hidden=revisionSelect.options.length<2
        const compare=el('details')
        compare.append(el('summary','Compare revisions'))
        const versions=[...new Set(revisions.filter(Boolean))]
        if(versions.length>=2){
          const left=el('select'),right=el('select'),changes=el('div')
          left.setAttribute('aria-label','Baseline revision')
          right.setAttribute('aria-label','Comparison revision')
          for(const v of versions)for(const pick of [left,right])option(pick,'Revision '+v,v)
          left.value=versions.at(-2);right.value=versions.at(-1)
          function compareStages(){
            changes.replaceChildren()
            if(left.value===right.value){changes.textContent='Choose two different revisions.';return}
            const byAgent=new Map()
            trace.forEach((event,i)=>{
              const side=revisions[i]===left.value?0:revisions[i]===right.value?1:-1
              if(side<0)return
              if(!byAgent.has(event.agent))byAgent.set(event.agent,[[],[]])
              byAgent.get(event.agent)[side].push(event.message)
            })
            for(const [agent,[before,after]] of byAgent){
              if(JSON.stringify(before)===JSON.stringify(after))continue
              changes.append(el('h3',agent),el('p','R'+left.value+' · '+(before.join(' / ')||'No event')),
                el('p','R'+right.value+' · '+(after.join(' / ')||'No event')))
            }
            if(!changes.childElementCount)changes.textContent='No changes in recorded messages.'
          }
          left.onchange=right.onchange=compareStages
          compare.append(left,right,changes);compareStages();log.append(compare)
        }
        const flow=el('div')
        flow.className='rail'
        flow.setAttribute('role','group')
        flow.setAttribute('aria-label','Workflow steps')
        function drawFlow(){
          flow.replaceChildren()
          const stages=new Map()
          trace.forEach((event,i)=>{
            if(revisionSelect.value&&revisions[i]!==revisionSelect.value)return
            stages.set(event.agent,(stages.get(event.agent)||0)+1)
          })
          for(const [agent,total] of stages){
            const node=el('button',agent+' · '+total)
            node.className='minor'
            node.setAttribute('aria-pressed',String(filter.value===agent))
            node.onclick=()=>{
              filter.value=filter.value===agent?'':agent
              for(const item of flow.querySelectorAll('button'))item.setAttribute('aria-pressed',String(item===node&&!!filter.value))
              showTrace()
            }
            if(flow.childElementCount)flow.append(el('span','→'))
            flow.append(node)
          }
        }
        const matching=()=>{
          const term=query.value.trim().toLowerCase()
          return trace.filter((t,i)=>(!revisionSelect.value||revisions[i]===revisionSelect.value)&&(!filter.value||t.agent===filter.value)&&t.message.toLowerCase().includes(term))
        }
        function showTrace(){
          const matches=matching()
          download.disabled=!matches.length
          const totals=new Map()
          for(const {agent} of matches)totals.set(agent,(totals.get(agent)||0)+1)
          const summary=Array.from(totals,([name,n])=>name+' ('+n+')')
          count.textContent=[matches.length+' of '+trace.length+' events',...summary].join(' · ')
          events.replaceChildren(...matches.map(t=>el('p',t.agent+' · '+t.message)))
        }
        revisionSelect.onchange=filter.onchange=()=>{drawFlow();showTrace()}
        query.oninput=showTrace
        drawFlow()
        const download=button('Download trace JSON',async()=>{
          const events=matching().map(({agent,message,created})=>({agent,message,created}))
          const data={id:r.id,revision:run.revision,status:run.status,agent:filter.value||null,traceRevision:Number(revisionSelect.value)||null,events}
          save('trace-'+r.id+'-r'+run.revision+'.json',JSON.stringify(data,null,2),'application/json')
        })
        showTrace()
        log.append(revisionSelect,flow,filter,query,count,events,download)
        a.append(log);
        const ref={id:r.id,revision:run.revision,instance:run.instance??null};
        if(run.status==='Pending')for(const decision of ['Approved','Rejected']){
          a.append(button(decision==='Approved'?'Approve':'Reject',async()=>{
            await api('decision',{...ref,decision});location.reload();
          }));
        }
        if(run.status==='Approved')a.append(button('Export report',async()=>save('run-'+r.id+'.txt',(await api('export',ref)).text)));
      })
      a.append(inspect)
    });
  }
  if($('revisionFilter'))$('revisionFilter').onchange=render;
  if($('find'))$('find').oninput=render;
  if($('stageFilter'))$('stageFilter').onchange=render;
  render();

}
start().catch(e=>feedback(e.message));


