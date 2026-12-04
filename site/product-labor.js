/* Explicit annual product hours; no inferred coefficients or remote uploads. */
const ProductLabor=(()=>{
 const finite=Number.isFinite;
 function validate(m){
  const n=m?.products?.length;
  if(m?.schema!==1||m.year!==2021||!Number.isInteger(n)||n<1||n>200||new Set(m.products.map(r=>r.code)).size!==n||m.products.some(r=>typeof r.code!=="string"||!r.code||typeof r.name!=="string"||!finite(r.output)||r.output<=0)||!Array.isArray(m.L)||m.L.length!==n||m.L.some(r=>!Array.isArray(r)||r.length!==n||!r.every(finite)))throw Error("Некорректная исходная матрица");
  return n;
 }
 function calculate(m,input){
  const n=validate(m);
  if(!Array.isArray(input)||input.length!==n)throw Error("Нужны все продуктовые позиции");
  const by=new Map();
  for(const r of input){
   if(!r||typeof r.code!=="string"||by.has(r.code)||!finite(r.hours)||r.hours<0||r.hours>1e13||typeof r.source!=="string"||!r.source.trim()||r.source.length>1000||!["documented_input","assumption"].includes(r.input_kind))throw Error("Укажите тип ввода, допустимые часы, код и источник или обоснование");
   by.set(r.code,r);
  }
  const coeff=m.products.map(p=>{
   const r=by.get(p.code);
   if(!r||r.year!==2021||r.output!==p.output)throw Error("Несовместимый выпуск или год: "+p.code);
   return r.hours/p.output;
  });
  const rows=m.products.map((p,j)=>{
   const full=coeff.reduce((s,c,i)=>s+c*m.L[i][j],0),indirect=full-coeff[j];
   if(![full,indirect,coeff[j]].every(finite))throw Error("Некорректное число");
   return {code:p.code,name:p.name,direct:coeff[j],full,indirect,signed:full<0||indirect<0};
  });
  return {schema:2,year:2021,result_kind:"conditional_calculation_not_official",contains_assumptions:input.some(r=>r.input_kind==="assumption"),units:"чел.-ч на млн рублей конечного спроса в оценке 2021",admission:"conditional_experiment_only",rows,assumptions:m.products.map(p=>({...by.get(p.code)}))};
 }
 return {validate,calculate};
})();
if(typeof module!=="undefined")module.exports=ProductLabor;
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",async()=>{
 const $=id=>document.getElementById(id),status=$("pl-status");if(!status)return;
 const download=(name,data)=>{const u=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 const el=(tag,text,parent)=>{const e=document.createElement(tag);e.textContent=text;if(parent)parent.append(e);return e;};
 const table=(host,headers)=>{const t=el("table","",host),h=t.createTHead().insertRow();headers.forEach(v=>{el("th",v,h).scope="col";});return t.createTBody();};
 const fmt=v=>v.toLocaleString("ru-RU",{maximumSignificantDigits:8});
 let report=null;
 const clear=()=>{report=null;$("pl-export").disabled=true;$("pl-results").replaceChildren();};
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json")),verified=await Provenance.get(manifest,"product-labor-input.json",root),m=verified.data;
  ProductLabor.validate(m);
  const fields=[],body=table($("pl-fields"),["Продукт","Выпуск, млн ₽","Часы за год","Тип исходных данных","Источник / обоснование"]);
  for(const p of m.products){
   const tr=body.insertRow();tr.insertCell().textContent=p.code+" · "+p.name;tr.insertCell().textContent=fmt(p.output);
   const hours=el("input","",tr.insertCell());hours.type="number";hours.min="0";hours.max="10000000000000";hours.step="any";hours.setAttribute("aria-label","Часы: "+p.code);
   const kind=el("select","",tr.insertCell());kind.replaceChildren(new Option("Выберите тип",""),new Option("Документированные, не проверены сайтом","documented_input"),new Option("УСЛОВНЫЕ данные","assumption"));kind.setAttribute("aria-label","Тип данных: "+p.code);
   const source=el("input","",tr.insertCell());source.type="text";source.maxLength=1000;source.setAttribute("aria-label","Источник: "+p.code);
   hours.oninput=source.oninput=kind.onchange=()=>{clear();status.textContent="Параметры изменены.";};fields.push({p,hours,source,kind});
  }
  const template=()=>({schema:2,year:2021,input_sha256:verified.sha256,rows:m.products.map(p=>({code:p.code,year:2021,output:p.output,hours:null,input_kind:"",source:""}))});
  $("pl-template").onclick=()=>download("product-labor-template.json",template());
  let uploadToken=0;
  $("pl-file").onchange=async()=>{
   clear();const token=++uploadToken,f=$("pl-file").files[0];if(!f)return;
   try{
    if(f.size>1000000)throw Error("Файл слишком большой");
    const d=JSON.parse(await f.text());if(token!==uploadToken)return;
    if(d.schema!==2||d.year!==2021||d.input_sha256!==verified.sha256)throw Error("Шаблон не соответствует версии данных");
    ProductLabor.calculate(m,d.rows);
    const by=new Map(d.rows.map(r=>[r.code,r]));for(const x of fields){const r=by.get(x.p.code);x.hours.value=String(r.hours);x.source.value=r.source;x.kind.value=r.input_kind;}
    status.textContent="Загружены совместимые коэффициенты. Выполните расчёт.";
   }catch(e){if(token===uploadToken)status.textContent="Загрузка отклонена: "+e.message;}
  };
  $("pl-run").onclick=()=>{
   clear();try{
    if(fields.some(x=>x.hours.value===""||!x.hours.validity.valid))throw Error("Введите часы по всем продуктам; пропуски не равны нулю");
    report={...ProductLabor.calculate(m,fields.map(x=>({code:x.p.code,year:2021,output:x.p.output,hours:x.hours.valueAsNumber,input_kind:x.kind.value,source:x.source.value.trim()}))),input_sha256:verified.sha256,fingerprint:manifest.data_fingerprint};
    const b=table($("pl-results"),["Продукт","Прямые","Косвенные","Полные","Предупреждение"]);
    for(const r of report.rows){const tr=b.insertRow();for(const v of [r.code+" · "+r.name,fmt(r.direct),fmt(r.indirect),fmt(r.full),r.signed?"Отрицательный компонент":"—"])tr.insertCell().textContent=v;}
    $("pl-export").disabled=false;status.textContent="УСЛОВНЫЙ РАСЧЁТ — не официальная статистика. "+(report.contains_assumptions?"Есть условные исходные данные. ":"Введённые документированные данные не проверены сайтом. ")+"Источники и типы ввода сохранены в протоколе.";
   }catch(e){status.textContent="Расчёт отклонён: "+e.message;}
  };
  $("pl-export").onclick=()=>{if(report)download("product-labor-experiment.json",report);};
  for(const id of ["pl-run","pl-template","pl-file"])$(id).disabled=false;
  status.textContent="Введите документированные либо явно условные часы труда.";
 }catch(e){status.textContent="Исходные данные недоступны: "+e.message;}
});
