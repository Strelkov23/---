/* Allowlisted model execution, using the existing checked calculation engines.
   No eval, external model requests, or inferred numerical assumptions. */
const ModelExecutor=(()=>{
 const A=typeof module!=="undefined"?require("./aggregate-leontief.js"):AggregateLeontief;
 const P=typeof module!=="undefined"?require("./price-model.js"):PriceModel;
 const T=typeof module!=="undefined"?require("./technology.js"):Technology;
 const D=typeof module!=="undefined"?require("./dynamic-plan.js"):DynamicPlan;
 const R=typeof module!=="undefined"?require("./resource-plan.js"):ResourcePlan;
 const bounds=(v,l,h)=>Number.isFinite(v)&&v>=l&&v<=h;
 const definitions={
  balance:{title:"Изменение конечного спроса",file:"sectors.json",fields:[["group","Группа","group"],["amount","Изменение спроса, млрд ₽","number",-10000,10000]],limit:"Валовой выпуск, не ВВП. Фиксированная технология 2021; без ресурсных ограничений."},
  capacity:{title:"Выполнимость заданного спроса",file:"sectors.json",fields:[["group","Группа конечного спроса","group"],["amount","Изменение спроса, млрд ₽","number",-10000,10000],["spare","Допустимый прирост выпуска, %","number",0,100],["budget","Лимит модуля изменения спроса, млрд ₽","number",0,100000]],limit:"Условные единые пределы выпуска относительно баланса 2021. Масштабируется заданный спрос, а не оптимизируется его структура. Не фактическая загрузка мощностей и не прогноз."},
  technology:{title:"Чувствительность технологии",file:"sectors.json",fields:[["group","Группа конечного спроса","group"],["amount","Изменение спроса, млрд ₽","number",-10000,10000],["supplier","Поставщик","group"],["buyer","Покупатель","group"],["pct","Изменение коэффициента затрат, %","number",-100,100]],limit:"Условное изменение одного коэффициента при фиксированном конечном спросе и остальных коэффициентах баланса 2021. Не прогноз, не оценка стоимости перехода или физической заменяемости."},
  price:{title:"Перенос затрат",file:"price-data.json",fields:[["importShock","Изменение импортных затрат, %","number",-100,300],["residualShock","Изменение остаточных затрат, %","number",-100,300],["passThrough","Доля переноса затрат, %","number",0,100]],limit:"Одинаковые параметры для всех групп. Индекс отечественного конечного спроса, не ИПЦ."},
  substitution:{title:"Замещение промежуточного импорта",file:"price-data.json",fields:[["buyer","Покупатель","group"],["supplier","Отечественный поставщик","group"],["share","Доля замещения, %","number",0,100],["costRatio","Коэффициент стоимости","number",.1,3],["growth","Прирост спроса, %","number",0,20],["spare","Резерв выпуска, %","number",0,100],["importLimit","Лимит импорта, млрд ₽","number",0,10000000]],limit:"Один маршрут замещения; не подтверждает физическую заменяемость. Стоимость перехода не моделируется."},
  resource:{title:"Оптимизация конечного спроса",file:"sectors.json",fields:[["budget","Лимит спроса, млрд ₽","number",0,100000],["importLimit","Лимит импорта, млрд ₽","number",0,100000],["spare","Резерв выпуска, %","number",0,100],["maxDemand","Предел прироста спроса, %","number",0,20]],limit:"Максимум дополнительного конечного спроса при единых отраслевых лимитах; фиксированная технология 2021. Без трудового ограничения, не прогноз."},
  capital:{title:"Оптимизация капитала",file:"sectors.json",fields:[["years","Горизонт, периодов","number",1,10],["budget","Бюджет за период, млрд ₽","number",0,10000000],["ratio","Капиталоёмкость","number",.1,20],["depreciation","Амортизация, %","number",0,100],["growth","Прирост спроса за период, %","number",0,20],["objective","Критерий","objective"]],limit:"Единые коэффициенты по группам; полная модель запаса капитала без трудового и импортного лимитов. Не фактические фонды и не прогноз."}
 };
 // Explicitly requested illustrations, not empirical assumptions or recommended targets.
 const examples={
  balance:{group:0,amount:10},
  capacity:{group:0,amount:10,spare:5,budget:10},
  technology:{group:0,amount:10,supplier:0,buyer:0,pct:-5},
  price:{importShock:10,residualShock:0,passThrough:100},
  substitution:{buyer:0,supplier:0,share:0,costRatio:1,growth:0,spare:5,importLimit:10000000},
  resource:{budget:100,importLimit:50,spare:5,maxDemand:5},
  capital:{years:3,budget:100,ratio:3,depreciation:5,growth:3,objective:"cumulative"}
 };
 function exampleParameters(id){if(!Object.hasOwn(examples,id))throw Error("Неизвестная модель");return {...examples[id]};}
 function run(id,m,p){
  if(!Object.hasOwn(definitions,id)||!m||!Array.isArray(m.names)||!m.names.length||m.names.length>25||!p||typeof p!=="object"||Array.isArray(p))throw Error("Недопустимый расчёт");
  const spec=definitions[id],n=m.names.length,keys=spec.fields.map(a=>a[0]);
  if(Object.keys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k)))throw Error("Заполните все параметры; лишние параметры запрещены");
  for(const [k,label,type,lo,hi] of spec.fields){
   const v=p[k];if(type==="group"?!(Number.isInteger(v)&&v>=0&&v<n):type==="objective"?!["cumulative","terminal"].includes(v):!bounds(v,lo,hi))throw Error("Проверьте параметр: "+label);
  }
  const fill=v=>Array(n).fill(v);
  let result,summary,rows,headers;
  if(id==="balance"){
   const y=fill(0);y[p.group]=p.amount*1000;result=A.multi(m,y);
   summary=[["Изменение спроса, млрд ₽",result.netDemand/1000],["Изменение выпуска, млрд ₽",result.total/1000],["Невязка, млн ₽",result.residual],["Отрицательный выпуск, групп",result.negativeOutput.length]];
   headers=["Группа","Изменение спроса, млрд ₽","Изменение выпуска, млрд ₽"];rows=result.names.map((name,i)=>[name,result.y[i]/1000,result.x[i]/1000]);
  }else if(id==="capacity"){
   const y=fill(0);y[p.group]=p.amount*1000;result=A.capacity(m,y,fill(p.spare),p.budget*1000);
   summary=[["Допустимое решение (1 — да, 0 — нет)",Number(result.feasible)],["Выполнимость исходной базы (1 — да, 0 — нет)",Number(result.baselineFeasible)],["Запрошенное изменение спроса, млрд ₽",result.grossDemand/1000],["Превышение лимитов при полном запросе, млрд ₽",result.requestedGap/1000]];
   if(result.feasible)summary.push(["Допустимая доля запроса, %",100*result.alpha],["Реализуемый модуль изменения спроса, млрд ₽",result.realizedGross/1000]);
   headers=["Группа","Базовый выпуск, млрд ₽","Запрошенный выпуск, млрд ₽","Предел выпуска, млрд ₽","Допустимый выпуск, млрд ₽","Остаток лимита, млрд ₽"];
   rows=result.rows.map(r=>[r.name,r.base/1000,r.requested/1000,r.upper/1000,r.actual===null?"—":r.actual/1000,r.slack===null?"—":r.slack/1000]);
  }else if(id==="technology"){
   const y=fill(0);y[p.group]=p.amount*1000;result=A.technology(m,y,p.supplier,p.buyer,p.pct);
   summary=[["Исходный коэффициент",result.original],["Изменённый коэффициент",result.modified],["Эффект технологии, млрд ₽",result.totalImpact/1000],["Невязка, млн ₽",result.residual],["Отрицательный выпуск, групп",result.negativeOutput.length]];
   headers=["Группа","Исходный выпуск, млрд ₽","Изменённый выпуск, млрд ₽","Эффект технологии, млрд ₽","Изменение реакции на спрос, млрд ₽"];rows=result.names.map((name,i)=>[name,result.reference[i]/1000,result.alternative[i]/1000,result.impact[i]/1000,result.interaction[i]/1000]);
  }else if(id==="price"){
   result=P.transmission(m,{importShock:fill(p.importShock),residualShock:fill(p.residualShock),passThrough:fill(p.passThrough)});
   summary=[["Индекс корзины",result.basket],["Импортный вклад, п.п.",result.basketImport],["Остаточный вклад, п.п.",result.basketResidual]];
   headers=["Группа","Изменение индекса, %","Вклад, п.п."];rows=result.rows.map(r=>[r.name,r.change,r.contribution]);
  }else if(id==="substitution"){
   result=T.substitute(m,{growth:p.growth,spare:p.spare,importLimit:p.importLimit,routes:[{buyer:p.buyer,supplier:p.supplier,share:p.share,costRatio:p.costRatio}]});
   summary=[["Импорт до, млрд ₽",result.base.totalImports],["Импорт после, млрд ₽",result.changed.totalImports],["Достижимая доля спроса, %",100*result.changed.alpha],["Невязка, млрд ₽",result.changed.residual]];
   headers=["Группа","Выпуск до, млрд ₽","Выпуск после, млрд ₽"];rows=result.rows.map(r=>[r.name,r.outputBase,r.outputChanged]);
  }else if(id==="resource"){
   const solved=R.model(m,{budget:p.budget,importLimit:p.importLimit,penalty:0,priority:fill(1),maxDemand:fill(p.maxDemand),cap:fill(p.spare)});
   result=solved.results[0];
   summary=[["Дополнительный спрос, млрд ₽",result.direct],["Дополнительный выпуск, млрд ₽",result.gross],["Импорт, млрд ₽",result.imports],["Разрыв двойственной оценки, млрд ₽",result.gap]];
   headers=["Группа","Спрос, млрд ₽","Выпуск, млрд ₽","Остаток резерва выпуска, млрд ₽"];rows=m.names.map((name,i)=>[name,result.x[i],result.output[i],result.capacitySlack[i]]);
  }else{
   if(!Number.isInteger(p.years))throw Error("Горизонт должен быть целым");
   result=D.capitalHorizon(m,{years:p.years,budget:p.budget,ratio:fill(p.ratio),depreciation:fill(p.depreciation),growth:fill(p.growth)},p.objective,R.solve);
   summary=[["Цель, млрд ₽",result.score],["Верхняя оценка, млрд ₽",result.upper],["Невязка цели, млрд ₽",result.gap],["Инвестиции, млрд ₽",result.totalInvestment]];
   headers=["Период","Доля выпуска, %","Выпуск, млрд ₽","Инвестиции, млрд ₽"];rows=result.rows.map(r=>[r.year,r.alpha*100,r.balancedCapacity,r.investment]);
  }
  if(!summary.every(r=>Number.isFinite(r[1]))||rows.some(r=>r.some(v=>typeof v==="number"&&!Number.isFinite(v))))throw Error("Некорректный результат");
  // Reject nonfinite values in the full export as well as the visible summary.
  JSON.stringify(result,(key,v)=>{if(typeof v==="number"&&!Number.isFinite(v))throw Error("Некорректное число полного расчёта");return v;});
  return {model:id,parameters:{...p},limit:spec.limit,summary,headers,rows,result};
 }
 // Recompute the saved result, never use it as an input to the solver.
 const validRevision=v=>typeof v==="string"&&/^[a-f0-9]{40}$/i.test(v);
 function archiveHref(revision){return validRevision(revision)?"planning-centre.html?snapshot="+encodeURIComponent(revision)+"#pc-execute":null;}
 function verify(saved,manifest,entry){
  if(!saved||saved.schema!==1||saved.kind!=="executed_model"||!Object.hasOwn(definitions,saved.model))throw Error("Неподдерживаемый протокол расчёта");
  const file=definitions[saved.model].file,hash=entry?.sha256,validHash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
  if(!validHash(hash)||!validHash(manifest?.data_fingerprint)||saved.fingerprint!==manifest.data_fingerprint||saved.source?.name!==file||saved.source.sha256!==hash||manifest.files?.[file]?.sha256!==hash)return {state:"snapshot_mismatch",differences:[]};
  // Optional archive revision is a locator only, not a certificate. Older protocols remain supported.
  if(Object.hasOwn(saved,"archive_revision")&&!validRevision(saved.archive_revision))throw Error("Некорректная ссылка на архивную редакцию");
  const expected={schema:1,kind:"executed_model",fingerprint:manifest.data_fingerprint,source:{name:file,sha256:hash},...run(saved.model,entry.data,saved.parameters)};
  if(Object.hasOwn(saved,"archive_revision"))expected.archive_revision=saved.archive_revision;
  const differences=[];
  function compare(a,b,path){
   if(differences.length>=30)return;
   if(typeof a==="number"){if(!Number.isFinite(b)||Math.abs(a-b)>1e-8*Math.max(1,Math.abs(a),Math.abs(b)))differences.push(path);return;}
   if(a===null||typeof a!=="object"){if(a!==b)differences.push(path);return;}
   if(!b||typeof b!=="object"||Array.isArray(a)!==Array.isArray(b)){differences.push(path);return;}
   const keys=Object.keys(a);
   if(keys.length!==Object.keys(b).length)differences.push(path+" (структура)");
   for(const k of keys){if(differences.length>=30)break;if(!Object.hasOwn(b,k))differences.push(path+"."+k);else compare(a[k],b[k],path+"."+k);}
  }
  compare(expected,saved,"report");
  return {state:differences.length?"mismatch":"reproduced",differences};
 }
 // Tabular export for analysis; JSON remains the full replayable protocol.
 function researchRows(report){
  if(!report||report.kind!=="executed_model"||report.schema!==1||!Object.hasOwn(definitions,report.model))throw Error("Некорректный протокол");
  const spec=definitions[report.model];
  return [["Статус","УСЛОВНЫЙ РАСЧЁТ; не официальная статистика"],["Модель",spec.title],["Ограничения",report.limit],["Отпечаток манифеста",report.fingerprint],["Файл исходных данных",report.source.name],["SHA-256",report.source.sha256],["Архивная редакция (адрес для проверки)",report.archive_revision||"Не определена"],["Первоисточник баланса","https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx"],["Параметр","Значение"],...spec.fields.map(([k,label,type])=>[label,type==="group"?report.parameters[k]+1:report.parameters[k]]),["Итоги","Значение"],...report.summary,report.headers,...report.rows];
 }
 // Human-readable parameters from a verified experiment, with group identity from its checked dataset.
 function parameterRows(id,p,names){
  if(!Object.hasOwn(definitions,id)||!p||!Array.isArray(names))throw Error("Некорректные параметры");
  return definitions[id].fields.map(([key,label,type])=>{
   const v=p[key];
   if(type==="group"){if(!Number.isInteger(v)||v<0||v>=names.length)throw Error("Неизвестная группа");return [label,names[v]+" (№ "+(v+1)+")"];}
   if(type==="objective"){if(!["cumulative","terminal"].includes(v))throw Error("Неизвестный критерий");return [label,v==="cumulative"?"Суммарный выпуск":"Конечный выпуск"];}
   if(!Number.isFinite(v))throw Error("Некорректное число");return [label,v];
  });
 }
 // Compare only two reproduced scenarios of the same model on the same bytes.
 // Use freshly computed outputs, not the uploaded values (even within replay tolerance).
 function compareExperiments(a,b,manifest,entry){
  if(!a||!b||a.model!==b.model||!Object.hasOwn(definitions,a.model))throw Error("Выберите два протокола одной модели");
  for(const [label,saved] of [["А",a],["Б",b]]){
   const check=verify(saved,manifest,entry);
   if(check.state!=="reproduced")throw Error("Сценарий "+label+": "+(check.state==="snapshot_mismatch"?"редакция данных отличается":"результат не воспроизведён"));
  }
  const first=run(a.model,entry.data,a.parameters),second=run(b.model,entry.data,b.parameters);
  const pa=parameterRows(a.model,a.parameters,entry.data.names),pb=parameterRows(b.model,b.parameters,entry.data.names);
  const left=new Map(first.summary),right=new Map(second.summary);
  const horizonMismatch=a.model==="capital"&&a.parameters.years!==b.parameters.years;
  const objectiveMismatch=a.model==="capital"&&a.parameters.objective!==b.parameters.objective;
  const note=horizonMismatch?"Разные горизонты: разности итогов не вычисляются. Строки сопоставляются только для общих периодов.":objectiveMismatch?"Разные критерии оптимизации: разности цели, верхней оценки и невязки цели не вычисляются.":"Разности описывают условные альтернативы; не причинный эффект.";
  const difference=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(y-x)?y-x:null;
  const summary=[...new Set([...left.keys(),...right.keys()])].map(label=>{
   const x=left.get(label)??null,y=right.get(label)??null,diff=horizonMismatch||objectiveMismatch&&["Цель, млрд ₽","Верхняя оценка, млрд ₽","Невязка цели, млрд ₽"].includes(label)?null:difference(x,y);
   return [label,x,y,Number.isFinite(diff)?diff:null];
  });
  if(JSON.stringify(first.headers)!==JSON.stringify(second.headers))throw Error("Несовместимые столбцы");
  const index=rows=>{const map=new Map();for(const row of rows){if(row.length!==first.headers.length||map.has(row[0]))throw Error("Неоднозначная строка результата");map.set(row[0],row);}return map;};
  const ra=index(first.rows),rb=index(second.rows),details=[];
  for(const key of new Set([...ra.keys(),...rb.keys()])){
   for(let i=1;i<first.headers.length;i++){
    const x=ra.get(key)?.[i]??null,y=rb.get(key)?.[i]??null;
    details.push([key,first.headers[i],x,y,difference(x,y)]);
   }
  }
  return {model:a.model,fingerprint:manifest.data_fingerprint,source:{name:definitions[a.model].file,sha256:entry.sha256},limit:definitions[a.model].limit,note,parameters:pa.map(([label,value],i)=>[label,value,pb[i][1]]),summary,detailKey:first.headers[0],details};
 }
 function comparisonRows(c){
  return [["Статус","УСЛОВНЫЕ СЦЕНАРИИ; не официальная статистика"],["Модель",definitions[c.model].title],["Ограничения",c.limit],["Сопоставимость",c.note],["Отпечаток манифеста",c.fingerprint],["Файл исходных данных",c.source.name],["SHA-256",c.source.sha256],["Первоисточник баланса","https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx"],["Параметр","А","Б"],...c.parameters,["Результат","А","Б","Разность Б − А (в единице строки)"],...c.summary,[c.detailKey,"Показатель","А","Б","Разность Б − А (в единице строки)"],...c.details];
 }
 return {definitions,run,verify,researchRows,exampleParameters,parameterRows,archiveHref,compareExperiments,comparisonRows};
})();
if(typeof module!=="undefined")module.exports=ModelExecutor;
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",async()=>{
 const $=id=>document.getElementById(id),status=$("mx-status");if(!status)return;
 const pick=$("mx-model"),fields=$("mx-fields"),run=$("mx-run"),exp=$("mx-export"),csvExp=$("mx-export-csv"),out=$("mx-result");
 const example=$("mx-example"),reset=$("mx-reset");
 const add=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 let seq=0,source=null,controls=[],report=null;
 const clear=()=>{seq++;report=null;exp.disabled=true;if(csvExp)csvExp.disabled=true;out.replaceChildren();};
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json"));
  pick.replaceChildren(...Object.entries(ModelExecutor.definitions).map(([id,d])=>new Option(d.title,id)));
  const select=async()=>{
   clear();const token=seq,id=pick.value,d=ModelExecutor.definitions[id];source=null;run.disabled=true;if(example)example.disabled=true;if(reset)reset.disabled=true;fields.replaceChildren();status.textContent="Проверка исходных данных…";
   try{
    const verified=await Provenance.get(manifest,d.file,root);if(token!==seq)return false;
    source=verified;controls=d.fields.map(([k,label,type,lo,hi])=>{
     const l=add(fields,"label",label+" "),e=add(l,type==="number"?"input":"select","");e.id="mx-"+k;
     if(type==="number"){e.type="number";e.min=lo;e.max=hi;e.step=k==="years"?"1":"any";e.required=true;e.placeholder="от "+lo+" до "+hi;}
     else if(type==="group")e.replaceChildren(new Option("Выберите группу",""),...source.data.names.map((n,i)=>new Option(n,String(i))));
     else e.replaceChildren(new Option("Выберите критерий",""),new Option("Суммарный выпуск","cumulative"),new Option("Конечный выпуск","terminal"));
     e.oninput=()=>{clear();status.textContent="Параметры изменены. "+d.limit;};e.onchange=e.oninput;return [k,type,e];
    });
    status.textContent=d.limit;run.disabled=false;if(example)example.disabled=false;if(reset)reset.disabled=false;return true;
   }catch(e){if(token===seq)status.textContent="Данные недоступны: "+e.message;return false;}
  };
  if(example)example.onclick=()=>{if(!source)return;clear();const p=ModelExecutor.exampleParameters(pick.value);for(const [k,t,e] of controls)e.value=String(p[k]);status.textContent="Заполнен условный учебный пример. Проверьте параметры и нажмите «Рассчитать». "+ModelExecutor.definitions[pick.value].limit;};
  if(reset)reset.onclick=()=>{if(!source)return;clear();for(const [k,t,e] of controls)e.value="";status.textContent="Параметры очищены. "+ModelExecutor.definitions[pick.value].limit;controls[0]?.[2].focus();};
  run.onclick=()=>{
   clear();try{
    if(!source)throw Error("Исходные данные недоступны");
    const missing=controls.find(([k,t,e])=>e.value===""||!e.validity.valid);
    if(missing){missing[2].focus();const label=ModelExecutor.definitions[pick.value].fields.find(f=>f[0]===missing[0])[1];throw Error("Проверьте поле: "+label);}
    const p=Object.fromEntries(controls.map(([k,t,e])=>[k,t==="objective"?e.value:Number(e.value)]));
    const r=ModelExecutor.run(pick.value,source.data,p);
    report={schema:1,kind:"executed_model",fingerprint:manifest.data_fingerprint,source:{name:ModelExecutor.definitions[pick.value].file,sha256:source.sha256},...r};
    if(ModelExecutor.archiveHref(version))report.archive_revision=version;
    status.textContent="Расчёт выполнен. "+r.limit;
    const fmt=v=>typeof v==="number"?v.toLocaleString("ru-RU",{maximumSignificantDigits:9}):String(v);
    const heading=add(out,"h3","Результаты расчёта");heading.id="mx-result-title";
    const tag=add(out,"p","Условный расчёт · не официальная статистика");tag.className="mx-result-tag";
    const summary=add(out,"dl","");summary.className="mx-summary";summary.setAttribute("aria-label","Основные результаты");
    for(const [k,v] of r.summary){const item=add(summary,"div","");add(item,"dt",k);add(item,"dd",fmt(v));}
    const provenance=add(out,"p","Исходные данные: "+report.source.name+" · целостность проверена SHA-256. ");provenance.className="mx-result-source";
    const link=add(provenance,"a","Первичный баланс Росстата");link.href="https://rosstat.gov.ru/storage/mediabank/baz_tzv-2021.xlsx";
    if(report.archive_revision){const revision=add(out,"p","Редакция данных: "+report.archive_revision+" · ");revision.className="mx-result-source";const a=add(revision,"a","Открыть архивную редакцию");a.href=ModelExecutor.archiveHref(report.archive_revision);}
    const note=add(out,"p",r.limit);note.className="mx-result-source";
    const scroll=add(out,"div","");scroll.className="table-scroll mx-result-table";scroll.tabIndex=0;scroll.setAttribute("role","region");scroll.setAttribute("aria-label","Подробная таблица результатов");
    const table=add(scroll,"table",""),caption=table.createCaption();caption.textContent="Подробные результаты: "+ModelExecutor.definitions[pick.value].title;
    const h=table.createTHead().insertRow(),b=table.createTBody();for(const k of r.headers){const th=add(h,"th",k);th.scope="col";}for(const row of r.rows){const tr=b.insertRow();row.forEach(v=>tr.insertCell().textContent=fmt(v));}
    exp.disabled=false;if(csvExp)csvExp.disabled=false;
   }catch(e){status.textContent="Расчёт отклонён: "+e.message;}
  };
  exp.onclick=()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="executed-economic-model.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
  if(csvExp)csvExp.onclick=()=>{if(report)csv("executed-model-"+report.model+".csv",ModelExecutor.researchRows(report));};
  const replay=$("mx-replay-file"),replayStatus=$("mx-replay-status"),preview=$("mx-replay-preview"),apply=$("mx-replay-apply"),archive=$("mx-replay-archive");
  let replaySeq=0,replayVerified=null;
  const clearReplay=()=>{if(archive){archive.hidden=true;archive.removeAttribute("href");}replayVerified=null;if(apply)apply.disabled=true;if(preview){preview.hidden=true;preview.replaceChildren();}};
  if(replay&&replayStatus){
   replay.disabled=false;
   replay.onchange=async()=>{
    const token=++replaySeq,file=replay.files?.[0];
    clearReplay();replayStatus.textContent="";if(!file)return;
    replayStatus.textContent="Проверка протокола и повторный расчёт…";
    try{
     if(file.size>2*1024*1024)throw Error("Файл больше 2 МБ");
     const saved=JSON.parse(await file.text());
     if(saved?.schema!==1||saved.kind!=="executed_model"||!Object.hasOwn(ModelExecutor.definitions,saved.model))throw Error("Неподдерживаемый протокол расчёта");
     const entry=await Provenance.get(manifest,ModelExecutor.definitions[saved.model].file,root);
     if(token!==replaySeq)return;
     const r=ModelExecutor.verify(saved,manifest,entry);
     replayStatus.textContent=r.state==="reproduced"?"Результат воспроизведён на той же версии данных. Это повторение алгоритма, не независимая научная валидация.":r.state==="snapshot_mismatch"?"Редакция данных отличается. Откройте исходный архивный снимок; расчёт не подтверждён.":"Результат не воспроизведён. Расхождения: "+r.differences.join("; ");
     if(r.state==="snapshot_mismatch"&&archive){
      const href=ModelExecutor.archiveHref(saved.archive_revision);
      if(href&&saved.archive_revision.toLowerCase()!==String(version||"").toLowerCase()){archive.href=href;archive.hidden=false;}
     }
     if(r.state==="reproduced"){
      const rows=ModelExecutor.parameterRows(saved.model,saved.parameters,entry.data.names);
      if(preview){
       add(preview,"h3","Проверенный эксперимент: "+ModelExecutor.definitions[saved.model].title);
       add(preview,"p","Условные параметры, не официальная статистика.");
       const dl=add(preview,"dl","");dl.className="mx-summary";
       for(const [label,value] of rows){const item=add(dl,"div","");add(item,"dt",label);add(item,"dd",String(value));}
       preview.hidden=false;
      }
      replayVerified={model:saved.model,parameters:{...saved.parameters},sha256:entry.sha256};
      if(apply)apply.disabled=false;
     }
    }catch(e){if(token===replaySeq){clearReplay();replayStatus.textContent="Протокол отклонён: "+e.message;}}
   };
   if(apply)apply.onclick=async()=>{
    if(!replayVerified)return;
    const token=replaySeq,saved=replayVerified;apply.disabled=true;
    pick.value=saved.model;
    const pending=select(),selectionSeq=seq;
    const ready=await pending;
    if(token!==replaySeq||replayVerified!==saved)return;
    if(!ready||selectionSeq!==seq||pick.value!==saved.model||source?.sha256!==saved.sha256){
     replayStatus.textContent="Перенос отменён: выбор модели изменился или данные недоступны.";
     apply.disabled=false;return;
    }
    for(const [key,type,field] of controls)field.value=String(saved.parameters[key]);
    status.textContent="Проверенные условные параметры перенесены. Для нового расчёта нажмите «Рассчитать». "+ModelExecutor.definitions[saved.model].limit;
    replayStatus.textContent="Параметры перенесены. Прежний результат очищен; новый расчёт не запускался.";
    apply.disabled=false;controls[0]?.[2].focus();
   };
  }
  document.addEventListener("fasp-executor-handoff",async event=>{
   const d=event.detail;
   if(!d||!Object.hasOwn(ModelExecutor.definitions,d.model)||d.fingerprint!==manifest.data_fingerprint||d.source?.name!==ModelExecutor.definitions[d.model].file||d.source.sha256!==manifest.files[d.source.name]?.sha256)return;
   event.preventDefault();
   pick.value=d.model;const pending=select(),selectionSeq=seq;
   const ready=await pending;
   if(!ready||selectionSeq!==seq||pick.value!==d.model||source?.sha256!==d.source.sha256)return;
   status.textContent="Выбрана упрощённая модель из проверенной постановки. Задайте все условные параметры самостоятельно. "+ModelExecutor.definitions[d.model].limit;
   $("pc-execute")?.scrollIntoView({block:"start"});controls[0]?.[2].focus({preventScroll:true});
  });
  const files=[$("mx-compare-a"),$("mx-compare-b")],compareRun=$("mx-compare-run"),compareCsv=$("mx-compare-csv"),compareStatus=$("mx-compare-status"),compareOut=$("mx-compare-result");
  if(files.every(Boolean)&&compareRun&&compareCsv&&compareStatus&&compareOut){
   let compareSeq=0,comparison=null;
   const invalidate=()=>{compareSeq++;comparison=null;compareOut.replaceChildren();compareCsv.disabled=true;compareRun.disabled=!files.every(f=>f.files?.length===1);compareStatus.textContent="Выберите оба протокола и запустите проверку."};
   for(const f of files){f.disabled=false;f.onchange=invalidate;}
   invalidate();
   compareRun.onclick=async()=>{
    invalidate();const token=compareSeq,selected=files.map(f=>f.files?.[0]);compareRun.disabled=true;
    compareStatus.textContent="Проверка двух протоколов…";
    try{
     if(selected.some(f=>!f||f.size>2*1024*1024))throw Error("Выберите два файла не более 2 МБ каждый");
     const [a,b]=await Promise.all(selected.map(async f=>JSON.parse(await f.text())));
     if(token!==compareSeq)return;
     if(!a||!b||a.model!==b.model||!Object.hasOwn(ModelExecutor.definitions,a.model))throw Error("Выберите два протокола одной модели");
     const entry=await Provenance.get(manifest,ModelExecutor.definitions[a.model].file,root);
     if(token!==compareSeq)return;
     comparison=ModelExecutor.compareExperiments(a,b,manifest,entry);
     add(compareOut,"h3",ModelExecutor.definitions[comparison.model].title);
     add(compareOut,"p","Условные сценарии, не официальная статистика. "+comparison.limit);
     add(compareOut,"p","Отпечаток: "+comparison.fingerprint+" · SHA-256: "+comparison.source.sha256);
     const makeTable=(title,headers,rows)=>{
      add(compareOut,"h4",title);
      const scroll=add(compareOut,"div","");scroll.className="table-scroll";scroll.tabIndex=0;scroll.setAttribute("role","region");scroll.setAttribute("aria-label",title);
      const table=add(scroll,"table",""),head=table.createTHead().insertRow(),body=table.createTBody();
      for(const h of headers){const th=add(head,"th",h);th.scope="col";}
      for(const row of rows){const tr=body.insertRow();for(const v of row)tr.insertCell().textContent=v===null?"—":typeof v==="number"?v.toLocaleString("ru-RU",{maximumSignificantDigits:9}):String(v);}
     };
     makeTable("Условия сценариев",["Параметр","А","Б"],comparison.parameters);
     add(compareOut,"p",comparison.note);
     makeTable("Сопоставление итогов",["Показатель","А","Б","Б − А"],comparison.summary);
     const detailHost=add(compareOut,"details","");detailHost.id="mx-compare-detail";
     add(detailHost,"summary","Подробное сравнение по строкам ("+comparison.details.length+")");
     const region=add(detailHost,"div","");region.className="table-scroll";region.tabIndex=0;region.setAttribute("role","region");region.setAttribute("aria-label","Подробное сравнение");
     const table=add(region,"table",""),head=table.createTHead().insertRow(),body=table.createTBody();
     for(const label of [comparison.detailKey,"Показатель","А","Б","Б − А"]){const th=add(head,"th",label);th.scope="col";}
     for(const row of comparison.details){const tr=body.insertRow();for(const v of row)tr.insertCell().textContent=v===null?"—":typeof v==="number"?v.toLocaleString("ru-RU",{maximumSignificantDigits:9}):String(v);}
     compareStatus.textContent="Оба сценария воспроизведены. Сравнение готово.";
     compareCsv.disabled=false;
    }catch(e){if(token===compareSeq){comparison=null;compareOut.replaceChildren();compareStatus.textContent="Сравнение отклонено: "+e.message;}}
    finally{if(token===compareSeq)compareRun.disabled=!files.every(f=>f.files?.length===1);}
   };
   compareCsv.onclick=()=>{if(comparison)csv("verified-scenario-comparison.csv",ModelExecutor.comparisonRows(comparison));};
  }
  pick.onchange=select;await select();
 }catch(e){status.textContent="Расчётный модуль недоступен: "+e.message;}
});
