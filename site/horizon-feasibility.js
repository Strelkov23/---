/* Maximum common fraction of mandatory multi-period demand targets.
   Investment is commissioned after an explicit lag; only additional capacity is depreciated. */
const HorizonFeasibility=(()=>{
 const finite=Number.isFinite,sum=a=>a.reduce((s,v)=>s+v,0),dot=(a,b)=>sum(a.map((v,i)=>v*b[i]));
 // Recheck the primal and dual certificates from the solver's returned vectors.
 // This is a numerical certificate of the stated conditional LP, not evidence
 // that the real economy can deliver the assumed capacities and resources.
 function verifyCertificate(A,b,c,lp){
  const n=c.length,m=b.length;
  const vector=(v,length)=>Array.isArray(v)&&v.length===length&&Array.from(v).every(finite);
  if(!lp||!vector(lp.x,n)||!vector(lp.dual,m)||!Number.isSafeInteger(lp.iterations)||lp.iterations<1||
     ![lp.objective,lp.dualObjective,lp.gap].every(finite)||lp.gap<0||lp.x.some(v=>v<0)||lp.dual.some(v=>v< -1e-7))
   throw Error('Некорректный сертификат оптимизации');
  const residual=b.map((rhs,i)=>rhs-dot(A[i],lp.x));
  if(residual.some((v,i)=>!finite(v)||v< -1e-6*Math.max(1,b[i])))throw Error('Прямые ограничения не подтверждены');
  const dualResidual=c.map((v,j)=>sum(A.map((row,i)=>row[j]*lp.dual[i]))-v);
  if(dualResidual.some((v,j)=>!finite(v)||v< -1e-7*Math.max(1,Math.abs(c[j]))))throw Error('Двойственные ограничения не подтверждены');
  const objective=dot(c,lp.x),upper=dot(b,lp.dual),gap=Math.abs(upper-objective);
  const close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
  if(![objective,upper,gap].every(finite)||!close(objective,lp.objective)||!close(upper,lp.dualObjective)||!close(gap,lp.gap)||
     gap>1e-6*Math.max(1,Math.abs(objective)))throw Error('Оптимальность не подтверждена');
  return {objective,upper,gap};
 }
 function calculate(m,p,solve){
  const n=m.names?.length,T=p.years,L=p.lag,k=p.capitalRatio,d=1-p.depreciation/100;
  const range=(v,lo,hi)=>finite(v)&&v>=lo&&v<=hi,vec=(a,N,lo,hi)=>Array.isArray(a)&&a.length===N&&a.every(v=>range(v,lo,hi));
  if(!Number.isInteger(n)||n<1||n>100||new Set(m.names).size!==n||!vec(m.output,n,Number.MIN_VALUE,1e12)||!vec(m.demand,n,Number.MIN_VALUE,1e12)||!vec(m.imports,n,0,1e12)||!Array.isArray(m.effects)||m.effects.length!==n||m.effects.some(r=>!vec(r,n,0,1e12)))throw Error('Некорректная база');
  if(!Number.isInteger(T)||T<1||T>15||!Number.isInteger(L)||L<1||L>3||!range(k,.1,20)||!range(p.depreciation,0,100)||!range(p.spare,0,100)||!vec(p.growth,n,0,20)||!vec(p.floors,T,0,100)||!vec(p.budgets,T,0,100000)||!vec(p.importLimits,T,0,100000))throw Error('Некорректные параметры горизонта');
  // Resource assumptions are fixed direct intensities per billion RUB of additional output.
  // A labor row can additionally use an explicitly stated annual productivity change.
  const resources=p.resources??[];
  if(!Array.isArray(resources)||resources.length>7||new Set(resources.map(r=>r.name)).size!==resources.length||resources.some(r=>typeof r.name!=='string'||!r.name.trim()||r.name.length>100||typeof r.unit!=='string'||!r.unit.trim()||r.unit.length>40||typeof r.source!=='string'||!r.source.trim()||r.source.length>300||!vec(r.intensity,n,0,1e9)||!r.intensity.some(v=>v>0)||!vec(r.limits,T,0,1e12)||!range(r.annualProductivity??0,-10,20)))throw Error('Некорректные ресурсные ограничения');
  const spare=m.output.map(v=>v/1000*p.spare/100),S=Math.max(0,T-L),size=1+S*n,idx=(s,i)=>1+s*n+i;
  const periods=Array.from({length:T},(_,t)=>{
   const shock=p.growth.map(g=>((1+g/100)**(t+1)-1)*p.floors[t]/100);
   const required=m.effects.map(row=>dot(row,shock)/1000);
   return {demand:sum(m.demand.map((v,i)=>v*shock[i]/1000)),required,imports:dot(m.imports,shock)/1000,resources:resources.map(r=>dot(r.intensity,required)/(1+(r.annualProductivity??0)/100)**(t+1))};
  });
  if(p.totalBudget!==undefined&&!range(p.totalBudget,0,100000*T))throw Error('Некорректный общий инвестиционный лимит');
  const A=[],b=[],labels=[],add=(row,rhs,label)=>{const scale=Math.max(1,Math.abs(rhs),...row.map(Math.abs));A.push(row.map(v=>v/scale));b.push(rhs/scale);labels.push(label)},row=()=>Array(size).fill(0);
  const bound=row();bound[0]=1;add(bound,1,'Доля цели');
  for(let t=0;t<T;t++){
   const q=periods[t],r=row();r[0]=q.imports;add(r,p.importLimits[t],'Импорт: '+(t+1));
   resources.forEach((r,i)=>{const a=row();a[0]=q.resources[i];add(a,r.limits[t],'Ресурс: '+(t+1)+' / '+r.name)});
   for(let i=0;i<n;i++){
    const a=row();a[0]=q.required[i];
    for(let s=0;s<S&&s+L<=t;s++)a[idx(s,i)]=-p.budgets[s]/k*d**(t-s-L);
    add(a,spare[i],'Мощность: '+(t+1)+' / '+m.names[i]);
   }
   if(t<S){const a=row();for(let i=0;i<n;i++)a[idx(t,i)]=1;add(a,p.budgets[t]>0?1:0,'Инвестиции: '+(t+1));}
  }
  if(p.totalBudget!==undefined){
   const a=row();
   for(let s=0;s<S;s++)for(let i=0;i<n;i++)a[idx(s,i)]=p.budgets[s];
   add(a,p.totalBudget,'Общий инвестиционный лимит');
  }
  const c=row();c[0]=1;const lp=solve(A,b,c,{signed:true,fast:true}),certificate=verifyCertificate(A,b,c,lp);
  const beta=Math.max(0,Math.min(1,lp.x[0])),schedule=Array.from({length:T},(_,s)=>m.names.map((_,i)=>s<S?lp.x[idx(s,i)]*p.budgets[s]:0));
  // Reconstruct without using the simplex tableau; check in original units.
  const near=(v,limit)=>v<=limit+1e-6*Math.max(1,limit);
  const rows=periods.map((q,t)=>{
   const groups=m.names.map((name,i)=>{
    const commissioned=t>=L?schedule[t-L][i]/k:0;
    const extra=sum(schedule.slice(0,Math.max(0,t-L+1)).map((r,s)=>r[i]/k*d**(t-s-L)));
    return {name,required:q.required[i],realized:beta*q.required[i],available:spare[i]+extra,commissioned,investment:schedule[t][i]};
   });
   const investment=sum(schedule[t]),imports=beta*q.imports;
   const resourceUse=resources.map((r,i)=>({name:r.name,unit:r.unit,source:r.source,required:q.resources[i],used:beta*q.resources[i],limit:r.limits[t]}));
   if(resourceUse.some(r=>!near(r.used,r.limit)))throw Error('Нарушено натуральное или трудовое ограничение');
   if(!near(investment,p.budgets[t])||!near(imports,p.importLimits[t])||groups.some(g=>!near(g.realized,g.available)))throw Error('Восстановленный календарь нарушает ограничения');
   return {period:t+1,target:q.demand,actual:beta*q.demand,imports,requiredImports:q.imports,importLimit:p.importLimits[t],investment,budget:p.budgets[t],commissioned:sum(groups.map(g=>g.commissioned)),groups,resources:resourceUse};
  });
  if(p.totalBudget!==undefined&&!near(sum(rows.map(r=>r.investment)),p.totalBudget))throw Error('Нарушен общий инвестиционный лимит');
  if(!finite(beta)||Math.abs(beta-certificate.objective)>1e-6||certificate.upper<beta-1e-6||certificate.gap>1e-6)throw Error('Оптимальность не подтверждена');
  const full=beta>=1-1e-7;
  return {beta,full,rows,upper:certificate.upper,gap:certificate.gap,variables:size,constraints:b.length,iterations:lp.iterations,labels,bottlenecks:constraintsReport(rows),totalBudget:p.totalBudget??null};
 }
 // Slack in the reconstructed feasible calendar, not a causal ranking or shadow price.
 // A full-target gap uses this calendar unchanged; reoptimization can alter it.
 function constraintsReport(rows){
  const report=[];
  function add(period,kind,name,unit,used,limit,required=null){
   const tolerance=1e-6*Math.max(1,Math.abs(limit)),slack=limit-used;
   report.push({period,kind,name,unit,used,limit,slack,utilization:limit>0?100*used/limit:null,state:Math.abs(slack)<=tolerance?'binding':'reserve',fullTargetGap:required===null?null:Math.max(0,required-limit)});
  }
  for(const r of rows){
   add(r.period,'investment','Инвестиции','млрд ₽',r.investment,r.budget);
   add(r.period,'imports','Импорт','млрд ₽',r.imports,r.importLimit,r.requiredImports);
   for(const g of r.groups)add(r.period,'capacity',g.name,'млрд ₽ выпуска',g.realized,g.available,g.required);
   for(const v of r.resources)add(r.period,'resource',v.name,v.unit,v.used,v.limit,v.required);
  }
  return report;
 }
 function validatePassport(d,names,sha){
  if(!d||d.schema!=='economic-resource-assumptions-v1'||d.year!==2021||!(/^[a-f0-9]{64}$/.test(sha||''))||d.balanceSha256!==sha||JSON.stringify(d.groups)!==JSON.stringify(names)||!Array.isArray(d.resources)||!d.resources.length||d.resources.length>7||d.resources.some(r=>!r||typeof r.name!=='string'||!r.name.trim()||r.name.length>100||typeof r.unit!=='string'||!r.unit.trim()||r.unit.length>40||typeof r.source!=='string'||!r.source.trim()||r.source.length>300||!finite(r.limit)||r.limit<0||r.limit>1e12||!Array.isArray(r.intensity)||r.intensity.length!==names.length||r.intensity.some(x=>!finite(x)||x<0||x>1e9)||!r.intensity.some(x=>x>0)||(r.labor!==undefined&&typeof r.labor!=='boolean'))||new Set(d.resources.map(r=>r.name.trim())).size!==d.resources.length)throw Error('Несовместимый паспорт ресурсов или версия баланса');
  return d.resources.map(r=>({name:r.name,unit:r.unit,source:r.source,limit:r.limit,intensity:[...r.intensity],labor:r.labor===true}));
 }
 function resizeResource(r,previous,years){
  if(!Number.isInteger(years)||years<1||years>15)throw Error('Недопустимый горизонт');
  return {limits:Array.from({length:years},(_,i)=>previous?.limits[i]??String(r.limit)),prod:r.labor?(previous?.prod??'0'):'0'};
 }
 function explainResult(r){
  const row=r.rows.find(v=>v.target>0);
  return {beta:r.beta,upper:r.upper,gap:r.gap,example:row?{period:row.period,target:row.target,actual:row.actual}:null};
 }
 return {calculate,constraintsReport,validatePassport,resizeResource,explainResult};
})();
if(typeof module!=='undefined')module.exports=HorizonFeasibility;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),status=$('hf-status');if(!status)return;
 const f=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumFractionDigits:3}):'—';
 const table=(host,headers,rows)=>{const t=node('table',''),h=t.createTHead().insertRow(),b=t.createTBody();for(const v of headers){const th=node('th',v);th.scope='col';h.append(th)}for(const r of rows){const tr=b.insertRow();for(const v of r){const c=tr.insertCell();if(v instanceof Node)c.append(v);else c.textContent=v??'—'}}host.replaceChildren(t)};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root),m=entry.data;
  const input=(v,min,max,label)=>{const x=node('input','');x.type='number';x.min=min;x.max=max;x.step='any';x.value=v;x.setAttribute('aria-label',label);return x};
  const growth=m.names.map(n=>input(3,0,20,'Рост спроса: '+n));
  table($('hf-growth'),['Группа','Рост конечного спроса, % за период'],m.names.map((n,i)=>[n,growth[i]]));
  const totalBudgetInput=$('hf-total-budget');
  const keys=['years','lag','spare','capital','depreciation'],fields=keys.map(k=>$('hf-'+k)),exp=$('hf-export'),periodPick=$('hf-period'),run=$('hf-run');let periodFields=[],answer=null,params=null,imported=[],readSerial=0;
  const valid=x=>x.value&&x.validity.valid&&Number.isFinite(x.valueAsNumber);
  const calButton=$('hf-calendar-compare'),calStatus=$('hf-calendar-status'),calHost=$('hf-calendar-results'),calExport=$('hf-calendar-export');
  function resetCalendar(){
   if(!calButton)return;
   calButton.disabled=true;calExport.disabled=true;calExport.onclick=null;calHost.replaceChildren();calStatus.textContent='Сначала выполните основной расчёт.';
  }
  if(calButton){
   // Parameter controls are all in this section. Clear comparisons before
   // handlers change the inputs or start a new calculation.
   const section=run.closest('section');
   const invalidate=e=>{if(e.target.id!=='hf-period'&&!e.target.id.startsWith('hf-bottleneck-'))resetCalendar();};
   section.addEventListener('input',invalidate,true);section.addEventListener('change',invalidate,true);
   run.addEventListener('click',resetCalendar,true);$('hf-resource-remove').addEventListener('click',resetCalendar,true);
   calButton.onclick=()=>{
    if(!params||!answer){resetCalendar();return;}
    calButton.disabled=true;calExport.disabled=true;calExport.onclick=null;calHost.replaceChildren();
    try{
     const report=HorizonCalendar.compare(m,params,ResourcePlan.solve,HorizonFeasibility.calculate);
     table(calHost,['Календарь','Доля цели, %','Разница, п. п.','Лимит, млрд ₽','Использовано, млрд ₽','Не использовано из доступного лимита, млрд ₽','Лимиты по периодам, млрд ₽'],report.rows.map(r=>[r.title,r.state==='calculated'?f(100*r.beta):'Расчёт недоступен',f(r.deltaPP),f(report.investmentLimit),f(r.spent),f(r.unusedBudget),r.id==='optimized'?'Свободное распределение в пределах общего лимита':r.budgets.map(f).join(' / ')]));
     const complete=report.rows.filter(r=>r.state==='calculated').length;
     calStatus.textContent='Рассчитано '+complete+' из '+report.rows.length+' вариантов. Общий доступный лимит '+f(report.investmentLimit)+' млрд ₽. Сумма годовых лимитов '+f(report.total)+' млрд ₽. Из них до последнего допустимого срока инвестирования: '+f(report.productiveBudget)+' млрд ₽; в поздних периодах (ввод за горизонтом): '+f(report.lateBudget)+' млрд ₽; исключено общим лимитом: '+f(report.excludedByTotalCap)+' млрд ₽. Периодов перераспределения: '+report.eligiblePeriods+'. Это условные лимиты, не подтверждённое финансирование.';
     calExport.disabled=!complete;
     calExport.onclick=()=>csv('horizon-calendar-comparison-2021.csv',[['Вариант','Состояние','Общий лимит','Годовые лимиты до срока ввода','Лимиты поздних периодов','Исключено общим лимитом','Не использовано из доступного лимита','Доля цели','Разница, п. п.','Период','Лимит','Инвестиции','Ввод мощности','Целевой спрос','Реализуемый спрос','Верхняя граница','Невязка','SHA-256','Манифест'],...report.rows.flatMap(r=>r.budgets.map((b,i)=>[r.title,r.state,report.investmentLimit,report.productiveBudget,report.lateBudget,report.excludedByTotalCap,r.unusedBudget,r.beta,r.deltaPP,i+1,b,r.calendar[i]?.investment??null,r.calendar[i]?.commissioned??null,r.calendar[i]?.target??null,r.calendar[i]?.actual??null,r.upper,r.gap,entry.sha256,manifest.data_fingerprint]))]);
    }catch{calStatus.textContent='Сравнение недоступно для заданных параметров.';}
    finally{calButton.disabled=false;}
   };
  }

  const needHost=$('hf-needs-results'),needStatus=$('hf-needs-status'),needExport=$('hf-needs-export');
  function clearNeeds(){
   if(!needHost)return;
   needHost.replaceChildren();needStatus.textContent='Выполните основной расчёт.';needExport.disabled=true;needExport.onclick=null;
  }
  function drawNeeds(){
   if(!needHost||!answer||!params)return;
   clearNeeds();
   try{
    const report=HorizonRequirements.build(answer,params);
    const rows=report.rows;
    const fmtGap=rows=>rows.length?rows.join('; '):'—';
    table(needHost,['Период','Инвестиции для цели, млрд ₽','Годовой лимит','Превышение лимита','Импорт для цели, млрд ₽','Дефицит импорта','Другие ресурсы: дефицит','Мощности до ввода: дефицит'],rows.map(r=>[r.period,f(r.investment),f(r.budget),f(r.investmentGap),f(r.imports),f(r.importGap),fmtGap(r.resources.filter(v=>v.gap>0).map(v=>v.name+': '+f(v.gap)+' '+v.unit)),fmtGap(r.groups.filter(g=>g.uncovered>1e-8*Math.max(1,g.required)).map(g=>g.name+': '+f(g.uncovered)+' млрд ₽ выпуска'))]));
    needStatus.textContent=(report.minimumInvestment===null?'Полная траектория невозможна при заданном лаге и резерве до первого ввода. Условные инвестиции для последующих периодов: ':'Минимум инвестиций без годовых лимитов: ')+f(report.investment)+' млрд ₽. Общий доступный лимит '+f(report.investmentLimit)+' млрд ₽. Дефицит инвестиций по горизонту '+f(report.totalGap)+' млрд ₽. '+(report.annualCapsRespected?'Календарь укладывается в годовые лимиты.':'Календарь превышает некоторые годовые лимиты; возможны другие распределения.')+(report.resourceGaps?' Есть отдельные ресурсные дефициты.':' По подключённым ресурсам дефицита не выявлено.');
    needExport.disabled=false;
    needExport.onclick=()=>csv('horizon-full-target-needs-2021.csv',[['Период','Тип','Наименование','Единица','Потребность','Лимит или резерв','Дефицит','SHA-256','Манифест'],['Горизонт','investment_total','Инвестиции за горизонт','млрд ₽',report.investment,report.investmentLimit,report.totalGap,entry.sha256,manifest.data_fingerprint],...rows.flatMap(r=>[[r.period,'investment','Инвестиции','млрд ₽',r.investment,r.budget,r.investmentGap,entry.sha256,manifest.data_fingerprint],[r.period,'imports','Импорт','млрд ₽',r.imports,r.importLimit,r.importGap,entry.sha256,manifest.data_fingerprint],...r.resources.map(v=>[r.period,'resource',v.name,v.unit,v.required,v.limit,v.gap,entry.sha256,manifest.data_fingerprint]),...r.groups.map(g=>[r.period,'capacity',g.name,'млрд ₽ выпуска',g.required,g.spare+g.additionalCapacity,g.uncovered,entry.sha256,manifest.data_fingerprint]),...r.investmentGroups.map(g=>[r.period,'investment_group',g.name,'млрд ₽',g.value,null,null,entry.sha256,manifest.data_fingerprint])])]);
   }catch{needStatus.textContent='Расчёт потребностей недоступен.';}
  }
  const bottleneckKind=$('hf-bottleneck-kind'),bottleneckState=$('hf-bottleneck-state'),bottleneckExport=$('hf-bottleneck-export'),bottleneckTable=$('hf-bottleneck-table'),bottleneckStatus=$('hf-bottleneck-status');
  function drawBottlenecks(){
   if(!answer||!bottleneckTable)return;
   const rows=answer.bottlenecks.filter(r=>(bottleneckKind.value==='all'||r.kind===bottleneckKind.value)&&(bottleneckState.value==='all'||r.state===bottleneckState.value));
   const names={investment:'Инвестиции',imports:'Импорт',capacity:'Мощности',resource:'Дополнительный ресурс'};
   table(bottleneckTable,['Период','Тип','Ограничение','Единица','Использовано','Лимит','Резерв','Дефицит полной цели*'],rows.map(r=>[r.period,names[r.kind],r.name,r.unit,f(r.used),f(r.limit),f(r.slack),f(r.fullTargetGap)]));
   bottleneckStatus.textContent='Показано '+rows.length+' из '+answer.bottlenecks.length+' ограничений; активных по численной точности: '+answer.bottlenecks.filter(r=>r.state==='binding').length+'.';
   bottleneckExport.disabled=!rows.length;
   bottleneckExport.onclick=()=>csv('horizon-constraints-2021.csv',[['Период','Тип','Ограничение','Единица','Использовано','Лимит','Резерв','Использование, %','Состояние','Дефицит полной цели при фиксированном календаре','Доля выполнения','SHA-256','Манифест'],...rows.map(r=>[r.period,names[r.kind],r.name,r.unit,r.used,r.limit,r.slack,r.utilization,r.state,r.fullTargetGap,answer.beta,entry.sha256,manifest.data_fingerprint])]);
  }
  if(bottleneckKind&&bottleneckState){bottleneckKind.onchange=drawBottlenecks;bottleneckState.onchange=drawBottlenecks;}
  function clear(){answer=null;params=null;$('hf-worked-result').textContent='';resetCalendar();clearNeeds();if(bottleneckTable){bottleneckTable.replaceChildren();bottleneckExport.disabled=true;bottleneckStatus.textContent='Выполните расчёт.';}exp.disabled=true;periodPick.disabled=true;$('hf-results').replaceChildren();$('hf-detail').replaceChildren();$('hf-resource-results').replaceChildren();$('hf-resource-export').disabled=true;status.textContent='Параметры изменены. Выполните расчёт.';}
  function periods(){
   clear();if(!valid(fields[0]))return;
   const n=fields[0].valueAsNumber,prior=periodFields;totalBudgetInput.max=String(n*100000);periodFields=Array.from({length:n},(_,i)=>({floor:input(prior[i]?.floor.value??100,0,100,'Обязательная доля '+(i+1)),budget:input(prior[i]?.budget.value??1000,0,100000,'Инвестиции '+(i+1)),imports:input(prior[i]?.imports.value??500,0,100000,'Импорт '+(i+1))}));
   table($('hf-calendar'),['Период','Обязательная доля траектории, %','Лимит инвестиций, млрд ₽','Лимит импорта, млрд ₽'],periodFields.map((r,i)=>[i+1,r.floor,r.budget,r.imports]));periodFields.flatMap(r=>Object.values(r)).forEach(x=>x.oninput=clear);resourceInputs(true);
  }
  let resourceFields=[];
  function resourceInputs(preserve=false){
   const previous=preserve?new Map(resourceFields.map(v=>[v.r.name,{limits:v.limits.map(x=>x.value),prod:v.prod.value}])):new Map();
   resourceFields=imported.map(r=>{const values=HorizonFeasibility.resizeResource(r,previous.get(r.name),periodFields.length);return {r,limits:values.limits.map((value,i)=>input(value,0,1e12,'Лимит '+r.name+' / '+(i+1))),prod:input(values.prod,-10,20,'Годовое изменение производительности: '+r.name)}});

   const host=$('hf-resource-input');host.replaceChildren();
   for(const v of resourceFields){const article=node('article','');article.append(node('h3',v.r.name+' · '+v.r.unit),node('p',v.r.source));const box=node('div','');box.className='table-scroll';table(box,['Период','Дополнительный лимит'],v.limits.map((x,i)=>[i+1,x]));article.append(box);if(v.r.labor){const label=node('label','Годовое изменение производительности после импортированного исходного коэффициента, %');label.append(v.prod);article.append(label);}host.append(article);[...v.limits,v.prod].forEach(x=>x.oninput=clear);}
  }
  const file=$('hf-resource-file'),fileStatus=$('hf-resource-status');
  file.onchange=async()=>{const serial=++readSerial;imported=[];resourceInputs();clear();const selected=file.files?.[0];if(!selected){fileStatus.textContent='Ресурсы не подключены.';return}
   fileStatus.textContent='Проверяем паспорт ресурсов…';
   try{if(selected.size>200000)throw Error('Файл слишком большой');const d=JSON.parse(await selected.text());if(serial!==readSerial)return;
    imported=HorizonFeasibility.validatePassport(d,m.names,entry.sha256);fileStatus.textContent='Подключено ограничений: '+imported.length+'. Коэффициенты — пользовательские допущения.';resourceInputs();clear();
   }catch(e){if(serial===readSerial){fileStatus.textContent='Файл отклонён: '+String(e.message||e);clear()}}
  };
  $('hf-resource-remove').onclick=()=>{++readSerial;file.value='';imported=[];fileStatus.textContent='Ресурсы не подключены.';resourceInputs();clear()};
  function detail(){if(!answer)return;const r=answer.rows[Number(periodPick.value)];if(!r)return;table($('hf-detail'),['Группа','Целевой выпуск','Реализуемый выпуск','Доступный дополнительный выпуск','Введённая мощность','Инвестиции'],r.groups.map(g=>[g.name,f(g.required),f(g.realized),f(g.available),f(g.commissioned),f(g.investment)]));}
  run.onclick=()=>{
   clear();if(![...fields,...growth,...periodFields.flatMap(r=>Object.values(r))].every(valid)){status.textContent='Проверьте параметры.';return}
   const [years,lag,spare,capitalRatio,depreciation]=fields.map(x=>x.valueAsNumber),p={years,lag,spare,capitalRatio,depreciation,growth:growth.map(x=>x.valueAsNumber),floors:periodFields.map(r=>r.floor.valueAsNumber),budgets:periodFields.map(r=>r.budget.valueAsNumber),importLimits:periodFields.map(r=>r.imports.valueAsNumber)};
   if(!totalBudgetInput.validity.valid){status.textContent='Проверьте общий инвестиционный лимит.';return}
   if(totalBudgetInput.value!=='')p.totalBudget=totalBudgetInput.valueAsNumber;
   if(file.files?.length&&!imported.length){status.textContent='Паспорт ресурсов не принят; удалите его или загрузите корректный.';return}
   if(resourceFields.some(v=>[...v.limits,v.prod].some(x=>!valid(x)))){status.textContent='Заполните все годовые лимиты ресурсов.';return}
   p.resources=resourceFields.map(v=>({...v.r,limits:v.limits.map(x=>x.valueAsNumber),annualProductivity:v.r.labor?v.prod.valueAsNumber:0}));
   try{const r=HorizonFeasibility.calculate(m,p,ResourcePlan.solve);answer=r;params=p;
    if(calButton){calButton.disabled=false;calStatus.textContent='Основной расчёт готов. Можно сравнить календари.';}
    status.textContent=(r.full?'Все обязательные цели допустимы в модели.':'Исходные обязательные цели недопустимы. Максимальная общая доля: '+f(r.beta*100)+'%.')+' Двойственная граница: '+f(r.upper*100)+'%; невязка '+r.gap.toExponential(2)+'. '+(p.resources.length?'Подключено условных ресурсных ограничений: '+p.resources.length+'.':'Труд и натуральные ресурсы не проверены: паспорт не подключён.');
    const explained=HorizonFeasibility.explainResult(r),e=explained.example,precise=v=>v.toLocaleString('ru',{maximumSignificantDigits:9});
    $('hf-worked-result').textContent='Условный результат модели, не статистика. '+(e?'Период '+e.period+': цель '+precise(e.target)+' млрд ₽ × '+precise(explained.beta*100)+'% / 100 = '+precise(e.actual)+' млрд ₽ реализуемого спроса (округление только для показа).':'Все обязательные приросты нулевые: доля 100% не означает дополнительный выпуск.')+' Двойственная граница — верхняя оценка оптимума; невязка — численный разрыв в долях, а не недостающий объём ресурсов.';
    table($('hf-results'),['Период','Целевой спрос','Реализуемый спрос','Импорт','Лимит импорта','Инвестиции','Лимит инвестиций','Введённая мощность'],r.rows.map(v=>[v.period,f(v.target),f(v.actual),f(v.imports),f(v.importLimit),f(v.investment),f(v.budget),f(v.commissioned)]));
    periodPick.replaceChildren(...r.rows.map((v,i)=>new Option(String(v.period),String(i))));periodPick.disabled=false;detail();exp.disabled=false;drawBottlenecks();drawNeeds();
    if(p.resources.length){table($('hf-resource-results'),['Период','Ресурс','Единица','Потребность цели','Использовано','Лимит'],r.rows.flatMap(v=>v.resources.map(a=>[v.period,a.name,a.unit,f(a.required),f(a.used),f(a.limit)])));const e=$('hf-resource-export');e.disabled=false;e.onclick=()=>csv('horizon-resources-2021.csv',[['Период','Ресурс','Единица','Источник','Целевая потребность','Использовано','Лимит','Годовая производительность, %','Группа','Прямой коэффициент','SHA-256','Манифест'],...r.rows.flatMap((v,t)=>v.resources.map((a,i)=>[v.period,a.name,a.unit,a.source,a.required,a.used,a.limit,p.resources[i].annualProductivity,'','',entry.sha256,manifest.data_fingerprint])),...p.resources.flatMap(a=>m.names.map((name,i)=>['',a.name,a.unit,a.source,'','','',a.annualProductivity,name,a.intensity[i],entry.sha256,manifest.data_fingerprint]))]);}
    exp.onclick=()=>csv('horizon-feasibility-2021.csv',[['База','Период','Группа','Рост спроса, %','Обязательная доля, %','Годовой лимит инвестиций','Общий лимит инвестиций','Лимит импорта','Лаг','Капиталоёмкость','Выбытие, %','Резерв, %','Доля выполнения','Двойственная граница','Целевой выпуск','Реализуемый выпуск','Доступный выпуск','Ввод мощности','Инвестиции','SHA-256','Манифест'],...r.rows.flatMap((v,t)=>v.groups.map((g,i)=>[2021,v.period,g.name,p.growth[i],p.floors[t],v.budget,p.totalBudget??null,v.importLimit,p.lag,p.capitalRatio,p.depreciation,p.spare,r.beta,r.upper,g.required,g.realized,g.available,g.commissioned,g.investment,entry.sha256,manifest.data_fingerprint]))]);
   }catch(e){console.error(e);status.textContent='Расчёт не подтверждён: '+String(e.message||e)}
  };
  totalBudgetInput.oninput=clear;fields[0].oninput=periods;[...fields.slice(1),...growth].forEach(x=>x.oninput=clear);periodPick.onchange=detail;periods();run.click();
 }catch(e){console.error(e);status.textContent='Проверенный баланс недоступен.'}
});