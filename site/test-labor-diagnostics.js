const assert=require('node:assert/strict'),L=require('./labor-data.js'),R=require('./regional-disparities.js');
const sectors=['agriculture','industry','services'];
const make=(y,p,w)=>sectors.map((sector,i)=>({sector,title:sector,year:y,productivity_usd2015_per_worker:p[i],employment_share_pct:w[i],productivity_source:'p'+i,employment_source:'e'+i}));
const a=make(2020,[100,200,300],[50,30,20]),b=make(2024,[120,250,300],[30,30,40]);
const d=L.decompose([...a,...b],2020,2024);
assert.equal(d.valid,true);assert.equal(d.a.index,170);assert.equal(d.b.index,231);assert.equal(d.within,23);assert.ok(Math.abs(d.between-38)<1e-9);assert.ok(Math.abs(d.residual)<1e-9);
assert.equal(L.decompose([...a,...b.slice(0,2)],2020,2024).valid,false);assert.equal(L.snapshot([...a,a[0]],2020).valid,false);assert.equal(L.snapshot(make(2020,[1,2,3],[30,30,30]),2020).valid,false);assert.equal(L.snapshot(make(2020,[1,2,3],[33.3,33.3,33.3]),2020).valid,true);
assert.equal(L.decompose([...a,...b.map((x,i)=>i===0?{...x,productivity_source:'different'}:x)],2020,2024).valid,false);
const regions=[['Москва',100],['Томская область',50],['Российская Федерация',1000],['Архангельская область',1000]].map(([territory,v])=>({territory,year:2024,nominal_grp_rub_per_employed:v}));
const reg=L.regional(regions,2024,R.sample);assert.equal(reg.n,2);assert.equal(reg.median,75);assert.equal(reg.excluded,2);assert.equal(reg.rows[0].ratio,50/75);
console.log('Labor decomposition and regional conservative sample OK');
{
 const W=require('./labor-workforce.js'),obs={productivity_usd2015_per_worker:100};
 const c={years:2,baseWorkers:100,wage:10,discount:0},p={demandGrowth:10,productivityGrowth:0,attrition:10,hiringLimit:5,wageGrowth:0,trainingCost:2};
 const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
 const r=W.assess(obs,c,p);near(r.baseVA,10000);near(r.rows[0].required,110);near(r.rows[0].departures,10);near(r.rows[0].workforce,95);near(r.rows[0].gap,15);near(r.rows[0].unmet,1500);near(r.rows[0].cost,960);near(r.rows[1].workforce,90.5);near(r.totalHires,10);near(r.totalGap,45.5);near(r.pvCosts,1875);
 const b=W.assess(obs,c,{...p,productivityGrowth:10,attrition:0});near(b.totalGap,0);near(b.totalHires,0);near(b.endWorkforce,100);
 const s=W.assess(obs,c,{...p,demandGrowth:-10,attrition:0});near(s.rows[0].surplus,10);near(s.totalHires,0);
 const d=W.assess(obs,{...c,discount:10},p);near(d.pvCosts,960/1.1+915/1.21);
 assert.throws(()=>W.assess({productivity_usd2015_per_worker:0},c,p));assert.throws(()=>W.assess(obs,c,{...p,hiringLimit:-1}));
 console.log('Workforce planning tests passed');
}
