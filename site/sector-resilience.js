/* Conditional supply stress in the 2021 fixed-price domestic input-output system. */
const SectorResilience=(()=>{
 const P=typeof module!=='undefined'?require('./price-model.js'):PriceModel;
 const R=typeof module!=='undefined'?require('./resource-plan.js'):ResourcePlan;
 const sum=a=>a.reduce((s,v)=>s+v,0),dot=(a,b)=>sum(a.map((v,i)=>v*b[i])),finite=Number.isFinite;
 function solve(m,p){
  P.matrix(m);
  const n=m.names.length;
  if(m.year!==2021||!m.compatible||n>40||new Set(m.names).size!==n||m.output.length!==n||m.output.some(v=>!finite(v)||v<=0)||m.demand.some(v=>v<0)||sum(m.demand)<=0||m.imported.some(v=>v<0)||m.residual.some(v=>v< -1e-9))throw Error('Несопоставимая база.');
  const valid=(v,lo,hi)=>Array.isArray(v)&&v.length===n&&v.every(x=>finite(x)&&x>=lo&&x<=hi);
  if(!valid(p.retained,0,100)||!valid(p.capacity,0,200)||!valid(p.weight,0,10)||!p.weight.some(v=>v>0)||!Array.isArray(p.routes)||p.routes.length>n)throw Error('Некорректные параметры.');
  const A=m.A.map(r=>[...r]),q=[...m.imported],seen=new Set();
  for(const r of p.routes){
   if(![r.buyer,r.supplier].every(i=>Number.isInteger(i)&&i>=0&&i<n)||seen.has(r.buyer)||!finite(r.share)||r.share<0||r.share>100||!finite(r.costRatio)||r.costRatio<.1||r.costRatio>3)throw Error('Недопустимый маршрут замещения.');
   seen.add(r.buyer);const v=q[r.buyer]*r.share/100;q[r.buyer]-=v;A[r.supplier][r.buyer]+=v*r.costRatio;
  }
  const M=A.map((row,i)=>row.map((v,j)=>(i===j?1:0)-v));
  if(P.linear(M,Array(n).fill(1)).some(v=>v<=0))throw Error('Непродуктивная технология.');
  const cols=Array.from({length:n},(_,j)=>P.linear(M,Array.from({length:n},(_,i)=>Number(i===j))));
  if(cols.some(r=>r.some(v=>v< -1e-9)))throw Error('Некорректная обратная матрица.');
  const L=Array.from({length:n},(_,i)=>cols.map(c=>Math.max(0,c[i])));
  const target=m.demand.map(v=>v/1000),full=L.map(r=>dot(r,target));
  // Absolute import limits are based on observed 2021 output and ORIGINAL coefficients.
  const importCap=m.output.map((v,i)=>v/1000*m.imported[i]*p.retained[i]/100),cap=m.output.map((v,i)=>v/1000*p.capacity[i]/100);
  const bounds=[...cap,...importCap,...target];
  const constraints=[...L,...L.map((r,i)=>r.map(v=>v*q[i])),...Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>Number(i===j)))];
  const scale=Math.max(1,...target),factors=constraints.map((r,i)=>Math.max(1,bounds[i],...r.map(v=>v*scale)));
  const cscale=Math.max(1,scale*Math.max(...p.weight));
  const lp=R.solve(constraints.map((r,i)=>r.map(v=>v*scale/factors[i])),bounds.map((v,i)=>v/factors[i]),p.weight.map(v=>v*scale/cscale),{fast:true});
  const alpha=Math.min(1,...full.map((v,i)=>v>0?cap[i]/v:1),...full.map((v,i)=>v*q[i]>0?importCap[i]/(v*q[i]):1));
  function report(demand){
   const output=L.map(r=>dot(r,demand)),imports=output.map((v,i)=>v*q[i]),score=dot(demand,p.weight);
   const residual=Math.max(...output.map((v,i)=>Math.abs(v-dot(A[i],output)-demand[i])));
   if(residual>1e-7*Math.max(1,...output)||output.some((v,i)=>v>cap[i]+1e-6*Math.max(1,cap[i])||imports[i]>importCap[i]+1e-6*Math.max(1,importCap[i])||demand[i]>target[i]+1e-6*Math.max(1,target[i])||demand[i]< -1e-8))throw Error('Не пройдена проверка ресурсного баланса.');
   return {demand,output,imports,score,totalDemand:sum(demand),coverage:100*sum(demand)/sum(target),residual};
  }
  const optimized=report(lp.x.map(v=>v*scale)),proportional=report(target.map(v=>v*alpha));
  if(optimized.score+1e-6*Math.max(1,proportional.score)<proportional.score)throw Error('Ошибка оптимизации.');
  return {optimized,proportional,alpha,target,cap,importCap,full,coefficients:A,importCoefficients:q,dualGap:lp.gap*cscale,rows:m.names.map((name,i)=>({name,target:target[i],capacity:cap[i],importCap:importCap[i],demand:optimized.demand[i],output:optimized.output[i],imports:optimized.imports[i],coverage:target[i]>0?100*optimized.demand[i]/target[i]:null,importSlack:Math.max(0,importCap[i]-optimized.imports[i]),capacitySlack:Math.max(0,cap[i]-optimized.output[i])}))};
 }
 function compare(m,p){return {base:solve(m,{...p,routes:[]}),changed:solve(m,p)}}
 return {solve,compare};
})();
if(typeof module!=='undefined')module.exports=SectorResilience;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-resilience'))return;
 const form=$('sp-resilience-form'),host=$('sp-resilience-result'),status=$('sp-resilience-status'),exp=$('sp-resilience-export');
 let latest=null;
 const val=v=>v===null?'—':fmt(v);
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(label,v,min,max){const e=node('input','');e.type='number';e.min=min;e.max=max;e.step='any';e.value=v;e.required=true;e.setAttribute('aria-label',label);return e}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'price-data.json',root),m=entry.data;
  const retained=m.names.map(n=>field('Доступный импорт: '+n,70,0,100)),capacity=m.names.map(n=>field('Предел мощности: '+n,110,0,200)),weight=m.names.map(n=>field('Приоритет: '+n,1,0,10));
  const buyer=$('sp-resilience-buyer'),supplier=$('sp-resilience-supplier'),share=$('sp-resilience-share'),ratio=$('sp-resilience-ratio');
  for(const e of [buyer,supplier])e.replaceChildren(...m.names.map((n,i)=>new Option(n,String(i))));
  $('sp-resilience-fields').append(table(['Группа ОКПД2','Доступный импорт, % базы','Предел выпуска, % базы','Вес конечного спроса'],m.names.map((n,i)=>[n,retained[i],capacity[i],weight[i]])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const p={retained:retained.map(e=>e.valueAsNumber),capacity:capacity.map(e=>e.valueAsNumber),weight:weight.map(e=>e.valueAsNumber),routes:[{buyer:Number(buyer.value),supplier:Number(supplier.value),share:share.valueAsNumber,costRatio:ratio.valueAsNumber}]};
    const r=SectorResilience.compare(m,p),a=r.base,b=r.changed;
    status.textContent='Баланс 2021 · '+m.names.length+' групп · единицы: млрд руб. в оценке базы.';
    host.append(table(['Показатель','Без замещения','С замещением'],[['Покрытие спроса пропорционально, %',val(a.proportional.coverage),val(b.proportional.coverage)],['Покрытие спроса по приоритетам, %',val(a.optimized.coverage),val(b.optimized.coverage)],['Взвешенная цель',val(a.optimized.score),val(b.optimized.score)],['Конечный спрос, млрд ₽',val(a.optimized.totalDemand),val(b.optimized.totalDemand)]]));
    host.append(table(['Группа','Спрос цели','Спрос без замещения','Спрос с замещением','Покрытие с замещением, %','Импорт с замещением','Остаток лимита импорта','Остаток лимита выпуска'],b.rows.map((x,i)=>[x.name,val(x.target),val(a.rows[i].demand),val(x.demand),val(x.coverage),val(x.imports),val(x.importSlack),val(x.capacitySlack)])));
    latest={schema:1,year:2021,assumptions:p,result:r,source:m.source,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-resilience.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('resilience',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
