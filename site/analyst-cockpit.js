/* Analyst cockpit: separate evidence scopes and local terminal versions. */
const AnalystCockpit=(()=>{
 const R=typeof module!=='undefined'?require('./plan-register.js'):PlanRegister;
 const P=typeof module!=='undefined'?require('./public-plan-fact.js'):PublicPlanFact;
 function summarize(plans,groups,official,year){
  R.validateRegister(plans);
  if(!Number.isInteger(year)||year<1991||year>2100)throw Error('Некорректный год');
  const parents=new Set(plans.map(p=>p.parent).filter(Boolean)),active=plans.filter(p=>!parents.has(p.id));
  const rows=active.map(p=>{const c=R.compare(p,groups),r=c.rows.find(v=>v.year===year);
   return {id:p.id,name:p.name,title:p.series.title,unit:p.series.unit,year,target:r?.value??null,fact:r?.fact??null,deviation:r?.deviation??null,status:r?r.status:'Вне траектории',baselineRevision:c.baselineRevision,source:p.series.source};});
  const goals=P.goals(official).filter(r=>r.year===year);
  const counts=(a,met,miss,off)=>({total:a.length,met:a.filter(r=>r.status===met).length,deviation:a.filter(r=>r.status==='Отклонение'||r.status==='Отклонение от цели').length,missing:a.filter(r=>miss.includes(r.status)).length,outside:a.filter(r=>r.status===off).length});
  return {rows,goals,local:counts(rows,'Цель достигнута',['Нет факта','Несовместимый ряд'],'Вне траектории'),public:counts(goals,'Цель достигнута',['Нет факта'],'Вне траектории'),versions:plans.length};
 }
 const statusKey=s=>s==='Цель достигнута'?'met':s==='Отклонение'||s==='Отклонение от цели'?'deviation':s==='Нет факта'||s==='Несовместимый ряд'?'missing':s==='Вне траектории'?'outside':'unknown';
 function filterRows(rows,{status='all',query=''}={}){
  if(!['all','met','deviation','missing','outside'].includes(status)||typeof query!=='string')throw Error('Некорректный фильтр');
  const tokens=query.toLocaleLowerCase('ru').replace(/ё/g,'е').trim().split(/\s+/).filter(Boolean);
  return rows.filter(r=>(status==='all'||statusKey(r.status)===status)&&tokens.every(t=>[r.name,r.title,r.unit,r.id,r.status].map(x=>String(x??'')).join(' ').toLocaleLowerCase('ru').replace(/ё/g,'е').includes(t)));
 }
 function autonomy(reports){
  const valid=d=>d?.schema===1&&typeof d.built==='string'&&Number.isFinite(Date.parse(d.built));
  const result=[];
  const item=(id,title,href,metric,detail,state,built)=>result.push({id,title,href,metric,detail,state,built});
  const missing=(id,title,href)=>item(id,title,href,'—','Отчёт ещё не опубликован или не удалось проверить его целостность.','waiting',null);
  const a=reports.agents;
  if(valid(a)&&Array.isArray(a.agents)&&a.agents.length&&new Set(a.agents.map(r=>r.id)).size===a.agents.length&&a.agents.every(r=>['ok','attention','waiting'].includes(r.state))){
   const ok=a.agents.filter(r=>r.state==='ok').length;
   item('agents','Исследовательские агенты','#economic-ai-agents',ok+' / '+a.agents.length,'Модулей со статусом готовности. Остальные требуют внимания или данных.',ok===a.agents.length?'ready':'review',a.built);
  }else missing('agents','Исследовательские агенты','#economic-ai-agents');
  const w=reports.statistics;
  if(valid(w)&&w.rows&&typeof w.rows==='object'&&!Array.isArray(w.rows)&&Object.values(w.rows).every(r=>r&&r.values&&typeof r.values==='object'&&!Array.isArray(r.values))){
   const rows=Object.values(w.rows),pop=rows.filter(r=>Object.keys(r.values).length>0).length;
   item('statistics','Новые статистические ряды','statistical-discovery.html',String(pop),'С данными из '+rows.length+' кандидатов. Пригодность для модели проверяется отдельно.',pop?'ready':'waiting',w.built);
  }else missing('statistics','Новые статистические ряды','statistical-discovery.html');
  const l=reports.literature;
  if(valid(l)&&l.rows&&typeof l.rows==='object'&&!Array.isArray(l.rows)){
   const n=Object.keys(l.rows).length;
   item('literature','Открытая научная база','open-research.html',String(n),'Записей DOAJ; библиографические сведения, не прочитанные полные тексты.',n?'ready':'waiting',l.built);
  }else missing('literature','Открытая научная база','open-research.html');
  const v=reports.scenarios;
  if(valid(v)&&v.mode==='deterministic_sensitivity'&&Array.isArray(v.rows)&&v.rows.length&&v.rows.every(r=>Array.isArray(r.variants))){
   const n=v.rows.reduce((x,r)=>x+r.variants.length,0);
   item('scenarios','Автоматические сценарии','automatic-scenarios.html',String(n),'Условных расчётных альтернатив в '+v.rows.length+' экспериментах. Не прогноз.',n?'ready':'waiting',v.built);
  }else missing('scenarios','Автоматические сценарии','automatic-scenarios.html');
  const c=reports.cloud;
  const labels={generated:'Сформирован новый черновик',not_scheduled:'Облачный запрос не выполнялся в этой сборке',no_evidence:'Нет подходящих материалов',endpoint_not_approved:'Адрес модели не разрешён',unavailable_or_rejected:'Ответ недоступен или отклонён'};
  if(valid(c)&&Object.hasOwn(labels,c.status)&&(!c.draft||Array.isArray(c.draft.rows)&&Number.isFinite(Date.parse(c.draft.generated)))){
   const cycle=c.last_cycle,hasCycle=cycle&&['generated','no_evidence','endpoint_not_approved','unavailable_or_rejected'].includes(cycle.status)&&Number.isFinite(Date.parse(cycle.at))&&Date.parse(cycle.at)<=Date.parse(c.built);
   const effective=c.status==='not_scheduled'&&hasCycle?cycle.status:c.status;
   const n=c.draft?.rows.length??0,latest=effective==='generated'&&n>0;
   const reasons={input_budget:'Материалы превышают лимит запроса',rate_limited:'Временное ограничение запросов',gateway_rejected:'Сервис отклонил запрос',gateway_unavailable:'Сервис недоступен',gateway_disabled:'Генерация отключена',gateway_not_found:'Адрес сервиса не найден',gateway_forbidden:'Доступ не разрешён',gateway_preflight_forbidden:'Отклонена проверка доступности',gateway_inference_forbidden:'Отклонён запрос генерации',gateway_status_invalid:'Состояние сервиса не подтверждено',timeout:'Сервис не ответил вовремя',incomplete_response:'Модель не завершила ответ',invalid_response:'Ответ не прошёл контроль',invalid_envelope:'Неожиданный формат сервиса',invalid_draft_json:'Некорректный JSON модели',invalid_draft_schema:'Неверная структура черновика',invalid_draft_reference:'Недопустимый источник черновика',invalid_draft_content:'Текст не прошёл контроль',unexpected_failure:'Цикл не завершён'};
   const reason=effective==='unavailable_or_rejected'&&hasCycle&&cycle.status===effective&&Object.hasOwn(reasons,cycle.reason)?' · '+reasons[cycle.reason]:'';
   item('cloud','Облачные исследования','cloud-research-drafts.html',String(n),labels[effective]+reason+(c.status==='not_scheduled'&&hasCycle?' · Последний цикл: '+cycle.at.slice(0,10):'')+(c.draft?'. Дата черновика: '+c.draft.generated.slice(0,10)+'. Не проверенный научный вывод.':'. Сохранённого черновика нет.'),latest?'ready':effective==='unavailable_or_rejected'||effective==='endpoint_not_approved'?'review':'waiting',c.built);
  }else missing('cloud','Облачные исследования','cloud-research-drafts.html');
  const k=reports.calibration;
  if(valid(k)&&Array.isArray(k.rows)&&k.rows.length===3&&new Set(k.rows.map(r=>r.id)).size===3&&k.rows.every(r=>['output','gap','maximin'].includes(r.id)&&['assumption_sensitive','no_variation_in_grid'].includes(r.state)&&r.admission==='not_admitted'&&Number.isFinite(r.sensitivity_span_pp)&&r.sensitivity_span_pp>=0)){
   const n=k.rows.filter(r=>r.state==='assumption_sensitive').length;
   item('calibration','Калибровка моделей','calibration-centre.html',n+' / 3','Стратегий чувствительны к допущениям в проверенной сетке. Коэффициенты не допущены автоматически.',n?'review':'ready',k.built);
  }else missing('calibration','Калибровка моделей','calibration-centre.html');
  return result;
 }
 function filterAutonomy(cards,mode='all'){
  if(!['all','review','waiting','ready'].includes(mode))throw Error('Некорректный фильтр');
  return cards.filter(r=>mode==='all'||r.state===mode);
 }
 return {summarize,filterRows,statusKey,autonomy,filterAutonomy};
})();
if(typeof module!=='undefined')module.exports=AnalystCockpit;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),status=$('ac-status');if(!status)return;
 const fmt=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumSignificantDigits:8}):'—';
 const table=(host,headers,rows)=>{if(!rows.length){host.replaceChildren(node('p','Нет позиций по выбранным условиям.'));return;}const t=node('table',''),h=t.createTHead().insertRow(),b=t.createTBody();for(const v of headers){const th=node('th',v);th.scope='col';h.append(th)}for(const r of rows){const tr=b.insertRow();for(const v of r){const td=tr.insertCell();td.textContent=v??'—'}}host.replaceChildren(t)};
 function panel(host,c,scope){
  const names=[['met','Достигнуто'],['deviation','Отклонение'],['missing','Нет факта / несовместимо'],['outside','Вне траектории']];
  const bar=node('div','');bar.className='ac-bar';bar.setAttribute('aria-hidden','true');
  for(const [key] of names){const s=node('span','');s.dataset.kind=key;s.style.flexGrow=String(c[key]);s.hidden=!c[key];bar.append(s)}
  const legend=node('div','');legend.className='ac-legend';for(const [key,label] of names){const item=node('button','');item.type='button';item.dataset.kind=key;item.setAttribute('aria-label',label+': '+c[key]+' — показать позиции');item.setAttribute('aria-pressed',String($('ac-scope').value===scope&&$('ac-filter').value===key));item.append(node('b',String(c[key])),node('small',label));item.onclick=()=>{$('ac-scope').value=scope;$('ac-filter').value=key;drawCurrent();};legend.append(item)}
  host.replaceChildren(node('strong',String(c.total)),node('p','Позиций в выбранном срезе'),bar,legend);
 }
 let drawCurrent=()=>{};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json'));
  const [obs,official]=await Promise.all(['normalized-observations.json','annual-goals.json'].map(n=>Provenance.get(manifest,n,root)));
  const groups=PlanRegister.facts(obs.data);let plans=[],localOK=true;
  try{plans=PlanRegister.validateRegister(JSON.parse(localStorage.getItem('economic-plan-register-v1')||'[]'))}catch(e){localOK=false}
  const years=[...new Set([...official.data.rows.map(r=>r.year),...plans.flatMap(p=>p.targets.map(t=>t.year))])].sort((a,b)=>a-b),pick=$('ac-year');
  pick.replaceChildren(...years.map(y=>new Option(String(y),String(y))));
  const last=years.filter(y=>y<new Date().getFullYear()).at(-1);if(last!==undefined)pick.value=String(last);
  $('ac-version').textContent=manifest.data_fingerprint.slice(0,12);$('ac-snapshot').textContent=official.data.reviewed||'не указана';
  const scope=$('ac-scope'),filter=$('ac-filter'),query=$('ac-query'),reset=$('ac-reset'),exp=$('ac-export');
  [pick,scope,filter,query,reset].forEach(el=>{el.disabled=!years.length});
  function draw(){
   try{const r=AnalystCockpit.summarize(plans,groups,official.data,Number(pick.value));
    panel($('ac-local'),r.local,'local');panel($('ac-public'),r.public,'public');
    $('ac-versions').textContent=localOK?String(r.versions):'Недоступно';$('ac-local-note').textContent=localOK?'Последние версии каждой ветви. Независимые планы учитываются отдельно.':'Локальный реестр повреждён или недоступен; нулевые счётчики не отражают его состояние.';
    if(!localOK)$('ac-local').replaceChildren(node('p','Локальные цели недоступны.'));
    const showLocal=scope.value!=='public',showPublic=scope.value!=='local',opts={status:filter.value,query:query.value},local=showLocal&&localOK?AnalystCockpit.filterRows(r.rows,opts):[],pub=showPublic?AnalystCockpit.filterRows(r.goals,opts):[];
    $('ac-local-results').hidden=!showLocal;$('ac-public-results').hidden=!showPublic;
    table($('ac-table'),['Цель','Показатель','Единица','План','Факт','Отклонение','Статус'],local.map(v=>[v.name,v.title,v.unit,fmt(v.target),fmt(v.fact),fmt(v.deviation),v.status]));
    if(showLocal&&!localOK)$('ac-table').replaceChildren(node('p','Локальный реестр недоступен.'));
    table($('ac-public-table'),['Показатель','Единица','План','Факт','Статус'],pub.map(v=>[v.title,v.unit,fmt(v.plan),fmt(v.actual),v.status]));
    $('ac-result-count').textContent=(showLocal?(localOK?'Мои планы: '+local.length+' из '+r.rows.length:'Мои планы: недоступны'):'')+(showLocal&&showPublic?' · ':'')+(showPublic?'Государственные цели: '+pub.length+' из '+r.goals.length:'');
    exp.disabled=!local.length&&!pub.length;
    const safe=v=>typeof v==='string'&&/^[\s]*[=+@-]/.test(v)?"'"+v:v;
    exp.onclick=()=>csv('analyst-cockpit-'+pick.value+'.csv',[['Контур','Год','Код','Цель','Показатель','Единица','План','Факт','Статус','Источник плана','Источник факта','Манифест'],...local.map(v=>['Локальный',v.year,v.id,v.name,v.title,v.unit,v.target,v.fact,v.status,'',v.source,manifest.data_fingerprint]),...pub.map(v=>['Государственный',v.year,v.id,'',v.title,v.unit,v.plan,v.actual,v.status,v.plan_source,v.actual_source,manifest.data_fingerprint])].map(row=>row.map(safe)));
    status.textContent='Срез '+pick.value+' · проверен манифест данных. Счётчики отражают позиции, а не эффективность экономики.';
   }catch(e){exp.disabled=true;status.textContent='Срез недоступен. Проверьте год и данные.'}
  }
  drawCurrent=draw;[pick,scope,filter].forEach(el=>{el.onchange=draw});query.oninput=draw;reset.onclick=()=>{scope.value='all';filter.value='all';query.value='';draw()};if(years.length)draw();else status.textContent='Нет доступных годов наблюдения.';
 }catch(e){status.textContent='Проверенные данные недоступны. Откройте контроль свежести данных.'}
});
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const host=document.getElementById('ac-autonomy-cards'),status=document.getElementById('ac-autonomy-status'),reload=document.getElementById('ac-autonomy-reload');if(!host||!status||!reload)return;
 const add=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 const filter=document.getElementById('ac-autonomy-filter'),count=document.getElementById('ac-autonomy-count');
 let seq=0,cards=[];
 const quick=[...document.querySelectorAll('#ac-quick-grid button[data-ac-quick]')],quickCaption=document.getElementById('ac-quick-caption');
 const drawQuick=verified=>{
  for(const b of quick){
   b.querySelector('strong').textContent=verified?String(cards.filter(r=>r.state===b.dataset.acQuick).length):'—';
   b.disabled=!verified||!filter;
  }
  if(quickCaption)quickCaption.textContent=verified?'Состояние '+cards.length+' модулей по опубликованному архиву; не индикатор работы в реальном времени.':'Архив не подтверждён. Сводка недоступна.';
 };
 for(const b of quick)b.onclick=()=>{
  if(!filter||b.disabled)return;
  filter.value=b.dataset.acQuick;draw();
  filter.focus({preventScroll:true});
  filter.scrollIntoView({block:'center'});
 };
 const draw=()=>{
  host.replaceChildren();
  const shown=AnalystCockpit.filterAutonomy(cards,filter?.value||'all');
  if(count)count.textContent='Показано '+shown.length+' из '+cards.length+' · требуют проверки: '+cards.filter(r=>r.state==='review').length+' · ожидание: '+cards.filter(r=>r.state==='waiting').length;
  if(!shown.length)add(host,'p','Нет модулей с выбранным статусом.');
  for(const r of shown){
   const card=add(host,'article','');card.className='ac-auto-card';card.dataset.state=r.state;
   const head=add(card,'div','');head.className='ac-auto-head';add(head,'h3',r.title);add(head,'span',({ready:'Получено',review:'Проверить',waiting:'Ожидание'})[r.state]);
   add(card,'strong',r.metric);add(card,'p',r.detail);
   if(r.built)add(card,'small','Срез: '+r.built.slice(0,10)+' UTC');
   const a=add(card,'a','Открыть отчёт');const url=new URL(r.href,location.href);if(typeof pinned!=='undefined'&&pinned)url.searchParams.set('snapshot',pinned);a.href=url.href;
  }
 };
 if(filter)filter.onchange=draw;
 const read=async()=>{
  const token=++seq;reload.disabled=true;status.textContent='Проверяем отчёты опубликованного снимка…';
  for(const b of quick){b.disabled=true;b.querySelector('strong').textContent='—'}
  if(quickCaption)quickCaption.textContent='Проверяем опубликованные отчёты…';
  let reports={},manifest=null;
  try{
   manifest=await Provenance.validateManifest(await load('data-manifest.json'));
   const sources={agents:'economic-ai-agents.json',statistics:'economic-ai-discovery.json',literature:'economic-doaj-discovery.json',scenarios:'automatic-scenarios.json',cloud:'cloud-research-drafts.json',calibration:'calibration-research.json'};
   const settled=await Promise.allSettled(Object.entries(sources).map(async([key,name])=>[key,(await Provenance.get(manifest,name,root)).data]));
   reports=Object.fromEntries(settled.filter(x=>x.status==='fulfilled').map(x=>x.value));
  }catch{}
  if(token!==seq)return;
  cards=AnalystCockpit.autonomy(reports);draw();drawQuick(!!manifest&&Object.keys(reports).length>0);
  if(filter)filter.disabled=false;
  status.textContent=manifest?'Проверено отчётов: '+Object.keys(reports).length+' из '+cards.length+'. Данные архива, не состояние процессов в реальном времени.':'Архив не удалось проверить. Результаты не подтверждены.';
  reload.disabled=false;
 };
 reload.onclick=read;read();
});

// Store each news check separately so concurrent saves in different tabs coexist.
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{
 const host=document.getElementById('ac-news-items');
 if(!host)return;
 if(location.hash==='#ac-news-checks')document.getElementById('ac-news-checks').open=true;
 const prefix='economic-news-check-v1:';
 function render(){
  host.replaceChildren();
  const records=[];
  try{
   for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(!key?.startsWith(prefix))continue;
    try{
     const item=JSON.parse(localStorage.getItem(key));
     if(typeof item?.title==='string'&&/^https?:\/\//i.test(item.url))records.push({key,item});
    }catch{continue}
   }
  }catch{host.textContent='Локальное хранилище недоступно.';return}
  if(!records.length){
   const map=node('a','Открыть карту новостей');
   map.href='news-map.html';
   host.append('В карточке новости выберите «Проверить по данным» и сохраните материал. ',map);
   return;
  }
  records.sort((a,b)=>String(b.item.date).localeCompare(String(a.item.date)));
  for(const {key,item} of records){
   const article=node('article',''),news=node('a',item.title);
   news.href=item.url;
   news.target='_blank';
   news.rel='noopener noreferrer';
   article.append(node('small',item.publisher+' · '+item.date),node('h3',''));
   article.lastChild.append(news);
   article.append(node('p',item.limit));
   if(item.summary)article.append(node('p',item.summary));
   if(item.credit)article.append(node('p',item.credit));
   if(/^https?:\/\//i.test(item.source)){
    const source=node('a','Исходная таблица');
    source.href=item.source;
    article.append(source);
   }
   if(item.route&&/^[a-f0-9]{40}$/i.test(item.version)){
    try{
     const url=new URL(item.route);
     if(url.origin===location.origin&&url.pathname===new URL('economic-map.html',location.href).pathname){
      const chart=node('a','Ряд на дату сохранённой сборки');
      url.searchParams.set('snapshot',item.version);
      chart.href=url.href;
      article.append(' · ',chart);
     }
    }catch{}
   }
   const remove=node('button','Удалить из подборки');
   remove.type='button';
   remove.onclick=()=>{
    try{localStorage.removeItem(key);render()}
    catch{remove.textContent='Не удалось удалить запись'}
   };
   article.append(node('p','Версия данных · '+String(item.fingerprint).slice(0,16)),remove);
   host.append(article);
  }
 }
 window.addEventListener('storage',event=>{if(!event.key||event.key.startsWith(prefix))render()});
 render();
});
