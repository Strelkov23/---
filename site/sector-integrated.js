/* One-product policy experiment: common physical and financial ledger. */
const SectorIntegrated=(()=>{
 const I=typeof module!=='undefined'?require('./sector-investment.js'):SectorInvestment;
 const C=typeof module!=='undefined'?require('./sector-credit.js'):SectorCredit;
 const within=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 const ranges={privateBudget:[0,50000],grant:[0,50000],tax:[0,100],loanShare:[0,100],rate:[0,100],term:[1,15],laborGrowth:[-20,30],productivityGrowth:[-20,30],materialGrowth:[-20,30],materialIntensityGrowth:[-20,30]};
 function assess(u,common,p){
  if(Object.entries(ranges).some(([k,[lo,hi]])=>!within(p[k],lo,hi))||!Number.isInteger(p.term)||!within(common.publicLimit,0,50000)||p.grant>common.publicLimit||!within(common.fixedCost,0,1e6)||!within(common.initialCash,0,1e6)||!within(common.dscrThreshold,0,10))throw Error('Проверьте параметры и бюджетный лимит.');
  const budget=p.privateBudget+p.grant,loan=p.privateBudget*p.loanShare/100;
  const physical=I.simulate(u,{...common,budget});
  const debt=C.assess(u,common,{budget,share:budget?100*loan/budget:0,rate:p.rate,term:p.term});
  let cash=common.initialCash;
  const totals={output:0,unmet:0,tax:0,grant:0,publicPV:0,producerPV:0,bankPV:0,resourcePV:0,cashGap:0,breaches:0,minDSCR:null};
  const rows=physical.rows.map((r,i)=>{
   const y=r.year,d=debt.rows[i],labor=100*((1+p.laborGrowth/100)*(1+p.productivityGrowth/100))**y,material=100*((1+p.materialGrowth/100)/(1+p.materialIntensityGrowth/100))**y;
   const ceilings={capacity:r.ceiling,demand:r.demand,labor,material},output=Math.min(...Object.values(ceilings));
   const binding=Object.keys(ceilings).filter(k=>Math.abs(ceilings[k]-output)<=1e-8*Math.max(1,output));
   const operating=output*(common.price-common.variableCost)-common.fixedCost,tax=Math.max(0,operating)*p.tax/100;
   const producer=operating-tax-p.privateBudget+d.loan-d.service,publicFlow=tax-p.grant,bank=d.service-d.loan,resource=operating-budget;
   const before=cash+producer,injection=Math.max(0,-before);cash=before+injection;
   const dscr=d.service>0?(operating-tax)/d.service:null,factor=(1+common.discount/100)**y,unmet=r.demand-output;
   const residual=producer+publicFlow+bank-resource;
   if(![output,operating,tax,producer,publicFlow,bank,resource,cash,unmet,labor,material].every(Number.isFinite)||Math.abs(residual)>1e-8*Math.max(1,Math.abs(resource),Math.abs(producer),Math.abs(bank))||output<0||unmet< -1e-8)throw Error('Не пройдена проверка согласованности потоков.');
   totals.output+=output;totals.unmet+=unmet;totals.tax+=tax;totals.grant+=p.grant;totals.cashGap+=injection;
   for(const [k,v] of [['publicPV',publicFlow],['producerPV',producer],['bankPV',bank],['resourcePV',resource]])totals[k]+=v/factor;
   if(dscr!==null){totals.minDSCR=totals.minDSCR===null?dscr:Math.min(totals.minDSCR,dscr);if(dscr<common.dscrThreshold)totals.breaches++;}
   return {year:y,capacity:r.capacity,commissioned:r.commissioned,ceilings,output,unmet,binding,operating,tax,grant:p.grant,loan:d.loan,interest:d.interest,principal:d.principal,service:d.service,debt:d.debt,producer,publicFlow,bank,resource,dscr,cash,injection,residual};
  });
  const debtPV=debt.endDebt/(1+common.discount/100)**common.years;
  return {rows,totals,endDebt:debt.endDebt,endCash:cash,pendingCapacity:physical.pending,producerAdjustedPV:totals.producerPV-debtPV,bankAdjustedPV:totals.bankPV+debtPV};
 }
 function compare(u,common,a,b){const A=assess(u,common,a),B=assess(u,common,b);return {A,B,difference:Object.fromEntries(['output','unmet','publicPV','producerPV','bankPV','resourcePV','cashGap'].map(k=>[k,B.totals[k]-A.totals[k]]))}}
 return {assess,compare,ranges};
})();
if(typeof module!=='undefined')module.exports=SectorIntegrated;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-integrated'))return;
 const form=$('sp-integrated-form'),year=$('sp-integrated-year'),product=$('sp-integrated-product'),host=$('sp-integrated-result'),status=$('sp-integrated-status'),exp=$('sp-integrated-export');
 const defs=[['years','Горизонт, лет',8],['lag','Лаг ввода, лет',2],['retirement','Выбытие, % в год',3],['demandGrowth','Рост спроса, % в год',4],['target','Предельная загрузка, %',90],['capitalCost','Стоимость единицы мощности',2],['price','Цена единицы выпуска',1],['variableCost','Переменные затраты на единицу',.6],['discount','Дисконтирование, %',10]];
 const shared=[['fixedCost','Постоянные затраты в год',10,0,1e6],['initialCash','Начальный денежный резерв',0,0,1e6],['dscrThreshold','Порог DSCR',1.2,0,10],['publicLimit','Лимит гранта в год',10,0,50000]];
 const variants=[['privateBudget','Частные вложения',5,5],['grant','Грант',0,5],['tax','Эффективный налог, %',20,15],['loanShare','Кредитная доля частных вложений, %',50,50],['rate','Ставка кредита, %',15,10],['term','Срок кредита, лет',5,5],['laborGrowth','Рост доступного труда, % в год',0,1],['productivityGrowth','Рост производительности, % в год',1,3],['materialGrowth','Рост доступных материалов, % в год',0,1],['materialIntensityGrowth','Изменение материалоёмкости, % в год',0,-2]];
 const fields={},vf=[{},{}];let latest=null;
 const val=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:3}):'—';
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(k,l,v,min,max){const e=node('input','');e.type='number';e.min=min;e.max=max;e.step=['years','lag','term'].includes(k)?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',l);return e}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'capital-data.json',root),data=entry.data;
  const years=[...new Set(data.capacity.map(r=>r.year))].sort((a,b)=>b-a);year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));restore(['sp-integrated-year']);
  function options(initial=false){const old=product.value,unique=new Map(data.capacity.filter(r=>r.year===Number(year.value)).map(r=>[r.code,r.title]));product.replaceChildren(...[...unique].sort((a,b)=>a[1].localeCompare(b[1],'ru')).map(([k,v])=>new Option(v,k)));if(unique.has(old))product.value=old;if(initial)restore(['sp-integrated-product']);}
  options(true);
  $('sp-integrated-fields').append(table(['Общие допущения','Значение'],[...defs.map(([k,l,v])=>[k,l,v,...SectorInvestment.ranges[k]]),...shared].map(([k,l,v,min,max])=>[l,fields[k]=field(k,l,v,min,max)])),table(['Политика','А','Б'],variants.map(([k,l,a,b])=>[l,vf[0][k]=field(k,l+' А',a,...SectorIntegrated.ranges[k]),vf[1][k]=field(k,l+' Б',b,...SectorIntegrated.ranges[k])])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const obs=SectorPotential.observation(data.capacity,product.value,Number(year.value));if(obs.state!=='ready')throw Error('Нет однозначной положительной загрузки.');
    const values=f=>Object.fromEntries(Object.entries(f).map(([k,e])=>[k,e.valueAsNumber])),common=values(fields),ps=vf.map(values),r=SectorIntegrated.compare(obs.row.utilization_pct,common,...ps);
    status.textContent=obs.row.title+' · '+year.value+' · загрузка '+val(obs.row.utilization_pct)+'%. '+data.verification;
    const metrics=[['output','Суммарный выпуск'],['unmet','Неудовлетворённый спрос'],['tax','Налоговые поступления'],['grant','Гранты'],['publicPV','Приведённый поток бюджета'],['producerPV','Приведённый поток производителя'],['bankPV','Приведённый поток кредитора'],['resourcePV','Совокупный поток без трансфертов'],['cashGap','Внешнее покрытие кассовых разрывов'],['minDSCR','Минимальный DSCR'],['breaches','Лет ниже порога DSCR']];
    host.append(table(['Показатель','А','Б'],[...metrics.map(([k,l])=>[l,val(r.A.totals[k]),val(r.B.totals[k])]),['Остаток долга',val(r.A.endDebt),val(r.B.endDebt)],['Поток производителя за вычетом приведённого долга',val(r.A.producerAdjustedPV),val(r.B.producerAdjustedPV)]]));
    const names={capacity:'мощности',demand:'спрос',labor:'труд',material:'материалы'};
    host.append(table(['Год','Выпуск А','Выпуск Б','Ограничения А','Ограничения Б','Долг А','Долг Б','Кассовый разрыв А','Кассовый разрыв Б'],r.A.rows.map((x,i)=>[x.year,val(x.output),val(r.B.rows[i].output),x.binding.map(k=>names[k]).join(', '),r.B.rows[i].binding.map(k=>names[k]).join(', '),val(x.debt),val(r.B.rows[i].debt),val(x.injection),val(r.B.rows[i].injection)])));
    latest={schema:1,base_output:100,common,assumptions:ps,observation:obs.row,result:r,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['sp-integrated-year','sp-integrated-product']);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};year.onchange=()=>{options();invalidate()};product.onchange=invalidate;
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-integrated.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('integrated',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
