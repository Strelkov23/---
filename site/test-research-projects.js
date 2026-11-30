const assert=require('node:assert/strict'),P=require('./research-projects.js');
const x={title:'Article',url:'https://doi.org/10.1234/ABC',authors:'A'},y={title:'Article revised',url:'http://dx.doi.org/10.1234/abc',pages:'1-2'};
const rows=P.merge([x],[y]);assert.equal(rows.length,1);assert.equal(rows[0].authors,'A');assert.equal(rows[0].pages,'1-2');
assert.throws(()=>P.item({title:'Bad',url:'javascript:alert(1)'}));
assert.throws(()=>P.item({title:'Bad',url:'https://a:b@example.org/'}));
const base={schema:1,projects:[{id:'a',title:'Research',note:'note',items:rows}]};
const saved=P.parse(P.encode(base));assert.deepEqual(saved,P.validate(base));
const copy=P.importCopy(base,base,()=> 'b');assert.equal(copy.projects.length,2);assert.equal(base.projects.length,1);
assert.throws(()=>P.importCopy(base,base,()=> 'a'));
assert.throws(()=>P.parse('{"schema":2,"projects":[]}'));
assert.throws(()=>P.validate({schema:1,projects:[base.projects[0],base.projects[0]]}));
assert.match(P.reference(rows[0],0),/С\. 1-2/);
const added=P.addToProject(base,'a',[{title:'Second',url:'https://example.org/report',type:'Ведомство',source:'Agency',date:'2025'}]);
assert.equal(added.projects[0].items.length,2);assert.equal(base.projects[0].items.length,1);
assert.throws(()=>P.addToProject(base,'missing',[x]));
assert.match(P.bibtex(added.projects[0].items),/@article\{project1/);
assert.match(P.bibtex(added.projects[0].items),/@misc\{project2/);
assert.match(P.ris(added.projects[0].items),/DO  - 10\.1234\/abc/);
assert.match(P.ris(added.projects[0].items),/TY  - GEN/);
assert.equal(P.item({...x,doi:'wrong'}).doi,'10.1234/abc');
console.log('Research projects: validation, DOI deduplication and non-destructive import passed');

{
 const E=require('./research-experiments.js'),h='c'.repeat(64),saved='2026-11-30T12:00:00.000Z';
 const data={schema:1,fingerprint:h,hashes:{'capital-data.json':h,'sector-passports.json':h},observation:{title:'Тест',year:2024},base_output:100,result:{A:{output:100,unmetDemand:20},B:{output:110,unmetDemand:10}}};
 const a={id:'exp-a',title:'Первый',kind:'potential',saved,data},b={...a,id:'exp-b',title:'Второй',data:{...data,result:{A:{output:105,unmetDemand:15},B:{output:112,unmetDemand:8}}}};
 const r=E.compare(a,b);assert.equal(r.rows.length,4);assert.deepEqual(r.rows.map(x=>x.delta),[5,-5,2,-2]);
 const state=P.addExperiment(P.addExperiment(base,'a',a),'a',b);
 assert.equal(state.projects[0].experiments.length,2);assert.equal(base.projects[0].experiments,undefined);
 assert.deepEqual(P.parse(P.encode(state)),state);
 assert.equal(P.importCopy(base,state,()=> 'c').projects[1].experiments.length,2);
 assert.equal(P.addToProject(state,'a',[x]).projects[0].experiments.length,2);
 assert.throws(()=>P.addExperiment(state,'a',a));
 assert.throws(()=>E.compare(a,{...b,data:{...b.data,fingerprint:'d'.repeat(64)}}));
 assert.throws(()=>E.compare(a,{...b,data:{...b.data,observation:{year:2023}}}));
 assert.throws(()=>E.compare(a,a));assert.throws(()=>E.validate({...a,kind:'credit'}));
 assert.throws(()=>P.experiment({...a,data:{...data,extra:Infinity}}));
 assert.match(E.report(a,b,r),/Полный протокол второго эксперимента/);
 console.log('Research experiment storage, comparison and backward-compatible backups passed');
}

{
 const S=require('./research-synthesis-report.js'),h='c'.repeat(64),saved='2026-11-30T12:00:00.000Z';
 const exp={id:'exp-syn',title:'Опыт',kind:'potential',saved,data:{schema:1,fingerprint:h,hashes:{'capital-data.json':h,'sector-passports.json':h},observation:{title:'Тест',year:2024},result:{A:{output:100,unmetDemand:20},B:{output:110,unmetDemand:10}}}};
 const report={schema:1,method_version:'1.0',data_fingerprint:h,start:'2022',end:'2024',series:[{passport:{title:'Выпуск',unit:'млн руб.',source:'https://example.org/stats'},sha256:h,territory:'РФ',summary:{rows:[{period:'2022',value:100},{period:'2023',value:null},{period:'2024',value:110}],delta:999}}]};
 const d=S.prepare(exp,report,0,x,'Как меняется выпуск?');assert.equal(d.cards.length,5);assert.equal(d.statistic.delta,10);assert.equal(d.statistic.observed,2);assert.equal(d.statistic.expected,3);assert.ok(d.cards[4].limit.includes('Полный текст не анализировался'));assert.ok(!d.cards[3].description.includes('999'));
 assert.throws(()=>S.prepare(exp,{...report,data_fingerprint:'d'.repeat(64)},0,x,'вопрос'));
 assert.throws(()=>S.prepare(exp,report,0,x,''));
 assert.throws(()=>S.statistical({...report,end:'2025'},0));
 assert.match(S.report(d),/Статистические наблюдения/);
 console.log('Research synthesis: separated evidence, strict snapshots and independent descriptive arithmetic passed');
}

{
 const L=require('./literature-evidence.js'),a={id:'q1',source:x,locator:'с. 5',quote:'Рост инвестиций ограничен стоимостью кредита.'},b={id:'q2',source:y,locator:'с. 8',quote:'Занятость и производительность.'};
 assert.equal(L.search([a,b],'инвестиции кредит').length,1);assert.equal(L.search([a,b],'инвестиции')[0].entry.id,'q1');
 assert.equal(L.cards([a])[0].href,'https://doi.org/10.1234/abc');assert.ok(L.cards([a])[0].description.includes(a.quote));
 assert.throws(()=>L.cards([]));assert.throws(()=>P.excerpt({...a,quote:'x'.repeat(601)}));assert.throws(()=>P.excerpts([a,a]));
 const state={schema:1,projects:[{...base.projects[0],excerpts:[a,b]}]};assert.equal(P.parse(P.encode(state)).projects[0].excerpts.length,2);
 assert.equal(P.addToProject(state,'a',[x]).projects[0].excerpts.length,2);
 assert.deepEqual(L.audit('вывод [knowledge-1] [knowledge-9]',L.cards([a])).unknown,['knowledge-9']);
 assert.equal(L.audit('без ссылок',L.cards([a])).missing,true);
 console.log('Literature excerpts: local search, provenance, limits and citation IDs checked');
}

{
 const R=require('./experiment-replay.js'),I=require('./sector-integrated.js'),h='c'.repeat(64),obs={code:'test',year:2024,utilization_pct:80};
 const common={years:2,lag:1,retirement:0,demandGrowth:10,target:80,capitalCost:2,price:3,variableCost:1,discount:0,fixedCost:50,initialCash:0,dscrThreshold:1.2,publicLimit:20};
 const p={privateBudget:20,grant:10,tax:20,loanShare:50,rate:10,term:2,laborGrowth:0,productivityGrowth:0,materialGrowth:0,materialIntensityGrowth:0},assumptions=[p,{...p,tax:10}];
 const manifest={data_fingerprint:h,files:{'capital-data.json':{sha256:h}}},entry={sha256:h,data:{capacity:[obs]}};
 const exp={kind:'integrated',data:{schema:1,base_output:100,fingerprint:h,source_sha256:h,observation:obs,common,assumptions,result:I.compare(80,common,...assumptions)}};
 assert.equal(R.verify(exp,manifest,entry).state,'reproduced');
 const damaged=JSON.parse(JSON.stringify(exp));damaged.data.result.A.rows[0].producer+=5;
 const check=R.verify(damaged,manifest,entry);assert.equal(check.state,'mismatch');assert.ok(check.differences.includes('result.A.rows.0.producer'));assert.ok(check.ledger.length);
 assert.equal(R.verify({...exp,data:{...exp.data,fingerprint:'d'.repeat(64)}},manifest,entry).state,'snapshot_mismatch');
 assert.equal(R.verify({...exp,data:{...exp.data,observation:{...obs,utilization_pct:81}}},manifest,entry).state,'observation_mismatch');
 assert.equal(R.verify({...exp,kind:'portfolio'},manifest,entry).state,'unsupported');
 const J=require('./sector-investment.js'),B=require('./sector-policy.js'),F=require('./sector-fiscal.js'),C=require('./sector-credit.js');
 const fiscalCommon={...common,privateBudget:20,referenceRate:20};
 const fiscalPolicies=[{taxRate:20,grant:5},{taxRate:10,grant:10}];
 const creditPolicies=[{budget:20,share:50,rate:10,term:2},{budget:30,share:40,rate:8,term:2}];
 const policy={privateBudget:20,publicBudget:10,grantA:25,grantB:75,rate:.1};
 for(const [kind,extra,result,alter] of [
  ['investment',{budgets:[10,20]},J.compare(80,common,10,20),'cash'],
  ['policy',{policy},B.compare(80,common,20,10,25,75,.1),'spent'],
  ['fiscal',{common:fiscalCommon,policies:fiscalPolicies},F.compare(80,fiscalCommon,...fiscalPolicies),'netBudget'],
  ['credit',{policies:creditPolicies},C.compare(80,common,...creditPolicies),'debt']
 ]){
  const record={kind,data:{...exp.data,...extra,result}};
  assert.equal(R.verify(record,manifest,entry).state,'reproduced',kind);
  const tampered=JSON.parse(JSON.stringify(record));tampered.data.result.A.rows[0][alter]+=7;
  const r=R.verify(tampered,manifest,entry);assert.equal(r.state,'mismatch',kind);assert.ok(r.differences.includes('result.A.rows.0.'+alter),kind);assert.ok(r.ledger.length,kind);
  assert.equal(R.verify(record,manifest,{...entry,sha256:'d'.repeat(64)}).state,'snapshot_mismatch',kind);
 }
 console.log('Experiment replay: five models, altered results, ledger identities and snapshot rejection passed');
}

{
 const S=require('./research-synthesis-report.js'),B=require('./report-builder.js'),D=require('./data-registry.js'),h='c'.repeat(64);
 const passport={id:'wdi:test',code:'test',group:'wdi',file:'wdi.json',title:'Тестовый ряд',unit:'ед.',territory:'Россия',source:'https://example.org/stats',count:2};
 const data={test:{values:{2022:100,2024:110}}},entry={data,sha256:h},registry={rows:[passport]},manifest={data_fingerprint:h,files:{'wdi.json':{sha256:h}}};
 const summary=B.describe(D.observations(passport,data),{start:'2022',end:'2024',territory:'Россия'});
 const report={schema:1,method_version:'1.0',data_fingerprint:h,start:'2022',end:'2024',series:[{passport,file:'wdi.json',sha256:h,territory:'Россия',summary}]};
 const verify=r=>S.verifyStatistical(r,0,manifest,registry,entry);
 assert.equal(verify(report).state,'reproduced');
 const damaged=JSON.parse(JSON.stringify(report));damaged.series[0].summary.rows[0].value+=1;
 assert.equal(verify(damaged).state,'mismatch');assert.ok(verify(damaged).differences.includes('summary.rows.0.value'));
 const subtle=JSON.parse(JSON.stringify(report));subtle.series[0].summary.rows[0].value+=1e-10;
 assert.equal(verify(subtle).state,'mismatch');
 const changed=JSON.parse(JSON.stringify(report));changed.series[0].passport.unit='руб.';
 assert.equal(verify(changed).state,'passport_mismatch');
 assert.equal(verify({...report,data_fingerprint:'d'.repeat(64)}).state,'snapshot_mismatch');
 assert.equal(S.verifyStatistical(report,0,manifest,registry,{...entry,sha256:'d'.repeat(64)}).state,'snapshot_mismatch');
 console.log('Scientific synthesis: exact source levels, passport and snapshot verification passed');
}

{
 const S=require('./research-synthesis-report.js');
 const cards=Array.from({length:5},(_,i)=>({id:'knowledge-'+(i+1),limit:i===4?'Только библиография.':'Ограничение. Импортированный протокол, не пересчитан независимо.'}));
 const state=(statistics,model)=>({statistics:{state:statistics},model:{state:model}});
 assert.equal(S.canDraft(undefined),false);
 for(const s of ['mismatch','passport_mismatch','snapshot_mismatch','unavailable'])assert.equal(S.canDraft(state(s,'reproduced')),false);
 for(const s of ['mismatch','observation_mismatch','snapshot_mismatch','unavailable'])assert.equal(S.canDraft(state('reproduced',s)),false);
 const verified=state('reproduced','reproduced'),partial=state('reproduced','unsupported');
 assert.equal(S.canDraft(verified),true);assert.equal(S.canDraft(partial),true);
 assert.match(S.verifiedCards(cards,verified)[0].limit,/Повторный расчёт совпал/);
 assert.match(S.verifiedCards(cards,partial)[0].limit,/не поддерживает повторный расчёт/);
 assert.match(S.verifiedCards(cards,verified)[3].limit,/сверены с опубликованным снимком/);
 assert.deepEqual(S.verifiedCards(cards,verified)[4],cards[4]);
 assert.throws(()=>S.verifiedCards(cards,state('mismatch','reproduced')));
 assert.match(cards[0].limit,/Импортированный протокол/);
 console.log('Scientific AI handoff: mandatory verification, partial-model disclosure and fail-closed gate passed');
}
