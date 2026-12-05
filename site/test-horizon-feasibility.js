const assert=require('node:assert/strict'),H=require('./horizon-feasibility.js'),R=require('./resource-plan.js'),real=require('./sectors.json');
const m={names:['A'],output:[100000],demand:[100000],imports:[10000],effects:[[100000]]};
const p={years:3,lag:1,spare:5,capitalRatio:1,depreciation:0,growth:[10],floors:[100,100,100],budgets:[10,10,0],importLimits:[100,100,100]};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);
let r=H.calculate(m,p,R.solve);near(r.beta,.5);assert.equal(r.full,false);near(r.rows[0].commissioned,0);near(r.rows[2].investment,0);
r=H.calculate(m,{...p,lag:2},R.solve);near(r.beta,5/21);near(r.rows[1].commissioned,0);
r=H.calculate(m,{...p,spare:100,importLimits:[0,100,100]},R.solve);near(r.beta,0);
r=H.calculate(m,{...p,spare:100},R.solve);near(r.beta,1);assert.equal(r.full,true);
r=H.calculate(m,{...p,years:1,floors:[0],budgets:[0],importLimits:[0]},R.solve);near(r.beta,1);
r=H.calculate(m,{...p,spare:0,floors:[0,0,100],budgets:[20,0,0],depreciation:100},R.solve);near(r.beta,0);
r=H.calculate(m,{...p,spare:0,floors:[0,0,100],budgets:[20,0,0],lag:2,depreciation:100},R.solve);near(r.beta,20/33.1);
assert.throws(()=>H.calculate(m,{...p,lag:0},R.solve));
r=H.calculate(real,{...p,growth:real.names.map(()=>3)},R.solve);assert.ok(r.beta>=0&&r.beta<=1);assert.equal(r.rows[0].groups.length,19);assert.ok(r.gap<1e-6);
console.log('Horizon feasibility: lag, annual limits, depreciation, zero target and real balance OK');
const resource={name:'Энергия',unit:'МВт·ч',source:'Эталон',intensity:[2],limits:[100,10,100]};
r=H.calculate(m,{...p,spare:100,resources:[resource]},R.solve);near(r.beta,10/42);near(r.rows[1].resources[0].used,10);
r=H.calculate(m,{...p,spare:100,resources:[{...resource,annualProductivity:20}]},R.solve);near(r.beta,10*1.2**2/42);
assert.throws(()=>H.calculate(m,{...p,resources:[{...resource,intensity:[null]}]},R.solve));assert.throws(()=>H.calculate(m,{...p,resources:[{...resource,limits:[1]}]},R.solve));

const constrained=H.calculate(m,{...p,spare:100,resources:[resource]},R.solve);
const bottleneck=constrained.bottlenecks.find(v=>v.period===2&&v.kind==='resource');
assert.equal(bottleneck.state,'binding');near(bottleneck.used,10);near(bottleneck.slack,0);near(bottleneck.fullTargetGap,32);
assert.equal(constrained.bottlenecks.length,12);
const noImport=H.calculate(m,{...p,spare:100,importLimits:[0,100,100]},R.solve);
const importGap=noImport.bottlenecks.find(v=>v.period===1&&v.kind==='imports');
assert.equal(importGap.utilization,null);assert.equal(importGap.state,'binding');near(importGap.fullTargetGap,1);
assert.ok(noImport.bottlenecks.filter(v=>v.kind==='investment').every(v=>v.fullTargetGap===null));
assert.ok(constrained.bottlenecks.every(v=>v.slack>=-1e-6*Math.max(1,v.limit)));
const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'horizon-feasibility.html'),'utf8');
for(const id of ['hf-bottleneck-kind','hf-bottleneck-state','hf-bottleneck-status','hf-bottleneck-table','hf-bottleneck-export'])assert.equal(html.split('id="'+id+'"').length,2,id);
console.log('Horizon constraint diagnostics: fixed-calendar gaps, zero limits, units and filter controls OK');

{
 const C=require('./horizon-calendar.js'),p2={...p,spare:0,floors:[0,0,100],budgets:[20,0,7],depreciation:100};
 const result=C.compare(m,p2,R.solve,H.calculate);
 assert.equal(result.total,27);assert.equal(result.eligiblePeriods,2);assert.equal(result.automaticSelection,false);
 assert.equal(result.rows.length,5);assert.ok(result.rows.every(v=>v.state==='calculated'));
 assert.deepEqual(result.rows.slice(0,4).map(v=>v.budgets),[[20,0,7],[10,10,7],[20,0,7],[0,20,7]]);
 near(result.rows[0].beta,0);near(result.rows[3].beta,20/33.1);near(result.rows[3].deltaPP,100*20/33.1);
 assert.ok(result.rows.every(v=>v.calendar[2].investment===0));
 near(result.rows[4].beta,20/33.1);assert.ok(result.rows[4].spent<=20+1e-6);assert.ok(result.rows[4].beta>=Math.max(...result.rows.slice(0,4).map(v=>v.beta))-1e-6);
 const variants=C.envelopes({years:4,lag:1,budgets:[80000,90000,0,123]});
 assert.deepEqual(variants[2].budgets,[100000,70000,0,123]);
 assert.deepEqual(variants[3].budgets,[0,70000,100000,123]);
 assert.ok(variants.every(v=>v.budgets.reduce((a,b)=>a+b,0)===170123));
 assert.deepEqual(C.envelopes({years:1,lag:2,budgets:[42]}).map(v=>v.budgets),[[42],[42],[42],[42]]);
 const bad=C.compare(m,p2,R.solve,()=>{throw Error('test')});
 assert.ok(bad.rows.every(v=>v.state==='unavailable'&&v.beta===null&&v.deltaPP===null));
 assert.throws(()=>C.envelopes({years:1,lag:1,budgets:[-1]}));
 const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'horizon-feasibility.html'),'utf8');
 for(const id of ['hf-calendar-compare','hf-calendar-status','hf-calendar-results','hf-calendar-export'])assert.equal(html.split('id="'+id+'"').length,2,id);
 console.log('Calendar comparison: equal budgets, lag, depreciation, annual cap, unavailable calculation and UI controls OK');
}

const totalLimited=H.calculate(m,{...p,spare:0,floors:[0,0,100],budgets:[100,100,0],totalBudget:10},R.solve);
near(totalLimited.beta,10/33.1);assert.ok(totalLimited.rows.reduce((a,r)=>a+r.investment,0)<=10+1e-6);
assert.throws(()=>H.calculate(m,{...p,totalBudget:-1},R.solve));

{
 const N=require('./horizon-requirements.js');
 const inputs={...p,spare:0,floors:[0,0,100],budgets:[20,0,7],depreciation:100};
 const result=N.build(H.calculate(m,inputs,R.solve),inputs);
 near(result.minimumInvestment,33.1);near(result.rows[1].investment,33.1);near(result.totalGap,13.1);
 assert.equal(result.annualCapsRespected,false);assert.equal(result.jointFeasibilityEstablished,false);
 const early=N.build(H.calculate(m,p,R.solve),p);
 assert.equal(early.minimumInvestment,null);near(early.early[0].gap,5);
 const resP={...p,spare:100,importLimits:[0,100,100],resources:[resource]};
 const res=N.build(H.calculate(m,resP,R.solve),resP);
 near(res.rows[0].importGap,1);near(res.rows[1].resources[0].gap,32);assert.equal(res.resourceGaps,true);
 const zeroP={...p,years:1,floors:[0],budgets:[0],importLimits:[0]};
 const zero=N.build(H.calculate(m,zeroP,R.solve),zeroP);
 near(zero.minimumInvestment,0);assert.equal(zero.resourceGaps,false);
 const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'horizon-feasibility.html'),'utf8');
 for(const id of ['hf-needs-results','hf-needs-status','hf-needs-export'])assert.equal(html.split('id="'+id+'"').length,2,id);
 console.log('Full target requirements: capital minimum, early commissioning impossibility, resource gaps and controls OK');
}

{
 const calendar=require('./horizon-calendar.js'),needs=require('./horizon-requirements.js');
 const inputs={...p,spare:0,floors:[0,0,100],budgets:[100,100,0],depreciation:100,totalBudget:10};
 const compare=cap=>calendar.compare(m,{...inputs,totalBudget:cap},R.solve,H.calculate);
 const report=compare(10);
 near(report.investmentLimit,10);
 assert.ok(report.rows.every(v=>v.state==='calculated'&&v.spent<=10+1e-6));
 near(report.rows.find(v=>v.id==='optimized').beta,10/33.1);
 const requirements=needs.build(H.calculate(m,inputs,R.solve),inputs);
 near(requirements.productiveBudget,200);
 near(requirements.investmentLimit,10);
 near(requirements.totalGap,23.1);
 assert.ok(requirements.annualCapsRespected);
 assert.ok(compare(0).rows.every(v=>v.state==='calculated'&&v.spent===0&&v.beta===0));
 near(compare(300).investmentLimit,200);
 for(const invalid of [-1,NaN,null,300001]){
  assert.throws(()=>compare(invalid));
  assert.throws(()=>needs.build(totalLimited,{...inputs,totalBudget:invalid}));
 }
 assert.equal(html.split('id="hf-total-budget"').length,2);
 console.log('Shared horizon cap: all five calendars, zero budget and full-target deficit OK');
}

// Synthetic cases: the same feasible LP, with deliberately corrupted solver receipts.
{
 const mutations=[
  z=>({...z,x:z.x.slice(1)}),
  z=>({...z,x:z.x.map((v,i)=>i===1?-1:v)}),
  z=>({...z,x:z.x.map((v,i)=>i===1?NaN:v)}),
  z=>({...z,x:z.x.map((v,i)=>i===1?v+100:v)}),
  z=>({...z,dual:undefined}),
  z=>({...z,dual:z.dual.map(()=>0)}),
  z=>({...z,dual:z.dual.map((v,i)=>i===0?-1:v)}),
  z=>({...z,objective:z.objective+1}),
  z=>({...z,dualObjective:Infinity}),
  z=>({...z,gap:-1}),
  z=>({...z,iterations:0})
 ];
 for(const mutate of mutations)assert.throws(()=>H.calculate(m,p,(A,b,c,o)=>mutate(R.solve(A,b,c,o))));
 const sparse=(A,b,c,o)=>{const z=R.solve(A,b,c,o);delete z.x[1];return z};
 assert.throws(()=>H.calculate(m,p,sparse));
 const checked=H.calculate(m,p,R.solve);near(checked.beta,.5);assert.ok(checked.gap<=1e-6);
 console.log('Horizon certificate rejects malformed, infeasible and falsely certified solver results');
}

// Synthetic receipts: annual budgets and timing must agree with the requested variant.
{
 const C=require('./horizon-calendar.js'),inputs={...p,spare:0,floors:[0,0,100],budgets:[20,0,7],depreciation:100};
 const changes=[
  r=>({...r,gap:-1}),
  r=>({...r,upper:r.beta+1}),
  r=>({...r,rows:r.rows.map((x,i)=>i===0?{...x,period:2}:x)}),
  r=>({...r,rows:r.rows.map((x,i)=>i===0?{...x,budget:x.budget+1}:x)}),
  r=>({...r,rows:r.rows.map((x,i)=>i===0?{...x,investment:-1}:x)}),
  r=>({...r,rows:r.rows.map((x,i)=>i===0?{...x,investment:x.budget+1}:x)}),
  r=>({...r,rows:r.rows.map((x,i)=>i===2?{...x,investment:1}:x)}),
  r=>({...r,rows:r.rows.map((x,i)=>i===0?{...x,commissioned:1}:x)}),
  r=>({...r,rows:r.rows.map((x,i)=>i===2?{...x,actual:x.actual+1}:x)}),
  r=>({...r,rows:r.rows.map((x,i)=>i===1?{...x,target:NaN}:x)})
 ];
 for(const change of changes){const r=C.compare(m,inputs,R.solve,(...args)=>change(H.calculate(...args)));assert.ok(r.rows.every(x=>x.state==='unavailable'&&x.beta===null&&x.deltaPP===null));}
 assert.throws(()=>C.envelopes({...inputs,budgets:Array(3)}));
 assert.ok(C.compare(m,inputs,R.solve,H.calculate).rows.every(x=>x.state==='calculated'));
 console.log('Investment calendar integrity: invalid receipts rejected, valid comparisons preserved');
}

// Synthetic budget accounting: distinguish late limits from unused usable funds.
{
 const C=require('./horizon-calendar.js');
 const inputs={...p,spare:0,floors:[0,0,100],budgets:[20,10,7],depreciation:100,totalBudget:15};
 const r=C.compare(m,inputs,R.solve,H.calculate);
 near(r.total,37);near(r.productiveBudget,30);near(r.lateBudget,7);near(r.excludedByTotalCap,15);near(r.investmentLimit,15);
 near(r.total,r.investmentLimit+r.excludedByTotalCap+r.lateBudget);
 for(const row of r.rows){assert.equal(row.state,'calculated');near(row.spent+row.unusedBudget,r.investmentLimit);}
 const zero=C.compare(m,{...inputs,lag:3},R.solve,H.calculate);
 near(zero.productiveBudget,0);near(zero.lateBudget,37);near(zero.investmentLimit,0);
 const missing=C.compare(m,inputs,R.solve,()=>{throw Error('test')});
 assert.ok(missing.rows.every(row=>row.unusedBudget===null));
 console.log('Investment budget accounting: productive, late, excluded and unused envelopes reconcile');
}

{
 const sha='a'.repeat(64),resource={name:'Труд',unit:'человеко-лет',source:'Условный эталон',limit:100,intensity:[2],labor:true};
 const passport={schema:'economic-resource-assumptions-v1',year:2021,balanceSha256:sha,groups:['A'],resources:[resource]};
 const checked=H.validatePassport(passport,['A'],sha);
 assert.deepEqual(checked,[resource]);
 assert.notEqual(checked[0].intensity,resource.intensity);
 for(const bad of [{...passport,balanceSha256:'b'.repeat(64)},{...passport,groups:['B']},{...passport,resources:[null]},{...passport,resources:[{...resource,labor:'false'}]},{...passport,resources:[resource,{...resource,name:' Труд '}]}])assert.throws(()=>H.validatePassport(bad,['A'],sha));
 assert.deepEqual(H.resizeResource(resource,{limits:['0','','50'],prod:'4'},5),{limits:['0','','50','100','100'],prod:'4'});
 assert.deepEqual(H.resizeResource(resource,{limits:['10','20','30'],prod:'4'},2),{limits:['10','20'],prod:'4'});
 assert.deepEqual(H.resizeResource({...resource,labor:false},{limits:['10'],prod:'4'},2),{limits:['10','100'],prod:'0'});
 assert.throws(()=>H.resizeResource(resource,null,16));
 console.log('Horizon resource passports: strict identity, explicit labor flag and preserved user assumptions');
}

const explained=H.explainResult(H.calculate(m,p,R.solve));near(explained.beta,.5);near(explained.example.target,10);near(explained.example.actual,5);assert.equal(explained.example.period,1);assert.equal(H.explainResult(H.calculate(m,{...p,years:1,floors:[0],budgets:[0],importLimits:[0]},R.solve)).example,null);
