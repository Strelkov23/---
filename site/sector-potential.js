/* Conditional single-product potential, not a sector-wide forecast. */
const SectorPotential=(()=>{
 const finite=x=>typeof x==='number'&&Number.isFinite(x);
 function observation(records,code,year){
  const found=records.filter(r=>r.code===code&&r.year===year);
  if(found.length!==1)return {state:found.length?'ambiguous':'missing',row:null};
  const r=found[0],u=r.utilization_pct;
  return {state:finite(u)&&u>0&&u<=100?'ready':'invalid',row:r};
 }
 function calculate(u,p){
  if(!finite(u)||u<=0||u>100)throw Error('Требуется положительная наблюдаемая загрузка до 100%.');
  const limits={target:[0,100],capacityChange:[-100,200],laborChange:[-100,200],laborProductivity:[-100,200],materialChange:[-100,200],materialIntensity:[-90,200],demandChange:[-100,200]};
  for(const [k,[lo,hi]] of Object.entries(limits))if(!finite(p[k])||p[k]<lo||p[k]>hi)throw Error('Недопустимый параметр: '+k);
  // All constraints use the same normalized base output = 100.
  // Baseline labor/material availability equals the amount used in base output.
  const ceiling={capacity:100/u*p.target*(1+p.capacityChange/100),
   labor:100*(1+p.laborChange/100)*(1+p.laborProductivity/100),
   material:100*(1+p.materialChange/100)/(1+p.materialIntensity/100),
   demand:100+p.demandChange};
  const output=Math.min(...Object.values(ceiling));
  const tolerance=1e-8*Math.max(1,output);
  const binding=Object.keys(ceiling).filter(k=>Math.abs(ceiling[k]-output)<=tolerance);
  const residual=Object.fromEntries(Object.entries(ceiling).map(([k,v])=>[k,Math.max(0,v-output)]));
  const installed=10000/u*(1+p.capacityChange/100);
  return {output,change:output-100,ceiling,binding,residual,utilization:installed>0?100*output/installed:null,unmetDemand:Math.max(0,ceiling.demand-output)};
 }
 function comparison(u,a,b){
  const A=calculate(u,a),B=calculate(u,b);
  return {A,B,difference:B.output-A.output};
 }
 return {observation,calculate,comparison};
})();
if(typeof module!=='undefined')module.exports=SectorPotential;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-potential'))return;
 const profile=$('sp-potential-profile'),year=$('sp-potential-year'),product=$('sp-potential-product'),status=$('sp-potential-status'),form=$('sp-potential-form'),host=$('sp-potential-result'),exp=$('sp-potential-export');
 const defs=[['target','Целевая предельная загрузка, %',0,100,85,90],['capacityChange','Изменение установленной мощности, %',-100,200,0,10],['laborChange','Доступный труд, изменение, %',-100,200,0,5],['laborProductivity','Производительность труда, изменение, %',-100,200,0,5],['materialChange','Доступные материалы, изменение, %',-100,200,0,10],['materialIntensity','Материалоёмкость, изменение, %',-90,200,0,-5],['demandChange','Спрос, изменение, %',-100,200,20,20]];
 const names={capacity:'Мощность',labor:'Труд',material:'Материалы',demand:'Спрос'};
 const fields=[{},{}];
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json'));
  const [cap,pass]=await Promise.all(['capital-data.json','sector-passports.json'].map(n=>Provenance.get(manifest,n,root)));
  const data=cap.data,profiles=pass.data.profiles;
  const years=[...new Set(data.capacity.map(r=>r.year))].sort((a,b)=>b-a);
  year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));
  profile.replaceChildren(new Option('Все продукты',''),...profiles.filter(p=>years.some(y=>SectorPassports.capitalRows(p.id,data,y).products.length)).map(p=>new Option(p.title,p.id)));
  const ids=['sp-potential-profile','sp-potential-year','sp-potential-product'];
  restore(ids.slice(0,2));
  function options(initial=false){
   const old=product.value,rows=profile.value?SectorPassports.capitalRows(profile.value,data,Number(year.value)).products:data.capacity.filter(r=>r.year===Number(year.value));
   const unique=new Map(rows.map(r=>[r.code,r.title]));
   product.replaceChildren(...[...unique].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([k,v])=>new Option(v,k)));
   if(unique.has(old))product.value=old;
   if(initial)restore([ids[2]]);
  }
  options(true);
  for(const [key,label,min,max,a,b] of defs)for(const [i,v] of [a,b].entries()){const e=node('input','');e.type='number';e.min=min;e.max=max;e.step='any';e.value=v;e.required=true;e.setAttribute('aria-label',label+' · вариант '+(i?'Б':'А'));fields[i][key]=e;}
  form.append(table(['Допущение','Вариант А','Вариант Б'],defs.map(([key,label])=>[label,fields[0][key],fields[1][key]])));
  let latest=null;
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Изменены предпосылки. Выполните расчёт.';}
  function run(){
   invalidate();
   try{
    const obs=SectorPotential.observation(data.capacity,product.value,Number(year.value));
    if(obs.state!=='ready')throw Error('Нет однозначной положительной загрузки за выбранный год.');
    if(!form.checkValidity())throw Error('Проверьте диапазоны параметров.');
    const params=fields.map(f=>Object.fromEntries(Object.entries(f).map(([k,v])=>[k,v.valueAsNumber])));
    const r=SectorPotential.comparison(obs.row.utilization_pct,...params);
    const val=v=>v===null?'—':fmt(v);
    status.textContent=obs.row.title+' · '+year.value+' · исходная загрузка '+fmt(obs.row.utilization_pct)+'%. '+data.verification;
    const rows=[['Выпуск (база = 100)',val(r.A.output),val(r.B.output)],['Изменение к базе, %',val(r.A.change),val(r.B.change)],['Расчётная загрузка, %',val(r.A.utilization),val(r.B.utilization)],['Неудовлетворённый спрос, ед. базы',val(r.A.unmetDemand),val(r.B.unmetDemand)],['Связывающие ограничения',r.A.binding.map(k=>names[k]).join(', '),r.B.binding.map(k=>names[k]).join(', ')]];
    for(const k of Object.keys(names))rows.push(['Предел: '+names[k],val(r.A.ceiling[k]),val(r.B.ceiling[k])],['Запас: '+names[k],val(r.A.residual[k]),val(r.B.residual[k])]);
    host.append(node('p','Разница Б − А: '+fmt(r.difference)+' ед. базового выпуска.'),table(['Результат','Вариант А','Вариант Б'],rows));
    for(const [label,o] of [['А',r.A],['Б',r.B]]){
     const bar=node('progress','');bar.max=Math.max(100,r.A.output,r.B.output);bar.value=o.output;bar.setAttribute('aria-label','Выпуск '+label);
     host.append(node('p','Вариант '+label+': '+val(o.output)),bar);
    }
    const source=node('a','Первичный документ');if(/^https:\/\/[^ ]+$/.test(obs.row.source))source.href=obs.row.source;host.append(source);
    latest={schema:1,base_output:100,assumptions:params,observation:obs.row,verification:data.verification,result:r,hashes:{'capital-data.json':cap.sha256,'sector-passports.json':pass.sha256},fingerprint:manifest.data_fingerprint};
    exp.disabled=false;save(ids);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};
  profile.onchange=year.onchange=()=>{options();invalidate()};product.onchange=invalidate;
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-potential.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('potential',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
