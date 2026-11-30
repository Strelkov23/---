/* Conditional effective-tax and capital-support experiment; not a tax return. */
const SectorFiscal=(()=>{
 const I=typeof module!=='undefined'&&module.exports?require('./sector-investment.js'):SectorInvestment;
 const within=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 function assess(u,common,policy){
  const {privateBudget,fixedCost,referenceRate,publicLimit}=common,{taxRate,grant}=policy;
  if(!within(privateBudget,0,50000)||!within(publicLimit,0,50000)||!within(fixedCost,0,1e6)||!within(referenceRate,0,100)||!within(taxRate,0,100)||!within(grant,0,publicLimit))throw Error('Проверьте налоговые и бюджетные допущения.');
  const base=I.simulate(u,{...common,budget:privateBudget}),scenario=I.simulate(u,{...common,budget:privateBudget+grant});
  const totals={output:0,extraOutput:0,receipts:0,grant:0,netBudget:0,budgetPV:0,producerPV:0,resourcePV:0,deltaBudgetPV:0,deltaProducerPV:0,deltaResourcePV:0};
  const rows=scenario.rows.map((r,i)=>{
   const a=base.rows[i],operating=r.operating-fixedCost,baseOperating=a.operating-fixedCost;
   // Effective levy on a positive operating surplus. No depreciation or loss carry-forward.
   const tax=Math.max(0,operating)*taxRate/100,baseTax=Math.max(0,baseOperating)*referenceRate/100;
   const producer=operating-tax-privateBudget,baseProducer=baseOperating-baseTax-privateBudget;
   const budget=tax-grant,baseBudget=baseTax,resource=operating-privateBudget-grant,baseResource=baseOperating-privateBudget;
   const deltaProducer=producer-baseProducer,deltaBudget=budget-baseBudget,deltaResource=resource-baseResource;
   const tolerance=1e-8*Math.max(1,Math.abs(operating),Math.abs(baseOperating),privateBudget,grant);
   if(Math.abs(producer+budget-resource)>tolerance||Math.abs(deltaProducer+deltaBudget-deltaResource)>tolerance)throw Error('Нарушена балансовая проверка.');
   const factor=(1+common.discount/100)**r.year;
   const row={year:r.year,output:r.output,baselineOutput:a.output,extraOutput:r.output-a.output,receipts:tax,baselineReceipts:baseTax,grant,netBudget:budget,producer,resource,deltaProducer,deltaBudget,deltaResource,discountFactor:factor};
   totals.output+=r.output;totals.extraOutput+=row.extraOutput;totals.receipts+=tax;totals.grant+=grant;totals.netBudget+=budget;
   for(const [k,v] of [['budgetPV',budget],['producerPV',producer],['resourcePV',resource],['deltaBudgetPV',deltaBudget],['deltaProducerPV',deltaProducer],['deltaResourcePV',deltaResource]])totals[k]+=v/factor;
   return row;
  });
  return {rows,totals,pendingCapacity:scenario.pending,additionalPendingCapacity:scenario.pending-base.pending};
 }
 function compare(u,common,a,b){return {A:assess(u,common,a),B:assess(u,common,b)}}
 return {assess,compare};
})();
if(typeof module!=='undefined')module.exports=SectorFiscal;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-fiscal'))return;
 const year=$('sp-fiscal-year'),product=$('sp-fiscal-product'),form=$('sp-fiscal-form'),status=$('sp-fiscal-status'),host=$('sp-fiscal-result'),exp=$('sp-fiscal-export');
 const defs=[['years','Горизонт, лет',8],['lag','Лаг ввода, лет',2],['retirement','Выбытие мощности, % в год',3],['demandGrowth','Рост спроса, % в год',4],['target','Предельная загрузка, %',90],['capitalCost','Стоимость единицы мощности',2],['price','Цена единицы выпуска',1],['variableCost','Переменные затраты на единицу',.6],['discount','Дисконтирование, %',10]];
 const shared=[['privateBudget','Частные вложения в год',5,0,50000],['fixedCost','Постоянные расходы в год',10,0,1000000],['referenceRate','Ставка сравнения, %',20,0,100],['publicLimit','Лимит капитальной поддержки в год',10,0,50000]];
 const variants=[['taxRateA','Эффективная ставка А, %',20,0,100],['taxRateB','Эффективная ставка Б, %',10,0,100],['grantA','Капитальная поддержка А',0,0,50000],['grantB','Капитальная поддержка Б',5,0,50000]];
 let latest=null;const fields={};
 const val=v=>v.toLocaleString('ru-RU',{maximumFractionDigits:3});
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'capital-data.json',root),data=entry.data;
  const years=[...new Set(data.capacity.map(r=>r.year))].sort((a,b)=>b-a);year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));restore(['sp-fiscal-year']);
  function options(initial=false){const old=product.value,unique=new Map(data.capacity.filter(r=>r.year===Number(year.value)).map(r=>[r.code,r.title]));product.replaceChildren(...[...unique].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([k,v])=>new Option(v,k)));if(unique.has(old))product.value=old;if(initial)restore(['sp-fiscal-product']);}
  options(true);
  for(const [k,label,v,min,max] of [...defs.map(([k,l,v])=>[k,l,v,...SectorInvestment.ranges[k]]),...shared,...variants]){
   const e=node('input','');e.type='number';e.min=min;e.max=max;e.step=['years','lag'].includes(k)?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',label);fields[k]=e;
  }
  form.prepend(table(['Допущение','Значение'],[...defs,...shared,...variants].map(([k,label])=>[label,fields[k]])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    const obs=SectorPotential.observation(data.capacity,product.value,Number(year.value));if(obs.state!=='ready')throw Error('Нет однозначной положительной загрузки.');
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const common=Object.fromEntries([...defs,...shared].map(([k])=>[k,fields[k].valueAsNumber])),policies=['A','B'].map(s=>({taxRate:fields['taxRate'+s].valueAsNumber,grant:fields['grant'+s].valueAsNumber}));
    const r=SectorFiscal.compare(obs.row.utilization_pct,common,...policies);
    status.textContent=obs.row.title+' · база '+year.value+' · загрузка '+val(obs.row.utilization_pct)+'%. '+data.verification;
    const metrics=[['extraOutput','Дополнительный выпуск, ед.'],['receipts','Налоговые поступления'],['grant','Капитальная поддержка'],['netBudget','Чистый бюджетный поток'],['deltaBudgetPV','Изменение приведённого бюджетного потока'],['deltaProducerPV','Изменение приведённого потока предприятия'],['deltaResourcePV','Изменение совокупного потока без трансфертов']];
    host.append(table(['Показатель (денежные — усл. ед.)','А','Б'],metrics.map(([k,l])=>[l,val(r.A.totals[k]),val(r.B.totals[k])])));
    host.append(table(['Год','Выпуск А','Выпуск Б','Налог А','Налог Б','Бюджет А','Бюджет Б','Поток предприятия А','Поток предприятия Б'],r.A.rows.map((x,i)=>[x.year,...[x.output,r.B.rows[i].output,x.receipts,r.B.rows[i].receipts,x.netBudget,r.B.rows[i].netBudget,x.producer,r.B.rows[i].producer].map(val)])));
    latest={schema:1,base_output:100,common,policies,observation:obs.row,verification:data.verification,result:r,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['sp-fiscal-year','sp-fiscal-product']);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};year.onchange=()=>{options();invalidate()};product.onchange=invalidate;
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-fiscal.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('fiscal',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
