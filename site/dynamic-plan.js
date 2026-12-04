/* Multi-period incremental capacity scenario over the domestic 2021 IO balance.
   Base quantities are million RUB; scenario output and spending are billion RUB.
   Baseline production and replacement of baseline capital are assumed maintained externally. */
const DynamicPlan=(()=>{
 const sum=a=>a.reduce((s,v)=>s+v,0), finite=Number.isFinite;
 // One-period optimum: maximize a common feasible demand fraction, then minimize expenditure.
 function allocateNext(required,capacity,investment,kappa,importNeed,importLimit,otherUpper=1){
  const n=required.length;
  if(!n||capacity.length!==n||[...required,...capacity,investment,importNeed,importLimit].some(v=>!finite(v)||v<0)||!finite(kappa)||kappa<=0||!finite(otherUpper)||otherUpper<0||otherUpper>1)throw Error('Invalid allocation');
  const upper=Math.min(otherUpper,importNeed>0?Math.min(1,importLimit/importNeed):1);
  const amounts=a=>required.map((v,i)=>kappa*Math.max(0,a*v-capacity[i]));
  const cost=a=>sum(amounts(a));
  let lo=0,hi=upper;
  if(cost(upper)<=investment)lo=upper;
  else for(let i=0;i<64;i++){const mid=(lo+hi)/2;if(cost(mid)<=investment)lo=mid;else hi=mid}
  const invest=amounts(lo);
  if(sum(invest)>investment+1e-8*Math.max(1,investment))throw Error('Allocation exceeds budget');
  return {alpha:lo,invest,used:sum(invest),upper};
 }
 function validateLabor(labor,n){
  if(labor==null)return;
  if(!finite(labor.cap)||labor.cap<0||labor.cap>1e9||!finite(labor.productivity)||labor.productivity< -10||labor.productivity>20||!Array.isArray(labor.intensity)||labor.intensity.length!==n||labor.intensity.some(v=>!finite(v)||v<0||v>1e6))throw Error('Invalid labor assumptions');
 }
 function laborNeed(required,labor,period){
  if(labor==null)return null;
  const factor=(1+labor.productivity/100)**period;
  return sum(required.map((v,i)=>v*labor.intensity[i]/factor));
 }
 function laborUpper(required,labor,period){
  const need=laborNeed(required,labor,period);
  return need>0?Math.min(1,labor.cap/need):1;
 }
 function paramRows(p){
  return [...Object.entries(p).filter(([k])=>!['growth','labor'].includes(k)),
   ['Трудовое ограничение',p.labor?'включено':'выключено'],
   ...(p.labor?[['Лимит дополнительных человеко-лет',p.labor.cap],['Рост производительности, % за период',p.labor.productivity],...(p.labor.sources||[]).map((source,i)=>['Источник коэффициента группы '+(i+1),source])]:[])];
 }
 function calculate(m,p){
  const n=m.names.length;
  if(!n||[m.output,m.demand,m.imports].some(v=>!Array.isArray(v)||v.length!==n||v.some(x=>!finite(x)||x<0))||m.output.some(v=>v<=0)||!Array.isArray(m.effects)||m.effects.length!==n||m.effects.some(r=>r.length!==n||r.some(v=>!finite(v)||v<0)))throw Error('Invalid balance');
  const limits={years:[1,15],spare:[0,100],investment:[0,100000],capitalRatio:[.1,20],depreciation:[0,100],importLimit:[0,100000]};
  if(Object.entries(limits).some(([k,[lo,hi]])=>!finite(p[k])||p[k]<lo||p[k]>hi)||!Number.isInteger(p.years)||!Array.isArray(p.growth)||p.growth.length!==n||p.growth.some(v=>!finite(v)||v<0||v>20)||!['output','gap','maximin'].includes(p.allocation))throw Error('Invalid parameters');
  validateLabor(p.labor,n);
  const base=m.output.map(v=>v/1000), spare=base.map(v=>v*p.spare/100);
  let extra=base.map(()=>0);const years=[];
  for(let year=1;year<=p.years;year++){
   const shock=p.growth.map(v=>Math.pow(1+v/100,year)-1);
   const demand=m.demand.map((v,j)=>v*shock[j]/1000);
   const required=m.effects.map(row=>sum(row.map((v,j)=>v*shock[j]/1000)));
   const requiredImport=sum(m.imports.map((v,j)=>v*shock[j]/1000));
   const available=extra.map((v,i)=>v+spare[i]);
   const ratios=required.map((v,i)=>v>0?available[i]/v:Infinity);
   const importRatio=requiredImport>0?p.importLimit/requiredImport:Infinity;
   const requiredLabor=laborNeed(required,p.labor,year),laborRatio=laborUpper(required,p.labor,year);
   const alpha=Math.min(1,importRatio,laborRatio,...ratios);
   const realized=required.map(v=>v*alpha),actualDemand=demand.map(v=>v*alpha);
   // Investment chosen after this year's production and commissioned next year.
   const retained=extra.map(v=>v*(1-p.depreciation/100));
   const nextShock=p.growth.map(v=>Math.pow(1+v/100,year+1)-1);
   const nextRequired=m.effects.map(row=>sum(row.map((v,j)=>v*nextShock[j]/1000)));
   const gaps=nextRequired.map((v,i)=>Math.max(0,v-spare[i]-retained[i]));
   const weights=p.allocation==='gap'?gaps:base;
   const totalWeight=sum(weights);
   const nextImport=sum(m.imports.map((v,j)=>v*nextShock[j]/1000));
   const optimal=allocateNext(nextRequired,retained.map((v,i)=>v+spare[i]),p.investment,p.capitalRatio,nextImport,p.importLimit,laborUpper(nextRequired,p.labor,year+1));
   const invest=p.allocation==='maximin'?optimal.invest:weights.map(v=>totalWeight>0?p.investment*v/totalWeight:0);
   const achievedNext=Math.min(1,laborUpper(nextRequired,p.labor,year+1),nextImport>0?p.importLimit/nextImport:Infinity,...nextRequired.map((v,i)=>v>0?(spare[i]+retained[i]+invest[i]/p.capitalRatio)/v:Infinity));
   if(achievedNext>optimal.alpha+1e-8||p.allocation==='maximin'&&Math.abs(achievedNext-optimal.alpha)>1e-8)throw Error('Next-period optimality check failed');
   const next=retained.map((v,i)=>v+invest[i]/p.capitalRatio);
   const groups=m.names.map((name,i)=>({name,demand:demand[i],actualDemand:actualDemand[i],required:required[i],realized:realized[i],available:available[i],extra:extra[i],invest:invest[i],nextExtra:next[i],shortfall:Math.max(0,required[i]-available[i]),binding:required[i]>0&&Math.abs(ratios[i]-alpha)<1e-9&&alpha<1}));
   const row={year,alpha,requiredLabor,actualLabor:requiredLabor===null?null:requiredLabor*alpha,laborBinding:requiredLabor>0&&alpha<1&&Math.abs(laborRatio-alpha)<1e-9,nextAlpha:achievedNext,nextUpper:optimal.alpha,required:sum(required),realized:sum(realized),demand:sum(demand),actualDemand:sum(actualDemand),requiredImport,actualImport:requiredImport*alpha,investment:sum(invest),unusedInvestment:Math.max(0,p.investment-sum(invest)),available:sum(available),importBinding:requiredImport>0&&alpha<1&&Math.abs(importRatio-alpha)<1e-9,groups};
   if(groups.some(g=>g.realized>g.available+1e-7*Math.max(1,g.available))||row.actualImport>p.importLimit+1e-7*Math.max(1,p.importLimit)||row.investment>p.investment+1e-7*Math.max(1,p.investment)||p.labor&&row.actualLabor>p.labor.cap+1e-7*Math.max(1,p.labor.cap)||!finite(row.realized))throw Error('Scenario feasibility failed');
   years.push(row);extra=next;
  }
  return years;
 }
 function compare(m,p){
  const variants=[
   {id:'output',label:'Пропорционально выпуску',p:{...p,allocation:'output'}},
   {id:'gap',label:'Пропорционально разрывам',p:{...p,allocation:'gap'}},
   {id:'maximin',label:'Максимум доли в следующем периоде',p:{...p,allocation:'maximin'}}
  ];
  return variants.map(v=>({id:v.id,label:v.label,rows:calculate(m,v.p)}));
 }
 function sensitivity(m,p){
  const specs=[['investment','Инвестиционный лимит'],['importLimit','Импортный лимит'],['capitalRatio','Капиталоёмкость'],['depreciation','Выбытие мощностей']];
  const limits={investment:[0,100000],importLimit:[0,100000],capitalRatio:[.1,20],depreciation:[0,100]};
  const baseline=calculate(m,p).at(-1).alpha;
  return specs.flatMap(([key,label])=>[-1,1].map(dir=>{
   // A zero baseline has no relative perturbation; keep it explicitly marked.
   const [min,max]=limits[key],value=Math.min(max,Math.max(min,p[key]*(1+dir*.25)));
   const rows=calculate(m,{...p,[key]:value}),last=rows.at(-1);
   return {key,label,dir,base:p[key],value,changed:value!==p[key],alpha:last.alpha,deltaPP:(last.alpha-baseline)*100,realized:last.realized};
  }));
 }
 // Exact one-period maximin via monotone budget feasibility.
 function capitalMaximin(retained,target,budget){
  if(!Array.isArray(retained)||!Array.isArray(target)||!target.length||retained.length!==target.length||[...retained,...target,budget].some(v=>!finite(v)||v<0))throw Error('Некорректные ограничения инвестиций');
  const required=a=>target.map((v,i)=>Math.max(0,a*v-retained[i]));
  const cost=a=>sum(required(a));
  let lo=0,hi=1;
  if(cost(1)<=budget)lo=1;
  else for(let j=0;j<64;j++){const mid=(lo+hi)/2;if(cost(mid)<=budget)lo=mid;else hi=mid;}
  const invest=required(lo),used=sum(invest);
  const alpha=Math.min(1,...target.map((v,i)=>v>0?(retained[i]+invest[i])/v:1));
  if(used>budget+1e-8*Math.max(1,budget)||Math.abs(alpha-lo)>1e-8||hi-lo>1e-8&&lo!==1)throw Error('Не подтверждён максимум общей доли');
  return {alpha,invest,used,upper:lo===1?1:hi};
 }
 // Capital stock is a user-calibrated proxy in base-year valuation, not observed assets.
 function capitalReproduction(m,p){
  const n=m.names?.length;
  if(!Number.isInteger(n)||n<1||n>100||new Set(m.names).size!==n||![m.output,m.demand].every(v=>Array.isArray(v)&&v.length===n&&v.every(x=>finite(x)&&x>=0))||m.output.some(v=>v<=0)||!Array.isArray(m.effects)||m.effects.length!==n||m.effects.some(r=>!Array.isArray(r)||r.length!==n||r.some(v=>!finite(v)||v<0)))throw Error('Некорректный баланс');
  if(!Number.isInteger(p.years)||p.years<1||p.years>15||!finite(p.budget)||p.budget<0||p.budget>1e7||!['ratio','depreciation','growth'].every(k=>Array.isArray(p[k])&&p[k].length===n)||p.ratio.some(v=>!finite(v)||v<.1||v>20)||p.depreciation.some(v=>!finite(v)||v<0||v>100)||p.growth.some(v=>!finite(v)||v<0||v>20))throw Error('Некорректные допущения капитала');
  const strategy=p.strategy??'maintenance';if(!['maintenance','maximin'].includes(strategy))throw Error('Неизвестная стратегия');
  const output=m.output.map(v=>v/1000),initial=output.map((v,i)=>v*p.ratio[i]);
  let funded=[...initial],ideal=[...initial];const rows=[];
  const proportional=(needs,budget)=>{const total=sum(needs),factor=total>0?Math.min(1,budget/total):0;return needs.map(v=>v*factor);};
  for(let year=1;year<=p.years;year++){
   const shock=p.growth.map(v=>(1+v/100)**year-1);
   const targetOutput=output.map((v,i)=>v+sum(m.effects[i].map((c,j)=>c*shock[j]/1000)));
   const target=targetOutput.map((v,i)=>v*p.ratio[i]);
   const retained=funded.map((v,i)=>v*(1-p.depreciation[i]/100)),idealRetained=ideal.map((v,i)=>v*(1-p.depreciation[i]/100));
   // First restore baseline stock, then fund remaining target including previously commissioned expansion.
   const maintenance=retained.map((v,i)=>Math.max(0,initial[i]-v));
   const expansion=retained.map((v,i)=>Math.max(0,target[i]-v-maintenance[i]));
   const optimum=capitalMaximin(retained,target,p.budget);
   let first,second;
   if(strategy==='maintenance'){first=proportional(maintenance,p.budget);second=proportional(expansion,Math.max(0,p.budget-sum(first)));}
   else{first=optimum.invest.map((v,i)=>Math.min(v,maintenance[i]));second=optimum.invest.map((v,i)=>Math.max(0,v-first[i]));}
   const groups=m.names.map((name,i)=>{
    const replacement=funded[i]-retained[i],idealInvestment=Math.max(0,target[i]-idealRetained[i]),required=maintenance[i]+expansion[i],invest=first[i]+second[i],end=retained[i]+invest;
    return {name,ratio:p.ratio[i],depreciation:p.depreciation[i],growth:p.growth[i],start:funded[i],replacement,retained:retained[i],target:target[i],targetOutput:targetOutput[i],maintenance:maintenance[i],expansion:expansion[i],required,idealInvestment,invest,maintenanceFunded:first[i],expansionFunded:second[i],end,capacity:end/p.ratio[i],capitalGap:Math.max(0,target[i]-end),baselineGap:Math.max(0,initial[i]-end)};
   });
   const total=k=>sum(groups.map(g=>g[k])),invest=total('invest'),required=total('required');
   const alpha=Math.min(1,...groups.map(g=>g.targetOutput>0?g.capacity/g.targetOutput:1));
   if(groups.some(g=>!Object.values(g).slice(1).every(finite)||g.end<0||g.invest>g.required+1e-8*Math.max(1,g.required)||Math.abs(g.end-g.start+g.replacement-g.invest)>1e-8*Math.max(1,g.end,g.start))||invest>p.budget+1e-8*Math.max(1,p.budget))throw Error('Проверка воспроизводства не пройдена');
   if(alpha>optimum.alpha+1e-8||strategy==='maximin'&&Math.abs(alpha-optimum.alpha)>1e-8)throw Error('Не подтверждена оптимальность распределения');
   rows.push({year,groups,alpha,localOptimum:optimum.alpha,required,invest,idealInvestment:total('idealInvestment'),replacement:total('replacement'),maintenance:total('maintenance'),expansion:total('expansion'),capitalGap:total('capitalGap'),baselineGap:total('baselineGap'),budget:p.budget,unusedBudget:Math.max(0,p.budget-invest),targetOutput:total('targetOutput'),balancedCapacity:alpha*total('targetOutput')});
   funded=groups.map(g=>g.end);ideal=groups.map((g,i)=>idealRetained[i]+g.idealInvestment);
  }
  return {initial,rows,strategy,totalInvestment:sum(rows.map(r=>r.invest)),totalIdealInvestment:sum(rows.map(r=>r.idealInvestment)),finalGap:rows.at(-1).capitalGap};
 }
 // Horizon-wide LP: maximize a weighted sum of end-period balanced capacity fractions.
 // Each sector's full capital stock depreciates at its own rate.
 function capitalHorizon(m,p,objective,solve){
  if(!['cumulative','terminal'].includes(objective)||typeof solve!=='function')throw Error('Некорректная цель оптимизации');
  const reference=capitalReproduction(m,{...p,strategy:'maintenance'}),local=capitalReproduction(m,{...p,strategy:'maximin'});
  const n=m.names.length,T=p.years;
  if(n>25||T>10)throw Error('Оптимизация доступна для не более 25 групп и 10 периодов');
  const B=p.budget,retention=p.depreciation.map(v=>1-v/100),initial=reference.initial;
  const labor=p.fullLabor??null;
  if(labor!==null&&(!finite(labor.cap)||labor.cap<0||labor.cap>1e12||!Array.isArray(labor.intensity)||labor.intensity.length!==n||labor.intensity.some(v=>!finite(v)||v<0||v>1e9)||!labor.intensity.some(v=>v>0)||!Array.isArray(labor.productivity)||labor.productivity.length!==n||labor.productivity.some(v=>!finite(v)||v< -10||v>20)))throw Error('Некорректные допущения полного труда');
  const laborPeriods=reference.rows.map((r,t)=>{
   if(!labor)return {need:null,upper:1,coefficients:null};
   const coefficients=labor.intensity.map((v,i)=>v/(1+labor.productivity[i]/100)**(t+1));
   const need=sum(r.groups.map((g,i)=>g.targetOutput*coefficients[i]));
   if(!finite(need))throw Error('Некорректная потребность в труде');
   return {need,upper:need>0?Math.min(1,labor.cap/need):1,coefficients};
  });
  const imports=p.fullImports??null;
  if(imports!==null&&(!finite(imports.cap)||imports.cap<0||imports.cap>1e7||!Array.isArray(imports.intensity)||imports.intensity.length!==n||imports.intensity.some(v=>!finite(v)||v<0||v>1)||!Array.isArray(imports.reduction)||imports.reduction.length!==n||imports.reduction.some(v=>!finite(v)||v<0||v>50)))throw Error('Некорректные допущения импорта');
  const importPeriods=reference.rows.map((r,t)=>{
   if(!imports)return {need:null,upper:1,coefficients:null};
   const coefficients=imports.intensity.map((v,i)=>v*(1-imports.reduction[i]/100)**(t+1));
   const need=sum(r.groups.map((g,i)=>g.targetOutput*coefficients[i]));
   if(!finite(need))throw Error('Некорректная потребность в импорте');
   return {need,upper:need>0?Math.min(1,imports.cap/need):1,coefficients};
  });
  const idx=(t,i)=>T+t*n+i,size=T+T*n;
  const A=[],b=[],labels=[],row=()=>Array(size).fill(0);
  const add=(a,v,label)=>{A.push(a);b.push(v);labels.push(label)};
  for(let t=0;t<T;t++){
   const limit=row();limit[t]=1;add(limit,Math.min(laborPeriods[t].upper,importPeriods[t].upper),'alpha/resources:'+t);
   const budget=row();for(let i=0;i<n;i++)budget[idx(t,i)]=1;add(budget,B>0?1:0,'budget:'+t);
   for(let i=0;i<n;i++){
    const target=reference.rows[t].groups[i].target,base=initial[i]*retention[i]**(t+1),scale=Math.max(1,target,base,B);
    const c=row();c[t]=target/scale;
    for(let j=0;j<=t;j++)c[idx(j,i)]=-B/scale*retention[i]**(t-j);
    add(c,base/scale,'capital:'+t+':'+i);
   }
  }
  const weights=reference.rows.map((r,t)=>objective==='terminal'&&t!==T-1?0:r.targetOutput);
  const weightScale=Math.max(1,sum(weights)),c=[...weights.map(v=>v/weightScale),...Array(T*n).fill(0)];
  const lp=solve(A,b,c,{signed:true,fast:true});
  if(!lp||!Array.isArray(lp.x)||lp.x.length!==size||lp.x.some(v=>!finite(v)||v< -1e-8)||![lp.objective,lp.dualObjective,lp.gap].every(finite))throw Error('Некорректное решение оптимизатора');
  let stock=[...initial];const rows=[];
  const tolerance=2e-6*Math.max(1,weightScale);
  for(let t=0;t<T;t++){
   const groups=m.names.map((name,i)=>{
    const start=stock[i],retained=start*retention[i],investment=Math.max(0,lp.x[idx(t,i)]*B),end=retained+investment,target=reference.rows[t].groups[i].target,targetOutput=reference.rows[t].groups[i].targetOutput;
    return {name,start,retained,replacement:start-retained,investment,end,target,targetOutput,capacity:end/p.ratio[i],gap:Math.max(0,target-end)};
   });
   const investment=sum(groups.map(g=>g.investment)),capacityUpper=Math.min(1,...groups.map(g=>g.target>0?g.end/g.target:1)),alpha=Math.min(capacityUpper,laborPeriods[t].upper,importPeriods[t].upper);
   const laborUsed=labor?laborPeriods[t].need*alpha:null,importUsed=imports?importPeriods[t].need*alpha:null;
   if(imports&&importUsed>imports.cap+1e-6*Math.max(1,imports.cap))throw Error('Нарушен импортный лимит');
   if(labor&&laborUsed>labor.cap+1e-6*Math.max(1,labor.cap))throw Error('Нарушено трудовое ограничение');
   if(investment>B+1e-6*Math.max(1,B)||lp.x[t]>alpha+1e-6||groups.some(g=>!Object.values(g).slice(1).every(finite)||Math.abs(g.end-g.retained-g.investment)>1e-8*Math.max(1,g.end)))throw Error('Нарушена допустимость инвестиционного календаря');
   const targetOutput=reference.rows[t].targetOutput;
   rows.push({year:t+1,alpha,capacityUpper,laborUpper:laborPeriods[t].upper,laborNeed:laborPeriods[t].need,laborUsed,laborBinding:!!labor&&alpha<1&&Math.abs(alpha-laborPeriods[t].upper)<1e-8,importNeed:importPeriods[t].need,importUsed,importUpper:importPeriods[t].upper,importBinding:!!imports&&alpha<1&&Math.abs(alpha-importPeriods[t].upper)<1e-8,investment,targetOutput,balancedCapacity:alpha*targetOutput,gap:sum(groups.map(g=>g.gap)),groups});
   stock=groups.map(g=>g.end);
  }
  const scoreOf=rs=>objective==='terminal'?rs.at(-1).balancedCapacity:sum(rs.map(r=>r.balancedCapacity));
  const clipped=rs=>rs.map((r,t)=>{const alpha=Math.min(r.alpha,laborPeriods[t].upper,importPeriods[t].upper);return {...r,alpha,balancedCapacity:alpha*r.targetOutput};});
  const referenceRows=clipped(reference.rows),localRows=clipped(local.rows);
  const score=scoreOf(rows),primal=lp.objective*weightScale,upper=lp.dualObjective*weightScale;
  if(Math.abs(score-primal)>tolerance||score>upper+tolerance||[referenceRows,localRows].some(r=>scoreOf(r)>score+tolerance))throw Error('Не подтверждена цель оптимизации горизонта');
  return {objective,rows,score,upper,gap:lp.gap*weightScale,tolerance,variables:size,constraints:A.length,totalInvestment:sum(rows.map(r=>r.investment)),laborEnabled:!!labor,importEnabled:!!imports,comparison:[{id:'maintenance',score:scoreOf(referenceRows),terminal:referenceRows.at(-1).alpha},{id:'maximin',score:scoreOf(localRows),terminal:localRows.at(-1).alpha}]};
 }
 // Deterministic stress cases; no assumed probabilities. Keep demand targets fixed.
 function capitalStress(m,p,objective,solve,shock){
  if(!shock||!['budget','laborCap','importCap','depreciation','productivity'].every(k=>finite(shock[k])&&shock[k]>=0&&shock[k]<= (['depreciation','productivity'].includes(k)?20:100)))throw Error('Некорректные параметры стресс-теста');
  if(!p.fullLabor&&(shock.laborCap||shock.productivity)||!p.fullImports&&shock.importCap)throw Error('Включите соответствующие ресурсные ограничения');
  const baseline=capitalHorizon(m,p,objective,solve),cases=[{id:'base',p}];
  const apply=(keys)=>{
   const next={...p,depreciation:[...p.depreciation]};
   if(p.fullLabor)next.fullLabor={...p.fullLabor,productivity:[...p.fullLabor.productivity]};
   if(p.fullImports)next.fullImports={...p.fullImports};
   for(const k of keys){
    if(k==='budget')next.budget=p.budget*(1-shock[k]/100);
    if(k==='laborCap')next.fullLabor.cap=p.fullLabor.cap*(1-shock[k]/100);
    if(k==='importCap')next.fullImports.cap=p.fullImports.cap*(1-shock[k]/100);
    if(k==='depreciation')next.depreciation=p.depreciation.map(v=>Math.min(100,v+shock[k]));
    if(k==='productivity')next.fullLabor.productivity=p.fullLabor.productivity.map(v=>Math.max(-10,v-shock[k]));
   }
   return next;
  };
  const keys=['budget','laborCap','importCap','depreciation','productivity'].filter(k=>shock[k]>0);
  for(const key of keys)cases.push({id:key,p:apply([key])});
  if(keys.length>1)cases.push({id:'joint',p:apply(keys)});
  // Fixed baseline investment calendar is a separate counterfactual, never silently trimmed.
  const fixed=(q)=>{
   const initial=m.output.map((v,i)=>v/1000*q.ratio[i]);let stock=[...initial];const rows=[];
   for(let t=0;t<q.years;t++){
    const source=baseline.rows[t],invest=source.groups.map(g=>g.investment),used=sum(invest);
    if(used>q.budget+1e-6*Math.max(1,q.budget))return {status:'budget_exceeded',period:t+1,required:used,limit:q.budget,score:null,rows:[]};
    stock=stock.map((v,i)=>v*(1-q.depreciation[i]/100)+invest[i]);
    const capacityUpper=Math.min(1,...source.groups.map((g,i)=>stock[i]/g.target));
    const laborNeed=q.fullLabor?sum(source.groups.map((g,i)=>g.targetOutput*q.fullLabor.intensity[i]/(1+q.fullLabor.productivity[i]/100)**(t+1))):null;
    const importNeed=q.fullImports?sum(source.groups.map((g,i)=>g.targetOutput*q.fullImports.intensity[i]*(1-q.fullImports.reduction[i]/100)**(t+1))):null;
    const laborUpper=laborNeed>0?Math.min(1,q.fullLabor.cap/laborNeed):1,importUpper=importNeed>0?Math.min(1,q.fullImports.cap/importNeed):1;
    const alpha=Math.min(capacityUpper,laborUpper,importUpper);
    rows.push({year:t+1,alpha,capacityUpper,laborUpper,importUpper,output:alpha*source.targetOutput,investment:used});
   }
   return {status:'feasible',score:objective==='terminal'?rows.at(-1).output:sum(rows.map(r=>r.output)),rows};
  };
  const results=cases.map(c=>{
   const r=c.id==='base'?baseline:capitalHorizon(m,c.p,objective,solve),f=fixed(c.p),tol=r.tolerance+baseline.tolerance;
   if(r.score>baseline.score+tol||f.status==='feasible'&&f.score>r.score+tol)throw Error('Стресс-тест не прошёл контроль сравнительной допустимости');
   return {id:c.id,params:c.p,score:r.score,upper:r.upper,gap:r.gap,loss:baseline.score-r.score,lossPct:baseline.score>0?100*(baseline.score-r.score)/baseline.score:null,terminal:r.rows.at(-1).alpha,investment:r.totalInvestment,fixed:f,adaptationGain:f.status==='feasible'?r.score-f.score:null,rows:r.rows.map(a=>({year:a.year,alpha:a.alpha,capacityUpper:a.capacityUpper,laborUpper:a.laborUpper,importUpper:a.importUpper,output:a.balancedCapacity,investment:a.investment}))};
  });
  return {objective,shock:{...shock},results,minimumScore:Math.min(...results.map(r=>r.score)),maximumScore:baseline.score};
 }
 return {calculate,allocateNext,compare,sensitivity,laborNeed,laborUpper,paramRows,capitalReproduction,capitalMaximin,capitalHorizon,capitalStress};
})();
if(typeof module!=='undefined')module.exports=DynamicPlan;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),form=$('dyn-form');if(!form)return;
 const alternatives=$('dyn-alternatives'),sensitivityHost=$('dyn-sensitivity'),compareChart=$('dyn-compare-chart'),compareDownload=$('dyn-compare-csv');
 const status=$('dyn-status'),controls=$('dyn-controls'),metrics=$('dyn-metrics'),out=$('dyn-results'),detail=$('dyn-detail'),chart=$('dyn-chart'),select=$('dyn-year'),download=$('dyn-csv');
 const fmtNum=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumFractionDigits:3}):'—';
 const table=(host,headers,rows)=>{const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();for(const v of headers){const th=document.createElement('th');th.scope='col';th.textContent=v;h.append(th)}for(const r of rows){const tr=b.insertRow();r.forEach(v=>{const c=tr.insertCell();if(v instanceof Node)c.append(v);else c.textContent=String(v)})}host.replaceChildren(t)};
 try{
  let m,globalMeta=null;
  try{const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root);m=entry.data;globalMeta={fingerprint:manifest.data_fingerprint,sha256:entry.sha256};try{const ag=await Provenance.get(manifest,'economic-ai-agents.json',root),rows=ag.data.agents;if(Array.isArray(rows)&&new Set(rows.map(r=>r.id)).size===rows.length){globalMeta.agentSha256=ag.sha256;globalMeta.agentStates=Object.fromEntries(rows.map(r=>[r.id,r.state]));}}catch{}}
  catch{m=await load('sectors.json');} // Standalone calculations remain available; no AI evidence without verified inputs.
  const fields=m.names.map(name=>{const e=document.createElement('input');e.type='number';e.min=0;e.max=20;e.step=.1;e.value=3;e.setAttribute('aria-label','Годовой прирост спроса: '+name);return e});
  const laborFields=m.names.map(name=>{const e=document.createElement('input');e.type='number';e.min=0;e.max=1000000;e.step='any';e.placeholder='Не задано';e.disabled=true;e.setAttribute('aria-label','Человеко-лет на млрд ₽: '+name);return e});
  table(controls,['Группа продукции','Годовой прирост целевого спроса, %','Доп. человеко-лет на млрд ₽ выпуска в базе (гипотеза)'],m.names.map((n,i)=>[n,fields[i],laborFields[i]]));
  let rows=[],calibration=null,calibrationToken=0;
  const calibrationStatus=$('dyn-calibration-status'),calibrationTable=$('dyn-calibration-multipliers');
  const calibrationFile=$('dyn-calibration-file');
  calibrationFile.addEventListener('change',async()=>{
   const file=calibrationFile.files?.[0],token=++calibrationToken;calibrationFile.value='';if(!file)return;
   try{if(file.size>200000)throw Error('Файл слишком большой');const parsed=LaborCalibration.parse(await file.text(),m);if(token!==calibrationToken)return;calibration=parsed;laborFields.forEach((e,i)=>e.value=String(parsed[i].intensity));$('dyn-laborEnabled').checked=true;draw();calibrationStatus.textContent='Импортировано '+parsed.length+' коэффициентов из пользовательского файла. Проверьте источники; задайте лимит человеко-лет.'}
   catch(e){if(token!==calibrationToken)return;calibrationStatus.textContent='Файл не принят: '+e.message+'; прежние параметры сохранены.'}
  });
  const qs=new URLSearchParams(location.search);
  if(qs.has("dyn-growth")){
   const growth=qs.get("dyn-growth").split(","),keys=["years","spare","investment","capitalRatio","depreciation","importLimit"],values=keys.map(k=>qs.get("dyn-"+k));
   const range=(v,lo,hi,integer=false)=>typeof v==="string"&&/^\d+(?:\.\d)?$/.test(v)&&Number(v)>=lo&&Number(v)<=hi&&(!integer||Number.isInteger(Number(v)));
   const ranges=[[1,15,true],[0,100],[0,100000],[.1,20],[0,100],[0,100000]];
   if(growth.length===fields.length&&growth.every(v=>range(v,0,20))&&values.every((v,i)=>range(v,...ranges[i]))){
    keys.forEach((k,i)=>$("dyn-"+k).value=values[i]);fields.forEach((e,i)=>e.value=growth[i]);$("dyn-allocation").value="gap";$("dyn-laborEnabled").checked=false;
    const goal=qs.get("global-objective");if(["cumulative","terminal"].includes(goal))$("global-objective").value=goal;
   }else calibrationStatus.textContent="Параметры переданного плана некорректны; сохранены исходные значения.";
  }
  const global=typeof GlobalPlan!=='undefined'?GlobalPlan.mount(m,globalMeta):null;
  function showDetail(){const r=rows.find(r=>r.year===Number(select.value));if(!r){detail.replaceChildren();return}table(detail,['Группа','Требуемый прирост выпуска','Доступный прирост','Реализуемый прирост','Прямой целевой спрос','Инвестиции для следующего года','Доп. мощность следующего года','Ограничение'],r.groups.map(g=>[g.name,...[g.required,g.available,g.realized,g.demand,g.invest,g.nextExtra].map(fmtNum),g.binding?'Связывает сценарий':'—']))}
  function draw(){
   for(const e of [metrics,out,detail,chart,alternatives,sensitivityHost,compareChart])e.replaceChildren();download.disabled=true;compareDownload.disabled=true;rows=[];if(global)global.setParams(null);
   const p=Object.fromEntries(['years','spare','investment','capitalRatio','depreciation','importLimit'].map(k=>[k,$('dyn-'+k).valueAsNumber]));p.growth=fields.map(e=>e.valueAsNumber);p.allocation=$('dyn-allocation').value;
   calibrationTable.replaceChildren();
   if(calibration&&laborFields.some((e,i)=>Number(e.value)!==calibration[i].intensity||e.value==='')){calibration=null;calibrationStatus.textContent='Коэффициенты изменены вручную; исходная привязка к файлу снята.'}
   const laborOn=$('dyn-laborEnabled').checked;for(const e of [...laborFields,$('dyn-laborCap'),$('dyn-laborProductivity')]){e.disabled=!laborOn;e.required=laborOn}
   p.labor=laborOn?{cap:$('dyn-laborCap').valueAsNumber,productivity:$('dyn-laborProductivity').valueAsNumber,intensity:laborFields.map(e=>e.valueAsNumber),sources:calibration?calibration.map(r=>r.source):null}:null;
   if(laborOn&&p.labor.intensity.every(v=>Number.isFinite(v)&&v>=0&&v<=1e6)){const mult=LaborCalibration.multipliers(m,p.labor.intensity);table(calibrationTable,['Группа конечного спроса','Полная потребность, человеко-лет / млрд ₽ спроса в оценке 2021'],mult.map(r=>[r.name,fmtNum(r.perBillion)]))}
   try{if([...form.querySelectorAll('input'),...fields,...laborFields].some(e=>!e.validity.valid))throw Error('Invalid controls');rows=DynamicPlan.calculate(m,p)}catch(e){status.textContent='Проверьте параметры: '+e.message;return}
   if(global)global.setParams(p);
   const last=rows.at(-1);status.textContent='Рассчитано периодов: '+rows.length+' · условный сценарий в ценах баланса 2021 года, млрд ₽.';
   for(const [label,v] of [['Реализуемая доля целевого прироста в последнем году',fmtNum(last.alpha*100)+'%'],['Требуемый прирост валового выпуска',fmtNum(last.required)+' млрд ₽'],['Реализуемый прирост валового выпуска',fmtNum(last.realized)+' млрд ₽']]){const d=document.createElement('div');d.className='metric';const b=document.createElement('b'),s=document.createElement('span');b.textContent=v;s.textContent=label;d.append(b,s);metrics.append(d)}
   table(out,['Период','Целевой прирост выпуска','Реализуемый прирост','Доля, %','Промежуточный импорт','Доп. человеко-лет','Инвестиции','Неисп. инвест. лимит','Доля следующего периода, %','Локальный максимум, %','Главный ограничитель'],rows.map(r=>[r.year,...[r.required,r.realized,r.alpha*100,r.actualImport,r.actualLabor,r.investment,r.unusedInvestment,r.nextAlpha*100,r.nextUpper*100].map(fmtNum),[...(r.importBinding?['Импорт']:[]),...(r.laborBinding?['Трудовые ресурсы']:[]),...r.groups.filter(g=>g.binding).map(g=>g.name)].join('; ')||'Нет связывающего ограничения']));
   const prior=select.value;select.replaceChildren(...rows.map(r=>new Option('Период '+r.year,String(r.year))));if(rows.some(r=>String(r.year)===prior))select.value=prior;else select.value=String(last.year);showDetail();
   const series=[{name:'Требуемый прирост',code:'required',values:rows.map(r=>r.required)},{name:'Реализуемый прирост',code:'realized',values:rows.map(r=>r.realized)}];
   const max=Math.max(1,...rows.map(r=>r.required));for(const r of rows){const d=document.createElement('div');d.className='dyn-bars';const p=document.createElement('p');p.textContent='Период '+r.year+': '+fmtNum(r.realized)+' / '+fmtNum(r.required)+' млрд ₽';const track=document.createElement('div'),goal=document.createElement('div'),fact=document.createElement('div');track.className='budget-bar-track';goal.className='dyn-goal';goal.style.width=(r.required/max*100)+'%';fact.className='budget-bar-fill';fact.style.width=(r.required?r.realized/r.required*100:0)+'%';goal.append(fact);track.append(goal);d.append(p,track);chart.append(d)}
   // Shared chart exporter includes sources and snapshot version. Period numbers are not calendar years.
   if(typeof chartTools==='function')chartTools(chart,'Условный прирост выпуска по периодам','млрд руб. в ценах 2021 года',rows.map(r=>r.year),series,{periodLabel:'Условный период',territory:'Россия · условные периоды от базы 2021',source:'Росстат, баланс 2021; пользовательские допущения; не прогноз',url:'https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'});
   const variants=DynamicPlan.compare(m,p),tests=DynamicPlan.sensitivity(m,p);
   const summarize=v=>{const end=v.rows.at(-1),total=key=>v.rows.slice(0,-1).reduce((a,r)=>a+r[key],0);return [v.label,fmtNum(end.alpha*100),fmtNum(end.realized),fmtNum(total('investment')),fmtNum(v.rows.at(-1).investment)]};
   table(alternatives,['Стратегия','Доля в последнем периоде, %','Прирост выпуска, млрд ₽','Инвестиции до последнего периода, млрд ₽','Инвестиции после последнего выпуска, млрд ₽'],variants.map(summarize));
   table(sensitivityHost,['Параметр','База','Проверяемое значение','Доля в конце, %','Отклонение доли, п.п.','Прирост выпуска, млрд ₽'],tests.map(t=>[t.label,t.base,fmtNum(t.value)+(t.changed?'':' (без изменения)'),fmtNum(t.alpha*100),fmtNum(t.deltaPP),fmtNum(t.realized)]));
   for(const v of variants){const r=v.rows.at(-1),d=document.createElement('div'),caption=document.createElement('p'),track=document.createElement('div'),fill=document.createElement('div');d.className='dyn-bars';caption.textContent=v.label+': '+fmtNum(r.alpha*100)+'%';track.className='budget-bar-track';fill.className='budget-bar-fill';fill.style.width=(r.alpha*100)+'%';track.append(fill);d.append(caption,track);compareChart.append(d)}
   if(typeof chartTools==='function')chartTools(compareChart,'Сравнение инвестиционных стратегий','% целевого прироста',rows.map(r=>r.year),variants.map(v=>({name:v.label,code:v.id,values:v.rows.map(r=>r.alpha*100)})),{periodLabel:'Условный период',territory:'Россия · условные периоды от базы 2021',source:'Росстат, баланс 2021; пользовательские параметры; не прогноз',url:'https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'});
   compareDownload.disabled=false;compareDownload.onclick=()=>csv('dynamic-strategies.csv',[['Версия',typeof version!=='undefined'?version:''],['Источник','Баланс 2021; пользовательские допущения'],...DynamicPlan.paramRows(p),['Группа','Годовой прирост спроса, %','Доп. человеко-лет на млрд ₽'],...m.names.map((n,i)=>[n,p.growth[i],p.labor?.intensity[i]??'']),['Стратегия','Период','Доля, %','Реализуемый выпуск, млрд ₽','Инвестиции, млрд ₽','Доля следующего периода, %','Локальный максимум следующего периода, %'],...variants.flatMap(v=>v.rows.map(r=>[v.label,r.year,r.alpha*100,r.realized,r.investment,r.nextAlpha*100,r.nextUpper*100])),['Параметр чувствительности','Исходное значение','Проверяемое значение','Изменён','Доля в конце, %','Отклонение, п.п.','Прирост выпуска, млрд ₽'],...tests.map(t=>[t.label,t.base,t.value,t.changed,t.alpha*100,t.deltaPP,t.realized])]);
   download.disabled=false;download.onclick=()=>csv('dynamic-capacity-scenario.csv',[['Модель','Баланс 2021; условные периоды; млрд руб.'],['Версия',typeof version!=='undefined'?version:''],...DynamicPlan.paramRows(p),['Группа','Годовой прирост спроса, %','Доп. человеко-лет на млрд ₽'],...m.names.map((n,i)=>[n,p.growth[i],p.labor?.intensity[i]??'']),['Период','Группа','Целевой спрос','Реализуемый спрос','Требуемый выпуск','Доступный выпуск','Реализуемый выпуск','Накопленная доп. мощность','Инвестиции','Доп. мощность следующего периода','Доля сценария','Промежуточный импорт всего','Доп. человеко-лет всего'],...rows.flatMap(r=>r.groups.map(g=>[r.year,g.name,g.demand,g.actualDemand,g.required,g.available,g.realized,g.extra,g.invest,g.nextExtra,r.alpha,r.actualImport,r.actualLabor]))]);
  }
  form.addEventListener('input',draw);controls.addEventListener('input',()=>{calibrationToken++;draw()});form.addEventListener('submit',e=>e.preventDefault());select.addEventListener('change',showDetail);
  $('dyn-apply').onclick=()=>{const v=$('dyn-uniform');if(v.validity.valid&&Number.isFinite(v.valueAsNumber)){fields.forEach(e=>e.value=v.value);draw()}};
  $('dyn-reset').onclick=()=>{form.reset();calibrationToken++;calibration=null;calibrationStatus.textContent='';fields.forEach(e=>e.value=3);laborFields.forEach(e=>e.value='');draw()};draw();
 }catch(e){status.textContent='Не удалось загрузить исходный баланс.';console.error(e)}
});

if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),host=$('dyn-form');if(!host)return;
 const section=document.createElement('section');section.id='capital-reproduction';
 const make=(tag,txt,parent=section)=>{const el=document.createElement(tag);el.textContent=txt;parent.append(el);return el};
 make('h2','Отраслевое воспроизводство капитала и инвестиционный дефицит');
 make('p','Условный запас капитала = выпуск базы 2021 × заданная капиталоёмкость. В отличие от модели дополнительных мощностей здесь амортизация относится ко всему условному запасу. Инвестиции после выбытия формируют мощность на конец периода. Это не наблюдаемая стоимость основных фондов.');
 const controls=make('div','');controls.className='project-controls';
 const field=(parent,label,id,v,min,max,step='any')=>{const l=make('label',label,parent),e=make('input','',l);e.id=id;e.type='number';e.value=String(v);e.min=String(min);e.max=String(max);e.step=step;return e};
 const years=field(controls,'Периодов','cr-years',5,1,15,'1'),budget=field(controls,'Инвестиционный бюджет за период, млрд ₽','cr-budget',1000,0,10000000);
 const strategyLabel=make('label','Правило распределения',controls),strategy=make('select','',strategyLabel);strategy.id='cr-strategy';strategy.replaceChildren(new Option('Сначала восстановление базового капитала','maintenance'),new Option('Максимум общей доли целевого выпуска','maximin'));
 make('p','Сравниваются два правила: приоритет восстановления базы и максимум общей доли целевого выпуска на конец каждого периода с минимальным расходом для этой доли. Второй вариант оптимален только для текущего периода, не для всего горизонта. Импорт, труд и цены не моделируются.');
 const status=make('p','Загрузка баланса…');status.id='cr-status';status.setAttribute('role','status');
 const inputHost=make('div','');inputHost.className='table-scroll';
 const run=make('button','Рассчитать воспроизводство'),exp=make('button','Скачать расчёт CSV');run.id='cr-run';exp.id='cr-export';run.type=exp.type='button';run.disabled=exp.disabled=true;
 const result=make('div','');result.id='cr-results';result.className='table-scroll';
 const pickLabel=make('label','Детализация периода'),pick=make('select','',pickLabel);pick.id='cr-period';
 const detail=make('div','');detail.id='cr-detail';detail.className='table-scroll';
 host.closest('section').after(section);
 const fmt=v=>finiteNumber(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:3}):'—',finiteNumber=Number.isFinite;
 const table=(parent,heads,rows)=>{const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();for(const name of heads){const th=document.createElement('th');th.textContent=name;th.scope='col';h.append(th)}for(const r of rows){const tr=b.insertRow();for(const v of r){const td=tr.insertCell();if(v instanceof Node)td.append(v);else td.textContent=v}}parent.replaceChildren(t)};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root),m=entry.data;
  const inputs=m.names.map((name,i)=>{const group=document.createElement('div');return ['ratio','depreciation','growth'].map((k,j)=>{const e=field(group,['Капиталоёмкость: ','Амортизация: ','Рост спроса: '][j]+name,'cr-'+k+'-'+i,[3,5,3][j],[.1,0,0][j],[20,100,20][j]);return e;})});
  table(inputHost,['Группа','Капиталоёмкость','Амортизация, %','Рост конечного спроса, %'],m.names.map((name,i)=>[name,...inputs[i]]));
  let latest=null;const reset=()=>{latest=null;exp.disabled=true;result.replaceChildren();detail.replaceChildren();pick.replaceChildren();status.textContent='Параметры изменены. Запустите расчёт.'};
  for(const e of [years,budget,strategy,...inputs.flat()])e.oninput=reset;strategy.onchange=reset;
  const show=()=>{if(!latest)return;const r=latest.rows[Number(pick.value)||0];table(detail,['Группа','Запас на начало','Амортизация','Потребность','Инвестиции','Запас на конец','Дефицит капитала','Мощность на конец'],r.groups.map(g=>[g.name,...[g.start,g.replacement,g.required,g.invest,g.end,g.capitalGap,g.capacity].map(fmt)]))};
  run.onclick=()=>{reset();try{
   if([years,budget,...inputs.flat()].some(e=>e.value===''||!e.validity.valid))throw Error('Проверьте параметры');
   const p={years:years.valueAsNumber,budget:budget.valueAsNumber,strategy:strategy.value,ratio:inputs.map(a=>a[0].valueAsNumber),depreciation:inputs.map(a=>a[1].valueAsNumber),growth:inputs.map(a=>a[2].valueAsNumber)};
   latest=DynamicPlan.capitalReproduction(m,p);const alternative=DynamicPlan.capitalReproduction(m,{...p,strategy:p.strategy==='maintenance'?'maximin':'maintenance'});status.textContent='Инвестиции за горизонт: '+fmt(latest.totalInvestment)+' млрд ₽ · потребность полностью обеспеченной траектории: '+fmt(latest.totalIdealInvestment)+' млрд ₽ · конечный дефицит капитала: '+fmt(latest.finalGap)+' млрд ₽ · другая стратегия: конечная доля '+fmt(alternative.rows.at(-1).alpha*100)+'%, инвестиции '+fmt(alternative.totalInvestment)+' млрд ₽. Все суммы в оценке 2021 года.';
   table(result,['Период','Амортизация','Потребность при текущем запасе','Инвестиции','Дефицит базового капитала','Дефицит до цели','Общая доля мощности, %','Локальный максимум, %'],latest.rows.map(r=>[r.year,...[r.replacement,r.required,r.invest,r.baselineGap,r.capitalGap,r.alpha*100,r.localOptimum*100].map(fmt)]));
   pick.replaceChildren(...latest.rows.map((r,i)=>new Option(String(r.year),String(i))));show();exp.disabled=false;
  }catch(e){status.textContent='Расчёт недоступен: '+e.message;}};
  pick.onchange=show;exp.onclick=()=>{if(!latest)return;csv('sector-capital-reproduction.csv',[['Баланс',2021],['Манифест',manifest.data_fingerprint],['SHA-256',entry.sha256],['Единицы','млрд ₽ в оценке 2021'],['Стратегия',latest.strategy],['Период','Группа','Капиталоёмкость','Амортизация, %','Рост спроса, %','Бюджет периода','Запас на начало','Амортизация','Потребность полного финансирования','Потребность от текущего запаса','Инвестиции','Замещение базы','Расширение','Запас на конец','Дефицит базы','Дефицит до цели','Мощность','Общая доля мощности'],...latest.rows.flatMap(r=>r.groups.map(g=>[r.year,g.name,g.ratio,g.depreciation,g.growth,r.budget,g.start,g.replacement,g.idealInvestment,g.required,g.invest,g.maintenanceFunded,g.expansionFunded,g.end,g.baselineGap,g.capitalGap,g.capacity,r.alpha]))])};
  const optSection=make('section','');optSection.id='cr-horizon';
  make('h3','Оптимизация всего инвестиционного горизонта',optSection);
  make('p','Линейная модель распределяет инвестиции по всем периодам одновременно. Цель — сумма условного сбалансированного выпуска на конец периодов либо выпуск в последнем периоде. Не ВВП, не прогноз, не оценка общественного благосостояния. До 10 периодов. Оптимизатор не минимизирует общий расход при равной цели.',optSection);
  const ol=make('label','Цель',optSection),objective=make('select','',ol);objective.id='cr-horizon-objective';objective.replaceChildren(new Option('Суммарный выпуск за горизонт','cumulative'),new Option('Выпуск в конце горизонта','terminal'));
  const laborLabel=make('label','Учитывать общий трудовой ресурс ',optSection),laborEnabled=make('input','',laborLabel);laborEnabled.type='checkbox';laborEnabled.id='cr-full-labor';
  const laborPanel=make('div','',optSection);laborPanel.hidden=true;
  make('p','Полные трудовые коэффициенты задаются пользователем в человеко-летах на млрд ₽ выпуска 2021 года; рост производительности — по каждой группе за период. Лимит относится ко всему модельному выпуску, а не только приросту. Не статистика занятости. Стратегии сравнения сохраняют свои инвестиционные календари, выпуск ограничивается трудом.',laborPanel);
  const laborCap=field(laborPanel,'Общий доступный труд, человеко-лет за период','cr-full-labor-cap','',0,1e12);
  const laborTable=make('div','',laborPanel);laborTable.className='table-scroll';
  const laborInputs=m.names.map((name,i)=>{const g=document.createElement('div');return [field(g,'Трудоёмкость: '+name,'cr-labor-intensity-'+i,'',0,1e9),field(g,'Рост производительности: '+name,'cr-labor-productivity-'+i,0,-10,20)];});
  table(laborTable,['Группа','Человеко-лет на млрд ₽','Рост производительности, %'],m.names.map((name,i)=>[name,...laborInputs[i]]));
  const importLabel=make('label','Учитывать лимит промежуточного импорта ',optSection),importEnabled=make('input','',importLabel);importEnabled.type='checkbox';importEnabled.id='cr-full-import';
  const importPanel=make('div','',optSection);importPanel.hidden=true;
  make('p','Прямые импортные затраты на единицу выпуска берутся из проверенного баланса 2021. Снижение импортного коэффициента за период задаётся как условная экономия импортных ресурсов. Отечественные коэффициенты не пересчитываются: замещение отечественными поставками, стоимость модернизации и инвестиционные товары здесь не моделируются.',importPanel);
  const importCap=field(importPanel,'Общий импортный лимит, млрд ₽ за период','cr-full-import-cap','',0,1e7);
  const importTable=make('div','',importPanel);importTable.className='table-scroll';
  let importEntry=null,importError=null;
  try{const pe=await Provenance.get(manifest,'price-data.json',root),d=pe.data;
   if(d.year!==2021||!Array.isArray(d.names)||d.names.length!==m.names.length||d.names.some((name,i)=>name!==m.names[i])||!Array.isArray(d.output)||d.output.length!==m.output.length||d.output.some((v,i)=>v!==m.output[i])||!Array.isArray(d.imported)||d.imported.length!==m.names.length||d.imported.some(v=>!Number.isFinite(v)||v<0||v>1))throw Error('Несовместимый баланс импортных коэффициентов');
   importEntry=pe;
  }catch(e){importError=e.message;importEnabled.disabled=true;make('p','Проверенные импортные коэффициенты недоступны: '+importError,optSection);}
  const importInputs=m.names.map((name,i)=>field(document.createElement('div'),'Снижение импортного коэффициента: '+name,'cr-import-reduction-'+i,0,0,50));
  if(importEntry)table(importTable,['Группа','Прямые импортные затраты, % выпуска','Снижение коэффициента за период, %'],m.names.map((name,i)=>[name,fmt(importEntry.data.imported[i]*100),importInputs[i]]));
  const optRun=make('button','Оптимизировать горизонт',optSection),optExport=make('button','Скачать календарь CSV',optSection);optRun.type=optExport.type='button';optRun.id='cr-horizon-run';optExport.id='cr-horizon-export';optExport.disabled=true;
  const optStatus=make('p','',optSection),optTable=make('div','',optSection);optStatus.id='cr-horizon-status';optStatus.setAttribute('role','status');optTable.id='cr-horizon-results';optTable.className='table-scroll';
  let optimized=null;
  const clearOpt=()=>{optimized=null;optExport.disabled=true;optTable.replaceChildren();optStatus.textContent='Параметры изменены. Запустите оптимизацию.'};
  for(const e of [years,budget,...inputs.flat(),objective,laborEnabled,laborCap,...laborInputs.flat(),importEnabled,importCap,...importInputs]){e.addEventListener('input',clearOpt);e.addEventListener('change',clearOpt);}
  laborEnabled.addEventListener('change',()=>{laborPanel.hidden=!laborEnabled.checked;});
  importEnabled.addEventListener('change',()=>{importPanel.hidden=!importEnabled.checked;});
  optRun.onclick=()=>{
   clearOpt();try{
    if([years,budget,...inputs.flat()].some(e=>e.value===''||!e.validity.valid))throw Error('Проверьте параметры');
    const p={years:years.valueAsNumber,budget:budget.valueAsNumber,ratio:inputs.map(a=>a[0].valueAsNumber),depreciation:inputs.map(a=>a[1].valueAsNumber),growth:inputs.map(a=>a[2].valueAsNumber)};
    if(laborEnabled.checked){
     if([laborCap,...laborInputs.flat()].some(e=>e.value===''||!e.validity.valid))throw Error('Заполните все трудовые коэффициенты и лимит');
     p.fullLabor={cap:laborCap.valueAsNumber,intensity:laborInputs.map(a=>a[0].valueAsNumber),productivity:laborInputs.map(a=>a[1].valueAsNumber)};
    }
    if(importEnabled.checked){
     if(!importEntry||[importCap,...importInputs].some(e=>e.value===''||!e.validity.valid))throw Error('Введите импортный лимит и темпы снижения коэффициентов');
     p.fullImports={cap:importCap.valueAsNumber,intensity:[...importEntry.data.imported],reduction:importInputs.map(e=>e.valueAsNumber)};
    }
    const r=DynamicPlan.capitalHorizon(m,p,objective.value,ResourcePlan.solve);optimized={r,p};
    optStatus.textContent='Оптимум проверен: '+fmt(r.score)+' млрд ₽ · верхняя оценка '+fmt(r.upper)+' · невязка '+r.gap.toExponential(3)+' · инвестиции '+fmt(r.totalInvestment)+' млрд ₽ · восстановление базы: '+fmt(r.comparison[0].score)+' · локальный максимум: '+fmt(r.comparison[1].score);
    table(optTable,['Период','Доля выпуска, %','Условный сбалансированный выпуск','Инвестиции','Дефицит капитала','Труд для цели','Использовано труда','Трудовой предел, %','Импорт для цели','Использовано импорта','Импортный предел, %'],r.rows.map(a=>[a.year,fmt(100*a.alpha),fmt(a.balancedCapacity),fmt(a.investment),fmt(a.gap),fmt(a.laborNeed),fmt(a.laborUsed),r.laborEnabled?fmt(100*a.laborUpper):'—',fmt(a.importNeed),fmt(a.importUsed),r.importEnabled?fmt(100*a.importUpper):'—']));optExport.disabled=false;
   }catch(e){optStatus.textContent='Оптимизация недоступна: '+e.message;}
  };
  optExport.onclick=()=>{if(!optimized)return;const {r,p}=optimized;csv('capital-horizon-2021.csv',[['Баланс',2021],['Манифест',manifest.data_fingerprint],['SHA-256',entry.sha256],['Цель',r.objective],['Значение цели',r.score],['Верхняя оценка',r.upper],['Невязка',r.gap],['Бюджет периода',p.budget],['Общий трудовой лимит',p.fullLabor?.cap??'не задан'],['Общий импортный лимит',p.fullImports?.cap??'не задан'],['SHA-256 импортных коэффициентов',p.fullImports?importEntry.sha256:''],['Период','Группа','Капиталоёмкость','Амортизация, %','Рост спроса, %','Запас на начало','Амортизация','Инвестиции','Запас на конец','Целевой запас','Дефицит','Доля выпуска','Трудоёмкость базы','Рост производительности','Общая потребность труда','Общий использованный труд','Прямой импортный коэффициент','Снижение коэффициента, %','Импорт для цели','Использованный импорт'],...r.rows.flatMap(a=>a.groups.map((g,i)=>[a.year,g.name,p.ratio[i],p.depreciation[i],p.growth[i],g.start,g.replacement,g.investment,g.end,g.target,g.gap,a.alpha,p.fullLabor?.intensity[i]??'',p.fullLabor?.productivity[i]??'',a.laborNeed??'',a.laborUsed??'',p.fullImports?.intensity[i]??'',p.fullImports?.reduction[i]??'',a.importNeed??'',a.importUsed??'']))])};
  const stress=make('section','',optSection);stress.id='cr-stress';
  make('h3','Устойчивость инвестиционного календаря',stress);
  make('p','Неблагоприятные изменения проверяются отдельно и совместно. Сравниваются переоптимизация и неизменный исходный календарь; превышение нового бюджета означает недопустимость календаря. Диапазон относится только к заданным случаям, не к вероятности или доверительному интервалу. Целевой спрос фиксирован.',stress);
  const stressControls=make('div','',stress);stressControls.className='project-controls';
  const specs=[['budget','Сокращение инвестиций, %',20,100],['laborCap','Сокращение трудового лимита, %',0,100],['importCap','Сокращение импортного лимита, %',0,100],['depreciation','Рост амортизации, п.п.',2,20],['productivity','Снижение роста производительности, п.п.',0,20]];
  const stressFields=Object.fromEntries(specs.map(([k,label,v,max])=>[k,field(stressControls,label,'cr-stress-'+k,v,0,max)]));
  const stressRun=make('button','Проверить устойчивость',stress),stressExport=make('button','Скачать стресс-тест CSV',stress);stressRun.type=stressExport.type='button';stressRun.id='cr-stress-run';stressExport.id='cr-stress-export';stressExport.disabled=true;
  const stressStatus=make('p','',stress),stressTable=make('div','',stress);stressStatus.id='cr-stress-status';stressStatus.setAttribute('role','status');stressTable.id='cr-stress-results';stressTable.className='table-scroll';
  let tested=null;
  const clearStress=()=>{tested=null;stressExport.disabled=true;stressTable.replaceChildren();stressStatus.textContent='Для проверки нужен актуальный оптимизированный календарь.'};
  for(const e of [years,budget,...inputs.flat(),objective,laborEnabled,laborCap,...laborInputs.flat(),importEnabled,importCap,...importInputs,...Object.values(stressFields)]){e.addEventListener('input',clearStress);e.addEventListener('change',clearStress);}
  optRun.addEventListener('click',clearStress);
  const labels={base:'База',joint:'Совместный стресс',budget:'Бюджет',laborCap:'Трудовой лимит',importCap:'Импортный лимит',depreciation:'Амортизация',productivity:'Производительность'};
  stressRun.onclick=()=>{
   clearStress();try{
    if(!optimized)throw Error('Сначала оптимизируйте исходный горизонт');
    if(Object.values(stressFields).some(e=>e.value===''||!e.validity.valid))throw Error('Проверьте параметры стресса');
    const shock=Object.fromEntries(Object.entries(stressFields).map(([k,e])=>[k,e.valueAsNumber]));
    tested=DynamicPlan.capitalStress(m,optimized.p,optimized.r.objective,ResourcePlan.solve,shock);
    stressStatus.textContent='Проверено '+tested.results.length+' случаев. Диапазон цели: '+fmt(tested.minimumScore)+' … '+fmt(tested.maximumScore)+' млрд ₽. Не вероятностный прогноз.';
    table(stressTable,['Сценарий','Оптимальная цель','Потеря, %','Доля выпуска в конце, %','Фиксированный календарь','Выигрыш адаптации'],tested.results.map(r=>[labels[r.id],fmt(r.score),fmt(r.lossPct),fmt(100*r.terminal),r.fixed.status==='feasible'?fmt(r.fixed.score):'Недопустим: бюджет, период '+r.fixed.period,fmt(r.adaptationGain)]));stressExport.disabled=false;
   }catch(e){stressStatus.textContent='Проверка недоступна: '+e.message;}
  };
  stressExport.onclick=()=>{if(!tested)return;csv('capital-stress-2021.csv',[['Баланс',2021],['Манифест',manifest.data_fingerprint],['SHA-256',entry.sha256],['SHA-256 импорта',optimized.p.fullImports?importEntry.sha256:''],['Цель',tested.objective],...Object.entries(tested.shock),['Сценарий','Параметры JSON','Оптимум','Верхняя оценка','Невязка','Потеря','Потеря, %','Фиксированный календарь','Фиксированная цель','Выигрыш адаптации'],...tested.results.map(r=>[r.id,JSON.stringify(r.params),r.score,r.upper,r.gap,r.loss,r.lossPct,r.fixed.status,r.fixed.score,r.adaptationGain]),['Сценарий','Период','Доля выпуска','Предел капитала','Предел труда','Предел импорта','Выпуск','Инвестиции'],...tested.results.flatMap(r=>r.rows.map(a=>[r.id,a.year,a.alpha,a.capacityUpper,a.laborUpper,a.importUpper,a.output,a.investment]))]);};
  EconomicModelEvidence.attach(optExport,()=>optimized?EconomicModelEvidence.packet('capital',optimized.r,optimized.p,{fingerprint:manifest.data_fingerprint,sha256:entry.sha256,importSha256:optimized.p.fullImports?importEntry.sha256:null}):null,optStatus);
  run.disabled=false;run.onclick();
 }catch(e){status.textContent='Баланс недоступен: '+e.message}
});
