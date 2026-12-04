const assert=require('node:assert/strict'),d=require('./dynamic-plan.js');
const m={names:['A','B'],output:[100000,100000],demand:[100000,100000],imports:[10000,10000],effects:[[100000,0],[0,100000]]};
const p={years:3,spare:0,investment:10,capitalRatio:1,depreciation:0,importLimit:100,allocation:'gap',growth:[5,5]};
let r=d.calculate(m,p);
assert.equal(r[0].alpha,0);assert.equal(r[0].investment,10);assert.equal(r[1].available,10);assert.ok(r[1].alpha>0&&r[1].alpha<1);
assert.equal(r[2].available,20);assert.ok(r[2].groups.every(g=>g.realized<=g.available+1e-9));
r=d.calculate(m,{...p,spare:100,importLimit:0});assert.equal(r[0].alpha,0);assert.equal(r[0].importBinding,true);
r=d.calculate(m,{...p,growth:[0,0]});assert.equal(r[0].alpha,1);assert.equal(r[0].investment,0);assert.equal(r[0].unusedInvestment,10);
r=d.calculate(m,{...p,allocation:'output',depreciation:50});assert.equal(r[2].available,15);
assert.throws(()=>d.calculate(m,{...p,growth:[-1,5]}));
const fs=require('node:fs'),path=require('node:path');
const balancePath=path.join(__dirname,'sectors.json');
if(fs.existsSync(balancePath)){
 const real=JSON.parse(fs.readFileSync(balancePath,'utf8'));
 assert.equal(real.names.length,19);
 const rr=d.calculate(real,{...p,spare:5,investment:1000,importLimit:500,capitalRatio:3,years:5,growth:real.names.map(()=>3)});
 assert.equal(rr.length,5);
 assert.ok(rr.every(r=>r.alpha>=0&&r.alpha<=1&&r.actualImport<=500+1e-7));
 assert.ok(rr.every(r=>r.groups.every(g=>g.realized<=g.available+1e-7*Math.max(1,g.available))));
 console.log('Verified actual balance dimensions and feasible five-period scenario');
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
let opt=d.allocateNext([10,10],[0,8],8,1,0,0);
near(opt.alpha,.8);near(opt.invest[0],8);near(opt.invest[1],0);
opt=d.allocateNext([10,10],[0,0],100,1,10,3);
near(opt.alpha,.3);near(opt.used,6);
opt=d.allocateNext([0,0],[0,0],10,3,0,0);
near(opt.alpha,1);near(opt.used,0);
opt=d.allocateNext([10,20],[0,0],15,1,0,0);
near(opt.alpha,.5);near(opt.used,15);
assert.throws(()=>d.allocateNext([10],[0],-1,1,0,0));
const variants=d.compare(m,p);
assert.equal(variants.length,3);
for(const v of variants)assert.equal(v.rows.length,p.years);
for(const r of variants[2].rows)near(r.nextAlpha,r.nextUpper);
const tests=d.sensitivity(m,{...p,investment:0});
assert.equal(tests.length,8);
assert.ok(tests.filter(t=>t.key==='investment').every(t=>!t.changed&&t.deltaPP===0));
const asym={...m,output:[100000,300000],demand:[100000,200000],effects:[[100000,100000],[0,100000]]};
const aa=d.compare(asym,{...p,years:2,spare:0,investment:5});
assert.ok(aa[2].rows[1].alpha>=aa[0].rows[1].alpha-1e-8&&aa[2].rows[1].alpha>=aa[1].rows[1].alpha-1e-8);
console.log('Dynamic plan tests passed');

const labor={cap:100,productivity:0,intensity:[10,20]};
const lr=d.calculate(m,{...p,spare:100,labor,allocation:"maximin"});
near(lr[0].requiredLabor,150);near(lr[0].actualLabor,100);near(lr[0].alpha,2/3);assert.ok(lr[0].laborBinding);
assert.ok(lr.every(x=>x.actualLabor<=100+1e-8));
near(d.laborNeed([10,10],{...labor,productivity:10},1),300/1.1);
assert.throws(()=>d.calculate(m,{...p,labor:{...labor,intensity:[10]}}));
assert.throws(()=>d.calculate(m,{...p,labor:{...labor,intensity:[10,NaN]}}));


const capital={years:2,budget:10,ratio:[1,2],depreciation:[10,5],growth:[0,0]};
let cr=d.capitalReproduction(m,capital);
assert.deepEqual(cr.initial,[100,200]);
near(cr.rows[0].replacement,20);near(cr.rows[0].invest,10);near(cr.rows[0].baselineGap,10);
near(cr.rows[0].groups[0].end,95);near(cr.rows[0].groups[1].end,195);
near(cr.rows[0].alpha,.95);near(cr.rows[1].replacement,19.25);
near(cr.rows[1].required,29.25);near(cr.finalGap,19.25);
cr=d.capitalReproduction(m,{...capital,budget:0});
near(cr.rows[1].groups[0].end,81);near(cr.rows[1].groups[1].end,180.5);
near(cr.rows[1].alpha,.81);
cr=d.capitalReproduction(m,{...capital,budget:1000,growth:[10,5]});
near(cr.rows[0].required,40);near(cr.rows[0].capitalGap,0);near(cr.rows[1].alpha,1);
near(cr.totalInvestment,cr.totalIdealInvestment);
cr=d.capitalReproduction(m,{...capital,budget:20,growth:[10,10]});
near(cr.rows[0].groups[0].maintenanceFunded,10);near(cr.rows[0].groups[1].maintenanceFunded,10);
near(cr.rows[0].groups[0].expansionFunded,0);near(cr.rows[0].baselineGap,0);
assert.throws(()=>d.capitalReproduction(m,{...capital,ratio:[0,1]}));
assert.throws(()=>d.capitalReproduction(m,{...capital,depreciation:[101,0]}));
if(fs.existsSync(balancePath)){
 const real=JSON.parse(fs.readFileSync(balancePath,'utf8')),n=real.names.length;
 const test=d.capitalReproduction(real,{years:5,budget:1000,ratio:Array(n).fill(3),depreciation:Array(n).fill(5),growth:Array(n).fill(3)});
 assert.equal(test.rows.length,5);assert.ok(test.rows.every(r=>r.invest<=1000+1e-6&&r.alpha>=0&&r.alpha<=1&&r.groups.length===19));
}
console.log('Full capital reproduction: maintenance priority, stock identity, underfunding and actual balance passed');


let capOpt=d.capitalMaximin([90,180],[100,200],15);
near(capOpt.alpha,.95);near(capOpt.invest[0],5);near(capOpt.invest[1],10);
capOpt=d.capitalMaximin([90,100],[100,200],20);
near(capOpt.alpha,.6);near(capOpt.invest[0],0);near(capOpt.invest[1],20);
capOpt=d.capitalMaximin([100,200],[100,200],100);
near(capOpt.alpha,1);near(capOpt.used,0);
capOpt=d.capitalMaximin([90,100],[100,200],0);
near(capOpt.alpha,.5);near(capOpt.used,0);
const asymmetricCapital={...capital,budget:10,depreciation:[0,20],growth:[20,0]};
const maintained=d.capitalReproduction(m,asymmetricCapital),maximized=d.capitalReproduction(m,{...asymmetricCapital,strategy:'maximin'});
assert.ok(maximized.rows[0].alpha>=maintained.rows[0].alpha-1e-8);
for(const row of maximized.rows){near(row.alpha,row.localOptimum);assert.ok(row.invest<=10+1e-8);}
assert.throws(()=>d.capitalReproduction(m,{...capital,strategy:'unknown'}));
assert.throws(()=>d.capitalMaximin([1],[1],-1));
console.log('Capital allocation: common fulfillment optimum, minimal funding and strategy validation passed');


const lpSolver=require('./resource-plan.js').solve;
const horizonParams={years:2,budget:10,ratio:[1,2],depreciation:[0,20],growth:[20,0]};
for(const objective of ['cumulative','terminal']){
 const opt=d.capitalHorizon(m,horizonParams,objective,lpSolver);
 assert.equal(opt.rows.length,2);
 assert.ok(opt.score>=Math.max(...opt.comparison.map(a=>a.score))-opt.tolerance);
 assert.ok(Math.abs(opt.score-opt.upper)<=opt.tolerance);
 assert.ok(opt.rows.every(r=>r.investment<=10+1e-6&&r.alpha>=0&&r.alpha<=1));
 for(const row of opt.rows)for(const g of row.groups)near(g.end,g.start-g.replacement+g.investment);
}
const one=d.capitalHorizon(m,{...horizonParams,years:1},'terminal',lpSolver);
near(one.rows[0].alpha,d.capitalReproduction(m,{...horizonParams,years:1,strategy:'maximin'}).rows[0].alpha);
const noInvest=d.capitalHorizon(m,{...horizonParams,budget:0},'cumulative',lpSolver);
near(noInvest.totalInvestment,0);
near(noInvest.rows[1].groups[1].end,128);
const enough=d.capitalHorizon(m,{...horizonParams,budget:10000},'cumulative',lpSolver);
assert.ok(enough.rows.every(r=>Math.abs(r.alpha-1)<1e-8));
assert.throws(()=>d.capitalHorizon(m,{...horizonParams,years:11},'terminal',lpSolver));
assert.throws(()=>d.capitalHorizon(m,horizonParams,'unknown',lpSolver));
if(fs.existsSync(balancePath)){
 const real=JSON.parse(fs.readFileSync(balancePath,'utf8')),n=real.names.length;
 const opt=d.capitalHorizon(real,{years:3,budget:1000,ratio:Array(n).fill(3),depreciation:Array(n).fill(5),growth:Array(n).fill(3)},'cumulative',lpSolver);
 assert.equal(opt.rows.length,3);assert.ok(opt.rows.every(r=>r.groups.length===19&&r.investment<=1000+1e-3));
 assert.ok(opt.score>=Math.max(...opt.comparison.map(a=>a.score))-opt.tolerance);
}
console.log('Full capital horizon: primal-dual verification, reference strategies and capital recurrence passed');


const fullLabor={cap:100,intensity:[1,1],productivity:[0,0]};
const laborPlan=d.capitalHorizon(m,{...horizonParams,budget:10000,fullLabor},'cumulative',lpSolver);
near(laborPlan.rows[0].laborNeed,220);
near(laborPlan.rows[0].laborUsed,100);
near(laborPlan.rows[0].alpha,100/220);
assert.ok(laborPlan.rows.every(r=>r.laborBinding&&r.laborUsed<=100+1e-8));
const improved=d.capitalHorizon(m,{...horizonParams,budget:10000,fullLabor:{...fullLabor,productivity:[10,0]}},'cumulative',lpSolver);
assert.ok(improved.score>laborPlan.score);
near(improved.rows[0].laborNeed,120/1.1+100);
const zeroLabor=d.capitalHorizon(m,{...horizonParams,fullLabor:{...fullLabor,cap:0}},'terminal',lpSolver);
near(zeroLabor.score,0);
assert.throws(()=>d.capitalHorizon(m,{...horizonParams,fullLabor:{...fullLabor,intensity:[0,0]}},'terminal',lpSolver));
assert.throws(()=>d.capitalHorizon(m,{...horizonParams,fullLabor:{...fullLabor,productivity:[-100,0]}},'terminal',lpSolver));
console.log('Full labor and capital: total-output labor budget, sector productivity and zero labor verified');


const fullImports={cap:10,intensity:[.1,.2],reduction:[0,0]};
const importPlan=d.capitalHorizon(m,{...horizonParams,budget:10000,fullImports},'cumulative',lpSolver);
near(importPlan.rows[0].importNeed,32);
near(importPlan.rows[0].importUsed,10);
near(importPlan.rows[0].alpha,10/32);
assert.ok(importPlan.rows.every(r=>r.importBinding&&r.importUsed<=10+1e-8));
const efficient=d.capitalHorizon(m,{...horizonParams,budget:10000,fullImports:{...fullImports,reduction:[10,20]}},'cumulative',lpSolver);
near(efficient.rows[0].importNeed,26.8);
assert.ok(efficient.score>importPlan.score);
const combined=d.capitalHorizon(m,{...horizonParams,budget:10000,fullImports,fullLabor},'cumulative',lpSolver);
assert.ok(combined.rows.every(r=>r.importUsed<=10+1e-8&&r.laborUsed<=100+1e-8));
const noImports=d.capitalHorizon(m,{...horizonParams,budget:10000,fullImports:{...fullImports,cap:0}},'terminal',lpSolver);
near(noImports.score,0);
assert.throws(()=>d.capitalHorizon(m,{...horizonParams,fullImports:{...fullImports,reduction:[51,0]}},'terminal',lpSolver));
console.log('Full intermediate import limits, compound efficiency, joint constraints and zero import verified');


const stressBase={...horizonParams,budget:10,fullLabor:{cap:1000,intensity:[1,1],productivity:[5,5]},fullImports:{cap:1000,intensity:[.1,.2],reduction:[0,0]}};
const shock={budget:50,laborCap:20,importCap:20,depreciation:5,productivity:5};
const stress=d.capitalStress(m,stressBase,'cumulative',lpSolver,shock);
assert.equal(stress.results.length,7);
assert.equal(stress.results[0].id,'base');
near(stress.results[0].fixed.score,stress.results[0].score);
assert.ok(stress.results.every(r=>r.score<=stress.maximumScore+1e-5));
assert.ok(stress.results.every(r=>r.fixed.status!=='feasible'||r.fixed.score<=r.score+1e-5));
assert.ok(stress.results.find(r=>r.id==='joint').score<=Math.min(...stress.results.slice(1,-1).map(r=>r.score))+1e-5);
assert.equal(stress.results.find(r=>r.id==='budget').fixed.status,'budget_exceeded');
assert.equal(stress.results.find(r=>r.id==='joint').params.budget,5);
assert.deepEqual(stress.results.find(r=>r.id==='joint').params.fullLabor.productivity,[0,0]);
const calm=d.capitalStress(m,stressBase,'terminal',lpSolver,{budget:0,laborCap:0,importCap:0,depreciation:0,productivity:0});
assert.equal(calm.results.length,1);near(calm.minimumScore,calm.maximumScore);
assert.throws(()=>d.capitalStress(m,horizonParams,'terminal',lpSolver,shock));
assert.throws(()=>d.capitalStress(m,stressBase,'terminal',lpSolver,{...shock,budget:101}));
console.log('Capital stress: joint resource shocks, fixed calendar feasibility and adaptation checked');

const evidence=require('./economic-model-evidence.js'),meta={fingerprint:'a'.repeat(64),sha256:'b'.repeat(64),importSha256:'c'.repeat(64)};
const packet=evidence.packet('capital',combined,{...horizonParams,budget:10000,fullLabor,fullImports},meta);
assert.equal(packet.cards.length,3);assert.equal(packet.fingerprint,meta.fingerprint);
assert.ok(packet.cards.every((c,i)=>c.id==='knowledge-'+(i+1)&&c.description.includes(meta.sha256)&&c.description.includes(meta.importSha256)&&c.description.length<=800&&c.limit.length<=300));
assert.throws(()=>evidence.packet('capital',combined,{...horizonParams,fullImports},{...meta,importSha256:null}));
assert.throws(()=>evidence.packet('capital',{...combined,upper:combined.score+combined.tolerance+1},horizonParams,meta));
const priceEvidence=evidence.packet('price',{basket:110,basketImport:4,basketResidual:6,rows:[{name:'A',weight:.5,change:10,contribution:5,direct:6,indirect:4}]},{},meta);
assert.equal(priceEvidence.cards.length,2);
assert.ok(priceEvidence.cards[1].description.includes('вклад 5'));
const forecastEvidence=evidence.packet('forecast',{origin:2024,target:2025,horizon:1,point:2,low:1,high:3,training_n:15,folds:Array(5).fill({}),holdout:{mae:1,rmse:2,bias:0},baseline:{mae:2},skill_vs_last_pct:50},{},meta);
assert.equal(forecastEvidence.cards.length,2);
assert.throws(()=>evidence.packet('forecast',{folds:[]},{},meta));
assert.throws(()=>evidence.packet('price',{basket:NaN,basketImport:1,basketResidual:2,rows:[{}]},{},meta));
console.log('Model evidence: bounded cards, provenance and checked results verified');


{
 const A=require('./analyst-scenario.js'),base={...A.defaults,years:3,spare:0,investment:10,capitalRatio:1,depreciation:0,importLimit:100,growth:5};
 const r=A.run(m,base);
 assert.equal(r.variants.length,3);
 const exact=d.compare(m,{...base,growth:[5,5],allocation:'maximin'});
 r.variants.forEach((v,i)=>{assert.deepEqual(v.rows,exact[i].rows);assert.deepEqual(v.terminal,v.rows.at(-1));assert.equal(v.cumulativeDemand,v.rows.reduce((s,a)=>s+a.actualDemand,0));});
 const zero=A.run(m,{...base,importLimit:0});
 assert.ok(zero.variants.every(v=>v.rows.every(a=>a.alpha===0&&a.actualImport===0)));
 assert.throws(()=>A.run(m,{...base,growth:-1}));assert.throws(()=>A.run(m,{...base,years:2.5}));assert.throws(()=>A.run(m,{...base,investment:NaN}));
 const html=fs.readFileSync(path.join(__dirname,'analyst-scenario-panel.html'),'utf8');
 for(const k of Object.keys(A.specs))assert.equal(html.split('id="asc-'+k+'"').length,2);
 for(const id of ['asc-form','asc-run','asc-reset','asc-export','asc-status','asc-graph','asc-result'])assert.equal(html.split('id="'+id+'"').length,2);
 console.log('Analyst scenario console: verified solver parity, constraints, validation and controls');
}


{
 const A=require('./analyst-scenario.js'),balance='a'.repeat(64),manifest='b'.repeat(64),record={id:'a',name:'  Базовый  ',created:'2026-12-02T09:00:00Z',model:'dynamic-2021-v1',balance,manifest,params:{...A.defaults,years:3}};
 const a=A.record(record),b=A.record({...record,id:'b',name:'Инвестиции',params:{...a.params,investment:2000}});
 assert.equal(a.name,'Базовый');assert.deepEqual(A.add([a],b),[b,a]);assert.throws(()=>A.add([a],a));assert.throws(()=>A.history([a,a]));
 assert.throws(()=>A.record({...a,balance:'unknown'}));assert.throws(()=>A.record({...a,params:{...a.params,years:0}}));assert.throws(()=>A.record({...a,model:'other'}));
 assert.throws(()=>A.add(Array.from({length:30},(_,i)=>({...a,id:'x'+i})),b));
 const c=A.compareSaved(m,a,b,balance),ar=A.run(m,a.params),br=A.run(m,b.params);
 c.forEach((v,i)=>{assert.equal(v.id,ar.variants[i].id);assert.equal(v.deltaPP,100*(br.variants[i].terminal.alpha-ar.variants[i].terminal.alpha));assert.equal(v.deltaDemand,br.variants[i].cumulativeDemand-ar.variants[i].cumulativeDemand);});
 assert.throws(()=>A.compareSaved(m,a,{...b,params:{...b.params,years:5}},balance));
 assert.throws(()=>A.compareSaved(m,a,b,'c'.repeat(64)));
 const html=fs.readFileSync(path.join(__dirname,'analyst-scenario-panel.html'),'utf8');
 for(const id of ['asc-name','asc-save','asc-history-left','asc-history-right','asc-restore','asc-compare','asc-remove','asc-history-status','asc-history-result'])assert.equal(html.split('id="'+id+'"').length,2);
 console.log('Analyst scenario history: limits, validation, provenance compatibility and recomputation checked');
}

{
 const E=require('./calibration-experiment.js'),A=require('./analyst-scenario.js');
 const p={...A.defaults,years:3,spare:0,investment:10,capitalRatio:1,depreciation:0,importLimit:100,growth:5};
 const identical=E.compare(m,p,{capitalRatio:1,depreciation:0});
 assert.equal(identical.rows.length,3);
 assert.ok(identical.rows.every(v=>v.deltaDemand===0&&v.deltaPP===0&&v.periods.length===3&&v.periods.every(t=>t.deltaPP===0)));
 const alternate=E.compare(m,p,{capitalRatio:2,depreciation:10});
 const direct=A.run(m,{...p,capitalRatio:2,depreciation:10});
 alternate.rows.forEach(v=>{const x=direct.variants.find(w=>w.id===v.id);assert.equal(v.testDemand,x.cumulativeDemand);assert.equal(v.periods.at(-1).testShare,100*x.terminal.alpha);});
 assert.equal(p.capitalRatio,1);assert.equal(p.depreciation,0);
 assert.throws(()=>E.compare(m,p,{capitalRatio:2,depreciation:10,investment:100}));
 assert.throws(()=>E.compare(m,p,{capitalRatio:0,depreciation:10}));
 console.log('Calibration experiment: paired targets, identical control, solver parity and parameter isolation verified');
}

{
 const E=require('./calibration-experiment.js'),A=require('./analyst-scenario.js');
 const p={...A.defaults,years:3};
 const grid=E.screen(m,p,[2,3,4],[2,5,8]);
 assert.equal(grid.cases.length,9);
 assert.ok(grid.cases.every(c=>c.assumptionOnly&&c.rows.length===3));
 const control=grid.cases.find(c=>c.capitalRatio===3&&c.depreciation===5);
 assert.ok(control.rows.every(r=>r.deltaPP===0&&r.deltaDemand===0));
 for(const c of grid.cases){
  const direct=E.compare(m,p,{capitalRatio:c.capitalRatio,depreciation:c.depreciation});
  assert.deepEqual(c.rows,direct.rows.map(v=>({id:v.id,deltaPP:v.deltaPP,deltaDemand:v.deltaDemand})));
 }
 assert.throws(()=>E.screen(m,p,[2,2],[5]));
 assert.throws(()=>E.screen(m,p,[1,2,3,4,5,6],[1,2,3,4,5]));
 assert.throws(()=>E.screen(m,p,[0],[5]));
 assert.throws(()=>E.screen(m,p,[],[5]));
 console.log('Calibration grid: bounded combinations, control and solver parity verified');
}

{
 const P=require('./calibration-grid-publish.js');
 assert.throws(()=>P.build(Buffer.from(JSON.stringify(m)),'invalid'));
 assert.throws(()=>P.build(Buffer.from(JSON.stringify({names:Array(19).fill('duplicate')})),'2026-12-02T09:00:00Z'));
 console.log('Scheduled calibration artifact rejects invalid timestamps and duplicate balance groups');
}

{
 const S=require('./automatic-scenario-screen.js');
 const cases=S.CASES.map(c=>({id:c.id,params:{...S.BASE,...c.changes},variants:[{id:'maximin',terminalShare:{base:.8,import:.6,capacity:.7,joint:.5,investment:.9}[c.id],cumulativeDemand:{base:100,import:80,capacity:90,joint:75,investment:110}[c.id]}]}));
 const v=S.interaction(cases)[0];
 near(v.terminalPP.interaction,0);near(v.cumulativeDemand.importLoss,20);near(v.cumulativeDemand.capacityLoss,10);near(v.cumulativeDemand.jointLoss,25);near(v.cumulativeDemand.interaction,-5);
 const bad=JSON.parse(JSON.stringify(cases));bad.find(r=>r.id==='joint').params.growth=4;
 assert.throws(()=>S.interaction(bad));
 assert.throws(()=>S.interaction(cases.filter(r=>r.id!=='joint')));
 const broken=JSON.parse(JSON.stringify(cases));broken.find(r=>r.id==='import').variants[0].terminalShare=NaN;
 assert.throws(()=>S.interaction(broken));
 const report=S.screen(m,{schema:1,rows:[]},{schema:1,rows:[]},'2026-12-04T06:00:00Z',{});
 assert.equal(report.interaction.length,3);assert.deepEqual(report.interaction,S.interaction(report.rows));
 console.log('Joint scenario interaction: matched assumptions, contrasts and scheduled report verified');
}
