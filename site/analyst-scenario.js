/* Analyst scenario console. Uses the existing verified 2021 balance and DynamicPlan. */
const AnalystScenario=(()=>{
 const D=typeof module!=='undefined'?require('./dynamic-plan.js'):DynamicPlan;
 const defaults=Object.freeze({years:5,growth:3,spare:5,investment:1000,capitalRatio:3,depreciation:5,importLimit:500});
 const specs=Object.freeze({years:[1,15],growth:[0,20],spare:[0,100],investment:[0,100000],capitalRatio:[.1,20],depreciation:[0,100],importLimit:[0,100000]});
 function parameters(values){
  const p={};for(const [k,[lo,hi]] of Object.entries(specs)){const v=values?.[k];if(!Number.isFinite(v)||v<lo||v>hi||k==='years'&&!Number.isInteger(v))throw Error('Проверьте параметры');p[k]=v;}
  return p;
 }
 function run(matrix,values){
  if(!matrix||!Array.isArray(matrix.names)||!matrix.names.length)throw Error('Нет баланса');
  const p=parameters(values);
  const params={...p,growth:matrix.names.map(()=>p.growth),allocation:'maximin'};
  const variants=D.compare(matrix,params);
  return {params:p,variants:variants.map(v=>({...v,terminal:v.rows.at(-1),cumulativeDemand:v.rows.reduce((s,r)=>s+r.actualDemand,0)}))};
 }
 const storageKey='economic-analyst-scenarios-v1',limit=30,hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 function record(value){
  if(!value||typeof value.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(value.id)||typeof value.name!=='string'||!value.name.trim()||value.name.trim().length>80||typeof value.created!=='string'||!Number.isFinite(Date.parse(value.created))||!hash(value.balance)||!hash(value.manifest)||value.model!=='dynamic-2021-v1')throw Error('Некорректная запись сценария');
  return {id:value.id,name:value.name.trim(),created:new Date(value.created).toISOString(),balance:value.balance,manifest:value.manifest,model:value.model,params:parameters(value.params)};
 }
 function history(raw){
  if(!Array.isArray(raw)||raw.length>limit)throw Error('Некорректная история');
  const rows=raw.map(record);if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Повторяющийся сценарий');return rows;
 }
 function add(rows,value){const checked=history(rows),r=record(value);if(checked.some(x=>x.id===r.id)||checked.length===limit)throw Error('Лимит или повтор записи');return [r,...checked];}
 function compareSaved(matrix,a,b,currentBalance){
  a=record(a);b=record(b);
  if(a.balance!==currentBalance||b.balance!==currentBalance||a.params.years!==b.params.years)throw Error('Несопоставимые сценарии');
  const left=run(matrix,a.params),right=run(matrix,b.params);
  return left.variants.map((v,i)=>{const w=right.variants[i];return {id:v.id,leftShare:v.terminal.alpha,rightShare:w.terminal.alpha,deltaPP:100*(w.terminal.alpha-v.terminal.alpha),leftDemand:v.cumulativeDemand,rightDemand:w.cumulativeDemand,deltaDemand:w.cumulativeDemand-v.cumulativeDemand};});
 }
 return {defaults,specs,run,parameters,storageKey,limit,record,history,add,compareSaved};
})();
if(typeof module!=='undefined')module.exports=AnalystScenario;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),form=$('asc-form');if(!form)return;
 const status=$('asc-status'),result=$('asc-result'),graph=$('asc-graph'),download=$('asc-export'),run=$('asc-run'),reset=$('asc-reset');
 const fields=Object.fromEntries(Object.keys(AnalystScenario.specs).map(k=>[k,$('asc-'+k)]));
 const fmt=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumFractionDigits:2}):'—';
 const el=(tag,text)=>{const a=document.createElement(tag);if(text!==undefined)a.textContent=text;return a;};
 const svg=(tag,attrs)=>{const a=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))a.setAttribute(k,String(v));return a;};
 const save=$('asc-save'),name=$('asc-name'),left=$('asc-history-left'),right=$('asc-history-right'),restore=$('asc-restore'),remove=$('asc-remove'),compare=$('asc-compare'),historyStatus=$('asc-history-status'),historyResult=$('asc-history-result');
 let latest=null,saved=[],storageOK=true;
 const clear=()=>{latest=null;download.disabled=true;save.disabled=true;result.replaceChildren();graph.replaceChildren();};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'sectors.json',root);
  const matrix=entry.data;run.disabled=false;reset.disabled=false;
  try{saved=AnalystScenario.history(JSON.parse(localStorage.getItem(AnalystScenario.storageKey)||'[]'));}catch{storageOK=false;}
  function persist(next){try{localStorage.setItem(AnalystScenario.storageKey,JSON.stringify(next));saved=next;return true;}catch{historyStatus.textContent='Не удалось сохранить историю. Прежние записи не изменены.';return false;}}
  const chosen=sel=>saved.find(r=>r.id===sel.value);
  const same=r=>r?.balance===entry.sha256;
  function choices(){
   historyResult.replaceChildren();const l=left.value,r=right.value;
   for(const select of [left,right]){select.replaceChildren(new Option('Выберите сценарий',''),...saved.map(v=>new Option(v.name+' · '+v.params.years+' лет · '+v.created.slice(0,10)+(same(v)?'':' · другой баланс'),v.id)));select.disabled=!storageOK||!saved.length;}
   left.value=saved.some(x=>x.id===l)?l:(saved[0]?.id||'');right.value=saved.some(x=>x.id===r)?r:(saved[1]?.id||'');
   updateButtons();
   historyStatus.textContent=storageOK?'Сохранено '+saved.length+' из '+AnalystScenario.limit+'. Только в этом браузере; сохраняются параметры, не утверждённые планы.':'История недоступна или повреждена. Существующие записи не перезаписываются.';
  }
  function updateButtons(){const a=chosen(left),b=chosen(right);restore.disabled=!storageOK||!a;remove.disabled=!storageOK||!a;compare.disabled=!storageOK||!a||!b||a.id===b.id;save.disabled=!storageOK||!latest||saved.length>=AnalystScenario.limit;}
  function onSelection(){historyResult.replaceChildren();updateButtons();}
  left.onchange=right.onchange=onSelection;
  save.onclick=()=>{if(!latest||!storageOK)return;try{const id=crypto.randomUUID(),v={id,name:name.value.trim(),created:new Date().toISOString(),balance:entry.sha256,manifest:manifest.data_fingerprint,model:'dynamic-2021-v1',params:latest.params};if(persist(AnalystScenario.add(saved,v))){name.value='';choices();left.value=id;updateButtons();}}catch{historyStatus.textContent='Введите название (до 80 символов) и проверьте свободное место.';}};
  restore.onclick=()=>{const v=chosen(left);if(!v)return;for(const [k,n] of Object.entries(v.params))fields[k].value=String(n);draw();historyStatus.textContent=same(v)?'Параметры восстановлены; результат пересчитан.':'Параметры перенесены на новый баланс. Это новый расчёт, не прежний результат.';};
  remove.onclick=()=>{const v=chosen(left);if(!v||!confirm('Удалить сохранённые параметры «'+v.name+'»?'))return;if(persist(saved.filter(x=>x.id!==v.id)))choices();};
  compare.onclick=()=>{historyResult.replaceChildren();try{const a=chosen(left),b=chosen(right);if(!a||!b||a.id===b.id)throw Error('Нет пары');const rows=AnalystScenario.compareSaved(matrix,a,b,entry.sha256);const t=el('table'),h=t.createTHead().insertRow();for(const n of ['Стратегия','Доля A, %','Доля B, %','B − A, п.п.','Суммарный спрос A, млрд ₽','Суммарный спрос B, млрд ₽','B − A, млрд ₽']){const th=el('th',n);th.scope='col';h.append(th);}const body=t.createTBody();const labels={output:'По выпуску',gap:'По дефицитам',maximin:'Максимизация доли'};for(const v of rows){const tr=body.insertRow();for(const n of [labels[v.id],fmt(100*v.leftShare),fmt(100*v.rightShare),fmt(v.deltaPP),fmt(v.leftDemand),fmt(v.rightDemand),fmt(v.deltaDemand)])tr.insertCell().textContent=n;}historyResult.append(el('p','A: '+a.name+' · B: '+b.name+'. Одинаковый горизонт и баланс; оба варианта пересчитаны текущей моделью. Различные предпосылки могут менять целевой спрос, поэтому доля и объём не являются единым рейтингом.'),t);}catch{historyResult.append(el('p','Для сопоставления нужны два разных сценария с одинаковым горизонтом и текущим балансом. Старые параметры можно восстановить и сохранить как новый расчёт.'));}};
  choices();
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
    latest=data;download.disabled=false;updateButtons();status.textContent='Рассчитаны три стратегии · баланс 2021 г. · проверен архив '+manifest.data_fingerprint.slice(0,12)+'.';
   }catch(e){clear();status.textContent='Расчёт недоступен. Проверьте параметры и исходные данные.';}
  }
  form.addEventListener('submit',e=>{e.preventDefault();draw()});
  form.addEventListener('input',()=>{clear();status.textContent='Параметры изменены. Нажмите «Рассчитать варианты».';});
  reset.onclick=()=>{for(const [k,v] of Object.entries(AnalystScenario.defaults))fields[k].value=String(v);draw()};
  download.onclick=()=>{if(!latest)return;csv('analyst-scenarios-2021.csv',[['Баланс',2021],['Манифест',manifest.data_fingerprint],['SHA-256',entry.sha256],...Object.entries(latest.params),['Стратегия','Период','Доля','Доп. спрос, млрд ₽','Импорт, млрд ₽','Инвестиции, млрд ₽'],...latest.variants.flatMap(v=>v.rows.map(r=>[v.id,r.year,r.alpha,r.actualDemand,r.actualImport,r.investment]))]);};
  draw();
 }catch(e){clear();status.textContent='Проверенный баланс недоступен. Откройте подробную модель или проверьте свежесть данных.';}
});
