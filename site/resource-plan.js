/* Linear allocation of additional domestic final demand, 2021 balance.
   All quantities are billion rubles in the base-year valuation. */
const ResourcePlan=(()=>{
 const EPS=1e-9,sum=a=>a.reduce((s,v)=>s+v,0);
 const dot=(a,b)=>sum(a.map((v,i)=>v*b[i]));
 function solve(A,b,c,options={}){
  const n=c.length,m=b.length;
  if(!n||!m||A.length!==m||A.some(r=>r.length!==n||r.some(v=>!Number.isFinite(v)||(!options.signed&&v<0)))||b.some(v=>!Number.isFinite(v)||v<0)||c.some(v=>!Number.isFinite(v)))throw Error('Invalid LP');
  // Nonnegative RHS: origin is feasible, slack variables provide the initial basis.
  const size=n+m,t=A.map((r,i)=>[...r,...Array.from({length:m},(_,j)=>i===j?1:0),b[i]]);
  t.push([...c.map(v=>-v),...Array(m).fill(0),0]);
  const basis=Array.from({length:m},(_,i)=>n+i);
  let iterations=0,stalled=0,bland=!options.fast;
  // Bland's rule avoids cycling on degenerate constraints.
  for(;;){
   if(++iterations>10000)throw Error('LP iteration limit');
   let enter=t[m].slice(0,size).findIndex(v=>v< -EPS);
   if(!bland&&enter>=0)for(let j=enter+1;j<size;j++)if(t[m][j]<t[m][enter]-EPS)enter=j;
   if(enter<0)break;
   let leave=-1,best=Infinity;
   for(let i=0;i<m;i++)if(t[i][enter]>EPS){
    const q=Math.max(0,t[i][size])/t[i][enter];
    if(q<best-EPS||(Math.abs(q-best)<=EPS&&(leave<0||basis[i]<basis[leave]))){best=q;leave=i}
   }
   if(leave<0)throw Error('Unbounded objective');
   const before=t[m][size];
   const pivot=t[leave][enter];t[leave]=t[leave].map(v=>v/pivot);
   for(let i=0;i<=m;i++)if(i!==leave){const k=t[i][enter];if(k!==0)t[i]=t[i].map((v,j)=>v-k*t[leave][j])}
   basis[leave]=enter;
   if(!bland){stalled=t[m][size]-before<=EPS?stalled+1:0;if(stalled>=20)bland=true;}
  }
  const x=Array(n).fill(0);
  basis.forEach((j,i)=>{if(j<n)x[j]=Math.max(0,t[i][size])});
  const slack=b.map((v,i)=>v-dot(A[i],x));
  if(x.some(v=>!Number.isFinite(v))||slack.some((v,i)=>!Number.isFinite(v)||v< -1e-6*Math.max(1,b[i])))throw Error('LP feasibility check failed');
  const dual=t[m].slice(n,n+m),objective=dot(c,x),dualObjective=dot(dual,b);
  const dualSlack=c.map((v,j)=>sum(A.map((row,i)=>dual[i]*row[j]))-v);
  const gap=Math.abs(dualObjective-objective);
  if(![objective,dualObjective,gap].every(Number.isFinite)||dual.some(v=>!Number.isFinite(v)||v< -1e-7)||dualSlack.some((v,j)=>!Number.isFinite(v)||v< -1e-7*Math.max(1,Math.abs(c[j])))||gap>1e-6*Math.max(1,Math.abs(objective)))throw Error('LP optimality check failed');
  const result={x,objective,slack,iterations,dual,dualObjective,gap};
  if(options.returnBasis)result.optimalBasis={indices:[...basis],rows:t.slice(0,m).map(r=>r.slice())};
  return result;
 }
 // Dual diagnostics are local to the current optimum; not causal estimates.
 function constraintDiagnostics(labels,b,result){
  if(!Array.isArray(labels)||labels.length!==b.length||result.slack.length!==b.length||result.dual.length!==b.length)throw Error("Invalid constraint diagnostics");
  return labels.map((label,i)=>{
   const limit=b[i],slack=result.slack[i],dual=result.dual[i];
   if(![limit,slack,dual].every(Number.isFinite)||limit<0||slack< -1e-6*Math.max(1,limit)||dual< -1e-7)throw Error("Invalid constraint certificate");
   const binding=Math.abs(slack)<=1e-6*Math.max(1,limit);
   const price=Math.max(0,dual);
   return {label,limit,used:limit-slack,slack,binding,shadowPrice:price};
  });
 }
 function model(m,p){
  const n=m.names.length;
  if(n!==19||m.demand.length!==n||m.output.length!==n||m.imports.length!==n||m.effects.length!==n||m.effects.some(r=>r.length!==n)||m.demand.some(v=>!Number.isFinite(v)||v<=0)||m.output.some(v=>!Number.isFinite(v)||v<=0)||m.imports.some(v=>!Number.isFinite(v)||v<0)||m.effects.flat().some(v=>!Number.isFinite(v)||v<0))throw Error('Unsupported balance');
  if(![p.budget,p.importLimit,p.penalty].every(Number.isFinite)||p.budget<0||p.budget>100000||p.importLimit<0||p.importLimit>100000||p.penalty<0||p.penalty>10||[p.priority,p.maxDemand,p.cap].some(r=>r.length!==n)||p.priority.some(v=>!Number.isFinite(v)||v<0||v>10)||p.maxDemand.some(v=>!Number.isFinite(v)||v<0||v>20)||p.cap.some(v=>!Number.isFinite(v)||v<0||v>100))throw Error('Invalid constraints');
  const coeff=m.effects.map(row=>row.map((v,j)=>v/m.demand[j])),imp=m.imports.map((v,j)=>v/m.demand[j]);
  const A=[Array(n).fill(1),imp,...coeff,...Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:0))];
  const b=[p.budget,p.importLimit,...m.output.map((v,i)=>v*p.cap[i]/100000),...m.demand.map((v,i)=>v*p.maxDemand[i]/100000)];
  const names=['Максимум конечного спроса','Максимум взвешенного спроса','Приоритеты с учётом импорта'];
  const objectives=[Array(n).fill(1),p.priority,p.priority.map((v,i)=>v-p.penalty*imp[i])];
  const constraintLabels=["Лимит конечного спроса","Лимит импортных затрат",...m.names.map(name=>"Предел выпуска: "+name),...m.names.map(name=>"Предел спроса: "+name)];
  const results=objectives.map((c,i)=>{
   const r=solve(A,b,c),output=coeff.map(row=>dot(row,r.x)),imports=dot(imp,r.x),direct=sum(r.x),priority=dot(p.priority,r.x);
   return {...r,name:names[i],direct,imports,priority,output,gross:sum(output),usedBudget:p.budget-direct,unusedImport:p.importLimit-imports,capacitySlack:output.map((v,j)=>b[2+j]-v),objectiveCoefficients:c,constraints:constraintDiagnostics(constraintLabels,b,r)};
  });
  return {results,coeff,imp,A,b};
 }
 // Re-solve the same LP at explicitly chosen budget endpoints.
 function budgetSweep(m,p,otherBudget,points,objective){
  if(!Number.isFinite(otherBudget)||otherBudget<0||otherBudget>100000||otherBudget===p.budget||!Number.isInteger(points)||points<2||points>11||!Number.isInteger(objective)||objective<0||objective>2)throw Error("Invalid budget sweep");
  const base=model(m,p),c=base.results[objective].objectiveCoefficients;
  const lo=Math.min(p.budget,otherBudget),hi=Math.max(p.budget,otherBudget);
  const rows=Array.from({length:points},(_,i)=>{
   const budget=i===0?lo:i===points-1?hi:lo+(hi-lo)*i/(points-1);
   const b=[...base.b];b[0]=budget;
   const r=solve(base.A,b,c);
   return {budget,direct:sum(r.x),imports:dot(base.imp,r.x),gross:sum(base.coeff.map(row=>dot(row,r.x))),objective:r.objective,shadowPrice:Math.max(0,r.dual[0]),unusedBudget:r.slack[0],gap:r.gap};
  });
  return {criterion:base.results[objective].name,rows};
 }
 return {solve,model,constraintDiagnostics,budgetSweep};
})();
if(typeof module!=='undefined')module.exports=ResourcePlan;

if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),form=$('opt-form');if(!form)return;
 const status=$('opt-status'),controls=$('opt-controls'),results=$('opt-results'),detail=$('opt-detail'),download=$('opt-csv'),select=$('opt-choice');
 const fmtValue=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumFractionDigits:3}):'—',fields=['opt-budget','opt-import','opt-penalty','opt-cap','opt-max'];
 const table=(host,headers,rows)=>{const t=node('table',''),h=t.createTHead().insertRow(),b=t.createTBody();for(const v of headers){const th=node('th',v);th.scope='col';h.append(th)}for(const row of rows){const tr=b.insertRow();for(const v of row){const td=tr.insertCell();if(v instanceof Node)td.append(v);else td.textContent=v??'—'}}host.replaceChildren(t)};
 const field=(value,min,max,label)=>{const x=node('input','');x.type='number';x.value=value;x.min=min;x.max=max;x.step='0.1';x.setAttribute('aria-label',label);return x};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root),m=entry.data,n=m.names.length,qs=new URLSearchParams(location.search);
  const evidence=()=>[['Статус','Условный сценарий; не официальная статистика'],['Источник','https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'],['Базовый год',2021],['Версия',version||''],['Отпечаток манифеста',manifest.data_fingerprint],['Файл','sectors.json'],['SHA-256',entry.sha256]];
  const vector=(name,d,min,max)=>{const raw=qs.get(name);if(!raw)return Array(n).fill(d);const v=raw.split(',').map(Number);return v.length===n&&v.every(x=>Number.isFinite(x)&&x>=min&&x<=max)?v:Array(n).fill(d)};
  const w=vector('opt-priority',1,0,10),caps=vector('opt-caps',10,0,100),max=vector('opt-maxima',20,0,20);
  const priority=m.names.map((v,i)=>field(w[i],0,10,'Вес: '+v)),cap=m.names.map((v,i)=>field(caps[i],0,100,'Предел выпуска: '+v)),maximum=m.names.map((v,i)=>field(max[i],0,20,'Предел спроса: '+v));
  table(controls,['Группа продукции','Приоритет (0–10)','Макс. прирост конечного спроса, %','Макс. прирост выпуска, %'],m.names.map((v,i)=>[v,priority[i],maximum[i],cap[i]]));
  restore(fields);
  let latest=null,params=null;
  const constraintHost=node('section','');constraintHost.id='opt-constraint-diagnostics';detail.after(constraintHost);
  const sweepHost=node('section','');sweepHost.id='opt-budget-sensitivity';constraintHost.after(sweepHost);
  sweepHost.append(node('h3','Чувствительность плана к лимиту спроса'),node('p','Условные варианты: меняется только лимит конечного спроса. Остальные параметры и выбранный критерий фиксированы; каждый вариант решается заново. Это не прогноз бюджета.'));
  const sweepLabel=node('label','Другой лимит спроса, млрд ₽ '),sweepInput=field('',0,100000,'Другой лимит спроса, млрд ₽');sweepInput.step='any';sweepInput.id='opt-sweep-budget';sweepLabel.append(sweepInput);sweepHost.append(sweepLabel);
  const sweepRun=node('button','Сравнить 6 вариантов'),sweepExport=node('button','Скачать сравнение CSV'),sweepStatus=node('p',''),sweepTable=node('div','');
  sweepRun.type=sweepExport.type='button';sweepRun.id='opt-sweep-run';sweepExport.id='opt-sweep-export';sweepStatus.id='opt-sweep-status';sweepStatus.setAttribute('role','status');sweepTable.className='table-scroll';
  sweepHost.append(sweepRun,sweepExport,sweepStatus,sweepTable);
  let sweep=null;
  function clearSweep(){sweep=null;sweepExport.disabled=true;sweepRun.disabled=!latest;sweepTable.replaceChildren();sweepStatus.textContent='Укажите другой лимит и запустите расчёт.';}
  sweepInput.oninput=clearSweep;
  sweepRun.onclick=()=>{
   clearSweep();
   try{
    if(!latest||sweepInput.value===''||!sweepInput.validity.valid)throw Error('Введите другой допустимый лимит');
    sweep=ResourcePlan.budgetSweep(m,params,sweepInput.valueAsNumber,6,Number(select.value)||0);
    table(sweepTable,['Лимит, млрд ₽','Спрос, млрд ₽','Выпуск, млрд ₽','Импорт, млрд ₽','Целевая функция, усл. ед.','Двойственная оценка','Остаток лимита, млрд ₽'],sweep.rows.map(r=>[r.budget,r.direct,r.gross,r.imports,r.objective,r.shadowPrice,r.unusedBudget].map(fmtValue)));
    sweepStatus.textContent=sweep.criterion+' · 6 условных вариантов. Двойственная оценка относится только к соответствующему оптимуму.';
    sweepExport.disabled=false;
   }catch(e){sweepStatus.textContent='Расчёт отклонён: '+e.message;}
  };
  sweepExport.onclick=()=>{
   if(!sweep)return;
   csv('resource-budget-sensitivity-2021.csv',[...evidence(),['Критерий',sweep.criterion],['Лимит импорта, млрд ₽',params.importLimit],['Штраф импорта',params.penalty],['Группа','Вес','Предел спроса, %','Предел выпуска, %'],...m.names.map((name,i)=>[name,params.priority[i],params.maxDemand[i],params.cap[i]]),['Лимит спроса, млрд ₽','Спрос, млрд ₽','Выпуск, млрд ₽','Импорт, млрд ₽','Целевая функция','Двойственная оценка','Остаток лимита, млрд ₽','Невязка оптимальности'],...sweep.rows.map(r=>[r.budget,r.direct,r.gross,r.imports,r.objective,r.shadowPrice,r.unusedBudget,r.gap])]);
  };
  clearSweep();
  function showDetail(){
   clearSweep();
   constraintHost.replaceChildren();if(!latest)return;const r=latest.results[Number(select.value)||0];
   table(detail,['Группа','Прирост спроса, млрд ₽','Прирост спроса, % базы','Прирост выпуска, млрд ₽','Прирост выпуска, % базы','Импорт от спроса группы, млрд ₽','Остаток условного лимита выпуска, млрд ₽'],m.names.map((name,i)=>[name,fmtValue(r.x[i]),fmtValue(r.x[i]*100000/m.demand[i]),fmtValue(r.output[i]),fmtValue(r.output[i]*100000/m.output[i]),fmtValue(r.x[i]*latest.imp[i]),fmtValue(Math.max(0,r.capacitySlack[i]))]));
   constraintHost.append(node('h3','Ограничения выбранного плана'),node('p','Двойственная оценка — локальная оценка изменения выбранной цели при увеличении лимита на 1 млрд руб. Остаток лимита и двойственная оценка не доказывают возможность расширения мощности. Нулевой остаток может иметь нулевую оценку. При значительных изменениях требуется новый расчёт.'));
   const host=node('div','');host.className='table-scroll';constraintHost.append(host);
   const ordered=[...r.constraints].sort((a,b)=>Number(b.binding)-Number(a.binding)||b.shadowPrice-a.shadowPrice);
   table(host,['Ограничение','Лимит, млрд ₽','Использовано, млрд ₽','Остаток, млрд ₽','Активно','Двойственная оценка'],ordered.map(x=>[x.label,fmtValue(x.limit),fmtValue(x.used),fmtValue(x.slack),x.binding?'Да':'Нет',fmtValue(x.shadowPrice)]));
   const exp=node('button','Скачать ограничения CSV');exp.type='button';exp.id='opt-constraints-export';constraintHost.append(exp);
   exp.onclick=()=>csv('resource-constraints-2021.csv',[...evidence(),['Критерий',r.name],['Лимит спроса, млрд ₽',params.budget],['Лимит импорта, млрд ₽',params.importLimit],['Штраф импорта',params.penalty],['Разрыв прямой и двойственной целей',r.gap],['Группа','Вес','Предел спроса, %','Предел выпуска, %'],...m.names.map((name,i)=>[name,params.priority[i],params.maxDemand[i],params.cap[i]]),['Ограничение','Лимит, млрд ₽','Использовано, млрд ₽','Остаток, млрд ₽','Активно','Двойственная оценка'],...ordered.map(x=>[x.label,x.limit,x.used,x.slack,x.binding?'Да':'Нет',x.shadowPrice])]);
  }
  function draw(){
   constraintHost.replaceChildren();results.replaceChildren();detail.replaceChildren();$('opt-chart').replaceChildren();download.disabled=true;latest=null;clearSweep();
   const all=[...priority,...cap,...maximum,...fields.map($)];
   if(all.some(x=>!x.value||!x.validity.valid||!Number.isFinite(x.valueAsNumber))){status.textContent='Проверьте допустимые пределы и веса.';return}
   const p={budget:$('opt-budget').valueAsNumber,importLimit:$('opt-import').valueAsNumber,penalty:$('opt-penalty').valueAsNumber,priority:priority.map(x=>x.valueAsNumber),maxDemand:maximum.map(x=>x.valueAsNumber),cap:cap.map(x=>x.valueAsNumber)};
   try{latest=ResourcePlan.model(m,p);params=p}catch(e){console.error(e);status.textContent='Не удалось получить допустимое решение. Проверьте данные и ограничения.';return}
   const r=latest.results;status.textContent='Рассчитано альтернатив: '+r.length+' · все решения проверены на соблюдение заданных ограничений. Исходный баланс проверен SHA-256.';
   table(results,['Критерий','Конечный спрос, млрд ₽','Взвешенный спрос, усл. ед.','Валовой выпуск, млрд ₽','Импортные затраты, млрд ₽','Неиспользованный лимит спроса, млрд ₽'],r.map(a=>[a.name,fmtValue(a.direct),fmtValue(a.priority),fmtValue(a.gross),fmtValue(a.imports),fmtValue(Math.max(0,a.usedBudget))]));
   const chart=$('opt-chart'),heading=node('h3','Сравнение рассчитанных альтернатив');chart.append(heading);
   for(const [label,key] of [['Дополнительный конечный спрос','direct'],['Дополнительный валовой выпуск','gross'],['Импортные промежуточные затраты','imports']]){
    const block=node('section','');block.className='opt-bars';block.append(node('h4',label+' · млрд ₽'));
    const max=Math.max(1,...r.map(a=>a[key]));
    for(const a of r){const row=node('div','');row.className='opt-bar-row';const text=node('p',a.name+' — '+fmtValue(a[key]));const meter=node('div','');meter.className='opt-bar-track';meter.setAttribute('aria-hidden','true');const fill=node('div','');fill.className='opt-bar-fill';fill.style.width=(100*a[key]/max)+'%';meter.append(fill);row.append(text,meter);block.append(row)}
    chart.append(block);
   }
   chart.append(node('p','Шкала едина внутри каждого показателя; между показателями длины полос не сопоставляются.'));
   chart.append(node('p','Численная проверка оптимальности: максимальное расхождение прямой и двойственной целей — '+Math.max(...r.map(a=>a.gap)).toExponential(2)+' усл. ед.'));
   showDetail();
   download.disabled=false;download.onclick=()=>csv('resource-allocation-2021.csv',[...evidence(),['Лимит спроса, млрд ₽',params.budget],['Лимит импорта, млрд ₽',params.importLimit],['Штраф импорта',params.penalty],['Альтернатива','Группа','Вес','Макс. прирост спроса, %','Макс. прирост выпуска, %','Дополнительный спрос, млрд ₽','Дополнительный выпуск, млрд ₽','Импорт от дополнительного спроса, млрд ₽','Коэффициент цели','Суммарное значение цели','Двойственная цель','Невязка оптимальности'],...r.flatMap(a=>m.names.map((name,i)=>[a.name,name,params.priority[i],params.maxDemand[i],params.cap[i],a.x[i],a.output[i],a.x[i]*latest.imp[i],a.objectiveCoefficients[i],a.objective,a.dualObjective,a.gap]))]);
   save(fields);const u=new URL(location.href);u.searchParams.set('opt-priority',p.priority.join(','));u.searchParams.set('opt-caps',p.cap.join(','));u.searchParams.set('opt-maxima',p.maxDemand.join(','));history.replaceState(null,'',u);
  }
  select.onchange=showDetail;
  $('opt-apply').onclick=()=>{const a=$('opt-cap'),b=$('opt-max');if(!a.validity.valid||!b.validity.valid||!a.value||!b.value)return;cap.forEach(x=>x.value=a.value);maximum.forEach(x=>x.value=b.value);draw()};
  $('opt-reset').onclick=()=>{priority.forEach(x=>x.value='1');cap.forEach(x=>x.value='10');maximum.forEach(x=>x.value='20');$('opt-budget').value='1000';$('opt-import').value='150';$('opt-penalty').value='2';$('opt-cap').value='10';$('opt-max').value='20';draw()};
  [...priority,...cap,...maximum].forEach(x=>x.oninput=draw);form.oninput=draw;form.onsubmit=e=>e.preventDefault();draw()
 }catch(e){console.error(e);status.textContent='Модель распределения недоступна: '+e.message}
});
