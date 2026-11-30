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
 return {prepare,solve,scenario};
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
 }catch(e){status.textContent="Модель недоступна: "+e.message;}
});
