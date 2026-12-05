const assert=require('node:assert/strict'),Q=require('./analyst-research-queue.js');
const agent={schema:1,research_queue:{tasks:[{id:'review-quality',owner:'quality',state:'needs_data',priority:1,title:'Проверить источники',blockers:[],href:'javascript:bad'}]}};
const models={schema:1,rows:[{id:'investment',title:'Инвестиции',routes:[{model:'capital',title:'Капитал',state:'verify_inputs',limit:'Проверить объём средств',href:'javascript:bad'}]}]};
const cloud={schema:1,rows:[{id:'example-paper',question:'Как изменится выпуск?',test:'Сравнить наблюдения',state:'review_literature'}]};
const rows=[...Q.collect('agents',agent),...Q.collect('models',models),...Q.collect('cloud',cloud)];
assert.equal(rows.length,3);
assert.equal(rows[0].href,'freshness.html');
assert.equal(rows[1].href,'planning-centre.html?task=investment&model=capital#modeling-agent');
assert.equal(rows[2].href,'cloud-research-followup.html');
assert.deepEqual(Q.filter(rows,'models','verify_inputs','объем инвестиции').map(r=>r.id),['investment-capital']);
assert.equal(Q.filter(rows,'cloud','all','капитал').length,0);
assert.throws(()=>Q.filter(rows,'bad'));
assert.throws(()=>Q.collect('agents',{schema:1,research_queue:{tasks:[...agent.research_queue.tasks,...agent.research_queue.tasks]}}));
assert.throws(()=>Q.collect('models',{schema:1,rows:[{...models.rows[0],routes:[{...models.rows[0].routes[0],model:'bad'}]}]}));
assert.throws(()=>Q.collect('cloud',{schema:1,rows:[{...cloud.rows[0],state:'completed'}]}));
assert.throws(()=>Q.collect('cloud',{}));
const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'analyst-cockpit.html'),'utf8');
for(const id of ['arq-rows','arq-status','arq-kind','arq-state','arq-query','arq-count','arq-reload'])assert.equal(html.split('id="'+id+'"').length,2,id);
console.log('Research worklist: separate states, verified source contracts, safe routes and filters OK');

{
 const row={id:'manufacturing-2025',rule:'manufacturing',year:2025,hypothesis:'Изменение промышленного выпуска',state:'no_longer_signal',original_value:12,current_value:1,unit:'п.п.',causal_test:'not_run'};
 const d={schema:1,rows:[row,{...row,id:'manufacturing-2024',year:2024,state:'retained'}]};
 const r=Q.collect('premises',d);
 assert.equal(r.length,2);
 assert.equal(r[0].href,'research-hypotheses.html#premise-recheck-manufacturing-2025');
 assert.equal(r[0].priority,1);assert.equal(r[1].priority,3);
 assert.match(r[0].detail,/Причинная гипотеза не проверена/);
 assert.equal(Q.filter(r,'premises','no_longer_signal','2025').length,1);
 assert.throws(()=>Q.collect('premises',{...d,rows:[{...row,causal_test:'proved'}]}));
 assert.throws(()=>Q.collect('premises',{...d,rows:[{...row,id:'bad'}]}));
 const names=['research-hypotheses.json','economic-ai-diagnostics.json','compare.json','catalog.json'];
 const hashes=Object.fromEntries(names.map(n=>[n,'a'.repeat(64)]));
 const manifest={files:Object.fromEntries(names.map(n=>[n,{sha256:hashes[n]}]))};
 Q.verifyInputs('premises',{...d,hashes},manifest);
 assert.throws(()=>Q.verifyInputs('premises',{...d,hashes:{...hashes,'compare.json':'b'.repeat(64)}},manifest));
 assert.match(html,/<option value="premises">/);
 console.log('Historical premise worklist: priority, evidence identity and provenance OK');
}

{
 const makePeriod=(share,limited)=>({period:1,share,importBinding:limited,binding:limited?['Промышленность']:[]});
 const makeCase=(id,limited)=>({id,params:{years:1},variants:['output','gap','maximin'].map(id=>({id,terminalShare:limited?.5:1,periods:[makePeriod(limited?.5:1,limited)]}))});
 const d={schema:1,mode:'deterministic_sensitivity',balanceYear:2021,rows:['base','investment','import','capacity','joint'].map(id=>makeCase(id,id==='import'))};
 const tasks=Q.collect('scenarios',d);
 assert.equal(tasks.length,6);
 assert.equal(Q.filter(tasks,'scenarios','scenario_constraint').length,1);
 const task=tasks.find(r=>r.id==='scenario-screen-import');
 assert.equal(task.priority,1);assert.match(task.detail,/импортный лимит/);
 assert.equal(tasks.find(r=>r.id==='scenario-screen-unverified').state,'needs_data');
 assert.throws(()=>Q.collect('scenarios',{...d,rows:d.rows.slice(1)}));
 const bad=structuredClone(d);bad.rows[0].variants[0].terminalShare=.4;
 assert.throws(()=>Q.collect('scenarios',bad));
 const names=['sectors.json','economic-ai-planning.json','agent-coordination.json'];
 const hashes=Object.fromEntries(names.map(n=>[n,'a'.repeat(64)]));
 const manifest={files:Object.fromEntries(names.map(n=>[n,{sha256:hashes[n]}]))};
 Q.verifyInputs('scenarios',{...d,hashes},manifest);
 assert.throws(()=>Q.verifyInputs('scenarios',{...d,hashes:{}},manifest));
 assert.match(html,/<option value="scenarios">/);
 console.log('Scenario research worklist: binding constraints, unverified resources, source hashes and safe routing OK');
}

{
 const counts=Q.overview(rows);
 assert.deepEqual(counts,{all:3,urgent:1,normal:1,later:1});
 assert.deepEqual(Q.filter(rows,'all','all','','urgent').map(r=>r.id),['review-quality']);
 assert.equal(Q.filter(rows,'models','all','','urgent').length,0);
 assert.throws(()=>Q.filter(rows,'all','all','','invalid'));
 assert.throws(()=>Q.overview([{priority:0}]));
 const dataset=Array.from({length:25},(_,i)=>({id:i}));
 assert.deepEqual(Q.pageRows(dataset,2).rows.map(r=>r.id),Array.from({length:12},(_,i)=>12+i));
 assert.equal(Q.pageRows(dataset,5).page,3);
 assert.equal(Q.pageRows([],1).pages,1);
 assert.throws(()=>Q.pageRows(dataset,0));
 for(const id of ['arq-overview','arq-reset','arq-pager','arq-prev','arq-next','arq-page'])assert.equal(html.split('id="'+id+'"').length,2,id);
 for(const key of ['all','urgent','normal','later'])assert.equal(html.split('data-priority="'+key+'"').length,2,key);
 console.log('Research dashboard priority navigation and bounded pagination OK');
}

{
 const params=new URLSearchParams('snapshot=abc&queue-state=invalid&queue-priority=urgent');
 const filters=Q.readFilters(params);
 assert.equal(filters.state,'all');assert.equal(filters.priority,'urgent');
 filters.query='инвестиции';filters.kind='models';
 Q.writeFilters(params,filters);
 assert.deepEqual(Q.readFilters(params),filters);
 assert.equal(params.get('snapshot'),'abc');assert.ok(!params.has('queue-state'));
}

{
 const verified=[{kind:'agents',rows:Q.collect('agents',agent),sha256:'a'.repeat(64)},{kind:'cloud',rows:[],sha256:'b'.repeat(64)}];
 const coverage=Q.coverage(verified);
 assert.equal(coverage.length,5);
 assert.equal(coverage.find(e=>e.kind==='cloud').count,0);
 assert.equal(coverage.find(e=>e.kind==='models').count,null);
 const ev=Q.exportEvidence(rows[0],coverage);
 assert.deepEqual(ev.slice(0,5),['economic-ai-agents.json','a'.repeat(64),'partial',2,5]);
 assert.match(ev[5],/agent-coordination.json/);
 assert.throws(()=>Q.exportEvidence(rows[1],coverage));
 assert.throws(()=>Q.coverage([verified[0],verified[0]]));
 assert.throws(()=>Q.coverage([{...verified[0],sha256:'bad'}]));
 assert.throws(()=>Q.coverage([{...verified[0],rows:[rows[1]]}]));
 const full=Q.coverage(Object.keys(Q.sources).map(kind=>({kind,rows:[],sha256:'c'.repeat(64)})));
 assert.equal(Q.exportEvidence(rows[0],full)[2],'complete');
 assert.equal(Q.exportEvidence(rows[0],full)[5],'');
 for(const id of ['arq-coverage','arq-source-status'])assert.equal(html.split('id="'+id+'"').length,2,id);
 console.log('Verified empty queues differ from unavailable reports; CSV preserves per-source evidence and partial coverage');
}
