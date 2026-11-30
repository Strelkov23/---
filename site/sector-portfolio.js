/* Exact discrete allocation of annual capital budgets for independent products. */
const SectorPortfolio=(()=>{
 const investment=typeof module!=='undefined'&&module.exports?require('./sector-investment.js'):SectorInvestment;
 const finite=Number.isFinite;
 function optimize(projects,common,budget,step,objective){
  if(!Array.isArray(projects)||projects.length<2||projects.length>6||new Set(projects.map(p=>p.code)).size!==projects.length||projects.some(p=>typeof p.code!=='string'||!p.code||!Number.isInteger(p.maxTokens)||p.maxTokens<0||p.maxTokens>100||!finite(p.weight)||p.weight<0||p.weight>10))throw Error('Нужны разные продукты и допустимые лимиты.');
  if(!Number.isInteger(budget)||budget<0||budget>100||!finite(step)||step<=0||step>1000||!['npv','weightedOutput'].includes(objective))throw Error('Некорректный бюджет или критерий.');
  const choices=projects.map(p=>Array.from({length:Math.min(budget,p.maxTokens)+1},(_,k)=>{
   const assumptions={...common,demandGrowth:p.demandGrowth,capitalCost:p.capitalCost,price:p.price,variableCost:p.variableCost,budget:k*step};
   const result=investment.assess(p.utilization,assumptions);
   const score=objective==='npv'?result.npv:p.weight*result.totalIncrementalOutput;
   if(!finite(score))throw Error('Некорректная оценка проекта.');
   return {tokens:k,score,result,assumptions};
  }));
  // dp[k] is the optimal score using exactly k budget tokens so far.
  let dp=Array(budget+1).fill(null);dp[0]={score:0,allocation:[]};
  for(const options of choices){
   const next=Array(budget+1).fill(null);
   for(let used=0;used<=budget;used++)if(dp[used])for(const c of options){
    const k=used+c.tokens;if(k>budget)break;
    const score=dp[used].score+c.score;
    if(next[k]===null||score>next[k].score)next[k]={score,allocation:[...dp[used].allocation,c.tokens]};
   }
   dp=next;
  }
  let best=dp[0];for(const d of dp)if(d&&d.score>best.score)best=d;
  // Transparent reference: allocate one token per product in input order until the ceiling.
  const equal=projects.map(()=>0);let remaining=budget;
  while(remaining>0){
   let changed=false;
   for(let i=0;i<projects.length&&remaining;i++)if(equal[i]<projects[i].maxTokens){equal[i]++;remaining--;changed=true}
   if(!changed)break;
  }
  function summarize(allocation){
   const rows=allocation.map((k,i)=>({code:projects[i].code,weight:projects[i].weight,...choices[i][k]}));
   const used=allocation.reduce((s,k)=>s+k,0);
   return {rows,used,unused:budget-used,annualInvestment:used*step,score:rows.reduce((s,r)=>s+r.score,0),npv:rows.reduce((s,r)=>s+r.result.npv,0)};
  }
  const optimized=summarize(best.allocation),reference=summarize(equal);
  if(optimized.used>budget||optimized.score+1e-8*Math.max(1,Math.abs(reference.score))<reference.score)throw Error('Не пройдена проверка распределения.');
  return {optimized,reference,objective,budget,step,scoreGain:optimized.score-reference.score,candidates:choices.map(a=>a.length)};
 }
 return {optimize};
})();
if(typeof module!=='undefined')module.exports=SectorPortfolio;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-portfolio'))return;
 const year=$('sp-portfolio-year'),form=$('sp-portfolio-form'),status=$('sp-portfolio-status'),host=$('sp-portfolio-result'),exp=$('sp-portfolio-export');
 const defs=[['years','Горизонт, лет',8,1,15],['lag','Лаг ввода, лет',2,1,5],['retirement','Выбытие, % в год',3,0,50],['target','Предельная загрузка, %',90,0,100],['discount','Дисконтирование, %',10,0,50],['budget','Годовой лимит, шагов',20,0,100],['step','Стоимость одного шага, ден. ед.',1,.01,1000]];
 const projectDefs=[['maxTokens','Лимит шагов',20,0,100],['demandGrowth','Рост спроса, %',4,-20,30],['capitalCost','Стоимость мощности',2,.01,1000],['price','Цена',1,0,1000],['variableCost','Переменные затраты',.6,0,1000],['weight','Вес приоритета',1,0,10]];
 const fields={},projects=Array.from({length:3},()=>({}));let latest=null;
 const val=v=>fmt(v);
 function table(headers,rows){const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();for(const x of headers){const th=node('th',x);th.scope='col';h.append(th)}for(const r of rows){const tr=body.insertRow();for(const x of r){const td=tr.insertCell();if(x instanceof Node)td.append(x);else td.textContent=x}}return t}
 function field(k,label,v,min,max){const e=node('input','');e.type='number';e.min=min;e.max=max;e.step=['years','lag','budget','maxTokens'].includes(k)?'1':'any';e.required=true;e.value=v;e.setAttribute('aria-label',label);return e}
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'capital-data.json',root),data=entry.data;
  const years=[...new Set(data.capacity.map(r=>r.year))].sort((a,b)=>b-a);year.replaceChildren(...years.map(y=>new Option(String(y),String(y))));restore(['sp-portfolio-year']);
  const objective=node('select','');objective.add(new Option('Максимум совокупного NPV','npv'));objective.add(new Option('Максимум взвешенного прироста нормированного выпуска','weightedOutput'));objective.setAttribute('aria-label','Критерий оптимизации');
  const globalRows=defs.map(([k,label,v,min,max])=>[label,fields[k]=field(k,label,v,min,max)]);globalRows.push(['Критерий',objective]);
  const globals=table(['Общие допущения','Значение'],globalRows);form.prepend(globals);
  projects.forEach((p,i)=>{p.product=node('select','');p.product.setAttribute('aria-label','Продукт '+(i+1));for(const [k,l,v,min,max] of projectDefs)p[k]=field(k,l+' · продукт '+(i+1),v,min,max)});
  globals.after(table(['Допущение','Продукт 1','Продукт 2','Продукт 3'],[['Продукт',...projects.map(p=>p.product)],...projectDefs.map(([k,label])=>[label,...projects.map(p=>p[k])])]));
  function options(){
   const rows=data.capacity.filter(r=>r.year===Number(year.value)),unique=new Map(rows.filter(r=>SectorPotential.observation(rows,r.code,r.year).state==='ready').map(r=>[r.code,r.title]));
   const sorted=[...unique].sort((a,b)=>a[1].localeCompare(b[1],'ru'));
   projects.forEach((p,i)=>{const old=p.product.value;p.product.replaceChildren(...sorted.map(([k,v])=>new Option(v,k)));p.product.value=unique.has(old)?old:sorted[i]?.[0]||''});
  }
  function invalidate(){latest=null;exp.disabled=true;host.replaceChildren();status.textContent='Предпосылки изменены. Рассчитайте распределение.'}
  function run(){
   invalidate();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры.');
    const ps=projects.map(p=>{const obs=SectorPotential.observation(data.capacity,p.product.value,Number(year.value));if(obs.state!=='ready')throw Error('Нет однозначной загрузки.');return {code:p.product.value,utilization:obs.row.utilization_pct,observation:obs.row,...Object.fromEntries(projectDefs.map(([k])=>[k,p[k].valueAsNumber]))}});
    const common=Object.fromEntries(defs.filter(([k])=>!['budget','step'].includes(k)).map(([k])=>[k,fields[k].valueAsNumber]));
    const r=SectorPortfolio.optimize(ps,common,fields.budget.valueAsNumber,fields.step.valueAsNumber,objective.value);
    status.textContent='Год базы '+year.value+' · '+data.verification;
    const criterion=objective.value==='npv'?'NPV, ден. ед.':'Взвешенные нормированные единицы за горизонт';
    host.append(table(['Итог','Оптимизация','Равномерное распределение'],[['Годовые вложения',val(r.optimized.annualInvestment),val(r.reference.annualInvestment)],['Неиспользованные шаги',val(r.optimized.unused),val(r.reference.unused)],['Критерий: '+criterion,val(r.optimized.score),val(r.reference.score)],['NPV, ден. ед.',val(r.optimized.npv),val(r.reference.npv)]]));
    host.append(table(['Продукт','Загрузка, %','Вложения в год (опт.)','Вложения в год (равн.)','Прирост нормированного выпуска (опт.)','NPV (опт.)'],ps.map((p,i)=>[p.observation.title,val(p.utilization),val(r.optimized.rows[i].assumptions.budget),val(r.reference.rows[i].assumptions.budget),val(r.optimized.rows[i].result.totalIncrementalOutput),val(r.optimized.rows[i].result.npv)])));
    latest={schema:1,base_output_per_product:100,common,projects:ps,result:r,verification:data.verification,source_sha256:entry.sha256,fingerprint:manifest.data_fingerprint};exp.disabled=false;save(['sp-portfolio-year']);
   }catch(e){status.textContent=e.message}
  }
  options();form.oninput=invalidate;form.onsubmit=e=>{e.preventDefault();run()};year.onchange=()=>{options();invalidate()};
  exp.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'})),a=node('a','');a.href=url;a.download='sector-portfolio.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)};
  SectorAIEvidence.attach('portfolio',exp,()=>latest,status);
  run();
 }catch(e){status.textContent='Оптимизация недоступна: '+e.message;exp.disabled=true}
});
