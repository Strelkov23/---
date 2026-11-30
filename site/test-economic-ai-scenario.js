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
