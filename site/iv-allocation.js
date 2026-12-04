/* Compact UI for the existing 19-group ResourcePlan LP. No alternative solver. */
const IVAllocation=(()=>{
 const engine=typeof module!=='undefined'?require('./resource-plan.js'):ResourcePlan;
 function parameters(n,budget,importLimit,cap,maxDemand,priority,penalty){return {budget,importLimit,penalty,cap:Array(n).fill(cap),maxDemand:Array(n).fill(maxDemand),priority:[...priority]}}
 function summarize(m,p,objective){if(![0,1,2].includes(objective))throw Error('Неизвестная цель');const z=engine.model(m,p),r=z.results[objective];const rows=m.names.map((name,i)=>({name,weight:p.priority[i],demand:r.x[i],output:r.output[i],imports:r.x[i]*z.imp[i],limit:z.b[2+i],slack:r.capacitySlack[i]}));return {rows,direct:r.direct,gross:r.gross,imports:r.imports,unusedBudget:Math.max(0,p.budget-r.direct),unusedImport:Math.max(0,p.importLimit-r.imports),gap:r.gap,objective:r.objective,dualObjective:r.dualObjective,constraints:diagnostics(r.constraints),binding:rows.filter(x=>x.limit>1e-8&&Math.abs(x.slack)<=1e-6*Math.max(1,x.limit)).map(x=>x.name),alternatives:z.results.map(x=>({name:x.name,direct:x.direct,gross:x.gross,imports:x.imports,gap:x.gap}))}}
 function diagnostics(rows){
  return rows.map((x,index)=>({...x,index,state:x.limit===0?'zero_limit':x.binding?'binding':'slack'})).sort((a,b)=>Number(b.binding)-Number(a.binding)||b.shadowPrice-a.shadowPrice);
 }
 // Compare a single relaxation using the same model and admissible parameter ranges.
 function sensitivity(m,p,objective,index,increment){
  const n=m.names.length;
  if(![0,1,2].includes(objective)||!Number.isInteger(index)||index<0||index>=2+2*n||!Number.isFinite(increment)||increment<=0||increment>10000)throw Error('Проверьте ограничение и увеличение (до 10 000 млрд ₽)');
  const base=engine.model(m,p),r=base.results[objective],old=r.constraints[index];
  const changed={...p,cap:[...p.cap],maxDemand:[...p.maxDemand]};
  if(index===0)changed.budget+=increment;
  else if(index===1)changed.importLimit+=increment;
  else if(index<2+n){const i=index-2;changed.cap[i]+=increment*100000/m.output[i];}
  else {const i=index-2-n;changed.maxDemand[i]+=increment*100000/m.demand[i];}
  const next=engine.model(m,changed),s=next.results[objective],actualIncrease=next.b[index]-base.b[index];
  if(!Number.isFinite(actualIncrease)||Math.abs(actualIncrease-increment)>1e-8*Math.max(1,increment))throw Error('Увеличение лимита не воспроизведено');
  if(base.b.some((v,i)=>i!==index&&v!==next.b[i]))throw Error('Изменилось другое ограничение');
  const actual=s.objective-r.objective,estimate=old.shadowPrice*actualIncrease,tolerance=2e-6*Math.max(1,Math.abs(r.objective),Math.abs(s.objective),Math.abs(estimate));
  if(![actual,estimate].every(Number.isFinite)||actual< -tolerance||actual>estimate+tolerance)throw Error('Не пройдена проверка чувствительности');
  return {index,label:old.label,increment:actualIncrease,oldLimit:old.limit,newLimit:next.b[index],shadowPrice:old.shadowPrice,estimate,actual,difference:actual-estimate,baseObjective:r.objective,changedObjective:s.objective,baseGap:r.gap,changedGap:s.gap,demandChange:s.direct-r.direct,outputChange:s.gross-r.gross,importChange:s.imports-r.imports};
 }
 const states={zero_limit:'Нулевой лимит',binding:'Исчерпан',slack:'Есть остаток'};
 function exportRows(p,r,objective,origin){
  const validHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  if(!origin||!validHash(origin.sha256)||!validHash(origin.fingerprint))throw Error('Не подтверждена версия данных');
  return [['Тип','Условный сценарий, не официальный план'],['База','2021'],['Источник','https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx'],['SHA-256 баланса',origin.sha256],['Отпечаток манифеста',origin.fingerprint],['Цель',objective],['Лимит спроса',p.budget],['Лимит импорта',p.importLimit],['Штраф импорта',p.penalty],['Прямая цель',r.objective],['Двойственная цель',r.dualObjective],['Невязка',r.gap],['Двойственная оценка','Локальная оценка изменения условной цели при увеличении лимита на 1 млрд ₽'],['Ограничение','Лимит, млрд ₽','Использовано, млрд ₽','Остаток, млрд ₽','Статус','Двойственная оценка'],...r.constraints.map(x=>[x.label,x.limit,x.used,x.slack,states[x.state],x.shadowPrice]),['Группа','Вес','Условный предел выпуска, %','Условный предел спроса, %','Спрос, млрд ₽','Выпуск, млрд ₽','Импорт, млрд ₽','Лимит выпуска','Остаток'],...r.rows.map((x,i)=>[x.name,x.weight,p.cap[i],p.maxDemand[i],x.demand,x.output,x.imports,x.limit,x.slack])];
 }
 function evidence(r,q,p,objective,origin){
  const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  if(!origin||!hash(origin.sha256)||!hash(origin.fingerprint)||!r||!q||!p||![0,1,2].includes(objective)||!Array.isArray(r.constraints)||r.constraints.length!==40)throw Error('Нет проверенного эксперимента');
  const c=r.constraints.find(x=>x.index===q.index),near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(!c||q.label!==c.label||!near(q.oldLimit,c.limit)||!near(q.shadowPrice,c.shadowPrice)||!near(q.baseObjective,r.objective)||!near(q.baseGap,r.gap)||!near(q.newLimit-q.oldLimit,q.increment)||q.increment<=0||!near(q.actual,q.changedObjective-q.baseObjective)||!near(q.estimate,q.shadowPrice*q.increment)||!near(q.difference,q.actual-q.estimate)||!Number.isFinite(q.changedGap)||q.changedGap<0||q.changedGap>1e-6*Math.max(1,Math.abs(q.changedObjective)))throw Error('Эксперимент не соответствует базовому решению');
  const f=v=>{if(!Number.isFinite(v))throw Error('Некорректное число расчёта');return String(Number(v.toPrecision(10)));};
  const titles=['Максимум конечного спроса','Максимум взвешенного спроса','Приоритеты с учётом импорта'],limit='Условный эксперимент на балансе 2021 года; лимиты и приоритеты — допущения. Валовой выпуск не ВВП. Двойственная оценка локальна, не рыночная цена; изменение лимита не доказывает возможность расширения мощности.';
  const cards=[];
  const add=(title,desc)=>{const description=desc+' · SHA-256 исходных данных: '+origin.sha256;if(title.length>240||description.length>800)throw Error('Слишком длинная карточка');cards.push({id:'knowledge-'+(cards.length+1),title,description,limit,href:'iv-lab.html#allocation-lab'});};
  add('Базовое решение: '+titles[objective],'Лимит спроса '+f(p.budget)+' млрд ₽; импортный лимит '+f(p.importLimit)+' млрд ₽; спрос '+f(r.direct)+' млрд ₽; валовой выпуск '+f(r.gross)+' млрд ₽; импорт '+f(r.imports)+' млрд ₽; условная цель '+f(r.objective)+'; невязка '+f(r.gap)+'.');
  add('Изменение одного ограничения',q.label+'; исходный лимит '+f(q.oldLimit)+' млрд ₽; новый '+f(q.newLimit)+' млрд ₽; увеличение '+f(q.increment)+' млрд ₽; остальные ограничения и цель неизменны. Исходная цель '+f(q.baseObjective)+'; новая '+f(q.changedObjective)+'; невязка '+f(q.changedGap)+'.');
  add('Проверка локальной оценки','Двойственная оценка '+f(q.shadowPrice)+'; оценка изменения условной цели '+f(q.estimate)+'; изменение при повторном решении '+f(q.actual)+'; разность '+f(q.difference)+'. Изменение спроса '+f(q.demandChange)+' млрд ₽; выпуска '+f(q.outputChange)+' млрд ₽; импорта '+f(q.importChange)+' млрд ₽.');
  return {kind:'allocation-sensitivity',fingerprint:origin.fingerprint,cards,total:cards.length,eligible:cards.length};
 }
 return {parameters,summarize,exportRows,states,sensitivity,evidence};
})();
if(typeof module!=='undefined')module.exports=IVAllocation;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),host=$('allocation-weights');if(!host)return;
 const status=$('allocation-status'),obj=$('allocation-objective'),fmt=v=>v.toLocaleString('ru-RU',{maximumFractionDigits:2}),fields=['budget','import','cap','max','penalty'],defaults=[1000,150,10,20,2];
 try{
 const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root),m=entry.data,origin={sha256:entry.sha256,fingerprint:manifest.data_fingerprint};if(m.names.length!==19)throw Error('Неожиданный размер баланса');
 const weights=m.names.map(()=>1),inputs=[],labels=[];let baseline=null;
 const sensitivityPick=$('allocation-sensitivity-pick'),sensitivityStep=$('allocation-sensitivity-step'),sensitivityRun=$('allocation-sensitivity-run'),sensitivityStatus=$('allocation-sensitivity-status'),sensitivityExport=$('allocation-sensitivity-export');
 const ai=$('allocation-sensitivity-ai');let prepared=null;
 ai.onclick=()=>{try{if(!prepared)throw Error('Сначала выполните актуальный эксперимент');if(document.dispatchEvent(new CustomEvent('economic-model-evidence',{detail:prepared,cancelable:true})))throw Error('Панель ИИ недоступна');}catch(e){sensitivityStatus.textContent=e.message;}};
 const invalidateSensitivity=()=>{prepared=null;ai.disabled=true;document.dispatchEvent(new CustomEvent('economic-model-invalidate',{detail:{kind:'allocation-sensitivity'}}));sensitivityStatus.textContent='Задайте увеличение одного лимита и выполните повторный расчёт.';sensitivityExport.disabled=true;sensitivityExport.onclick=null;};
 sensitivityPick.onchange=sensitivityStep.oninput=invalidateSensitivity;
 function draw(){
  invalidateSensitivity();sensitivityRun.disabled=true;sensitivityRun.onclick=null;
  const v=fields.map(k=>Number($('allocation-'+k).value));fields.forEach((k,i)=>$('allocation-'+k+'-label').textContent=String(v[i]));const p=IVAllocation.parameters(m.names.length,...v.slice(0,4),weights,v[4]);let r;
  try{r=IVAllocation.summarize(m,p,Number(obj.value))}catch(e){status.textContent='Расчёт недоступен: '+e.message;$('allocation-result').replaceChildren();$('allocation-rows').replaceChildren();$('allocation-alternatives').replaceChildren();$('allocation-constraints').replaceChildren();$('allocation-compare').textContent='Сравнение недоступно до нового корректного расчёта.';$('allocation-export').disabled=true;$('allocation-save').disabled=true;$('allocation-deep').removeAttribute('href');return}
  $('allocation-export').disabled=$('allocation-save').disabled=false;
  const cards=$('allocation-result');cards.replaceChildren();for(const [label,value] of [['Дополнительный конечный спрос',r.direct],['Дополнительный валовой выпуск',r.gross],['Промежуточный импорт',r.imports],['Остаток лимита спроса',r.unusedBudget],['Остаток лимита импорта',r.unusedImport]]){const a=node('article','');a.className='pulse-card';a.append(node('h3',label),node('strong',fmt(value)+' млрд ₽'));cards.append(a)}
  status.textContent='Решение проверено ядром: ограничения и прямая/двойственная цель. Невязка оптимальности: '+r.gap.toExponential(2)+'. '+(r.binding.length?'Исчерпаны положительные лимиты выпуска: '+r.binding.join('; ')+'.':'Положительные лимиты выпуска не исчерпаны.')+' Проверена контрольная сумма баланса. Условный сценарий; цены и технология 2021 года; валовой выпуск не ВВП.';
  $('allocation-compare').textContent=baseline?'Отличие от сохранённого варианта: спрос '+fmt(r.direct-baseline.direct)+'; выпуск '+fmt(r.gross-baseline.gross)+'; импорт '+fmt(r.imports-baseline.imports)+' млрд ₽.':'Сохраните вариант для сравнения.';
  const body=$('allocation-rows');body.replaceChildren();for(const x of r.rows){const tr=body.insertRow();for(const value of [x.name,x.weight,x.demand,x.output,x.imports,x.limit,x.slack])tr.insertCell().textContent=typeof value==='number'?fmt(value):value}
  const constraintBody=$('allocation-constraints');constraintBody.replaceChildren();for(const x of r.constraints){const tr=constraintBody.insertRow();for(const value of [x.label,x.limit,x.used,x.slack,IVAllocation.states[x.state],x.shadowPrice])tr.insertCell().textContent=typeof value==='number'?fmt(value):value}
  const previous=sensitivityPick.value;sensitivityPick.replaceChildren(...r.constraints.map(x=>new Option(x.label,String(x.index))));if(Array.from(sensitivityPick.options).some(o=>o.value===previous))sensitivityPick.value=previous;
  sensitivityPick.disabled=sensitivityStep.disabled=sensitivityRun.disabled=false;
  sensitivityRun.onclick=()=>{
   invalidateSensitivity();
   try{
    if(!sensitivityStep.value||!sensitivityStep.validity.valid)throw Error('Задайте положительное увеличение');
    const q=IVAllocation.sensitivity(m,p,Number(obj.value),Number(sensitivityPick.value),sensitivityStep.valueAsNumber),f=v=>Number(v.toPrecision(8)).toLocaleString('ru-RU',{maximumSignificantDigits:8});
    sensitivityStatus.textContent=q.label+': '+f(q.oldLimit)+' → '+f(q.newLimit)+' млрд ₽. Изменение условной цели: '+f(q.actual)+'; локальная оценка: '+f(q.estimate)+'; разность: '+f(q.difference)+'. Изменение спроса / выпуска / импорта, млрд ₽: '+[q.demandChange,q.outputChange,q.importChange].map(f).join(' / ')+'. Невязки двух решений: '+q.baseGap.toExponential(2)+' / '+q.changedGap.toExponential(2)+'.';
    prepared=IVAllocation.evidence(r,q,p,Number(obj.value),origin);ai.disabled=false;
    sensitivityExport.disabled=false;sensitivityExport.onclick=()=>csv('iv-allocation-sensitivity-2021.csv',[...IVAllocation.exportRows(p,r,obj.options[obj.selectedIndex].text,origin),[],['Эксперимент','Условное увеличение одного лимита, не наблюдаемая мощность'],['Ограничение',q.label],['Индекс ограничения',q.index],['Исходный лимит, млрд ₽',q.oldLimit],['Новый лимит, млрд ₽',q.newLimit],['Увеличение, млрд ₽',q.increment],['Двойственная оценка',q.shadowPrice],['Локальная оценка изменения цели',q.estimate],['Фактическое изменение расчётной цели',q.actual],['Разность',q.difference],['Исходная цель',q.baseObjective],['Новая цель',q.changedObjective],['Невязка до',q.baseGap],['Невязка после',q.changedGap],['Изменение спроса, млрд ₽',q.demandChange],['Изменение выпуска, млрд ₽',q.outputChange],['Изменение импорта, млрд ₽',q.importChange]]);
   }catch(e){sensitivityStatus.textContent='Эксперимент отклонён: '+e.message+'. Увеличение должно оставаться в допустимых пределах модели.';}
  };
  const alt=$('allocation-alternatives');alt.replaceChildren();for(const x of r.alternatives){const tr=alt.insertRow();for(const value of [x.name,x.direct,x.gross,x.imports])tr.insertCell().textContent=typeof value==='number'?fmt(value):value}
  const u=new URL('scenario.html#resource-plan',location.href);for(const [k,value] of [['opt-budget',p.budget],['opt-import',p.importLimit],['opt-cap',v[2]],['opt-max',v[3]],['opt-penalty',p.penalty],['opt-priority',weights.join(',')],['opt-caps',p.cap.join(',')],['opt-maxima',p.maxDemand.join(',')]])u.searchParams.set(k,String(value));if(typeof pinned!=='undefined'&&pinned)u.searchParams.set('snapshot',pinned);$('allocation-deep').href=u.href;
  $('allocation-save').onclick=()=>{baseline=r;draw()};$('allocation-export').onclick=()=>csv('iv-allocation-2021.csv',IVAllocation.exportRows(p,r,obj.options[obj.selectedIndex].text,origin));
 }
 m.names.forEach((name,i)=>{const l=node('label','');l.className='iv-slider';const x=document.createElement('input'),o=node('output','1');x.type='range';x.min=0;x.max=10;x.value=1;x.id='allocation-weight-'+i;l.htmlFor=x.id;o.setAttribute('for',x.id);l.append(node('span',name),o,x);host.append(l);inputs.push(x);labels.push(o);x.oninput=()=>{weights[i]=Number(x.value);o.textContent=x.value;draw()}});
 fields.forEach(k=>{$('allocation-'+k).disabled=false;$('allocation-'+k).oninput=draw});obj.disabled=false;obj.onchange=draw;
 $('allocation-reset').disabled=false;$('allocation-reset').onclick=()=>{baseline=null;fields.forEach((k,i)=>$('allocation-'+k).value=defaults[i]);inputs.forEach((x,i)=>{x.value=1;weights[i]=1;labels[i].textContent='1'});obj.value='1';draw()};draw();
 }catch(e){status.textContent='Баланс недоступен: '+e.message;$('allocation-deep').removeAttribute('href');$('allocation-export').disabled=true;$('allocation-save').disabled=true}
});
