const assert=require('node:assert/strict'),R=require('./plan-register.js'),A=require('./analyst-cockpit.js');
const row={dataset:'wdi',series:'X',title:'Тест',territory:'Россия',frequency:'annual',unit:'%',kind:'fact',source:'https://example.org/x'};
const groups=R.facts({schema:1,rows:[{...row,period:'2021',value:'10'},{...row,period:'2022',value:'12'}]}),s=[...groups.values()][0],meta={id:'a',created:'2026-11-26T00:00:00Z',sha256:'a'.repeat(64),manifest:'b'.repeat(64)},p={name:'План',note:'Гипотеза',baseYear:2021,endYear:2023,endValue:14,direction:'higher'};
const a=R.create(s,p,meta),b=R.create(s,{...p,parent:'a',endValue:16},{...meta,id:'b'}),c=R.create(s,{...p,endValue:12},{...meta,id:'c'});
const official={rows:[{id:'x',year:2022,plan:8,actual:7,direction:'le',plan_source:'s',plan_vintage:'v',actual_source:'f',favorable_gap:1}]};
let r=A.summarize([a,b,c],groups,official,2022);assert.equal(r.versions,3);assert.equal(r.local.total,2);assert.equal(r.local.met,1);assert.equal(r.local.deviation,1);assert.equal(r.public.met,1);assert.deepEqual(r.rows.map(x=>x.id),['b','c']);
r=A.summarize([a,b,c],groups,official,2024);assert.equal(r.local.outside,2);assert.equal(r.public.total,0);assert.throws(()=>A.summarize([b],groups,official,2022));console.log('Analyst cockpit: terminal versions, independent scopes, missing and out-of-range goals OK');

const filterFixture=[{id:'one',name:'План роста',title:'Инвестиции',status:'Цель достигнута'},{id:'two',name:'Отраслевой план',title:'Выпуск',status:'Отклонение от цели'},{id:'three',title:'Учёт труда',status:'Несовместимый ряд'},{id:'four',title:'ВВП',status:'Вне траектории'},{id:'five',title:'Инвестиции',status:'Нет факта'}];
assert.deepEqual(A.filterRows(filterFixture,{status:'met'}).map(x=>x.id),['one']);
assert.deepEqual(A.filterRows(filterFixture,{status:'deviation'}).map(x=>x.id),['two']);
assert.deepEqual(A.filterRows(filterFixture,{status:'missing'}).map(x=>x.id),['three','five']);
assert.deepEqual(A.filterRows(filterFixture,{status:'outside'}).map(x=>x.id),['four']);
assert.deepEqual(A.filterRows(filterFixture,{query:'  ИНВЕСТИЦИИ  РОСТА '}).map(x=>x.id),['one']);
assert.deepEqual(A.filterRows(filterFixture,{query:'учет'}).map(x=>x.id),['three']);
assert.equal(A.filterRows(filterFixture,{status:'met',query:'выпуск'}).length,0);
assert.throws(()=>A.filterRows(filterFixture,{status:'invalid'}));
assert.equal(A.filterRows(filterFixture).length,5);
const fs=require('node:fs'),html=fs.readFileSync(require('node:path').join(__dirname,'analyst-cockpit.html'),'utf8');
for(const id of ['ac-year','ac-scope','ac-filter','ac-query','ac-reset','ac-export','ac-result-count','ac-table','ac-public-table','ac-local-results','ac-public-results'])assert.equal(html.split('id="'+id+'"').length,2,id);
console.log('Analyst workspace: combined text/status filters, missing observations, empty results and unique control IDs OK');


{
 const built='2026-12-02T09:00:00Z',base={schema:1,built};
 const reports={agents:{...base,agents:[{id:'one',state:'ok'},{id:'two',state:'attention'}]},statistics:{...base,rows:{X:{values:{2025:1}},Y:{values:{}}}},literature:{...base,rows:{}},scenarios:{...base,mode:'deterministic_sensitivity',rows:[{variants:[{},{}]}]},cloud:{...base,status:'not_scheduled',draft:{generated:'2026-12-01T09:00:00Z',rows:[{}]}}};
 const cards=A.autonomy(reports);
 assert.deepEqual(cards.map(x=>x.metric),['1 / 2','1','0','2','1','—']);
 assert.deepEqual(cards.map(x=>x.state),['review','ready','waiting','ready','waiting','waiting']);
 assert.ok(cards[4].detail.includes('2026-12-01'));
 assert.ok(A.autonomy({}).every(x=>x.metric==='—'&&x.state==='waiting'));
 reports.cloud.status='unavailable_or_rejected';assert.equal(A.autonomy(reports)[4].state,'review');
 reports.cloud.status='generated';assert.equal(A.autonomy(reports)[4].state,'ready');
 reports.agents.agents.push(reports.agents.agents[0]);assert.equal(A.autonomy(reports)[0].metric,'—');
 for(const id of ['ac-autonomy','ac-autonomy-status','ac-autonomy-cards','ac-autonomy-reload','ac-autonomy-filter','ac-autonomy-count'])assert.equal(html.split('id="'+id+'"').length,2,id);
}

{
 const base={schema:1,built:'2026-12-02T09:00:00Z'};
 const rows=['output','gap','maximin'].map((id,i)=>({id,state:i===0?'assumption_sensitive':'no_variation_in_grid',admission:'not_admitted',sensitivity_span_pp:i===0?2:0}));
 const reports={calibration:{...base,rows}};
 let cards=A.autonomy(reports);
 assert.equal(cards.length,6);
 assert.equal(cards[5].metric,'1 / 3');
 assert.equal(cards[5].state,'review');
 assert.deepEqual(A.filterAutonomy(cards,'review').map(r=>r.id),['calibration']);
 assert.equal(A.filterAutonomy(cards,'waiting').length,5);
 assert.equal(A.filterAutonomy(cards,'ready').length,0);
 assert.equal(A.filterAutonomy(cards).length,6);
 assert.throws(()=>A.filterAutonomy(cards,'bad'));
 rows[0].state='no_variation_in_grid';rows[0].sensitivity_span_pp=0;
 assert.equal(A.autonomy(reports)[5].state,'ready');
 rows[0].admission='admitted';assert.equal(A.autonomy(reports)[5].metric,'—');
 rows[0].admission='not_admitted';rows[1].id='output';
 assert.equal(A.autonomy(reports)[5].state,'waiting');
 console.log('Autonomy: calibration admission boundary, verified module states and filters OK');
}

require('./test-analyst-research-queue.js');

{
 const built='2026-12-02T10:00:00Z',base={schema:1,built,status:'not_scheduled',draft:null};
 const card=c=>A.autonomy({cloud:c}).find(x=>x.id==='cloud');
 const prior={at:'2026-12-02T09:00:00Z',status:'unavailable_or_rejected'};
 assert.equal(card({...base,last_cycle:prior}).state,'review');
 assert.match(card({...base,last_cycle:prior}).detail,/Последний цикл/);
 assert.match(card({...base,last_cycle:{...prior,reason:'gateway_disabled'}}).detail,/Генерация отключена/);
 assert.ok(!card({...base,last_cycle:{...prior,reason:'raw error'}}).detail.includes('raw error'));
 assert.equal(card({...base,last_cycle:{...prior,at:'2027-01-01T00:00:00Z'}}).state,'waiting');
 assert.equal(card({...base,last_cycle:{...prior,status:'generated'},draft:{generated:prior.at,rows:[{}]}}).state,'ready');
 console.log('Cloud autonomy overview retains the last valid scheduled-cycle outcome');
}
