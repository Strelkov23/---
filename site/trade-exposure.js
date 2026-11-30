/* Currency and export exposure in fixed 2021 product-group valuation. */
const TradeExposure=(()=>{
 const P=typeof module!=='undefined'?require('./price-model.js'):PriceModel;
 const finite=Number.isFinite,within=(v,a,b)=>finite(v)&&v>=a&&v<=b;
 const ranges={fx:[-50,100],foreignImportPrice:[-50,100],foreignExportPrice:[-50,100],domesticPrice:[-50,100],exportGrowth:[-100,100],capacity:[0,200]};
 function assess(m,i,exportShare,p){
  P.matrix(m);
  const n=m.names.length;
  if(m.year!==2021||!m.compatible||!Number.isInteger(i)||i<0||i>=n||m.output.length!==n||m.output.some(v=>!finite(v)||v<=0)||m.imported.some(v=>v<0)||m.residual.some(v=>v< -1e-9)||!within(exportShare,0,100)||Object.entries(ranges).some(([k,[lo,hi]])=>!within(p[k],lo,hi)))throw Error('Несопоставимая база или неверные параметры.');
  const fx=1+p.fx/100,importPrice=fx*(1+p.foreignImportPrice/100),exportPrice=fx*(1+p.foreignExportPrice/100);
  const shock=100*(importPrice-1),cost=P.calculate(m,{importShock:shock,residualShock:Array(n).fill(0)}).rows[i];
  const base=m.output[i]/1000,baseExport=base*exportShare/100,baseDomestic=base-baseExport;
  const exportTarget=baseExport*(1+p.exportGrowth/100),capacity=base*p.capacity/100;
  const domestic=Math.min(baseDomestic,capacity),exported=Math.min(exportTarget,Math.max(0,capacity-domestic)),output=domestic+exported;
  const domesticRevenue=domestic*(1+p.domesticPrice/100),exportRevenue=exported*exportPrice,revenue=domesticRevenue+exportRevenue;
  const directImportCost=output*m.imported[i]*importPrice,totalCost=output*cost.index/100;
  const directPressure=output*cost.directImport/100,indirectPressure=output*(cost.totalImport-cost.directImport)/100;
  const costPressure=totalCost-output;
  if(Math.abs(costPressure-directPressure-indirectPressure)>1e-7*Math.max(1,output,totalCost)||output>capacity+1e-8*Math.max(1,capacity))throw Error('Не пройдена проверка затрат или выпуска.');
  return {base,baseExport,baseDomestic,domestic,exported,output,capacity,exportTarget,unmetExport:Math.max(0,exportTarget-exported),unmetDomestic:Math.max(0,baseDomestic-domestic),importPriceIndex:100*importPrice,exportPriceIndex:100*exportPrice,costIndex:cost.index,domesticRevenue,exportRevenue,revenue,directImportCost,totalCost,directPressure,indirectPressure,costPressure,netPriceEffect:revenue-totalCost,exportRevenueChange:exportRevenue-baseExport,realExportChange:exported-baseExport};
 }
 function compare(m,i,exportShare,a,b){return {A:assess(m,i,exportShare,a),B:assess(m,i,exportShare,b)}}
 return {assess,compare,ranges};
})();
if(typeof module!=='undefined')module.exports=TradeExposure;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('trade-exposure-form'))return;
 const form=$('trade-exposure-form'),group=$('trade-exposure-group'),share=$('trade-exposure-share'),host=$('trade-exposure-result'),status=$('trade-exposure-status'),exp=$('trade-exposure-export');
 const defs=[['fx','Изменение рублёвой цены валюты, %',0,20],['foreignImportPrice','Цена импортного ресурса в валюте, изменение, %',0,0],['foreignExportPrice','Цена экспорта в валюте, изменение, %',0,0],['domesticPrice','Отечественная цена реализации, изменение, %',0,5],['exportGrowth','Целевое изменение объёма экспорта, %',0,10],['capacity','Предел выпуска, % базы',100,110]];
 const fields=[{},{}];let latest=null;
 const val=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:3}):'—';
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(k,l,v){const e=node('input','');e.type='number';[e.min,e.max]=TradeExposure.ranges[k];e.step='any';e.required=true;e.value=v;e.setAttribute('aria-label',l);return e}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'price-data.json',root),m=entry.data;
  group.replaceChildren(...m.names.map((n,i)=>new Option(n,String(i))));restore(['trade-exposure-group']);
  $('trade-exposure-fields').append(table(['Допущение','А','Б'],defs.map(([k,l,a,b])=>[l,fields[0][k]=field(k,l+' А',a),fields[1][k]=field(k,l+' Б',b)])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const i=Number(group.value),p=fields.map(f=>Object.fromEntries(Object.entries(f).map(([k,e])=>[k,e.valueAsNumber]))),s=share.valueAsNumber,r=TradeExposure.compare(m,i,s,...p);
    status.textContent=m.names[i]+' · база 2021 · валовой выпуск '+val(r.A.base)+' млрд руб. Доля экспорта '+val(s)+'% — допущение, не статистика.';
    const metrics=[['output','Выпуск в оценке базы'],['exported','Экспорт в оценке базы'],['unmetExport','Недостижимая часть целевого экспорта'],['unmetDomestic','Недостижимая часть отечественных поставок'],['exportRevenue','Рублёвая экспортная выручка'],['exportRevenueChange','Изменение экспортной выручки к условной базе'],['revenue','Совокупная выручка'],['directImportCost','Прямые импортные затраты'],['directPressure','Прямой валютно-ценовой эффект на затраты'],['indirectPressure','Косвенный эффект через поставщиков'],['totalCost','Полные моделируемые затраты'],['netPriceEffect','Выручка минус моделируемые затраты'],['costIndex','Индекс затрат, база = 100']];
    host.append(table(['Показатель (кроме индекса — млрд ₽)','А','Б'],metrics.map(([k,l])=>[l,val(r.A[k]),val(r.B[k])])));
    latest={schema:1,year:2021,group:m.names[i],exportShare:s,assumptions:p,result:r,source:m.source,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['trade-exposure-group']);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;group.onchange=invalidate;form.onsubmit=e=>{e.preventDefault();run()};
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='trade-exposure.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('trade',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
