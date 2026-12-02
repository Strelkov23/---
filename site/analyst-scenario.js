/* Analyst scenario console. Uses the existing verified 2021 balance and DynamicPlan. */
const AnalystScenario=(()=>{
 const D=typeof module!=='undefined'?require('./dynamic-plan.js'):DynamicPlan;
 const defaults=Object.freeze({years:5,growth:3,spare:5,investment:1000,capitalRatio:3,depreciation:5,importLimit:500});
 const specs=Object.freeze({years:[1,15],growth:[0,20],spare:[0,100],investment:[0,100000],capitalRatio:[.1,20],depreciation:[0,100],importLimit:[0,100000]});
 function run(matrix,values){
  if(!matrix||!Array.isArray(matrix.names)||!matrix.names.length)throw Error('Нет баланса');
  const p={};for(const [k,[lo,hi]] of Object.entries(specs)){const v=values[k];if(!Number.isFinite(v)||v<lo||v>hi||k==='years'&&!Number.isInteger(v))throw Error('Проверьте параметры');p[k]=v;}
  const params={...p,growth:matrix.names.map(()=>p.growth),allocation:'maximin'};
  const variants=D.compare(matrix,params);
  return {params:p,variants:variants.map(v=>({...v,terminal:v.rows.at(-1),cumulativeDemand:v.rows.reduce((s,r)=>s+r.actualDemand,0)}))};
 }
 return {defaults,specs,run};
})();
if(typeof module!=='undefined')module.exports=AnalystScenario;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),form=$('asc-form');if(!form)return;
 const status=$('asc-status'),result=$('asc-result'),graph=$('asc-graph'),download=$('asc-export'),run=$('asc-run'),reset=$('asc-reset');
 const fields=Object.fromEntries(Object.keys(AnalystScenario.specs).map(k=>[k,$('asc-'+k)]));
 const fmt=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumFractionDigits:2}):'—';
 const el=(tag,text)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;return a;};
 const svg=(tag,attrs)=>{const a=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,String(v));return a;};
 let latest=null;
 const clear=()=>{latest=null;download.disabled=true;result.replaceChildren();graph.replaceChildren();};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root);
  const matrix=entry.data;run.disabled=false;reset.disabled=false;
  function draw(){
   clear();
   try{
    if(!form.checkValidity())throw Error('Проверьте параметры');
    const data=AnalystScenario.run(matrix,Object.fromEntries(Object.entries(fields).map(([k,e])=>[k,e.valueAsNumber])));
    const colors=['#8aa9ce','#e6bb76','#73d8c3'],labels=['По выпуску','По дефицитам','Максимизация доли'];
    const plot=svg('svg',{viewBox:'0 0 640 230',role:'img','aria-label':'Доля удовлетворения дополнительного конечного спроса по периодам и стратегиям'});
    const years=data.params.years,x=i=>50+(i+.5)*570/years,y=v=>190-160*v;
    for(const v of [0,.25,.5,.75,1]){plot.append(svg('line',{x1:50,x2:620,y1:y(v),y2:y(v),stroke:'#40586b','stroke-dasharray':'3 4'}));const label=svg('text',{x:40,y:y(v)+4,fill:'#bacbd9','text-anchor':'end','font-size':11});label.textContent=fmt(v*100)+'%';plot.append(label);}
    for(let i=0;i<years;i++){const t=svg('text',{x:x(i),y:212,fill:'#bacbd9','text-anchor':'middle','font-size':11});t.textContent=String(i+1);plot.append(t);}
    data.variants.forEach((v,j)=>{plot.append(svg('polyline',{points:v.rows.map((r,i)=>x(i)+','+y(r.alpha)).join(' '),fill:'none',stroke:colors[j],'stroke-width':2.5,'stroke-dasharray':j===1?'6 4':j===0?'2 3':'none'}));v.rows.forEach((r,i)=>{const c=svg('circle',{cx:x(i),cy:y(r.alpha),r:3,fill:colors[j]});const t=svg('title',{});t.textContent=labels[j]+', период '+r.year+': '+fmt(100*r.alpha)+'%';c.append(t);plot.append(c);});});
    graph.append(plot);
    const legend=el('div');legend.className='asc-legend';labels.forEach((v,i)=>{const a=el('span',v);a.style.borderLeftColor=colors[i];legend.append(a)});graph.append(legend);
    const table=el('table'),header=table.createTHead().insertRow();
    for(const label of ['Стратегия','Доля в конце, %','Доп. спрос в конце, млрд ₽','Суммарный доп. спрос, млрд ₽','Импорт в конце, млрд ₽']){const th=el('th',label);th.scope='col';header.append(th);}
    const body=table.createTBody();data.variants.forEach((v,i)=>{const row=body.insertRow();for(const t of [labels[i],fmt(v.terminal.alpha*100),fmt(v.terminal.actualDemand),fmt(v.cumulativeDemand),fmt(v.terminal.actualImport)])row.insertCell().textContent=t;});result.append(table);
    const detail=el('details');detail.append(el('summary','Ограничения и потребности по периодам'));for(const [i,v] of data.variants.entries()){const block=el('section');block.append(el('h3',labels[i]));const list=el('ul');for(const r of v.rows){const bottlenecks=r.groups.filter(g=>g.binding).map(g=>g.name);if(r.importBinding)bottlenecks.push('импорт');list.append(el('li','Период '+r.year+': '+fmt(r.alpha*100)+'% · '+(bottlenecks.length?'ограничения: '+bottlenecks.join(', '):'связывающие ограничения не выделены')+' · инвестиции '+fmt(r.investment)+' млрд ₽'));}block.append(list);detail.append(block);}result.append(detail);
    latest=data;download.disabled=false;status.textContent='Рассчитаны три стратегии · баланс 2021 г. · проверен архив '+manifest.data_fingerprint.slice(0,12)+'.';
   }catch(e){clear();status.textContent='Расчёт недоступен. Проверьте параметры и исходные данные.';}
  }
  form.addEventListener('submit',e=>{e.preventDefault();draw()});
  form.addEventListener('input',()=>{clear();status.textContent='Параметры изменены. Нажмите «Рассчитать варианты».';});
  reset.onclick=()=>{for(const [k,v] of Object.entries(AnalystScenario.defaults))fields[k].value=String(v);draw()};
  download.onclick=()=>{if(!latest)return;csv('analyst-scenarios-2021.csv',[['Баланс',2021],['Манифест',manifest.data_fingerprint],['SHA-256',entry.sha256],...Object.entries(latest.params),['Стратегия','Период','Доля','Доп. спрос, млрд ₽','Импорт, млрд ₽','Инвестиции, млрд ₽'],...latest.variants.flatMap(v=>v.rows.map(r=>[v.id,r.year,r.alpha,r.actualDemand,r.actualImport,r.investment]))]);};
  draw();
 }catch(e){clear();status.textContent='Проверенный баланс недоступен. Откройте подробную модель или проверьте свежесть данных.';}
});
