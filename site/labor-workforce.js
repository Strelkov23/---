/* Conditional workforce planning in WDI constant 2015 USD value-added units. */
const LaborWorkforce=(()=>{
 const finite=Number.isFinite,within=(v,a,b)=>finite(v)&&v>=a&&v<=b;
 function assess(observation,common,p){
  const productivity=observation?.productivity_usd2015_per_worker;
  if(!finite(productivity)||productivity<=0||!Number.isInteger(common.years)||!within(common.years,1,15)||!within(common.baseWorkers,1,1e8)||!within(common.wage,0,1e7)||!within(common.discount,0,50)||!within(p.demandGrowth,-20,30)||!within(p.productivityGrowth,-20,30)||!within(p.attrition,0,50)||!within(p.hiringLimit,0,1e8)||!within(p.wageGrowth,-20,30)||!within(p.trainingCost,0,1e7))throw Error('Проверьте исходные данные и параметры.');
  const baseVA=productivity*common.baseWorkers;
  let workforce=common.baseWorkers,totalGap=0,totalHires=0,totalUnmet=0,totalWages=0,pvCosts=0;
  const rows=Array.from({length:common.years},(_,i)=>{
   const year=i+1,opening=workforce,departures=opening*p.attrition/100,retained=opening-departures;
   const target=baseVA*(1+p.demandGrowth/100)**year,prod=productivity*(1+p.productivityGrowth/100)**year;
   const required=target/prod,hiringNeed=Math.max(0,required-retained),hires=Math.min(hiringNeed,p.hiringLimit);
   workforce=retained+hires;
   const available=workforce*prod,realized=Math.min(available,target),gap=Math.max(0,required-workforce),unmet=Math.max(0,target-realized);
   const wage=common.wage*(1+p.wageGrowth/100)**year,wageBill=wage*workforce,training=hires*p.trainingCost,cost=wageBill+training;
   if(![target,prod,required,workforce,realized,gap,unmet,cost].every(finite)||Math.abs(workforce-opening+departures-hires)>1e-8*Math.max(1,workforce,opening))throw Error('Не пройдена проверка кадрового баланса.');
   totalGap+=gap;totalHires+=hires;totalUnmet+=unmet;totalWages+=wageBill;pvCosts+=cost/(1+common.discount/100)**year;
   return {year,opening,departures,retained,required,hires,workforce,gap,surplus:Math.max(0,workforce-required),productivity:prod,target,realized,unmet,wage,wageBill,training,cost};
  });
  return {baseVA,rows,totalGap,totalHires,totalUnmet,totalWages,pvCosts,endWorkforce:workforce};
 }
 function compare(observation,common,a,b){return {A:assess(observation,common,a),B:assess(observation,common,b)}}
 return {assess,compare};
})();
if(typeof module!=='undefined')module.exports=LaborWorkforce;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('workforce-form'))return;
 const form=$('workforce-form'),sector=$('workforce-sector'),year=$('workforce-year'),status=$('workforce-status'),host=$('workforce-result'),exp=$('workforce-export');
 const shared=[['years','Горизонт, лет',5,1,15],['baseWorkers','Исходная занятость, экв. занятых',1000,1,1e8],['wage','Исходные годовые затраты на оплату труда на занятого, усл. ден. ед.',10000,0,1e7],['discount','Дисконтирование, %',5,0,50]];
 const local=[['demandGrowth','Рост целевой ВДС, % в год',5,5,-20,30],['productivityGrowth','Рост производительности, % в год',2,5,-20,30],['attrition','Выбытие занятых, % в год',5,5,0,50],['hiringLimit','Лимит найма в год',50,80,0,1e8],['wageGrowth','Рост реальных затрат на оплату труда, %',3,4,-20,30],['trainingCost','Затраты на найм и обучение одного занятого, усл. ден. ед.',1000,1500,0,1e7]];
 const fields={},variants=[{},{}];let latest=null;
 const val=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:2}):'—';
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(k,label,v,min,max){const e=node('input','');e.type='number';e.min=min;e.max=max;e.step=k==='years'?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',label);return e}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'labor-data.json',root),data=entry.data;
  const valid=data.broad.filter(r=>Number.isFinite(r.productivity_usd2015_per_worker)&&r.productivity_usd2015_per_worker>0);
  const sectors=new Map(valid.map(r=>[r.sector,r.title]));sector.replaceChildren(...[...sectors].map(([k,v])=>new Option(v,k)));restore(['workforce-sector']);
  function years(initial=false){const old=year.value,ys=[...new Set(valid.filter(r=>r.sector===sector.value).map(r=>r.year))].sort((a,b)=>b-a);year.replaceChildren(...ys.map(y=>new Option(String(y),String(y))));if(ys.includes(Number(old)))year.value=old;if(initial)restore(['workforce-year']);}
  years(true);
  const a=table(['Общая база','Значение'],shared.map(([k,l,v,min,max])=>[l,fields[k]=field(k,l,v,min,max)]));$('workforce-fields').append(a,table(['Допущение','А','Б'],local.map(([k,l,x,y,min,max])=>[l,variants[0][k]=field(k,l+' А',x,min,max),variants[1][k]=field(k,l+' Б',y,min,max)])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const matches=data.broad.filter(r=>r.sector===sector.value&&r.year===Number(year.value));if(matches.length!==1)throw Error('Нет однозначного наблюдения.');
    const obs=matches[0],values=f=>Object.fromEntries(Object.entries(f).map(([k,e])=>[k,e.valueAsNumber])),common=values(fields),ps=variants.map(values),r=LaborWorkforce.compare(obs,common,...ps);
    status.textContent=obs.title+' · '+obs.year+' · ВДС на занятого '+val(obs.productivity_usd2015_per_worker)+' долл. США 2015 года. Исходная численность и все сценарные параметры условные.';
    const metrics=[['endWorkforce','Занятость в конце горизонта'],['totalHires','Найм за горизонт'],['totalGap','Суммарный дефицит (занятые × годы)'],['totalUnmet','Недостигнутая ВДС, долл. 2015'],['totalWages','Расходы на оплату труда, усл. ед.'],['pvCosts','Приведённые кадровые затраты, усл. ед.']];
    host.append(table(['Показатель','А','Б'],metrics.map(([k,l])=>[l,val(r.A[k]),val(r.B[k])])));
    host.append(table(['Год','Потребность А','Потребность Б','Занятость А','Занятость Б','Дефицит А','Дефицит Б','Расходы А','Расходы Б'],r.A.rows.map((x,i)=>[x.year,...[x.required,r.B.rows[i].required,x.workforce,r.B.rows[i].workforce,x.gap,r.B.rows[i].gap,x.cost,r.B.rows[i].cost].map(val)])));
    latest={schema:1,observation:obs,common,assumptions:ps,result:r,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['workforce-sector','workforce-year']);
   }catch(e){status.textContent=e.message}
  }
  sector.onchange=()=>{years();invalidate()};year.onchange=invalidate;form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='labor-workforce.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('workforce',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
