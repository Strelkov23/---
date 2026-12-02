/* Read-only research worklist: never marks hypotheses or model inputs approved. */
const AnalystResearchQueue=(()=>{
 const sources={agents:'economic-ai-agents.json',models:'agent-coordination.json',cloud:'cloud-research-followup.json'};
 const kinds={agents:'Агенты',models:'Модели',cloud:'Облачные исследования'};
 const labels={blocked:'Зависимость не выполнена',needs_data:'Нужны данные',ready_for_review:'Готово к проверке',verify_diagnostic:'Проверить диагностику',verify_inputs:'Проверить входные данные',verify_arithmetic:'Проверить расчёты',prepare_assumptions:'Подготовить допущения',review_diagnostic:'Перепроверить диагностику',review_source:'Изучить первоисточник',review_literature:'Проверить публикацию',review_route_missing:'Маршрут отсутствует'};
 const owners={quality:'freshness.html',discovery:'statistical-discovery.html',search:'economic-search.html',coverage:'data-registry.html',diagnostics:'diagnostics.html',forecast:'forecast.html',planning:'planning-centre.html',research:'papers.html'};
 const modelIds=new Set(['balance','feasibility','capital','substitution','price','forecast','labor']);
 const agentStates=new Set(['blocked','needs_data','ready_for_review']);
 const modelStates=new Set(['verify_diagnostic','verify_inputs','verify_arithmetic','prepare_assumptions']);
 const cloudStates=new Set(['review_diagnostic','review_source','review_literature','review_route_missing']);
 const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,180}$/.test(x);
 const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2000;
 function collect(kind,data){
  if(!Object.hasOwn(sources,kind)||data?.schema!==1)throw Error('Некорректный отчёт');
  const rows=kind==='agents'?data.research_queue?.tasks:data.rows;
  if(!Array.isArray(rows)||rows.length>300)throw Error('Некорректная очередь');
  const result=[],seen=new Set();
  function add(row){
   if(!id(row.id)||seen.has(row.id)||!text(row.title)||!text(row.detail))throw Error('Некорректная задача');
   seen.add(row.id);result.push({...row,kind});
  }
  for(const r of rows){
   if(!r||!id(r.id))throw Error('Некорректный идентификатор');
   if(kind==='agents'){
    if(!Object.hasOwn(owners,r.owner)||r.id!=='review-'+r.owner||!agentStates.has(r.state)||!Number.isInteger(r.priority)||r.priority<1||r.priority>3||!Array.isArray(r.blockers)||r.blockers.some(x=>!Object.hasOwn(owners,x)))throw Error('Некорректная задача агента');
    add({id:r.id,title:r.title,state:r.state,detail:r.blockers.length?'Зависимости: '+r.blockers.join(', '):'Проверить исходный отчёт модуля.',href:owners[r.owner],priority:r.priority});
   }else if(kind==='models'){
    if(!text(r.title)||!Array.isArray(r.routes)||!r.routes.length||r.routes.length>modelIds.size)throw Error('Некорректные маршруты');
    for(const m of r.routes){
     if(!m||!modelIds.has(m.model)||!modelStates.has(m.state)||!text(m.title)||!text(m.limit))throw Error('Некорректный маршрут модели');
     const p=new URLSearchParams({task:r.id,model:m.model});
     add({id:r.id+'-'+m.model,title:r.title+' / '+m.title,state:m.state,detail:m.limit,href:'planning-centre.html?'+p+'#modeling-agent',priority:2});
    }
   }else{
    if(!cloudStates.has(r.state)||!text(r.question)||!text(r.test))throw Error('Некорректный черновик');
    add({id:r.id,title:r.question,state:r.state,detail:r.test,href:'cloud-research-followup.html',priority:3});
   }
  }
  return result;
 }
 function filter(rows,kind='all',state='all',query=''){
  if(kind!=='all'&&!Object.hasOwn(sources,kind)||state!=='all'&&!Object.hasOwn(labels,state))throw Error('Некорректный фильтр');
  const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const q=norm(String(query)).trim().split(/\s+/).filter(Boolean);
  return rows.filter(r=>(kind==='all'||kind===r.kind)&&(state==='all'||state===r.state)&&q.every(w=>norm(r.title+' '+r.detail).includes(w))).sort((a,b)=>a.priority-b.priority||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
 }
 return {sources,kinds,labels,collect,filter};
})();
if(typeof module!=='undefined')module.exports=AnalystResearchQueue;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{
 const $=id=>document.getElementById(id),host=$('arq-rows'),status=$('arq-status'),kind=$('arq-kind'),state=$('arq-state'),query=$('arq-query'),count=$('arq-count'),reload=$('arq-reload');
 if(!host||!status||!kind||!state||!query||!count||!reload)return;
 const Q=AnalystResearchQueue;
 for(const [key,label] of Object.entries(Q.labels))state.append(new Option(label,key));
 let rows=[],seq=0;
 const draw=()=>{
  const shown=Q.filter(rows,kind.value,state.value,query.value);
  count.textContent='Показано '+shown.length+' из '+rows.length+' записей в доступных очередях.';
  host.replaceChildren();
  if(!shown.length){const p=document.createElement('p');p.textContent='Нет задач по выбранным условиям.';host.append(p);return;}
  const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();
  for(const title of ['Контур','Задача','Состояние','Следующее действие']){const th=document.createElement('th');th.scope='col';th.textContent=title;h.append(th);}
  for(const r of shown){
   const tr=b.insertRow();tr.insertCell().textContent=Q.kinds[r.kind];tr.insertCell().textContent=r.title;tr.insertCell().textContent=Q.labels[r.state];
   const td=tr.insertCell(),p=document.createElement('p'),a=document.createElement('a');p.textContent=r.detail;a.textContent='Открыть инструмент';
   const u=new URL(r.href,location.href);if(typeof pinned!=='undefined'&&pinned)u.searchParams.set('snapshot',pinned);a.href=u.href;td.append(p,a);
  }
  host.append(t);
 };
 const read=async()=>{
  const token=++seq;reload.disabled=true;[kind,state,query].forEach(e=>e.disabled=true);status.textContent='Проверяем опубликованные очереди…';host.replaceChildren();count.textContent='';
  const accepted=[],missing=[];let fingerprint='';
  try{
   const manifest=await Provenance.validateManifest(await load('data-manifest.json'));fingerprint=manifest.data_fingerprint.slice(0,12);
   await Promise.all(Object.entries(Q.sources).map(async([k,name])=>{
    try{const d=(await Provenance.get(manifest,name,root)).data;accepted.push({kind:k,rows:Q.collect(k,d)});}
    catch{missing.push(k);}
   }));
  }catch{missing.push(...Object.keys(Q.sources));}
  if(token!==seq)return;
  rows=accepted.flatMap(x=>x.rows);
  status.textContent='Проверено '+accepted.length+' из '+Object.keys(Q.sources).length+' очередей'+(fingerprint?' · Срез '+fingerprint:'')+'. '+(missing.length?'Недоступно: '+missing.map(k=>Q.kinds[k]).sort().join(', ')+'. ':'')+'Записи — предложения для проверки, не завершённые исследования.';
  [kind,state,query].forEach(e=>e.disabled=!accepted.length);reload.disabled=false;draw();
 };
 kind.onchange=draw;state.onchange=draw;query.oninput=draw;reload.onclick=read;read();
});
