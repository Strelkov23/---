/* Single-product investment appraisal in normalized physical and constant monetary units. */
const SectorInvestment=(()=>{
 const finite=x=>typeof x==='number'&&Number.isFinite(x);
 const ranges={years:[1,15],lag:[1,5],retirement:[0,50],demandGrowth:[-20,30],target:[0,100],capitalCost:[.01,1000],price:[0,1000],variableCost:[0,1000],discount:[0,50],budget:[0,100000]};
 function validate(u,p){
  if(!finite(u)||u<=0||u>100)throw Error('Нет допустимой базовой загрузки.');
  for(const [k,[a,b]] of Object.entries(ranges))if(!finite(p[k])||p[k]<a||p[k]>b)throw Error('Проверьте параметр '+k);
  if(!Number.isInteger(p.years)||!Number.isInteger(p.lag))throw Error('Горизонт и лаг должны быть целыми.');
 }
 function simulate(u,p){
  validate(u,p);
  let capacity=10000/u;const pipeline=new Map(),rows=[];
  for(let t=1;t<=p.years;t++){
   const opening=capacity,retired=opening*p.retirement/100,commissioned=pipeline.get(t)||0;
   pipeline.delete(t);capacity=opening-retired+commissioned;
   const demand=100*(1+p.demandGrowth/100)**t,ceiling=capacity*p.target/100,output=Math.min(demand,ceiling);
   // Year-end investment is commissioned at the start of year t+lag.
   const investment=p.budget,newCapacity=investment/p.capitalCost;
   pipeline.set(t+p.lag,(pipeline.get(t+p.lag)||0)+newCapacity);
   rows.push({year:t,opening,retired,commissioned,capacity,demand,ceiling,output,shortfall:demand-output,investment,newCapacity,operating:output*(p.price-p.variableCost)});
  }
  return {rows,pending:[...pipeline.values()].reduce((a,b)=>a+b,0)};
 }
 function assess(u,p){
  const scenario=simulate(u,p),base=simulate(u,{...p,budget:0});
  let npv=0,cumulative=0,discountedCumulative=0,payback=null,discountedPayback=null;
  const rows=scenario.rows.map((r,i)=>{
   const baseline=base.rows[i],incrementalOutput=r.output-baseline.output,incrementalOperating=r.operating-baseline.operating;
   const cash=incrementalOperating-r.investment,discounted=cash/(1+p.discount/100)**r.year;
   cumulative+=cash;discountedCumulative+=discounted;npv+=discounted;
   return {...r,baselineOutput:baseline.output,incrementalOutput,incrementalOperating,cash,discounted,cumulative,discountedCumulative};
  });
  // First year after which cumulative cash remains nonnegative through the horizon.
  // A zero-investment option has no payback period.
  if(p.budget>0){
   const first=key=>rows.findIndex((r,i)=>r[key]>=-1e-8&&rows.slice(i).every(x=>x[key]>=-1e-8));
   const a=first('cumulative'),b=first('discountedCumulative');
   payback=a<0?null:rows[a].year;discountedPayback=b<0?null:rows[b].year;
  }
  return {rows,npv,payback,discountedPayback,totalInvestment:rows.reduce((s,r)=>s+r.investment,0),totalIncrementalOutput:rows.reduce((s,r)=>s+r.incrementalOutput,0),pendingCapacity:scenario.pending};
 }
 function compare(u,common,a,b){
  const A=assess(u,{...common,budget:a}),B=assess(u,{...common,budget:b});
  return {A,B,npvDifference:B.npv-A.npv};
 }
 return {simulate,assess,compare,ranges};
})();
if(typeof module!=='undefined')module.exports=SectorInvestment;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-investment'))return;
 const year=$('sp-investment-year'),product=$('sp-investment-product'),form=$('sp-investment-form'),status=$('sp-investment-status'),host=$('sp-investment-result'),exp=$('sp-investment-export');
 const defs=[['years','Горизонт, лет',8],['lag','Лаг ввода, лет',2],['retirement','Выбытие мощности, % в год',3],['demandGrowth','Рост спроса, % в год',4],['target','Предельная загрузка, %',90],['capitalCost','Стоимость единицы мощности, ден. ед.',2],['price','Цена единицы выпуска, ден. ед.',1],['variableCost','Переменные затраты на единицу, ден. ед.',.6],['discount','Ставка дисконтирования, %',10]];
 const fields={};let latest=null;
 const val=v=>v===null?'—':fmt(v);
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'capital-data.json',root),data=entry.data;
  const years=[...new Set(data.capacity.map(r=>r.year))].sort((a,b)=>b-a);
  year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));restore(['sp-investment-year']);
  function options(initial=false){
   const old=product.value,unique=new Map(data.capacity.filter(r=>r.year===Number(year.value)).map(r=>[r.code,r.title]));
   product.replaceChildren(...[...unique].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([k,v])=>new Option(v,k)));
   if(unique.has(old))product.value=old;if(initial)restore(['sp-investment-product']);
  }
  options(true);
  for(const [k,label,v] of [...defs,['budgetA','Годовые вложения А, ден. ед.',5],['budgetB','Годовые вложения Б, ден. ед.',15]]){
   const e=node('input','');e.type='number';const [min,max]=SectorInvestment.ranges[k.startsWith('budget')?'budget':k];e.min=min;e.max=max;e.step=['years','lag'].includes(k)?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',label);fields[k]=e;
  }
  form.prepend(table(['Допущение','Значение'],[...defs.map(([k,label])=>[label,fields[k]]),['Годовые вложения А, ден. ед.',fields.budgetA],['Годовые вложения Б, ден. ед.',fields.budgetB]]));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    const obs=SectorPotential.observation(data.capacity,product.value,Number(year.value));
    if(obs.state!=='ready')throw Error('Нет однозначной положительной загрузки.');
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const common=Object.fromEntries(defs.map(([k])=>[k,fields[k].valueAsNumber])),a=fields.budgetA.valueAsNumber,b=fields.budgetB.valueAsNumber;
    const r=SectorInvestment.compare(obs.row.utilization_pct,common,a,b);
    status.textContent=obs.row.title+' · база '+year.value+' · загрузка '+val(obs.row.utilization_pct)+'%. '+data.verification;
    const pay=v=>v===null?'Не достигнут / не применим':String(v);
    host.append(table(['Итог относительно варианта без инвестиций','А','Б'],[
     ['Инвестиции, ден. ед.',val(r.A.totalInvestment),val(r.B.totalInvestment)],['Дополнительный выпуск, ед.',val(r.A.totalIncrementalOutput),val(r.B.totalIncrementalOutput)],['NPV, ден. ед.',val(r.A.npv),val(r.B.npv)],['Устойчивый простой срок окупаемости, лет',pay(r.A.payback),pay(r.B.payback)],['Дисконтированный срок, лет',pay(r.A.discountedPayback),pay(r.B.discountedPayback)],['Мощность в ожидании ввода к концу горизонта',val(r.A.pendingCapacity),val(r.B.pendingCapacity)]]));
    host.append(node('p','Разность NPV Б − А: '+val(r.npvDifference)+' ден. ед. Нулевой вариант имеет те же допущения, кроме вложений.'));
    host.append(table(['Год','Выпуск без инвестиций','Выпуск А','Выпуск Б','Ввод А','Ввод Б','Диск. поток А','Диск. поток Б'],r.A.rows.map((x,i)=>[x.year,val(x.baselineOutput),val(x.output),val(r.B.rows[i].output),val(x.commissioned),val(r.B.rows[i].commissioned),val(x.discounted),val(r.B.rows[i].discounted)])));
    latest={schema:1,base_output:100,common,budgets:[a,b],observation:obs.row,verification:data.verification,result:r,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['sp-investment-year','sp-investment-product']);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};year.onchange=()=>{options();invalidate()};product.onchange=invalidate;
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-investment.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('investment',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Инвестиционная модель недоступна: '+e.message;exp.disabled=true}
});
