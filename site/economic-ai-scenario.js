/* Explicit scenario command and local deterministic preview. */
const EconomicAIScenario=(function scenarioCore(){
 const fields=[
 ["years","горизонт",1,15,5,1],
 ["growth","рост",-10,20,3,0.1],
 ["productivity","производительность",-10,20,2,0.1],
 ["laborGrowth","занятость",-10,10,0,0.1],
 ["capitalRatio","капитал",0.1,10,3,0.1],
 ["depreciation","выбытие",0,30,5,0.1],
 ["budget","бюджет",0,100,20,0.1]
 ];
 function parse(text){
  if(typeof text!=="string"||text.length>600)throw Error("Некорректная команда");
  const parts=text.trim().replace(/^сценарий\s*:\s*/i,"").split(";").map(s=>s.trim()).filter(Boolean);
  if(!parts.length)throw Error("Введите хотя бы один параметр.");
  const params=Object.fromEntries(fields.map(([k,_label,_min,_max,d])=>[k,d])),seen=new Set();let year=null;
  for(const part of parts){const m=part.match(/^([а-яё]+)\s*=\s*([+-]?\d+(?:[.,]\d+)?)$/i);if(!m)throw Error("Используйте формат: рост=4; горизонт=5.");
   const label=m[1].toLowerCase().replaceAll("ё","е"),v=Number(m[2].replace(",","."));if(seen.has(label))throw Error("Повтор параметра: "+label);seen.add(label);
   if(label==="база"){if(!Number.isInteger(v)||v<1991||v>2100)throw Error("Некорректный базовый год.");year=v;continue}
   const f=fields.find(x=>x[1]===label);if(!f)throw Error("Неизвестный параметр: "+label);
   if(!Number.isFinite(v)||v<f[2]||v>f[3]||Math.abs(v/f[5]-Math.round(v/f[5]))>1e-8)throw Error("Параметр вне допустимых границ: "+label);
   params[f[0]]=v;
  }
  return {params,year,provided:[...seen]};
 }
 function selectBase(bases,year,closedYear){
  const valid=bases.filter(b=>Number.isInteger(b.year)&&b.year<=closedYear).sort((a,b)=>b.year-a.year);
  const base=year===null?valid[0]:valid.find(b=>b.year===year);
  if(!base)throw Error("Нет сопоставимой базы для выбранного закрытого года.");
  return base;
 }
 function summary(rows){
  if(!Array.isArray(rows)||!rows.length)throw Error("Нет результатов");
  const last=rows.at(-1),sum=k=>rows.reduce((s,r)=>s+r[k],0);
  const out={year:last.year,gdp:last.gdp,investment:sum("required"),gap:sum("gap"),laborGap:last.laborGap};
  if(Object.values(out).some(x=>!Number.isFinite(x)))throw Error("Некорректный результат");
  return out;
 }
 function path(year,params){
  return "scenario.html?repro-base="+year+fields.map(([k])=>"&repro-"+k+"="+encodeURIComponent(params[k])).join("")+"#reproduction-plan";
 }
 function compare(base,a,b,calculate,summarize){
 if(a.year!==null&&a.year!==base.year||b.year!==null&&b.year!==base.year)throw Error("Для сравнения требуется одинаковый базовый год.");
 if(a.params.years!==b.params.years)throw Error("Для сравнения требуется одинаковый горизонт.");
 const left=summarize(calculate(base,a.params)),right=summarize(calculate(base,b.params));
 const delta=Object.fromEntries(["gdp","investment","gap","laborGap"].map(k=>[k,right[k]-left[k]]));
 if(Object.values(delta).some(v=>!Number.isFinite(v)))throw Error("Некорректная разность");
 return {left,right,delta};
}
 // A local, reproducible scenario planner, independent of the cloud model.
 function developmentRequest(input){
  if(typeof input!=="string"||input.length>240)throw Error("Введите короткий запрос о развитии России.");
  const q=input.trim().toLowerCase().replace(/ё/g,"е").replace(/\s+/gu," ").replace(/[.!?]$/u,"");
  const m=q.match(/^(?:(?:разработай|составь|построй|рассчитай|создай|покажи) )?(?:(?:сценарии?|план|варианты) )?(?:экономического )?развития россии (?:до (20\d{2})(?: года| г)?|на (\d{1,2}) (?:лет|год|года))(?: с ростом ввп ([+-]?\d{1,2}(?:[.,]\d)?)\s*%(?: в год)?)?$/u);
  if(!m)throw Error("Поддерживается запрос о горизонте развития России и, необязательно, целевом росте ВВП. Например: Сценарии развития России до 2035 года с ростом ВВП 4%. Другие цели пока не рассчитываются.");
  const years=m[2]?Number(m[2]):null,target=m[3]?Number(m[3].replace(",",".")):null;
  if(years!==null&&(years<1||years>15)||target!==null&&(target< -10||target>20))throw Error("Горизонт 1–15 лет, целевой рост от −10 до 20%.");
  return {endYear:m[1]?Number(m[1]):null,years,target};
 }
 function quantile(values,p){
  const sorted=[...values].sort((a,b)=>a-b),i=(sorted.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);
 }
 function developmentPlan(bases,request,closedYear,calculate){
  const base=selectBase(bases,null,closedYear),years=request.endYear===null?request.years:request.endYear-base.year;
  if(!Number.isInteger(years)||years<1||years>15)throw Error("Для доступной базы "+base.year+" допустим горизонт от 1 до 15 лет.");
  const history=bases.filter(b=>b.year>=base.year-10&&b.year<=base.year).sort((a,b)=>a.year-b.year),changes=[];
  for(let i=1;i<history.length;i++){
   const a=history[i-1],b=history[i];
   if(b.year!==a.year+1||![a.gdp,b.gdp,a.employment,b.employment].every(v=>Number.isFinite(v)&&v>0))continue;
   changes.push({from:a.year,to:b.year,growth:100*(b.gdp/a.gdp-1),laborGrowth:100*(b.employment/a.employment-1),productivity:100*((b.gdp/b.employment)/(a.gdp/a.employment)-1)});
  }
  if(changes.length<3)throw Error("Недостаточно сопоставимых годовых наблюдений для исторической калибровки (минимум 3).");
  const rounded=x=>Math.round(x*10)/10;
  const estimate=(k,p)=>rounded(quantile(changes.map(r=>r[k]),p));
  const common={years,productivity:estimate("productivity",.5),laborGrowth:estimate("laborGrowth",.5),capitalRatio:3,depreciation:5,budget:20};
  const definitions=[["lower","Сдержанный",estimate("growth",.25)],["central","Базовый",estimate("growth",.5)],["upper","Ускоренный",estimate("growth",.75)]];
  if(request.target!==null)definitions.push(["target","Целевой",request.target]);
  const variants=definitions.map(([id,title,growth])=>{
   const params={...common,growth};
   for(const [k,label,lo,hi] of fields)if(!Number.isFinite(params[k])||params[k]<lo||params[k]>hi)throw Error("Историческая оценка вне границ модели: "+label);
   const rows=calculate(base,params);
   if(rows.length!==years||rows.at(-1).year!==base.year+years)throw Error("Несогласованный горизонт расчёта.");
   return {id,title,params,rows,summary:summary(rows)};
  });
  return {base,years,changes,variants,assumptions:{capitalRatio:3,depreciation:5,budget:20},note:"Исторические квантили роста задают условные траектории, не вероятности и не прогноз. Производительность и занятость — исторические медианы. Капитал/ВВП, выбытие и инвестиционный бюджет — условные параметры."};
 }
 // Separate IO stress exercise: GDP growth is not an IO demand forecast.
 function developmentSectorStress(matrix,plan,calculate){
  if(!Array.isArray(matrix?.names)||!matrix.names.length||!Array.isArray(plan?.variants)||!Number.isInteger(plan.years))throw Error("Недоступен межотраслевой баланс");
  const assumptions={spare:5,investment:1000,capitalRatio:3,depreciation:5,importLimit:500,allocation:"maximin"};
  const variants=plan.variants.map(v=>{
   const rate=v.params.growth;
   if(!Number.isFinite(rate)||rate<0||rate>20)return {id:v.id,title:v.title,state:"unsupported",reason:"Модель дополнительных мощностей поддерживает только неотрицательный рост спроса."};
   const params={...assumptions,years:plan.years,growth:matrix.names.map(()=>rate)};
   try{
    const rows=calculate(matrix,params),last=rows.at(-1);
    if(rows.length!==plan.years||![last?.alpha,last?.actualDemand,last?.demand,last?.actualImport].every(Number.isFinite)||last.alpha<0||last.alpha>1||!Array.isArray(last.groups))throw Error("Invalid sector result");
    const bottlenecks=last.groups.filter(g=>g.binding).map(g=>g.name);
    const totalInvestment=rows.slice(0,-1).reduce((a,r)=>a+r.investment,0);
    if(!Number.isFinite(totalInvestment))throw Error("Invalid investment");
    return {id:v.id,title:v.title,state:"calculated",params,rows,summary:{fraction:last.alpha,demand:last.demand,actualDemand:last.actualDemand,imports:last.actualImport,totalInvestment,bottlenecks}};
   }catch{return {id:v.id,title:v.title,state:"unavailable",reason:"Не удалось проверить результат межотраслевой модели."};}
  });
  return {assumptions,variants,note:"Отдельный стресс-тест на балансе отечественной продукции 2021 года: численно одинаковый темп задан всем группам конечного спроса. Это допущение, не перевод роста ВВП в спрос. Лимиты условные; дополнительный спрос и инвестиции выражены в млрд руб. базы модели. Трудовое ограничение здесь не включено. Результаты не суммируются с макросценарием."};
 }
 // Product-level calibration is separate from the 19-group IO matrix.
 function developmentCapacity(data,plan,closedYear){
  if(!Array.isArray(data?.capacity)||!Number.isInteger(closedYear)||!Array.isArray(plan?.variants)||!Number.isInteger(plan.years))throw Error("Некорректная база мощностей");
  const years=data.capacity.map(r=>r.year).filter(y=>Number.isInteger(y)&&y<=closedYear);
  if(!years.length)throw Error("Нет закрытых лет");
  const year=Math.max(...years),groups=new Map();
  for(const r of data.capacity.filter(r=>r.year===year&&typeof r.code==="string"&&r.code.trim())){
   const list=groups.get(r.code)||[];list.push(r);groups.set(r.code,list);
  }
  const products=[],excluded=[];
  for(const [code,rows] of groups){
   const r=rows[0],u=r.utilization_pct;
   if(rows.length!==1||!Number.isFinite(u)||u<=0||u>100||typeof r.title!=="string"||!r.title.trim()||typeof r.source!=="string"||!r.source.trim()||typeof r.coverage!=="string"||!r.coverage.trim()){
    excluded.push({code,reason:rows.length!==1?"ambiguous":"incomplete"});continue;
   }
   const headroom=100*(100/u-1);
   const scenarios=plan.variants.map(v=>{
    const change=100*((1+v.params.growth/100)**plan.years-1);
    if(!Number.isFinite(change))throw Error("Некорректный темп");
    return {id:v.id,change,capacityGap:Math.max(0,change-headroom),capacityBinding:change>headroom+1e-8};
   });
   products.push({code,title:r.title,group:r.group,year,utilization:u,headroom,source:r.source,coverage:r.coverage,scenarios});
  }
  return {year,products:products.sort((a,b)=>a.headroom-b.headroom||a.code.localeCompare(b.code)),excluded,note:"Расчёт только для отдельных видов продукции: неизменная установленная мощность, предельная загрузка 100%, условный прирост выпуска равен накопленному темпу сценария. Это арифметический верхний предел, не прогноз спроса, доступная мощность или оценка всего предприятия. Данные не переносятся на группы МРБ без сопоставления."};
 }
 // Regional allocation uses only comparable regional and national shipment observations.
 function developmentRegional(data,plan,closedYear,atlas,sample,territorial){
  if(!Array.isArray(data?.groups)||!Array.isArray(data?.rows)||!Array.isArray(plan?.variants)||!Number.isInteger(plan.years)||!Number.isInteger(closedYear))throw Error("Некорректный региональный набор");
  const groups=[],cap=10;
  for(const g of data.groups.filter(g=>["total","mining_total","energy_total"].includes(g.id))){
   const years=[...new Set(data.rows.filter(r=>r.group===g.id&&Number.isInteger(r.year)&&r.year<=closedYear).map(r=>r.year))].sort((a,b)=>b-a);
   if(!years.length){groups.push({id:g.id,title:g.title||g.id,state:"unavailable",reason:"Нет закрытого года."});continue;}
   const year=years[0];
   try{
    const prepared=territorial.prepare(data,g.id,year,atlas,sample);
    const eligible=prepared.rows.filter(r=>r.eligible);
    if(!eligible.length||!Number.isFinite(prepared.national)||prepared.national<=0||!Number.isFinite(prepared.coverage))throw Error("Нет сопоставимой базы");
    const rows=eligible.map(r=>({key:r.key,base:r.value,cap,weight:1})),by=new Map(eligible.map(r=>[r.key,r]));
    const variants=plan.variants.map(v=>{
     const change=100*((1+v.params.growth/100)**plan.years-1);
     if(!Number.isFinite(change)||change<0)return {id:v.id,title:v.title,state:"unsupported",reason:"Модель распределяет только неотрицательный прирост отгрузок."};
     const result=territorial.allocate(rows,prepared.national*change/100);
     return {id:v.id,title:v.title,state:"calculated",change,target:result.target,achieved:result.achieved,shortfall:result.shortfall,feasible:result.feasible,regions:result.rows.map(r=>({...r,region:by.get(r.key).region,edition:by.get(r.key).edition,version:by.get(r.key).version,sourceRow:by.get(r.key).row}))};
    });
    groups.push({id:g.id,title:g.title||g.id,state:"calculated",year,national:prepared.national,total:prepared.total,coverage:prepared.coverage,regions:eligible.length,excluded:prepared.excluded,ambiguous:prepared.ambiguous,variants});
   }catch{groups.push({id:g.id,title:g.title||g.id,year,state:"unavailable",reason:"Нет проверенной сопоставимой региональной и национальной базы."});}
  }
  return {cap,groups,note:"Самостоятельный условный расчёт по номинальным отгрузкам выбранного базового года (млн руб.). Накопленный темп ВВП используется только как численно равное допущение о приросте отгрузок, а не как прогноз. Условный предел каждого региона — 10% за весь горизонт; это не наблюдаемая мощность. Варианты распределяют цель от национальной базы только среди непересекающихся сопоставимых регионов; непокрытая часть не экстраполируется. Разделы не суммируются с ВВП и МРБ."};
 }
 return {fields,parse,selectBase,summary,path,compare,developmentRequest,developmentPlan,developmentSectorStress,developmentCapacity,developmentRegional};
})();
if(typeof module!=="undefined")module.exports=EconomicAIScenario;
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",()=>{
 const $=id=>document.getElementById("easc-"+id),command=$("command"),preview=$("preview"),apply=$("apply"),out=$("result"),status=$("status");if(!command)return;
 let pending=null,seq=0;const C=EconomicAIScenario,second=$("second"),applySecond=$("apply-second"),exportButton=$("export");let pendingSecond=null,report=null;
 const add=(tag,v)=>{const e=document.createElement(tag);e.textContent=v;out.append(e);return e};
 function script(name,ready){if(ready())return Promise.resolve();return new Promise((resolve,reject)=>{const s=document.createElement("script");s.src=name;s.onload=()=>ready()?resolve():reject(Error("Модуль недоступен"));s.onerror=()=>reject(Error("Модуль недоступен"));document.head.append(s)})}
 command.oninput=second.oninput=()=>{seq++;pending=null;pendingSecond=null;report=null;apply.disabled=applySecond.disabled=exportButton.disabled=true;out.replaceChildren();status.textContent="Параметры изменены; выполните предварительный расчёт."};
 preview.onclick=async()=>{const id=++seq;preview.disabled=true;pending=null;pendingSecond=null;report=null;apply.disabled=applySecond.disabled=exportButton.disabled=true;out.replaceChildren();status.textContent="Проверка базы и расчёт…";
 try{
  const parsed=C.parse(command.value),alternative=second.value.trim()?C.parse(second.value):null;
  await script("provenance.js",()=>typeof Provenance!=="undefined");
  await script("reproduction-plan.js",()=>typeof ReproductionPlan!=="undefined");
  const m=await Provenance.validateManifest(await load("data-manifest.json"));
  const data=(await Provenance.get(m,"compare.json",root)).data;
  const closed=Number(m.built.slice(0,4))-1,base=C.selectBase(ReproductionPlan.baselines(data),parsed.year??alternative?.year??null,closed);
  const rows=ReproductionPlan.calculate(base,parsed.params),s=C.summary(rows),comparison=alternative?C.compare(base,parsed,alternative,ReproductionPlan.calculate,C.summary):null;
  if(id!==seq)return;
  add("p","База: "+base.year+" · SHA-256 "+m.data_fingerprint.slice(0,12));
  for(const [k,label] of C.fields)add("p",label+": "+parsed.params[k]+(parsed.provided.includes(label)?" (введено)":" (допущение по умолчанию)"));
  const f=v=>v.toLocaleString("ru",{maximumFractionDigits:2});
  add("p","Последний год: "+s.year+"; целевой ВВП: "+f(s.gdp/1e9)+" млрд долл. 2015 г.");
  add("p","Сумма необходимых инвестиций: "+f(s.investment/1e9)+" млрд долл.; сумма инвестиционных разрывов: "+f(s.gap/1e9)+" млрд долл.");
  add("p","Разрыв занятости последнего года: "+f(s.laborGap/1e6)+" млн чел.");
  if(comparison){
   add("h4","Сценарий Б и разница Б − А");
   for(const [k,label] of C.fields)add("p",label+": "+alternative.params[k]+(alternative.provided.includes(label)?" (введено)":" (допущение по умолчанию)"));
   const table=add("table",""),head=table.createTHead().insertRow();for(const name of ["Показатель","А","Б","Б − А"]){const th=document.createElement("th");th.textContent=name;head.append(th)}
   const body=table.createTBody();for(const [k,label,scale] of [["gdp","ВВП, млрд долл.",1e9],["investment","Инвестиции, млрд долл.",1e9],["gap","Разрыв инвестиций, млрд долл.",1e9],["laborGap","Разрыв труда, млн чел.",1e6]]){const tr=body.insertRow();for(const v of [label,f(comparison.left[k]/scale),f(comparison.right[k]/scale),f(comparison.delta[k]/scale)])tr.insertCell().textContent=v}
   const altUrl=new URL(C.path(base.year,alternative.params),location.href);if(typeof pinned!=="undefined"&&pinned)altUrl.searchParams.set("snapshot",pinned);pendingSecond=altUrl.href;applySecond.disabled=false;
  }
  report={schema:1,note:"Условные сценарии, не прогноз и не доказательство выполнимости. Денежные величины в долл. 2015 г., занятость в людях.",fingerprint:m.data_fingerprint,base,scenarioA:{params:parsed.params,rows,summary:s},scenarioB:alternative?{params:alternative.params,rows:ReproductionPlan.calculate(base,alternative.params),summary:comparison.right}:null,delta:comparison?.delta??null};
  exportButton.disabled=false;
  add("small","Условная траектория, не прогноз и не доказательство выполнимости. Все параметры показаны до перехода. На текущем архиве повторный расчёт может измениться при обновлении данных.");
  const u=new URL(C.path(base.year,parsed.params),location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);pending=u.href;apply.disabled=false;status.textContent="Предварительный расчёт готов. Подтвердите переход.";
 }catch(e){if(id===seq)status.textContent=e.message||"Расчёт недоступен."}finally{preview.disabled=false}};
 apply.onclick=()=>{if(pending)location.assign(pending)};
 applySecond.onclick=()=>{if(pendingSecond)location.assign(pendingSecond)};
 exportButton.onclick=()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="economic-scenario-comparison.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};
});

/* User-facing scenario comparison: one ordinary-language request, verified data, no model download. */
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",()=>{
 const host=document.getElementById("development-planner");if(!host)return;
 const $=id=>document.getElementById("dev-plan-"+id),form=$("form"),q=$("question"),status=$("status"),result=$("result"),button=$("run"),download=$("download");
 let serial=0,report=null;
 const node=(tag,value,parent=result)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
 const clear=()=>{serial++;report=null;result.replaceChildren();download.disabled=true;};
 q.oninput=()=>{clear();status.textContent="Запрос изменён. Выполните расчёт.";};
 form.onsubmit=async e=>{
  e.preventDefault();clear();const token=serial;button.disabled=true;status.textContent="Проверка статистики и построение вариантов…";
  try{
   const request=EconomicAIScenario.developmentRequest(q.value);
   const m=await Provenance.validateManifest(await load("data-manifest.json"));
   const entry=await Provenance.get(m,"compare.json",root);
   const plan=EconomicAIScenario.developmentPlan(ReproductionPlan.baselines(entry.data),request,Number(m.built.slice(0,4))-1,ReproductionPlan.calculate);
   if(token!==serial)return;
   const fmt=v=>v.toLocaleString("ru-RU",{maximumFractionDigits:2});
   node("h3","Сравнение сценариев до "+(plan.base.year+plan.years)+" года");
   node("p","База: "+plan.base.year+" г. · "+plan.changes.length+" годовых изменений · "+plan.changes[0].from+"–"+plan.changes.at(-1).to+" гг.");
   const wrap=node("div","");wrap.className="table-scroll";const table=node("table","",wrap),head=table.createTHead().insertRow();
   for(const name of ["Вариант","Рост ВВП, %/год","Целевой ВВП, млрд долл. 2015 г.","Инвестиционный разрыв за период, млрд долл. 2015 г.","Разрыв занятости, млн чел."]){const th=node("th",name,head);th.scope="col";}
   const body=table.createTBody();
   for(const v of plan.variants){const row=body.insertRow(),cell=row.insertCell(),link=node("a",v.title,cell);const u=new URL(EconomicAIScenario.path(plan.base.year,v.params),location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);link.href=u.href;for(const value of [fmt(v.params.growth),fmt(v.summary.gdp/1e9),fmt(v.summary.gap/1e9),fmt(v.summary.laborGap/1e6)])row.insertCell().textContent=value;}
   const details=node("details","");node("summary","Допущения и источники",details);
   node("p",plan.note,details);node("p","Производительность: "+fmt(plan.variants[0].params.productivity)+"% в год; доступная занятость: "+fmt(plan.variants[0].params.laborGrowth)+"% в год; капитал/ВВП: 3; выбытие: 5%; инвестиционный бюджет: 20% предыдущего ВВП.",details);
   for(const code of [ReproductionPlan.codes.gdp,ReproductionPlan.codes.labor,ReproductionPlan.codes.unemployment]){const p=node("p","",details);node("a",code,p).href="indicator-"+code+".html";}
   const sectorHost=node("section","");node("h3","Отраслевой стресс-тест",sectorHost);
   status.textContent="Макросценарии готовы. Проверка межотраслевого баланса…";
   let sector={state:"unavailable",reason:"Межотраслевые данные недоступны или не прошли проверку."};
   try{
    const io=await Provenance.get(m,"sectors.json",root);
    if(token!==serial)return;
    const stress=EconomicAIScenario.developmentSectorStress(io.data,plan,DynamicPlan.calculate);
    sector={state:stress.variants.some(v=>v.state==="calculated")?"calculated":"unavailable",source:{name:"sectors.json",sha256:io.sha256},...stress};
    node("p",stress.note,sectorHost);
    node("p","Условные ограничения: резерв мощностей 5%; ежегодные дополнительные инвестиции до 1000 млрд руб.; дополнительный импорт до 500 млрд руб.; капиталоёмкость 3; выбытие 5%.",sectorHost);
    const sw=node("div","",sectorHost);sw.className="table-scroll";const st=node("table","",sw),sh=st.createTHead().insertRow();
    for(const label of ["Вариант","Выполнимая доля спроса, %","Дополнительный спрос в конце горизонта, млрд руб.","Инвестиции до последнего периода, млрд руб.","Ограничивающие группы"]){const th=node("th",label,sh);th.scope="col";}
    const sb=st.createTBody();for(const v of stress.variants){const r=sb.insertRow();r.insertCell().textContent=v.title;if(v.state!=="calculated"){const c=r.insertCell();c.colSpan=4;c.textContent=v.reason;continue;}for(const x of [fmt(v.summary.fraction*100),fmt(v.summary.actualDemand),fmt(v.summary.totalInvestment),v.summary.bottlenecks.join(", ")||"Не выявлены среди мощностей"])r.insertCell().textContent=x;}
   }catch{if(token!==serial)return;node("p",sector.reason,sectorHost);}
   if(token!==serial)return;
   const capacityHost=node("section","");node("h3","Фактическая загрузка производственных мощностей",capacityHost);
   let capacity={state:"unavailable",reason:"Данные о загрузке мощностей отсутствуют или не прошли проверку."};
   try{
    const observed=await Provenance.get(m,"capital-data.json",root);
    if(token!==serial)return;
    const c=EconomicAIScenario.developmentCapacity(observed.data,plan,Number(m.built.slice(0,4))-1);
    capacity={state:c.products.length?"calculated":"unavailable",source:{name:"capital-data.json",sha256:observed.sha256},...c};
    node("p",c.note,capacityHost);
    node("p",c.year+" г. · "+c.products.length+" сопоставимых уникальных продуктовых наблюдений · исключено "+c.excluded.length,capacityHost);
    if(c.products.length){
     const dw=node("div","",capacityHost);dw.className="table-scroll";const dt=node("table","",dw),dh=dt.createTHead().insertRow();
     for(const label of ["Продукция","Загрузка, %","Предельный прирост, %",...plan.variants.map(v=>v.title+": разрыв, п.п.")]){const th=node("th",label,dh);th.scope="col";}
     const db=dt.createTBody();for(const p of c.products){const r=db.insertRow();for(const value of [p.title,fmt(p.utilization),fmt(p.headroom),...p.scenarios.map(v=>fmt(v.capacityGap))])r.insertCell().textContent=value;}
     const a=node("a","Подробные продуктовые модели",capacityHost);a.href="sector-passports.html#sp-potential";
    }else node("p","Нет наблюдений, пригодных для расчёта.",capacityHost);
   }catch{if(token!==serial)return;node("p",capacity.reason,capacityHost);}
   if(token!==serial)return;
   const regionalHost=node("section","");node("h3","Территориальное распределение прироста",regionalHost);
   status.textContent="Проверка сопоставимости региональных отгрузок…";
   const regional={state:"unavailable",datasets:[]};
   for(const name of ["regional-manufacturing.json","regional-mining-energy.json"]){
    try{
     const source=await Provenance.get(m,name,root);
     if(token!==serial)return;
     const r=EconomicAIScenario.developmentRegional(source.data,plan,Number(m.built.slice(0,4))-1,ManufacturingAtlas,RegionalStats.sample,TerritorialPlan);
     regional.datasets.push({source:{name,sha256:source.sha256},...r});
     if(r.groups.some(g=>g.state==="calculated"&&g.variants.some(v=>v.state==="calculated")))regional.state="calculated";
    }catch{if(token!==serial)return;regional.datasets.push({source:{name},state:"unavailable",reason:"Проверенный набор недоступен."});}
   }
   if(token!==serial)return;
   for(const d of regional.datasets){
    if(!d.groups){node("p",d.source.name+": "+d.reason,regionalHost);continue;}
    node("p",d.note,regionalHost);
    for(const g of d.groups){
     node("h4",g.title,regionalHost);
     if(g.state!=="calculated"){node("p",g.reason,regionalHost);continue;}
     node("p",g.year+" г. · "+g.regions+" регионов · "+fmt(g.coverage)+"% национальных отгрузок в выборке · исключено "+g.excluded+" строк.",regionalHost);
     const rw=node("div","",regionalHost);rw.className="table-scroll";const rt=node("table","",rw),rh=rt.createTHead().insertRow();
     for(const label of ["Вариант","Цель, млн руб.","Распределено, млн руб.","Нераспределённая цель, млн руб."]){const th=node("th",label,rh);th.scope="col";}
     const rb=rt.createTBody();for(const v of g.variants){const r=rb.insertRow();r.insertCell().textContent=v.title;if(v.state!=="calculated"){const c=r.insertCell();c.colSpan=3;c.textContent=v.reason;continue;}for(const x of [fmt(v.target),fmt(v.achieved),fmt(v.shortfall)])r.insertCell().textContent=x;}
     const selected=g.variants.find(v=>v.id==="target"&&v.state==="calculated")||g.variants.find(v=>v.id==="central"&&v.state==="calculated")||g.variants.find(v=>v.state==="calculated");
     if(selected){
      const detail=node("details","",regionalHost);node("summary","Распределение по регионам: "+selected.title,detail);
      const tw=node("div","",detail);tw.className="table-scroll";const t=node("table","",tw),h=t.createTHead().insertRow();for(const label of ["Регион","Базовые отгрузки, млн руб.","Равномерный прирост, млн руб."]){const th=node("th",label,h);th.scope="col";}
      const tb=t.createTBody();for(const v of [...selected.regions].sort((a,b)=>b.balanced-a.balanced)){const row=tb.insertRow();for(const value of [v.region,fmt(v.base),fmt(v.balanced)])row.insertCell().textContent=value;}
     }
    }
   }
   const territoryLink=node("a","Настроить территориальные ограничения вручную",regionalHost);territoryLink.href="territorial-plan.html";
   node("p","Бюджетный план пока не рассчитан. Условные отраслевые и региональные расчёты не доказывают выполнимость траектории ВВП.",result);
   report={schema:4,kind:"historical_calibrated_development_scenarios",fingerprint:m.data_fingerprint,source:{name:"compare.json",sha256:entry.sha256},request,...plan,sector,capacity,regional};download.disabled=false;status.textContent="Готово: "+plan.variants.length+" макросценария. "+(sector.state==="calculated"?"Отраслевой стресс-тест рассчитан.":"Отраслевой стресс-тест недоступен.")+" Облачный ИИ не требуется.";
  }catch(err){if(token===serial)status.textContent=err?.message||"Расчёт недоступен.";}
  finally{button.disabled=false;}
 };
 download.onclick=()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="russia-development-scenarios.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
});
