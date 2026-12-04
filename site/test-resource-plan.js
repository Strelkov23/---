const assert=require('node:assert/strict'),R=require('./resource-plan.js'),m=require('./sectors.json');
const a=R.solve([[1,1],[1,0],[0,1]],[4,2,3],[3,2]);
assert.ok(Math.abs(a.objective-10)<1e-8);assert.deepEqual(a.x,[2,2]);assert.ok(a.gap<1e-8);assert.ok(Math.abs(a.dualObjective-10)<1e-8);
assert.deepEqual(R.solve([[1,1]],[0],[1,2]).x,[0,0]);
assert.deepEqual(R.solve([[1,1]],[5],[-1,-2]).x,[0,0]);
const n=m.names.length,p={budget:1000,importLimit:150,penalty:2,priority:Array(n).fill(1),cap:Array(n).fill(10),maxDemand:Array(n).fill(20)};
const r=R.model(m,p);
assert.equal(r.results.length,3);
for(const s of r.results){assert.ok(s.direct<=p.budget+1e-6);assert.ok(s.imports<=p.importLimit+1e-6);assert.ok(s.slack.every(v=>v>=-1e-5));assert.ok(s.x.every(v=>v>=0));assert.ok(s.gap<1e-5)}
assert.ok(Math.abs(r.results[0].direct-r.results[1].direct)<1e-6);
const z=R.model(m,{...p,cap:Array(n).fill(0)});assert.ok(z.results.every(s=>s.direct<1e-6));
console.log('Resource plan tests passed');
{
 const constraints=R.constraintDiagnostics(["budget","first","second"],[4,2,3],a);
 assert.deepEqual(constraints.map(x=>x.binding),[true,true,false]);
 assert.ok(Math.abs(constraints[0].shadowPrice-2)<1e-8);
 assert.ok(Math.abs(constraints[1].shadowPrice-1)<1e-8);
 assert.equal(constraints[2].shadowPrice,0);
 const perturbed=R.solve([[1,1],[1,0],[0,1]],[4.01,2,3],[3,2]);
 assert.ok(Math.abs((perturbed.objective-a.objective)/.01-constraints[0].shadowPrice)<1e-8);
 assert.throws(()=>R.constraintDiagnostics(["bad"],[1],{slack:[NaN],dual:[0]}));
 assert.throws(()=>R.constraintDiagnostics(["bad"],[1],{slack:[0],dual:[Infinity]}));
 assert.throws(()=>R.solve([[1]],[1e308],[1e308]));
 for(const alt of r.results){
  assert.equal(alt.constraints.length,40);
  assert.ok(alt.constraints.every(x=>Number.isFinite(x.shadowPrice)&&x.shadowPrice>=0));
  assert.ok(Math.abs(alt.constraints[0].used-alt.direct)<1e-6);
  assert.ok(Math.abs(alt.constraints[1].used-alt.imports)<1e-6);
 }
 console.log("Resource diagnostics: binding constraints, local perturbation and finite certificate checks passed");
}

// Synthetic diagonal balance, not observed statistics.
// Import cost is 0.5 per unit of demand, so a limit of 5 caps demand at 10.
{
 const n=19,fill=v=>Array(n).fill(v);
 const balance={names:Array.from({length:n},(_,i)=>'Group '+i),output:fill(100000),demand:fill(100000),imports:fill(50000),effects:Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?100000:0))};
 const p={budget:0,importLimit:5,penalty:0,priority:fill(1),maxDemand:fill(20),cap:fill(100)};
 const snapshot=JSON.stringify(p),s=R.budgetSweep(balance,p,20,5,0);
 assert.deepEqual(s.rows.map(r=>r.budget),[0,5,10,15,20]);
 for(const r of s.rows){
  assert.ok(Math.abs(r.direct-Math.min(r.budget,10))<1e-8);
  assert.ok(Math.abs(r.imports-r.direct*.5)<1e-8);
  assert.ok(Math.abs(r.gross-r.direct)<1e-8);
  assert.ok(Math.abs(r.unusedBudget-(r.budget-r.direct))<1e-8);
  assert.ok(r.gap<1e-8);
 }
 assert.equal(s.rows.at(-1).shadowPrice,0);
 assert.equal(JSON.stringify(p),snapshot);
 assert.deepEqual(R.budgetSweep(balance,{...p,budget:20},0,5,0).rows,s.rows);
 for(const index of [1,2]){
  const altered={...p,priority:fill(2),penalty:1};
  const sweep=R.budgetSweep(balance,altered,20,5,index);
  for(const row of sweep.rows)assert.ok(Math.abs(row.objective-R.model(balance,{...altered,budget:row.budget}).results[index].objective)<1e-8);
 }
 for(const args of [[0,5,0],[-1,5,0],[20,1,0],[20,12,0],[20,5,3]])assert.throws(()=>R.budgetSweep(balance,p,...args));
 console.log('Resource budget sensitivity: conditional endpoints, import ceiling, exact reoptimization');
}
