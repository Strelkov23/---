/* Horizon-wide linear optimization of additional domestic final demand.
   Fixed 2021 IO technology; conditional capacity, import and investment bounds.
   Only the stated LP is optimized, not welfare, GDP or a forecast. */
const GlobalPlan=(()=>{
 const sum=a=>a.reduce((s,v)=>s+v,0),finite=Number.isFinite;
 const resource=typeof module!=='undefined'?require('./resource-plan.js'):ResourcePlan;
 const dynamic=typeof module!=='undefined'?require('./dynamic-plan.js'):DynamicPlan;
 function problem(m,p,objective){
  // The existing model validates all input ranges and matrix dimensions.
  dynamic.calculate(m,p);
  if(!['cumulative','terminal'].includes(objective))throw Error('Unknown objective');
  const n=m.names.length,T=p.years,B=p.investment,k=p.capitalRatio,retention=1-p.depreciation/100;
  const spare=m.output.map(v=>v/1000*p.spare/100);
  const periods=Array.from({length:T},(_,t)=>{
   const shock=p.growth.map(g=>(1+g/100)**(t+1)-1);
   const demand=m.demand.map((v,i)=>v*shock[i]/1000),required=m.effects.map(row=>sum(row.map((v,i)=>v*shock[i]/1000))),imports=sum(m.imports.map((v,i)=>v*shock[i]/1000));
   return {demand,required,imports,laborNeed:dynamic.laborNeed(required,p.labor,t+1),laborUpper:dynamic.laborUpper(required,p.labor,t+1),totalDemand:sum(demand)};
  });
  // Variables a_t and u_{s,i}=I_{s,i}/B; final-period investment cannot affect the objective.
  const size=T+(T-1)*n,index=(s,i)=>T+s*n+i;
  const A=[],b=[],labels=[];
  const add=(row,rhs,label)=>{A.push(row);b.push(rhs);labels.push(label)};
  const row=()=>Array(size).fill(0);
  for(let t=0;t<T;t++){
   const r=row();r[t]=1;const imp=periods[t].imports;
   add(r,Math.min(periods[t].laborUpper,imp>0?Math.min(1,p.importLimit/imp):1),'fraction/import/labor:'+t);
   for(let i=0;i<n;i++){
    const R=periods[t].required[i];if(R===0)continue;
    const scale=Math.max(1,R,spare[i],B/k),c=row();c[t]=R/scale;
    for(let s=0;s<t;s++)c[index(s,i)]=-(B/k)/scale*retention**(t-s-1);
    add(c,spare[i]/scale,'capacity:'+t+':'+i);
   }
   if(t<T-1){const c=row();for(let i=0;i<n;i++)c[index(t,i)]=1;add(c,B>0?1:0,'investment:'+t)}
  }
  const weights=periods.map((r,t)=>objective==='terminal'&&t!==T-1?0:r.totalDemand);
  const objectiveScale=Math.max(1,sum(weights));
  const c=[...weights.map(v=>v/objectiveScale),...Array((T-1)*n).fill(0)];
  return {A,b,c,labels,periods,spare,weights,objectiveScale,n,T,B,k,retention,index};
 }
 function solve(m,p,objective='cumulative'){
  const z=problem(m,p,objective),{n,T,B,k,retention,periods,spare,index}=z;
  const lp=resource.solve(z.A,z.b,z.c,{signed:true,fast:true});
  const plan=Array.from({length:T},(_,t)=>t<T-1?m.names.map((_,i)=>Math.max(0,lp.x[index(t,i)]*B)):m.names.map(()=>0));
  let extra=m.names.map(()=>0);
  const rows=[];
  let maxViolation=0;
  for(let t=0;t<T;t++){
   const q=periods[t],available=extra.map((v,i)=>v+spare[i]);
   const cap=q.required.map((v,i)=>v>0?available[i]/v:Infinity);
   const importRatio=q.imports>0?p.importLimit/q.imports:Infinity;
   // For terminal-only objective, earlier feasible output can exceed the LP's arbitrary earlier alpha.
   const alpha=Math.max(0,Math.min(1,importRatio,q.laborUpper,...cap));
   const invested=sum(plan[t]),realized=q.required.map(v=>v*alpha),actualDemand=q.totalDemand*alpha;
   const next=extra.map((v,i)=>retention*v+plan[t][i]/k);
   const groups=m.names.map((name,i)=>({name,required:q.required[i],available:available[i],realized:realized[i],targetDemand:q.demand[i],actualDemand:q.demand[i]*alpha,investment:plan[t][i],extra:extra[i],nextExtra:next[i]}));
   const violation=Math.max(0,invested-B,q.imports*alpha-p.importLimit,...groups.map(g=>g.realized-g.available));
   maxViolation=Math.max(maxViolation,violation);
   if(invested>B+1e-7*Math.max(1,B)||q.imports*alpha>p.importLimit+1e-7*Math.max(1,p.importLimit)||groups.some(g=>g.realized>g.available+1e-7*Math.max(1,g.available))||p.labor&&q.laborNeed*alpha>p.labor.cap+1e-7*Math.max(1,p.labor.cap)||!finite(actualDemand))throw Error('Reconstructed plan is infeasible');
   if(q.totalDemand>0&&lp.x[t]>alpha+1e-6)throw Error('LP fraction exceeds reconstructed feasible output');
   rows.push({year:t+1,alpha,demand:q.totalDemand,actualDemand,required:sum(q.required),realized:sum(realized),imports:q.imports*alpha,labor:q.laborNeed===null?null:q.laborNeed*alpha,investment:invested,unusedInvestment:Math.max(0,B-invested),binding:[...(q.imports>0&&alpha<1-1e-8&&Math.abs(importRatio-alpha)<1e-7?['Импорт']:[]),...(q.laborNeed>0&&alpha<1-1e-8&&Math.abs(q.laborUpper-alpha)<1e-7?['Трудовые ресурсы']:[]),...m.names.filter((_,i)=>q.required[i]>0&&alpha<1-1e-8&&Math.abs(cap[i]-alpha)<1e-7)],groups});
   extra=next;
  }
  const score=objective==='terminal'?rows.at(-1).actualDemand:sum(rows.map(r=>r.actualDemand));
  const upper=lp.dualObjective*z.objectiveScale,primal=lp.objective*z.objectiveScale;
  const tolerance=2e-6*Math.max(1,z.objectiveScale);
  if(Math.abs(score-primal)>tolerance||score>upper+tolerance||!finite(score))throw Error('Objective reconstruction check failed');
  const variants=dynamic.compare(m,p).map(v=>{
   const end=v.rows.at(-1),score=objective==='terminal'?end.actualDemand:sum(v.rows.map(r=>r.actualDemand));
   return {id:v.id,label:v.label,score,terminal:end.actualDemand,investment:sum(v.rows.slice(0,-1).map(r=>r.investment)),fractions:v.rows.map(r=>r.alpha)};
  });
  if(variants.some(v=>v.score>score+tolerance))throw Error('Global optimum below feasible reference strategy');
  variants.push({id:'global',label:'Оптимизация всего горизонта',score,terminal:rows.at(-1).actualDemand,investment:sum(rows.map(r=>r.investment)),fractions:rows.map(r=>r.alpha)});
  return {objective,rows,score,upper,primal,dualityGap:lp.gap*z.objectiveScale,normalizedGap:lp.gap,iterations:lp.iterations,variables:z.c.length,constraints:z.b.length,maxViolation,tolerance,variants};
 }
 // Attribute conditional additional domestic labor to final-demand groups and producing groups.
 // Units are person-years, not hours. Reconcile independently against the gross-output plan.
 function laborAccounting(m,p,result){
  if(!p.labor)return null;
  const n=m.names.length,{intensity,productivity,cap}=p.labor,near=(a,b)=>finite(a)&&finite(b)&&Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
  if(!n||!Array.isArray(result.rows)||result.rows.length!==p.years||intensity.length!==n||intensity.some(v=>!finite(v)||v<0)||!finite(productivity)||productivity<=-100||!finite(cap)||cap<0)throw Error('Invalid labor accounting inputs');
  const periods=result.rows.map((r,t)=>{
   if(r.year!==t+1||!finite(r.alpha)||r.alpha<0||r.alpha>1||r.groups.length!==n)throw Error('Invalid labor period');
   const factor=(1+productivity/100)**r.year,shock=p.growth.map(g=>(1+g/100)**r.year-1);
   const producing=m.names.map((name,i)=>{
    const g=r.groups[i],target=sum(m.effects[i].map((v,j)=>v*shock[j]/1000))*intensity[i]/factor,actual=g.realized*intensity[i]/factor;
    if(g.name!==name||!near(target,g.required*intensity[i]/factor)||!near(actual,target*r.alpha)||target<0||actual<0)throw Error('Labor producing group mismatch');
    return {name,target,actual,gap:Math.max(0,target-actual)};
   });
   const demand=m.names.map((name,j)=>{
    const target=sum(m.effects.map((row,i)=>row[j]*shock[j]/1000*intensity[i]/factor)),direct=m.demand[j]*shock[j]/1000*intensity[j]/factor,actual=target*r.alpha;
    if(!finite(target)||!finite(direct)||target<0||direct<0||direct>target+1e-7*Math.max(1,target))throw Error('Invalid labor demand attribution');
    return {name,target,actual,gap:Math.max(0,target-actual),direct:direct*r.alpha,indirect:Math.max(0,target-direct)*r.alpha};
   });
   const target=sum(producing.map(g=>g.target)),actual=sum(producing.map(g=>g.actual)),gap=Math.max(0,target-actual),direct=sum(demand.map(g=>g.direct)),indirect=sum(demand.map(g=>g.indirect));
   if(!near(target,sum(demand.map(g=>g.target)))||!near(actual,sum(demand.map(g=>g.actual)))||!near(actual,direct+indirect)||!near(actual,r.labor)||actual>cap+1e-7*Math.max(1,cap))throw Error('Labor reconciliation failed');
   return {year:r.year,target,actual,gap,direct,indirect,unusedCap:Math.max(0,cap-actual),coverage:target>0?actual/target:null,producing,demand};
  });
  const aggregate=(key)=>m.names.map((name,i)=>({name,...Object.fromEntries(['target','actual','gap',...(key==='demand'?['direct','indirect']:[])].map(k=>[k,sum(periods.map(r=>r[key][i][k]))]))}));
  const target=sum(periods.map(r=>r.target)),actual=sum(periods.map(r=>r.actual));
  return {periods,target,actual,gap:Math.max(0,target-actual),direct:sum(periods.map(r=>r.direct)),indirect:sum(periods.map(r=>r.indirect)),coverage:target>0?actual/target:null,producing:aggregate('producing'),demand:aggregate('demand')};
 }
 // Bounded evidence for the existing assistant. Recompute the ledger before handoff.
 function laborEvidence(m,p,result,meta){
  if(!meta||!['fingerprint','sha256'].every(k=>typeof meta[k]==='string'&&/^[a-f0-9]{64}$/.test(meta[k])))throw Error('Источник баланса не подтверждён');
  if(!finite(result.score)||!finite(result.upper)||!finite(result.tolerance)||result.tolerance<0||Math.abs(result.score-result.upper)>result.tolerance)throw Error('Оптимум не подтверждён');
  const a=laborAccounting(m,p,result);if(!a)throw Error('Трудовое ограничение не задано');
  const near=(x,y)=>Math.abs(x-y)<=1e-7*Math.max(1,Math.abs(x),Math.abs(y)),num=x=>{if(!finite(x))throw Error('Некорректное число');return String(x)},cards=[];
  const statuses=a.periods.map((v,i)=>{
   const atCap=near(v.actual,p.labor.cap),gap=v.gap>1e-7*Math.max(1,v.target),laborBound=v.target>p.labor.cap+1e-7*Math.max(1,v.target)&&atCap&&near(result.rows[i].alpha,p.labor.cap/v.target);
   return {year:v.year,state:!gap?'fulfilled':laborBound?'labor_binding':'other_or_joint_constraints',atCap};
  });
  const count=state=>statuses.filter(v=>v.state===state).length;
  const limit='Условные дополнительные человеко-лет при технологии 2021 и пользовательской трудоёмкости. Не часы, не фактическая занятость, не дефицит кадров и не прогноз. Связывающее ограничение не доказывает причинность.';
  const add=(title,desc)=>{const description=desc+' · SHA-256 баланса: '+meta.sha256;if(description.length>800||title.length>240)throw Error('Карточка превышает лимит');cards.push({id:'knowledge-'+(cards.length+1),title,description,limit,href:'scenario.html#global-labor-accounting'});};
  add('Сводный трудовой баланс','Горизонт: '+num(p.years)+' условных периодов. Потребность '+num(a.target)+' человеко-лет; используется '+num(a.actual)+'; разрыв '+num(a.gap)+'; прямые '+num(a.direct)+'; косвенные '+num(a.indirect)+' человеко-лет.');
  add('Диагностика ограничений','Периодов без трудового разрыва: '+count('fulfilled')+'; с активным трудовым пределом и разрывом: '+count('labor_binding')+'; с разрывом без подтверждённого активного трудового предела: '+count('other_or_joint_constraints')+'. Трудовой лимит '+num(p.labor.cap)+' человеко-лет за период; условный рост производительности '+num(p.labor.productivity)+'% за период. Активный предел может совпадать с другими.');
  const last=a.periods.at(-1);add('Последний условный период','Период '+last.year+': потребность '+num(last.target)+'; использовано '+num(last.actual)+'; разрыв '+num(last.gap)+'; неиспользованный лимит '+num(last.unusedCap)+' человеко-лет.');
  const top=[...a.producing].sort((x,y)=>y.gap-x.gap||x.name.localeCompare(y.name,'ru')).find(x=>x.gap>1e-7);
  if(top)add('Наибольший трудовой разрыв: '+top.name,'За горизонт: потребность '+num(top.target)+'; использовано '+num(top.actual)+'; разрыв '+num(top.gap)+' человеко-лет. Это производящая группа, а не причинная оценка дефицита.');
  return {kind:'global-labor',fingerprint:meta.fingerprint,cards,total:cards.length,eligible:cards.length,statuses};
 }
 // Demand gap is not a GDP loss; gross output shortfall is a separate accounting total.
 function targetGaps(result){
  if(!Array.isArray(result.rows)||!result.rows.length)throw Error('Missing target periods');
  const names=result.rows[0].groups.map(g=>g.name),near=(a,b)=>Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
  if(!names.length||new Set(names).size!==names.length)throw Error('Invalid target groups');
  const gaps=result.rows.map((r,t)=>{
   if(r.year!==t+1||!finite(r.alpha)||r.alpha<0||r.alpha>1||r.groups.length!==names.length)throw Error('Invalid target period');
   const groups=r.groups.map((g,i)=>{
    const {targetDemand,actualDemand,required,realized}=g;
    if(g.name!==names[i]||![targetDemand,actualDemand,required,realized].every(v=>finite(v)&&v>=0)||!near(actualDemand,targetDemand*r.alpha)||!near(realized,required*r.alpha))throw Error('Invalid group target accounting');
    return {name:g.name,target:targetDemand,actual:actualDemand,gap:Math.max(0,targetDemand-actualDemand),outputGap:Math.max(0,required-realized)};
   });
   const target=sum(groups.map(g=>g.target)),actual=sum(groups.map(g=>g.actual)),gap=sum(groups.map(g=>g.gap));
   if(!near(target,r.demand)||!near(actual,r.actualDemand)||!near(target-actual,gap))throw Error('Target totals mismatch');
   return {year:r.year,target,actual,gap,coverage:target>0?actual/target:null,groups};
  });
  const groups=names.map((name,i)=>({name,target:sum(gaps.map(r=>r.groups[i].target)),actual:sum(gaps.map(r=>r.groups[i].actual)),gap:sum(gaps.map(r=>r.groups[i].gap)),outputGap:sum(gaps.map(r=>r.groups[i].outputGap)),terminalGap:gaps.at(-1).groups[i].gap})).sort((a,b)=>b.gap-a.gap||a.name.localeCompare(b.name,'ru'));
  const target=sum(gaps.map(r=>r.target)),actual=sum(gaps.map(r=>r.actual)),gap=sum(gaps.map(r=>r.gap));
  return {periods:gaps,groups,target,actual,gap,coverage:target>0?actual/target:null,terminal:gaps.at(-1)};
 }
 // Summarize the already verified solution, without changing the LP.
 function investmentSchedule(result){
  const rows=result.rows;
  const names=rows[0]?.groups.map(g=>g.name)||[];
  if(rows.some(r=>r.groups.length!==names.length||r.groups.some((g,i)=>g.name!==names[i]||!finite(g.investment)||g.investment<0)))throw Error('Invalid investment schedule');
  const groups=names.map((name,i)=>({i,name,values:rows.map(r=>r.groups[i].investment),total:sum(rows.map(r=>r.groups[i].investment))})).sort((a,b)=>b.total-a.total||a.i-b.i);
  const total=sum(groups.map(g=>g.total));
  const periods=rows.map((r,j)=>({year:r.year,invested:sum(groups.map(g=>g.values[j])),unused:r.unusedInvestment,alpha:r.alpha,binding:r.binding}));
  return {groups,periods,total,unused:sum(periods.slice(0,-1).map(r=>r.unused)),finalUnused:periods.at(-1)?.unused??0,max:Math.max(0,...groups.flatMap(g=>g.values))};
 }
 const sensitivitySpecs={investment:{label:'Инвестиционный лимит',min:0,max:100000,unit:'млрд руб.'},importLimit:{label:'Импортный лимит',min:0,max:100000,unit:'млрд руб.'},spare:{label:'Исходный резерв мощности',min:0,max:100,unit:'%'},capitalRatio:{label:'Капиталоёмкость',min:.1,max:20,unit:'руб./руб.'},depreciation:{label:'Выбытие мощности',min:0,max:100,unit:'%'},laborCap:{label:'Лимит труда',min:0,max:1e9,unit:'человеко-лет'},laborProductivity:{label:'Рост производительности труда',min:-10,max:20,unit:'п. п. (абсолютный шаг)'}};
 const laborKey=k=>k==='laborCap'?'cap':k==='laborProductivity'?'productivity':null;
 const parameter=(p,k)=>laborKey(k)?p.labor?.[laborKey(k)]:p[k];
 const withParameter=(p,k,v)=>laborKey(k)?{...p,labor:{...p.labor,[laborKey(k)]:v}}:{...p,[k]:v};
 function sensitivityCases(p,key,step,mode='relative'){
  const spec=sensitivitySpecs[key],base=parameter(p,key);
  if(!spec||!finite(base)||!finite(step)||step<=0||!['relative','absolute'].includes(mode)||mode==='relative'&&step>100)throw Error('Недопустимые параметры чувствительности');
  if(key==='laborProductivity'&&mode!=='absolute')throw Error('Для роста производительности используйте абсолютный шаг в процентных пунктах.');
  const change=mode==='relative'?base*step/100:step;
  return [-1,0,1].map(dir=>{
   const requested=base+dir*change,value=Math.max(spec.min,Math.min(spec.max,requested));
   return {dir,value,requested,changed:value!==base,clamped:value!==requested,params:withParameter(p,key,value)};
  });
 }
 function sensitivity(m,p,objective,key,step,mode,progress=()=>{}){
  const cases=sensitivityCases(p,key,step,mode),cache=new Map(),rows=[];
  for(const c of cases){
   if(!cache.has(c.value))try{
    const r=solve(m,c.params,objective),last=r.rows.at(-1);
    cache.set(c.value,{score:r.score,terminal:last.actualDemand,alpha:last.alpha,investment:sum(r.rows.map(x=>x.investment)),binding:last.binding,upper:r.upper,gap:r.dualityGap,tolerance:r.tolerance});
   }catch(e){cache.set(c.value,{error:String(e.message||e)})}
   const {params,...meta}=c;rows.push({...meta,...cache.get(c.value)});progress(rows.length,cases.length);
  }
  const base=rows[1];
  return {key,step,mode,objective,rows:rows.map(r=>({...r,delta:finite(r.score)&&finite(base.score)?r.score-base.score:null,deltaPP:finite(r.alpha)&&finite(base.alpha)?100*(r.alpha-base.alpha):null}))};
 }
 function bottleneck(m,p,objective,step,progress=()=>{}){
 if(!finite(step)||step<=0||step>100)throw Error("Invalid perturbation");
 const baseline=solve(m,p,objective),specs=[["investment",1],["importLimit",1],["spare",1],["capitalRatio",-1],["depreciation",-1]];
 const rows=[];
 for(const [key,dir] of specs){
  const c=sensitivityCases(p,key,step,"relative").find(x=>x.dir===dir);
  const meta={key,dir,base:p[key],value:c.value,requested:c.requested,changed:c.changed,clamped:c.clamped};
  if(!c.changed)rows.push({...meta,status:"unchanged",score:null,delta:null});
  else try{
   const r=solve(m,c.params,objective),delta=r.score-baseline.score,tolerance=r.tolerance+baseline.tolerance;
   if(delta < -tolerance)throw Error("Relaxation reduced optimum");
   rows.push({...meta,status:"verified",score:r.score,delta,upper:r.upper,gap:r.dualityGap,tolerance:r.tolerance,terminal:r.rows.at(-1).actualDemand,alpha:r.rows.at(-1).alpha,binding:[...new Set(r.rows.flatMap(x=>x.binding))]});
  }catch(e){rows.push({...meta,status:"error",score:null,delta:null,error:String(e.message||e)})}
  progress(rows.length,specs.length);
 }
 return {objective,step,baseline:{score:baseline.score,upper:baseline.upper,gap:baseline.dualityGap,tolerance:baseline.tolerance,binding:[...new Set(baseline.rows.flatMap(x=>x.binding))]},rows};
}
 function jointCases(p,keyA,stepA,keyB,stepB,mode='relative'){
  if(keyA===keyB)throw Error('Выберите два разных параметра.');
  const a=sensitivityCases(p,keyA,stepA,mode),b=sensitivityCases(p,keyB,stepB,mode);
  const set=withParameter;
  return a.flatMap(x=>b.map(y=>({a:x.value,b:y.value,dirA:x.dir,dirB:y.dir,clampedA:x.clamped,clampedB:y.clamped,params:set(set(p,keyA,x.value),keyB,y.value)})));
 }
 // Evaluate the baseline investment calendar without reallocating investments.
 function fixedSchedule(m,p,objective,plan){
  const z=problem(m,p,objective),{n,T,periods,spare,k,retention,B}=z;
  if(plan.length!==T||plan.some(row=>row.length!==n||row.some(v=>!finite(v)||v<0)))throw Error('Некорректный базовый календарь');
  const budgetGap=Math.max(0,...plan.map(row=>sum(row)-B));
  if(budgetGap>1e-7*Math.max(1,B))return {feasible:false,budgetGap,score:null,alpha:null,binding:[],reason:'Календарь превышает инвестиционный лимит'};
  let extra=Array(n).fill(0);const rows=[];
  for(let t=0;t<T;t++){
   const q=periods[t],available=extra.map((v,i)=>v+spare[i]),caps=q.required.map((v,i)=>v>0?available[i]/v:Infinity),imp=q.imports>0?p.importLimit/q.imports:Infinity;
   const alpha=Math.max(0,Math.min(1,imp,q.laborUpper,...caps)),binding=[];
   if(alpha<1-1e-8){if(q.imports>0&&Math.abs(imp-alpha)<1e-7)binding.push('Импорт');if(q.laborNeed>0&&Math.abs(q.laborUpper-alpha)<1e-7)binding.push('Трудовые ресурсы');for(let i=0;i<n;i++)if(q.required[i]>0&&Math.abs(caps[i]-alpha)<1e-7)binding.push(m.names[i])}
   rows.push({year:t+1,alpha,demand:q.totalDemand*alpha,requiredDemand:q.totalDemand,investment:sum(plan[t]),imports:q.imports*alpha,labor:q.laborNeed===null?null:q.laborNeed*alpha,binding});
   extra=extra.map((v,i)=>retention*v+plan[t][i]/k);
  }
  return {feasible:true,budgetGap,score:objective==='terminal'?rows.at(-1).demand:sum(rows.map(r=>r.demand)),alpha:rows.at(-1).alpha,binding:[...new Set(rows.flatMap(r=>r.binding))],rows,reason:'Календарь допустим'};
 }
 function robustness(rows){
  const unique=[...new Map(rows.map(r=>[JSON.stringify([r.a,r.b]),r])).values()],known=unique.filter(r=>finite(r.score)),fixed=unique.filter(r=>r.fixed?.feasible&&finite(r.fixed.score));
  const min=arr=>arr.length?Math.min(...arr):null,max=arr=>arr.length?Math.max(...arr):null,counts=new Map();
  for(const r of known)for(const name of new Set(r.allBinding||r.binding||[]))counts.set(name,(counts.get(name)||0)+1);
  return {unique:unique.length,verified:known.length,fixedFeasible:fixed.length,fixedInvalid:unique.filter(r=>r.fixed?.feasible===false).length,adaptiveMin:min(known.map(r=>r.score)),adaptiveMax:max(known.map(r=>r.score)),fixedMin:min(fixed.map(r=>r.fixed.score)),maxRegret:max(fixed.filter(r=>finite(r.score)).map(r=>Math.max(0,r.score-r.fixed.score))),counts:[...counts].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'ru'))};
 }
 function jointSensitivity(m,p,objective,keyA,stepA,keyB,stepB,mode,progress=()=>{},originalPlan=null){
  const cases=jointCases(p,keyA,stepA,keyB,stepB,mode),cache=new Map(),rows=[];
  const baseline=solve(m,p,objective),plan=originalPlan??baseline.rows.map(r=>r.groups.map(g=>g.investment)),center=cases[4],baseKey=JSON.stringify([center.a,center.b]);
  const check=fixedSchedule(m,p,objective,plan);if(!check.feasible||Math.abs(check.score-baseline.score)>baseline.tolerance)throw Error('Исходный календарь не соответствует базовому оптимуму');
  for(const c of cases){
   const key=JSON.stringify([c.a,c.b]);
   if(!cache.has(key)){
    let result={};
    try{const r=key===baseKey?baseline:solve(m,c.params,objective),last=r.rows.at(-1);result={score:r.score,alpha:last.alpha,terminal:last.actualDemand,investment:sum(r.rows.map(x=>x.investment)),binding:last.binding,allBinding:[...new Set(r.rows.flatMap(x=>x.binding))],upper:r.upper,gap:r.dualityGap,tolerance:r.tolerance}}
    catch(e){result.error=String(e.message||e)}
    try{result.fixed=fixedSchedule(m,c.params,objective,plan);if(result.fixed.feasible&&finite(result.score)&&result.fixed.score>result.score+result.tolerance)throw Error('Фиксированный календарь выше проверенной границы');}
    catch(e){result.fixed={reason:String(e.message||e)}}
    cache.set(key,result);
   }
   const {params,...meta}=c;rows.push({...meta,...cache.get(key)});progress(rows.length,cases.length);
  }
  const base=rows.find(r=>r.dirA===0&&r.dirB===0);
  return {keyA,keyB,stepA,stepB,mode,objective,robustness:robustness(rows),rows:rows.map(r=>({...r,delta:finite(r.score)&&finite(base.score)?r.score-base.score:null,deltaPP:finite(r.alpha)&&finite(base.alpha)?100*(r.alpha-base.alpha):null,regret:r.fixed?.feasible&&finite(r.score)?Math.max(0,r.score-r.fixed.score):null}))};
 }
 // Compare only tested alternatives; no invented cost of additional labor or productivity.
 function laborAlternatives(r){
  if(!r||!Array.isArray(r.rows)||r.rows.length!==9||!([r.keyA,r.keyB].includes('laborCap')&&[r.keyA,r.keyB].includes('laborProductivity')))throw Error('Нужна сетка трудовых сценариев');
  const verified=x=>!x.error&&[x.a,x.b,x.score,x.upper,x.tolerance].every(finite)&&x.tolerance>=0&&Math.abs(x.score-x.upper)<=x.tolerance;
  const center=r.rows.find(x=>x.dirA===0&&x.dirB===0);
  if(!center||!verified(center))throw Error('Базовый оптимум не подтверждён');
  const unique=[...new Map(r.rows.filter(verified).map(x=>[JSON.stringify([x.a,x.b]),x])).values()];
  const rows=unique.map(x=>({cap:r.keyA==='laborCap'?x.a:x.b,productivity:r.keyA==='laborProductivity'?x.a:x.b,score:x.score,tolerance:x.tolerance,delta:x.score-center.score,fixed:x.fixed?.feasible===true&&finite(x.fixed.score)?x.fixed.score:null}));
  const candidates=rows.filter(x=>x.score>=center.score-x.tolerance-center.tolerance);
  // A candidate dominates only when its two assumed resource requirements are no higher
  // and its objective is no worse, with at least one strict improvement.
  const frontier=candidates.filter(x=>!candidates.some(y=>y!==x&&y.cap<=x.cap&&y.productivity<=x.productivity&&y.score>=x.score-y.tolerance-x.tolerance&&(y.cap<x.cap||y.productivity<x.productivity||y.score>x.score+y.tolerance+x.tolerance))).sort((a,b)=>a.cap-b.cap||a.productivity-b.productivity||b.score-a.score);
  return {baseline:center.score,verified:rows.length,distinct:candidates.length,frontier};
 }
 // A bounded decision screen: change one assumption at a time; do not adopt any plan.
 function decisionScreen(m,p,objective,steps,progress=()=>{}){
  if(!p.labor||!steps||!finite(steps.relative)||steps.relative<=0||steps.relative>100||!finite(steps.productivity)||steps.productivity<=0||steps.productivity>30||!finite(steps.spare)||steps.spare<=0||steps.spare>100)throw Error('Задайте трудовые ограничения и допустимые шаги.');
  const base=solve(m,p,objective),calendar=base.rows.map(r=>r.groups.map(g=>g.investment));
  const specs=[['laborCap',Math.max(1,p.labor.cap*steps.relative/100),'absolute'],['laborProductivity',steps.productivity,'absolute'],['investment',Math.max(1,p.investment*steps.relative/100),'absolute'],['spare',steps.spare,'absolute']];
  const cases=[{id:'base',key:null,dir:0,params:p},...specs.flatMap(([key,step,mode])=>sensitivityCases(p,key,step,mode).filter(c=>c.dir!==0).map(c=>({...c,key,id:key+':'+c.dir})))];
  const rows=[],cache=new Map();
  for(const c of cases){
   const q=c.params,assumptions={cap:q.labor.cap,productivity:q.labor.productivity,investment:q.investment,spare:q.spare};
   const k=JSON.stringify(assumptions);
   if(!cache.has(k))try{
    const r=c.id==='base'?base:solve(m,q,objective),a=laborAccounting(m,q,r),g=targetGaps(r),fixed=fixedSchedule(m,q,objective,calendar),tol=r.tolerance+base.tolerance;
    if(fixed.feasible&&fixed.score>r.score+tol)throw Error('Фиксированный календарь превышает оптимум');
    if(c.id!=='base'&&((c.dir>0&&r.score<base.score-tol)||(c.dir<0&&r.score>base.score+tol)))throw Error('Нарушена монотонность изменения ограничения');
    cache.set(k,{state:'verified',score:r.score,upper:r.upper,tolerance:r.tolerance,delta:r.score-base.score,demandGap:g.gap,laborUsed:a.actual,laborGap:a.gap,investmentUsed:sum(r.rows.map(x=>x.investment)),binding:[...new Set(r.rows.flatMap(x=>x.binding))],fixed:fixed.feasible?fixed.score:null,fixedFeasible:fixed.feasible,regret:fixed.feasible?Math.max(0,r.score-fixed.score):null});
   }catch(e){cache.set(k,{state:'error',error:String(e.message||e)});}
   rows.push({id:c.id,key:c.key,dir:c.dir,assumptions,clamped:!!c.clamped,changed:c.id==='base'?false:c.changed,...cache.get(k)});progress(rows.length,cases.length);
  }
  if(rows[0].state!=='verified')throw Error('Базовый расчёт не подтверждён: '+rows[0].error);
  return {objective,steps:{...steps},rows,unique:cache.size,base:rows[0]};
 }
 function decisionEvidence(report,meta){
  if(!meta||!['fingerprint','sha256'].every(k=>typeof meta[k]==='string'&&/^[a-f0-9]{64}$/.test(meta[k]))||!Array.isArray(report?.rows)||report.rows.length!==9||report.rows[0].id!=='base')throw Error('Нет проверенного источника или сетки');
  const valid=x=>x.state==='verified'&&[x.score,x.upper,x.tolerance,x.delta,x.demandGap,x.laborUsed,x.laborGap,x.investmentUsed,...Object.values(x.assumptions)].every(finite)&&x.tolerance>=0&&Math.abs(x.score-x.upper)<=x.tolerance;
  const base=report.rows[0];if(!valid(base))throw Error('База не подтверждена');
  const known=report.rows.filter(valid);if(known.some(x=>Math.abs(x.delta-(x.score-base.score))>1e-7*Math.max(1,Math.abs(x.score),Math.abs(base.score))))throw Error('Невязка сравнения');
  const best=[...known].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))[0],cards=[];
  const limit='Условная технология 2021; не ВВП, не прогноз, не подтверждение ресурсов. Меняется одно допущение; стоимость изменений не оценена. Лучший результат только по выбранной цели в этой сетке, не рекомендация к принятию.';
  const add=(title,desc)=>{const description=desc+' · SHA-256 баланса: '+meta.sha256;if(description.length>800)throw Error('Карточка превышает лимит');cards.push({id:'knowledge-'+(cards.length+1),title,description,limit,href:'scenario.html#global-decision-screen'});};
  const line=x=>'Цель '+x.score+' млрд ₽; Δ к базе '+x.delta+' млрд ₽; лимит труда '+x.assumptions.cap+' человеко-лет/период; рост производительности '+x.assumptions.productivity+'%; инвестиционный лимит '+x.assumptions.investment+' млрд ₽/период; резерв мощности '+x.assumptions.spare+'%; разрыв спроса '+x.demandGap+' млрд ₽; труд использован '+x.laborUsed+' человеко-лет; инвестиции использованы '+x.investmentUsed+' млрд ₽.';
  add('Базовая постановка',line(base));
  add('Наибольшее значение цели среди проверенных вариантов',line(best));
  add('Границы сравнения','Подтверждено '+known.length+' из '+report.rows.length+' строк, включая повторения при ограничении диапазона. Критерий: '+(report.objective==='terminal'?'конечный спрос последнего периода':'суммарный дополнительный конечный спрос')+'. Фиксированный календарь лучшего по цели варианта: '+(best.fixedFeasible&&finite(best.fixed)?best.fixed+' млрд ₽':'не подтверждён или недопустим')+'. Совместные изменения и стоимость допущений не проверялись.');
  return {kind:'global-decision-screen',fingerprint:meta.fingerprint,cards,total:cards.length,eligible:cards.length};
 }
 // Draft a local research queue from the exact scenario screen; no autonomous parameter admission.
 function decisionResearch(report,meta){
  decisionEvidence(report,meta); // validate baseline, source fingerprint and comparable objective values
  const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  const registry=['quality','coverage','discovery','planning'];
  const agentVerified=hash(meta.agentSha256)&&meta.agentStates&&registry.every(k=>['ok','attention','waiting'].includes(meta.agentStates[k]));
  const states=Object.fromEntries(registry.map(k=>[k,agentVerified?meta.agentStates[k]:'unknown']));
  const tasks=[],base=report.rows[0],verified=report.rows.filter(x=>x.state==='verified'&&finite(x.score)&&finite(x.tolerance)&&finite(x.upper)&&x.tolerance>=0&&Math.abs(x.score-x.upper)<=x.tolerance);
  const add=(id,title,owner,priority,action,evidence,href)=>tasks.push({id,title,owner,priority,agentState:states[owner],status:'research_needed',action,evidence,href});
  const failed=report.rows.filter(x=>!verified.includes(x)).map(x=>x.id);
  if(failed.length)add('decision-arithmetic','Перепроверить расчёты','quality',1,'Воспроизвести неподтверждённые варианты, сверить входы, невязки и ограничения. Не считать ошибки нулевым выпуском.',{cases:failed},'scenario.html#global-decision-screen');
  const tests=[['laborCap','labor','Трудовые ресурсы','coverage','Сверить трудоёмкость выпуска по группам, единицы, доступные человеко-лет и источник.','labor.html'],
   ['laborProductivity','productivity','Производительность','coverage','Проверить сопоставимую динамику производительности; не переносить наблюдаемый рост в структурный коэффициент без проверки.','labor.html'],
   ['investment','investment','Инвестиции','planning','Уточнить источники финансирования, капиталоёмкость, инвестиционные товары и сроки ввода.','scenario.html#global-plan'],
   ['spare','capacity','Производственные мощности','discovery','Проверить доступные мощности и сопоставимость продуктовых групп; не считать модельный резерв фактическим.','sector-passports.html']];
  for(const [key,id,title,owner,action,href] of tests){
   const rows=verified.filter(x=>x.key===key&&x.changed),best=rows.find(x=>x.dir===1),worst=rows.find(x=>x.dir===-1);
   const improves=!!best&&best.delta>best.tolerance+base.tolerance,loss=!!worst&&worst.delta<-(worst.tolerance+base.tolerance);
   // All assumptions remain research needs, even when the tested perturbation has zero effect.
   add('decision-'+id,title,owner,improves||loss?1:2,action,{cases:rows.map(x=>x.id),increaseDelta:best?.delta??null,decreaseDelta:worst?.delta??null,sensitive:improves||loss},href);
  }
  if(base.demandGap>base.tolerance)add('decision-joint','Совместная допустимость','planning',1,'Проверить совместные материальные, трудовые и финансовые ограничения. Однофакторные результаты нельзя складывать.',{demandGap:base.demandGap},'scenario.html#global-decision-screen');
  tasks.sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id));
  return {schema:1,mode:'local_research_drafts',fingerprint:meta.fingerprint,sourceSha256:meta.sha256,agentSha256:agentVerified?meta.agentSha256:null,agentStates:states,objective:report.objective,steps:{...report.steps},tasks,note:'Задания сформированы из условного расчёта, не отправлены агентам на исполнение. Проверенный статус агента не означает выполненное исследование или одобренный коэффициент.'};
 }
 function mount(m,meta=null){
  const $=id=>document.getElementById(id),button=$('global-run'),status=$('global-status'),results=$('global-results'),details=$('global-detail'),comparison=$('global-comparison'),chart=$('global-chart'),metrics=$('global-metrics'),select=$('global-period'),download=$('global-csv'),objective=$('global-objective');
  const timeline=$('global-timeline'),investmentHost=$('global-investment-heat'),investmentStatus=$('global-investment-status'),investmentCsv=$('global-investment-csv'),investmentFocus=$('global-investment-focus');
  const sensKey=$('global-sens-key'),sensMode=$('global-sens-mode'),sensStep=$('global-sens-step'),sensRun=$('global-sens-run'),sensStatus=$('global-sens-status'),sensTable=$('global-sens-table'),sensChart=$('global-sens-chart'),sensCsv=$('global-sens-csv');
  const jointA=$('global-joint-a'),jointB=$('global-joint-b'),jointStepA=$('global-joint-step-a'),jointStepB=$('global-joint-step-b'),jointMode=$('global-joint-mode'),jointRun=$('global-joint-run'),jointStatus=$('global-joint-status'),jointGrid=$('global-joint-grid'),jointTable=$('global-joint-table'),jointCsv=$('global-joint-csv');
  const robustHost=$('global-robustness'),robustTable=$('global-robustness-table'),robustPeriod=$('global-robust-period'),robustPeriodTable=$('global-robust-period-table'),robustPeriodCsv=$('global-robust-period-csv');
  let params=null,worker=null,answer=null,serial=0,sensWorker=null,sensSerial=0,jointWorker=null,jointSerial=0;
  const laborPreset=document.createElement('button');laborPreset.type='button';laborPreset.textContent='Сценарии: труд и производительность';laborPreset.disabled=true;jointRun.after(laborPreset);
  laborPreset.onclick=()=>{if(!answer||!params?.labor)return;jointA.value='laborCap';jointB.value='laborProductivity';jointMode.value='absolute';jointStepA.value=String(Math.max(1,Math.round(params.labor.cap*.1)));jointStepB.value='2';clearJoint();jointStatus.textContent='Предложены шаги: 10% базового лимита (не менее 1 человеко-года) и 2 п.п. Проверьте или измените их, затем запустите расчёт.';};
  const targetHost=document.createElement('section');targetHost.id='global-target-gaps';comparison.after(targetHost);const laborHost=document.createElement('section');laborHost.id='global-labor-accounting';targetHost.after(laborHost);
  const decisionHost=document.createElement('section');decisionHost.id='global-decision-screen';laborHost.after(decisionHost);
  let decisionWorker=null,decisionSerial=0,decisionReport=null;
  function resetDecision(){decisionSerial++;if(decisionWorker){decisionWorker.terminate();decisionWorker=null}decisionReport=null;document.dispatchEvent(new CustomEvent('economic-model-invalidate',{detail:{kind:'global-decision-screen'}}));decisionHost.replaceChildren();}
  function mountDecision(r,p){
   if(!p.labor)return;
   const h=document.createElement('h3'),note=document.createElement('p'),controls=document.createElement('div'),state=document.createElement('p'),out=document.createElement('div'),run=document.createElement('button'),exp=document.createElement('button');
   h.textContent='Подготовка решений: труд, инвестиции и мощности';note.textContent='Базовый план и восемь однофакторных альтернатив. Каждый вариант пересчитывается с той же целью. Не является автоматическим выбором плана.';
   controls.className='controls';out.className='table-scroll';state.setAttribute('role','status');
   const field=(label,value,max)=>{const l=document.createElement('label'),e=document.createElement('input');l.textContent=label;e.type='number';e.min='0.1';e.max=String(max);e.step='any';e.value=String(value);l.append(e);controls.append(l);return e;};
   const relative=field('Шаг лимитов труда и инвестиций, % (минимум 1 единица)',10,100),prod=field('Шаг производительности, п. п.',2,30),spare=field('Шаг резерва мощностей, п. п.',5,100);
   run.type=exp.type='button';run.id='global-decision-run';exp.id='global-decision-export';relative.id='global-decision-relative';prod.id='global-decision-productivity';spare.id='global-decision-spare';out.id='global-decision-results';run.textContent='Сравнить девять вариантов';exp.textContent='Скачать сравнение CSV';exp.disabled=true;controls.append(run,exp);
   decisionHost.append(h,note,controls,state,out);
   const clearRun=()=>{decisionSerial++;if(decisionWorker){decisionWorker.terminate();decisionWorker=null}decisionReport=null;out.replaceChildren();exp.disabled=true;run.disabled=false;document.dispatchEvent(new CustomEvent('economic-model-invalidate',{detail:{kind:'global-decision-screen'}}));};
   for(const e of [relative,prod,spare])e.oninput=()=>{clearRun();state.textContent='Шаги изменены; выполните новый расчёт.';};
   if(meta&&typeof EconomicModelEvidence!=='undefined'){exp.id='global-decision-export';const ai=EconomicModelEvidence.attach(exp,()=>decisionReport?decisionEvidence(decisionReport,meta):null,state);ai.textContent='Подготовить сравнение для ИИ';}
   const labels={base:'База',laborCap:'Лимит труда',laborProductivity:'Производительность',investment:'Инвестиции',spare:'Резерв мощности'};
   const taskHost=document.createElement('section');taskHost.id='global-decision-research';decisionHost.append(taskHost);
   for(const e of [relative,prod,spare])e.addEventListener('input',()=>taskHost.replaceChildren());
   run.addEventListener('click',()=>taskHost.replaceChildren());
   const render=x=>{
    decisionReport=x;state.textContent='Подтверждено '+x.rows.filter(a=>a.state==='verified').length+' из '+x.rows.length+' строк. Уникальных сочетаний: '+x.unique+'. Сценарии не приняты автоматически.';
    const heads=['Вариант','Лимит труда','Рост производительности, %','Лимит инвестиций, млрд ₽','Резерв, %','Цель, млрд ₽','Δ к базе, млрд ₽','Разрыв спроса, млрд ₽','Труд использован, человеко-лет','Инвестиции использованы, млрд ₽','Фиксированный календарь, млрд ₽','Статус'];
    const values=x.rows.map(a=>[labels[a.key||a.id]+(a.dir<0?' ↓':a.dir>0?' ↑':''),...Object.values(a.assumptions),a.score??null,a.delta??null,a.demandGap??null,a.laborUsed??null,a.investmentUsed??null,a.fixed??null,a.error||(!a.changed&&a.id!=='base'?'Без изменения':a.clamped?'Ограничен диапазоном':'Проверен')]);
    table(out,heads,values.map(v=>v.map(n=>typeof n==='number'?fmt(n):n??'—')));
    taskHost.replaceChildren();
    if(meta)try{
     const queue=decisionResearch(x,meta),heading=document.createElement('h4'),note=document.createElement('p'),wrap=document.createElement('div'),save=document.createElement('button');
     heading.textContent='Исследовательские задания по сценарию';note.textContent=queue.note;wrap.className='table-scroll';save.type='button';save.id='global-decision-research-export';save.textContent='Скачать постановки задач JSON';
     const ownerLabels={quality:'Качество',coverage:'Охват данных',discovery:'Поиск данных',planning:'Планирование'},stateLabels={ok:'Нормально',attention:'Требует внимания',waiting:'Ожидание',unknown:'Не подтверждён'};
     taskHost.append(heading,note,wrap,save);
     table(wrap,['Приоритет','Исследование','Контур агента','Статус агента','Что проверить'],queue.tasks.map(a=>[a.priority,a.title,ownerLabels[a.owner],stateLabels[a.agentState],a.action]));
     save.onclick=()=>{if(decisionReport!==x)return;const u=URL.createObjectURL(new Blob([JSON.stringify(queue,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='scenario-research-drafts.json';a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);};
    }catch(e){taskHost.textContent='Задания не подготовлены: '+e.message;}
    exp.disabled=false;exp.onclick=()=>csv('global-decision-screen.csv',[['База',2021],['Цель',x.objective],...dynamic.paramRows(p),['Группа','Рост спроса, %','Трудоёмкость'],...m.names.map((n,i)=>[n,p.growth[i],p.labor.intensity[i]]),heads,...values]);
   };
   run.onclick=()=>{clearRun();if([relative,prod,spare].some(e=>!e.value||!e.validity.valid)){state.textContent='Проверьте шаги.';return}const token=decisionSerial;run.disabled=true;state.textContent='Расчёт альтернатив…';
    try{decisionWorker=new Worker('global-plan-worker.js');decisionWorker.onmessage=e=>{if(token!==decisionSerial)return;if(e.data.progress){state.textContent='Рассчитано '+e.data.progress.done+' из '+e.data.progress.total;return}decisionWorker.terminate();decisionWorker=null;run.disabled=false;if(e.data.error){state.textContent=e.data.error;return}render(e.data.result);};decisionWorker.onerror=()=>{if(token!==decisionSerial)return;clearRun();state.textContent='Вычислитель недоступен.';};decisionWorker.postMessage({m,p,objective:r.objective,decision:{relative:relative.valueAsNumber,productivity:prod.valueAsNumber,spare:spare.valueAsNumber}});}catch(e){clearRun();state.textContent='Вычислитель недоступен.';}
   };
  }
  function clearJoint(){
   jointSerial++;if(jointWorker){jointWorker.terminate();jointWorker=null}jointGrid.replaceChildren();jointTable.replaceChildren();robustHost.replaceChildren();robustTable.replaceChildren();robustPeriodTable.replaceChildren();robustPeriod.replaceChildren();robustPeriod.disabled=true;robustPeriodCsv.disabled=true;jointCsv.disabled=true;jointRun.disabled=!answer;laborPreset.disabled=!answer||!params?.labor;
   jointStatus.textContent=answer?'Выберите два разных параметра.':'Сначала рассчитайте основной план.';
  }
  function showJoint(r,p){
   const a=sensitivitySpecs[r.keyA],b=sensitivitySpecs[r.keyB],signed=v=>finite(v)?(v>0?'+':'')+fmt(v):'—';
   jointStatus.textContent='Проверено '+r.rows.filter(x=>!x.error).length+' из 9 сочетаний. Строки — '+a.label+' ('+a.unit+'), столбцы — '+b.label+' ('+b.unit+'). Сравнение с базой в центре. Цвет показывает знак изменения цели, не вероятность.';
   const t=document.createElement('table'),h=t.createTHead().insertRow(),body=t.createTBody(),max=Math.max(0,...r.rows.filter(x=>finite(x.delta)).map(x=>Math.abs(x.delta)));
   const addTh=(row,v)=>{const e=document.createElement('th');e.textContent=v;row.append(e);return e};
   addTh(h,a.label+' / '+b.label);for(const x of r.rows.slice(0,3))addTh(h,fmt(x.b)+' '+b.unit);
   for(let i=0;i<3;i++){const tr=body.insertRow(),row=r.rows.slice(i*3,i*3+3);addTh(tr,fmt(row[0].a)+' '+a.unit).scope='row';
    for(const x of row){const td=tr.insertCell();td.textContent=signed(x.delta);td.dataset.jointSign=!finite(x.delta)?'missing':x.delta>1e-9?'positive':x.delta< -1e-9?'negative':'zero';if(x.dirA===0&&x.dirB===0)td.dataset.jointBase='true';td.title='Δ цели, млрд ₽ · '+(x.error||'Оптимум проверен');}
   }
   jointGrid.replaceChildren(t);
   table(jointTable,['Параметр A','Параметр B','Цель, млрд ₽','Δ цели, млрд ₽','Доля спроса последнего периода, %','Δ доли, п. п.','Инвестиции, млрд ₽','Ограничения','Статус'],r.rows.map(x=>[fmt(x.a),fmt(x.b),fmt(x.score),signed(x.delta),fmt(finite(x.alpha)?100*x.alpha:null),signed(x.deltaPP),fmt(x.investment),x.binding?.join('; ')||'—',x.error||(x.clampedA||x.clampedB?'Ограничено диапазоном; оптимум проверен':'Оптимум проверен')]));
   if([r.keyA,r.keyB].includes('laborCap')&&[r.keyA,r.keyB].includes('laborProductivity')){
    const title=document.createElement('h4'),note=document.createElement('p'),host=document.createElement('div'),exp=document.createElement('button');title.textContent='Альтернативы, сохраняющие базовую цель';host.className='table-scroll';exp.type='button';exp.textContent='Скачать сравнение альтернатив CSV';
    robustHost.append(title,note,host);
    try{const a=laborAlternatives(r);note.textContent='Проверено уникальных сочетаний: '+a.verified+'; сохраняют базовую цель: '+a.distinct+'. Показаны недоминируемые варианты внутри проверенной сетки. Меньший лимит труда и меньший требуемый рост производительности — разные допущения, не денежные затраты. Нет универсальной лучшей стратегии.';
     table(host,['Лимит, человеко-лет','Рост производительности, %','Цель, млрд ₽','Δ к базе, млрд ₽','Фиксированный календарь, млрд ₽'],a.frontier.map(x=>[x.cap,x.productivity,x.score,x.delta,x.fixed].map(fmt)));
     exp.onclick=()=>csv('global-labor-alternatives.csv',[['База',2021],['Цель',r.objective],...dynamic.paramRows(p),['Группа','Рост спроса, %','Трудоёмкость'],...m.names.map((n,i)=>[n,p.growth[i],p.labor.intensity[i]]),['Базовая цель',a.baseline],['Проверено',a.verified],['Лимит','Производительность, %','Цель','Δ к базе','Фиксированный календарь'],...a.frontier.map(x=>[x.cap,x.productivity,x.score,x.delta,x.fixed])]);robustHost.append(exp);
    }catch(e){note.textContent='Альтернативы не подтверждены: '+e.message;}
   }
   const u=r.robustness;
   const make=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el};
   const grid=document.createElement('div');grid.className='stress-decomp-summary';
   for(const [label,value] of [['Худший подтверждённый результат с переоптимизацией',fmt(u.adaptiveMin)+' млрд ₽'],['Худший результат допустимого фиксированного календаря',fmt(u.fixedMin)+' млрд ₽'],['Максимальный выигрыш от переоптимизации',fmt(u.maxRegret)+' млрд ₽']]){const item=document.createElement('div');item.append(make('span',label),make('strong',value));grid.append(item)}
   robustHost.append(grid,make('p','Уникальных сочетаний: '+u.unique+' · оптимум подтверждён: '+u.verified+' · исходный календарь допустим: '+u.fixedFeasible+' · превышает инвестиционный лимит: '+u.fixedInvalid+'. При недопустимости календаря его результат не рассчитывается; он не заменяется нулём.'));
   if(u.counts.length){const bars=document.createElement('div');bars.className='rm-composition';for(const c of u.counts){const line=document.createElement('div');line.className='rm-composition-row';const track=document.createElement('div');track.className='rm-composition-track';const fill=document.createElement('div');fill.className='rm-composition-fill';fill.style.width=(100*c.count/u.verified)+'%';track.append(fill);line.append(make('span',c.name),track,make('strong',c.count+' / '+u.verified));bars.append(line)}robustHost.append(make('h4','Связывающие ограничения по всему горизонту'),make('p','Число уникальных подтверждённых сочетаний, где ограничение активно хотя бы в одном периоде. Не вероятность и не оценка реального риска.'),bars)}
   table(robustTable,['Параметр A','Параметр B','Оптимум, млрд ₽','Фиксированный календарь, млрд ₽','Выигрыш переоптимизации, млрд ₽','Превышение инвестиционного лимита, млрд ₽','Статус календаря'],r.rows.map(x=>[fmt(x.a),fmt(x.b),fmt(x.score),fmt(x.fixed?.score),fmt(x.regret),fmt(x.fixed?.budgetGap),x.fixed?.reason||'Нет расчёта']));
   robustPeriod.replaceChildren(...r.rows.map((x,i)=>new Option((i+1)+'. '+fmt(x.a)+' / '+fmt(x.b)+' · '+(x.fixed?.feasible?'допустим':'нет допустимого календаря'),String(i))));
   robustPeriod.value='4';robustPeriod.disabled=false;
   function showPeriods(){
    const x=r.rows[Number(robustPeriod.value)],periods=x?.fixed?.feasible?x.fixed.rows:[];
    table(robustPeriodTable,['Период','Требуемый спрос, млрд ₽','Реализуемый спрос, млрд ₽','Доля, %','Инвестиции, млрд ₽','Импорт, млрд ₽','Доп. человеко-лет','Ограничения'],periods.map(t=>[t.year,fmt(t.requiredDemand),fmt(t.demand),fmt(t.alpha*100),fmt(t.investment),fmt(t.imports),fmt(t.labor),t.binding.join('; ')||'—']));
    if(!periods.length){const note=document.createElement('p');note.textContent=x?.fixed?.reason||'Нет подтверждённого расчёта';robustPeriodTable.append(note)}
   }
   robustPeriod.onchange=showPeriods;showPeriods();robustPeriodCsv.disabled=false;
   robustPeriodCsv.onclick=()=>csv('global-fixed-calendar-periods.csv',[['Цель',r.objective],['Параметр A',r.keyA],['Параметр B',r.keyB],...dynamic.paramRows(p),['Группа','Рост спроса, %','Доп. человеко-лет на млрд ₽'],...m.names.map((n,i)=>[n,p.growth[i],p.labor?.intensity[i]??'']),['A','Единица A','B','Единица B','Статус','Период','Требуемый спрос, млрд руб.','Реализуемый спрос, млрд руб.','Доля спроса','Инвестиции, млрд руб.','Импорт, млрд руб.','Доп. человеко-лет','Ограничения','Источник'],...r.rows.flatMap(x=>(x.fixed?.feasible?x.fixed.rows:[{}]).map(t=>[x.a,a.unit,x.b,b.unit,x.fixed?.reason,t.year,t.requiredDemand,t.demand,t.alpha,t.investment,t.imports,t.labor,t.binding?.join('; '),'https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'])),['Исходный календарь','Группа','Инвестиции, млрд руб.'],...answer.rows.flatMap(t=>t.groups.map(g=>[t.year,g.name,g.investment]))]);
   jointCsv.disabled=false;jointCsv.onclick=()=>csv('global-joint-sensitivity.csv',[['Цель',r.objective],['Параметр A',r.keyA],['Шаг A',r.stepA],['Параметр B',r.keyB],['Шаг B',r.stepB],['Режим',r.mode],...dynamic.paramRows(p),['Группа','Рост спроса, %','Доп. человеко-лет на млрд ₽'],...m.names.map((n,i)=>[n,p.growth[i],p.labor?.intensity[i]??'']),['A','Единица A','B','Единица B','Направление A','Направление B','Ограничено A','Ограничено B','Цель, млрд руб.','Δ цели','Доля спроса','Δ доли, п.п.','Инвестиции','Верхняя граница','Разрыв двойственности','Допуск','Ограничения','Ограничения всего горизонта','Фиксированный календарь: цель','Фиксированный календарь: допустимость','Превышение лимита','Выигрыш переоптимизации','Статус календаря','Ошибка','Источник'],...r.rows.map(x=>[x.a,a.unit,x.b,b.unit,x.dirA,x.dirB,x.clampedA,x.clampedB,x.score,x.delta,x.alpha,x.deltaPP,x.investment,x.upper,x.gap,x.tolerance,x.binding?.join('; '),x.allBinding?.join('; '),x.fixed?.score,x.fixed?.feasible,x.fixed?.budgetGap,x.regret,x.fixed?.reason,x.error,'https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'])]);
  }
  jointRun.onclick=()=>{
   if(!params||!answer)return;clearJoint();const keyA=jointA.value,keyB=jointB.value,stepA=jointStepA.valueAsNumber,stepB=jointStepB.valueAsNumber,mode=jointMode.value,goal=objective.value,p={...params,growth:[...params.growth]};
   try{jointCases(p,keyA,stepA,keyB,stepB,mode)}catch(e){jointStatus.textContent=String(e.message||e);return}
   const token=jointSerial;jointRun.disabled=true;jointStatus.textContent='Проверка девяти сочетаний…';
   try{jointWorker=new Worker('global-plan-worker.js');jointWorker.onmessage=e=>{if(token!==jointSerial)return;if(e.data.progress){jointStatus.textContent='Проверено сочетаний: '+e.data.progress.done+' из '+e.data.progress.total;return}jointWorker.terminate();jointWorker=null;jointRun.disabled=false;if(e.data.error){jointStatus.textContent=e.data.error;return}showJoint(e.data.result,p)};jointWorker.onerror=()=>{if(token!==jointSerial)return;jointWorker.terminate();jointWorker=null;jointRun.disabled=false;jointStatus.textContent='Не удалось выполнить расчёт сочетаний.'};jointWorker.postMessage({m,p,objective:goal,joint:{keyA,keyB,stepA,stepB,mode,originalPlan:answer.rows.map(t=>t.groups.map(g=>g.investment))}})}
   catch(e){jointRun.disabled=false;jointStatus.textContent='Вычислитель недоступен.'}
  };
  for(const e of [jointA,jointB,jointStepA,jointStepB,jointMode])e.onchange=clearJoint;
  function clearSensitivity(){
   sensSerial++;if(sensWorker){sensWorker.terminate();sensWorker=null}sensTable.replaceChildren();sensChart.replaceChildren();sensCsv.disabled=true;sensRun.disabled=!answer;
   sensStatus.textContent=answer?'Выберите параметр и величину изменения.':'Сначала рассчитайте основной оптимальный план.';
  }
  function showSensitivity(r,p){
   const spec=sensitivitySpecs[r.key],base=r.rows[1],signed=v=>finite(v)?(v>0?'+':'')+fmt(v):'—';
   sensStatus.textContent='Проверено вариантов: '+r.rows.filter(x=>!x.error).length+' из '+r.rows.length+' · '+spec.label+' ('+spec.unit+'). '+(base.value===0&&r.mode==='relative'?'Нулевая база: относительное изменение не меняет параметр. Используйте абсолютный шаг.':'Изменяется только выбранный параметр.');
   table(sensTable,['Вариант','Значение параметра','Цель, млрд ₽','Δ цели, млрд ₽','Доля спроса последнего периода, %','Δ доли, п. п.','Инвестиции, млрд ₽','Ограничения последнего периода','Проверка'],r.rows.map(x=>[['Снижение','База','Повышение'][x.dir+1],fmt(x.value),fmt(x.score),signed(x.delta),fmt(finite(x.alpha)?100*x.alpha:null),signed(x.deltaPP),fmt(x.investment),x.binding?.join('; ')||'—',x.error||(!x.changed&&x.dir!==0?'Без изменения':x.clamped?'Ограничено диапазоном; оптимум проверен':'Оптимум проверен')]));
   const max=Math.max(0,...r.rows.filter(x=>finite(x.delta)).map(x=>Math.abs(x.delta)));
   const bars=document.createElement('div');bars.className='stress-signed-bars';
   for(const x of r.rows){const line=document.createElement('div');line.className='stress-signed-row';const name=document.createElement('span'),track=document.createElement('div'),amount=document.createElement('strong'),bar=document.createElement('div');name.textContent=['Снижение','База','Повышение'][x.dir+1]+' · '+fmt(x.value);track.className='stress-signed-track';bar.className='stress-signed-fill';bar.dataset.sign=x.delta<0?'negative':'positive';bar.style.width=(max&&finite(x.delta)?50*Math.abs(x.delta)/max:0)+'%';track.append(bar);amount.textContent=signed(x.delta);line.append(name,track,amount);bars.append(line)}
   sensChart.append(bars);sensCsv.disabled=false;
   sensCsv.onclick=()=>csv('global-plan-sensitivity.csv',[['Цель',r.objective],['Параметр',r.key],['Режим шага',r.mode],['Шаг',r.step],['База','2021, млрд руб.'],...dynamic.paramRows(p),['Группа','Рост спроса, %','Доп. человеко-лет на млрд ₽'],...m.names.map((n,i)=>[n,p.growth[i],p.labor?.intensity[i]??'']),['Вариант','Запрошенное значение','Фактическое значение','Единица','Изменено','Ограничено диапазоном','Цель, млрд руб.','Δ цели, млрд руб.','Доля спроса последнего периода','Δ доли, п.п.','Инвестиции, млрд руб.','Двойственная граница','Разрыв двойственности','Допуск','Ограничения последнего периода','Ошибка','Источник'],...r.rows.map(x=>[x.dir,x.requested,x.value,spec.unit,x.changed,x.clamped,x.score,x.delta,x.alpha,x.deltaPP,x.investment,x.upper,x.gap,x.tolerance,x.binding?.join('; '),x.error,'https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'])]);
  }
  sensRun.onclick=()=>{
   if(!answer||!params)return;
   clearSensitivity();let cases;const key=sensKey.value,step=sensStep.valueAsNumber,mode=sensMode.value,goal=objective.value;
   const p={...params,growth:[...params.growth],labor:params.labor?{...params.labor,intensity:[...params.labor.intensity]}:null};
   try{cases=sensitivityCases(p,key,step,mode)}catch(e){sensStatus.textContent=String(e.message||e);return}
   const token=sensSerial;sensRun.disabled=true;sensStatus.textContent='Пересчёт оптимума по альтернативам…';
   try{sensWorker=new Worker('global-plan-worker.js');sensWorker.onmessage=e=>{if(token!==sensSerial)return;if(e.data.progress){sensStatus.textContent='Проверено вариантов: '+e.data.progress.done+' из '+e.data.progress.total;return}sensWorker.terminate();sensWorker=null;sensRun.disabled=false;if(e.data.error){sensStatus.textContent='Расчёт не подтверждён: '+e.data.error;return}showSensitivity(e.data.result,p)};sensWorker.onerror=()=>{if(token!==sensSerial)return;sensWorker.terminate();sensWorker=null;sensRun.disabled=false;sensStatus.textContent='Не удалось выполнить альтернативный расчёт.'};sensWorker.postMessage({m,p,objective:goal,sensitivity:{key,step,mode}})}
   catch(e){sensStatus.textContent='Вычислитель недоступен.';sensRun.disabled=false}
  };
  for(const e of [sensKey,sensMode,sensStep])e.onchange=clearSensitivity;
  const fmt=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumFractionDigits:4}):'—';
  const table=(host,headers,rows)=>{const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();for(const v of headers){const th=document.createElement('th');th.scope='col';th.textContent=v;h.append(th)}for(const row of rows){const tr=b.insertRow();row.forEach(v=>tr.insertCell().textContent=String(v))}host.replaceChildren(t)};
  function clear(){resetDecision();document.dispatchEvent(new CustomEvent('economic-model-invalidate',{detail:{kind:'global-labor'}}));serial++;if(worker){worker.terminate();worker=null}answer=null;clearSensitivity();clearJoint();for(const e of [results,details,comparison,chart,metrics,timeline,investmentHost,targetHost,laborHost])e.replaceChildren();investmentStatus.textContent='';investmentCsv.disabled=true;investmentFocus.disabled=true;investmentFocus.replaceChildren();select.replaceChildren();select.disabled=true;download.disabled=true;button.disabled=!params;status.textContent=params?'Параметры готовы. Нажмите «Рассчитать оптимум».':'Сначала задайте допустимые параметры многолетней модели.'}
  function setParams(p){params=p?{...p,growth:[...p.growth]}:null;clear()}
  function detail(){if(!answer)return;const r=answer.rows.find(r=>r.year===Number(select.value));if(!r)return;table(details,['Группа продукции','Требуемый прирост','Доступный прирост','Реализуемый прирост','Инвестиции','Мощность следующего периода'],r.groups.map(g=>[g.name,...[g.required,g.available,g.realized,g.investment,g.nextExtra].map(fmt)]))}
  function renderSchedule(){
   investmentHost.replaceChildren();investmentCsv.disabled=true;
   if(!answer)return;
   const d=investmentSchedule(answer),chosen=investmentFocus.value,groups=chosen===''?d.groups:d.groups.filter(g=>String(g.i)===chosen);
   investmentStatus.textContent='Инвестиции до последнего выпуска: '+fmt(d.total)+' млрд ₽ · неиспользованный лимит до последнего выпуска: '+fmt(d.unused)+' млрд ₽. Последний период: инвестиции равны нулю по постановке задачи; его лимит не включён в показатель неиспользованных средств.';
   const t=document.createElement('table'),h=t.createTHead().insertRow(),body=t.createTBody();
   const th=label=>{const e=document.createElement('th');e.scope='col';e.textContent=label;h.append(e)};
   th('Группа');for(const r of d.periods)th('Период '+r.year);th('Всего, млрд ₽');
   for(const g of groups){const tr=body.insertRow(),name=document.createElement('th');name.scope='row';name.textContent=g.name;tr.append(name);
    for(const v of g.values){const cell=tr.insertCell();cell.textContent=fmt(v);cell.dataset.planBand=v===0?'0':String(1+Math.min(4,Math.floor(5*v/d.max)));cell.title='Инвестиции, млрд ₽: '+fmt(v)}
    tr.insertCell().textContent=fmt(g.total);
   }
   for(const [label,values,total] of [['Всего инвестировано',d.periods.map(r=>r.invested),d.total],['Неиспользованный лимит',d.periods.map((r,i)=>i===d.periods.length-1?null:r.unused),d.unused]]){
    const tr=body.insertRow(),name=document.createElement('th');name.scope='row';name.textContent=label;tr.append(name);for(const v of [...values,total])tr.insertCell().textContent=fmt(v);
   }
   investmentHost.append(t);
   investmentCsv.disabled=false;investmentCsv.onclick=()=>csv('global-investment-calendar.csv',[['Период','Группа','Инвестиции, млрд руб.','Всего по группе, млрд руб.','Инвестиции периода, млрд руб.','Неиспользованный лимит до последнего выпуска, млрд руб.','Доля реализуемого спроса','Связывающие ограничения','Цель','База','Источник'],...groups.flatMap(g=>d.periods.map((r,i)=>[r.year,g.name,g.values[i],g.total,r.invested,i===d.periods.length-1?null:r.unused,r.alpha,r.binding.join('; '),answer.objective,'2021','https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx']))]);
  }
  function renderTimeline(r){
   timeline.replaceChildren();
   const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),w=900,h=320;svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('width',w);svg.setAttribute('role','img');svg.setAttribute('aria-label','Доля реализуемого спроса по периодам и стратегиям');
   const add=(tag,attrs,text,parent=svg)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;parent.append(e);return e};
   const colors=['#327b97','#ad7845','#8568a5','#006c69'],X=i=>70+775*i/Math.max(1,r.rows.length-1),Y=v=>245-200*v;
   add('rect',{width:w,height:h,fill:'#fff'});add('text',{x:15,y:24,'font-size':16,'font-weight':'bold',fill:'#173e52'},'Реализуемая доля дополнительного спроса, %');
   for(const v of [0,.25,.5,.75,1]){add('line',{x1:70,x2:845,y1:Y(v),y2:Y(v),stroke:'#d5e0e2'});add('text',{x:60,y:Y(v)+4,'text-anchor':'end','font-size':12,fill:'#405960'},100*v+'%')}
   for(const [i,row] of r.rows.entries())add('text',{x:X(i),y:267,'text-anchor':'middle','font-size':11,fill:'#405960'},row.year);
   for(const [j,v] of r.variants.entries()){
    const color=colors[j%colors.length];add('polyline',{points:v.fractions.map((a,i)=>X(i)+','+Y(a)).join(' '),fill:'none',stroke:color,'stroke-width':v.id==='global'?3:2,'stroke-dasharray':v.id==='global'?'none':'6 3'});
    for(const [i,a] of v.fractions.entries()){const point=add('circle',{cx:X(i),cy:Y(a),r:3,fill:color});add('title',{},v.label+' · период '+r.rows[i].year+' · '+fmt(a*100)+'%',point)}
   }
   add('text',{x:70,y:290,'font-size':12,fill:'#405960'},'Условные периоды, не календарные годы.');
   timeline.append(svg);const legend=document.createElement('div');legend.className='global-timeline-legend';
   for(const [j,v] of r.variants.entries()){const item=document.createElement('span'),key=document.createElement('b');key.style.background=colors[j%colors.length];item.append(key,document.createTextNode(v.label));legend.append(item)}
   timeline.append(legend);
  }
  function show(r,p){
   const gaps=targetGaps(r);let labor=null;try{labor=laborAccounting(m,p,r)}catch(e){laborHost.textContent='Трудовой баланс не подтверждён: '+e.message;}
   answer=r;button.disabled=false;select.disabled=false;download.disabled=false;
   for(const el of [sensKey,jointA,jointB])el.replaceChildren(...Object.entries(sensitivitySpecs).filter(([key])=>!laborKey(key)||p.labor).map(([key,spec])=>new Option(spec.label+' · '+spec.unit,key)));jointB.value='importLimit';clearSensitivity();clearJoint();
   status.textContent='Оптимум проверен: '+r.variables+' переменных, '+r.constraints+' ограничений; '+r.iterations+' итераций. Условные расчёты, не прогноз.';
   for(const [label,value] of [['Значение цели, млрд ₽',fmt(r.score)],['Двойственная верхняя граница, млрд ₽',fmt(r.upper)],['Абсолютный разрыв двойственности, млрд ₽',fmt(r.dualityGap)],['Допуск проверки цели, млрд ₽',fmt(r.tolerance)]]){const d=document.createElement('div'),b=document.createElement('b'),s=document.createElement('span');d.className='metric';b.textContent=value;s.textContent=label;d.append(b,s);metrics.append(d)}
   table(results,['Период','Доля спроса, %','Реализуемый конечный спрос, млрд ₽','Прирост валового выпуска, млрд ₽','Импорт, млрд ₽','Доп. человеко-лет','Инвестиции, млрд ₽','Неисп. лимит, млрд ₽','Связывающие ограничения'],r.rows.map(x=>[x.year,...[100*x.alpha,x.actualDemand,x.realized,x.imports,x.labor,x.investment,x.unusedInvestment].map(fmt),x.binding.join('; ')||'—']));
   const title=document.createElement('h3');title.textContent='Достижение целей по группам продукции';const note=document.createElement('p');note.textContent='Накопленный неудовлетворённый дополнительный конечный спрос: '+fmt(gaps.gap)+' млрд ₽. Единая доля исполнения спроса во всех группах; разница не является потерей ВВП. Условные периоды, не прогноз.';const gt=document.createElement('div');gt.className='table-scroll';targetHost.append(title,note,gt);table(gt,['Группа продукции','Цель за горизонт, млрд ₽','Реализуемый спрос, млрд ₽','Разрыв, млрд ₽','Разрыв последнего периода, млрд ₽'],gaps.groups.map(g=>[g.name,...[g.target,g.actual,g.gap,g.terminalGap].map(fmt)]));
   if(labor){
    const h=document.createElement('h3'),note=document.createElement('p'),periodTable=document.createElement('div'),demandTable=document.createElement('div'),prodTable=document.createElement('div'),exportBtn=document.createElement('button');
    h.textContent='Трудовой баланс сценария';note.textContent='Дополнительные человеко-лет за горизонт: потребность '+fmt(labor.target)+', используется '+fmt(labor.actual)+', разрыв '+fmt(labor.gap)+'. Пользовательские коэффициенты и условный рост производительности; не часы труда и не наблюдаемая занятость. Разрыв не равен дефициту кадров. Две таблицы показывают один и тот же труд с разных сторон — их нельзя складывать.';
    for(const el of [periodTable,demandTable,prodTable])el.className='table-scroll';
    const dh=document.createElement('h4'),ph=document.createElement('h4');dh.textContent='По группам конечного спроса';ph.textContent='По производящим группам';
    exportBtn.type='button';exportBtn.id='global-labor-export';exportBtn.textContent='Скачать трудовой баланс CSV';
    laborHost.append(h,note,periodTable,dh,demandTable,ph,prodTable,exportBtn);
    table(periodTable,['Период','Потребность','Использовано','Разрыв','Неисп. лимит','Прямые','Косвенные'],labor.periods.map(a=>[a.year,...[a.target,a.actual,a.gap,a.unusedCap,a.direct,a.indirect].map(fmt)]));
    table(demandTable,['Группа спроса','Потребность','Использовано','Разрыв','Прямые','Косвенные'],labor.demand.map(a=>[a.name,...[a.target,a.actual,a.gap,a.direct,a.indirect].map(fmt)]));
    table(prodTable,['Производящая группа','Потребность','Использовано','Разрыв'],labor.producing.map(a=>[a.name,...[a.target,a.actual,a.gap].map(fmt)]));
    if(meta&&typeof EconomicModelEvidence!=='undefined'){
     const ai=EconomicModelEvidence.attach(exportBtn,()=>answer===r?laborEvidence(m,p,r,meta):null,status);
     ai.textContent='Подготовить трудовую диагностику для ИИ';
    }
    exportBtn.onclick=()=>csv('global-labor-accounting.csv',[['Единица','Дополнительные человеко-лет'],['База',2021],...dynamic.paramRows(p),['Группа','Коэффициент'],...m.names.map((name,i)=>[name,p.labor.intensity[i]]),['Период','Потребность','Использовано','Разрыв','Неисп. лимит','Прямые','Косвенные'],...labor.periods.map(a=>[a.year,a.target,a.actual,a.gap,a.unusedCap,a.direct,a.indirect]),['Период','Группа спроса','Потребность','Использовано','Разрыв','Прямые','Косвенные'],...labor.periods.flatMap(a=>a.demand.map(g=>[a.year,g.name,g.target,g.actual,g.gap,g.direct,g.indirect])),['Период','Производящая группа','Потребность','Использовано','Разрыв'],...labor.periods.flatMap(a=>a.producing.map(g=>[a.year,g.name,g.target,g.actual,g.gap]))]);
   }
   if(labor)mountDecision(r,p);
   table(comparison,['Стратегия','Значение выбранной цели, млрд ₽','Спрос в последнем периоде, млрд ₽','Инвестиции до последнего выпуска, млрд ₽'],r.variants.map(v=>[v.label,...[v.score,v.terminal,v.investment].map(fmt)]));
   select.replaceChildren(...r.rows.map(x=>new Option('Период '+x.year,String(x.year))));select.value=String(r.rows.at(-1).year);detail();
   investmentFocus.replaceChildren(new Option('Все группы',''),...m.names.map((n,i)=>new Option(n,String(i))));investmentFocus.disabled=false;renderSchedule();renderTimeline(r);
   for(const v of r.variants){const d=document.createElement('div'),text=document.createElement('p'),track=document.createElement('div'),fill=document.createElement('div');d.className='dyn-bars';text.textContent=v.label+': '+fmt(v.score)+' млрд ₽';track.className='budget-bar-track';fill.className='budget-bar-fill';fill.style.width=(r.score>0?Math.min(100,v.score/r.score*100):0)+'%';track.append(fill);d.append(text,track);chart.append(d)}
   if(typeof chartTools==='function')chartTools(chart,'Доля реализуемого спроса по стратегиям','%',r.rows.map(x=>x.year),r.variants.map(v=>({name:v.label,code:v.id,values:v.fractions.map(a=>a*100)})),{periodLabel:'Условный период',territory:'Россия · условные периоды от базы 2021',source:'Росстат, баланс 2021; условные параметры, не прогноз',url:'https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'});
   download.onclick=()=>csv('global-investment-plan.csv',[['Модель','Условный баланс 2021, млрд руб.'],['Цель',r.objective],['Версия',typeof version!=='undefined'?version:''],...dynamic.paramRows(p),['Группа','Рост спроса, %','Доп. человеко-лет на млрд ₽'],...m.names.map((n,i)=>[n,p.growth[i],p.labor?.intensity[i]??'']),['Значение цели',r.score],['Двойственная граница',r.upper],['Разрыв двойственности',r.dualityGap],['Допуск цели',r.tolerance],['Макс. нарушение денежных ограничений, млрд руб.',r.maxViolation],['Период','Доля спроса','Импорт, млрд руб.','Доп. человеко-лет','Инвестиции, млрд руб.'],...r.rows.map(x=>[x.year,x.alpha,x.imports,x.labor,x.investment]),['Период','Группа','Требуемый прирост','Доступный прирост','Реализуемый прирост','Инвестиции','Доп. мощность','Мощность следующего периода'],...r.rows.flatMap(x=>x.groups.map(g=>[x.year,g.name,g.required,g.available,g.realized,g.investment,g.extra,g.nextExtra])),['Стратегия','Цель','Спрос в последнем периоде','Инвестиции до последнего выпуска'],...r.variants.map(v=>[v.label,v.score,v.terminal,v.investment])]);
  }
  button.addEventListener('click',()=>{
   if(!params)return;clear();const token=serial,p={...params,growth:[...params.growth]},goal=objective.value;button.disabled=true;status.textContent='Решение линейной задачи…';
   try{worker=new Worker('global-plan-worker.js');worker.onmessage=e=>{if(token!==serial)return;worker.terminate();worker=null;if(e.data.error){status.textContent='Оптимум не подтверждён: '+e.data.error;button.disabled=false;return}show(e.data.result,p)};worker.onerror=()=>{if(token!==serial)return;worker.terminate();worker=null;status.textContent='Не удалось выполнить расчёт. Проверьте доступность скрипта и параметры.';button.disabled=false};worker.postMessage({m,p,objective:goal})}
   catch(e){status.textContent='В этом браузере не удалось запустить фоновый вычислитель.';button.disabled=false}
  });
  objective.addEventListener('change',clear);select.addEventListener('change',detail);investmentFocus.addEventListener('change',renderSchedule);clear();return {setParams};
 }
 return {problem,solve,mount,laborAccounting,laborEvidence,laborAlternatives,decisionScreen,decisionEvidence,decisionResearch,targetGaps,investmentSchedule,sensitivityCases,sensitivity,jointCases,jointSensitivity,fixedSchedule,robustness,bottleneck};
})();
if(typeof module!=='undefined')module.exports=GlobalPlan;
