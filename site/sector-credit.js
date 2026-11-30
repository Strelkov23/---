/* Fixed-rate loan cohorts and cash-flow stress, not a forecast of monetary transmission. */
const SectorCredit=(()=>{
 const I=typeof module!=='undefined'&&module.exports?require('./sector-investment.js'):SectorInvestment;
 const within=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 function assess(u,common,p){
  if(!within(p.budget,0,100000)||!within(p.share,0,100)||!within(p.rate,0,100)||!Number.isInteger(p.term)||!within(p.term,1,15)||!within(common.fixedCost,0,1e6)||!within(common.initialCash,0,1e6)||!within(common.dscrThreshold,0,10))throw Error('Проверьте параметры кредита.');
  const scenario=I.simulate(u,{...common,budget:p.budget}),baseline=I.simulate(u,{...common,budget:0});
  let debt=0,cash=common.initialCash,cohorts=[],pv=0,gap=0,interestTotal=0,principalTotal=0,borrowTotal=0,minDSCR=null,breaches=0,extraOutput=0;
  const rows=scenario.rows.map((r,i)=>{
   const opening=debt,interest=opening*p.rate/100;
   let principal=0;
   for(const c of cohorts){const repayment=c.remainingYears===1?c.balance:c.original/p.term;principal+=repayment;c.balance-=repayment;c.remainingYears--;}
   cohorts=cohorts.filter(c=>c.remainingYears>0);
   const loan=r.investment*p.share/100;
   if(loan>0)cohorts.push({original:loan,balance:loan,remainingYears:p.term});
   debt=cohorts.reduce((s,c)=>s+c.balance,0);
   const service=principal+interest,operating=r.operating-common.fixedCost,dscr=service>0?operating/service:null;
   const equityInvestment=r.investment-loan,flow=operating-service-equityInvestment;
   const before=cash+flow,injection=Math.max(0,-before);cash=before+injection;
   const factor=(1+common.discount/100)**r.year;
   if(Math.abs(debt-(opening-principal+loan))>1e-8*Math.max(1,debt,opening,loan)||debt<0||!Number.isFinite(cash)||cash< -1e-8)throw Error('Не пройдена проверка долгового баланса.');
   pv+=flow/factor;gap+=injection;interestTotal+=interest;principalTotal+=principal;borrowTotal+=loan;extraOutput+=r.output-baseline.rows[i].output;
   if(dscr!==null){minDSCR=minDSCR===null?dscr:Math.min(minDSCR,dscr);if(dscr<common.dscrThreshold)breaches++;}
   return {year:r.year,output:r.output,extraOutput:r.output-baseline.rows[i].output,investment:r.investment,openingDebt:opening,loan,interest,principal,service,debt,operating,dscr,equityInvestment,flow,cash,injection};
  });
  const horizonFactor=(1+common.discount/100)**common.years;
  return {rows,extraOutput,interestTotal,principalTotal,borrowTotal,endDebt:debt,endCash:cash,cashGap:gap,minDSCR,breaches,pv,liabilityAdjustedPV:pv-debt/horizonFactor};
 }
 function compare(u,common,a,b){return {A:assess(u,common,a),B:assess(u,common,b)}}
 return {assess,compare};
})();
if(typeof module!=='undefined')module.exports=SectorCredit;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-credit'))return;
 const year=$('sp-credit-year'),product=$('sp-credit-product'),form=$('sp-credit-form'),status=$('sp-credit-status'),host=$('sp-credit-result'),exp=$('sp-credit-export');
 const defs=[['years','Горизонт, лет',8],['lag','Лаг ввода мощностей, лет',2],['retirement','Выбытие, % в год',3],['demandGrowth','Рост спроса, % в год',4],['target','Предельная загрузка, %',90],['capitalCost','Стоимость единицы мощности',2],['price','Цена единицы выпуска',1],['variableCost','Переменные затраты на единицу',.6],['discount','Дисконтирование, %',10]];
 const shared=[['fixedCost','Постоянные затраты в год',10,0,1e6],['initialCash','Начальный денежный резерв',0,0,1e6],['dscrThreshold','Порог покрытия долга (DSCR)',1.2,0,10]];
 const variants=[['budget','Годовые инвестиции',10,10,0,100000],['share','Доля кредита, %',50,50,0,100],['rate','Фиксированная ставка, %',10,20,0,100],['term','Срок каждого кредита, лет',5,5,1,15]];
 const fields={},vf=[{},{}];let latest=null;
 const val=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:3}):'—';
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(k,label,v,min,max){const e=node('input','');e.type='number';e.min=min;e.max=max;e.step=['years','lag','term'].includes(k)?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',label);return e}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'capital-data.json',root),data=entry.data;
  const years=[...new Set(data.capacity.map(r=>r.year))].sort((a,b)=>b-a);year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));restore(['sp-credit-year']);
  function options(initial=false){const old=product.value,unique=new Map(data.capacity.filter(r=>r.year===Number(year.value)).map(r=>[r.code,r.title]));product.replaceChildren(...[...unique].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([k,v])=>new Option(v,k)));if(unique.has(old))product.value=old;if(initial)restore(['sp-credit-product']);}
  options(true);
  const a=table(['Общие допущения','Значение'],[...defs.map(([k,l,v])=>[k,l,v,...SectorInvestment.ranges[k]]),...shared].map(([k,l,v,min,max])=>[l,fields[k]=field(k,l,v,min,max)]));form.prepend(a);
  a.after(table(['Финансирование','А','Б'],variants.map(([k,l,x,y,min,max])=>[l,vf[0][k]=field(k,l+' А',x,min,max),vf[1][k]=field(k,l+' Б',y,min,max)])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    const obs=SectorPotential.observation(data.capacity,product.value,Number(year.value));if(obs.state!=='ready')throw Error('Нет однозначной положительной загрузки.');
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const values=f=>Object.fromEntries(Object.entries(f).map(([k,e])=>[k,e.valueAsNumber])),common=values(fields),policies=vf.map(values),r=SectorCredit.compare(obs.row.utilization_pct,common,...policies);
    status.textContent=obs.row.title+' · база '+year.value+' · загрузка '+val(obs.row.utilization_pct)+'%. '+data.verification;
    const metrics=[['extraOutput','Дополнительный выпуск, ед.'],['borrowTotal','Получено кредитов'],['interestTotal','Выплачено процентов'],['principalTotal','Погашено основного долга'],['endDebt','Остаток долга'],['minDSCR','Минимальный DSCR'],['breaches','Лет ниже заданного DSCR'],['cashGap','Внешнее покрытие кассовых разрывов'],['endCash','Денежный резерв на конец'],['pv','Приведённый поток после обслуживания долга'],['liabilityAdjustedPV','Поток за вычетом приведённого остатка долга']];
    host.append(table(['Показатель (денежные — усл. ед.)','А','Б'],metrics.map(([k,l])=>[l,val(r.A[k]),val(r.B[k])])));
    host.append(table(['Год','Выпуск А','Выпуск Б','Долг А','Долг Б','DSCR А','DSCR Б','Кассовый разрыв А','Кассовый разрыв Б'],r.A.rows.map((x,i)=>[x.year,...[x.output,r.B.rows[i].output,x.debt,r.B.rows[i].debt,x.dscr,r.B.rows[i].dscr,x.injection,r.B.rows[i].injection].map(val)])));
    latest={schema:1,base_output:100,common,policies,observation:obs.row,verification:data.verification,result:r,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['sp-credit-year','sp-credit-product']);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};year.onchange=()=>{options();invalidate()};product.onchange=invalidate;
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-credit.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('credit',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
