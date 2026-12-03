const assert=require('node:assert/strict'),B=require('./balance-matrix.js');
const m={names:['A','B'],flows:[[10,20],[30,40]]};
let d=B.prepare(m);assert.equal(d.cells[0][1].value,20);assert.ok(Math.abs(d.cells[0][1].inputs-100/3)<1e-10);assert.ok(Math.abs(d.cells[0][1].outputs-200/3)<1e-10);
d=B.prepare(m,false);assert.equal(d.cells[0][0].value,null);assert.equal(d.cells[0][1].inputs,100);assert.equal(d.cells[0][1].outputs,100);
assert.equal(B.prepare({names:['A','B'],flows:[[1,-1],[2,3]]}).cells[0][0].outputs,null);
assert.equal(B.band(null,10),'missing');assert.equal(B.band(0,10),'zero');assert.equal(B.band(-1,10),'negative');assert.equal(B.band(10,10),'4');
const real=require('./sectors.json');d=B.prepare(real);assert.equal(d.cells.flat().length,361);
for(let i=0;i<19;i++){if(d.supply[i].valid&&d.supply[i].total>0)assert.ok(Math.abs(d.cells[i].reduce((s,c)=>s+c.outputs,0)-100)<1e-8);if(d.purchase[i].valid&&d.purchase[i].total>0)assert.ok(Math.abs(d.cells.reduce((s,r)=>s+r[i].inputs,0)-100)<1e-8);}

const net=B.network(B.prepare(m),'value',null,2);
assert.deepEqual(net.edges.map(x=>x.value),[40,30]);
assert.equal(net.total,100);assert.equal(net.shown,70);assert.equal(net.coverage,70);
assert.equal(B.network(B.prepare(m,false),'value',null,10).eligible,2);
assert.equal(B.network(B.prepare(m),'value',0,10).eligible,3);
assert.equal(B.network(B.prepare({names:['A'],flows:[[0]]}),'value',null,10).coverage,null);
assert.equal(B.network(B.prepare({names:['A','B'],flows:[[1,-1],[2,3]]}),'outputs',null,10).comparable,2);
const network=B.network(B.prepare(real),'value',null,20);
assert.equal(network.edges.length,20);assert.ok(network.coverage>0&&network.coverage<=100);


const L=require('./aggregate-leontief.js');
const toy={names:['A','B'],output:[100,100],demand:[70,70],flows:[[20,10],[10,20]],effects:[[90,10],[10,90]]};
const scenario=L.scenario(toy,0,100);
assert.ok(Math.abs(scenario.x[0]-126.984126984)<1e-8);
assert.ok(Math.abs(scenario.x[1]-15.873015873)<1e-8);
assert.ok(scenario.bound<1&&scenario.residual<1e-8);
assert.deepEqual(scenario.baseline,[0,0]);
for(let i=0;i<2;i++)assert.ok(Math.abs(scenario.rounds.reduce((s,r)=>s+r[i],0)+scenario.tail[i]-scenario.x[i])<1e-8);
assert.equal(L.scenario(toy,0,0).multiplier,null);
assert.throws(()=>L.scenario(toy,0,-1));
assert.throws(()=>L.prepare({...toy,flows:[[100,100],[100,100]]}));
assert.equal(L.prepare({...toy,flows:[[20,-10],[10,20]]}).signed,true);
const actual=L.scenario(real,0,100000);
assert.equal(actual.x.length,19);
assert.ok(actual.x.every(Number.isFinite));
assert.ok(actual.bound<1&&actual.residual<1e-5);
assert.ok(actual.detailed?.length===19);
console.log('Aggregated Leontief model: independent solution, convergence, baseline, decomposition and actual balance passed');


const mixed=L.multi(toy,[100,-100]);
assert.equal(mixed.netDemand,0);assert.equal(mixed.grossDemand,200);
assert.ok(Math.abs(mixed.x[0]-100/0.9)<1e-8);
assert.ok(Math.abs(mixed.x[1]+100/0.9)<1e-8);
assert.deepEqual(mixed.negativeOutput,[1]);
for(let i=0;i<2;i++)assert.ok(Math.abs(mixed.contributions.reduce((s,c)=>s+c[i],0)-mixed.x[i])<1e-8);
assert.throws(()=>L.multi(toy,[1]));
assert.throws(()=>L.multi(toy,[NaN,0]));
const unchanged=L.technology(toy,[100,0],0,1,0);
assert.ok(unchanged.impact.every(v=>Math.abs(v)<1e-9));
assert.ok(unchanged.interaction.every(v=>Math.abs(v)<1e-9));
const lower=L.technology(toy,[100,0],0,0,-50);
assert.equal(lower.original,0.2);assert.equal(lower.modified,0.1);
assert.ok(lower.totalImpact<0&&lower.residual<1e-8);
assert.ok(lower.impact.every((v,i)=>Math.abs(v-(lower.alternative[i]-lower.reference[i]))<1e-9));
assert.throws(()=>L.technology(toy,[0,0],0,0,101));
assert.throws(()=>L.technology({names:['A'],output:[100],demand:[40],flows:[[60]]},[0],0,0,100));
const realShock=real.names.map((_,i)=>i===0?100000:i===1?-25000:0);
const multiReal=L.multi(real,realShock),techReal=L.technology(real,realShock,0,0,-5);
assert.equal(multiReal.x.length,19);assert.equal(multiReal.contributions.length,19);
assert.ok(techReal.bound<1&&techReal.residual<1e-5);
console.log('Multisector shocks and coefficient sensitivity: superposition, zero-net shocks, convergence and real balance passed');


const cap=L.capacity(toy,[100,0],[10,10]);
assert.ok(cap.feasible&&cap.baselineFeasible);
assert.ok(Math.abs(cap.alpha-0.07875)<1e-10);
assert.ok(Math.abs(cap.rows[0].actual-110)<1e-9);
assert.ok(cap.binding.some(c=>c.kind==="capacity"&&c.i===0));
assert.ok(Math.abs(cap.rows[0].gap-(scenario.x[0]-10))<1e-8);
const budgetCap=L.capacity(toy,[100,0],[10,10],5);
assert.ok(Math.abs(budgetCap.alpha-0.05)<1e-10);
assert.ok(budgetCap.binding.some(c=>c.kind==="budget"));
assert.ok(Math.abs(budgetCap.realizedGross-5)<1e-9);
const down=L.capacity(toy,[-100,0],[100,100]);
assert.ok(Math.abs(down.alpha-0.7875)<1e-10);
assert.ok(down.binding.some(c=>c.kind==="nonnegative"&&c.i===0));
const discrepancy={names:["A"],output:[100],demand:[90],flows:[[20]]};
const repaired=L.capacity(discrepancy,[-20],[0]);
assert.ok(repaired.feasible&&!repaired.baselineFeasible);
assert.ok(Math.abs(repaired.lower-0.5)<1e-10);
assert.equal(repaired.alpha,1);
const impossible=L.capacity(discrepancy,[20],[0]);
assert.equal(impossible.feasible,false);assert.equal(impossible.alpha,null);assert.equal(impossible.rows[0].actual,null);
assert.throws(()=>L.capacity(toy,[100,0],[10,-1]));
assert.throws(()=>L.capacity(toy,[100,0],[10,10],-1));
const capReal=L.capacity(real,realShock,Array(19).fill(100),100000);
assert.equal(capReal.rows.length,19);
if(capReal.feasible)assert.ok(capReal.rows.every(r=>r.actual>=-1e-5&&r.actual<=r.upper+1e-5));
console.log("Capacity diagnostics: upper and lower bounds, gross-demand limit, infeasible baseline and actual balance passed");

// Assistant → interactive atlas: preserve the selected group and exact cell.
assert.deepEqual(B.handoff('?bm-group=9&bm-supplier=3&bm-buyer=9',19),{'bm-group':8,'bm-supplier':2,'bm-buyer':8});
assert.deepEqual(B.handoff('?bm-group=19',19),{'bm-group':18});
for(const q of ['', '?bm-group=0','?bm-group=20','?bm-group=01','?bm-group=1.5','?bm-group=9&bm-group=3','?bm-group=9&bm-supplier=3','?bm-supplier=1&bm-buyer=9999999999999999999','?bm-group=9&bm-supplier=1&bm-buyer=abc'])assert.equal(B.handoff(q,19),null,q);
console.log('Balance matrix handoff: validated 1-based selection and rejected malformed parameters');

{
 const report=L.aggregationSensitivity(real);
 assert.equal(report.rows.length,19);
 assert.equal(report.compared,real.demand.filter(x=>x>0).length);
 for(const row of report.rows.filter(x=>x.state==="compared")){
  const independent=L.scenario(real,row.group-1,1);
  assert.ok(Math.abs(row.aggregate-independent.total)<1e-10);
  assert.ok(Math.abs(row.detailed-independent.detailed.reduce((a,b)=>a+b,0))<1e-10);
  assert.ok(row.relativeL1>=0&&row.residual<1e-8);
 }
 const one={names:["A"],output:[100],demand:[80],flows:[[20]],effects:[[100]]};
 const r=L.aggregationSensitivity(one).rows[0];
 assert.ok(Math.abs(r.aggregate-1.25)<1e-12);
 assert.equal(r.difference,0);assert.equal(r.relativeL1,0);
 const alternative=L.aggregationSensitivity({...one,effects:[[80]]}).rows[0];
 assert.equal(alternative.difference,.25);assert.equal(alternative.relativeL1,.25);
 assert.equal(L.aggregationSensitivity({...one,demand:[0]}).rows[0].state,"unavailable");
 assert.throws(()=>L.aggregationSensitivity({...one,effects:[[NaN]]}));
 console.log("Aggregation sensitivity: unit shocks, exact match, divergence, unavailable and real balance checked");
}
