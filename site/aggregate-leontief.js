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
 function solve(B,y){
  const n=y.length,t=B.map((r,i)=>[...r,y[i]]);
  for(let j=0;j<n;j++){
   let k=j;for(let i=j+1;i<n;i++)if(Math.abs(t[i][j])>Math.abs(t[k][j]))k=i;
   if(!finite(t[k][j])||Math.abs(t[k][j])<1e-12)throw Error("Вырожденная система");
   [t[k],t[j]]=[t[j],t[k]];
   const p=t[j][j];for(let z=j;z<=n;z++)t[j][z]/=p;
   for(let i=0;i<n;i++)if(i!==j){const q=t[i][j];for(let z=j;z<=n;z++)t[i][z]-=q*t[j][z];}
  }
  const x=t.map(r=>r[n]),residual=norm(mul(B,x).map((v,i)=>v-y[i]));
  if(!x.every(finite)||!finite(residual)||residual>1e-8*Math.max(1,norm(y),norm(x)))throw Error("Расчёт не прошёл контроль невязки");
  return {x,residual};
 }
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
  const r=solve(d.B,y),contributions=y.map((v,j)=>solve(d.B,y.map((_,i)=>i===j?v:0)).x);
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
 return {prepare,solve,scenario,multi,technology};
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
 }catch(e){status.textContent="Модель недоступна: "+e.message;}
});
