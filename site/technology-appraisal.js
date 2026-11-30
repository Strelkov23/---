/* Direct cost appraisal at unchanged output, in 2021 valuation. */
const TechnologyAppraisal=(()=>{
 const P=typeof module!=='undefined'?require('./price-model.js'):PriceModel;
 const finite=Number.isFinite,within=(v,a,b)=>finite(v)&&v>=a&&v<=b;
 const ranges={years:[1,15],lag:[0,5],ramp:[1,5],discount:[0,50],scope:[0,100],laborShare:[0,100],domesticSaving:[-20,80],importSaving:[-20,80],productivity:[-20,200],laborRealization:[0,100],investment:[0,1e6],maintenance:[0,1e6]};
 function assess(m,i,p){
  P.matrix(m);
  const n=m.names.length;
  if(m.year!==2021||!m.compatible||!Number.isInteger(i)||i<0||i>=n||m.output.length!==n||m.output.some(v=>!finite(v)||v<=0)||m.imported.some(v=>v<0)||m.residual.some(v=>v< -1e-9))throw Error('Несопоставимая база.');
  if(Object.entries(ranges).some(([k,[lo,hi]])=>!within(p[k],lo,hi))||!['years','lag','ramp'].every(k=>Number.isInteger(p[k])))throw Error('Проверьте параметры.');
  const domestic=m.A.reduce((s,r)=>s+r[i],0),imported=m.imported[i],residual=Math.max(0,m.residual[i]);
  const output=m.output[i]/1000*p.scope/100,labor=residual*p.laborShare/100;
  const costs={domestic:output*domestic,imported:output*imported,labor:output*labor};
  const saving={domestic:costs.domestic*p.domesticSaving/100,imported:costs.imported*p.importSaving/100,
   labor:costs.labor*(1-1/(1+p.productivity/100))*p.laborRealization/100};
  const gross=Object.values(saving).reduce((a,b)=>a+b,0);
  let cumulative=-p.investment,discountedCumulative=cumulative;
  const rows=Array.from({length:p.years},(_,j)=>{
   const year=j+1,adoption=Math.max(0,Math.min(1,(year-p.lag)/p.ramp)),factor=(1+p.discount/100)**year;
   const annualGross=gross*adoption,maintenance=p.maintenance*adoption,cash=annualGross-maintenance,discounted=cash/factor;
   cumulative+=cash;discountedCumulative+=discounted;
   return {year,adoption,domestic:saving.domestic*adoption,imported:saving.imported*adoption,labor:saving.labor*adoption,gross:annualGross,maintenance,cash,discounted,cumulative,discountedCumulative};
  });
  const pv=rows.reduce((s,r)=>s+r.discounted,0),pay=key=>{
   if(p.investment===0)return null;
   const i=rows.findIndex((r,j)=>r[key]>=-1e-8&&rows.slice(j).every(x=>x[key]>=-1e-8));return i<0?null:rows[i].year;
  };
  return {group:i,output,costs,saving,gross,rows,npv:pv-p.investment,breakEvenInvestment:pv>=0?pv:null,payback:pay('cumulative'),discountedPayback:pay('discountedCumulative')};
 }
 function compare(m,i,a,b){
  const A=assess(m,i,a),B=assess(m,i,b);
  if(['years','discount','scope','laborShare'].some(k=>a[k]!==b[k]))throw Error('Для сравнения нужна одинаковая база.');
  return {A,B,difference:B.npv-A.npv};
 }
 return {assess,compare,ranges};
})();
if(typeof module!=='undefined')module.exports=TechnologyAppraisal;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('tech-appraisal'))return;
 const form=$('tech-appraisal-form'),group=$('tech-appraisal-group'),status=$('tech-appraisal-status'),host=$('tech-appraisal-result'),exp=$('tech-appraisal-export');
 const shared=[['years','Горизонт, лет',8],['discount','Дисконтирование, %',10],['scope','Доля базового выпуска проекта, %',1],['laborShare','Условная доля труда в остатке затрат, %',30]];
 const local=[['lag','Лаг внедрения, лет',1,2],['ramp','Период освоения, лет',2,3],['domesticSaving','Экономия отечественных затрат, %',5,10],['importSaving','Экономия импортных затрат, %',5,10],['productivity','Рост производительности, %',5,15],['laborRealization','Доля реализуемой экономии труда, %',50,50],['investment','Первоначальные вложения, млрд ₽',1,3],['maintenance','Ежегодные дополнительные затраты, млрд ₽',.1,.2]];
 const fields={},variants=[{},{}];let latest=null;
 const fmtValue=v=>v===null?'—':v.toLocaleString('ru-RU',{maximumFractionDigits:4});
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(k,label,v){const e=node('input','');e.type='number';[e.min,e.max]=TechnologyAppraisal.ranges[k];e.step=['years','lag','ramp'].includes(k)?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',label);return e}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'price-data.json',root),m=entry.data;
  group.replaceChildren(...m.names.map((n,i)=>new Option(n,String(i))));restore(['tech-appraisal-group']);
  const commonTable=table(['Общая база','Значение'],shared.map(([k,l,v])=>[l,fields[k]=field(k,l,v)]));form.prepend(commonTable);
  commonTable.after(table(['Допущение','А','Б'],local.map(([k,l,a,b])=>[l,variants[0][k]=field(k,l+' А',a),variants[1][k]=field(k,l+' Б',b)])));
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте варианты.'}
  function run(){
   invalidate();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const values=f=>Object.fromEntries(Object.entries(f).map(([k,e])=>[k,e.valueAsNumber])),common=values(fields),ps=variants.map(f=>({...common,...values(f)})),i=Number(group.value);
    const r=TechnologyAppraisal.compare(m,i,...ps);
    status.textContent=m.names[i]+' · выпуск проекта '+fmtValue(r.A.output)+' млрд ₽ в оценке 2021 года. Доля затрат на труд задана пользователем.';
    const metrics=[['Экономия отечественных затрат при полном освоении',x=>x.saving.domestic],['Экономия импорта',x=>x.saving.imported],['Реализуемая экономия труда',x=>x.saving.labor],['NPV',x=>x.npv],['Предельные начальные вложения для NPV ≥ 0',x=>x.breakEvenInvestment],['Простой срок окупаемости, лет',x=>x.payback],['Дисконтированный срок, лет',x=>x.discountedPayback]];
    host.append(table(['Показатель (денежные — млрд ₽)','А','Б'],metrics.map(([l,f])=>[l,fmtValue(f(r.A)),fmtValue(f(r.B))])));
    host.append(node('p','Разность NPV Б − А: '+fmtValue(r.difference)+' млрд ₽. «—» означает отсутствие допустимого значения или окупаемости в горизонте.'));
    host.append(table(['Год','Освоение А, %','Освоение Б, %','Чистая экономия А','Чистая экономия Б','Накопленный диск. поток А','Накопленный диск. поток Б'],r.A.rows.map((x,j)=>[x.year,...[x.adoption*100,r.B.rows[j].adoption*100,x.cash,r.B.rows[j].cash,x.discountedCumulative,r.B.rows[j].discountedCumulative].map(fmtValue)])));
    latest={schema:1,year:2021,group:m.names[i],assumptions:ps,result:r,source:m.source,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['tech-appraisal-group']);
   }catch(e){status.textContent=e.message}
  }
  form.oninput=invalidate;group.onchange=invalidate;form.onsubmit=e=>{e.preventDefault();run()};
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='technology-appraisal.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('technology',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Модель недоступна: '+e.message;exp.disabled=true}
});
