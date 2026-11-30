/* Conditional regional placement with explicit, hypothetical capital intensity. */
const TerritorialPlacement=(()=>{
 const R=typeof module!=='undefined'?require('./resource-plan.js'):ResourcePlan;
 const f=Number.isFinite,sum=a=>a.reduce((s,v)=>s+v,0),dot=(a,b)=>sum(a.map((v,i)=>v*b[i]));
 function solve(rows,target,budget){
  if(!Array.isArray(rows)||!rows.length||rows.length>100||new Set(rows.map(r=>r.key)).size!==rows.length||rows.some(r=>typeof r.key!=='string'||!r.key||!f(r.base)||r.base<=0||!f(r.cap)||r.cap<0||r.cap>100||!f(r.cost)||r.cost<.01||r.cost>100||!f(r.weight)||r.weight<0||r.weight>10)||!f(target)||target<0||!f(budget)||budget<0)throw Error('Проверьте параметры размещения.');
  const n=rows.length,caps=rows.map(r=>r.base*r.cap/100),costs=rows.map(r=>r.cost),weights=rows.map(r=>r.weight);
  if(!f(sum(caps)))throw Error('Недопустимый масштаб.');
  // Fractional allocation by increasing unit cost maximizes achievable volume,
  // then minimizes expenditure for that achieved volume.
  let left=target,money=budget;const volume=Array(n).fill(0);
  for(const i of rows.map((_,i)=>i).sort((a,b)=>costs[a]-costs[b]||rows[a].key.localeCompare(rows[b].key))){
   const x=Math.min(caps[i],Math.max(0,left),Math.max(0,money)/costs[i]);volume[i]=x;left-=x;money-=x*costs[i];
  }
  // Weighted demand is a separate objective and may sacrifice aggregate volume.
  const scale=Math.max(1,Math.min(target,sum(caps))),constraints=[Array(n).fill(1),costs,...rows.map((_,i)=>rows.map((_,j)=>Number(i===j)))],bounds=[target,budget,...caps];
  const factors=constraints.map((r,i)=>Math.max(1,bounds[i],...r.map(v=>v*scale))),cs=Math.max(1,scale*Math.max(...weights));
  const lp=R.solve(constraints.map((r,i)=>r.map(v=>v*scale/factors[i])),bounds.map((v,i)=>v/factors[i]),weights.map(v=>v*scale/cs),{fast:true});
  const priority=lp.x.map(v=>v*scale);
  function report(x){
   const achieved=sum(x),spent=dot(x,costs),score=dot(x,weights);
   if(![achieved,spent,score].every(f)||x.some((v,i)=>!f(v)||v<0||v>caps[i]+1e-6*Math.max(1,caps[i]))||achieved>target+1e-6*Math.max(1,target)||spent>budget+1e-6*Math.max(1,budget))throw Error('Не пройдена проверка ограничений.');
   return {achieved,spent,score,shortfall:Math.max(0,target-achieved),unspent:Math.max(0,budget-spent),active:x.filter(v=>v>1e-8).length};
  }
  const a=report(volume),b=report(priority);
  if(b.achieved>a.achieved+1e-6*Math.max(1,a.achieved)||b.score<a.score-1e-6*Math.max(1,a.score))throw Error('Не пройдена проверка оптимума.');
  return {target,budget,volume:a,priority:b,dualGap:lp.gap*cs,rows:rows.map((r,i)=>({...r,limit:caps[i],volume:volume[i],priority:priority[i],volumeCost:volume[i]*costs[i],priorityCost:priority[i]*costs[i]}))};
 }
 return {solve};
})();
if(typeof module!=='undefined')module.exports=TerritorialPlacement;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('placement-form'))return;
 const form=$('placement-form'),group=$('placement-group'),year=$('placement-year'),target=$('placement-target'),budget=$('placement-budget'),status=$('placement-status'),host=$('placement-result'),exp=$('placement-export'),coverage=$('placement-coverage');
 let latest=null,fields=[],selected=null,sample=null;
 const val=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:3}):'—';
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(label,v,min,max){const e=node('input','');e.type='number';e.min=min;e.max=max;e.step='any';e.value=v;e.required=true;e.setAttribute('aria-label',label);return e}
 function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entries=[await Provenance.get(manifest,'regional-manufacturing.json',root)];
  try{entries.push(await Provenance.get(manifest,'regional-mining-energy.json',root))}catch{ $('placement-source-note').textContent='Добыча и энергетика недоступны в этой версии.'}
  const groups=entries.flatMap(entry=>entry.data.groups.map(g=>({...g,entry})));
  group.replaceChildren(...groups.map((g,i)=>new Option(g.title||g.id,String(i))));restore(['placement-group']);
  function chooseYear(initial=false){selected=groups[Number(group.value)];const years=[...new Set(selected.entry.data.rows.filter(r=>r.group===selected.id).map(r=>r.year))].sort((a,b)=>b-a);year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));if(initial)restore(['placement-year']);chooseSample();}
  function chooseSample(){
   invalidate();fields=[];sample=null;$('placement-fields').replaceChildren();
   try{
    sample=TerritorialPlan.prepare(selected.entry.data,selected.id,Number(year.value),ManufacturingAtlas,RegionalStats.sample);
    coverage.textContent='Охват опубликованного итога РФ: '+val(sample.coverage)+'% · исключено строк: '+sample.excluded+' · неоднозначных ключей: '+sample.ambiguous+'.';
    fields=sample.rows.filter(r=>r.eligible).map(r=>({r,cap:field('Предел прироста: '+r.region,10,0,100),cost:field('Капиталоёмкость: '+r.region,1,.01,100),weight:field('Приоритет: '+r.region,1,0,10)}));
    const by=new Map(fields.map(v=>[v.r.key,v]));
    $('placement-fields').append(table(['Регион','Отгрузка, млн ₽','Локализация','Предел прироста, %','Вложения на 1 ₽ прироста','Вес'],sample.rows.map(r=>[r.region,val(r.value),val(r.localization),by.get(r.key)?.cap||'Нет базы',by.get(r.key)?.cost||'—',by.get(r.key)?.weight||'—'])));
   }catch(e){coverage.textContent=e.message;status.textContent='Сопоставимая выборка недоступна.'}
  }
  function run(){
   invalidate();
   try{
    if(!sample||!fields.length||!form.checkValidity())throw Error('Проверьте выборку и параметры.');
    const assumptions=fields.map(v=>({key:v.r.key,base:v.r.value,cap:v.cap.valueAsNumber,cost:v.cost.valueAsNumber,weight:v.weight.valueAsNumber}));
    const r=TerritorialPlacement.solve(assumptions,target.valueAsNumber,budget.valueAsNumber);
    status.textContent='Группа: '+selected.title+' · '+year.value+' · номинальные млн ₽ выбранного года. Коэффициенты вложений и веса условные.';
    const metrics=[['Достигнутый прирост','achieved'],['Недостаёт до цели','shortfall'],['Инвестиции','spent'],['Остаток бюджета','unspent'],['Взвешенная цель','score'],['Регионов с приростом','active']];
    host.append(table(['Показатель','Максимальный прирост / минимум затрат','Максимум взвешенной цели'],metrics.map(([l,k])=>[l,val(r.volume[k]),val(r.priority[k])])));
    const by=new Map(fields.map(v=>[v.r.key,v.r]));
    host.append(table(['Регион','Прирост А','Инвестиции А','Прирост Б','Инвестиции Б'],r.rows.map(x=>[by.get(x.key).region,val(x.volume),val(x.volumeCost),val(x.priority),val(x.priorityCost)])));
    latest={schema:1,year:Number(year.value),group:selected.id,result:r,observations:sample.rows,coverage:sample.coverage,source:selected.entry.data.source,source_sha256:selected.entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['placement-group','placement-year']);
   }catch(e){status.textContent=e.message}
  }
  group.onchange=()=>chooseYear();year.onchange=chooseSample;form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='territorial-placement.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('placement',exp,()=>latest,status);
  chooseYear(true);
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
