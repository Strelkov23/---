/* Independent 19-group domestic Leontief model, fixed 2021 technology. */
const AggregateLeontief=(()=>{
 const sum=a=>a.reduce((s,v)=>s+v,0),finite=Number.isFinite;
 const mul=(A,x)=>A.map(r=>sum(r.map((v,j)=>v*x[j])));
 const norm=x=>Math.max(0,...x.map(Math.abs));
 function prepare(m){
  const n=m.names?.length;
  if(!Number.isInteger(n)||n<1||n>150||new Set(m.names).size!==n||![m.output,m.demand].every(v=>Array.isArray(v)&&v.length===n&&v.every(finite))||m.output.some(v=>v<=0)||!Array.isArray(m.flows)||m.flows.length!==n||m.flows.some(r=>!Array.isArray(r)||r.length!==n||!r.every(finite)))throw Error("Некорректный баланс");
  const A=m.flows.map(r=>r.map((v,j)=>v/m.output[j])),abs=A.map(r=>r.map(Math.abs));
  // A positive weight vector with |A|w < w certifies convergence, even for signed flows.
  let w=Array(n).fill(1),bound=null;
  for(let i=0;i<256;i++){
   const next=mul(abs,w),q=Math.max(...next.map((v,j)=>v/w[j]));
   if(finite(q)&&q<1-1e-10){bound=q;break;}
   if(!next.every(finite)||norm(next)>1e100)break;
   w=next.map(v=>1+v);
  }
  if(bound===null)throw Error("Не подтверждена сходимость абсолютных межотраслевых эффектов");
  const B=A.map((r,i)=>r.map((v,j)=>(i===j?1:0)-v));
  const baseline=mul(B,m.output).map((v,i)=>v-m.demand[i]);
  return {A,B,bound,baseline,signed:A.some(r=>r.some(v=>v<0)),names:[...m.names]};
 }
 // Eliminate the coefficient matrix once for all right-hand sides.
 function solveMany(B,ys){
  const n=B.length,k=ys.length;
  if(!n||!k||B.some(r=>r.length!==n||!r.every(finite))||ys.some(y=>y.length!==n||!y.every(finite)))throw Error("Некорректная система");
  const t=B.map((r,i)=>[...r,...ys.map(y=>y[i])]);
  for(let j=0;j<n;j++){
   let pivot=j;for(let i=j+1;i<n;i++)if(Math.abs(t[i][j])>Math.abs(t[pivot][j]))pivot=i;
   if(!finite(t[pivot][j])||Math.abs(t[pivot][j])<1e-12)throw Error("Вырожденная система");
   [t[pivot],t[j]]=[t[j],t[pivot]];
   const p=t[j][j];for(let z=j;z<n+k;z++)t[j][z]/=p;
   for(let i=0;i<n;i++)if(i!==j){const q=t[i][j];for(let z=j;z<n+k;z++)t[i][z]-=q*t[j][z];}
  }
  return ys.map((y,j)=>{
   const x=t.map(r=>r[n+j]),residual=norm(mul(B,x).map((v,i)=>v-y[i]));
   if(!x.every(finite)||!finite(residual)||residual>1e-8*Math.max(1,norm(y),norm(x)))throw Error("Расчёт не прошёл контроль невязки");
   return {x,residual};
  });
 }
 function solve(B,y){return solveMany(B,[y])[0];}
 function scenario(m,group,amount){
  const d=prepare(m),n=d.names.length;
  if(!Number.isInteger(group)||group<0||group>=n||!finite(amount)||amount<0||amount>1e7)throw Error("Некорректный сценарий");
  const y=Array(n).fill(0);y[group]=amount;
  const r=solve(d.B,y),rounds=[[...y]];
  for(let k=1;k<=5;k++)rounds.push(mul(d.A,rounds[k-1]));
  const tail=r.x.map((v,i)=>v-sum(rounds.map(a=>a[i])));
  const detailed=Array.isArray(m.effects)&&m.effects.length===n&&m.effects.every(a=>Array.isArray(a)&&a.length===n&&a.every(finite))&&m.demand[group]>0?m.effects.map(a=>a[group]*amount/m.demand[group]):null;
  return {...d,...r,y,rounds,tail,detailed,total:sum(r.x),multiplier:amount>0?sum(r.x)/amount:null};
 }
 // Signed simultaneous demand changes in million rubles; no averaging of percentages.
 function multi(m,y){
  const d=prepare(m),n=d.names.length;
  if(!Array.isArray(y)||y.length!==n||y.some(v=>!finite(v)||Math.abs(v)>1e7)||sum(y.map(Math.abs))>1e8)throw Error("Некорректный вектор спроса");
  const active=y.flatMap((v,j)=>v===0?[]:[j]);
  const [r,...parts]=solveMany(d.B,[y,...active.map(j=>y.map((v,i)=>i===j?v:0))]);
  const contributions=y.map(()=>Array(n).fill(0));
  active.forEach((j,i)=>{contributions[j]=parts[i].x;});
  const recombined=r.x.map((_,i)=>sum(contributions.map(c=>c[i])));
  if(norm(recombined.map((v,i)=>v-r.x[i]))>1e-8*Math.max(1,norm(r.x),...contributions.map(norm)))throw Error("Не выполнена проверка суперпозиции");
  return {names:d.names,y:[...y],x:r.x,residual:r.residual,contributions,netDemand:sum(y),grossDemand:sum(y.map(Math.abs)),total:sum(r.x),baseOutput:[...m.output],negativeOutput:r.x.map((v,i)=>m.output[i]+v<0?i:-1).filter(i=>i>=0),bound:d.bound};
 }
 // Alter one coefficient at fixed base final demand and fixed demand shock.
 function technology(m,y,supplier,buyer,pct){
  const n=m.names.length;
  if(![supplier,buyer].every(i=>Number.isInteger(i)&&i>=0&&i<n)||!finite(pct)||pct< -100||pct>100)throw Error("Некорректное изменение технологии");
  const base=multi(m,y),original=m.flows[supplier][buyer]/m.output[buyer];
  const changed=m.flows.map(r=>[...r]);changed[supplier][buyer]*=1+pct/100;
  const modified={...m,flows:changed},d=prepare(modified),before=prepare(m);
  const finalDemand=m.demand.map((v,i)=>v+y[i]);
  if(finalDemand.some(v=>!finite(v)))throw Error("Некорректный конечный спрос");
  const reference=solve(before.B,finalDemand),alternative=solve(d.B,finalDemand),alternativeBase=solve(d.B,m.demand);
  const impact=alternative.x.map((v,i)=>v-reference.x[i]);
  const shockResponse=alternative.x.map((v,i)=>v-alternativeBase.x[i]);
  const interaction=shockResponse.map((v,i)=>v-base.x[i]);
  return {names:d.names,supplier,buyer,pct,original,modified:d.A[supplier][buyer],bound:d.bound,reference:reference.x,alternative:alternative.x,impact,shockResponse,interaction,negativeOutput:alternative.x.map((v,i)=>v<0?i:-1).filter(i=>i>=0),residual:Math.max(reference.residual,alternative.residual,alternativeBase.residual),totalImpact:sum(impact)};
 }
 // Proportional scaling of a fixed signed demand vector under conditional capacity bounds.
 // Baseline is the independently solved balance; capacities are relative to observed 2021 output.
 function capacity(m,y,caps,budget=null){
  const r=multi(m,y),d=prepare(m),n=d.names.length;
  if(!Array.isArray(caps)||caps.length!==n||caps.some(v=>!finite(v)||v<0||v>100)||budget!==null&&(!finite(budget)||budget<0||budget>1e8))throw Error("Некорректные ограничения");
  const solved=solve(d.B,m.demand),base=solved.x,upper=m.output.map((v,i)=>v*(1+caps[i]/100));
  if(!upper.every(finite))throw Error("Некорректные пределы выпуска");
  const constraints=[];
  // a*alpha <= b; alpha is the common fraction of the requested shock.
  for(let i=0;i<n;i++){
   constraints.push({kind:"capacity",i,a:r.x[i],b:upper[i]-base[i]});
   constraints.push({kind:"nonnegative",i,a:-r.x[i],b:base[i]});
  }
  if(budget!==null)constraints.push({kind:"budget",i:null,a:r.grossDemand,b:budget});
  let lo=0,hi=1,impossible=false;
  for(const c of constraints){
   if(c.a===0){if(c.b< -1e-8*Math.max(1,Math.abs(c.b)))impossible=true;}
   else if(c.a>0)hi=Math.min(hi,c.b/c.a);
   else lo=Math.max(lo,c.b/c.a);
  }
  const feasible=!impossible&&lo<=hi+1e-10&&hi>=-1e-10&&lo<=1+1e-10;
  const alpha=feasible?Math.max(0,Math.min(1,hi)):null;
  const actual=alpha===null?null:base.map((v,i)=>v+alpha*r.x[i]);
  if(actual&&constraints.some(c=>c.a*alpha-c.b>1e-7*Math.max(1,Math.abs(c.a),Math.abs(c.b))))throw Error("Невыполнимый масштаб сценария");
  const binding=alpha===null?[]:constraints.filter(c=>c.a>0&&Math.abs(c.a*alpha-c.b)<=1e-7*Math.max(1,Math.abs(c.a),Math.abs(c.b))).map(c=>({kind:c.kind,i:c.i}));
  const rows=d.names.map((name,i)=>{
   const requested=base[i]+r.x[i],gap=Math.max(0,requested-upper[i]),negative=Math.max(0,-requested);
   return {name,observed:m.output[i],base:base[i],capPct:caps[i],upper:upper[i],delta:r.x[i],requested,gap,negative,actual:actual?.[i]??null,slack:actual?upper[i]-actual[i]:null};
  });
  return {rows,alpha,lower:feasible?Math.max(0,Math.min(1,lo)):null,feasible,baselineFeasible:constraints.every(c=>c.b>=-1e-8*Math.max(1,Math.abs(c.b))),binding,budget,grossDemand:r.grossDemand,realizedGross:alpha===null?null:alpha*r.grossDemand,requestedGap:sum(rows.map(r=>r.gap)),residual:solved.residual};
 }
 // Compare unit shocks under the two existing representations, not observed forecast errors.
 function aggregationSensitivity(m){
  const d=prepare(m),n=d.names.length;
  if(!Array.isArray(m.effects)||m.effects.length!==n||m.effects.some(r=>!Array.isArray(r)||r.length!==n||!r.every(finite)))throw Error("Нет детальной матрицы эффектов");
  const active=m.demand.flatMap((v,j)=>v>0?[j]:[]);
  const solutions=active.length?solveMany(d.B,active.map(j=>Array.from({length:n},(_,i)=>i===j?1:0))):[];
  const byGroup=new Map(active.map((j,i)=>[j,solutions[i]]));
  const rows=d.names.map((name,j)=>{
   if(!byGroup.has(j))return {group:j+1,name,state:"unavailable",aggregate:null,detailed:null,difference:null,relativeL1:null,residual:null};
   const r=byGroup.get(j);
   const detail=m.effects.map(row=>row[j]/m.demand[j]),den=sum(detail.map(Math.abs));
   const aggregate=sum(r.x),detailed=sum(detail),difference=aggregate-detailed;
   const relativeL1=den>0?sum(r.x.map((v,i)=>Math.abs(v-detail[i])))/den:null;
   if(![aggregate,detailed,difference,r.residual].every(finite)||relativeL1!==null&&!finite(relativeL1))throw Error("Некорректное сравнение моделей");
   return {group:j+1,name,state:"compared",aggregate,detailed,difference,relativeL1,residual:r.residual};
  });
  return {rows,compared:rows.filter(r=>r.state==="compared").length,maxBaselineResidual:norm(d.baseline),bound:d.bound};
 }
 return {prepare,solve,scenario,multi,technology,capacity,aggregationSensitivity};
})();
if(typeof module!=="undefined")module.exports=AggregateLeontief;
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",async()=>{
 const $=id=>document.getElementById(id),host=$("al-results");if(!host)return;
 const group=$("al-group"),amount=$("al-amount"),status=$("al-status"),exp=$("al-export");
 const fmt=v=>Number.isFinite(v)?v.toLocaleString("ru-RU",{maximumSignificantDigits:7}):"—";
 let latest=null;
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json")),verified=await Provenance.get(manifest,"sectors.json",root),m=verified.data;
  group.replaceChildren(...m.names.map((n,i)=>new Option(n,String(i))));
  const draw=()=>{
   latest=null;exp.disabled=true;host.replaceChildren();
   try{
    if(amount.value===""||!amount.validity.valid)throw Error("Введите неотрицательный спрос в допустимых пределах");
    const result=AggregateLeontief.scenario(m,Number(group.value),Number(amount.value)*1000);
    latest=result;
    status.textContent="Баланс 2021 · мультипликатор выпуска: "+fmt(result.multiplier)+" · невязка системы, млн ₽: "+fmt(result.residual)+" · максимальная невязка базы, млн ₽: "+fmt(Math.max(...result.baseline.map(Math.abs)))+" · граница сходимости: "+fmt(result.bound)+(result.signed?" · Есть отрицательные потоки; этапы могут быть знакопеременными.":"");
    const t=document.createElement("table"),h=t.createTHead().insertRow(),body=t.createTBody();
    for(const name of ["Группа","Прямой спрос","Раунд 1","Раунд 2","Раунд 3","Раунд 4","Раунд 5","Остаток после 5","Полный выпуск","Детальная модель","Разница"]){const th=document.createElement("th");th.textContent=name;th.scope="col";h.append(th);}
    result.names.forEach((name,i)=>{const tr=body.insertRow();for(const v of [name,...result.rounds.map(a=>fmt(a[i]/1000)),fmt(result.tail[i]/1000),fmt(result.x[i]/1000),result.detailed?fmt(result.detailed[i]/1000):"—",result.detailed?fmt((result.x[i]-result.detailed[i])/1000):"—"])tr.insertCell().textContent=v;});
    host.append(t);exp.disabled=false;
   }catch(e){status.textContent="Расчёт недоступен: "+e.message;}
  };
  group.onchange=amount.oninput=draw;
  exp.onclick=()=>{
   if(!latest)return;const r=latest;
   csv("aggregate-leontief.csv",[["Баланс",2021],["Снимок",manifest.data_fingerprint],["SHA-256",verified.sha256],["Единицы","млн рублей в оценке 2021"],["Шок группы",r.names[Number(group.value)]],["Граница сходимости",r.bound],["Невязка",r.residual],["Группа","Прямой спрос","Раунд 1","Раунд 2","Раунд 3","Раунд 4","Раунд 5","Остаток","Выпуск","Детальная модель","Невязка базы"],...r.names.map((name,i)=>[name,...r.rounds.map(a=>a[i]),r.tail[i],r.x[i],r.detailed?.[i]??"",r.baseline[i]])]);
  };draw();
  const sensitivity=document.createElement("section");sensitivity.id="al-aggregation-sensitivity";
  const addSensitivity=(tag,value,parent=sensitivity)=>{const el=document.createElement(tag);el.textContent=value;parent.append(el);return el};
  addSensitivity("h2","Чувствительность к агрегированию баланса");
  addSensitivity("p","Единичный прирост конечного спроса каждой группы: сравнение независимой 19-групповой модели и эффектов 113 продуктов в базовой структуре спроса. Различие моделей не является ошибкой прогноза; совпадение не доказывает достоверность исходных данных.");
  try{
   const a=AggregateLeontief.aggregationSensitivity(m);
   addSensitivity("p","Сопоставлено "+a.compared+" из "+a.rows.length+" групп. Максимальная невязка агрегированной базы: "+fmt(a.maxBaselineResidual)+" млн руб. Невязки исходного баланса не исправляются.");
   const wrap=addSensitivity("div","");wrap.className="table-scroll";wrap.tabIndex=0;
   const t=addSensitivity("table","",wrap),h=t.createTHead().insertRow(),body=t.createTBody();
   for(const name of ["Группа","Мультипликатор 19 групп","Мультипликатор 113 продуктов","Разница","Относительное L1-различие, %"]){const th=addSensitivity("th",name,h);th.scope="col";}
   for(const r of a.rows){const tr=body.insertRow();for(const v of [r.name,fmt(r.aggregate),fmt(r.detailed),fmt(r.difference),fmt(r.relativeL1===null?null:100*r.relativeL1)])tr.insertCell().textContent=v;}
  }catch(e){addSensitivity("p","Сравнение недоступно: "+e.message);}
  host.closest("section").after(sensitivity);
  const section=document.createElement("section");section.id="al-multi";const make=(tag,text,parent=section)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
  make("h2","Многосекторный сценарий и чувствительность технологии");
  make("p","Задайте изменения конечного спроса одновременно по нескольким группам (млрд ₽ в оценке 2021). Отрицательные значения означают сокращение. Модель не учитывает ограничения ресурсов, мощностей и цен.");
  const controls=make("div","");controls.className="project-controls";
  const inputs=m.names.map((name,i)=>{const label=make("label",name,controls),e=make("input","",label);e.type="number";e.id="al-multi-"+i;e.min="-10000";e.max="10000";e.step="any";e.value="0";return e;});
  const tech=make("div","");tech.className="project-controls";
  const select=(title,id)=>{const label=make("label",title,tech),e=make("select","",label);e.id=id;e.replaceChildren(...m.names.map((v,i)=>new Option(v,String(i))));return e;};
  const supplier=select("Поставщик","al-tech-supplier"),buyer=select("Покупатель","al-tech-buyer"),lab=make("label","Изменение одного коэффициента, %",tech),pct=make("input","",lab);pct.type="number";pct.id="al-tech-pct";pct.min="-100";pct.max="100";pct.step="any";pct.value="0";
  make("p","Технологический вариант изменяет один коэффициент затрат при неизменных остальных. Сравнивается модельный выпуск при одинаковом конечном спросе. Снижение коэффициента не является доказательством роста эффективности; замещение ресурсов, стоимость перехода и баланс добавленной стоимости не моделируются.");
  const run=make("button","Рассчитать сценарий"),exportMulti=make("button","Скачать сценарий CSV");run.type=exportMulti.type="button";run.id="al-multi-run";exportMulti.id="al-multi-export";exportMulti.disabled=true;
  const multiStatus=make("p","");multiStatus.id="al-multi-status";multiStatus.setAttribute("role","status");
  const output=make("div","");output.id="al-multi-results";output.className="table-scroll";output.tabIndex=0;
  let multiResult=null;
  const invalidate=()=>{multiResult=null;exportMulti.disabled=true;output.replaceChildren();multiStatus.textContent="Параметры изменены. Запустите расчёт.";};
  for(const e of [...inputs,supplier,buyer,pct])e.addEventListener("input",invalidate);
  run.onclick=()=>{
   invalidate();
   try{
    if([...inputs,pct].some(e=>e.value===""||!e.validity.valid))throw Error("Проверьте диапазоны параметров");
    const y=inputs.map(e=>Number(e.value)*1000),r=AggregateLeontief.multi(m,y),t=AggregateLeontief.technology(m,y,Number(supplier.value),Number(buyer.value),Number(pct.value));
    multiResult={r,t};multiStatus.textContent="Чистое изменение спроса: "+fmt(r.netDemand/1000)+" млрд ₽ · сумма модулей: "+fmt(r.grossDemand/1000)+" млрд ₽ · эффект выпуска при исходной технологии: "+fmt(r.total/1000)+" млрд ₽ · эффект изменения технологии: "+fmt(t.totalImpact/1000)+" млрд ₽"+(r.negativeOutput.length||t.negativeOutput.length?" · Внимание: отрицательный модельный выпуск; сценарий физически не интерпретируется.":"")+(t.original===0&&t.pct!==0?" · Исходный коэффициент нулевой, относительное изменение не создаёт новый поток.":"");
    const table=document.createElement("table"),h=table.createTHead().insertRow(),body=table.createTBody();
    for(const label of ["Группа","Изменение спроса","Эффект спроса","Выпуск: исходная технология","Выпуск: изменённая технология","Эффект технологии","Изменение реакции на спрос"]){const th=document.createElement("th");th.textContent=label;th.scope="col";h.append(th);}
    r.names.forEach((name,i)=>{const tr=body.insertRow();for(const v of [name,...[r.y[i],r.x[i],t.reference[i],t.alternative[i],t.impact[i],t.interaction[i]].map(v=>fmt(v/1000))])tr.insertCell().textContent=v;});
    output.append(table);exportMulti.disabled=false;
   }catch(e){multiStatus.textContent="Расчёт недоступен: "+e.message;}
  };
  exportMulti.onclick=()=>{
   if(!multiResult)return;const {r,t}=multiResult;
   csv("multisector-leontief.csv",[["Баланс",2021],["Снимок",manifest.data_fingerprint],["SHA-256",verified.sha256],["Единицы","млн ₽"],["Поставщик",r.names[t.supplier]],["Покупатель",r.names[t.buyer]],["Изменение коэффициента, %",t.pct],["Исходный коэффициент",t.original],["Изменённый коэффициент",t.modified],["Граница сходимости",t.bound],["Невязка",t.residual],["Группа","Изменение спроса","Эффект спроса","Выпуск исходный","Выпуск изменённый","Эффект технологии","Изменение реакции на спрос",...r.names.map(n=>"Вклад спроса: "+n)],...r.names.map((n,i)=>[n,r.y[i],r.x[i],t.reference[i],t.alternative[i],t.impact[i],t.interaction[i],...r.contributions.map(c=>c[i])])]);
  };
  host.closest("section").after(section);
  const capSection=document.createElement("section");capSection.id="al-capacity";section.after(capSection);
  const capMake=(tag,text,parent=capSection)=>make(tag,text,parent);
  capMake("h2","Проверка производственных ограничений");
  capMake("p","Используется вектор изменения спроса из предыдущего раздела. Задайте условный допустимый прирост выпуска относительно наблюдаемого выпуска 2021 года. Это сценарные пределы, не измеренная загрузка мощностей. Лимит суммы модулей изменений спроса — условное денежное ограничение, не инвестиционный бюджет.");
  const capControls=capMake("div","");capControls.className="project-controls";
  const capInputs=m.names.map((name,i)=>{const label=capMake("label",name,capControls),e=capMake("input","",label);e.id="al-cap-"+i;e.type="number";e.min="0";e.max="100";e.step="any";e.value="10";return e;});
  const budgetLabel=capMake("label","Лимит суммы модулей изменений спроса, млрд ₽ (необязательно)",capSection),budget=capMake("input","",budgetLabel);budget.type="number";budget.id="al-cap-budget";budget.min="0";budget.max="100000";budget.step="any";
  const capRun=capMake("button","Проверить ограничения"),capExport=capMake("button","Скачать расчёт ограничений CSV");capRun.type=capExport.type="button";capRun.id="al-cap-run";capExport.id="al-cap-export";capExport.disabled=true;
  const capStatus=capMake("p","");capStatus.id="al-cap-status";capStatus.setAttribute("role","status");
  const capOut=capMake("div","");capOut.id="al-cap-results";capOut.className="table-scroll";capOut.tabIndex=0;
  let capResult=null;
  const capInvalidate=()=>{capResult=null;capExport.disabled=true;capOut.replaceChildren();capStatus.textContent="Параметры изменены. Повторите проверку.";};
  for(const e of [...inputs,...capInputs,budget])e.addEventListener("input",capInvalidate);
  capRun.onclick=()=>{
   capInvalidate();
   try{
    if([...inputs,...capInputs].some(e=>e.value===""||!e.validity.valid)||!budget.validity.valid)throw Error("Проверьте диапазоны параметров");
    const y=inputs.map(e=>Number(e.value)*1000),caps=capInputs.map(e=>Number(e.value)),limit=budget.value===""?null:Number(budget.value)*1000;
    const r=AggregateLeontief.capacity(m,y,caps,limit);capResult={r,y};
    const bindings=r.binding.map(c=>c.kind==="budget"?"лимит спроса":m.names[c.i]+" ("+(c.kind==="capacity"?"верхний предел":"нулевой выпуск")+")");
    capStatus.textContent=(r.feasible?"Допустимый масштаб: "+fmt(r.alpha*100)+"% · интервал: "+fmt(r.lower*100)+"–"+fmt(r.alpha*100)+"%":"Нет допустимого масштаба от 0 до 100%")+" · превышение условных пределов при полном сценарии: "+fmt(r.requestedGap/1000)+" млрд ₽"+(!r.baselineFeasible?" · Исходный модельный выпуск уже нарушает ограничения.":"")+(bindings.length?" · Ограничивающие условия: "+bindings.join("; "):"");
    const table=document.createElement("table"),h=table.createTHead().insertRow(),body=table.createTBody();
    for(const name of ["Группа","Наблюдаемый выпуск","Модельная база","Предел выпуска","Выпуск при полном спросе","Превышение предела","Недопустимый отрицательный выпуск","Допустимый выпуск","Резерв"]){const th=document.createElement("th");th.textContent=name;th.scope="col";h.append(th);}
    for(const row of r.rows){const tr=body.insertRow();for(const v of [row.name,...[row.observed,row.base,row.upper,row.requested,row.gap,row.negative,row.actual,row.slack].map(v=>finiteOrDash(v))])tr.insertCell().textContent=v;}
    capOut.append(table);capExport.disabled=false;
   }catch(e){capStatus.textContent="Расчёт недоступен: "+e.message;}
  };
  const finiteOrDash=v=>Number.isFinite(v)?fmt(v/1000):"—";
  capExport.onclick=()=>{
   if(!capResult)return;const {r,y}=capResult;
   csv("leontief-capacity.csv",[["Баланс",2021],["Снимок",manifest.data_fingerprint],["SHA-256",verified.sha256],["Единицы","млн ₽"],["Допустимый масштаб",r.alpha??""],["Нижняя граница",r.lower??""],["Лимит спроса",r.budget??""],["Исходный сценарий допустим",r.baselineFeasible],["Группа","Изменение спроса","Предел прироста, %","Наблюдаемый выпуск","Модельная база","Предел","Полный сценарий","Превышение","Отрицательный выпуск","Допустимый выпуск","Резерв"],...r.rows.map((v,i)=>[v.name,y[i],v.capPct,v.observed,v.base,v.upper,v.requested,v.gap,v.negative,v.actual??"",v.slack??""])]);
  };
  capMake("p","Все значения таблицы — млрд ₽ в оценке 2021 года. Превышение предела — необходимое дополнительное увеличение условного предела, а не стоимость инвестиций. Масштабирование сохраняет пропорции сценария и не оптимизирует распределение ресурсов.");

 }catch(e){status.textContent="Модель недоступна: "+e.message;}
});
