"""Run python browser-test.py after node browser-build.mjs with Playwright Chromium."""
from playwright.sync_api import sync_playwright,expect
import threading,http.server,os
from pathlib import Path
name='orion'
routes='runs approvals'
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_GET(self):
  if self.path[1:] in routes.split():self.path+='.html'
  self.path='/public'+self.path
  super().do_GET()
 def end_headers(self):
  for line in Path('public/_headers').read_text().splitlines()[1:]:
   key,val=line.strip().split(': ',1)
   self.send_header(key,val)
  super().end_headers()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
 p=b.new_page()
 p.set_default_timeout(4500)
 # Unrelated sources sharing only common words must never support a draft.
 evidence=b.new_page()
 evidence.goto(url)
 result=evidence.evaluate('''async()=>{
   const goal='What are the plans for launch?'
   const {run}=await api('runs',{goal,notes:'The reports are for sales'})
   if(run.status!=='Failed')return run.status
   const retry=await api('retry',{id:run.id,revision:1,notes:'The reports are for sales\\nLaunch plans in June'})
   const ref={id:run.id,revision:2}
   await api('decision',{...ref,decision:'Approved'})
   await api('export',ref)
   const fresh=await api('trace',{id:run.id})
   return [retry.run.draft,fresh.trace.at(-1).message]
 }''')
 assert result==['[2] Launch plans in June','Approved text exported.'],result
 # A generated citation number is not evidence in an approved dependent run.
 citations=evidence.evaluate('''async()=>{
   const {run}=await api('runs',{goal:'launch',notes:'\\n'.repeat(122)+'launch confirmed'})
   const ref={id:run.id,revision:1}
   await api('decision',{...ref,decision:'Approved'})
   const child=(await api('branch',{...ref,goal:'budget 123'})).run
   const actual=(await api('branch',{...ref,goal:'launch 123'})).run
   const revised=(await api('retry',{id:child.id,revision:1,notes:'[123] launch confirmed'})).run
   const genuine=(await api('retry',{id:child.id,revision:2,notes:'[123] real project code'})).run
   return [child.status,actual.missingTerms,actual.ranking[0].score,actual.notes,revised.status,genuine.status]
 }''')
 assert citations==['Failed',['123'],1,'[123] launch confirmed','Failed','Pending'],citations
 # Review pre-fix dependent drafts without rewriting saved history.
 historical=evidence.evaluate('''async()=>{
   const db=JSON.parse(localStorage.getItem(storageKey))
   const run=db.runs.find(r=>r.goal==='launch 123')
   run.goal='budget 123'
   run.missingTerms=['budget']
   run.ranking=[{line:1,score:1,terms:2}]
   const raw=JSON.stringify(db)
   localStorage.setItem(storageKey,raw)
   const ref={id:run.id,revision:run.revision}
   const view=(await api('trace',ref)).run
   let blocked=false
   try{await api('decision',{...ref,decision:'Approved'})}catch(e){blocked=e.message.includes('evidence')}
   const intact=localStorage.getItem(storageKey)===raw
   if(blocked)await api('decision',{...ref,decision:'Rejected'})
   return [view.missingTerms,blocked,intact]
 }''')
 assert historical==[['budget','123'],True,True],historical
 evidence.close()
 # A tab reviewing #1 must not approve a replacement #1 after another tab clears storage.
 review=b.new_context()
 owner=review.new_page()
 owner.goto(url)
 owner.click('#run')
 owner.wait_for_selector('#results button:text("Approved")')
 stale=review.new_page()
 stale.goto(url+'/approvals')
 stale.click('button:text("Inspect run")')
 stale.wait_for_selector('button:text("Approve")')
 owner.evaluate('''async()=>{
   localStorage.removeItem(storageKey)
   await api('runs',{goal:'replace',notes:'replace the project'})
 }''')
 stale.click('button:text("Approve")')
 stale.locator('#status').filter(has_text='replaced').wait_for(timeout=4000)
 assert owner.evaluate("JSON.parse(localStorage.getItem(storageKey)).runs[0].status")=='Pending'
 owner.click('#results button:text("Rejected")')
 owner.locator('#status').filter(has_text='replaced').wait_for(timeout=4000)
 # Opposing decisions queued together must yield exactly one human event.
 assert owner.evaluate('''async()=>{
   const answers=await Promise.allSettled(['Approved','Rejected'].map(decision=>api('decision',{id:1,revision:1,decision})))
   const {run,trace}=await api('trace',{id:1})
   const human=trace.filter(e=>e.agent==='Human')
   return answers.filter(a=>a.status==='fulfilled').length===1&&human.length===1&&run.status===human[0].message
 }''')
 review.close()
 # An interrupted retry editor cannot repopulate a cleared workspace.
 ctx=b.new_context()
 stale=ctx.new_page()
 stale.goto(url)
 stale.fill('#goal','original')
 stale.fill('#notes','no match')
 stale.click('#run')
 stale.locator('#phase').filter(has_text='Failed').wait_for()
 fresh=ctx.new_page()
 fresh.goto(url)
 fresh.evaluate("localStorage.clear()")
 fresh.fill('#goal','replacement')
 fresh.fill('#notes','nothing relevant')
 fresh.click('#run')
 fresh.locator('#phase').filter(has_text='Failed').wait_for()
 stale.fill('#notes','private retry for original')
 fresh.reload()
 fresh.locator('#runs button').filter(has_text='Failed').click()
 fresh.locator('#phase').filter(has_text='Failed').wait_for()
 assert fresh.input_value('#notes')=='nothing relevant',fresh.input_value('#notes')
 assert stale.input_value('#notes')=='private retry for original'
 assert 'not saved' in stale.inner_text('#draftStatus')
 fresh.fill('#notes','replacement after restart')
 fresh.reload()
 fresh.locator('#runs button').filter(has_text='Failed').click()
 fresh.locator('#phase').filter(has_text='Failed').wait_for()
 assert fresh.input_value('#notes')=='replacement after restart'
 # Existing drafts from earlier builds must survive the key format change.
 fresh.evaluate('''()=>{
   const legacy=draftPrefix+'retry-1-1'
   localStorage.setItem(legacy,localStorage.getItem(draftPrefix+draftKey))
   localStorage.removeItem(draftPrefix+draftKey)
 }''')
 fresh.reload()
 fresh.locator('#runs button').filter(has_text='Failed').click()
 fresh.locator('#phase').filter(has_text='Failed').wait_for()
 assert fresh.input_value('#notes')=='replacement after restart'
 fresh.get_by_role('button',name='Retry with edited notes').click()
 fresh.locator('#phase').filter(has_text='Pending').wait_for()
 assert fresh.evaluate("localStorage.getItem(draftPrefix+'retry-1-1')===null")
 ctx.close()
 # Never commit a superseded editor snapshot queued behind a concurrent workspace operation.
 queue=b.new_page()
 queue.goto(url)
 queue.fill('#goal','schedule')
 queue.fill('#notes','old schedule')
 def queue_edit(button,notes):
  queue.evaluate('''()=>new Promise(ready=>{
    navigator.locks.request(storageKey,()=>new Promise(release=>{window.unlock=release;ready()}))
  })''')
  button.click()
  assert queue.evaluate("async()=> (await navigator.locks.query()).pending.some(lock=>lock.name===storageKey)")
  queue.fill('#notes',notes)
  queue.evaluate('unlock()')
  expect(button).to_be_enabled()
 queue_edit(queue.locator('#run'),'updated schedule')
 assert queue.evaluate("localStorage.getItem(storageKey)===null")
 assert 'changed' in queue.inner_text('#status')
 queue.reload()
 assert queue.input_value('#notes')=='updated schedule'
 queue.click('#run')
 queue.get_by_role('button',name='Rejected',exact=True).click()
 retry=queue.get_by_role('button',name='Retry with edited notes')
 queue_edit(retry,'new schedule after interruption')
 assert queue.evaluate("JSON.parse(localStorage.getItem(storageKey)).runs[0].revision") == 1
 queue.reload()
 queue.locator('#runs button').filter(has_text='Rejected').click()
 expect(queue.locator('#notes')).to_have_value('new schedule after interruption')
 queue.get_by_role('button',name='Retry with edited notes').click()
 queue.locator('#phase').filter(has_text='Pending').wait_for()
 assert queue.evaluate("JSON.parse(localStorage.getItem(storageKey)).runs[0].revision") == 2
 queue.close()
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.goto(url)
 click=p.click
 def see(selector,text):
  p.locator(selector).filter(has_text=text).first.wait_for()
 click('#run')
 see('#phase','Pending')
 click('#results summary')
 see('#results','goal words')
 assert p.locator('#results details p').count()>1
 click('#results button:text("Rejected")')
 click('button:text("Retry with edited notes")')
 see('#results','revision 2')
 p.select_option('[aria-label="Execution revisions"]','1')
 p.select_option('[aria-label="Execution stages"]','Human')
 see('#trace','Rejected')
 p.select_option('[aria-label="Execution revisions"]','2')
 assert p.locator('#trace article').count()==0
 click('#execution button')
 assert p.locator('#trace article').count()==11
 p.fill('#quickSearch','Revision 2')
 p.select_option('#quickScope','Pending')
 click('#analytics summary')
 see('#analytics','1 visible run · 1 revised · 1 retry')
 with p.expect_download() as stats: click('#analytics button')
 import json
 totals=json.loads(stats.value.path().read_text())
 assert totals['approvalPercent'] is None and totals['statuses']['Pending']==1
 assert 'goal' not in totals and totals['retries']==1
 click('#analytics summary')
 see('#quickCount','1 of 1 runs')
 p.select_option('#quickScope','Rejected')
 see('#quickCount','No matching runs')
 assert p.locator('#runs button:visible').count()==0
 click('#quickReset')
 p.fill('#quickSearch','#1')
 assert p.locator('#runs button:visible').count()==1
 click('#quickReset')
 p.goto(url+'/approvals')
 see('#list','Pending')
 p.select_option('#revisionFilter','first')
 see('#status','No matching pending runs')
 p.select_option('#revisionFilter','retry')
 see('#list','Pending')
 p.fill('#find','#99')
 see('#status','No matching pending runs')
 assert not p.locator('#list article').count()
 p.fill('#find','#1')
 see('#list','Pending')
 click('button:text("Inspect run")')
 see('#list','Goal coverage')
 see('#list','Source line ')
 buttons=p.locator('#list button:text("Inspect source line")')
 assert buttons.count()>0
 notes=p.locator('#list h3:text("Source notes") + p').first.text_content().split('\n')
 for button in buttons.all():
  number=int(button.inner_text().split()[-1])
  button.click()
  assert p.locator('#list mark').all_text_contents()==[notes[number-1]]
  if len(notes)>1:
   step=1 if number<len(notes) else -1
   click('button:text("Next source line")' if step==1 else 'button:text("Previous source line")')
   assert p.locator('#list mark').all_text_contents()==[notes[number-1+step]]
   click('button:text("Return to match")')
   assert p.locator('#list mark').all_text_contents()==[notes[number-1]]
 click('#list details summary >> nth=0')
 click('summary:text("Compare revisions")')
 see('#list details details','R1 · Rejected')
 p.get_by_label('Comparison revision',exact=True).select_option('1')
 see('#list details details','Choose two different revisions.')
 p.get_by_label('Comparison revision',exact=True).select_option('2')
 click('summary:text("Compare revisions")')
 step=p.get_by_role('group',name='Workflow steps').get_by_role('button',name='Research')
 step.click()
 assert p.get_by_label('Trace agent').input_value()=='Research'
 step.click()
 assert not p.get_by_label('Trace agent').input_value()
 p.select_option('select[aria-label="Trace agent"]','Planner')
 p.fill('input[aria-label="Search trace messages"]','missing-event-xyz')
 assert p.is_disabled('button:text("Download trace JSON")')
 revision=p.get_by_label('Trace revision',exact=True)
 revision.select_option('1')
 p.fill('input[aria-label="Search trace messages"]','REVISION 2')
 assert p.is_disabled('button:text("Download trace JSON")')
 revision.select_option('2')
 see('#list details [role=status]','Planner (1)')
 assert 'Research (' not in p.inner_text('#list details [role=status]')
 with p.expect_download() as trace: click('button:text("Download trace JSON")')
 import json
 data=json.loads(trace.value.path().read_text())
 assert data['traceRevision']==2
 assert data['revision']==2 and data['status']=='Pending' and data['events']
 assert data['agent']=='Planner' and all(e['agent']=='Planner' for e in data['events'])
 assert all('Revision 2' in e['message'] for e in data['events'])
 assert 'draft' not in data and 'notes' not in data
 assert all(set(e)=={'agent','message','created'} for e in data['events'])
 click('button:text("Approve")')
 p.wait_for_url(url+'/approvals')
 see('#count','0 runs')
 p.fill('#find','#1')
 assert not p.locator('#list article').count()
 p.goto(url+'/runs')
 p.fill('#find','#1')
 see('#list','Approved')
 p.select_option('#stageFilter','Failed')
 assert p.locator('#list article').count()==0
 assert p.is_disabled('#summary')
 p.select_option('#stageFilter','Approved')
 with p.expect_download() as index: click('#summary')
 rows=json.loads(index.value.path().read_text())
 assert len(rows)==1 and set(rows[0])=={'id','status','revision'}
 assert rows[0]['status']=='Approved'
 see('#list','Approved')
 click('button:text("Inspect run")')
 click('button:text("Close inspection")')
 assert p.locator('#list details').count()==0
 assert p.input_value('#find')=='#1' and p.input_value('#stageFilter')=='Approved'
 assert p.locator('button:focus').inner_text()=='Inspect run'
 click('button:text("Inspect run")')
 see('#list','Goal coverage')
 with p.expect_download():click('button:text("Export report")')
 legacy=p.evaluate("""()=>{const db=JSON.parse(localStorage.getItem(storageKey))
 const r=db.runs[0];delete r.missingTerms;delete r.ranking;r.goal='Launch 1 budget';r.draft='[1] Launch'
 localStorage.setItem(storageKey,JSON.stringify(db));return JSON.stringify(db)}""")
 p.goto(url+'/runs')
 click('button:text("Inspect run")')
 see('#list','Reconstructed from saved draft · Missing words: 1, budget')
 assert p.evaluate('localStorage.getItem(storageKey)')==legacy
 draft=p.evaluate('''async()=>{const notes=Array.from({length:5000},(_,i)=>'goal '+i).concat('goal final').join(String.fromCharCode(10))
 return (await api('runs',{goal:'goal final',notes})).run.draft}''')
 assert draft.splitlines()==['[5001] goal final','[1] goal 0','[2] goal 1','[3] goal 2','[4] goal 3']
 repeated=p.evaluate("""async()=>{
   const notes=' GOAL test '+('\\nGOAL test').repeat(4500)+'\\nTest end'
   const run=(await api('runs',{goal:'goal test',notes})).run
   if(run.ranking[0].score!==2||run.ranking[1].line!==4502||run.ranking[1].score!==1)throw Error('ranking')
   return run.draft.split(String.fromCharCode(10))
 }""")
 missing=p.evaluate('''async()=> (await api('runs',{goal:'Test goal GOAL budget',notes:'TEST'})).run.missingTerms''')
 assert missing==['goal','budget']
 assert repeated==['[1] GOAL test','[4502] Test end'],repeated
 for width in [360,1280]:
  p.set_viewport_size({'width':width,'height':820})
  for path in ['']+routes.split():
   p.goto(url+'/'+path)
   expect(p.locator('#count')).not_to_have_text('')
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),(path,width)
 assert not errors,errors

 # A recoverable draft may exceed the submission limit while the user is editing.
 oversized=b.new_page()
 oversized.set_default_timeout(6000)
 oversized.goto(url)
 oversized.fill('#goal','G'*301)
 oversized.fill('#notes','N'*64001)
 oversized.reload()
 assert len(oversized.input_value('#notes'))==64001, 'Oversized draft lost on reload'
 assert len(oversized.input_value('#goal'))==301
 assert 'Shorten' in oversized.inner_text('#draftStatus')
 oversized.click('#run')
 oversized.locator('#status').filter(has_text='300 characters').wait_for()
 assert oversized.locator('#runs button').count()==0
 oversized.fill('#goal','Review')
 oversized.fill('#notes','Review schedule')
 oversized.reload()
 assert 'Shorten' not in oversized.inner_text('#draftStatus')
 assert oversized.input_value('#notes')=='Review schedule'
 oversized.close()
 # Recover a new run, then revision-bound edits on a rejected run.
 r=b.new_page()
 r.goto(url)
 r.fill('#goal','audit launch')
 r.fill('#notes','launch draft notes')
 r.reload()
 assert r.input_value('#goal')=='audit launch' and r.input_value('#notes')=='launch draft notes'
 r.click('#run')
 r.locator('#phase').filter(has_text='Pending').wait_for()
 assert r.evaluate("draftRead('workflow')===null")
 r.get_by_role('button',name='Rejected',exact=True).click()
 r.locator('#phase').filter(has_text='Rejected').wait_for()
 retry_key=r.evaluate("draftKey")
 assert retry_key.startswith('retry-1-1-')
 r.fill('#notes','audit launch revised notes')
 r.click('#draftBackup summary')
 with r.expect_download() as backup: r.click('#draftBackup button:text("Download draft JSON")')
 data=json.loads(backup.value.path().read_text())
 assert data==dict(format='orion.workflow.v1',goal='audit launch',notes='audit launch revised notes')
 r.set_input_files('#draftBackup input',backup.value.path())
 r.click('#draftBackup button:text("Restore workflow draft")')
 r.locator('#draftBackup').filter(has_text='Finish the retry').wait_for()
 r.reload()
 r.fill('#goal','Independent draft')
 r.fill('#notes','Unrelated private sources')
 r.locator('#runs button').filter(has_text='Rejected').click()
 r.locator('#draftStatus').filter(has_text='retry draft restored').wait_for()
 assert r.input_value('#notes')=='audit launch revised notes'
 r.get_by_role('button',name='Retry with edited notes').click()
 r.locator('#results').filter(has_text='revision 2').wait_for()
 assert r.evaluate('key=>localStorage.getItem(draftPrefix+key)===null',retry_key)
 # Completing a retry must not leave the revision in the independent workflow editor.
 assert r.input_value('#goal')=='Independent draft',r.input_value('#goal')
 assert r.input_value('#notes')=='Unrelated private sources'
 r.fill('#goal','unsent')
 assert r.evaluate("draftRead('workflow').notes")== 'Unrelated private sources'
 r.click('#draftBackup summary')
 def restore_backup(value):
  r.set_input_files('#draftBackup input',{'name':'draft.json','mimeType':'application/json','buffer':json.dumps(value).encode()})
  r.click('#draftBackup button:text("Restore workflow draft")')
 restore_backup({**data,'notes':'a'*64001})
 r.locator('#draftBackup').filter(has_text='Cannot read').wait_for()
 assert r.input_value('#goal')=='unsent'
 restore_backup(data)
 r.locator('#draftBackup').filter(has_text='Draft unchanged').wait_for()
 assert r.input_value('#goal')=='unsent'
 r.once('dialog',lambda d:d.accept())
 restore_backup(data)
 r.locator('#draftBackup').filter(has_text='Workflow draft restored').wait_for()
 r.reload()
 assert r.input_value('#goal')==data['goal'] and r.input_value('#notes')==data['notes']
 assert r.evaluate("JSON.parse(localStorage.getItem(storageKey)).runs.length")==1
 r.set_viewport_size(dict(width=360,height=820))
 r.click('#draftBackup summary')
 assert r.evaluate('document.documentElement.scrollWidth<=innerWidth')
 r.click('#discardDraft')
 assert r.evaluate("draftRead('workflow')===null")
 r.close()
 child=b.new_page()
 child.set_default_timeout(5000)
 child.goto(url)
 child.click('#run')
 child.wait_for_selector('#results button:text("Approved")')
 assert child.evaluate("""async()=>{try{await api('branch',{id:1,revision:1,goal:'launch'});return false}catch{return true}}""")
 child.click('#results button:text("Approved")')
 child.click('summary:text("Branch from approved output")')
 child.get_by_label('Dependent run goal').fill('launch')
 child.click('button:text("Start dependent run")')
 child.locator('#phase').filter(has_text='Run 2 / Pending').wait_for()
 assert child.evaluate("""async()=>{
   const parent=(await api('trace',{id:1})).run,child=(await api('trace',{id:2})).run
   return parent.status==='Approved'&&child.notes===parent.draft&&child.parent.revision===1
 }""")
 child.click('#analytics summary')
 child.locator('#analytics').filter(has_text='100% approved among 1 decided run').wait_for()
 child.select_option('#quickScope','Rejected')
 assert child.is_disabled('#analytics button')
 child.reload()
 child.click('#runs button:text("#2")')
 child.click('button:text("Source run #1")')
 child.locator('#phase').filter(has_text='Run 1 / Approved').wait_for()
 assert child.evaluate("""async()=>{try{await api('branch',{id:1,revision:99,goal:'launch'});return false}catch{return (await api()).length===2}}""")
 child.close()
 template_context=b.new_context()
 editor=b.new_page()
 editor.goto(url)
 editor.fill('#notes','Alpha\nBeta')
 editor.click('#sourceBuilder summary')
 editor.get_by_label('Source line 2',exact=True).fill('Gamma')
 editor.locator('#sourceBuilder article').last.get_by_text('Move up').click()
 assert editor.input_value('#notes')=='Gamma\nAlpha'
 editor.get_by_text('Add source line',exact=True).click()
 editor.get_by_label('Source line 3',exact=True).fill('Delta')
 editor.on('dialog',lambda d:d.accept())
 editor.locator('#sourceBuilder article').nth(1).get_by_text('Remove',exact=True).click()
 editor.reload()
 assert editor.input_value('#notes')=='Gamma\nDelta'
 assert editor.locator('#runs button').count()==0
 editor.close()
 templates=template_context.new_page()
 templates.goto(url)
 templates.on('dialog',lambda d:d.accept())
 templates.click('summary:text("Workflow templates")')
 peer=templates.context.new_page()
 peer.goto(url)
 peer.click('summary:text("Workflow templates")')
 peer.fill('#goal','Keep this draft')
 templates.reload()
 templates.click('summary:text("Workflow templates")')
 templates.fill('#goal','Review report')
 templates.fill('#notes','Report due Monday')
 templates.get_by_label('Template name').fill('Weekly')
 templates.click('button:text("Save as template")')
 templates.wait_for_selector('text=Template saved on this device.')
 peer.wait_for_selector('select[aria-label="Saved templates"]:enabled')
 assert peer.input_value('#goal')=='Keep this draft'
 assert peer.get_by_label('Saved templates').inner_text()=='Weekly'
 templates.reload()
 templates.click('summary:text("Workflow templates")')
 templates.fill('#goal','Another goal')
 templates.click('button:text("Use template")')
 assert templates.input_value('#goal')=='Review report'
 assert templates.input_value('#notes')=='Report due Monday'
 assert templates.locator('#runs button').count()==0
 templates.click('button:text("Delete template")')
 templates.wait_for_selector('text=Template deleted.')
 for tab in [templates,peer]:
  tab.wait_for_selector('select[aria-label="Saved templates"]:disabled')
  assert tab.get_by_role('button',name='Use template').is_disabled()
  assert tab.get_by_role('button',name='Delete template').is_disabled()
 assert peer.input_value('#goal')=='Keep this draft'
 peer.close()
 assert templates.input_value('#goal')=='Review report'
 template_context.close()
 # A stale tab must neither overwrite nor discard another editor's saved value.
 shared=b.new_context()
 first=shared.new_page()
 first.goto(url)
 other=first.context.new_page()
 other.goto(url)
 first.fill('#goal','first tab draft')
 other.fill('#goal','older tab edit')
 other.locator('#draftStatus').filter(has_text='another tab').wait_for(timeout=4000)
 pending=other.input_value('#goal')
 other.click('#run')
 other.wait_for_selector('#run:enabled')
 assert other.evaluate("!localStorage.getItem(storageKey)"),other.inner_text('#status')
 assert 'another tab' in other.inner_text('#status')
 assert other.input_value('#goal')==pending
 other.click('#discardDraft')
 assert other.input_value('#goal')==pending
 # A disconnected stale editor must be able to recover without navigating away.
 shared.set_offline(True)
 # Inspect both versions offline without authorizing stale writes.
 assert other.get_by_text('Compare saved draft',exact=True).is_visible()
 other.click('#draftCompare summary')
 other.locator('#draftCompare').filter(has_text='Goal differs').wait_for(timeout=3000)
 assert other.input_value('#draftCompare textarea')=='first tab draft'
 assert other.input_value('#goal')==pending
 first.fill('#notes','new peer sources')
 other.wait_for_selector('#draftCompare:not([open])')
 other.click('#draftCompare summary')
 other.locator('#draftCompare').filter(has_text='Sources differ').wait_for(timeout=3000)
 assert other.locator('#draftCompare textarea').last.input_value()=='new peer sources'
 other.fill('#notes','keep private edits')
 assert first.evaluate("JSON.parse(localStorage.getItem(draftPrefix+draftKey)).notes")=='new peer sources'
 # A reviewed per-field merge preserves the other local field.
 other.click('#draftCompare summary')
 merge=other.get_by_role('button',name='Use saved goal',exact=True)
 merge.wait_for(timeout=3000)
 other.once('dialog',lambda d:d.dismiss())
 merge.click()
 assert other.input_value('#goal')==pending
 other.evaluate("localStorage.setItem(draftPrefix+draftKey,JSON.stringify({goal:'newer goal',notes:'peer'}))")
 other.once('dialog',lambda d:d.accept())
 merge.click()
 assert other.input_value('#goal')==pending
 assert other.evaluate("JSON.parse(localStorage.getItem(draftPrefix+draftKey)).goal")=='newer goal'
 other.click('#draftCompare summary')
 other.once('dialog',lambda d:d.accept())
 merge.click()
 assert other.input_value('#goal')=='newer goal'
 assert other.input_value('#notes')=='keep private edits'
 assert other.evaluate("JSON.parse(localStorage.getItem(draftPrefix+draftKey)).notes")=='keep private edits'
 other.evaluate("localStorage.setItem(draftPrefix+draftKey,JSON.stringify({goal:'edited again',notes:'peer'}))")
 pending=other.input_value('#goal')
 assert other.get_by_role('button',name='Load saved draft').is_visible()
 other.once('dialog',lambda d:d.dismiss())
 other.click('#loadSavedDraft')
 assert other.input_value('#goal')==pending
 other.once('dialog',lambda d:d.accept())
 other.click('#loadSavedDraft')
 assert other.input_value('#goal')=='edited again'
 other.fill('#goal','offline follow-up')
 assert other.evaluate("JSON.parse(localStorage.getItem(draftPrefix+draftKey)).goal")=='offline follow-up'
 shared.set_offline(False)
 other.reload()
 assert other.input_value('#goal')=='offline follow-up'
 other.click('#discardDraft')
 assert other.evaluate("draftRead(draftKey)===null")
 other.close()
 shared.close()
 q=b.new_page()
 q.goto(url)
 assert q.evaluate("!localStorage.getItem(storageKey)||localStorage.getItem(storageKey)!=="+repr(p.evaluate("localStorage.getItem(storageKey)")))
 p.on('dialog',lambda d:d.accept())
 with p.expect_navigation():click('#eraseLocal')
 b.close()
 print('PASS',name)

