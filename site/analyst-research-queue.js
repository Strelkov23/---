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
 function filter(rows,kind='all',state='all',query=''){
  if(kind!=='all'&&!Object.hasOwn(sources,kind)||state!=='all'&&!Object.hasOwn(labels,state))throw Error('Некорректный фильтр');
  const norm=s=>s.toLocaleLowerCase('ru').replace(/ё/g,'е');
  const q=norm(String(query)).trim().split(/\s+/).filter(Boolean);
  return rows.filter(r=>(kind==='all'||kind===r.kind)&&(state==='all'||state===r.state)&&q.every(w=>norm(r.title+' '+r.detail).includes(w))).sort((a,b)=>a.priority-b.priority||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
 }
 return {sources,kinds,labels,collect,filter,verifyInputs};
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
    try{const d=(await Provenance.get(manifest,name,root)).data;Q.verifyInputs(k,d,manifest);accepted.push({kind:k,rows:Q.collect(k,d)});}
    catch{missing.push(k);}
   }));
  }catch{missing.push(...Object.keys(Q.sources));}
  if(token!==seq)return;
  rows=accepted.flatMap(x=>x.rows);
  status.textContent='Проверено '+accepted.length+' из '+Object.keys(Q.sources).length+' очередей'+(fingerprint?' · Срез '+fingerprint:'')+'. '+(missing.length?'Недоступно: '+missing.map(k=>Q.kinds[k]).sort().join(', ')+'. ':'')+'Записи — задачи и результаты повторной сверки статистики; причинные гипотезы не подтверждены.';
  [kind,state,query].forEach(e=>e.disabled=!accepted.length);reload.disabled=false;draw();
 };
 kind.onchange=draw;state.onchange=draw;query.oninput=draw;reload.onclick=read;read();
});
