const assert=require("node:assert/strict");const ai=require("./economic-ai.js");const iv=require("./iv-evidence.js");const d=require("./independent-prices.json");const spec=iv.specs[2];assert.equal(ai.validMonth("2024-13"),false);assert.equal(ai.evidence(spec,d,"2024-02",iv),null);const r=ai.evidence(spec,d,"2024-05",iv);assert.equal(r.period,"2024-05");assert.equal(r.verification,"documented_manual");assert.equal(r.derived,true);assert.ok(r.value>0);assert.equal(ai.evidence(spec,{...d,verification:null},"2024-05",iv),null);assert.throws(()=>ai.prompt("x","2024-05",[]));assert.equal(ai.prompt("Что известно?","2024-05",[r]).length,2);console.log("economic AI core: OK");

{
 const A=require('./economic-ai-agents.js'),agents=[{id:'quality',state:'attention'},{id:'coverage',state:'waiting'},{id:'research',state:'ok'}],tasks=[{id:'b',owner:'coverage',state:'blocked',priority:2,title:'Coverage',href:'data-registry.html',blockers:['quality']},{id:'a',owner:'quality',state:'ready_for_review',priority:1,title:'Quality',href:'freshness.html',blockers:[]}];
 const fixture={schema:1,built:'2026-12-02T09:00:00Z',mode:'scheduled_refresh',agents,research_queue:{schema:1,mode:'recommendations_only',tasks}};
 const r=A.summarize(fixture);
 assert.deepEqual(r.counts,{ok:1,attention:1,waiting:1});assert.deepEqual(A.select(r).map(x=>x.id),['a','b']);
 assert.deepEqual(A.select(r,'blocked','coverage').map(x=>x.id),['b']);assert.equal(A.select(r,'blocked','quality').length,0);
 assert.equal(A.select(A.summarize({...fixture,research_queue:undefined})),null);
 assert.deepEqual(A.select(A.summarize({...fixture,research_queue:{...fixture.research_queue,tasks:[]}})),[]);
 assert.throws(()=>A.select(r,'invalid'));assert.throws(()=>A.summarize({...fixture,agents:[...agents,agents[0]]}));
 assert.throws(()=>A.summarize({...fixture,research_queue:{...fixture.research_queue,tasks:[{...tasks[0],owner:'unknown'}]}}));
 const withHref=href=>A.summarize({...fixture,research_queue:{...fixture.research_queue,tasks:[{...tasks[0],href}]}}).tasks[0].href;
 assert.equal(withHref('economic-ai-discovery.json'),'economic-ai-discovery.json');assert.equal(withHref('scenario.html#dynamic-plan'),'scenario.html#dynamic-plan');assert.equal(withHref('https://example.com'),null);assert.equal(withHref('javascript:alert(1)'),null);assert.equal(withHref('../foo.html'),null);
 console.log('Agent control: validated states, priority filters, missing queue and safe report routes');
}


{
 const H=require('./modeling-agent.js'),task={id:'trade',year:2025,diagnostic:'Synthetic diagnostic',question:'Synthetic question',source_codes:['TEST'],state:'prepare_assumptions',models:['capital']},model={id:'capital',title:'Synthetic model',href:'scenario.html',limit:'Conditional experiment',state:'needs_assumptions'},route={model:'capital',title:model.title,href:model.href,limit:model.limit,state:'prepare_assumptions',arithmetic:'reproduced',blockers:[]};
 const coord={schema:1,rows:[{id:task.id,year:task.year,title:task.diagnostic,question:task.question,source_codes:task.source_codes,routes:[route]}]};
 assert.equal(H.gate(task,model,coord).ready,true);
 assert.equal(H.gate(null,model,null).ready,true);
 assert.equal(H.gate(task,model,null).ready,false);
 assert.equal(H.gate(task,{...model,state:'missing_inputs'},coord).ready,false);
 assert.equal(H.gate({...task,year:2024},model,coord).ready,false);
 assert.equal(H.gate({...task,state:'verify_diagnostic'},model,coord).ready,false);
 assert.equal(H.gate(task,model,{...coord,rows:[...coord.rows,...coord.rows]}).ready,false);
 for(const change of [{arithmetic:'not_covered'},{arithmetic:'mismatch'},{state:'verify_arithmetic'},{blockers:['inputs']},{model:'balance'}])assert.equal(H.gate(task,model,{...coord,rows:[{...coord.rows[0],routes:[{...route,...change}]}]}).ready,false);
 console.log('Verified model handoff: matching research task, arithmetic gate and manual experiment separation');
}
