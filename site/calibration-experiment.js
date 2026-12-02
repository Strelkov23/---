/* Isolated sensitivity experiment; never writes production coefficients. */
const CalibrationExperiment=(()=>{
 const A=typeof module!=='undefined'?require('./analyst-scenario.js'):AnalystScenario;
 function compare(matrix,base,alternative){
  const p=A.parameters(base);
  if(!alternative||Object.keys(alternative).sort().join(',')!=='capitalRatio,depreciation')throw Error('Only two experimental coefficients are permitted');
  const q=A.parameters({...p,...alternative});
  const left=A.run(matrix,p),right=A.run(matrix,q);
  if(left.variants.length!==right.variants.length)throw Error('Missing variants');
  const rows=left.variants.map(v=>{
   const w=right.variants.find(x=>x.id===v.id);
   if(!w||v.rows.length!==p.years||w.rows.length!==p.years)throw Error('Incomplete comparison');
   const periods=v.rows.map((r,i)=>{
    const s=w.rows[i];
    if(r.year!==s.year||r.demand!==s.demand||![r.alpha,s.alpha,r.actualDemand,s.actualDemand].every(Number.isFinite))throw Error('Incompatible targets');
    return {year:r.year,target:r.demand,baseShare:100*r.alpha,testShare:100*s.alpha,deltaPP:100*(s.alpha-r.alpha),baseDemand:r.actualDemand,testDemand:s.actualDemand};
   });
   return {id:v.id,periods,deltaPP:periods.at(-1).deltaPP,baseDemand:v.cumulativeDemand,testDemand:w.cumulativeDemand,deltaDemand:w.cumulativeDemand-v.cumulativeDemand};
  });
  return {base:p,alternative:q,rows};
 }
 function screen(matrix,base,ratios,rates){
  const p=A.parameters(base);
  if(!Array.isArray(ratios)||!Array.isArray(rates)||!ratios.length||!rates.length||ratios.length*rates.length>25||new Set(ratios).size!==ratios.length||new Set(rates).size!==rates.length)throw Error('Invalid experiment grid');
  const cases=[];
  for(const capitalRatio of ratios)for(const depreciation of rates){
   const r=compare(matrix,p,{capitalRatio,depreciation});
   cases.push({capitalRatio,depreciation,rows:r.rows.map(v=>({id:v.id,deltaPP:v.deltaPP,deltaDemand:v.deltaDemand})),assumptionOnly:true});
  }
  return {base:p,cases};
 }
 return {compare,screen};
})();
if(typeof module!=='undefined')module.exports=CalibrationExperiment;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),form=$('cal-exp-form');if(!form)return;
 const status=$('cal-exp-status'),host=$('cal-exp-result'),run=$('cal-exp-run'),exporter=$('cal-exp-export');
 let latest=null;
 const clear=()=>{latest=null;host.replaceChildren();exporter.disabled=true;};
 const fmt=v=>v.toLocaleString('ru',{maximumFractionDigits:2});
 const labels={output:'По выпуску',gap:'По дефицитам',maximin:'Максимизация доли'};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root);
  status.textContent='Баланс проверен. Задайте экспериментальные коэффициенты.';run.disabled=false;
  form.addEventListener('input',()=>{clear();status.textContent='Параметры изменены; выполните сравнение.';});
  form.onsubmit=e=>{
   e.preventDefault();clear();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры');
    const base=AnalystScenario.defaults;
    const r=CalibrationExperiment.compare(entry.data,base,{capitalRatio:$('cal-exp-ratio').valueAsNumber,depreciation:$('cal-exp-depreciation').valueAsNumber});
    latest=r;
    const t=document.createElement('table'),h=t.createTHead().insertRow();
    for(const n of ['Стратегия','Изменение доли в последнем году, п.п.','Спрос базовый, млрд ₽','Спрос экспериментальный, млрд ₽','Разница, млрд ₽']){const th=document.createElement('th');th.textContent=n;th.scope='col';h.append(th);}
    const b=t.createTBody();for(const v of r.rows){const tr=b.insertRow();for(const x of [labels[v.id],fmt(v.deltaPP),fmt(v.baseDemand),fmt(v.testDemand),fmt(v.deltaDemand)])tr.insertCell().textContent=x;}
    host.append(t);
    for(const v of r.rows){const details=document.createElement('details'),summary=document.createElement('summary');summary.textContent=labels[v.id]+' — по годам';details.append(summary);for(const p of v.periods){const a=document.createElement('p');a.textContent='Год '+p.year+': '+fmt(p.baseShare)+'% → '+fmt(p.testShare)+'%; разница '+fmt(p.deltaPP)+' п.п.';details.append(a);}host.append(details);}
    exporter.disabled=false;status.textContent='Сравнение выполнено. Изменены только два экспериментальных коэффициента; исходный баланс и опубликованная модель не изменены.';
   }catch{clear();status.textContent='Не удалось выполнить сопоставимый расчёт. Проверьте параметры.';}
  };
  const grid=$('cal-exp-grid'),gridHost=$('cal-exp-grid-result');
  grid.disabled=false;
  grid.onclick=()=>{
   gridHost.replaceChildren();
   try{
    const result=CalibrationExperiment.screen(entry.data,AnalystScenario.defaults,[2,3,4],[2,5,8]);
    const t=document.createElement('table'),h=t.createTHead().insertRow();
    for(const n of ['Капиталоёмкость','Выбытие, %','Стратегия','Разница доли, п.п.','Разница спроса, млрд ₽']){const th=document.createElement('th');th.textContent=n;th.scope='col';h.append(th);}
    const b=t.createTBody();
    for(const c of result.cases)for(const v of c.rows){const tr=b.insertRow();for(const x of [fmt(c.capitalRatio),fmt(c.depreciation),labels[v.id],fmt(v.deltaPP),fmt(v.deltaDemand)])tr.insertCell().textContent=x;}
    gridHost.append(t);
    $('cal-exp-grid-status').textContent='9 условных комбинаций, 27 сравнений стратегий. Улучшение результата при более выгодном допущении не доказывает его реалистичность.';
   }catch{$('cal-exp-grid-status').textContent='Не удалось выполнить серию расчётов.';}
  };
  exporter.onclick=()=>{if(!latest)return;csv('calibration-experiment.csv',[['Баланс SHA-256',entry.sha256],['Снимок',manifest.data_fingerprint],['Тип','Условный эксперимент'],['Параметр','База','Эксперимент'],...Object.keys(latest.base).map(k=>[k,latest.base[k],latest.alternative[k]]),['Стратегия','Год','Цель, млрд ₽','Доля базы, %','Доля эксперимента, %','Разница, п.п.','Спрос базы, млрд ₽','Спрос эксперимента, млрд ₽'],...latest.rows.flatMap(v=>v.periods.map(p=>[v.id,p.year,p.target,p.baseShare,p.testShare,p.deltaPP,p.baseDemand,p.testDemand]))]);};
 }catch{status.textContent='Не удалось подтвердить исходный баланс.';}
});
