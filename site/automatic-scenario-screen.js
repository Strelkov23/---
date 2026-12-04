/* Scheduled deterministic scenario screening. Assumptions are explicit experiments, never inferred from news. */
const DynamicPlan=require('./dynamic-plan.js');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const FILE='automatic-scenarios.json';
const BASE=Object.freeze({years:5,spare:5,investment:1000,capitalRatio:3,depreciation:5,importLimit:500,growth:3});
const CASES=Object.freeze([
 {id:'base',title:'Базовый эксперимент',changes:{}},
 {id:'investment',title:'Дополнительные инвестиции +50%',changes:{investment:1500}},
 {id:'import',title:'Сокращение импортного лимита на 50%',changes:{importLimit:250}},
 {id:'capacity',title:'Сокращение резерва мощностей на 40%',changes:{spare:3}},
 {id:'joint',title:'Совместный стресс импорта и мощностей',changes:{importLimit:250,spare:3}}
]);
const NOTE='Условный эксперимент на межотраслевом балансе 2021 года, а не прогноз ВВП, рекомендация политики или подтверждение общего плана. Численные допущения фиксированы для сравнения и не выводятся из новостей или статистического сигнала. Базовое производство предполагается обеспеченным. Трудовые, финансовые и физические ограничения не проверены.';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
function researchLinks(planning,coord){
 if(planning?.schema!==1||coord?.schema!==1||!Array.isArray(planning.rows)||!Array.isArray(coord.rows))throw Error('Invalid coordination');
 const byId=new Map(coord.rows.map(t=>[t.id,t]));
 if(byId.size!==coord.rows.length||new Set(planning.rows.map(t=>t.id)).size!==planning.rows.length||byId.size!==planning.rows.length)throw Error('Incomplete or duplicate tasks');
 return planning.rows.filter(t=>t.priority==='investigate').map(t=>{
  const c=byId.get(t.id);
  if(!c||!Array.isArray(c.routes)||c.year!==t.year)throw Error('Task mismatch');
  const relevant=c.routes.filter(r=>['capital','feasibility'].includes(r.model));
  return {id:t.id,title:t.diagnostic,year:t.year,routes:relevant.map(r=>({model:r.model,state:r.state,blockers:r.blockers})),state:!relevant.length?'outside_screen':relevant.some(r=>r.state==='prepare_assumptions'&&Array.isArray(r.blockers)&&!r.blockers.length&&r.arithmetic==='reproduced')?'related_experiment':'verify_first'};
 });
}
// Factorial contrast: joint loss minus sum of individual losses, in the same model.
function interaction(rows){
 const by=new Map(rows.map(r=>[r.id,r]));
 if(by.size!==rows.length||!['base','import','capacity','joint'].every(k=>by.has(k)))throw Error('Missing stress cases');
 const base=by.get('base'),ids=base.variants.map(v=>v.id);
 if(new Set(ids).size!==ids.length||!ids.length)throw Error('Invalid strategies');
 const keys=['base','import','capacity','joint'];
 for(const key of keys){
  const r=by.get(key);
  if(r.variants.length!==ids.length||new Set(r.variants.map(v=>v.id)).size!==ids.length||!ids.every(id=>r.variants.some(v=>v.id===id)))throw Error('Strategy mismatch');
  const expected={...base.params,...(key==='import'||key==='joint'?{importLimit:by.get('import').params.importLimit}:{}),...(key==='capacity'||key==='joint'?{spare:by.get('capacity').params.spare}:{})};
  if(Object.keys(r.params).length!==Object.keys(expected).length||Object.keys(expected).some(k=>r.params[k]!==expected[k]))throw Error('Incompatible stress assumptions');
 }
 return ids.map(id=>{
  const [b,i,c,j]=keys.map(k=>by.get(k).variants.find(v=>v.id===id));
  const effect=(field,scale)=>{
   const values=[b,i,c,j].map(v=>v[field]);
   if(!values.every(finite))throw Error('Nonfinite stress result');
   const [base,imp,cap,joint]=values;
   const importLoss=(base-imp)*scale,capacityLoss=(base-cap)*scale,jointLoss=(base-joint)*scale;
   return {importLoss,capacityLoss,jointLoss,interaction:jointLoss-importLoss-capacityLoss};
  };
  return {id,terminalPP:effect('terminalShare',100),cumulativeDemand:effect('cumulativeDemand',1)};
 });
}
function screen(matrix,planning,coord,built,hashes){
 if(!Number.isFinite(Date.parse(built))||!matrix||!Array.isArray(matrix.names)||!matrix.names.length||matrix.names.length>25||new Set(matrix.names).size!==matrix.names.length)throw Error('Invalid screen inputs');
 const tasks=researchLinks(planning,coord),rows=[];
 for(const test of CASES){
  const p={...BASE,...test.changes},params={...p,growth:matrix.names.map(()=>p.growth),allocation:'maximin'};
  const variants=DynamicPlan.compare(matrix,params).map(v=>{
   if(v.rows.length!==p.years)throw Error('Incomplete horizon');
   const periods=v.rows.map((r,i)=>{
    if(r.year!==i+1||![r.alpha,r.demand,r.actualDemand,r.actualImport,r.investment].every(finite)||r.alpha<0||r.alpha>1+1e-8||r.actualDemand<0||r.actualDemand>r.demand+1e-6*Math.max(1,r.demand)||r.actualImport<0||r.actualImport>p.importLimit+1e-6*Math.max(1,p.importLimit)||r.investment<0||r.investment>p.investment+1e-6*Math.max(1,p.investment))throw Error('Invalid scenario period');
    return {period:r.year,target:r.demand,realized:r.actualDemand,share:r.alpha,imports:r.actualImport,investment:r.investment,binding:r.groups.filter(g=>g.binding).map(g=>g.name),importBinding:r.importBinding};
   });
   return {id:v.id,periods,terminalShare:periods.at(-1).share,cumulativeDemand:periods.reduce((s,r)=>s+r.realized,0)};
  });
  rows.push({id:test.id,title:test.title,params:p,variants});
 }
 const base=rows[0];for(const row of rows)for(const v of row.variants){const b=base.variants.find(x=>x.id===v.id);v.deltaPP=100*(v.terminalShare-b.terminalShare);v.deltaDemand=v.cumulativeDemand-b.cumulativeDemand;}
 return {schema:1,built,mode:'deterministic_sensitivity',balanceYear:2021,hashes,note:NOTE,tasks,rows,interaction:interaction(rows)};
}
function fromFolder(folder,built){
 const names=['sectors.json','economic-ai-planning.json','agent-coordination.json'];
 const buffers=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(folder,n))]));
 const data=names.map(n=>JSON.parse(buffers[n]));
 const hashes=Object.fromEntries(names.map(n=>[n,crypto.createHash('sha256').update(buffers[n]).digest('hex')]));
 if(data[0].names?.length!==19||data[2].hashes?.['economic-ai-planning.json']!==hashes['economic-ai-planning.json'])throw Error('Source mismatch');
 return screen(...data,built,hashes);
}
if(require.main===module){
 const folder=process.argv[2],built=process.argv[3];
 if(!folder||!built)throw Error('Specify folder and timestamp');
 const result=fromFolder(folder,built);
 fs.writeFileSync(path.join(folder,FILE),JSON.stringify(result,null,2));
}
module.exports={BASE,CASES,FILE,screen,researchLinks,fromFolder,interaction};
