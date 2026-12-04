const assert=require('node:assert/strict'),G=require('./global-plan.js'),R=require('./resource-plan.js'),fs=require('node:fs'),path=require('node:path');
const m={names:['A','B'],output:[100000,100000],demand:[100000,100000],imports:[10000,10000],effects:[[100000,0],[0,100000]]};
const p={years:3,spare:0,investment:10,capitalRatio:1,depreciation:0,importLimit:100,allocation:'gap',growth:[5,5]};
const near=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<=t*Math.max(1,Math.abs(b)),a+' != '+b);
const lp=R.solve([[1,-1],[0,1]],[0,2],[1,0],{signed:true,fast:true});near(lp.objective,2);near(lp.dualObjective,2);
assert.throws(()=>R.solve([[1,-1],[0,1]],[0,2],[1,0]));
let r=G.solve(m,p,'cumulative');near(r.score,30);near(r.rows[0].alpha,0);near(r.rows[1].actualDemand,10);near(r.rows[2].actualDemand,20);near(r.rows[2].investment,0);
r=G.solve(m,p,'terminal');near(r.score,20);near(r.upper,r.score);
r=G.solve(m,{...p,years:1},'cumulative');near(r.score,0);assert.equal(r.rows[0].investment,0);
r=G.solve(m,{...p,spare:100,importLimit:0},'cumulative');near(r.score,0);
r=G.solve(m,{...p,spare:100,growth:[0,0]},'terminal');near(r.score,0);assert.ok(r.rows.every(x=>x.alpha===1));
r=G.solve(m,{...p,investment:0},'terminal');near(r.score,0);
r=G.solve(m,{...p,depreciation:100},'terminal');near(r.score,10);
const asym={...m,output:[100000,300000],demand:[100000,200000],effects:[[100000,100000],[0,100000]]};
const laborP={...p,spare:100,labor:{cap:100,productivity:0,intensity:[10,20]}};
const lab=G.solve(m,laborP,'cumulative');near(lab.rows[0].alpha,2/3);near(lab.rows[0].labor,100);assert.ok(lab.rows.every(x=>x.labor<=100+1e-6));
const cases=[[m,laborP,'cumulative'],[m,laborP,'terminal'],[m,p,'cumulative'],[m,p,'terminal'],[asym,{...p,years:5,spare:2,investment:8,depreciation:30,growth:[2,12]},'cumulative'],[asym,{...p,years:5,spare:2,investment:8,depreciation:30,growth:[2,12]},'terminal']];
const real=JSON.parse(fs.readFileSync(path.join(__dirname,'sectors.json'),'utf8'));
assert.equal(real.names.length,19);
const realP={...p,years:5,spare:5,investment:1000,capitalRatio:3,depreciation:5,importLimit:500,growth:real.names.map(()=>3)};
cases.push([real,realP,'cumulative'],[real,realP,'terminal'],[real,{...realP,years:15,growth:real.names.map((_,i)=>1+i%5)},'cumulative'],[real,{...realP,years:15,growth:real.names.map((_,i)=>1+i%5)},'terminal']);
const fixtures=cases.map(([m,p,o])=>{
 const r=G.solve(m,p,o),z=G.problem(m,p,o);
 assert.ok(r.variants.every(v=>v.score<=r.score+r.tolerance));
 near(r.score,r.upper,2e-6);
 for(const row of r.rows){assert.ok(row.investment<=p.investment+1e-4);assert.ok(row.imports<=p.importLimit+1e-4);if(p.labor)assert.ok(row.labor<=p.labor.cap+1e-4);assert.ok(row.groups.every(g=>g.realized<=g.available+1e-4))}
 return {A:z.A,b:z.b,c:z.c,objective:r.primal/z.objectiveScale,scale:z.objectiveScale,mode:o,periods:p.years,groups:m.names.length,score:r.score,iterations:r.iterations};
});
if(process.argv.includes('--reference'))process.stdout.write(JSON.stringify(fixtures));else console.log('Global plan: '+fixtures.length+' checked LPs, including 19 groups / 15 periods; '+fixtures.map(x=>x.iterations).join(', ')+' iterations');

const schedulePlan=G.solve(m,p,'cumulative'),schedule=G.investmentSchedule(schedulePlan);
near(schedule.total,schedulePlan.rows.reduce((s,x)=>s+x.investment,0));
near(schedule.unused,schedulePlan.rows.slice(0,-1).reduce((s,x)=>s+x.unusedInvestment,0));
assert.ok(schedule.groups.every(g=>g.values.at(-1)===0));
assert.equal(schedule.periods.length,3);
assert.equal(schedule.finalUnused,p.investment);
for(const [j,t] of schedule.periods.entries())near(t.invested,schedulePlan.rows[j].investment);

const sensitiv=G.sensitivity(m,p,'cumulative','investment',25,'relative');
assert.equal(sensitiv.rows.length,3);
near(sensitiv.rows[1].score,schedulePlan.score);
assert.ok(sensitiv.rows.every(x=>!x.error));
assert.ok(sensitiv.rows[0].score<=sensitiv.rows[1].score+1e-6);
assert.ok(sensitiv.rows[2].score>=sensitiv.rows[1].score-1e-6);
assert.equal(G.sensitivityCases({...p,investment:0},'investment',25,'relative').filter(x=>x.changed).length,0);
assert.equal(G.sensitivityCases({...p,investment:0},'investment',5,'absolute')[2].value,5);
assert.equal(G.sensitivityCases({...p,spare:100},'spare',25,'relative')[2].clamped,true);
assert.equal(G.sensitivityCases(laborP,'laborCap',10,'absolute')[2].params.labor.cap,110);
assert.throws(()=>G.sensitivityCases(p,'laborCap',10,'absolute'));

const joint=G.jointSensitivity(m,p,'cumulative','investment',25,'importLimit',25,'relative');
assert.equal(joint.rows.length,9);
assert.ok(joint.rows.every(x=>!x.error));
near(joint.rows[4].score,schedulePlan.score);
near(joint.rows[4].delta,0);
assert.ok(joint.rows[8].score>=joint.rows[0].score-1e-6);
assert.throws(()=>G.jointCases(p,'investment',25,'investment',25));
assert.equal(G.jointCases(laborP,'laborCap',10,'investment',2,'absolute')[8].params.labor.cap,110);

const baseCalendar=schedulePlan.rows.map(r=>r.groups.map(g=>g.investment));
const fixedBase=G.fixedSchedule(m,p,'cumulative',baseCalendar);
assert.equal(fixedBase.feasible,true);near(fixedBase.score,schedulePlan.score);
const fixedCut=G.fixedSchedule(m,{...p,investment:0},'cumulative',baseCalendar);
assert.equal(fixedCut.feasible,false);assert.equal(fixedCut.score,null);assert.ok(fixedCut.budgetGap>0);
const fixedMore=G.fixedSchedule(m,{...p,investment:20},'cumulative',baseCalendar);
near(fixedMore.score,schedulePlan.score);
assert.equal(joint.robustness.unique,9);
assert.ok(joint.robustness.fixedInvalid>0);
assert.ok(joint.rows.every(x=>x.regret===null||x.regret>=0));
near(joint.rows[4].regret,0);
assert.equal(G.robustness([{a:1,b:2,score:10,allBinding:['A']},{a:1,b:2,score:10,allBinding:['A']}]).counts[0].count,1);

const kept=G.jointSensitivity(m,p,'cumulative','investment',25,'importLimit',25,'relative',()=>{},baseCalendar);
near(kept.rows[4].fixed.score,schedulePlan.score);
assert.equal(kept.rows[4].fixed.rows.length,p.years);
near(kept.rows[4].fixed.rows.reduce((s,t)=>s+t.demand,0),schedulePlan.score);
assert.ok(kept.rows[4].fixed.rows.every(t=>t.demand<=t.requiredDemand+1e-6&&t.imports<=p.importLimit+1e-6));
assert.throws(()=>G.jointSensitivity(m,p,'cumulative','investment',25,'importLimit',25,'relative',()=>{},baseCalendar.map(row=>row.map(()=>0))));

{
 const g=G.targetGaps(schedulePlan);
 near(g.actual,schedulePlan.score);near(g.target-g.actual,g.gap);
 near(g.groups.reduce((s,x)=>s+x.gap,0),g.gap);
 near(g.periods[0].gap,10);
 near(g.terminal.gap,schedulePlan.rows.at(-1).demand-20);
 assert.equal(g.groups.length,2);
 const zero=G.targetGaps(G.solve(m,{...p,growth:[0,0]},'cumulative'));
 assert.equal(zero.coverage,null);near(zero.gap,0);
 const altered=JSON.parse(JSON.stringify(schedulePlan));altered.rows[0].groups[0].targetDemand+=1;
 assert.throws(()=>G.targetGaps(altered),/Target totals mismatch/);
 const actual=G.targetGaps(G.solve(real,realP,'cumulative'));
 assert.equal(actual.groups.length,19);assert.equal(actual.periods.length,5);
 near(actual.groups.reduce((s,x)=>s+x.actual,0),actual.actual);
 if(!process.argv.includes('--reference'))console.log('Strategic target gaps: group/period reconciliation, zero targets and actual balance passed');
}

// Conditional labor reconciliation on the two accounting axes.
assert.equal(G.laborAccounting(m,p,G.solve(m,p)),null);
const laborAudit=G.laborAccounting(m,laborP,lab);
near(laborAudit.periods[0].target,150);near(laborAudit.periods[0].actual,100);near(laborAudit.periods[0].gap,50);near(laborAudit.periods[0].direct,100);near(laborAudit.periods[0].indirect,0);
const cross={...laborP,productivity:10,labor:{...laborP.labor,productivity:10,cap:1000}};
const crossModel={...asym,demand:[100000,100000]};const cr=G.solve(crossModel,cross),ca=G.laborAccounting(crossModel,cross,cr);
near(ca.periods[0].target,200/1.1);near(ca.periods[0].actual,cr.rows[0].labor);assert.ok(ca.periods[0].indirect>0);
near(ca.actual,ca.direct+ca.indirect);near(ca.actual,ca.producing.reduce((s,g)=>s+g.actual,0));
const zeroLabor={...laborP,growth:[0,0]};assert.equal(G.laborAccounting(m,zeroLabor,G.solve(m,zeroLabor)).coverage,null);
const corrupted=JSON.parse(JSON.stringify(lab));corrupted.rows[0].labor+=1;assert.throws(()=>G.laborAccounting(m,laborP,corrupted));

// Bounded AI evidence: source identity, actual resource binding, unknown inputs.
const metaLabor={fingerprint:'a'.repeat(64),sha256:'b'.repeat(64)};
const laborPacket=G.laborEvidence(m,laborP,lab,metaLabor);
assert.equal(laborPacket.kind,'global-labor');assert.equal(laborPacket.statuses[0].state,'labor_binding');
assert.ok(laborPacket.cards.length>=3&&laborPacket.cards.length<=5);assert.ok(laborPacket.cards.every((c,i)=>c.id==='knowledge-'+(i+1)&&c.description.includes(metaLabor.sha256)&&c.description.length<=800&&c.limit.length<=300));
const otherP={...laborP,spare:0,labor:{...laborP.labor,cap:10000}};assert.equal(G.laborEvidence(m,otherP,G.solve(m,otherP),metaLabor).statuses[0].state,'other_or_joint_constraints');
assert.ok(G.laborEvidence(m,zeroLabor,G.solve(m,zeroLabor),metaLabor).statuses.every(x=>x.state==='fulfilled'));
assert.throws(()=>G.laborEvidence(m,laborP,lab,{...metaLabor,sha256:'invalid'}));assert.throws(()=>G.laborEvidence(m,p,G.solve(m,p),metaLabor));assert.throws(()=>G.laborEvidence(m,laborP,{...lab,upper:lab.score+100},metaLabor));
const assistant=require('./global-economic-assistant.js');const preparedLabor=assistant.serverKnowledgePlan('Объясни расчёт по карточкам.',laborPacket.cards,[],false,true);assert.equal(preparedLabor.sources.length,laborPacket.cards.length);

// Productivity and labor limits share the existing checked horizon optimizer.
assert.equal(G.sensitivityCases(laborP,'laborProductivity',2,'absolute')[2].params.labor.productivity,2);
assert.throws(()=>G.sensitivityCases(laborP,'laborProductivity',2,'relative'));assert.throws(()=>G.sensitivityCases(p,'laborProductivity',2,'absolute'));
assert.equal(G.sensitivityCases({...laborP,labor:{...laborP.labor,productivity:-9}},'laborProductivity',2,'absolute')[0].value,-10);
const laborGrid=G.jointSensitivity(m,laborP,'cumulative','laborCap',10,'laborProductivity',2,'absolute');
assert.ok(laborGrid.rows.every(x=>!x.error));near(laborGrid.rows[4].score,lab.score);assert.ok(laborGrid.rows[8].score>=laborGrid.rows[4].score-1e-6);assert.ok(laborGrid.rows[0].score<=laborGrid.rows[4].score+1e-6);
const laborFrontier=G.laborAlternatives(laborGrid);assert.equal(laborFrontier.verified,9);assert.ok(laborFrontier.frontier.length>0&&laborFrontier.frontier.every(x=>x.score>=lab.score-x.tolerance-lab.tolerance));
const reverseGrid=G.jointSensitivity(m,laborP,'cumulative','laborProductivity',2,'laborCap',10,'absolute');assert.deepEqual(G.laborAlternatives(reverseGrid).frontier.map(x=>[x.cap,x.productivity]),laborFrontier.frontier.map(x=>[x.cap,x.productivity]));
assert.throws(()=>G.laborAlternatives({...laborGrid,rows:laborGrid.rows.map((x,i)=>i===4?{...x,error:'failed'}:x)}));assert.throws(()=>G.laborAlternatives(joint));

// Unified one-factor decision screen: identical objective, resource assumptions and calendar.
const decisionSteps={relative:10,productivity:2,spare:5};const decision=G.decisionScreen(m,laborP,'cumulative',decisionSteps);
assert.equal(decision.rows.length,9);assert.ok(decision.rows.every(x=>x.state==='verified'));near(decision.base.score,lab.score);
assert.ok(decision.rows.every(x=>x.dir===0||x.dir*x.delta>=-x.tolerance-lab.tolerance));
assert.ok(decision.rows.every(x=>x.fixed===null||x.fixed<=x.score+x.tolerance+lab.tolerance));
for(const x of decision.rows.slice(1)){const keys=Object.keys(x.assumptions).filter(k=>x.assumptions[k]!==decision.base.assumptions[k]);assert.ok(keys.length<=1);}
assert.throws(()=>G.decisionScreen(m,p,'cumulative',decisionSteps));assert.throws(()=>G.decisionScreen(m,laborP,'cumulative',{...decisionSteps,relative:0}));
const decisionPacket=G.decisionEvidence(decision,metaLabor);assert.equal(decisionPacket.cards.length,3);assert.equal(assistant.serverKnowledgePlan('Сравни результаты.',decisionPacket.cards,[],false,true).sources.length,3);
assert.throws(()=>G.decisionEvidence(decision,{...metaLabor,sha256:'bad'}));assert.throws(()=>G.decisionEvidence({...decision,rows:decision.rows.map((x,i)=>i===1?{...x,delta:x.delta+10}:x)},metaLabor));

// Local research worklist: no claim of completed agent execution or calibrated parameters.
const agentMeta={...metaLabor,agentSha256:'c'.repeat(64),agentStates:{quality:'ok',coverage:'attention',discovery:'waiting',planning:'ok'}};
const researchDraft=G.decisionResearch(decision,agentMeta);assert.equal(researchDraft.mode,'local_research_drafts');assert.equal(researchDraft.agentSha256,agentMeta.agentSha256);assert.ok(researchDraft.tasks.length>=4&&researchDraft.tasks.every(x=>x.status==='research_needed'));assert.equal(researchDraft.tasks.find(x=>x.id==='decision-labor').agentState,'attention');
const unknownAgent=G.decisionResearch(decision,metaLabor);assert.equal(unknownAgent.agentSha256,null);assert.ok(unknownAgent.tasks.every(x=>x.agentState==='unknown'));
const badCase={...decision,rows:decision.rows.map((x,i)=>i===1?{...x,state:'error',error:'failed'}:x)};assert.ok(G.decisionResearch(badCase,agentMeta).tasks.some(x=>x.id==='decision-arithmetic'&&x.priority===1));
assert.throws(()=>G.decisionResearch(decision,{...agentMeta,fingerprint:'invalid'}));
