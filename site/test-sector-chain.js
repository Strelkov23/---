const assert=require('node:assert/strict'),S=require('./sector-passports.js');
const m={names:['A','B','C'],flows:[[1,2,3],[4,5,6],[7,8,9]]};
let x=S.chain(m,1,'inputs');assert.equal(x.total,15);assert.deepEqual(x.rows.map(r=>r.value),[8,5,2]);assert.equal(x.rows[0].share,8/15);
x=S.chain(m,1,'outputs',false);assert.equal(x.total,10);assert.deepEqual(x.rows.map(r=>r.value),[6,4]);assert.equal(x.rows[0].share,.6);
assert.equal(S.chain(m,0,'inputs',false).total,11);
assert.equal(S.chain({names:['A'],flows:[[0]]},0,'inputs').rows[0].share,null);
assert.equal(S.chain({names:['A','B'],flows:[[2,0],[-1,0]]},0,'inputs').valid,false);
assert.throws(()=>S.chain(m,3,'inputs'));assert.throws(()=>S.chain(m,0,'other'));
const real=require('./sectors.json');for(let i=0;i<real.names.length;i++)for(const dir of ['inputs','outputs']){const r=S.chain(real,i,dir);assert.equal(r.rows.length,19);if(r.valid)assert.ok(Math.abs(r.rows.reduce((s,x)=>s+x.share,0)-1)<1e-9);}
console.log('Sector chain tests passed');

const n=S.network(m,1,true,1);
assert.equal(n.inputs.top[0].value,8);assert.equal(n.inputs.remaining,7);assert.equal(n.inputs.remainingCount,2);
assert.equal(n.outputs.top[0].value,6);assert.equal(n.outputs.remaining,9);
for(const side of [n.inputs,n.outputs])assert.ok(Math.abs(side.topShare+side.remainingShare-1)<1e-12);
assert.equal(S.network({names:['A'],flows:[[0]]},0).inputs,null);
assert.equal(S.network(m,1,false,1).inputs.total,10);
for(let i=0;i<real.names.length;i++){const n=S.network(real,i,true,5);for(const side of [n.inputs,n.outputs])if(side)assert.ok(Math.abs(side.topShare+side.remainingShare-1)<1e-9);}

const M=require('./sector-momentum.js');
const fixture=(code,values,extra={})=>({id:code,title:code,code,classification:'ОКВЭД2',kind:'Индекс производства г/г',unit:'% к тому же месяцу прошлого года',frequency:'месячная',definition:'база 2023',source:'https://example.org/a.xlsx',sheet:'A',values:values.map(([period,value])=>({period,value})),...extra});
const data=[fixture('B',[['2025-01',98],['2025-02',103]]),fixture('C',[['2025-01',105],['2025-02',102]]),fixture('D',[['2025-02',100]]),fixture('E',[['2025-01',100],['2025-02',100]]),fixture('10',[['2025-01',0],['2025-02',100]])];
let result=M.compare(data,'2025-01','2025-02','section');
assert.deepEqual([result.paired,result.up,result.down,result.flat],[3,1,1,1]);
assert.equal(result.rows[0].growthEarlier,-2);assert.equal(result.rows[0].delta,5);
assert.equal(result.rows.find(r=>r.code==='D').delta,null);
assert.equal(M.compare(data,'2025-01','2025-02','class').rows[0].growthEarlier,-100);
assert.equal(M.compare([...data,data[0]],'2025-01','2025-02','section').rows[0].state,'ambiguous');
assert.equal(M.compare([fixture('B',[['2025-01',100],['2025-01',102],['2025-02',103]])],'2025-01','2025-02','section').rows[0].state,'missing');
assert.throws(()=>M.compare(data,'2025-02','2025-01','section'));
assert.throws(()=>M.compare([...data,fixture('B',[],{sheet:'B'})],'2025-01','2025-02','section'));
assert.equal(M.groups([...data,fixture('B',[],{kind:'Отгрузка'})]).length,1);
assert.deepEqual(M.periods(data),['2025-01','2025-02']);
console.log('Sector momentum comparison tests passed');

{
 const D=require('./sector-disparities.js');
 const industrial={series:[{code:'B',classification:'ОКВЭД2',kind:'Индекс производства с начала года',unit:'% к тому же периоду прошлого года',frequency:'месячная',definition:'база 2023',source:'https://example.org/a',values:[{period:'2024-12',value:97},{period:'2025-11',value:90}]}]};
 const passports={profiles:[{id:'mining',finance:[{year:2024,local_code:'B',metric:'sales',sign:'negative_unspecified',value:null},{year:2024,local_code:'B',metric:'assets',sign:'numeric',value:0},{year:2025,local_code:'B',metric:'assets',sign:'numeric',value:10}]}]};
 const capital={assets:[{year:2024,code:'B',wear_pct:50},{year:2023,code:'B',wear_pct:80}]};
 const run=(y=2024,t=50)=>D.compare(industrial,passports,capital,y,t)[0];
 assert.equal(run().production.value,-3);
 assert.equal(run().sales.state,'negative_unspecified');
 assert.equal(run().assets.value,0);
 assert.equal(run().known,4);
 assert.deepEqual(run().flags,['production_decline','sales_negative','wear_threshold']);
 assert.deepEqual(run(2024,60).flags,['production_decline','sales_negative']);
 assert.equal(run(2025).production.value,null);
 assert.equal(run(2025).wear.value,null);
 assert.deepEqual(D.years(industrial,passports,capital),[2025,2024,2023]);
 assert.throws(()=>run(2024,101));
 industrial.series.push({...industrial.series[0]});
 assert.equal(run().production.state,'ambiguous');
 assert.equal(D.compare(industrial,passports,capital,2024,50)[1].known,0);
 console.log('Sector disparities tests passed');
}

{
 const P=require('./sector-potential.js');
 const p={target:100,capacityChange:0,laborChange:50,laborProductivity:0,materialChange:50,materialIntensity:0,demandChange:50};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
 let r=P.calculate(80,p);near(r.output,125);assert.deepEqual(r.binding,['capacity']);near(r.utilization,100);near(r.unmetDemand,25);
 r=P.calculate(80,{...p,laborChange:0});near(r.output,100);assert.deepEqual(r.binding,['labor']);
 r=P.calculate(80,{...p,materialIntensity:100});near(r.output,75);assert.deepEqual(r.binding,['material']);
 r=P.calculate(80,{...p,demandChange:-20});near(r.output,80);assert.deepEqual(r.binding,['demand']);
 r=P.calculate(80,{...p,capacityChange:-100});assert.equal(r.output,0);assert.equal(r.utilization,null);
 r=P.calculate(80,{...p,target:80,laborChange:0,materialChange:0,demandChange:0});assert.equal(r.binding.length,4);
 near(P.comparison(80,p,{...p,demandChange:10}).difference,-15);
 assert.throws(()=>P.calculate(0,p));assert.throws(()=>P.calculate(101,p));assert.throws(()=>P.calculate(80,{...p,materialIntensity:-100}));
 const a={code:'x',year:2024,utilization_pct:80};assert.equal(P.observation([a],'x',2024).state,'ready');assert.equal(P.observation([a,a],'x',2024).state,'ambiguous');assert.equal(P.observation([a],'x',2023).state,'missing');
 console.log('Sector potential tests passed');
}

{
 const I=require('./sector-investment.js');
 const p={years:3,lag:2,retirement:0,demandGrowth:10,target:80,capitalCost:2,price:3,variableCost:1,discount:0,budget:20};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
 const s=I.assess(80,p);near(s.rows[0].output,100);near(s.rows[1].output,100);near(s.rows[2].commissioned,10);near(s.rows[2].output,108);
 near(s.npv,-44);near(s.totalInvestment,60);near(s.pendingCapacity,20);assert.equal(s.payback,null);
 const zero=I.assess(80,{...p,budget:0});near(zero.npv,0);assert.equal(zero.payback,null);
 const reduced=I.simulate(80,{...p,retirement:10,budget:0});near(reduced.rows[0].capacity,112.5);near(reduced.rows[1].capacity,101.25);
 const d=I.assess(80,{...p,discount:10});near(d.npv,-20/1.1-20/1.21-4/1.331);
 const r=I.compare(80,p,0,20);near(r.npvDifference,-44);
 const profitable=I.assess(80,{...p,years:4,lag:1,price:100});assert.equal(profitable.payback,2);assert.equal(profitable.discountedPayback,2);
 assert.throws(()=>I.assess(0,p));assert.throws(()=>I.assess(80,{...p,capitalCost:0}));assert.throws(()=>I.assess(80,{...p,lag:1.5}));
 console.log('Sector investment tests passed');
}

{
 const P=require('./sector-policy.js');
 const p={years:3,lag:1,retirement:0,demandGrowth:10,target:80,capitalCost:2,price:3,variableCost:1,discount:0};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
 const a=P.assess(80,p,0,20,100,1);
 near(a.extraOutput,24);near(a.publicCost,60);near(a.resourceNPV,-12);near(a.privateNPV,48);near(a.costPerExtra,2.5);
 const b=P.assess(80,p,0,20,0,.1);
 near(b.extraOutput,0);near(b.publicCost,30);near(b.unused,30);near(b.privateNPV,30);near(b.resourceNPV,0);assert.equal(b.costPerExtra,null);
 const c=P.assess(80,{...p,discount:10},5,20,50,1000);
 assert.ok(c.rows.every(r=>r.spent<=20&&r.remaining>=0));
 near(c.privateNPV-c.publicPV,c.resourceNPV);
 const zero=P.assess(80,p,5,0,100,10);near(zero.extraOutput,0);near(zero.publicCost,0);near(zero.privateNPV,0);
 assert.throws(()=>P.assess(80,p,0,20,101,1));assert.throws(()=>P.assess(80,p,-1,20,50,1));
 console.log('Sector policy tests passed');
}

{
 const P=require('./sector-portfolio.js'),I=require('./sector-investment.js');
 const common={years:4,lag:1,retirement:0,target:80,discount:0};
 const a={code:'a',utilization:80,maxTokens:4,weight:1,demandGrowth:10,capitalCost:2,price:10,variableCost:1},b={...a,code:'b',price:2,weight:3,maxTokens:3};
 for(const objective of ['npv','weightedOutput']){
  const r=P.optimize([a,b],common,4,1,objective);
  let best=0;
  for(let i=0;i<=4;i++)for(let j=0;j<=3&&i+j<=4;j++){
   const x=I.assess(a.utilization,{...a,...common,budget:i}),y=I.assess(b.utilization,{...b,...common,budget:j});
   best=Math.max(best,objective==='npv'?x.npv+y.npv:a.weight*x.totalIncrementalOutput+b.weight*y.totalIncrementalOutput);
  }
  assert.ok(Math.abs(r.optimized.score-best)<1e-8);
  assert.ok(r.optimized.used<=4);
  assert.ok(r.optimized.score>=r.reference.score-1e-8);
 }
 const no=P.optimize([{...a,price:0},{...b,price:0}],common,4,1,'npv');assert.equal(no.optimized.used,0);assert.equal(no.optimized.score,0);
 const capped=P.optimize([{...a,maxTokens:1},{...b,maxTokens:1}],common,4,1,'weightedOutput');assert.equal(capped.optimized.used,2);assert.equal(capped.reference.unused,2);
 assert.throws(()=>P.optimize([a,a],common,4,1,'npv'));
 assert.throws(()=>P.optimize([a,b],common,101,1,'npv'));
 assert.throws(()=>P.optimize([a,b],common,4,0,'npv'));
 console.log('Sector portfolio tests passed');
}

{
 const S=require('./sector-resilience.js');
 const m={year:2021,compatible:true,names:['A','B'],A:[[0,.5],[0,0]],imported:[.5,0],residual:[.5,.5],output:[150000,100000],demand:[100000,100000]};
 const p={retained:[50,100],capacity:[100,100],weight:[1,1],routes:[]};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
 const r=S.solve(m,p);near(r.alpha,.5);near(r.proportional.totalDemand,100);near(r.optimized.totalDemand,125);
 near(r.optimized.demand[1],100);near(r.optimized.demand[0],25);
 near(r.optimized.imports[0],37.5);near(r.optimized.residual,0);
 const priority=S.solve(m,{...p,weight:[3,1]});near(priority.optimized.demand[0],75);near(priority.optimized.demand[1],0);
 const full=S.solve(m,{...p,retained:[100,100]});near(full.optimized.coverage,100);
 const changed=S.compare(m,{...p,routes:[{buyer:0,supplier:0,share:100,costRatio:1}],capacity:[200,100]});near(changed.changed.optimized.coverage,100);near(changed.changed.optimized.imports[0],0);
 assert.throws(()=>S.solve(m,{...p,routes:[{buyer:0,supplier:0,share:100,costRatio:3}]}));
 assert.throws(()=>S.solve(m,{...p,retained:[101,100]}));
 console.log('Sector resilience tests passed');
}

{
 const T=require('./technology-appraisal.js');
 const m={year:2021,compatible:true,names:['A'],A:[[.4]],imported:[.2],residual:[.4],output:[100000],demand:[60000]};
 const p={years:4,lag:1,ramp:2,discount:0,scope:100,laborShare:50,domesticSaving:10,importSaving:20,productivity:100,laborRealization:50,investment:10,maintenance:1};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
 const r=T.assess(m,0,p);near(r.saving.domestic,4);near(r.saving.imported,4);near(r.saving.labor,5);near(r.gross,13);
 assert.deepEqual(r.rows.map(x=>x.adoption),[0,.5,1,1]);near(r.npv,20);near(r.breakEvenInvestment,30);assert.equal(r.payback,3);
 const d=T.assess(m,0,{...p,discount:10});near(d.npv,-10+6/1.21+12/1.331+12/1.4641);
 near(T.assess(m,0,{...p,laborRealization:0}).saving.labor,0);
 near(T.assess(m,0,{...p,productivity:-20}).saving.labor,-2.5);
 const no=T.assess(m,0,{...p,lag:5});near(no.npv,-10);assert.equal(no.payback,null);
 const zero=T.assess(m,0,{...p,scope:0});assert.equal(zero.breakEvenInvestment,null);
 assert.throws(()=>T.compare(m,0,p,{...p,scope:50}));assert.throws(()=>T.assess(m,0,{...p,laborShare:101}));
 console.log('Technology appraisal tests passed');
}

{
 const T=require('./territorial-placement.js');
 const rows=[{key:'a',base:100,cap:50,cost:1,weight:1},{key:'b',base:100,cap:50,cost:2,weight:5}];
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
 const r=T.solve(rows,100,60);
 near(r.volume.achieved,55);near(r.volume.spent,60);near(r.priority.achieved,30);near(r.priority.score,150);near(r.priority.spent,60);
 near(r.rows[0].volume,50);near(r.rows[1].volume,5);near(r.rows[1].priority,30);
 const limited=T.solve(rows,20,100);near(limited.volume.achieved,20);near(limited.volume.spent,20);near(limited.priority.achieved,20);near(limited.priority.spent,40);
 const zero=T.solve(rows,100,0);near(zero.volume.achieved,0);near(zero.priority.achieved,0);
 const no=T.solve(rows,0,100);near(no.priority.spent,0);
 assert.throws(()=>T.solve([rows[0],rows[0]],100,60));
 assert.throws(()=>T.solve([{...rows[0],cost:0}],100,60));
 console.log('Territorial placement tests passed');
}

{
 const F=require('./sector-fiscal.js');
 const p={years:2,lag:1,retirement:0,demandGrowth:10,target:80,capitalCost:2,price:3,variableCost:1,discount:0,privateBudget:0,fixedCost:50,referenceRate:20,publicLimit:20};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
 const a=F.assess(80,p,{taxRate:20,grant:0});near(a.totals.receipts,60);near(a.totals.deltaResourcePV,0);near(a.totals.deltaProducerPV,0);
 const b=F.assess(80,p,{taxRate:10,grant:0});near(b.totals.extraOutput,0);near(b.totals.deltaBudgetPV,-30);near(b.totals.deltaProducerPV,30);near(b.totals.deltaResourcePV,0);
 const c=F.assess(80,p,{taxRate:20,grant:20});near(c.totals.extraOutput,8);near(c.totals.grant,40);near(c.totals.deltaResourcePV,-24);
 near(c.totals.deltaProducerPV+c.totals.deltaBudgetPV,c.totals.deltaResourcePV);
 const d=F.assess(80,{...p,fixedCost:300},{taxRate:100,grant:0});near(d.totals.receipts,0);
 const e=F.assess(80,{...p,discount:10},{taxRate:10,grant:0});near(e.totals.deltaBudgetPV,-15/1.1-15/1.21);
 assert.throws(()=>F.assess(80,p,{taxRate:101,grant:0}));assert.throws(()=>F.assess(80,p,{taxRate:20,grant:21}));
 console.log('Sector fiscal tests passed');
}

{
 const C=require('./sector-credit.js');
 const p={years:3,lag:1,retirement:0,demandGrowth:10,target:80,capitalCost:2,price:3,variableCost:1,discount:0,fixedCost:50,initialCash:0,dscrThreshold:1.2};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b);
 const a={budget:20,share:100,rate:10,term:2};
 const r=C.assess(80,p,a);near(r.rows[0].service,0);assert.equal(r.rows[0].dscr,null);near(r.rows[1].interest,2);near(r.rows[1].principal,10);near(r.rows[2].principal,20);near(r.rows[2].interest,3);near(r.endDebt,30);near(r.borrowTotal-r.principalTotal,r.endDebt);near(r.interestTotal,5);near(r.liabilityAdjustedPV,r.pv-30);
 const c=C.compare(80,p,a,{...a,rate:20});near(c.A.extraOutput,c.B.extraOutput);near(c.B.interestTotal,10);near(c.A.pv-c.B.pv,5);
 const no=C.assess(80,p,{...a,share:0});assert.equal(no.minDSCR,null);near(no.endDebt,0);
 const loss=C.assess(80,{...p,fixedCost:500},a);assert.ok(loss.cashGap>0);assert.equal(loss.breaches,2);near(loss.endCash,0);
 assert.throws(()=>C.assess(80,p,{...a,term:0}));assert.throws(()=>C.assess(80,p,{...a,rate:101}));
 console.log('Sector credit tests passed');
}

{
 const T=require('./trade-exposure.js');
 const m={year:2021,compatible:true,names:['A'],A:[[.2]],imported:[.3],residual:[.5],output:[100000],demand:[80000]};
 const p={fx:0,foreignImportPrice:0,foreignExportPrice:0,domesticPrice:0,exportGrowth:0,capacity:100};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
 const a=T.assess(m,0,40,p);near(a.exported,40);near(a.domestic,60);near(a.netPriceEffect,0);
 const b=T.assess(m,0,40,{...p,fx:20});near(b.exportRevenue,48);near(b.costIndex,107.5);near(b.directPressure,6);near(b.indirectPressure,1.5);near(b.netPriceEffect,.5);
 const c=T.assess(m,0,40,{...p,capacity:70});near(c.exported,10);near(c.unmetExport,30);near(c.netPriceEffect,0);
 const d=T.assess(m,0,40,{...p,capacity:50});near(d.exported,0);near(d.unmetDomestic,10);
 const e=T.assess(m,0,40,{...p,exportGrowth:100,capacity:120});near(e.exported,60);near(e.unmetExport,20);
 const f=T.assess(m,0,40,{...p,fx:100,foreignImportPrice:100});near(f.importPriceIndex,400);
 assert.throws(()=>T.assess(m,0,101,p));assert.throws(()=>T.assess(m,0,40,{...p,fx:-100}));
 console.log('Trade exposure tests passed');
}

{
 const S=require('./sector-integrated.js');
 const c={years:2,lag:1,retirement:0,demandGrowth:10,target:80,capitalCost:2,price:3,variableCost:1,discount:0,fixedCost:50,initialCash:0,dscrThreshold:1.2,publicLimit:20};
 const p={privateBudget:20,grant:10,tax:20,loanShare:50,rate:10,term:2,laborGrowth:0,productivityGrowth:0,materialGrowth:0,materialIntensityGrowth:0};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
 const a=S.assess(80,c,p);near(a.rows[0].output,100);near(a.rows[1].output,100);near(a.rows[0].loan,10);near(a.rows[1].service,6);near(a.endDebt,15);near(a.totals.tax,60);near(a.totals.grant,20);near(a.totals.publicPV,40);
 near(a.totals.producerPV+a.totals.publicPV+a.totals.bankPV,a.totals.resourcePV);
 near(a.producerAdjustedPV+a.bankAdjustedPV+a.totals.publicPV,a.totals.resourcePV);
 const b=S.assess(80,c,{...p,productivityGrowth:20,materialGrowth:20});near(b.rows[1].output,112);
 assert.ok(b.totals.output>a.totals.output);
 const q=S.assess(80,c,{...p,tax:0});near(q.totals.output,a.totals.output);near(q.totals.resourcePV,a.totals.resourcePV);
 const zero=S.assess(80,c,{...p,privateBudget:0,grant:0});near(zero.endDebt,0);assert.equal(zero.totals.minDSCR,null);
 assert.throws(()=>S.assess(80,c,{...p,grant:21}));assert.throws(()=>S.assess(80,c,{...p,loanShare:101}));
 console.log('Integrated sector policy tests passed');
}

{
 const E=require('./sector-ai-evidence.js');
 const hash='a'.repeat(64),r={totals:{output:100,unmet:20,publicPV:5,resourcePV:12,cashGap:0}};
 const base={schema:1,fingerprint:hash,source_sha256:hash,observation:{title:'Тест',year:2024},result:{A:r,B:r}};
 const packet=E.packet('integrated',base);
 assert.equal(packet.cards.length,3);assert.equal(packet.cards[1].id,'knowledge-2');assert.ok(packet.cards[2].description.includes('100'));
 assert.ok(packet.cards.every(c=>c.description.length<=800&&c.limit.length<=300));
 assert.equal(Object.keys(E.defs).length,12);
 assert.throws(()=>E.packet('integrated',{...base,source_sha256:'invalid'}));
 assert.throws(()=>E.packet('integrated',{...base,result:{A:{output:1}}}));
 assert.throws(()=>E.packet('unknown',base));
 console.log('Sector AI evidence contract tests passed');
}

{
 const E=require('./sector-ai-evidence.js'),hash='b'.repeat(64);
 for(const [kind,d] of Object.entries(E.defs)){
  const [title,href,units,limit,metrics,keys=['A','B'],labels=['Вариант А','Вариант Б']]=d;
  const result={};for(const [i,k] of keys.entries()){result[k]={};for(const [path] of metrics){const parts=path.split('.');let o=result[k];for(const part of parts.slice(0,-1))o=o[part]??={};o[parts.at(-1)]=i+1;}}
  const base={schema:1,fingerprint:hash,source_sha256:hash,hashes:{'capital-data.json':hash,'sector-passports.json':hash},result};
  const r=E.packet(kind,base);assert.equal(r.cards.length,3);assert.equal(r.cards[2].title,labels[1]);assert.ok(r.cards.every(c=>c.href===href));assert.ok(r.cards[1].description.includes(': 1'));
 }
 const p={schema:1,fingerprint:hash,hashes:{'capital-data.json':hash,'sector-passports.json':hash},result:{A:{output:100,unmetDemand:0},B:{output:90,unmetDemand:10}}};
 assert.ok(E.packet('potential',p).cards[0].description.includes(hash));
 assert.throws(()=>E.packet('potential',{...p,hashes:{'capital-data.json':hash}}));
 console.log('Sector AI adapter schemas checked');
}
