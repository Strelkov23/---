const assert=require('node:assert/strict'),P=require('./price-model.js');
const m={names:['A','B'],A:[[.2,.3],[.1,.2]],domestic:[.3,.5],imported:[.2,.1],residual:[.5,.4],demand:[100,100],compatible:true};
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),a+' != '+b);
let r=P.calculate(m,{importShock:0,residualShock:[0,0]});near(r.basket,100);assert.ok(r.rows.every(x=>x.index===100));
r=P.calculate(m,{importShock:100,residualShock:[100,100]});near(r.basket,200);assert.ok(r.rows.every(x=>Math.abs(x.change-100)<1e-7));
r=P.calculate(m,{importShock:100,residualShock:[0,0]});near(r.rows[0].change,100*(.8*.2+.1*.1)/.61);
assert.ok(r.rows.every(x=>x.indirect>=0));
let l=P.labor(m,{hours:[100,200],rublesPerHour:500});near(l[0].fullHours,(.8*100+.1*200)/.61);near(l[0].conditionalRubles,500*l[0].fullHours);
assert.throws(()=>P.calculate({...m,compatible:false},{importShock:0,residualShock:[0,0]}));assert.throws(()=>P.labor(m,{hours:[100,NaN],rublesPerHour:1}));assert.throws(()=>P.linear([[1,1],[1,1]],[1,1]));
const hm={...m,output:[100000,200000]},hdr='group_id,group_name,year,output_million_rub,annual_hours,source\n',rowA='1,A,2021,100000,10000000,https://example.org/a\n',rowB='2,B,2021,200000,40000000,https://example.org/b\n';
assert.deepEqual(P.parseHours(hdr+rowB+rowA,hm).map(r=>r.intensity),[100000,200000]);
for(const text of [hdr+rowA,hdr+rowA+rowA,hdr+rowA+rowB.replace('40000000',''),hdr+rowA+rowB.replace('2021','2022'),hdr+rowA+rowB.replace('200000','200001')])assert.throws(()=>P.parseHours(text,hm));
const fs=require('node:fs'),path=require('node:path'),data=JSON.parse(fs.readFileSync(path.join(__dirname,'public','price-data.json'),'utf8'));
assert.equal(data.names.length,19);
assert.equal(data.compatible,true,'Negative residual in actual data: do not simulate without reconciling');
const actual=P.calculate(data,{importShock:10,residualShock:data.names.map(()=>0)});
assert.ok(actual.rows.every(x=>x.index>=100-1e-7));
const uniform=P.calculate(data,{importShock:10,residualShock:data.names.map(()=>10)});assert.ok(uniform.rows.every(x=>Math.abs(x.index-110)<1e-6));
const h=P.labor(data,{hours:data.names.map(()=>1000),rublesPerHour:400});assert.ok(h.every(x=>x.fullHours>=1000-1e-5));
if(process.argv.includes('--reference'))process.stdout.write(JSON.stringify({data,actual,h}));else console.log('Price model tests: baseline, uniform shock, import transmission, labor hours, actual 19 groups passed');


const full={importShock:[100,100],residualShock:[0,0],passThrough:[100,100]};
let tr=P.transmission(m,full);
const orig=P.calculate(m,{importShock:100,residualShock:[0,0]});
near(tr.basket,orig.basket);
tr.rows.forEach((v,i)=>{near(v.change,orig.rows[i].change);near(v.rounds.reduce((a,b)=>a+b,0)+v.tail,v.change);near(v.unpassed,0);});
near(tr.basketImport+tr.basketResidual,tr.basket-100);
near(tr.basketRounds.reduce((a,b)=>a+b,0)+tr.basketTail,tr.basket-100);
const zero=P.transmission(m,{...full,passThrough:[0,0]});near(zero.basket,100);near(zero.rows[0].unpassed,20);
const partial=P.transmission(m,{...full,passThrough:[50,100]});
assert.ok(partial.basket<tr.basket&&partial.basket>100);
near(partial.rows[0].unpassed,partial.rows[0].change);
const mixed=P.transmission(m,{importShock:[20,-10],residualShock:[-5,10],passThrough:[60,80]});
near(mixed.basketImport+mixed.basketResidual,mixed.basket-100);
assert.throws(()=>P.transmission(m,{...full,passThrough:[101,0]}));
assert.throws(()=>P.transmission(m,{...full,importShock:[1]}));
const z=P.transmission(data,{importShock:data.names.map(()=>10),residualShock:data.names.map(()=>10),passThrough:data.names.map(()=>100)});
near(z.basket,110);assert.ok(z.rows.every(v=>Math.abs(v.change-10)<1e-6));
if(!process.argv.includes('--reference'))console.log('Price transmission: exact full-pass parity, partial transmission, decomposition and actual data verified');


const executor=require('./model-executor.js');
const execPrice=executor.run('price',m,{importShock:100,residualShock:0,passThrough:100});
near(execPrice.result.basket,orig.basket);
assert.equal(execPrice.rows.length,2);
assert.throws(()=>executor.run('price',m,{importShock:0,residualShock:0}));
assert.throws(()=>executor.run('price',m,{importShock:0,residualShock:0,passThrough:100,extra:1}));
assert.throws(()=>executor.run('price',m,{importShock:0,residualShock:0,passThrough:101}));
assert.throws(()=>executor.run('constructor',m,{}));
const execSub=executor.run('substitution',{...m,output:[100000,100000]},{buyer:0,supplier:1,share:50,costRatio:1,growth:0,spare:100,importLimit:10000});
near(execSub.result.imp[0],.1);
assert.ok(execSub.result.changed.totalImports<execSub.result.base.totalImports);
const eb={names:['A','B'],output:[100000,100000],demand:[100000,100000],flows:[[0,0],[0,0]],effects:[[100000,0],[0,100000]],imports:[0,0]};
const execBalance=executor.run('balance',eb,{group:0,amount:-10});
near(execBalance.result.total,-10000);
assert.throws(()=>executor.run('balance',eb,{group:2,amount:0}));
const execCapital=executor.run('capital',eb,{years:2,budget:0,ratio:1,depreciation:10,growth:0,objective:'terminal'});
near(execCapital.result.rows[1].alpha,.81);
assert.throws(()=>executor.run('capital',eb,{years:1.5,budget:0,ratio:1,depreciation:10,growth:0,objective:'terminal'}));
if(!process.argv.includes('--reference'))console.log('Allowlisted model executor: four model engines, units and strict parameters verified');

{
 const basket=P.laborBasket(m,{hours:[100,200],rublesPerHour:500});
 near(basket.direct,30);near(basket.full,basket.check);near(basket.indirect,basket.full-basket.direct);near(basket.conditionalRubles,500*basket.full);
 const whole=P.laborBasket(data,{hours:data.names.map(()=>1000),rublesPerHour:400});
 near(whole.full,whole.check);
 assert.ok(whole.full>=whole.direct);
 assert.throws(()=>P.laborBasket({...m,demand:[0,0]},{hours:[100,200],rublesPerHour:0}));
 assert.deepEqual(P.productionEfficiency({confirmed:80,target:100,hours:40}),{fulfillment:.8,productivity:2});
 assert.deepEqual(P.productionEfficiency({confirmed:0,target:0,hours:0}),{fulfillment:null,productivity:null});
 assert.throws(()=>P.productionEfficiency({confirmed:NaN,target:10,hours:1}));
 assert.throws(()=>P.productionEfficiency({confirmed:1,target:-1,hours:1}));
 if(!process.argv.includes('--reference'))console.log('Labor basket and separate performance indicators checked');
}

// Synthetic known solutions, including pivot swaps and signed cost changes.
{
 const M=[[0,2,1],[1,1,0],[2,0,1]];
 const expected=[[1,-2,3],[0,0,0],[-4,5,6]];
 const rhs=expected.map(x=>M.map(r=>r.reduce((s,v,j)=>s+v*x[j],0)));
 const before=JSON.stringify({M,rhs}),actual=P.linearMany(M,rhs);
 actual.forEach((x,i)=>x.forEach((v,j)=>near(v,expected[i][j],1e-12)));
 assert.equal(JSON.stringify({M,rhs}),before);
 assert.throws(()=>P.linearMany(M,[]));
 assert.throws(()=>P.linearMany(M,[[1,2]]));
 assert.throws(()=>P.linearMany(M,[[1,2,NaN]]));
 assert.throws(()=>P.linearMany([[1,1],[1,1]],[[2,2],[1,0]]));
 if(!process.argv.includes('--reference'))console.log('Batched price equations: exact synthetic solutions, signed components and invalid inputs');
}
