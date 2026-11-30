/* Budget-constrained comparison of capital grants and output subsidies.
   Transfers are not counted as net economic benefits. No behavioural response. */
const SectorPolicy=(()=>{
 const investment=typeof module!=='undefined'&&module.exports?require('./sector-investment.js'):SectorInvestment;
 const finite=x=>typeof x==='number'&&Number.isFinite(x);
 function assess(u,common,privateBudget,publicBudget,grantShare,rate){
  for(const [v,max] of [[privateBudget,50000],[publicBudget,50000],[grantShare,100],[rate,1000]])if(!finite(v)||v<0||v>max)throw Error('Недопустимый бюджет, доля или ставка.');
  const grant=publicBudget*grantShare/100,subsidyLimit=publicBudget-grant;
  const baseline=investment.simulate(u,{...common,budget:privateBudget});
  const scenario=investment.simulate(u,{...common,budget:privateBudget+grant});
  let publicCost=0,privateNPV=0,publicPV=0,resourceNPV=0,extraOutput=0,unused=0;
  const rows=scenario.rows.map((r,i)=>{
   const base=baseline.rows[i],extra=r.output-base.output;
   const subsidy=Math.min(subsidyLimit,rate*r.output),spent=grant+subsidy,remaining=publicBudget-spent;
   const operating=r.operating-base.operating;
   // Private investment is identical to the no-policy baseline; grants finance the additional capital.
   const privateFlow=operating+subsidy,resourceFlow=operating-grant;
   const factor=(1+common.discount/100)**r.year;
   if(spent>publicBudget+1e-8||remaining< -1e-8||Math.abs(privateFlow-spent-resourceFlow)>1e-8*Math.max(1,Math.abs(privateFlow),spent))throw Error('Budget identity failed');
   publicCost+=spent;unused+=remaining;privateNPV+=privateFlow/factor;publicPV+=spent/factor;resourceNPV+=resourceFlow/factor;extraOutput+=extra;
   return {year:r.year,baselineOutput:base.output,output:r.output,extraOutput:extra,commissioned:r.commissioned,capacity:r.capacity,shortfall:r.shortfall,grant,subsidy,spent,remaining,privateFlow,resourceFlow,discountFactor:factor};
  });
  return {rows,publicCost,publicPV,privateNPV,resourceNPV,extraOutput,unused,costPerExtra:extraOutput>1e-9?publicCost/extraOutput:null,pendingAdditionalCapacity:scenario.pending-baseline.pending};
 }
 function compare(u,common,privateBudget,publicBudget,a,b,rate){
  const A=assess(u,common,privateBudget,publicBudget,a,rate),B=assess(u,common,privateBudget,publicBudget,b,rate);
  return {A,B,difference:{output:B.extraOutput-A.extraOutput,publicCost:B.publicCost-A.publicCost,resourceNPV:B.resourceNPV-A.resourceNPV}};
 }
 return {assess,compare};
})();
if(typeof module!=='undefined')module.exports=SectorPolicy;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-policy'))return;
 const year=$('sp-policy-year'),product=$('sp-policy-product'),form=$('sp-policy-form'),status=$('sp-policy-status'),host=$('sp-policy-result'),exp=$('sp-policy-export');
 const defs=[['years','Горизонт, лет',8],['lag','Лаг ввода, лет',2],['retirement','Выбытие мощности, % в год',3],['demandGrowth','Рост спроса, % в год',4],['target','Предельная загрузка, %',90],['capitalCost','Стоимость единицы мощности',2],['price','Цена единицы выпуска',1],['variableCost','Переменные затраты на единицу',.6],['discount','Дисконтирование, %',10]];
 const extra=[['privateBudget','Частные вложения в год',5,0,50000],['publicBudget','Годовой лимит господдержки',10,0,50000],['grantA','Доля капитальных грантов А, %',100,0,100],['grantB','Доля капитальных грантов Б, %',50,0,100],['rate','Субсидия за единицу выпуска',.05,0,1000]];
 const fields={};let latest=null;
 const val=v=>v===null?'—':fmt(v);
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'capital-data.json',root),data=entry.data;
  const years=[...new Set(data.capacity.map(r=>r.year))].sort((a,b)=>b-a);
  year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));restore(['sp-policy-year']);
  function options(initial=false){const old=product.value,unique=new Map(data.capacity.filter(r=>r.year===Number(year.value)).map(r=>[r.code,r.title]));product.replaceChildren(...[...unique].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([k,v])=>new Option(v,k)));if(unique.has(old))product.value=old;if(initial)restore(['sp-policy-product']);}
  options(true);
  for(const [k,label,v,min,max] of [...defs.map(([k,l,v])=>[k,l,v,...SectorInvestment.ranges[k]]),...extra]){
   const e=node('input','');e.type='number';e.min=min;e.max=max;e.step=['years','lag'].includes(k)?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',label);fields[k]=e;
  }
  form.prepend(table(['Допущение','Значение'],[...defs,...extra].map(([k,label])=>[label,fields[k]])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    const obs=SectorPotential.observation(data.capacity,product.value,Number(year.value));if(obs.state!=='ready')throw Error('Нет однозначной положительной загрузки.');
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const common=Object.fromEntries(defs.map(([k])=>[k,fields[k].valueAsNumber])),p=Object.fromEntries(extra.map(([k])=>[k,fields[k].valueAsNumber]));
    const r=SectorPolicy.compare(obs.row.utilization_pct,common,p.privateBudget,p.publicBudget,p.grantA,p.grantB,p.rate);
    status.textContent=obs.row.title+' · база '+year.value+' · загрузка '+val(obs.row.utilization_pct)+'%. '+data.verification;
    const metrics=[['extraOutput','Дополнительный выпуск, ед.'],['publicCost','Расходы бюджета, ден. ед.'],['unused','Неизрасходованный лимит'],['publicPV','Приведённые расходы бюджета'],['privateNPV','Дополнительный NPV получателя'],['resourceNPV','NPV совокупного потока без трансфертов'],['costPerExtra','Расходы на дополнительную единицу выпуска'],['pendingAdditionalCapacity','Доп. мощность в ожидании ввода']];
    host.append(table(['Итог относительно частных вложений без поддержки','А','Б'],metrics.map(([k,l])=>[l,val(r.A[k]),val(r.B[k])])));
    host.append(table(['Год','Выпуск без поддержки','Выпуск А','Выпуск Б','Гранты А','Гранты Б','Субсидии А','Субсидии Б'],r.A.rows.map((x,i)=>[x.year,val(x.baselineOutput),val(x.output),val(r.B.rows[i].output),val(x.grant),val(r.B.rows[i].grant),val(x.subsidy),val(r.B.rows[i].subsidy)])));
    latest={schema:1,base_output:100,common,policy:p,observation:obs.row,verification:data.verification,result:r,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['sp-policy-year','sp-policy-product']);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};year.onchange=()=>{options();invalidate()};product.onchange=invalidate;
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-policy.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('policy',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель господдержки недоступна: '+e.message;exp.disabled=true}
});
