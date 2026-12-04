const assert=require('node:assert/strict'),S=require('./chain-stress.js'),m=require('./sectors.json');
const n=S.validate(m),zero=Array(n).fill(0),cap=Array(n).fill(10);
let a=S.calculate(m,zero,cap);assert.equal(a.alpha,1);assert.equal(a.total,0);
const p=zero.slice();p[8]=10;a=S.calculate(m,p,cap);
assert.ok(Math.abs(a.total-1477.854)<0.005);assert.ok(Math.abs(a.imports-m.imports[8]/10000)<1e-8);
assert.ok(Math.abs(a.total-a.rows.reduce((s,x)=>s+x.dx,0))<1e-8);
let c=cap.slice();c[8]=0;a=S.calculate(m,p,c);assert.equal(a.alpha,0);assert.ok(a.binding.includes(8));
p[0]=-10;a=S.calculate(m,p,cap);assert.ok(a.grossImportIncrease>=0&&a.grossImportDecrease<=0);assert.ok(Math.abs(a.imports-a.grossImportIncrease-a.grossImportDecrease)<1e-8);
const equal=S.concentration([1,1,1,1]);assert.equal(equal.hhi,.25);assert.equal(equal.top3,.75);assert.equal(S.concentration([1,-1]),null);
console.log('Chain stress tests passed');
const single=zero.slice();single[8]=10;
let result=S.calculate(m,single,cap),d=S.breakdown(result,8);
assert.ok(Math.abs(d.direct+d.indirect-d.total)<1e-9);
assert.ok(Math.abs(d.parts.reduce((s,x)=>s+x.value,0)-d.total)<1e-9);
assert.ok(Math.abs(d.parts.reduce((s,x)=>s+x.indirect,0)-d.indirect)<1e-9);
assert.equal(d.parts.filter(x=>x.direct!==0).length,1);
assert.equal(S.breakdown(result,0).direct,0);
assert.throws(()=>S.breakdown(result,19));
const blocked=cap.slice();blocked[8]=0;result=S.calculate(m,single,blocked);
const limits=S.constraints(result);assert.ok(limits[0].binding);assert.ok(limits.every(x=>x.scaled<=x.limit+1e-9&&x.scaled>=-100-1e-9));assert.ok(limits.every(x=>x.gap>=0&&x.lowerGap>=0));

// Synthetic edge cases: not observations of the Russian economy.
{
 const synthetic={names:Array.from({length:19},(_,i)=>'G'+i),output:Array(19).fill(100000),demand:Array(19).fill(100000),imports:Array(19).fill(10000),effects:Array.from({length:19},(_,i)=>Array.from({length:19},(_,j)=>i===j?1000000:0)),flows:Array.from({length:19},()=>Array(19).fill(0))};
 const shocks=Array(19).fill(0),limits=Array(19).fill(10);shocks[0]=-20;shocks[1]=20;
 let r=S.calculate(synthetic,shocks,limits);assert.ok(Math.abs(r.alpha-.05)<1e-10);assert.ok(r.binding.includes(1));assert.ok(r.rows.every(x=>x.pct*r.alpha>=-100-1e-9&&x.pct*r.alpha<=x.cap+1e-9));
 r=S.calculate(synthetic,shocks,Array(19).fill(100));assert.equal(r.alpha,.5);assert.ok(r.binding.includes(0)&&r.binding.includes(1));
 const invalid=[{...synthetic,names:Array(19).fill('same')},{...synthetic,output:Array(19).fill(0)},{...synthetic,effects:Array(19).fill(Array(19))},{...synthetic,imports:Array(19)},{...synthetic,output:Array(19).fill(Number.MIN_VALUE)}];
 for(const input of invalid)assert.throws(()=>S.calculate(input,shocks,limits));
 for(const x of [Array(19),Array(19).fill(NaN),null,Array(19).fill('0')]){assert.throws(()=>S.calculate(synthetic,x,limits));assert.throws(()=>S.calculate(synthetic,shocks,x));}
 console.log('Chain stress: complete vectors, finite arithmetic and proportional constraint certificate passed');
}
