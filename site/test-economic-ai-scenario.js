const assert=require('node:assert/strict');const core=require('./economic-ai-scenario.js');(function checks(c,assert){
 const a=c.parse("сценарий: рост=4,5; горизонт=5; база=2024");
 assert(a.params.growth===4.5);assert(a.params.productivity===2);assert(a.year===2024);assert(a.params.years===5);assert(c.path(2024,a.params).includes("repro-growth=4.5"));
 const bad=["рост=21","рост=3; рост=4","рост=2.55","горизонт=2.5","x=5","рост=Infinity",""];for(const q of bad){let rejected=false;try{c.parse(q)}catch{rejected=true}assert(rejected)}
 assert(c.selectBase([{year:2026},{year:2024}],null,2025).year===2024);
 assert(c.summary([{year:2025,gdp:100,required:10,gap:2,laborGap:3},{year:2026,gdp:110,required:20,gap:4,laborGap:1}]).gap===6);
})(core,assert.ok);console.log('14 scenario command checks passed');

const model=require("./reproduction-plan.js"),a=core.parse("рост=3; горизонт=5"),b=core.parse("рост=4; горизонт=5"),base={year:2024,gdp:1000,employment:100};
const result=core.compare(base,a,b,model.calculate,core.summary);
assert.ok(result.delta.gdp>0);assert.equal(result.left.year,result.right.year);assert.equal(result.delta.gdp,result.right.gdp-result.left.gdp);assert.throws(()=>core.compare(base,a,core.parse("горизонт=3"),model.calculate,core.summary));assert.throws(()=>core.compare(base,a,core.parse("база=2023"),model.calculate,core.summary));assert.equal(core.compare(base,a,a,model.calculate,core.summary).delta.gap,0);console.log("6 scenario comparison checks passed");

{
 const request=core.developmentRequest("Сценарии развития России до 2035 года с ростом ВВП 4,5% в год");
 assert.deepEqual(request,{endYear:2035,years:null,target:4.5});
 assert.deepEqual(core.developmentRequest("Сценарии развития России на 5 лет"),{endYear:null,years:5,target:null});
 for(const q of ["Сценарии развития России на 30 лет","Сценарии развития России на 5 лет с ростом ВВП 30%","Сценарии развития России на 5 лет с приоритетом промышленности","Сценарии развития России на 5 лет с ростом ВВП 4% и инвестициями 25%"])assert.throws(()=>core.developmentRequest(q));
 const bases=[{year:2020,gdp:1000,employment:100},{year:2021,gdp:1020,employment:101},{year:2022,gdp:1010,employment:102},{year:2023,gdp:1050,employment:103},{year:2024,gdp:1100,employment:104},{year:2025,gdp:2000,employment:100}];
 const plan=core.developmentPlan(bases,request,2024,model.calculate);
 assert.equal(plan.base.year,2024);assert.equal(plan.years,11);assert.equal(plan.changes.length,4);assert.equal(plan.variants.length,4);
 assert.ok(plan.variants[0].params.growth<=plan.variants[1].params.growth&&plan.variants[1].params.growth<=plan.variants[2].params.growth);
 assert.equal(plan.variants[3].params.growth,4.5);
 assert.equal(plan.variants[3].summary.year,2035);
 assert.deepEqual(plan.variants[3].rows,model.calculate(plan.base,plan.variants[3].params));
 assert.throws(()=>core.developmentPlan(bases.slice(0,3),request,2024,model.calculate),/Недостаточно/);
 assert.throws(()=>core.developmentPlan(bases,{endYear:2040,years:null,target:null},2024,model.calculate),/горизонт/);
 const revised=bases.map(x=>x.year===2024?{...x,gdp:1200}:x);
 const recalibrated=core.developmentPlan(revised,request,2024,model.calculate);
 assert.notEqual(recalibrated.variants[2].params.growth,plan.variants[2].params.growth);
 assert.notEqual(recalibrated.variants[3].summary.gdp,plan.variants[3].summary.gdp);
 console.log("Historical calibration, text requests, unsupported assumptions and data revision checks passed");
}

{
 const D=require("./dynamic-plan.js");
 const matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[10000,10000],effects:[[100000,0],[0,100000]]};
 const plan={years:3,variants:[{id:"low",title:"Сдержанный",params:{growth:-1}},{id:"base",title:"Базовый",params:{growth:3}},{id:"target",title:"Целевой",params:{growth:10}}]};
 const r=core.developmentSectorStress(matrix,plan,D.calculate);
 assert.equal(r.variants[0].state,"unsupported");
 for(const v of r.variants.slice(1)){
  assert.equal(v.state,"calculated");
  assert.equal(v.rows.length,3);
  assert.ok(v.summary.fraction>=0&&v.summary.fraction<=1);
  assert.ok(v.rows.every(x=>x.investment<=1000+1e-6&&x.actualImport<=500+1e-6));
  assert.deepEqual(v.rows,D.calculate(matrix,v.params));
 }
 assert.equal(core.developmentSectorStress(matrix,plan,()=>{throw Error("bad")}).variants[1].state,"unavailable");
 assert.throws(()=>core.developmentSectorStress({},plan,D.calculate));
 console.log("Sector stress scenarios, bounded assumptions, unsupported contraction and fail-closed checks passed");
}

{
 const record=(code,u,year=2024)=>({code,title:code,year,group:"test",source:"official",coverage:"same product",utilization_pct:u});
 const plan={years:5,variants:[{id:"low",params:{growth:0}},{id:"high",params:{growth:5}}]};
 const data={capacity:[record("a",90),record("b",60),record("dup",70),record("dup",70),record("bad",0),record("future",99,2025)]};
 const result=core.developmentCapacity(data,plan,2024);
 assert.equal(result.year,2024);assert.deepEqual(result.products.map(p=>p.code),["a","b"]);
 assert.equal(result.excluded.length,2);
 assert.ok(result.products[0].scenarios[1].capacityGap>0);
 assert.equal(result.products[1].scenarios[1].capacityGap,0);
 assert.equal(result.products[0].scenarios[0].capacityGap,0);
 const updated=core.developmentCapacity({capacity:[...data.capacity,record("new",80)]},plan,2024);
 assert.equal(updated.products.length,3);
 const revised=core.developmentCapacity({capacity:[record("a",50)]},plan,2024);
 assert.equal(revised.products[0].scenarios[1].capacityGap,0);
 assert.throws(()=>core.developmentCapacity({capacity:[]},plan,2024));
 console.log("Verified product capacity coverage, revision sensitivity and ambiguous observations checked");
}

{
 const T=require("./territorial-plan.js"),M=require("./regional-manufacturing.js"),S=require("./regional-disparities.js");
 const groups=[{id:"total",title:"Обработка",section:"C"}];
 let id=0;
 const row=(region,value,opts={})=>({region,value,group:"total",year:2024,level:region==="Российская Федерация"?"Страна":"Регион",okato:region,oktmo:region,edition:"2025",version:"v1",row:++id,...opts});
 const rows=[row("Российская Федерация",1000),row("Московская область",200),row("Свердловская область",300),row("Тюменская область",500),row("Ивановская область",200,{edition:"old"}),row("Курская область",20,{year:2025})];
 const plan={years:1,variants:[{id:"central",title:"Базовый",params:{growth:10}},{id:"negative",title:"Спад",params:{growth:-1}}]};
 const r=core.developmentRegional({groups,rows},plan,2024,M,S.sample,T);
 const g=r.groups[0],v=g.variants[0];
 assert.equal(g.state,"calculated");assert.equal(g.year,2024);assert.equal(g.regions,2);assert.equal(g.coverage,50);
 assert.ok(Math.abs(v.target-100)<1e-8);assert.ok(Math.abs(v.achieved-50)<1e-8);assert.ok(Math.abs(v.shortfall-50)<1e-8);assert.equal(v.feasible,false);
 assert.equal(g.variants[1].state,"unsupported");
 const added=core.developmentRegional({groups,rows:[...rows,row("Томская область",100)]},plan,2024,M,S.sample,T).groups[0];
 assert.equal(added.regions,3);assert.equal(added.coverage,60);assert.ok(Math.abs(added.variants[0].shortfall-40)<1e-8);
 const ambiguous=core.developmentRegional({groups,rows:[...rows,row("Московская область",200)]},plan,2024,M,S.sample,T).groups[0];
 assert.equal(ambiguous.regions,1);assert.equal(ambiguous.ambiguous,1);
 assert.equal(core.developmentRegional({groups,rows:rows.slice(1)},plan,2024,M,S.sample,T).groups[0].state,"unavailable");
 console.log("Regional development: coverage, closed years, duplicate exclusion, capped allocation and added observations checked");
}

{
 const budget={unit:"млрд руб.",scope:"Федеральный бюджет РФ",rows:[{year:2024,values:{revenue:100,expenditure:120,balance:-20},source:"law",law_number:"1-ФЗ"},{year:2025,values:{revenue:900,expenditure:900,balance:0},source:"future"}]};
 const plan={years:2,variants:[{id:"central",title:"Базовый",params:{growth:0}},{id:"target",title:"Целевой",params:{growth:10}}]};
 const r=core.developmentFiscal(budget,plan,2024);
 assert.equal(r.year,2024);assert.equal(r.variants[0].cumulativeDeficit,40);
 assert.ok(Math.abs(r.variants[1].last.expenditure-145.2)<1e-8);
 assert.ok(Math.abs(r.variants[1].cumulativeDeficit-77.2)<1e-8);
 for(const v of r.variants)for(const row of v.rows)assert.ok(Math.abs(row.revenue-row.expenditure-row.balance)<1e-8);
 assert.throws(()=>core.developmentFiscal({...budget,rows:[{...budget.rows[0],values:{revenue:100,expenditure:120,balance:0}}]},plan,2024));
 assert.throws(()=>core.developmentFiscal({...budget,rows:[budget.rows[0],budget.rows[0]]},plan,2024));
 const pg=(id,actual,opts={})=>({id,title:id,actual,appropriation:12000,actual_source:"document",scope:"Отдельная госпрограмма, федеральный бюджет",year:2024,unit:"млн руб.",...opts});
 const d={rows:[pg("a",10000),pg("dup",1000),pg("dup",1000),pg("total",120000,{scope:"Федеральный бюджет, итог"}),pg("old",1000,{year:2023})]};
 const p=core.developmentProgrammes(d,r);
 assert.equal(p.programmes.length,1);assert.equal(p.excluded.length,2);
 assert.equal(p.programmes[0].actual,10);
 assert.ok(Math.abs(p.programmes[0].variants[1].terminal-12.1)<1e-8);
 const expanded=core.developmentProgrammes({rows:[...d.rows,pg("new",5000)]},r);
 assert.equal(expanded.programmes.length,2);
 console.log("Fiscal scenario: budget identity, closed year, programme scope, units, duplication and data expansion checked");
}

{
 const record=(id,opts={})=>({id,title:id,year:2024,origin:"corporate",verification:"document_rechecked",value:100,scope:"company",unit:"тыс. тонн",source:"https://example.org/report",checked:"2025-01-01",...opts});
 const plan={years:2,variants:[{id:"central",title:"Базовый",params:{growth:0}},{id:"target",title:"Целевой",params:{growth:10}}]};
 const data={schema:1,rows:[record("a"),record("pending",{verification:"pending"}),record("external",{origin:"external_compilation"}),record("future",{year:2025}),record("dup"),record("dup"),record("zero",{value:0,unit:"млн кВт·ч"})]};
 const r=core.developmentEnterprises(data,plan,2024);
 assert.deepEqual(r.rows.map(x=>x.id),["a","zero"]);
 assert.equal(r.excluded.length,4);
 assert.ok(Math.abs(r.rows[0].scenarios[1].terminal-121)<1e-8);
 assert.equal(r.rows[0].scenarios[1].periods.at(-1).year,2026);
 assert.equal(r.rows[1].scenarios[1].terminal,0);
 assert.equal(core.developmentEnterprises({...data,rows:[...data.rows,record("new")]},plan,2024).rows.length,3);
 assert.throws(()=>core.developmentEnterprises({schema:2,rows:[]},plan,2024));
 console.log("Corporate development: document verification, independent units, duplicate exclusion and coverage growth checked");
}

{
 const plan={base:{year:2024},years:2,variants:[{id:"target",title:"Целевой",summary:{gap:10,laborGap:0}}]};
 const sector={state:"calculated",variants:[{id:"target",state:"calculated",summary:{fraction:1},rows:[{year:1,alpha:.5,importBinding:true,groups:[{binding:true,name:"A"}]},{year:2,alpha:1,groups:[]}]}]};
 const capacity={year:2024,products:[{code:"p",title:"P",scenarios:[{id:"target",capacityGap:2}]}],excluded:[]};
 const regional={datasets:[{groups:[{id:"total",title:"Обработка",year:2024,state:"calculated",coverage:80,variants:[{id:"target",state:"calculated",shortfall:0}]}]}]};
 const fiscal={year:2025,variants:[{id:"target",cumulativeDeficit:0}],programmes:{programmes:[{}]}};
 const enterprises={rows:[{id:"company",year:2024}]};
 const r=core.developmentReview(plan,{sector,capacity,regional,fiscal,enterprises}).variants[0];
 const check=domain=>r.checks.find(c=>c.domain===domain);
 assert.equal(r.jointFeasibility,"not_established");
 assert.equal(r.alignedYears,false);
 assert.equal(check("sector").state,"constraint");
 assert.equal(check("sector").detail.minimumFraction,.5);
 assert.equal(check("sector").detail.importBinding,true);
 assert.deepEqual(check("sector").detail.groups,["A"]);
 assert.equal(check("capacity").state,"constraint");
 assert.equal(check("regional").state,"unknown");
 assert.equal(check("fiscal").state,"within");
 assert.equal(check("enterprises").state,"unknown");
 assert.equal(r.counts.constraints+r.counts.unknown+r.counts.within,r.checks.length);
 const missing=core.developmentReview(plan,{}).variants[0];
 assert.equal(missing.checks.find(c=>c.domain==="sector").state,"unknown");
 assert.equal(missing.checks.find(c=>c.domain==="capacity").state,"unknown");
 assert.equal(missing.jointFeasibility,"not_established");
 assert.ok(r.actions.length>0);
 console.log("Cross-model constraints: all-period IO limits, missing coverage, differing bases and non-certification checked");
}

{
 const base={year:2024,gdp:1000,employment:100},params={years:5,growth:4,productivity:2,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20};
 const plan={base,years:5,variants:[{id:"target",title:"Целевой",params}]};
 const r=core.developmentAlternatives(plan,model.calculate);
 assert.equal(r.original.within,false);
 assert.equal(r.fixedResources.state,"calculated");
 assert.equal(r.fixedResources.alternative.params.growth,1.6);
 assert.equal(r.fixedResources.alternative.within,true);
 assert.equal(r.fixedTarget.state,"calculated");
 assert.equal(r.fixedTarget.alternative.params.growth,4);
 assert.equal(r.fixedTarget.alternative.params.budget,27);
 assert.equal(r.fixedTarget.alternative.params.productivity,4);
 assert.ok(r.fixedTarget.alternative.rows.every(x=>x.gap<1e-8&&x.laborGap<1e-8));
 const withParams=p=>({...plan,variants:[{...plan.variants[0],params:{...params,...p}}]});
 assert.equal(core.developmentAlternatives(withParams({budget:10}),model.calculate).fixedResources.state,"no_candidate");
 assert.equal(core.developmentAlternatives(withParams({growth:-1}),model.calculate).fixedResources.state,"unsupported");
 assert.equal(core.developmentAlternatives(withParams({capitalRatio:10,depreciation:30,growth:20}),model.calculate).fixedTarget.state,"outside_model");
 const already=core.developmentAlternatives(withParams({growth:1.55,productivity:4,budget:40}),model.calculate);
 assert.equal(already.fixedResources.alternative.params.growth,1.55);
 assert.equal(already.fixedResources.tested,1);
 console.log("Automatic macro correction: exact target, bounded search, all-year gaps, and infeasible resource limits checked");
}

{
 const D=require("./dynamic-plan.js");
 const base={year:2024,gdp:1000,employment:100},params={years:5,growth:4,productivity:2,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20};
 const plan={base,years:5,variants:[{id:"target",title:"Целевой",params}]};
 const matrix={names:["A"],output:[100000],demand:[100000],imports:[10000],effects:[[1000000]]};
 const macro=core.developmentAlternatives(plan,model.calculate);
 const r=core.developmentResourceAlternatives(plan,matrix,model.calculate,D.calculate,macro);
 assert.equal(r.state,"calculated");
 assert.ok(r.initial.minimumFraction<1);
 assert.equal(r.fixedResources.state,"calculated");
 assert.equal(r.fixedResources.alternative.growth,.5);
 assert.ok(r.fixedResources.alternative.io.rows.every(row=>row.alpha>=1-1e-8));
 assert.ok(r.fixedResources.alternative.macroRows.every(row=>row.gap<1e-8&&row.laborGap<1e-8));
 assert.equal(r.fixedTarget.state,"calculated");
 assert.ok(r.fixedTarget.requirements.spare>=40&&r.fixedTarget.requirements.spare<40.00001);
 assert.equal(r.fixedTarget.requirements.schedule.length,4);
 assert.ok(r.fixedTarget.io.rows.every(row=>row.alpha>=1-1e-8));
 assert.ok(r.fixedTarget.io.rows.every(row=>row.investment<=r.fixedTarget.io.params.investment+1e-6&&row.actualImport<=r.fixedTarget.io.params.importLimit+1e-6));
 const impossible={...matrix,effects:[[10000000]]};
 assert.equal(core.developmentResourceAlternatives(plan,impossible,model.calculate,D.calculate,macro).fixedTarget.state,"outside_model");
 const negative={...plan,variants:[{...plan.variants[0],params:{...params,growth:-1}}]};
 assert.equal(core.developmentResourceAlternatives(negative,matrix,model.calculate,D.calculate,macro).state,"unsupported");
 assert.equal(core.developmentResourceAlternatives(plan,matrix,model.calculate,D.calculate,{fixedResources:{state:"no_candidate"}}).fixedResources.state,"no_candidate");
 console.log("Macro and IO resource correction: binding first period, exhaustive bounded search, capacity schedule, and limits checked");
}

{
 const D=require("./dynamic-plan.js"),T=require("./territorial-plan.js");
 const base={year:2024,gdp:1000,employment:100},params={years:5,growth:4,productivity:2,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20};
 const plan={base,years:5,variants:[{id:"target",title:"Целевой",params}]};
 const matrix={names:["A"],output:[100000],demand:[100000],imports:[10000],effects:[[100000]]};
 const macro=core.developmentAlternatives(plan,model.calculate),resources=core.developmentResourceAlternatives(plan,matrix,model.calculate,D.calculate,macro);
 const group={id:"total",title:"Обработка",year:2024,national:1000,total:500,state:"calculated",variants:[{id:"target",state:"calculated",regions:[{key:"a",region:"A",base:200},{key:"b",region:"B",base:300}]}]};
 const regional={datasets:[{cap:10,groups:[group]}]},fiscal={state:"calculated",year:2024,base:{revenue:100,expenditure:120,balance:-20}};
 const r=core.developmentRegionalFiscalAlternatives(plan,resources,regional,fiscal,matrix,model.calculate,D.calculate,T.allocate);
 assert.equal(r.state,"calculated");assert.equal(r.coverageComplete,false);assert.equal(r.missing.length,2);
 assert.equal(r.fixedResources.state,"conditional");
 assert.equal(r.fixedResources.alternative.growth,.9);
 assert.ok(r.fixedResources.alternative.regional.every(g=>g.within&&g.shortfall<1e-8));
 assert.ok(r.fixedResources.alternative.ioRows.every(x=>x.alpha>=1-1e-8));
 assert.ok(r.fixedResources.alternative.macroRows.every(x=>x.gap<=1e-8&&x.laborGap<=1e-8));
 assert.equal(r.fixedTarget.regional[0].state,"conditional");
 assert.ok(r.fixedTarget.regional[0].requiredCap>43&&r.fixedTarget.regional[0].requiredCap<44);
 assert.ok(r.fixedTarget.regional[0].within);
 assert.ok(r.fixedTarget.fiscal.revenueGrowth>4);
 assert.equal(r.fixedTarget.fiscal.fixedRevenueWithin,false);
 assert.equal(r.fixedTarget.fiscal.financingEstablished,false);
 assert.deepEqual(r.budgetScenarios.map(x=>x.revenueGrowth),[0,3,5,10]);
 assert.equal(r.budgetScenarios[0].state,"conditional");
 assert.equal(r.budgetScenarios[0].alternative.growth,0);
 assert.equal(r.budgetScenarios[1].alternative.growth,r.fixedResources.alternative.growth);
 for(const x of r.budgetScenarios){
  assert.equal(x.state,"conditional");
  assert.ok(x.alternative.growth<=r.fixedResources.alternative.growth);
  assert.equal(x.alternative.financingEstablished,false);
  assert.ok(x.alternative.rows.every(y=>y.deficit<=x.alternative.deficitLimit+1e-6));
  assert.ok(x.alternative.regional.every(g=>g.within));
  assert.ok(x.alternative.minimumDemandFraction>=1-1e-8);
  assert.ok(x.alternative.rows.every((y,i)=>Math.abs(y.revenue-100*(1+x.revenueGrowth/100)**(i+1))<1e-6));
 }
 const capacity={state:"calculated",year:2024,products:[{code:"x",title:"X",utilization:98,headroom:100*(100/98-1)},{code:"y",title:"Y",utilization:70,headroom:100*(100/70-1)}],excluded:[]};
 const corrected=core.developmentRegionalFiscalAlternatives(plan,resources,regional,fiscal,matrix,model.calculate,D.calculate,T.allocate,capacity);
 const ps=corrected.productScreen;
 assert.equal(ps.state,"calculated");assert.equal(ps.observed,2);assert.equal(ps.target.blockers.length,1);assert.equal(ps.target.blockers[0].code,"x");
 assert.equal(ps.scenarios[0].alternative.growth,0);
 assert.equal(ps.scenarios[1].alternative.growth,.4);
 assert.equal(corrected.budgetScenarios[1].alternative.growth,.9);
 for(const x of ps.scenarios){
  const a=x.alternative;assert.equal(x.state,"conditional");assert.ok(a.product.within&&a.product.blockers.length===0);assert.ok(a.growth<=ps.rateCeiling+1e-8);
  assert.ok(a.rows.every(y=>y.deficit<=a.deficitLimit+1e-6));assert.ok(a.regional.every(g=>g.within));assert.ok(a.minimumDemandFraction>=1-1e-8);
 }
 const noCapacity=core.developmentRegionalFiscalAlternatives(plan,resources,regional,fiscal,matrix,model.calculate,D.calculate,T.allocate,{...capacity,products:[{...capacity.products[0],headroom:999}]});
 assert.equal(noCapacity.productScreen.state,"unavailable");assert.ok(noCapacity.productScreen.scenarios.every(x=>x.state==="unavailable"));
 const unknownBudget=core.developmentRegionalFiscalAlternatives(plan,resources,regional,null,matrix,model.calculate,D.calculate,T.allocate);
 assert.ok(unknownBudget.budgetScenarios.every(x=>x.state==="unavailable"&&x.alternative===null));
 const unknownRegion=core.developmentRegionalFiscalAlternatives(plan,resources,{},fiscal,matrix,model.calculate,D.calculate,T.allocate);
 assert.ok(unknownRegion.budgetScenarios.every(x=>x.state==="unknown"&&x.alternative===null));
 assert.ok(r.fixedTarget.fiscal.rows.every(x=>x.deficit<=20+1e-6));
 const absent=core.developmentRegionalFiscalAlternatives(plan,resources,{},null,matrix,model.calculate,D.calculate,T.allocate);
 assert.equal(absent.fixedResources.state,"unknown");assert.equal(absent.fixedTarget.fiscal.state,"unavailable");
 const little={datasets:[{cap:10,groups:[{...group,total:50,variants:[{id:"target",state:"calculated",regions:[{key:"a",region:"A",base:50}]}]}]}]};
 assert.equal(core.developmentRegionalFiscalAlternatives(plan,resources,little,fiscal,matrix,model.calculate,D.calculate,T.allocate).fixedTarget.regional[0].state,"outside_model");
 console.log("Regional and fiscal correction: verified coverage, bounded growth search, deficit ceiling and unavailable funding checked");
}

{
 const bases=[{year:2020,gdp:1000,employment:100},{year:2021,gdp:1020,employment:101},{year:2022,gdp:1010,employment:102},{year:2023,gdp:1050,employment:103},{year:2024,gdp:1100,employment:104}];
 const plan=core.developmentPlan(bases,core.developmentRequest("Сценарии развития России на 5 лет с ростом ВВП 4%"),2024,model.calculate);
 const report={kind:"historical_calibrated_development_scenarios",fingerprint:"a".repeat(64),source:{sha256:"b".repeat(64)},...plan,sector:{state:"unavailable"},regionalFiscal:{state:"unavailable"}};
 const packet=core.developmentEvidence(report);
 assert.equal(packet.kind,"development-scenarios");
 assert.equal(packet.fingerprint,report.fingerprint);
 assert.equal(packet.cards.length,5);
 assert.equal(packet.total,packet.eligible);
 assert.ok(packet.cards.every((c,i)=>c.id==="knowledge-"+(i+1)&&c.href==="scenario.html#development-planner"&&c.description.length<=800&&c.limit.length<=300));
 assert.match(packet.cards[0].description,/2024/);
 assert.match(packet.cards[1].description,/Целевой|Рост 4/);
 assert.match(packet.cards[2].description,/недоступен/);
 assert.throws(()=>core.developmentEvidence({...report,fingerprint:"bad"}));
 assert.throws(()=>core.developmentEvidence({...report,years:16}));
 const r={...report,sector:{state:"calculated",source:{sha256:"c".repeat(64)},variants:[{id:"target",state:"calculated",summary:{fraction:.7,totalInvestment:42}}]},regionalFiscal:{state:"calculated",groups:[{title:"Обработка",coverage:80}],fixedResources:{alternative:{growth:2}},fixedTarget:{fiscal:{state:"conditional",baseYear:2024,revenueGrowth:5,deficitLimit:100}}}};
 const verified=core.developmentEvidence(r);
 assert.match(verified.cards[2].description,/70%/);
 assert.match(verified.cards[3].description,/80%/);
 assert.match(verified.cards[3].description,/5%/);
 assert.match(verified.cards[3].limit,/Финансирование не подтверждено/);
 assert.throws(()=>core.developmentEvidence({...r,sector:{...r.sector,variants:[{...r.sector.variants[0],summary:{fraction:NaN,totalInvestment:42}}]}}));
 console.log("Development AI evidence: bounds, provenance, missing inputs, and conditional constraints checked");
}

{
 const D=require("./dynamic-plan.js");
 const plan={years:4,variants:[{id:"target",params:{growth:5}}]};
 const matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[0,0],effects:[[300000,100000],[10000,5000]]};
 const resources={state:"calculated",initial:{params:{years:4,spare:5,investment:20,capitalRatio:3,depreciation:5,importLimit:500,allocation:"maximin",growth:[5,5]}}};
 const p=core.developmentInvestmentPolicy(plan,matrix,resources,D.calculate);
 assert.equal(p.state,"calculated");assert.equal(p.variants.length,3);assert.ok(p.preferred.length);
 for(const x of p.variants){
  assert.equal(x.rows.length,4);assert.deepEqual(x.params.growth,[5,5]);
  assert.ok(Math.abs(x.sectors.reduce((a,y)=>a+y.investment,0)-x.summary.investment)<1e-7);
  assert.ok(x.rows.every(y=>y.investment<=20+1e-7&&y.actualImport<=500+1e-7));
 }
 const chosen=p.variants.filter(x=>p.preferred.includes(x.id));
 assert.ok(chosen.every(x=>p.variants.every(y=>x.summary.cumulativeRealized>=y.summary.cumulativeRealized-1e-6)));
 assert.ok(p.variants.find(x=>x.id==="maximin").sectors[0].investment>p.variants.find(x=>x.id==="maximin").sectors[1].investment);
 assert.equal(core.developmentInvestmentPolicy(plan,matrix,{},D.calculate).state,"unavailable");
 assert.throws(()=>core.developmentInvestmentPolicy(plan,matrix,resources,()=>[]));
 console.log("Development investment strategies, common resource limits, sector calendar and selection checks passed");
}

{
 const D=require("./dynamic-plan.js");
 const matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[50000,1000],effects:[[300000,10000],[10000,5000]]};
 const plan={years:4,variants:[{id:"target",params:{growth:5}}]};
 const resources={state:"calculated",initial:{params:{years:4,spare:5,investment:20,capitalRatio:3,depreciation:5,importLimit:500,allocation:"maximin",growth:[5,5]}}};
 const r=core.developmentSectorMix(plan,matrix,resources,D.calculate);
 assert.equal(r.state,"calculated");assert.equal(r.variants.length,4);assert.ok(r.preferred.length);
 for(const x of r.variants){
  assert.ok(Math.abs(x.summary.terminalTarget-r.target)<1e-6);
  assert.ok(x.params.growth.every(y=>y>=0&&y<=20));
  assert.ok(x.rows.every(y=>y.investment<=20+1e-7&&y.actualImport<=500+1e-7));
 }
 assert.ok(r.variants.find(x=>x.id==="import").params.growth[0]<5);
 assert.ok(r.variants.find(x=>x.id==="import").params.growth[1]>5);
 assert.ok(r.variants.find(x=>x.id==="capacity").params.growth[0]<5);
 assert.ok(r.variants.filter(x=>r.preferred.includes(x.id)).every(x=>r.variants.every(y=>x.summary.terminalRealized>=y.summary.terminalRealized-1e-6)));
 for(const rate of [0,20]){
  const boundary=core.developmentSectorMix({...plan,variants:[{id:"target",params:{growth:rate}}]},matrix,resources,D.calculate);
  assert.ok(boundary.variants.every(x=>x.params.growth.every(y=>y===rate)));
 }
 assert.equal(core.developmentSectorMix(plan,matrix,{},D.calculate).state,"unavailable");
 assert.throws(()=>core.developmentSectorMix(plan,matrix,resources,()=>[]));
 console.log("Differentiated demand mixes: common target, bounded rates, resources and objective checked");
}

{
 const files=["compare.json","sectors.json","capital-data.json","regional-manufacturing.json","regional-mining-energy.json","federal-budget.json","programme-budget.json","economic-ai-physical.json"];
 const m={data_fingerprint:"a".repeat(64),built:"2026-12-01T00:00:00Z",files:Object.fromEntries(files.map(x=>[x,{sha256:"b".repeat(64)}]))};
 const plan={schema:core.developmentSchema,fingerprint:m.data_fingerprint,request:{target:4},source:{name:"compare.json",sha256:"b".repeat(64)},base:{year:2024,gdp:1000},years:5,variants:[{id:"target",params:{growth:4},summary:{year:2029,gdp:1200,gap:100,laborGap:10}}]};
 const a=core.developmentRevisionSnapshot(plan,m),w=core.developmentRevisionAppend(null,a);
 assert.equal(core.developmentRevisionCommand(w),"Сценарии развития России до 2029 года с ростом ВВП 4% в год");
 assert.equal(core.developmentRevisionAppend(w,a),w);
 const m2={...m,data_fingerprint:"c".repeat(64),files:{...m.files,"capital-data.json":{sha256:"d".repeat(64)}}};
 assert.deepEqual(core.developmentRevisionChanges(a,core.developmentRevisionInputs(m2)).files,["capital-data.json"]);
 const b=core.developmentRevisionSnapshot({...plan,fingerprint:m2.data_fingerprint,base:{year:2025,gdp:1050},years:4,variants:[{...plan.variants[0],summary:{year:2029,gdp:1250,gap:80,laborGap:9}}]},m2);
 const w2=core.developmentRevisionAppend(w,b),d=core.developmentRevisionCompare(a,b);
 assert.equal(w2.versions.length,2);assert.equal(d.sameBase,false);assert.equal(d.investmentGapDelta,null);assert.equal(d.terminalGdpDelta,50);
 assert.throws(()=>core.developmentRevisionAppend(w,{...b,endYear:2030}));
 assert.throws(()=>core.developmentRevisionSnapshot({...plan,fingerprint:"e".repeat(64)},m));
 let many=w;for(let i=0;i<10;i++)many=core.developmentRevisionAppend(many,{...a,gdp:1201+i});assert.equal(many.versions.length,8);
 console.log("Development revision history: exact source changes, fixed endpoint and bounded version retention checked");
}

{
 const history=[];let gdp=1000,employment=100;
 for(let year=2000;year<=2025;year++){
  if(year>2000){gdp*=year<2015?1.01:1.04;employment*=1.005;}
  history.push({year,gdp,employment});
 }
 const plan=core.developmentPlan(history,{endYear:null,years:5,target:6},2025,model.calculate);
 const cal=core.developmentCalibration(history,plan,model.calculate);
 assert.equal(cal.state,"calculated");assert.equal(cal.adopted,false);assert.equal(cal.holdoutYears.length,4);
 assert.ok(Math.max(...cal.trainingYears)<Math.min(...cal.holdoutYears));
 for(const x of cal.results){
  assert.equal(x.metrics.length,3);
  const a=x.metrics.find(z=>z.window===10),b=x.metrics.find(z=>z.window===x.selectedWindow);
  assert.ok(b.trainMAE<=Math.min(...x.metrics.map(z=>z.trainMAE))+1e-8);
  if(x.accepted){assert.ok(b.holdoutMAE<=a.holdoutMAE*.9);assert.ok(b.trainMAE<a.trainMAE);}
  else assert.equal(x.proposed,x.baseline);
 }
 assert.equal(plan.variants.find(x=>x.id==="target").params.growth,6);
 assert.equal(cal.experimental.summary.year,2030);
 assert.equal(core.developmentCalibration(history.slice(-12),plan,model.calculate).state,"unavailable");
 assert.equal(core.developmentCalibration([...history,history[0]],plan,model.calculate).state,"unavailable");
 const future={year:2026,gdp:1e12,employment:100};
 assert.deepEqual(core.developmentCalibration([...history,future],plan,model.calculate),cal);
 console.log("Rolling calibration: common sample, held-out years, preserved target and fail-closed data checks passed");
}

{
 const history=[];for(let year=2000;year<=2025;year++)history.push({year,gdp:1000*1.03**(year-2000),employment:100*1.005**(year-2000),investment:20+(year%3)});
 const plan=core.developmentPlan(history,{endYear:null,years:5,target:4},2025,model.calculate);
 const r=core.developmentInvestmentSensitivity(history,plan,model.calculate);
 assert.equal(r.state,"calculated");assert.equal(r.results.length,36);assert.equal(r.thresholds.length,9);assert.equal(r.baseThreshold,27);
 assert.equal(r.nominalReference.usedAsRealBudget,false);
 const row=r.results.find(x=>x.capitalRatio===3&&x.depreciation===5&&x.budget===25);
 assert.equal(row.within,false);assert.ok(row.gap>0);
 assert.equal(r.results.find(x=>x.capitalRatio===3&&x.depreciation===5&&x.budget===30).within,true);
 assert.deepEqual(r.results,core.developmentInvestmentSensitivity(history.map(x=>({...x,investment:90})),plan,model.calculate).results);
 const neg=core.developmentPlan(history,{endYear:null,years:5,target:-10},2025,model.calculate);
 assert.ok(core.developmentInvestmentSensitivity(history,neg,model.calculate).results.every(x=>x.requiredBudget===0&&x.within));
 assert.throws(()=>core.developmentInvestmentSensitivity(history,plan,()=>[]));
 console.log("Investment sensitivity: 36 combinations, funding identity and nominal/real separation checked");
}

{
 const D=require("./dynamic-plan.js"),matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[50000,1000],effects:[[300000,10000],[10000,5000]]};
 const plan={years:4,variants:[{id:"target",params:{growth:5}}]};
 const resources={state:"calculated",initial:{params:{years:4,spare:5,investment:20,capitalRatio:3,depreciation:5,importLimit:5,allocation:"maximin",growth:[5,5]}}};
 const mix=core.developmentSectorMix(plan,matrix,resources,D.calculate),r=core.developmentSectorRobustness(matrix,mix,D.calculate);
 assert.equal(r.state,"calculated");assert.equal(r.cases.length,5);assert.equal(r.variants.length,4);assert.ok(r.preferred.length);
 for(const x of r.variants){
  assert.equal(x.results.length,5);assert.equal(x.worstTerminal,Math.min(...x.results.map(y=>y.terminalRealized)));
  assert.equal(x.results.find(y=>y.id==="combined").params.importLimit,2.5);
  assert.equal(x.results.find(y=>y.id==="combined").params.spare,3);
  assert.equal(x.results.find(y=>y.id==="combined").params.investment,10);
  if(r.preferred.includes(x.id))assert.ok(x.worstTerminal>=Math.max(...r.variants.map(v=>v.worstTerminal))-1e-6);
 }
 assert.ok(r.gainVsUniform>=0);
 assert.equal(core.developmentSectorRobustness(matrix,{},D.calculate).state,"unavailable");
 assert.throws(()=>core.developmentSectorRobustness(matrix,mix,()=>[]));
 console.log("Sector robustness: common target, 20 stress runs, verified resource ceilings and maximin selection checked");
}

{
 const data={schema:"iv-physical-v1",companies:[{id:"firm",scope:"group",verification:"source_rechecked",source:"https://example.org/report",metrics:[{id:"steel",unit:"t"}],rows:[{year:2021,steel:100},{year:2022,steel:110},{year:2023,steel:121},{year:2024,steel:133.1},{year:2025,steel:1000,verification:"secondary_rechecked"}]}]};
 const ent={rows:[{id:"firm-steel",title:"Steel",scope:"group",unit:"t",year:2024,base:133.1,newerUnverified:true}]};
 const plan={base:{year:2025},years:5,variants:[{id:"target",params:{growth:4}}]};
 const r=core.developmentEnterpriseHistory(data,ent,plan,2025),a=r.rows[0];
 assert.equal(r.state,"calculated");assert.equal(a.endYear,2030);assert.equal(a.years,6);assert.equal(a.points.length,4);assert.ok(Math.abs(a.median-10)<1e-8);
 assert.ok(Math.abs(a.target-133.1*1.04**6)<1e-8);assert.ok(Math.abs(a.historic-133.1*1.1**6)<1e-8);assert.equal(a.capacityVerified,false);assert.equal(a.supplyLinksVerified,false);
 assert.equal(core.developmentEnterpriseHistory(data,{rows:[{...ent.rows[0],base:140}]},plan,2025).state,"unavailable");
 const short=structuredClone(data);short.companies[0].rows.shift();
 assert.equal(core.developmentEnterpriseHistory(short,ent,plan,2025).rows[0].historic,null);
 console.log("Enterprise history: verified anchors, common calendar endpoint, minimum sample and secondary exclusion checked");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[50000,1000],effects:[[300000,10000],[10000,5000]]};
 const plan={years:4,variants:[{id:"target",params:{growth:5}}]};
 const resources={state:"calculated",initial:{params:{years:4,spare:5,investment:20,capitalRatio:3,depreciation:5,importLimit:5,allocation:"maximin",growth:[5,5]}}};
 const mix=core.developmentSectorMix(plan,matrix,resources,D.calculate),a=core.developmentChainAllocation(matrix,mix,R.solve);
 assert.equal(a.state,"calculated");assert.equal(a.results.length,5);
 for(const x of a.results){
  assert.ok(x.allocated>=x.proportional-1e-6);assert.ok(x.allocated<=a.target+1e-6);
  assert.ok(x.imports<=x.importLimit+1e-6);assert.ok(x.sectors.every(z=>z.allocated<=z.target+1e-6&&z.output<=z.capacity+1e-6));
  if(x.relief)assert.ok(x.relief.allocated>=x.allocated-1e-6);
  const q=x.resourceDiagnostics;
  assert.equal(q.labor,null);assert.equal(q.imports.used,x.imports);assert.equal(q.imports.cap,x.importLimit);assert.equal(q.imports.shadow,x.importShadow);
  assert.equal(q.capacity.length,matrix.names.length);
  q.capacity.forEach((z,i)=>{assert.equal(z.name,matrix.names[i]);assert.equal(z.used,x.sectors[i].output);assert.equal(z.cap,x.sectors[i].capacity);assert.equal(z.shadow,x.sectors[i].shadow);});
  for(const z of [q.imports,...q.capacity]){assert.equal(z.remaining,Math.max(0,z.cap-z.used));assert.equal(z.atLimit,Math.abs(z.cap-z.used)<=1e-6*Math.max(1,z.cap));assert.ok(z.shadow>=-1e-7);}
 }
 assert.ok(a.results.some(x=>x.gain>1e-6));
 assert.throws(()=>core.developmentChainAllocation(matrix,mix,()=>({x:[1e9,1e9]})));
 const labor={cap:2,productivity:5,intensity:[1,2]},lp={...resources.initial.params,labor};
 const lm={state:"calculated",target:mix.target,variants:[{id:"uniform",params:lp,rows:D.calculate(matrix,lp)}]};
 const constrained=core.developmentChainAllocation(matrix,lm,R.solve);
 assert.equal(constrained.laborConstrained,true);
 assert.ok(constrained.results.every(x=>x.laborUsed<=2+1e-6&&x.laborLimit===2&&(!x.relief||x.relief.laborUsed<=2+1e-6)));
 for(const x of constrained.results){const q=x.resourceDiagnostics.labor;assert.equal(q.used,x.laborUsed);assert.equal(q.cap,2);assert.equal(q.remaining,Math.max(0,2-q.used));assert.equal(q.atLimit,Math.abs(2-q.used)<=2e-6);assert.ok(Number.isFinite(q.shadow)&&q.shadow>=-1e-7);}
 const invalid=structuredClone(lm);invalid.variants[0].rows.at(-1).requiredLabor+=1;
 assert.throws(()=>core.developmentChainAllocation(matrix,invalid,R.solve));
 const zero={...lp,labor:{...labor,cap:0}};
 const zm={...lm,variants:[{id:"uniform",params:zero,rows:D.calculate(matrix,zero)}]};
 assert.ok(core.developmentChainAllocation(matrix,zm,R.solve).results.every(x=>x.allocated<=1e-6&&x.resourceDiagnostics.labor.atLimit&&x.resourceDiagnostics.labor.remaining===0));
 console.log("Chain allocation: proportional baseline, resource constraints, primal/dual and import availability checks passed");
}

{
 const plan={base:{year:2025},years:5,variants:[{id:"target",params:{growth:4}}]};
 const review={variants:[{id:"target",checks:[{domain:"macro",state:"within"},{domain:"macro",state:"constraint"}]}]};
 const alt={fixedResources:{state:"calculated",alternative:{within:true,params:{growth:3}}}};
 const io={fixedResources:{state:"calculated",alternative:{growth:2,io:{within:true}}}};
 const rf={coverageComplete:true,productScreen:{state:"calculated",scenarios:[{revenueGrowth:3,state:"conditional",alternative:{growth:.5,within:true,minimumDemandFraction:1,regional:[{within:true}],product:{within:true}}},{revenueGrowth:5,state:"conditional",alternative:{growth:.7,within:true,minimumDemandFraction:1,regional:[{within:true}],product:{within:true}}}]}};
 const r=core.developmentDecisions(plan,review,alt,io,rf);
 assert.equal(r.bestGrowth,.7);assert.deepEqual(r.preferred,["product-5"]);
 assert.deepEqual(r.frontier.rows,[{id:"product-3",growth:.5,revenueGrowth:3},{id:"product-5",growth:.7,revenueGrowth:5}]);
 const equal=structuredClone(rf);equal.productScreen.scenarios[1].alternative.growth=.5;
 const same=core.developmentDecisions(plan,review,alt,io,equal);
 assert.deepEqual(same.frontier.rows,[{id:"product-3",growth:.5,revenueGrowth:3}]);
 assert.deepEqual(same.frontier.dominated,["product-5"]);
 assert.equal(same.frontier.financingEstablished,false);
 assert.equal(core.developmentDecisions(plan,review,alt,io,{...rf,coverageComplete:false}).frontier.rows.length,0);
 const packet=core.developmentDecisionEvidence({decisions:r,fingerprint:"a".repeat(64),source:{sha256:"b".repeat(64)}});
 assert.equal(packet.cards.length,5);
 assert.throws(()=>core.developmentDecisionEvidence({decisions:{...r,frontier:{...r.frontier,dominated:["product-3"]}},fingerprint:"a".repeat(64),source:{sha256:"b".repeat(64)}}));
 assert.equal(r.rows[0].checks[0].state,"constraint");
 assert.ok(r.rows.every(x=>x.financingEstablished===false&&x.integratedFeasibilityEstablished===false));
 assert.equal(core.developmentDecisions(plan,review,alt,io,{...rf,coverageComplete:false}).selection,"not_established");
 assert.equal(core.developmentDecisions(plan,review,alt,io,{}).bestGrowth,null);
 console.log("Decision register: comparable alternatives, unknown coverage and no false financing claims checked");
}

{
 const plan={base:{year:2025},years:5,variants:[{id:"target",params:{growth:4}}]};
 const d=core.developmentDecisions(plan,{variants:[]},{},{},{});
 const report={decisions:d,fingerprint:"a".repeat(64),source:{sha256:"b".repeat(64)}};
 const packet=core.developmentDecisionEvidence(report);
 assert.equal(packet.kind,"development-decisions");assert.equal(packet.cards.length,5);
 assert.ok(packet.cards[0].description.includes("не установлен"));
 assert.ok(packet.cards.every(x=>x.description.length<=800&&x.limit.length<=300));
 assert.throws(()=>core.developmentDecisionEvidence({...report,decisions:{...d,preferred:["requested"],bestGrowth:4}}));
 assert.throws(()=>core.developmentDecisionEvidence({...report,decisions:{...d,rows:[{...d.rows[0],financingEstablished:true}]}}));
 console.log("Decision AI packet: bounded cards, recomputed choice, no false funding claims");
}

{
 const plan={base:{year:2025},years:5,variants:[{id:"target",params:{growth:4}}]};
 const d=core.developmentDecisions(plan,{variants:[]},{},{},{});
 const report={decisions:d,investmentSensitivity:{state:"calculated"},chainAllocation:{state:"calculated"}};
 const routes=core.developmentDecisionActions(report);
 assert.deepEqual(routes.map(x=>x.id),["investment","chains","research"]);
 assert.ok(routes.every(x=>x.section.startsWith("dev-plan-")));
 console.log("Decision routes: missing models are directed to research instead of fabricated results");
}

{
 const base={year:2025,gdp:1000,employment:100},params={years:5,growth:4,productivity:4,laborGrowth:1,capitalRatio:3,depreciation:5,budget:20};
 const v={id:"target",params},plan={base,years:5,variants:[v]};
 const alt=core.developmentAlternatives(plan,model.calculate);
 const decisions=core.developmentDecisions(plan,{variants:[]},alt,{},{});
 const report={...plan,decisions,alternatives:alt,fingerprint:"a".repeat(64)};
 const before=JSON.stringify(report),r=core.developmentDecisionRecheck(report,null,model.calculate,null);
 assert.equal(r.state,"calculated");assert.equal(r.adopted,false);assert.equal(r.originalTarget,4);assert.ok(r.rows.every(x=>x.reproduced&&x.otherChecksRecomputed===false));
 assert.equal(JSON.stringify(report),before);assert.ok(core.developmentDecisionActions(report).some(x=>x.id==="recheck"));
 assert.throws(()=>core.developmentDecisionRecheck(report,null,()=>[],null));
}

{
 const matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[10000,10000],effects:[[100000,0],[0,100000]]};
 const plan={years:3,variants:[{id:"target",title:"Целевой",params:{growth:4}}]};
 const budget={unit:"млрд руб.",scope:"Федеральный бюджет РФ",rows:[{year:2024,values:{revenue:100,expenditure:110,balance:-10},source:"https://example.org/budget"}]};
 const entry=data=>({data,sha256:"a".repeat(64)}),D=require("./dynamic-plan.js");
 const quick=core.developmentQuickChecks(plan,2024,entry(matrix),entry(budget),D.calculate);
 assert.equal(quick.sector.state,"calculated");assert.equal(quick.fiscal.state,"calculated");
 assert.deepEqual(quick.sector.variants,core.developmentSectorStress(matrix,plan,D.calculate).variants);
 assert.deepEqual(quick.fiscal.variants,core.developmentFiscal(budget,plan,2024).variants);
 assert.equal(quick.fiscal.source.sha256,"a".repeat(64));
 const bad=core.developmentQuickChecks(plan,2024,{data:matrix,sha256:"bad"},entry(budget),D.calculate);
 assert.equal(bad.sector.state,"unavailable");assert.equal(bad.fiscal.state,"calculated");
 const partial=core.developmentQuickChecks(plan,2024,entry(matrix),entry({...budget,rows:[]}),D.calculate);
 assert.equal(partial.sector.state,"calculated");assert.equal(partial.fiscal.state,"unavailable");
 const noModule=core.developmentQuickChecks(plan,2024,entry(matrix),entry(budget),null);
 assert.equal(noModule.sector.state,"unavailable");assert.equal(noModule.fiscal.state,"calculated");
 console.log("Independent quick checks and partial archive failure isolation passed");
}

{
 const T=require("./territorial-plan.js"),M=require("./regional-manufacturing.js"),S=require("./regional-disparities.js");
 const plan={years:1,variants:[{id:"target",title:"Целевой",params:{growth:10}}]},entry=data=>({data,sha256:"b".repeat(64)});
 const row=(region,value,id)=>({region,value,group:"total",year:2024,level:region==="Российская Федерация"?"Страна":"Регион",okato:region,oktmo:region,edition:"2025",version:"v1",row:id});
 const regional={groups:[{id:"total",title:"Обработка",section:"C"}],rows:[row("Российская Федерация",1000,1),row("Московская область",200,2)]};
 const cap={capacity:[{code:"a",title:"A",year:2024,group:"test",source:"official",coverage:"same product",utilization_pct:95}]};
 const physical={schema:1,rows:[{id:"x",title:"X",year:2024,origin:"corporate",verification:"document_rechecked",value:100,scope:"company",unit:"тыс. тонн",source:"https://example.org/report",checked:"2025-01-01"}]};
 const inputs={"capital-data.json":entry(cap),"economic-ai-physical.json":entry(physical),"regional-manufacturing.json":entry(regional)};
 const tools={atlas:M,sample:S.sample,territorial:T},r=core.developmentCoverageChecks(plan,2024,inputs,tools);
 assert.equal(r.capacity.state,"calculated");assert.equal(r.capacity.products[0].scenarios[0].capacityBinding,true);
 assert.equal(r.enterprises.rows.length,1);assert.equal(r.regional.state,"calculated");
 assert.equal(r.regional.datasets[0].groups[0].coverage,20);assert.equal(r.regional.datasets[1].state,"unavailable");
 assert.deepEqual(r.regional.datasets[0].groups,core.developmentRegional(regional,plan,2024,M,S.sample,T).groups);
 const bad=core.developmentCoverageChecks(plan,2024,{...inputs,"capital-data.json":{data:cap,sha256:"bad"}},tools);
 assert.equal(bad.capacity.state,"unavailable");assert.equal(bad.regional.state,"calculated");assert.equal(bad.enterprises.state,"calculated");
 console.log("Territorial, capacity and corporate checks: independent availability and evidence coverage");
}

{
 const R=require("./reproduction-plan.js"),base={year:2024,gdp:1000,employment:100};
 const params={years:2,growth:10,productivity:1,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20};
 const rows=R.calculate(base,params),plan={base,years:2,variants:[{id:"target",title:"Целевой",params,summary:core.summary(rows)}]};
 const diagnostic=core.developmentChatDiagnostics(plan,{},R.calculate);
 assert.equal(diagnostic.reference,"target");
 assert.equal(diagnostic.jointFeasibility,"not_established");
 assert.equal(diagnostic.checks.length,8);
 assert.equal(diagnostic.checks.find(x=>x.domain==="enterprises").state,"unknown");
 assert.equal(diagnostic.checks.find(x=>x.domain==="macro").state,"constraint");
 assert.equal(diagnostic.alternatives.fixedTarget.state,"calculated");
 assert.equal(diagnostic.alternatives.fixedTarget.alternative.params.growth,10);
 assert.ok(diagnostic.alternatives.fixedResources.alternative.params.growth<=10);
 assert.equal(core.developmentChatDiagnostics(plan,{},()=>{throw Error("bad")}).alternatives,null);
 console.log("Chat diagnostics preserve goal, distinguish unknown evidence and isolate alternatives failure");
}

{
 const R=require("./reproduction-plan.js"),base={year:2024,gdp:1000,employment:100},params={years:2,growth:10,productivity:1,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20};
 const plan={base,years:2,variants:[{id:"target",title:"Целевой",params,summary:core.summary(R.calculate(base,params))}]};
 const checks={},d=core.developmentChatDiagnostics(plan,checks,R.calculate),hash="a".repeat(64),href="scenario.html?dev-plan=example#development-planner";
 const p=core.developmentChatEvidence(plan,checks,d,hash,hash,href);
 assert.equal(p.cards.length,5);assert.equal(p.kind,"development-chat");
 assert.ok(p.cards.every((x,i)=>x.id==="knowledge-"+(i+1)&&x.href===href&&x.description.length<=800&&x.limit.length<=300));
 assert.ok(p.cards[2].description.includes("не установлено"));assert.ok(p.cards[3].limit.includes("Исходная цель не изменена"));
 const C=require("./global-economic-assistant.js"),ready=C.serverKnowledgePlan("Объясни расчёт по карточкам, не выдумывай данные, ссылайся на ID.",p.cards,[],false,true);
 assert.equal(ready.sources.length,5);
 assert.throws(()=>core.developmentChatEvidence(plan,checks,d,"bad",hash,href));
 assert.throws(()=>core.developmentChatEvidence(plan,checks,d,hash,hash,"https://example.org/"));
 assert.throws(()=>core.developmentChatEvidence(plan,checks,{...d,reference:"other"},hash,hash,href));
}

{
 const R=require("./reproduction-plan.js"),base={year:2024,gdp:1000,employment:100},params={years:2,growth:10,productivity:1,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20};
 const plan={base,years:2,variants:[{id:"target",title:"Целевой",params,summary:core.summary(R.calculate(base,params))}]};
 const diagnostic=core.developmentChatDiagnostics(plan,{},R.calculate),tasks=core.developmentResearchTasks(diagnostic);
 assert.ok(tasks.length>=2&&tasks.length<=8);
 assert.equal(tasks[0].priority,1);
 assert.ok(tasks.some(x=>x.id==="enterprises"&&x.state==="unknown"));
 assert.equal(new Set(tasks.map(x=>x.id)).size,tasks.length);
 assert.ok(tasks.every(x=>x.query.length<=240&&!x.query.includes("http")));
 const within={...diagnostic,checks:diagnostic.checks.map(x=>({...x,state:"within"}))};
 assert.deepEqual(core.developmentResearchTasks(within),[]);
 assert.throws(()=>core.developmentResearchTasks({...diagnostic,checks:diagnostic.checks.slice(1)}));
 console.log("Research queue maps validated diagnostics to bounded public archive queries");
}

{
 const history=Array.from({length:31},(_,i)=>({year:1995+i,gdp:1000*1.03**i,employment:100*1.005**i}));
 const plan=core.developmentPlan(history,{endYear:null,years:5,target:6},2025,model.calculate);
 const result=core.developmentHorizonValidation(history,plan,model.calculate);
 assert.equal(result.state,"calculated");assert.equal(result.adopted,false);
 assert.deepEqual(result.metrics.map(r=>r.years),[1,3,5]);
 for(const m of result.metrics){assert.equal(m.count,result.origins.length);assert.ok(m.centralMAPE<1e-8);assert.ok(m.flatMAPE>0);}
 assert.ok(result.origins.every(o=>o.origin+5<=2025&&o.results.length===3));
 assert.deepEqual(core.developmentHorizonValidation([...history,{year:2026,gdp:1e15,employment:100}],plan,model.calculate),result);
 assert.equal(core.developmentHorizonValidation(history.slice(-12),plan,model.calculate).state,"unavailable");
 assert.equal(core.developmentHorizonValidation([...history,history[0]],plan,model.calculate).state,"unavailable");
 assert.equal(plan.variants.find(v=>v.id==="target").params.growth,6);
 const missing=core.developmentHorizonValidation(history.filter(x=>x.year!==2018),plan,model.calculate);
 if(missing.state==="calculated")assert.ok(missing.origins.every(o=>2018<o.origin-10||2018>o.origin+5));
 console.log("Multi-horizon evaluation: same origins, no future leakage, baseline comparison and unchanged user target");
}

{
 const history=Array.from({length:31},(_,i)=>({year:1995+i,gdp:1000*1.03**i,employment:100*1.005**i}));
 const plan=core.developmentPlan(history,{endYear:null,years:5,target:6},2025,model.calculate);
 const validation=core.developmentHorizonValidation(history,plan,model.calculate);
 const r=core.developmentHorizonTournament(history,plan,validation,model.calculate);
 assert.equal(r.state,"calculated");assert.equal(r.selectedWindow,10);assert.equal(r.accepted,false);assert.equal(r.adopted,false);
 assert.ok(Math.max(...r.training)+5<Math.min(...r.holdout));
 assert.equal(r.experimental,null);assert.equal(plan.variants.find(x=>x.id==="target").params.growth,6);
 assert.deepEqual(core.developmentHorizonTournament([...history,{year:2026,gdp:1e15,employment:100}],plan,validation,model.calculate),r);
 assert.equal(core.developmentHorizonTournament(history,plan,{...validation,origins:validation.origins.slice(-7)},model.calculate).state,"unavailable");
 const changed=history.map(x=>x.year>=2022?{...x,gdp:x.gdp*1.2}:x);
 const v2=core.developmentHorizonValidation(changed,plan,model.calculate);
 const r2=core.developmentHorizonTournament(changed,plan,v2,model.calculate);
 assert.equal(r2.state,"calculated");assert.deepEqual(r2.metrics.map(x=>x.trainMAPE),r.metrics.map(x=>x.trainMAPE));assert.equal(r2.selectedWindow,r.selectedWindow);
 console.log("Multi-horizon tournament: embargo, tie retention and holdout isolation");
}

{
 const D=require("./dynamic-plan.js"),matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[50000,1000],effects:[[300000,10000],[10000,5000]]};
 const plan={base:{year:2024},years:4,variants:[{id:"target",params:{growth:5}}]};
 const resources={state:"calculated",initial:{params:{years:4,spare:5,investment:20,capitalRatio:3,depreciation:5,importLimit:5,allocation:"maximin",growth:[5,5]}}};
 const r=core.developmentDemandLink(plan,matrix,resources,D.calculate);
 assert.equal(r.state,"calculated");assert.equal(r.empiricallyCalibrated,false);assert.equal(r.jointFeasibility,"not_established");
 assert.equal(r.cases.length,3);assert.equal(r.cases[1].demandGrowth,5);
 assert.ok(r.cases.every(x=>x.state==="calculated"&&x.periods.length===4&&x.periods.every(y=>y.realized<=y.target+1e-8)));
 assert.ok(r.cases[0].terminal.target<r.cases[1].terminal.target&&r.cases[1].terminal.target<r.cases[2].terminal.target);
 assert.ok(r.cases.every(x=>x.terminal.macroYear===2028&&x.terminal.gdpIndex===r.cases[1].terminal.gdpIndex));
 assert.equal(plan.variants[0].params.growth,5);
 const high=core.developmentDemandLink({...plan,variants:[{id:"target",params:{growth:20}}]},matrix,resources,D.calculate);
 assert.equal(high.cases[2].state,"outside_model");
 const neg=core.developmentDemandLink({...plan,variants:[{id:"target",params:{growth:-1}}]},matrix,resources,D.calculate);
 assert.equal(neg.state,"unavailable");assert.equal(core.developmentDemandLink(plan,matrix,resources,()=>[]).state,"unavailable");
 console.log("GDP-demand link sensitivity: explicit assumptions, common target, bounds and annual balance");
}

{
 const R=require("./reproduction-plan.js"),D=require("./dynamic-plan.js"),base={year:2024,gdp:1000e9,employment:100e6},params={years:3,growth:10,productivity:0,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20};
 const rows=R.calculate(base,params),plan={base,years:3,variants:[{id:"target",title:"Целевой",params,rows,summary:core.summary(rows)}]};
 const matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[50000,1000],effects:[[300000,10000],[10000,5000]]};
 const sector={state:"calculated",...core.developmentSectorStress(matrix,plan,D.calculate)};
 const fiscal={state:"calculated",...core.developmentFiscal({unit:"млрд руб.",scope:"Федеральный бюджет РФ",rows:[{year:2023,values:{revenue:100,expenditure:95,balance:5},source:"https://example.org"}]},plan,2024)};
 const c=core.developmentResourceCalendar(plan,sector,fiscal);
 assert.equal(c.jointFeasibility,"not_established");assert.equal(c.periods.length,3);assert.equal(c.periods[0].macroYear,2025);assert.equal(c.periods[0].fiscalYear,2024);
 assert.equal(c.domains.find(x=>x.id==="investment").firstConstraint,1);assert.equal(c.domains.find(x=>x.id==="fiscal").firstConstraint,1);
 assert.equal(c.periods[0].checks[0].value,rows[0].gap/1e9);
 const partial=core.developmentResourceCalendar(plan,{},fiscal);
 assert.equal(partial.periods[0].checks.find(x=>x.id==="sector").state,"unknown");
 const broken=structuredClone(plan);broken.variants[0].rows[0].gap=0;
 const invalid=core.developmentResourceCalendar(broken,sector,fiscal);
 assert.equal(invalid.periods[0].checks[0].state,"unknown");assert.equal(invalid.periods[0].checks[1].state,"unknown");
 assert.equal(invalid.periods[0].checks[3].state,"constraint");
 console.log("Resource calendar: period identity, arithmetic validation, missing data and independent domains");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[50000,1000],effects:[[300000,10000],[10000,5000]]};
 const plan={years:4,variants:[{id:"target",params:{growth:5}}]},resources={state:"calculated",initial:{params:{years:4,spare:5,investment:20,capitalRatio:3,depreciation:5,importLimit:5,allocation:"maximin",growth:[5,5]}}};
 const mix=core.developmentSectorMix(plan,matrix,resources,D.calculate),r=core.developmentAnnualAllocation(matrix,mix,R.solve);
 assert.equal(r.state,"calculated");assert.equal(r.periods.length,4);assert.equal(r.jointFeasibility,"not_established");
 for(const p of r.periods){
  assert.ok(p.protected>=p.proportional-1e-6&&p.unrestricted>=p.protected-1e-6);
  assert.ok(p.protectedImports<=5+1e-6&&p.unrestrictedImports<=5+1e-6);
  assert.ok(p.sectors.every(x=>x.protected>=x.proportional-1e-6&&x.protected<=x.target+1e-6&&x.protectedOutput<=x.capacity+1e-6));
 }
 assert.ok(r.totals.protectedGain>0);
 assert.equal(core.developmentAnnualAllocation(matrix,{},R.solve).state,"unavailable");
 assert.throws(()=>core.developmentAnnualAllocation(matrix,mix,()=>({x:[1e9,1e9]})));
 const broken=structuredClone(mix);broken.variants.find(x=>x.id==="uniform").rows[0].groups[0].required+=100;
 assert.throws(()=>core.developmentAnnualAllocation(matrix,broken,R.solve));
 const labor={cap:2,productivity:5,intensity:[1,2]},lp={...resources.initial.params,labor};
 const lm={state:"calculated",variants:[{id:"uniform",params:lp,rows:D.calculate(matrix,lp)}]};
 const constrained=core.developmentAnnualAllocation(matrix,lm,R.solve);
 assert.equal(constrained.laborConstrained,true);
 assert.ok(constrained.periods.every(p=>p.unrestrictedLabor<=2+1e-6&&p.protectedLabor<=2+1e-6&&p.laborLimit===2));
 assert.ok(constrained.periods.every(p=>p.unrestricted>=p.protected-1e-6&&p.protected>=p.proportional-1e-6));
 const badLabor=structuredClone(lm);badLabor.variants[0].rows[0].requiredLabor+=1;
 assert.throws(()=>core.developmentAnnualAllocation(matrix,badLabor,R.solve));
 const zeroLabor={...lp,labor:{...labor,cap:0}};
 const zeroMix={state:"calculated",variants:[{id:"uniform",params:zeroLabor,rows:D.calculate(matrix,zeroLabor)}]};
 assert.ok(core.developmentAnnualAllocation(matrix,zeroMix,R.solve).periods.every(p=>p.unrestricted<=1e-6&&p.protected<=1e-6));
 assert.equal(r.laborConstrained,false);
 console.log("Annual allocation: protected proportional floors, resource bounds, dual checks and fixed calendar");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A"],output:[100000],demand:[100000],imports:[0],effects:[[100000]]};
 const p={years:3,spare:0,investment:10,capitalRatio:1,depreciation:50,importLimit:0,allocation:"maximin",growth:[20]};
 const mix={state:"calculated",variants:[{id:"uniform",params:p,rows:D.calculate(matrix,p)}]};
 const r=core.developmentJointInvestment(matrix,mix,R.solve);
 assert.equal(r.state,"calculated");assert.equal(r.periods.length,3);
 assert.ok(Math.abs(r.periods[0].realized)<1e-6);
 assert.ok(Math.abs(r.periods[1].realized-10)<1e-6);
 assert.ok(Math.abs(r.periods[2].realized-15)<1e-6);
 assert.ok(Math.abs(r.total-25)<1e-6);
 assert.equal(r.periods[2].investment,0);
 assert.ok(r.total>=r.baseline-1e-6&&r.dualGap<1e-6);
 const zero={...p,investment:0};
 const z=core.developmentJointInvestment(matrix,{state:"calculated",variants:[{id:"uniform",params:zero,rows:D.calculate(matrix,zero)}]},R.solve);
 assert.equal(z.total,0);
 const labor={...p,labor:{cap:3,productivity:0,intensity:[1]}};
 const l=core.developmentJointInvestment(matrix,{state:"calculated",variants:[{id:"uniform",params:labor,rows:D.calculate(matrix,labor)}]},R.solve);
 assert.ok(Math.abs(l.total-6)<1e-6);
 assert.ok(l.periods.every(x=>x.laborUsed<=3+1e-6));
 assert.equal(core.developmentJointInvestment(matrix,{},R.solve).state,"unavailable");
 assert.throws(()=>core.developmentJointInvestment(matrix,mix,()=>({x:[100]})));
 console.log("Joint investment: analytic optimum, commissioning lag, depreciation, labor and zero budget");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[100000,100000],effects:[[100000,0],[0,100000]]};
 const p={years:1,spare:100,investment:0,capitalRatio:1,depreciation:0,importLimit:10,allocation:"maximin",growth:[10,10]};
 const mix={state:"calculated",variants:[{id:"uniform",params:p,rows:D.calculate(matrix,p)}]};
 const run=(mode,weights,minima)=>core.developmentJointInvestment(matrix,mix,R.solve,{mode,weights,minima});
 const fair=run("minimum",[1,1],[100,100]);
 assert.ok(Math.abs(fair.minimumAttainment-0.5)<1e-6);
 assert.ok(fair.sectors.every(x=>Math.abs(x.realized-5)<1e-6&&Math.abs(x.minimumShortfall-5)<1e-6));
 assert.equal(fair.minimaMet,false);
 const asym=run("minimum",[1,1],[100,50]);
 assert.ok(Math.abs(asym.minimumAttainment-2/3)<1e-6);
 const covered=run("minimum",[1,1],[50,50]);assert.equal(covered.minimaMet,true);
 const priority=run("priority",[3,1],[100,100]);
 assert.ok(Math.abs(priority.sectors[0].realized-10)<1e-6&&priority.sectors[1].realized<1e-6);
 assert.equal(priority.minimaMet,false);
 const balanced=run("balanced",[3,1],[100,100]);
 assert.ok(balanced.objectiveValue>=0.5*(priority.weightedDemand/40+priority.minimumAttainment)-1e-6);
 assert.ok(balanced.objectiveValue>=0.5*(fair.weightedDemand/40+fair.minimumAttainment)-1e-6);
 assert.ok(balanced.periods.every(x=>x.imports<=10+1e-6));
 assert.throws(()=>run("minimum",[1,1],[0,0]));
 assert.throws(()=>run("priority",[0,0],[100,100]));
 assert.throws(()=>run("balanced",[11,1],[100,100]));
 console.log("Investment priorities: analytical maximin, weighted demand, mixed objective and impossible thresholds");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A"],output:[100000],demand:[100000],imports:[0],effects:[[100000]]};
 const p={years:3,spare:20,investment:100,capitalRatio:1,depreciation:50,importLimit:0,allocation:"maximin",growth:[10]};
 const make=p=>({state:"calculated",variants:[{id:"uniform",params:p,rows:D.calculate(matrix,p)}]});
 const first=core.developmentJointInvestment(matrix,make(p),R.solve),r=core.developmentJointInvestment(matrix,make(p),R.solve,null,true),e=r.efficiency;
 assert.equal(r.state,"calculated");assert.equal(e.state,"calculated");
 assert.ok(Math.abs(r.total-64.1)<1e-4&&Math.abs(first.total-r.total)<1e-4);
 assert.ok(Math.abs(e.minimumInvestment-13.6)<1e-4);
 assert.ok(e.minimumInvestment<=e.initialInvestment+1e-6&&e.certificateGap<1e-4&&e.objectiveLoss<1.1e-7);
 assert.ok(Math.abs(r.investment-e.minimumInvestment)<1e-6);
 assert.ok(r.periods.every(a=>a.investment<=100+1e-6));
 const m=core.developmentJointInvestment(matrix,make(p),R.solve,{mode:"minimum",weights:[1],minima:[100]},true);
 assert.ok(m.minimaMet&&Math.abs(m.investment-13.6)<1e-4);
 const zero=core.developmentJointInvestment(matrix,make({...p,investment:0}),R.solve,null,true);
 assert.equal(zero.investment,0);assert.equal(zero.efficiency.minimumInvestment,0);
 console.log("Investment efficiency: analytical least cost, preserved objective, maximin and zero budget");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A"],output:[100000],demand:[100000],imports:[0],effects:[[100000]]};
 const p={years:3,spare:0,investment:10,capitalRatio:1,depreciation:0,importLimit:0,allocation:"maximin",growth:[10]};
 const make=p=>({state:"calculated",variants:[{id:"uniform",params:p,rows:D.calculate(matrix,p)}]});
 const run=(p,criteria)=>core.developmentInvestmentFrontier(matrix,make(p),R.solve,D.calculate,criteria);
 const r=run(p,{volume:20,minimum:20});
 assert.equal(r.state,"calculated");assert.equal(r.rows.length,5);
 assert.ok(Math.abs(r.totalTarget-64.1)<1e-6);
 assert.deepEqual(r.rows.map(x=>x.budget),[0,2.5,5,7.5,10]);
 for(const a of r.rows){
  assert.ok(Math.abs(a.volume.total-3*a.budget)<1e-6);
  assert.ok(Math.abs(a.minimum.total-a.volume.total)<1e-6);
  assert.ok(a.volume.investment<=2*a.budget+1e-6);
 }
 assert.equal(r.selected.budget,5);assert.deepEqual(r.selected.modes,["volume","minimum"]);
 assert.equal(run(p,{volume:100,minimum:100}).selected,null);
 const zero=run({...p,investment:0},{volume:0,minimum:0});assert.equal(zero.rows.length,1);assert.equal(zero.selected.budget,0);
 assert.throws(()=>run(p,{volume:101,minimum:20}));
 assert.equal(core.developmentInvestmentFrontier(matrix,{},R.solve,D.calculate).state,"unavailable");
 const changed=(m,p)=>{const a=D.calculate(m,p);a[0].groups[0].demand+=1;return a;};
 assert.throws(()=>core.developmentInvestmentFrontier(matrix,make(p),R.solve,changed));
 console.log("Investment frontier: analytical budget grid, two objectives, threshold selection and invariant targets");
}

{
 const plan={state:"calculated",investment:160,periods:[{period:1,investment:100},{period:2,investment:60},{period:3,investment:0}]};
 const a={own:20,public:10,credit:70,service:60,rate:10,term:2};
 const r=core.developmentInvestmentFinance(plan,a);
 assert.equal(r.state,"calculated");assert.equal(r.within,true);assert.equal(r.financingEstablished,false);
 assert.equal(r.totals.own,40);assert.equal(r.totals.publicFunding,20);assert.equal(r.totals.credit,100);
 assert.equal(r.totals.principal,100);assert.equal(r.totals.interest,15);
 assert.equal(r.rows[0].closing,70);assert.equal(r.rows[1].service,42);assert.equal(r.rows[2].service,56.5);
 assert.equal(r.debtAtHorizon,15);assert.equal(r.rows.at(-1).closing,0);
 const limited=core.developmentInvestmentFinance(plan,{...a,credit:10,service:0});
 assert.equal(limited.within,false);assert.equal(limited.totals.unfunded,80);assert.ok(limited.totals.serviceGap>0);
 const zero=core.developmentInvestmentFinance(plan,{...a,own:100,public:0,credit:0,service:0,rate:0});
 assert.equal(zero.within,true);assert.equal(zero.totals.service,0);
 assert.equal(core.developmentInvestmentFinance({},a).state,"unavailable");
 assert.throws(()=>core.developmentInvestmentFinance(plan,{...a,term:0}));
 assert.throws(()=>core.developmentInvestmentFinance({...plan,investment:159},a));
 console.log("Investment finance: sources, overlapping amortization, interest, gaps and tail repayment");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A","B"],output:[100000,100000],demand:[100000,100000],imports:[100000,100000],effects:[[100000,0],[0,200000]]};
 const p={years:2,spare:10,investment:100,capitalRatio:1,depreciation:0,importLimit:20,allocation:"maximin",growth:[10,10]};
 const mix={state:"calculated",variants:[{id:"uniform",params:p,rows:D.calculate(matrix,p)}]};
 const r=core.developmentJointInvestment(matrix,mix,R.solve,null,true);
 assert.equal(r.state,"calculated");
 assert.ok(Math.abs(r.total-35)<1e-4);
 assert.ok(Math.abs(r.investment-5)<1e-4);
 assert.ok(r.efficiency.certificateGap<1e-4);
 const raw=R.solve([[1,1],[1,0]],[2,1],[1,1],{returnBasis:true});
 assert.equal(raw.optimalBasis.indices.length,2);
 assert.equal(raw.optimalBasis.rows.length,2);
 assert.ok(raw.optimalBasis.rows.every(a=>a.length===5));
 assert.equal(R.solve([[1]],[1],[1]).optimalBasis,undefined);
 console.log("Stable investment reoptimization: alternate optima and optimal basis dimensions");
}

{
 const hash="b".repeat(64),cell=(region,cls,total,matched,paired,income,expense)=>({region,class:cls,sme_total:total,matched,paired_money:paired,income_observations:paired,expense_observations:paired,paired_income_sum:income,paired_expense_sum:expense});
 const entry={sha256:hash,data:{schema:1,status:"diagnostic",paired_sums_version:1,financial_year:2024,sme_edition:"2026-01-10",eligible_regions:2,counts:{included:5},reported:[cell("77","10",3,2,1,"10000","7000"),cell("50","10",4,2,2,"30000","20000"),cell("50","missing_or_other_version",2,1,0,null,null)]}};
 const r=core.developmentEnterpriseFinance(entry);
 assert.equal(r.state,"calculated");assert.equal(r.total.total,9);assert.equal(r.total.matched,5);assert.equal(r.total.paired,3);
 assert.equal(r.total.incomeCents,"40000");assert.equal(r.total.expenseCents,"27000");assert.equal(r.total.balanceCents,"13000");assert.equal(r.total.expenseShare,67.5);
 assert.equal(r.rows.find(x=>x.code==="missing_or_other_version").balanceCents,null);
 assert.equal(r.financingEstablished,false);assert.equal(r.productMappingEstablished,false);
 assert.equal(core.developmentEnterpriseFinance({}).state,"unavailable");
 const bad=structuredClone(entry);bad.data.reported[0].paired_money=3;assert.throws(()=>core.developmentEnterpriseFinance(bad));
 const duplicate=structuredClone(entry);duplicate.data.reported.push(duplicate.data.reported[0]);assert.throws(()=>core.developmentEnterpriseFinance(duplicate));
 console.log("Enterprise finance evidence: exact paired sums, coverage, missing cells and classification limits");
}

{
 const D=require("./dynamic-plan.js"),R=require("./resource-plan.js"),matrix={names:["A"],output:[100000],demand:[100000],imports:[0],effects:[[100000]]};
 const p={years:3,spare:0,investment:10,capitalRatio:1,depreciation:0,importLimit:0,allocation:"maximin",growth:[10]};
 const mix={state:"calculated",variants:[{id:"uniform",params:p,rows:D.calculate(matrix,p)}]};
 const a={own:0,public:0,credit:10,service:5,rate:0,term:1};
 const run=f=>core.developmentJointInvestment(matrix,mix,R.solve,null,false,f);
 const r=run(a);assert.equal(r.state,"calculated");assert.ok(r.financial.within);
 assert.ok(Math.abs(r.total-15)<1e-5);assert.ok(Math.abs(r.investment-10)<1e-5);
 assert.ok(Math.abs(run({...a,rate:25}).total-12)<1e-5);
 assert.ok(Math.abs(run({...a,own:2,public:1,service:2}).total-15)<1e-5);
 const zero=run({...a,service:0});assert.equal(zero.total,0);assert.equal(zero.investment,0);
 const tail=run({...a,term:3});assert.ok(tail.financial.within);assert.equal(tail.financial.rows.at(-1).closing,0);
 assert.ok(tail.financial.rows.some(x=>x.afterHorizon&&x.service>0));
 assert.equal(r.financingEstablished,false);
 assert.throws(()=>run({...a,term:0}));
 console.log("Integrated financing: optimal demand with credit limits, interest, zero service and repayment tail");
}

{
 const hash="a".repeat(64),record=(reg,profit,priorProfit)=>({registration_number:reg,source:"https://www.cbr.ru/banking_sector/credit/coinfo/f807/1904/?dt=202604&regnum="+reg,sha256:hash,current:{profit,interest_income:"100",interest_expense:"60",net_interest:"40"},prior:{profit:priorProfit,interest_income:"90",interest_expense:"50",net_interest:"40"}});
 const entry={sha256:hash,data:{schema:1,period:"2026-Q1",prior_period:"2025-Q1",cohort:["1","2","3"],rows:[record("1","20","10"),record("2","-5",null),record("4","999","100")]}};
 const r=core.developmentBankEvidence(entry);
 assert.equal(r.state,"calculated");assert.equal(r.matched,2);assert.equal(r.cohort,3);assert.equal(r.totalReported,3);assert.equal(r.lossMaking,1);
 assert.deepEqual(r.totals[0],{key:"profit",paired:1,current:"20",previous:"10",delta:"10"});
 assert.equal(r.totals[1].current,"200");assert.equal(r.totals[1].paired,2);assert.equal(r.financingEstablished,false);
 assert.equal(core.developmentBankEvidence({}).state,"unavailable");
 assert.throws(()=>core.developmentBankEvidence({...entry,data:{...entry.data,prior_period:"2025-Q2"}}));
 assert.throws(()=>core.developmentBankEvidence({...entry,data:{...entry.data,rows:[...entry.data.rows,entry.data.rows[0]]}}));
 const bad=structuredClone(entry);bad.data.rows[0].current.net_interest="41";assert.throws(()=>core.developmentBankEvidence(bad));
 console.log("Bank evidence: same-bank pairs, missingness, source scope and reconciliation");
}

{
 const R=require("./resource-plan.js"),matrix={names:["A","B"],demand:[1000,1000],imports:[1000,0],effects:[[1000,0],[0,1000]]};
 const mix={state:"calculated",variants:[{id:"uniform",params:{importLimit:10},rows:[{year:1,groups:[{name:"A",demand:10,available:10},{name:"B",demand:10,available:40}]}]}]};
 const p={consumer:0,supplier:1,disrupted:1,importCut:100,capacityCut:50,share:100,factor:1};
 const run=x=>core.developmentSupplySubstitution(matrix,mix,R.solve,{...p,...x});
 const r=run({});assert.equal(r.state,"calculated");assert.equal(r.base.realized,20);assert.equal(r.shock.realized,10);assert.equal(r.recovery.realized,20);
 assert.equal(r.recovery.substituted,10);assert.equal(r.recovery.netImports,0);assert.equal(r.recovery.sectors[1].output,20);assert.equal(r.gain,10);
 assert.equal(run({share:50}).recovery.realized,10);
 const limited=run({factor:2});assert.ok(Math.abs(limited.recovery.realized-15)<1e-6);
 const noShock=run({importCut:0,capacityCut:0,share:0});assert.equal(noShock.lost,0);assert.equal(noShock.gain,0);
 assert.equal(r.technologyVerified,false);assert.throws(()=>run({supplier:2}));assert.throws(()=>run({factor:0}));
 console.log("Supply substitution: import shock, domestic capacity, partial substitution and analytical gain");
}

{
 const R=require("./resource-plan.js"),matrix={names:["A","B"],output:[10000,10000],demand:[1000,1000],imports:[1000,0],effects:[[1000,0],[0,1000]],flows:[[100,30],[300,70]]};
 const mix={state:"calculated",variants:[{id:"uniform",params:{importLimit:10},rows:[{year:1,groups:[{name:"A",demand:10,available:10},{name:"B",demand:10,available:40}]}]}]};
 const p={consumer:0,disrupted:1,importCut:100,capacityCut:50,share:100,factor:1};
 const r=core.developmentSupplyNetwork(matrix,mix,R.solve,p);
 assert.equal(r.state,"calculated");assert.equal(r.edges.length,4);assert.equal(r.incoming[0].supplier,1);assert.equal(r.incoming[0].purchaseShare,.75);
 assert.equal(r.outages[0].name,"A");assert.equal(r.outages[0].lost,5);assert.equal(r.outages[1].lost,0);
 assert.equal(r.alternatives[0].name,"B");assert.equal(r.alternatives[0].gain,10);assert.ok(Math.abs(r.alternatives[1].gain-5)<1e-6);
 assert.equal(r.technologyVerified,false);assert.equal(r.enterpriseNetworkEstablished,false);
 assert.throws(()=>core.developmentSupplyNetwork({...matrix,flows:[[1,-1],[0,1]]},mix,R.solve,p));
 console.log("Supply network: directional shares, single outages and hypothetical replacement ranking");
}

{
 const R=require("./resource-plan.js"),regional={state:"calculated",datasets:[{source:{name:"regional-manufacturing.json",sha256:"a".repeat(64)},groups:[{id:"total",title:"Industry",state:"calculated",year:2023,national:5000,total:3000,variants:[{id:"target",state:"calculated",regions:[{key:"a",region:"A",base:2000},{key:"b",region:"B",base:1000}]}]}]}]};
 const p={group:"total",disrupted:"a",growth:10,cap:20,cut:75,route:30};
 const run=x=>core.developmentRegionalLogistics(regional,R.solve,{...p,...x});
 const r=run({});assert.equal(r.state,"calculated");assert.equal(r.totalTarget,300);assert.equal(r.sampleCoverage,.6);
 assert.equal(r.base.delivered,300);assert.equal(r.local.delivered,200);assert.ok(Math.abs(r.network.delivered-260)<1e-6);assert.ok(Math.abs(r.recovered-60)<1e-6);
 assert.equal(r.network.flows.length,1);assert.equal(r.network.flows[0].from,"b");assert.equal(r.network.flows[0].to,"a");
 assert.equal(run({route:0}).recovered,0);assert.ok(Math.abs(run({route:100}).network.delivered-300)<1e-6);
 assert.equal(run({growth:0}).network.delivered,0);assert.equal(r.transportNetworkEstablished,false);
 assert.throws(()=>run({disrupted:"x"}));assert.throws(()=>run({cut:101}));
 console.log("Regional logistics: local priority, directional route limits, verified recovery and no extrapolation");
}

{
 const T=require("./territorial-plan.js"),regional={state:"calculated",datasets:[{source:{name:"regional-manufacturing.json",sha256:"a".repeat(64)},groups:[{id:"total",title:"Industry",state:"calculated",year:2023,national:5000,total:3000,variants:[{id:"target",state:"calculated",regions:[{key:"a",region:"A",base:2000},{key:"b",region:"B",base:800},{key:"c",region:"C",base:200}]}]}]}]};
 const p={group:"total",growth:6,cap:20,cut:50},run=x=>core.developmentRegionalResilience(regional,{...p,...x},T.allocate);
 const r=run({});assert.equal(r.state,"calculated");assert.equal(r.achieved,300);assert.equal(r.coverage,.6);
 assert.ok(Math.abs(r.resilient.peak-130)<1e-6);assert.ok(Math.abs(r.resilient.worstRemaining-235)<1e-6);
 assert.equal(r.concentrated.peak,300);assert.ok(Math.abs(r.balanced.peak-200)<1e-6);
 assert.ok(Math.abs(r.resilient.rows[2].increment-40)<1e-6);assert.ok(Math.abs(r.peakLowerBound-130)<1e-6);
 const short=run({growth:100});assert.equal(short.achieved,600);assert.equal(short.shortfall,4400);
 const zero=run({cap:0});assert.equal(zero.achieved,0);assert.equal(zero.resilient.concentration,null);
 assert.equal(r.capacityVerified,false);assert.throws(()=>run({cut:101}));
 console.log("Regional resilience: certified peak allocation, concentration, worst-case loss and capacity limits");
}

{
 const bases=Array.from({length:36},(_,i)=>({year:1990+i,gdp:100*1.04**i})),plan={base:{year:2025}};
 const r=core.developmentAdaptiveForecast(bases,plan);
 assert.equal(r.state,"calculated");assert.equal(r.adopted,false);
 for(const x of r.results){
  assert.equal(x.state,"calculated");assert.ok(x.count>=5);
  assert.ok(x.metrics.median10<1e-8);assert.ok(x.metrics.adaptive<x.metrics.equal);assert.ok(x.metrics.adaptive>x.metrics.median10);
  assert.ok(Math.abs(x.current.weights.reduce((s,v)=>s+v,0)-1)<1e-10);
  assert.equal(x.current.outcomeYear,2025+x.years);
  for(const e of [...x.evaluated,x.current])assert.ok(e.training.every(t=>t.outcomeYear<=e.origin&&t.origin<t.outcomeYear));
 }
 const changed=bases.map(r=>r.year===2025?{...r,gdp:r.gdp*1.5}:r),b=core.developmentAdaptiveForecast(changed,plan);
 for(let i=0;i<r.results.length;i++)for(const e of r.results[i].evaluated.filter(x=>x.origin<2025)){
  const q=b.results[i].evaluated.find(x=>x.origin===e.origin);assert.deepEqual(q.weights,e.weights);assert.equal(q.adaptive,e.adaptive);
 }
 assert.deepEqual(core.developmentAdaptiveForecast([...bases,{year:2026,gdp:1}],plan),r);
 assert.equal(core.developmentAdaptiveForecast(bases.slice(-6),plan).state,"unavailable");
 assert.equal(core.developmentAdaptiveForecast([...bases,bases[0]],plan).state,"unavailable");
 console.log("Adaptive forecasts: matured outcomes, future perturbation isolation, baseline metrics and normalized weights");
}

{
 const plan={base:{year:2025}},stable=Array.from({length:36},(_,i)=>({year:1990+i,gdp:100*1.04**i})),shift=stable.map((r,i)=>i<=32?r:{...r,gdp:stable[32].gdp*.92**(i-32)});
 const run=b=>core.developmentForecastHealth(b,plan,core.developmentAdaptiveForecast(b,plan));
 const a=run(stable),b=run(shift);
 assert.equal(a.state,"calculated");assert.equal(a.regime.signal,"no_signal");assert.equal(a.adopted,false);
 assert.equal(b.regime.signal,"downshift");assert.ok(Math.abs(b.regime.delta+12)<1e-8);assert.equal(b.reviewRequired,true);
 const one=b.metrics.find(x=>x.years===1);assert.equal(one.state,"calculated");assert.equal(one.current.degraded,true);
 for(const h of b.metrics.filter(x=>x.state==="calculated"))for(const m of h.monitoring){
  assert.ok(m.earlierOutcomes.every(y=>y<m.recentOutcomes[0]));
  assert.ok(m.recentOutcomes.every(y=>y<=m.asOf));
 }
 const changed=shift.map(r=>r.year===2025?{...r,gdp:r.gdp*1.2}:r),c=run(changed);
 assert.deepEqual(b.regimes.filter(r=>r.origin<2025),c.regimes.filter(r=>r.origin<2025));
 for(const h of b.metrics.filter(x=>x.state==="calculated"))assert.deepEqual(h.monitoring.filter(r=>r.asOf<2025),c.metrics.find(x=>x.years===h.years).monitoring.filter(r=>r.asOf<2025));
 assert.deepEqual(run([...shift,{year:2026,gdp:1}]),b);
 const broken=core.developmentAdaptiveForecast(stable,plan);broken.results[0].evaluated[0].adaptiveError+=1;
 assert.throws(()=>core.developmentForecastHealth(stable,plan,broken));
 assert.equal(run(stable.slice(-6)).state,"unavailable");
 console.log("Forecast health: regime shift, degradation, matured outcomes and future isolation");
}

{
 const hash="a".repeat(64),report={kind:"historical_calibrated_development_scenarios",fingerprint:hash,source:{sha256:hash},jointInvestment:{state:"calculated",total:120,investment:25},sectorMix:{state:"calculated"},regional:{state:"unavailable"},bankEvidence:{state:"calculated",period:"2026-Q1",matched:100,cohort:200,lossMaking:5}};
 const route=q=>core.developmentToolRoute(q,report);
 const r=route("Инвестиции и кредит");
 assert.equal(r.state,"routed");assert.deepEqual(r.tools.map(x=>[x.id,x.state]),[["investment","calculated"],["finance","requires_input"]]);
 assert.equal(r.packet.cards.length,2);assert.equal(r.packet.kind,"development-tool-route");
 assert.equal(r.packet.fingerprint,hash);assert.ok(r.packet.cards[0].description.includes("120"));
 assert.equal(route("Поставки").tools[0].state,"requires_input");
 assert.equal(route("Логистика").tools[0].state,"unavailable");
 assert.equal(route("Банки").tools[0].state,"calculated");
 assert.equal(route("Привет").state,"unmatched");assert.equal(route("Привет").packet,null);
 const broad=route("Прогноз инвестиции кредит поставки регионы банки предприятия сценарий");assert.equal(broad.tools.length,5);assert.equal(broad.omitted,3);
 assert.throws(()=>core.developmentToolRoute("кредит",{}));assert.throws(()=>route(""));assert.throws(()=>route("а".repeat(301)));
 report.financeConstrainedPlan={state:"calculated",total:100,investment:20,financial:{within:true}};
 assert.equal(route("Кредит").tools[0].state,"calculated");
 delete report.financeConstrainedPlan;assert.equal(route("Кредит").tools[0].state,"requires_input");
 console.log("Scenario tool routing: multiple themes, explicit inputs, current evidence and unavailable results");
}

{
 const hash="a".repeat(64),report={kind:"historical_calibrated_development_scenarios",fingerprint:hash,source:{sha256:hash},jointInvestment:{state:"calculated",total:120,investment:25},sectorMix:{state:"calculated"},regional:{state:"calculated"}},calls=[];
 const handlers={
  finance:{read:()=>[{label:"credit",value:"10"}],run:()=>{calls.push("finance");report.financeConstrainedPlan={state:"calculated",total:100,investment:20,financial:{within:true}};}},
  supply:{read:()=>[{label:"share",value:"50"}],run:()=>{calls.push("supply");throw Error("failed");}},
  regional:{read:()=>{throw Error("missing");},run:()=>calls.push("regional")}
 };
 const q="Инвестиции кредит поставки регионы",run=approved=>core.developmentTaskBatch(q,report,approved,handlers);
 const initial=run([]);assert.equal(initial.state,"partial");assert.equal(initial.reused,1);assert.deepEqual(calls,[]);
 assert.equal(initial.steps.find(x=>x.id==="finance").state,"requires_input");
 const b=run(["finance","supply","regional"]);assert.deepEqual(calls,["finance","supply"]);assert.equal(b.completed,1);assert.equal(b.reused,1);
 assert.deepEqual(b.steps.map(x=>x.state),["reused","completed","failed","requires_input"]);
 assert.deepEqual(b.steps[1].assumptions,[{label:"credit",value:"10"}]);assert.equal(b.jointFeasibility,"not_established");
 assert.equal(run([]).reused,2);assert.throws(()=>run(["investment"]));assert.throws(()=>run(["finance","finance"]));
 assert.equal(core.developmentTaskBatch("Привет",report,[],handlers).state,"unmatched");
 console.log("Task batch: explicit approvals, independent failures, reuse and assumption snapshots");
}

{
 const a="a".repeat(64),b="b".repeat(64),c="c".repeat(64),m={data_fingerprint:a,files:{"compare.json":{sha256:b},"economic-ai-agents.json":{sha256:c},"normalized-observations.json":{sha256:b},"sectors.json":{sha256:b}}};
 const checks=[["macro","Инвестиции","constraint"],["macro","Трудовые ресурсы","within"],["sector","Спрос","constraint"],["capacity","Мощности","within"],["regional","Регионы","within"],["fiscal","Бюджет","within"],["programmes","Программы","unknown"],["enterprises","Предприятия","unknown"]].map(([domain,label,state])=>({domain,label,state}));
 const report={fingerprint:a,source:{name:"compare.json",sha256:b},variants:[{id:"target"}],review:{variants:[{id:"target",checks,jointFeasibility:"not_established"}]}};
 const entry={sha256:c,data:{schema:1,built:"2026-01-01",agents:[{id:"planning",state:"attention"},{id:"discovery",state:"ok"}],research_queue:{schema:1,tasks:[{owner:"planning",state:"blocked",blockers:["quality"]}]}}};
 const publication={schema:1,fingerprint:a,researchQueue:{schema:1,fingerprint:a,agentSha256:c,tasks:[{id:"scenario-sector"}]},researchExecution:{schema:1,fingerprint:a,sources:[{name:"normalized-observations.json",state:"verified",sha256:b}],rows:[{id:"scenario-sector",state:"evidence_found",sources:["normalized-observations.json"],taskResolved:false,findings:[{title:"Reference",kind:"reference_observation",source:"https://example.org/data",dataset:"normalized-observations.json",year:2025},{title:"Unsafe",kind:"document_candidate",source:"javascript:alert(1)",dataset:"normalized-observations.json"}]}]}};
 const run=(e=entry,p=publication)=>core.developmentAgentBridge(report,m,e,p),r=run();
 assert.equal(r.counts.tasks,4);assert.equal(r.counts.withHints,1);assert.equal(r.agentSource.sha256,c);
 const s=r.rows.find(x=>x.id==="sector");assert.equal(s.queueState,"blocked");assert.deepEqual(s.blockers,["quality"]);assert.equal(s.inputs[0].state,"registered");assert.equal(s.hints.length,1);
 assert.equal(r.rows.find(x=>x.id==="investment").inputs[0].state,"used_in_report");
 assert.ok(r.rows.every(x=>!x.taskResolved&&!x.planningEligible&&x.hints.every(h=>!h.planningEligible)));
 assert.equal(run(null).agentSource,null);assert.equal(run(null).counts.withHints,0);
 assert.equal(run(entry,{...publication,fingerprint:b}).counts.withHints,0);
 const stale=structuredClone(publication);stale.researchExecution.sources[0].sha256=c;assert.equal(run(entry,stale).counts.withHints,0);
 assert.throws(()=>core.developmentAgentBridge({...report,fingerprint:b},m,entry,publication));
 console.log("Agent bridge: current scenario gaps, verified agent states, candidate-only hints and stale hash rejection");
}

{
 const R=require("./reproduction-plan.js"),a="a".repeat(64),b="b".repeat(64),c="c".repeat(64),m={built:"2026-12-01",data_fingerprint:a,files:{"compare.json":{sha256:b},"economic-ai-discovery.json":{sha256:c}}};
 const series=(unit,values)=>({unit,values}),data={
  "NY.GDP.MKTP.KD":series("долл. США в ценах 2015 года",{2021:100,2022:104,2023:108,2024:112}),
  "SL.TLF.TOTL.IN":series("человек",{2021:10,2022:10,2023:10,2024:10,2025:10}),
  "SL.UEM.TOTL.ZS":series("% рабочей силы",{2021:5,2022:5,2023:5,2024:5,2025:5}),
  "NE.GDI.FTOT.ZS":series("% ВВП",{2021:20,2022:20,2023:20,2024:20})
 };
 const base={sha256:b,data},candidate={sha256:c,data:{schema:1,rows:{"NY.GDP.MKTP.KD":{title:"GDP (constant 2015 US$)",status:"ok",url:"https://api.worldbank.org/v2/country/RUS/indicator/NY.GDP.MKTP.KD?format=json&per_page=200",definition:"Constant 2015 US dollars",values:{2021:100,2022:104,2023:108,2024:112,2025:116,2026:120}}}}};
 const params={years:6,growth:3,productivity:2,laborGrowth:0,capitalRatio:3,depreciation:5,budget:20},initial=R.baselines(data).at(-1),plan={base:initial,years:6,variants:[{id:"central",params,summary:core.summary(R.calculate(initial,params))}]};
 const run=e=>core.developmentAdmission(base,e,m,plan,R.baselines,R.calculate),r=run(candidate);
 assert.equal(r.admittedObservations,1);assert.deepEqual(r.rows[0].added,["2025"]);assert.equal(r.rows[0].planningEligible,true);
 assert.equal(r.experiment.baseYear,2025);assert.equal(r.experiment.params.years,5);assert.equal(r.experiment.summary.year,2030);assert.equal(r.experiment.adopted,false);
 assert.equal(r.adopted,false);assert.equal(data["NY.GDP.MKTP.KD"].values[2025],undefined);
 const changed=structuredClone(candidate);changed.data.rows["NY.GDP.MKTP.KD"].values[2022]=999;assert.equal(run(changed).rows[0].state,"conflict");assert.equal(run(changed).experiment,null);
 const short=structuredClone(candidate);delete short.data.rows["NY.GDP.MKTP.KD"].values[2021];delete short.data.rows["NY.GDP.MKTP.KD"].values[2022];assert.equal(run(short).rows[0].state,"insufficient_overlap");
 const wrong=structuredClone(candidate);wrong.data.rows["NY.GDP.MKTP.KD"].title="GDP (current US$)";assert.equal(run(wrong).rows[0].state,"metadata_mismatch");
 assert.equal(run({...candidate,sha256:b}).rows[0].state,"source_unavailable");assert.equal(run(null).admittedObservations,0);
 console.log("Experimental admission: exact definitions, overlap, conflicts, closed-year cutoff and isolated scenario");
}

{
 const hash="a".repeat(64),sha="b".repeat(64),nextHash="c".repeat(64),m={data_fingerprint:hash,built:"2026-12-01",files:Object.fromEntries(["compare.json","economic-ai-agents.json","economic-ai-discovery.json"].map(n=>[n,{sha256:sha}]))};
 const base={schema:core.developmentSchema,fingerprint:hash,request:{target:4},source:{name:"compare.json",sha256:sha},base:{year:2025,gdp:1000},years:4,variants:[{id:"target",params:{growth:4},summary:{year:2029,gdp:1200,gap:100,laborGap:10}}]};
 const codes=["NY.GDP.MKTP.KD","SL.TLF.TOTL.IN","SL.UEM.TOTL.ZS","NE.GDI.FTOT.ZS"],report={...base,agentBridge:{state:"calculated",fingerprint:hash,agentSource:{name:"economic-ai-agents.json",sha256:sha},rows:[{id:"sector",state:"constraint",agentState:"attention",queueState:"blocked",hints:[]}]},admission:{state:"calculated",fingerprint:hash,candidateSource:{name:"economic-ai-discovery.json",sha256:sha},rows:codes.map(code=>({code,state:"no_candidate",added:[]}))},forecastHealth:{state:"calculated",baseYear:2025,signals:[{id:"growth_shift",direction:"downshift"}]}};
 const old=core.developmentRevisionSnapshot(base,m),a=core.developmentRevisionSnapshot(report,m),w=core.developmentRevisionAppend(null,old),w2=core.developmentRevisionAppend(w,a);
 assert.equal(w2.versions.length,2);assert.equal(core.developmentRevisionAppend(w2,a),w2);
 assert.equal(core.developmentResearchRevisionNeedsRefresh(undefined,m),true);assert.equal(core.developmentResearchRevisionNeedsRefresh(a.research,m),false);
 assert.equal(core.developmentResearchRevisionCompare(old.research,a.research).state,"not_comparable");
 const newer=structuredClone(report);newer.agentBridge.rows=[{id:"labor",state:"unknown",agentState:"waiting",queueState:"needs_data",hints:[{}]}];newer.admission.rows[0].state="experimental_extension";newer.admission.rows[0].added=["2025"];newer.forecastHealth.signals=[{id:"forecast_review",years:3}];
 const m2={...m,files:{...m.files,"economic-ai-agents.json":{sha256:nextHash}}};newer.agentBridge.agentSource.sha256=nextHash;
 assert.equal(core.developmentResearchRevisionNeedsRefresh(a.research,m2),true);
 const b=core.developmentRevisionSnapshot(newer,m2),d=core.developmentResearchRevisionCompare(a.research,b.research);
 assert.deepEqual(d.changedSources,["economic-ai-agents.json"]);assert.deepEqual(d.newTasks,["labor"]);assert.deepEqual(d.noLongerFlagged,["sector"]);assert.equal(d.admittedDelta,1);assert.deepEqual(d.newSignals,["forecast-3"]);
 assert.equal(core.developmentRevisionAppend(w2,b).versions.length,3);
 const missing=core.developmentResearchRevision({...base,agentBridge:{state:"unavailable"}},m);
 assert.equal(core.developmentResearchRevisionCompare(a.research,missing).noLongerFlagged,null);
 assert.equal(core.developmentResearchRevisionNeedsRefresh(missing,m),true);
 assert.throws(()=>core.developmentRevisionAppend(w2,{...a,research:{...a.research,signals:["invented"]}}));
 console.log("Research memory: backwards compatibility, changed sources, incomplete comparisons and bounded snapshots");
}


{
 const sha="a".repeat(64),fingerprint="b".repeat(64),built="2026-12-01T10:00:00Z";
 const manifest={built,data_fingerprint:fingerprint,files:{"compare.json":{sha256:sha}}};
 const inputs=core.developmentRevisionInputs(manifest).hashes;
 const request={endYear:2030,years:null,target:null},href="scenario.html?dev-plan=test#development-planner";
 const v={built,fingerprint,modelSchema:core.developmentSchema,baseYear:2025,endYear:2030,growth:2,gdp:2e12,investmentGap:1e9,laborGap:1e6,inputs,verified:["compare.json"],autonomy:{adopted:false,jointFeasibility:"not_established",forecast:{state:"calculated",rows:[{years:1,count:5,estimate:2.1e12,mape:{adaptive:2}}]}}};
 const receipt={schema:1,built,fingerprint,cases:[{endYear:2030,target:null,state:"calculated",current:v},{endYear:2035,target:4,state:"unavailable",current:null}]};
 const run=(r=request,d=receipt,m=manifest)=>core.developmentPublishedAnswer(r,d,m,href);
 assert.ok(run().answer.includes("Повторный расчёт не запускался"));
 assert.ok(run().answer.includes("MAPE"));assert.equal(run().sources[0].id,"development-plan");
 assert.equal(run({...request,target:4}),null);assert.equal(run({...request,endYear:2035,target:4}),null);assert.equal(run({...request,years:5}),null);
 assert.equal(run(request,{...receipt,built:"2026-11-30"}),null);
 const stale=structuredClone(receipt);stale.cases[0].current.inputs["compare.json"]="c".repeat(64);assert.equal(run(request,stale),null);
 const adopted=structuredClone(receipt);adopted.cases[0].current.autonomy.adopted=true;assert.equal(run(request,adopted),null);
 const old=structuredClone(receipt);old.cases[0].current.modelSchema--;assert.equal(run(request,old),null);
 console.log("Published scenario reuse: exact request, matching inputs and version, unavailable and adopted rejection");
}


{
 const hash="a".repeat(64);
 const checks=[
  {domain:"macro",label:"Инвестиции",state:"within",detail:{gap:0}},
  {domain:"macro",label:"Трудовые ресурсы",state:"constraint",detail:{gap:2500000}},
  {domain:"sector",label:"Межотраслевой спрос",state:"constraint",detail:{minimumFraction:0.6}},
  {domain:"capacity",label:"Продуктовые мощности",state:"constraint",detail:{observed:4,products:[{code:"x"}]}},
  ...["regional","fiscal","programmes","enterprises"].map(domain=>({domain,state:"unknown"}))
 ];
 const review={id:"target",checks,jointFeasibility:"not_established"};
 const report={kind:"historical_calibrated_development_scenarios",fingerprint:hash,source:{sha256:hash},variants:[{id:"central"},{id:"target"}],review:{variants:[{id:"central",checks:[],jointFeasibility:"not_established"},review]}};
 const route=q=>core.developmentToolRoute(q,report);
 assert.equal(route("Кадровый дефицит").tools[0].id,"labor");
 assert.ok(route("Занятость").tools[0].description.includes("2.5"));
 assert.ok(route("Межотраслевой баланс").tools[0].description.includes("60%"));
 assert.ok(route("Загрузка мощностей").tools[0].description.includes("Проверено продуктов: 4"));
 const bottlenecks=route("Узкие места").tools[0];
 assert.equal(bottlenecks.id,"bottlenecks");
 assert.ok(bottlenecks.description.includes("разрывов: 3"));
 assert.ok(bottlenecks.description.includes("проверок: 4"));
 checks[1].state="unknown";assert.equal(route("Занятость").tools[0].state,"unavailable");
 report.review.variants.push(review);assert.equal(route("Межотраслевой баланс").tools[0].state,"unavailable");
 console.log("Diagnostic routing: target selection, labor, sector, capacity, gaps and missing or ambiguous evidence");
}


{
 const A=require('./automatic-scenario-screen.js'),m={names:['A','B'],output:[100000,100000],demand:[100000,100000],imports:[10000,10000],effects:[[100000,0],[0,100000]]};
 const planning={schema:1,rows:[{id:'one',diagnostic:'Тест 1',year:2025,priority:'investigate'},{id:'two',diagnostic:'Тест 2',year:2025,priority:'investigate'},{id:'three',diagnostic:'Тест 3',year:2025,priority:'monitor'}]};
 const ready={model:'capital',state:'prepare_assumptions',blockers:[],arithmetic:'reproduced'},blocked={model:'capital',state:'verify_inputs',blockers:['inputs'],arithmetic:'unavailable'};
 const coord={schema:1,rows:[{id:'one',year:2025,routes:[ready]},{id:'two',year:2025,routes:[blocked]},{id:'three',year:2025,routes:[]}]};
 const r=A.screen(m,planning,coord,'2026-12-02T09:00:00Z',{});
 assert.equal(r.rows.length,5);assert.equal(r.rows.flatMap(x=>x.variants).length,15);
 assert.deepEqual(r.tasks.map(t=>t.state),['related_experiment','verify_first']);
 assert.ok(r.rows[0].variants.every(v=>v.deltaPP===0&&v.deltaDemand===0));
 for(const row of r.rows)for(const v of row.variants){assert.equal(v.periods.length,5);assert.ok(v.periods.every(p=>p.imports<=row.params.importLimit+1e-6&&p.investment<=row.params.investment+1e-6));}
 assert.throws(()=>A.researchLinks(planning,{...coord,rows:coord.rows.slice(1)}));
 assert.equal(A.researchLinks(planning,{...coord,rows:[{...coord.rows[0],routes:[{model:'price'}]},...coord.rows.slice(1)]})[0].state,'outside_screen');
 assert.throws(()=>A.screen({...m,output:[0,0]},planning,coord,'2026-12-02T09:00:00Z',{}));
 console.log('Automatic scenario experiments: bounded cases, resource checks, baseline differences and task eligibility');
}


{
 const R=require("./resource-plan.js"),matrix={names:["A","B"],demand:[1000,1000],imports:[0,0],effects:[[1000,1000],[0,1000]],flows:[[10,20],[0,10]]};
 const mix={state:"calculated",variants:[{id:"uniform",params:{importLimit:10},rows:[{year:1,groups:[{name:"A",demand:10,available:20},{name:"B",demand:10,available:10}]}]}]};
 const r=core.developmentSupplyCriticality(matrix,mix,R.solve,{cut:50,importCut:0});
 assert.equal(r.state,"calculated");assert.equal(r.base.total,20);assert.equal(r.combined.total,10);
 assert.equal(r.rows[0].name,"A");assert.equal(r.rows[0].isolatedLoss,10);
 assert.equal(r.rows[0].restorationGain,5);assert.equal(r.rows[1].isolatedLoss,5);assert.equal(r.rows[1].restorationGain,0);
 assert.deepEqual(r.restorationOrder,[0,1]);assert.deepEqual(r.rows[0].directCustomers,[{name:"B",share:1}]);
 assert.equal(r.enterpriseLinksEstablished,false);
 assert.throws(()=>core.developmentSupplyCriticality(matrix,mix,R.solve,{cut:0,importCut:0}));
 const full=core.developmentSupplyCriticality(matrix,mix,R.solve,{cut:100,importCut:0});assert.equal(full.combined.total,0);
 const laborMix=structuredClone(mix);laborMix.variants[0].params.labor={cap:4,productivity:0,intensity:[1,1]};
 const constrained=core.developmentSupplyCriticality(matrix,laborMix,R.solve,{cut:50,importCut:0});
 assert.equal(constrained.laborLimit,4);assert.ok(constrained.base.laborUsed<=4+1e-6);
 assert.ok(constrained.rows.every(x=>x.single.laborUsed<=4+1e-6&&x.restore.laborUsed<=4+1e-6));
 laborMix.variants[0].params.labor.cap=0;
 const zero=core.developmentSupplyCriticality(matrix,laborMix,R.solve,{cut:50,importCut:0});
 assert.equal(zero.base.total,0);assert.ok(zero.rows.every(x=>x.restorationGain===0));
 console.log("Supply criticality: exhaustive disruption and restoration, direct flow exposure, labor and zero capacity");
}


// Synthetic 19-sector diagonal balance: demand and import ceilings are independently checkable.
{
 const E=require("./model-executor.js"),n=19,fill=v=>Array(n).fill(v);
 const m={names:Array.from({length:n},(_,i)=>"S"+i),output:fill(100000),demand:fill(100000),imports:fill(50000),effects:Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?100000:0))};
 const p={budget:100,importLimit:15,spare:10,maxDemand:20},run=q=>E.run("resource",m,{...p,...q}),r=run({});
 assert.ok(Math.abs(r.result.direct-30)<1e-6);
 assert.ok(Math.abs(r.result.imports-15)<1e-6);
 assert.ok(Math.abs(r.result.gross-30)<1e-6);
 assert.ok(r.result.gap<1e-6);
 assert.equal(r.rows.length,n);
 assert.ok(Math.abs(run({budget:5}).result.direct-5)<1e-6);
 assert.equal(run({spare:0}).result.direct,0);
 assert.equal(run({maxDemand:0}).result.direct,0);
 assert.throws(()=>run({importLimit:-1}));
 const hash="a".repeat(64),fingerprint="b".repeat(64),manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash}}},entry={sha256:hash,data:m};
 const saved={schema:1,kind:"executed_model",fingerprint,source:{name:"sectors.json",sha256:hash},...r};
 assert.equal(E.verify(saved,manifest,entry).state,"reproduced");
 const altered=JSON.parse(JSON.stringify(saved));altered.result.direct+=1;
 assert.equal(E.verify(altered,manifest,entry).state,"mismatch");
 console.log("Resource execution: budget, imports, capacity, demand and replay");
}

// Synthetic model handoff: a verified route must refer to the same diagnostic and model passport.
{
 const H=require("./modeling-agent.js");
 const m={id:"balance",title:"Test model",href:"scenario.html",limit:"Conditional",state:"needs_assumptions"};
 const task={id:"test",year:2025,diagnostic:"Test diagnostic",question:"Test question",source_codes:["A","B"],models:["balance"],state:"prepare_assumptions"};
 const route={model:m.id,title:m.title,href:m.href,limit:m.limit,state:"prepare_assumptions",arithmetic:"reproduced",blockers:[]};
 const row={id:task.id,year:task.year,title:task.diagnostic,question:task.question,source_codes:["B","A"],routes:[route]};
 const gate=(r=modelRow,model=m)=>H.gate(task,model,{schema:1,rows:[r]});
 const modelRow=row;
 assert.equal(gate().ready,true);
 for(const r of [{...row,source_codes:["A"]},{...row,source_codes:null},{...row,title:"Other"},{...row,question:"Other"},{...row,year:2024},{...row,routes:[{...route,href:"other.html"}]},{...row,routes:[{...route,limit:"Other"}]},{...row,routes:[{...route,title:"Other"}]}])assert.equal(gate(r).ready,false);
 assert.equal(H.gate(null,m,null).ready,true);
 assert.equal(H.gate({...task,models:null},m,{schema:1,rows:[row]}).ready,false);
 console.log("Model handoff: diagnostic and model identity checks");
}

// Synthetic invalid protocol checks; no official observations are supplied.
{
 const E=require("./model-executor.js"),hash="a".repeat(64),fingerprint="b".repeat(64),manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash}}},entry={sha256:hash,data:null};
 const saved={schema:1,kind:"executed_model",model:"balance",fingerprint,source:{name:"sectors.json",sha256:hash}};
 for(const v of [null,{...saved,kind:"other"},{...saved,model:"unknown"},{...saved,schema:2}])assert.throws(()=>E.verify(v,manifest,entry));
 for(const v of [{...saved,fingerprint:"c".repeat(64)},{...saved,source:{...saved.source,sha256:"c".repeat(64)}},{...saved,source:{...saved.source,name:"price-data.json"}}])assert.equal(E.verify(v,manifest,entry).state,"snapshot_mismatch");
 console.log("Executed model replay: protocol and snapshot checks");
}

// Simultaneous demand shocks: one elimination, exact decomposition by active group.
{
 const L=require("./aggregate-leontief.js");
 const m={names:["A","B","C"],output:[100,100,100],demand:[80,70,100],flows:[[20,10,0],[0,20,10],[0,0,0]]};
 const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10);
 for(const y of [[80,0,0],[80,-16,8],[0,0,0],[0,0,16]]){
  const r=L.multi(m,y),d=L.prepare(m),direct=L.solve(d.B,y);
  r.x.forEach((v,i)=>close(v,direct.x[i]));
  y.forEach((v,j)=>{
   const part=L.solve(d.B,y.map((z,i)=>i===j?z:0));
   r.contributions[j].forEach((z,i)=>close(z,part.x[i]));
   if(v===0)assert.deepEqual(r.contributions[j],[0,0,0]);
  });
  assert.ok(r.residual<1e-10);
 }
 const r=L.multi(m,[80,-16,8]);
 close(r.x[2],8);close(r.x[1],-19);close(r.x[0],97.625);
 assert.throws(()=>L.solve([[1,1],[1,1]],[1,2]));
 assert.throws(()=>L.solve([[1,0],[0,1]],[1]));
 console.log("Batched Leontief elimination: signed shocks, zero columns and independent residual checks");
}

// Synthetic aggregation sensitivity: batch results match independent unit shocks.
{
 const L=require("./aggregate-leontief.js");
 const m={names:["A","B","C"],output:[100,100,100],demand:[80,70,0],flows:[[20,10,0],[0,20,10],[0,0,0]],effects:[[100,15,0],[0,90,0],[0,0,0]]};
 const result=L.aggregationSensitivity(m),d=L.prepare(m);
 assert.equal(result.compared,2);
 for(let j=0;j<2;j++){
  const unit=m.names.map((_,i)=>i===j?1:0),single=L.solve(d.B,unit);
  const detail=m.effects.map(r=>r[j]/m.demand[j]),sum=a=>a.reduce((s,v)=>s+v,0);
  const row=result.rows[j],aggregate=sum(single.x),detailed=sum(detail);
  for(const [key,value] of Object.entries({aggregate,detailed,difference:aggregate-detailed,relativeL1:sum(single.x.map((v,i)=>Math.abs(v-detail[i])))/sum(detail.map(Math.abs)),residual:single.residual}))assert.ok(Math.abs(row[key]-value)<1e-10,key);
 }
 assert.equal(result.rows[2].state,"unavailable");
 assert.equal(result.rows[2].aggregate,null);
 const noDemand=L.aggregationSensitivity({...m,demand:[0,-1,0]});
 assert.equal(noDemand.compared,0);
 assert.ok(noDemand.rows.every(r=>r.state==="unavailable"));
 console.log("Aggregation sensitivity: batched unit shocks match independent reference");
}

// Synthetic fixed-technology experiment: compare the executor with the checked engine.
{
 const E=require("./model-executor.js"),L=require("./aggregate-leontief.js");
 const m={names:["A","B"],output:[100000,100000],demand:[70000,80000],flows:[[20000,10000],[0,20000]]};
 const p={group:1,amount:10,supplier:0,buyer:1,pct:50};
 const r=E.run("technology",m,p),expected=L.technology(m,[0,10000],0,1,50);
 assert.deepEqual(r.result,expected);
 assert.ok(Math.abs(r.result.modified-.15)<1e-12);
 assert.ok(Math.abs(r.result.totalImpact-7031.25)<1e-8);
 assert.equal(E.run("technology",m,{...p,pct:0}).result.totalImpact,0);
 assert.throws(()=>E.run("technology",m,{...p,pct:101}));
 assert.throws(()=>E.run("technology",m,{...p,buyer:2}));
 const hash="a".repeat(64),fingerprint="b".repeat(64),manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash}}},entry={data:m,sha256:hash};
 const report={schema:1,kind:"executed_model",fingerprint,source:{name:"sectors.json",sha256:hash},...r};
 assert.equal(E.verify(report,manifest,entry).state,"reproduced");
 const altered=JSON.parse(JSON.stringify(report));altered.result.totalImpact+=100;
 assert.equal(E.verify(altered,manifest,entry).state,"mismatch");
}

// Synthetic capacity feasibility: demand is scaled, not reallocated.
{
 const E=require("./model-executor.js");
 const m={names:["A","B"],output:[100000,100000],demand:[100000,100000],flows:[[0,0],[0,0]]};
 const p={group:0,amount:20,spare:10,budget:100};
 const r=E.run("capacity",m,p);
 assert.ok(r.result.feasible);
 assert.ok(Math.abs(r.result.alpha-.5)<1e-10);
 assert.ok(Math.abs(r.rows[0][4]-110)<1e-10);
 assert.ok(Math.abs(E.run("capacity",m,{...p,budget:5}).result.alpha-.25)<1e-10);
 assert.equal(E.run("capacity",m,{...p,amount:0}).result.alpha,1);
 const bad=E.run("capacity",{...m,demand:[150000,100000]},p);
 assert.equal(bad.result.feasible,false);
 assert.equal(bad.rows[0][4],"—");
 assert.ok(!bad.summary.some(x=>x[0]==="Допустимая доля запроса, %"));
 assert.throws(()=>E.run("capacity",m,{...p,budget:-1}));
 const hash="a".repeat(64),fingerprint="b".repeat(64),manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash}}},entry={data:m,sha256:hash};
 const report={schema:1,kind:"executed_model",fingerprint,source:{name:"sectors.json",sha256:hash},...r};
 assert.equal(E.verify(report,manifest,entry).state,"reproduced");
}

// Optional teaching examples must cover the existing parameter schema, not become implicit defaults.
{
 const E=require("./model-executor.js"),ids=Object.keys(E.definitions);
 for(const id of ids){
  const example=E.exampleParameters(id),fields=E.definitions[id].fields;
  assert.deepEqual(Object.keys(example).sort(),fields.map(f=>f[0]).sort());
  for(const [k,label,type,lo,hi] of fields){
   if(type==="number")assert.ok(Number.isFinite(example[k])&&example[k]>=lo&&example[k]<=hi,label);
   if(type==="group")assert.equal(example[k],0);
   if(type==="objective")assert.ok(["cumulative","terminal"].includes(example[k]));
  }
  example[fields[0][0]]=null;
  assert.notEqual(E.exampleParameters(id)[fields[0][0]],null);
 }
 assert.throws(()=>E.exampleParameters("unknown"));
}

// Replay previews identify groups using the verified dataset, not guessed labels.
{
 const E=require("./model-executor.js"),names=["Synthetic A","Synthetic B"];
 assert.deepEqual(E.parameterRows("balance",{group:1,amount:10},names),[["Группа","Synthetic B (№ 2)"],["Изменение спроса, млрд ₽",10]]);
 assert.ok(E.parameterRows("capital",E.exampleParameters("capital"),names).some(r=>r[1]==="Суммарный выпуск"));
 assert.throws(()=>E.parameterRows("balance",{group:2,amount:10},names));
 assert.throws(()=>E.parameterRows("balance",{group:0,amount:Infinity},names));
 assert.throws(()=>E.parameterRows("unknown",{},names));
}

 // A revision is a location hint; same-snapshot verification still uses the hashes and arithmetic.
 {
  const E=require("./model-executor.js"),revision="c".repeat(40),hash="a".repeat(64),fingerprint="b".repeat(64);
  const m={names:["Synthetic A","Synthetic B"],output:[100000,100000],demand:[100000,100000],flows:[[0,0],[0,0]]};
  const r=E.run("capacity",m,{group:0,amount:20,spare:10,budget:100});
  const manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash}}},entry={data:m,sha256:hash};
  const old={schema:1,kind:"executed_model",fingerprint,source:{name:"sectors.json",sha256:hash},...r},saved={...old,archive_revision:revision};
  assert.equal(E.archiveHref(revision),"planning-centre.html?snapshot="+revision+"#pc-execute");
  assert.equal(E.archiveHref("https://example.test/"),null);
  assert.equal(E.verify(old,manifest,entry).state,"reproduced");
  assert.equal(E.verify(saved,manifest,entry).state,"reproduced");
  assert.equal(E.verify({...saved,fingerprint:"d".repeat(64)},manifest,entry).state,"snapshot_mismatch");
  assert.throws(()=>E.verify({...saved,archive_revision:"invalid"},manifest,entry));
  assert.ok(E.researchRows(saved).some(row=>row[0].startsWith("Архивная редакция")&&row[1]===revision));
 }

 // Agent research specifications identify an allowed reduced model, never inferred parameters.
 {
  const H=require("./modeling-agent.js"),fingerprint="a".repeat(64),hash="b".repeat(64);
  const manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash},"price-data.json":{sha256:hash}}};
  const spec={schema:1,kind:"model_research_specification",status:"draft_not_executed",model:"balance",fingerprint,source_inputs:[{name:"sectors.json",sha256:hash}],user_assumptions:"10; do not infer"};
  assert.deepEqual(H.executorHandoff(spec,manifest),{model:"balance",fingerprint,source:{name:"sectors.json",sha256:hash}});
  assert.equal(H.executorHandoff({...spec,model:"capital"},manifest).model,"capital");
  assert.equal(H.executorHandoff({...spec,model:"price",source_inputs:[{name:"price-data.json",sha256:hash}]},manifest).model,"price");
  for(const patch of [{model:"feasibility"},{model:"labor"},{model:"forecast"},{model:"price"},{fingerprint:"c".repeat(64)},{source_inputs:[]},{source_inputs:[...spec.source_inputs,...spec.source_inputs]},{status:"executed"},{source_inputs:[{name:"sectors.json",sha256:"c".repeat(64)}]}])assert.equal(H.executorHandoff({...spec,...patch},manifest),null);
 }

 // Synthetic verified scenario comparison; no observations are invented for the site.
 {
  const E=require("./model-executor.js"),fingerprint="a".repeat(64),hash="b".repeat(64);
  const m={names:["Synthetic A","Synthetic B"],output:[100000,100000],demand:[100000,100000],flows:[[0,0],[0,0]]};
  const manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash}}},entry={data:m,sha256:hash};
  const report=p=>({schema:1,kind:"executed_model",fingerprint,source:{name:"sectors.json",sha256:hash},...E.run("balance",m,p)});
  const a=report({group:0,amount:10}),b=report({group:0,amount:20}),c=E.compareExperiments(a,b,manifest,entry);
  assert.deepEqual(c.parameters[1],["Изменение спроса, млрд ₽",10,20]);
  assert.deepEqual(c.summary[0],["Изменение спроса, млрд ₽",10,20,10]);
  assert.equal(E.compareExperiments(b,a,manifest,entry).summary[0][3],-10);
  assert.ok(E.compareExperiments(a,a,manifest,entry).summary.every(row=>row[3]===0));
  const tampered=JSON.parse(JSON.stringify(b));tampered.summary[0][1]+=100;
  assert.throws(()=>E.compareExperiments(a,tampered,manifest,entry));
  assert.throws(()=>E.compareExperiments(a,{...b,fingerprint:"c".repeat(64)},manifest,entry));
  assert.throws(()=>E.compareExperiments(a,{...b,model:"capacity"},manifest,entry));
  assert.ok(E.comparisonRows(c).some(row=>row[0]==="SHA-256"&&row[1]===hash));
  // A tiny tolerated saved-value difference is not used in the comparison.
  const rounding=JSON.parse(JSON.stringify(b));rounding.summary[0][1]+=1e-10;
  assert.deepEqual(E.compareExperiments(a,rounding,manifest,entry),c);
 }

 // Detail rows are aligned by exact group/period and never fill missing observations.
 {
  const E=require("./model-executor.js"),fingerprint="a".repeat(64),hash="b".repeat(64);
  const m={names:["Synthetic A","Synthetic B"],output:[100000,100000],demand:[100000,100000],flows:[[0,0],[0,0]],effects:[[100000,0],[0,100000]]};
  const manifest={data_fingerprint:fingerprint,files:{"sectors.json":{sha256:hash}}},entry={data:m,sha256:hash};
  const report=(model,p)=>({schema:1,kind:"executed_model",fingerprint,source:{name:"sectors.json",sha256:hash},...E.run(model,m,p)});
  const a=report("balance",{group:0,amount:10}),b=report("balance",{group:1,amount:20}),c=E.compareExperiments(a,b,manifest,entry);
  assert.equal(c.detailKey,"Группа");assert.equal(c.details.length,4);
  assert.deepEqual(c.details[0],["Synthetic A","Изменение спроса, млрд ₽",10,0,-10]);
  assert.deepEqual(c.details[2],["Synthetic B","Изменение спроса, млрд ₽",0,20,20]);
  assert.ok(E.comparisonRows(c).some(row=>JSON.stringify(row)===JSON.stringify(c.details[0])));
  const p={years:2,budget:10,ratio:3,depreciation:5,growth:3,objective:"cumulative"};
  const first=report("capital",p),second=report("capital",{...p,objective:"terminal"});
  const criteria=E.compareExperiments(first,second,manifest,entry);
  assert.ok(criteria.note.includes("Разные критерии"));
  assert.ok(criteria.summary.slice(0,3).every(row=>row[3]===null));
  assert.ok(Number.isFinite(criteria.summary[3][3]));
  const extended=report("capital",{...p,years:3}),horizon=E.compareExperiments(first,extended,manifest,entry);
  assert.ok(horizon.note.includes("Разные горизонты"));
  assert.ok(horizon.summary.every(row=>row[3]===null));
  assert.equal(horizon.details.length,9);
  assert.ok(horizon.details.filter(row=>row[0]===3).every(row=>row[2]===null&&row[4]===null));
 }
