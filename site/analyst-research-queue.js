/* Read-only research worklist: never marks hypotheses or model inputs approved. */
const AnalystResearchQueue=(()=>{
 const sources={agents:'economic-ai-agents.json',models:'agent-coordination.json',cloud:'cloud-research-followup.json',premises:'research-hypothesis-rechecks.json',scenarios:'automatic-scenarios.json'};
 const kinds={agents:'Агенты',models:'Модели',cloud:'Облачные исследования',premises:'Повторные проверки',scenarios:'Сценарии развития'};
 const labels={blocked:'Зависимость не выполнена',needs_data:'Нужны данные',ready_for_review:'Готово к проверке',verify_diagnostic:'Проверить диагностику',verify_inputs:'Проверить входные данные',verify_arithmetic:'Проверить расчёты',prepare_assumptions:'Подготовить допущения',review_diagnostic:'Перепроверить диагностику',review_source:'Изучить первоисточник',review_literature:'Проверить публикацию',review_route_missing:'Маршрут отсутствует',retained:'Сигнал сохранён',revised_signal:'Значение пересмотрено',no_longer_signal:'Сигнал исчез',unavailable:'Нет сопоставимых данных',source_changed:'Изменился источник',scenario_constraint:'Ограничение сценария',scenario_assumptions:'Проверить допущения'};
 const owners={quality:'freshness.html',discovery:'statistical-discovery.html',search:'economic-search.html',coverage:'data-registry.html',diagnostics:'diagnostics.html',forecast:'forecast.html',planning:'planning-centre.html',research:'papers.html'};
 const modelIds=new Set(['balance','feasibility','capital','substitution','price','forecast','labor']);
 const agentStates=new Set(['blocked','needs_data','ready_for_review']);
 const modelStates=new Set(['verify_diagnostic','verify_inputs','verify_arithmetic','prepare_assumptions']);
 const cloudStates=new Set(['review_diagnostic','review_source','review_literature','review_route_missing']);
 const premiseStates=new Set(['retained','revised_signal','no_longer_signal','unavailable','source_changed']);
 const premiseRules=new Set(['manufacturing','industry-services','manufacturing-share','trade','export-cover','saving','investment-growth','fixed-savings','productivity-ind','productivity-agr','employment-youth','age-dependency','price-gap']);
 function verifyInputs(kind,data,manifest){
  if(!['premises','scenarios'].includes(kind))return;
  const names=kind==='premises'?['research-hypotheses.json','economic-ai-diagnostics.json','compare.json','catalog.json']:['sectors.json','economic-ai-planning.json','agent-coordination.json'];
  if(!data.hashes||Object.keys(data.hashes).length!==names.length||names.some(n=>!/^[a-f0-9]{64}$/.test(data.hashes[n]||'')||manifest?.files?.[n]?.sha256!==data.hashes[n]))throw Error('Несовместимый снимок исследования');
 }
 const id=x=>typeof x==='string'&&/^[a-z0-9-]{1,180}$/.test(x);
 const text=x=>typeof x==='string'&&x.trim().length>0&&x.length<=2000;
 function collect(kind,data){
  if(!Object.hasOwn(sources,kind)||data?.schema!==1)throw Error('Некорректный отчёт');
  const rows=kind==='agents'?data.research_queue?.tasks:data.rows;
  if(!Array.isArray(rows)||rows.length>300)throw Error('Некорректная очередь');
  if(kind==='scenarios')return scenarioTasks(data);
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
   }else if(kind==='premises'){
    if(rows.length>52||!premiseRules.has(r.rule)||!Number.isInteger(r.year)||r.year<1991||r.year>2100||r.id!==r.rule+'-'+r.year||!premiseStates.has(r.state)||r.causal_test!=='not_run'||!text(r.hypothesis)||!Number.isFinite(r.original_value)||!(r.current_value===null||Number.isFinite(r.current_value))||!text(r.unit)||r.unit.length>40)throw Error('Некорректная повторная проверка');
    add({id:r.id,title:r.hypothesis,state:r.state,detail:'Год '+r.year+'. Исходное значение: '+r.original_value+' '+r.unit+'. Текущая редакция: '+(r.current_value===null?'нет сопоставимого значения':r.current_value+' '+r.unit)+'. Причинная гипотеза не проверена.',href:'research-hypotheses.html#premise-recheck-'+r.id,priority:r.state==='retained'?3:1});
   }else{
    if(!cloudStates.has(r.state)||!text(r.question)||!text(r.test))throw Error('Некорректный черновик');
    add({id:r.id,title:r.question,state:r.state,detail:r.test,href:'cloud-research-followup.html',priority:3});
   }
  }
  return result;
 }
 function scenarioTasks(data){
  const cases={base:'Базовый эксперимент',investment:'Дополнительные инвестиции',import:'Сокращение импорта',capacity:'Сокращение резерва мощностей',joint:'Совместный стресс'};
  const strategies=['output','gap','maximin'];
  if(data.mode!=='deterministic_sensitivity'||data.balanceYear!==2021||data.rows.length!==5||new Set(data.rows.map(r=>r?.id)).size!==5||data.rows.some(r=>!Object.hasOwn(cases,r?.id)))throw Error('Некорректный сценарный отчёт');
  const tasks=[];
  for(const r of data.rows){
   const years=r.params?.years;
   if(!Number.isInteger(years)||years<1||years>15||!Array.isArray(r.variants)||r.variants.length!==3||new Set(r.variants.map(v=>v?.id)).size!==3||r.variants.some(v=>!strategies.includes(v?.id)))throw Error('Некорректные варианты');
   let limited=0,importLimited=false;const groups=new Set();
   for(const v of r.variants){
    if(!Array.isArray(v.periods)||v.periods.length!==years)throw Error('Некорректный горизонт');
    for(const [i,p] of v.periods.entries()){
     if(!p||p.period!==i+1||!Number.isFinite(p.share)||p.share<0||p.share>1+1e-8||typeof p.importBinding!=='boolean'||!Array.isArray(p.binding)||p.binding.length>25||p.binding.some(x=>!text(x)||x.length>200))throw Error('Некорректные ограничения');
     if(p.share<1-1e-8){limited++;importLimited||=p.importBinding;p.binding.forEach(x=>groups.add(x));}
    }
    if(!Number.isFinite(v.terminalShare)||Math.abs(v.terminalShare-v.periods.at(-1).share)>1e-8)throw Error('Несогласованный итог');
   }
   const detail='Неполное удовлетворение цели: '+limited+' из '+(years*3)+' сочетаний периода и стратегии. '+(importLimited?'Встречается связывающий импортный лимит. ':'')+(groups.size?'Связывающие группы: '+[...groups].slice(0,5).join(', ')+'. ':'')+'Проверить допущения и фактическую доступность ресурсов; это условный эксперимент, не прогноз.';
   tasks.push({id:'scenario-screen-'+r.id,title:cases[r.id],kind:'scenarios',state:limited?'scenario_constraint':'scenario_assumptions',detail,href:'automatic-scenarios.html',priority:limited?1:3});
  }
  tasks.push({id:'scenario-screen-unverified',title:'Трудовые, финансовые и физические ресурсы',kind:'scenarios',state:'needs_data',detail:'В автоматическом эксперименте эти ограничения не проверены. Уточнить данные и совместную ресурсную допустимость.',href:'horizon-feasibility.html',priority:1});
  return tasks;
 }
 const priorities={all:'Все задачи',urgent:'Высокий приоритет',normal:'Обычный приоритет',later:'Для наблюдения'};
 const priorityKeys={urgent:1,normal:2,later:3};
 function overview(rows){
  const counts={all:rows.length,urgent:0,normal:0,later:0};
  for(const r of rows){const key=Object.keys(priorityKeys).find(k=>priorityKeys[k]===r.priority);if(!key)throw Error('Некорректный приоритет');counts[key]++;}
  return counts;
 }
 function pageRows(rows,page=1,size=12){
  if(!Number.isInteger(page)||page<1||!Number.isInteger(size)||size<1||size>50)throw Error('Некорректная страница');
  const pages=Math.max(1,Math.ceil(rows.length/size)),current=Math.min(page,pages);
  return {page:current,pages,total:rows.length,rows:rows.slice((current-1)*size,current*size)};
 }
 function filter(rows,kind='all',state='all',query='',priority='all'){
  if(kind!=='all'&&!Object.hasOwn(sources,kind)||state!=='all'&&!Object.hasOwn(labels,state)||!Object.hasOwn(priorities,priority))throw Error('Некорректный фильтр');
  const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const q=norm(String(query)).trim().split(/\s+/).filter(Boolean);
  return rows.filter(r=>(priority==='all'||r.priority===priorityKeys[priority])&&(kind==='all'||kind===r.kind)&&(state==='all'||state===r.state)&&q.every(w=>norm(r.title+' '+r.detail).includes(w))).sort((a,b)=>a.priority-b.priority||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
 }
 function readFilters(params){
  const choice=(name,allowed)=>Object.hasOwn(allowed,params.get(name))?params.get(name):'all';
  return {kind:choice('queue-kind',kinds),state:choice('queue-state',labels),
   priority:choice('queue-priority',priorities),query:(params.get('queue-query')||'').slice(0,160)};
 }
 function writeFilters(params,filters){
  for(const [key,value] of Object.entries(filters)){
   const name='queue-'+key;
   if(key==='query'?!value:value==='all')params.delete(name);
   else params.set(name,value);
  }
 }
 function coverage(accepted){
  const checked=new Map();
  for(const entry of accepted){
   if(!entry||!Object.hasOwn(sources,entry.kind)||checked.has(entry.kind)||!Array.isArray(entry.rows)||entry.rows.some(r=>r?.kind!==entry.kind)||!(/^[a-f0-9]{64}$/.test(entry.sha256||'')))throw Error('Некорректный охват очередей');
   checked.set(entry.kind,entry);
  }
  return Object.keys(sources).map(kind=>{
   const e=checked.get(kind);
   return {kind,file:sources[kind],state:e?'verified':'unavailable',count:e?e.rows.length:null,sha256:e?e.sha256:null};
  });
 }
 function exportEvidence(row,coverageRows){
  const entry=coverageRows.find(e=>e.kind===row.kind&&e.state==='verified');
  if(!entry)throw Error('Нет проверенного источника задачи');
  const missing=coverageRows.filter(e=>e.state!=='verified').map(e=>e.file);
  return [entry.file,entry.sha256,missing.length?'partial':'complete',coverageRows.length-missing.length,coverageRows.length,missing.join(', ')];
 }
 return {sources,kinds,labels,collect,filter,verifyInputs,priorities,overview,pageRows,readFilters,writeFilters,coverage,exportEvidence};
})();
if(typeof module!=='undefined')module.exports=AnalystResearchQueue;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{
 const $=id=>document.getElementById(id),host=$('arq-rows'),status=$('arq-status'),kind=$('arq-kind'),state=$('arq-state'),query=$('arq-query'),count=$('arq-count'),reload=$('arq-reload');
 const summary=$('arq-overview'),reset=$('arq-reset'),pager=$('arq-pager'),prev=$('arq-prev'),next=$('arq-next'),pageLabel=$('arq-page');
 if(!host||!status||!kind||!state||!query||!count||!reload||!summary||!reset||!pager||!prev||!next||!pageLabel)return;
 const Q=AnalystResearchQueue;
 for(const [key,label] of Object.entries(Q.labels))state.append(new Option(label,key));
 const exp=$('arq-export'),sourceStatus=$('arq-source-status'),coveragePanel=$('arq-coverage');
 const initial=Q.readFilters(new URLSearchParams(location.search));
 kind.value=initial.kind;state.value=initial.state;query.value=initial.query;
 let rows=[],seq=0,priority=initial.priority,page=1,available=false,fingerprint='',coverageRows=Q.coverage([]);
 const sourceUrl=r=>{
  const url=new URL(r.href,location.href);
  if(typeof pinned!=='undefined'&&pinned)url.searchParams.set('snapshot',pinned);
  return url.href;
 };
 const draw=()=>{
  const counts=Q.overview(rows);
  for(const b of summary.querySelectorAll('button[data-priority]')){
   const k=b.dataset.priority;b.querySelector('strong').textContent=available?String(counts[k]):'—';b.disabled=!available;b.setAttribute('aria-pressed',String(k===priority));
  }
  reset.disabled=!available;
  const found=Q.filter(rows,kind.value,state.value,query.value,priority),p=Q.pageRows(found,page);
  page=p.page;const shown=p.rows;
  exp.disabled=!available||!found.length;
  exp.onclick=()=>csv('research-queue.csv',[
   ['Контур','Код задачи','Приоритет','Задача','Состояние','Следующее действие','Инструмент','Манифест','Исходный отчёт','SHA-256 отчёта','Охват','Проверено очередей','Всего очередей','Недоступные отчёты'],
   ...found.map(r=>[Q.kinds[r.kind],r.id,r.priority,r.title,Q.labels[r.state],r.detail,sourceUrl(r),fingerprint,...Q.exportEvidence(r,coverageRows)])
  ],fingerprint);
  const unavailable=coverageRows.find(e=>e.kind===kind.value&&e.state==='unavailable');
  count.textContent=!available?'Нет проверенных очередей.':unavailable?'Выбранная очередь недоступна; число задач неизвестно.':'Найдено '+found.length+' из '+rows.length+' записей в доступных очередях.';
  pager.hidden=p.pages<=1;prev.disabled=page<=1;next.disabled=page>=p.pages;pageLabel.textContent='Страница '+page+' из '+p.pages;
  host.replaceChildren();
  if(!shown.length){const p=document.createElement('p');p.textContent=!available?'Нет доступных проверенных отчётов.':unavailable?'Нет проверенного отчёта для выбранного контура.':'Нет задач по выбранным условиям в проверенных отчётах.';host.append(p);return;}
  const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();
  for(const title of ['Приоритет','Контур / задача','Состояние','Следующее действие']){const th=document.createElement('th');th.scope='col';th.textContent=title;h.append(th);}
  for(const r of shown){
   const tr=b.insertRow(),pCell=tr.insertCell(),task=tr.insertCell(),label=document.createElement('span'),title=document.createElement('strong');
   pCell.textContent=({1:'Высокий',2:'Обычный',3:'Наблюдение'})[r.priority];pCell.className='arq-priority arq-priority-'+r.priority;
   label.className='arq-kind-label';label.textContent=Q.kinds[r.kind];title.textContent=r.title;task.append(label,title);tr.insertCell().textContent=Q.labels[r.state];
   const td=tr.insertCell(),p=document.createElement('p'),a=document.createElement('a');p.textContent=r.detail;a.textContent='Открыть инструмент';
   a.href=sourceUrl(r);td.append(p,a);
  }
  host.append(t);
 };
 const read=async()=>{
  const token=++seq;reload.disabled=true;exp.disabled=true;available=false;summary.querySelectorAll('button').forEach(b=>b.disabled=true);reset.disabled=true;pager.hidden=true;[kind,state,query].forEach(e=>e.disabled=true);status.textContent='Проверяем опубликованные очереди…';host.replaceChildren();count.textContent='';sourceStatus?.replaceChildren();
  const accepted=[],missing=[];let receivedFingerprint='';
  try{
   const manifest=await Provenance.validateManifest(await load('data-manifest.json'));receivedFingerprint=manifest.data_fingerprint;
   await Promise.all(Object.entries(Q.sources).map(async([k,name])=>{
    try{const entry=await Provenance.get(manifest,name,root),d=entry.data;Q.verifyInputs(k,d,manifest);if(!/^[a-f0-9]{64}$/.test(entry.sha256||''))throw Error('Нет контрольной суммы');accepted.push({kind:k,rows:Q.collect(k,d),sha256:entry.sha256});}
    catch{missing.push(k);}
   }));
  }catch{missing.push(...Object.keys(Q.sources));}
  if(token!==seq)return;
  fingerprint=receivedFingerprint;
  coverageRows=Q.coverage(accepted);
  if(sourceStatus){sourceStatus.replaceChildren();for(const e of coverageRows){const li=document.createElement('li');li.textContent=Q.kinds[e.kind]+': '+(e.state==='verified'?'проверено, задач '+e.count:'отчёт недоступен, число задач неизвестно')+' · '+e.file;sourceStatus.append(li)}}
  if(coveragePanel&&missing.length)coveragePanel.open=true;
  rows=accepted.flatMap(x=>x.rows);available=!!accepted.length;page=1;
  status.textContent='Проверено '+accepted.length+' из '+Object.keys(Q.sources).length+' очередей'+(fingerprint?' · Срез '+fingerprint.slice(0,12):'')+'. '+(missing.length?'Недоступно: '+missing.map(k=>Q.kinds[k]).sort().join(', ')+'. ':'')+'Записи — задачи и результаты повторной сверки статистики; причинные гипотезы не подтверждены.';
  [kind,state,query].forEach(e=>e.disabled=!accepted.length);reload.disabled=false;draw();
 };
 const changed=()=>{
  page=1;draw();
  const url=new URL(location.href);
  Q.writeFilters(url.searchParams,{kind:kind.value,state:state.value,query:query.value,priority});
  if(url.href!==location.href)history.replaceState(history.state,'',url);
 };
 kind.onchange=changed;state.onchange=changed;query.oninput=changed;
 summary.addEventListener('click',e=>{const b=e.target.closest('button[data-priority]');if(!b||b.disabled||!Object.hasOwn(Q.priorities,b.dataset.priority))return;priority=b.dataset.priority;changed();});
 reset.onclick=()=>{kind.value='all';state.value='all';query.value='';priority='all';changed();};
 prev.onclick=()=>{page=Math.max(1,page-1);draw();};next.onclick=()=>{page++;draw();};reload.onclick=read;read();
});
