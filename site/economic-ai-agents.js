/* Compact control surface for the published agent snapshot. No background execution. */
const AgentConsole=(()=>{
 const states=['ok','attention','waiting'],taskStates=['ready_for_review','blocked','needs_data'];
 function summarize(d){
  if(d?.schema!==1||!Array.isArray(d.agents)||!d.agents.length||!['scheduled_refresh','offline_build'].includes(d.mode)||!Number.isFinite(Date.parse(d.built)))throw Error('Invalid agent snapshot');
  const ids=new Set(),counts={ok:0,attention:0,waiting:0};
  const agents=d.agents.map(a=>{if(typeof a.id!=='string'||!/^[a-z0-9-]+$/.test(a.id)||ids.has(a.id)||!states.includes(a.state))throw Error('Invalid agent');ids.add(a.id);counts[a.state]++;return {id:a.id,state:a.state};});
  const q=d.research_queue;
  let tasks=null;
  if(q?.schema===1&&q.mode==='recommendations_only'&&Array.isArray(q.tasks)){
   const seen=new Set();tasks=q.tasks.map(t=>{if(typeof t.id!=='string'||seen.has(t.id)||!ids.has(t.owner)||!taskStates.includes(t.state)||!Number.isInteger(t.priority)||t.priority<1||typeof t.title!=='string'||!t.title||!Array.isArray(t.blockers)||t.blockers.some(k=>!ids.has(k)))throw Error('Invalid task');seen.add(t.id);return {id:t.id,owner:t.owner,state:t.state,priority:t.priority,title:t.title,href:typeof t.href==='string'&&/^[a-z0-9-]+\.(?:html(?:#[a-z0-9-]+)?|json)$/.test(t.href)?t.href:null,blockers:t.blockers};}).sort((a,b)=>a.priority-b.priority||a.id.localeCompare(b.id));
  }
  return {agents,counts,tasks,built:d.built,mode:d.mode};
 }
 function select(report,filter='all',owner='all'){
  if(!['all',...taskStates].includes(filter)||owner!=='all'&&!report.agents.some(a=>a.id===owner))throw Error('Invalid filter');
  return report.tasks===null?null:report.tasks.filter(t=>(filter==='all'||t.state===filter)&&(owner==='all'||t.owner===owner));
 }
 return {summarize,select};
})();
if(typeof module!=='undefined')module.exports=AgentConsole;
/* Autonomous report: no model inference, all text rendered safely. */
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",async()=>{
 const $=id=>document.getElementById("eaia-"+id);if(!$("status"))return;
 const add=(p,t,v)=>{const e=document.createElement(t);e.textContent=v;p.append(e);return e};
 const labels={coverage:"Статистическое покрытие",discovery:"Поиск новых показателей",quality:"Контроль источников",research:"Научные публикации и новости",forecast:"Оценка прогнозов",search:"Охват поисковой системы",diagnostics:"Маршруты макродиагностики",planning:"Подготовка сценариев"};
 const states={ok:"Отчёт сформирован",attention:"Требует внимания",waiting:"Ожидает данных"};
 try{const m=await Provenance.validateManifest(await load("data-manifest.json"));const d=(await Provenance.get(m,"economic-ai-agents.json",root)).data;
 if(d.schema!==1||!Array.isArray(d.agents))throw Error("Schema");
 $("status").textContent="Автоматический обзор · "+d.built+" · "+(d.mode==="scheduled_refresh"?"сборка с обновлением":"офлайн-сборка");
 const report=AgentConsole.summarize(d),host=$("cards"),consolePanel=document.createElement("section");
 consolePanel.id="eaia-control";consolePanel.className="ac-shell";consolePanel.style.cssText="grid-column:1/-1;margin:0;padding:1rem;min-width:0";
 host.before(consolePanel);
 add(consolePanel,"p","АВТОМАТИЧЕСКИЙ КОНТУР / СОСТОЯНИЕ").className="ac-eyebrow";
 add(consolePanel,"h3","Пульт исследовательских агентов");
 add(consolePanel,"p","Проверенный снимок: "+new Date(report.built).toLocaleString("ru-RU")+" · "+(report.mode==="scheduled_refresh"?"сборка с обновлением":"офлайн-сборка")+". Это не индикатор работающей в данный момент нейросети.");
 const metrics=add(consolePanel,"div","");metrics.className="ac-grid";metrics.style.gridTemplateColumns="repeat(auto-fit,minmax(min(150px,100%),1fr))";
 const controls=add(consolePanel,"div","");controls.className="ac-toolbar";
 const owner=add(add(controls,"label","Модуль"),"select","");owner.id="eaia-control-owner";owner.add(new Option("Все модули","all"));
 for(const a of report.agents)owner.add(new Option(labels[a.id]||a.id,a.id));
 const filter=add(add(controls,"label","Статус задачи"),"select","");filter.id="eaia-control-filter";
 const taskLabels={ready_for_review:"Готова к рассмотрению",blocked:"Заблокирована",needs_data:"Нужны данные"};
 filter.add(new Option("Все статусы","all"));for(const [k,v] of Object.entries(taskLabels))filter.add(new Option(v,k));
 const reset=add(controls,"button","Сбросить");reset.type="button";reset.id="eaia-control-reset";
 const cards=add(consolePanel,"div","");cards.className="ac-route";cards.style.gridTemplateColumns="repeat(auto-fit,minmax(min(180px,100%),1fr))";
 add(consolePanel,"h3","Приоритетные задачи");const queueResults=add(consolePanel,"div","");queueResults.id="eaia-control-tasks";queueResults.setAttribute("aria-live","polite");
 const count=add(consolePanel,"p","");count.id="eaia-control-count";count.setAttribute("role","status");
 for(const [key,label] of [["ok","Отчёт сформирован"],["attention","Требует внимания"],["waiting","Ожидает данных"]]){
  const tile=add(metrics,"article","");tile.className="ac-panel";add(tile,"small",label);add(tile,"strong",String(report.counts[key]));tile.style.margin="0";
 }
 for(const a of report.agents){
  const link=add(cards,"a","");link.href="#eaia-agent-"+a.id;add(link,"b",labels[a.id]||a.id);add(link,"small",states[a.state]);
  link.addEventListener("click",()=>{const panel=document.getElementById("eaia-agent-"+a.id);if(panel){panel.open=true;}});
 }
 function drawTasks(){
  queueResults.replaceChildren();const tasks=AgentConsole.select(report,filter.value,owner.value);
  if(tasks===null){count.textContent="Очередь недоступна.";return;}
  count.textContent="Показано "+tasks.length+" из "+report.tasks.length+" задач. Это рекомендации, не запущенные задания.";
  if(!tasks.length){add(queueResults,"p","Нет задач по выбранным условиям. Это не доказывает отсутствие экономических рисков.");return;}
  for(const t of tasks){const item=add(queueResults,"article","");item.className="ac-panel";item.style.margin=".5rem 0";add(item,"small","Приоритет "+t.priority+" · "+taskLabels[t.state]);add(item,"h4",t.title);add(item,"p",labels[t.owner]||t.owner);if(t.blockers.length)add(item,"p","Предварительные проверки: "+t.blockers.map(k=>labels[k]||k).join(", "));if(t.href){const link=add(item,"a","Открыть инструмент");link.href=t.href;add(item,"span"," · ");}const link=add(item,"a","Отчёт модуля");link.href="#eaia-agent-"+t.owner;link.addEventListener("click",()=>{const p=document.getElementById("eaia-agent-"+t.owner);if(p)p.open=true;});}
 }
 owner.onchange=filter.onchange=drawTasks;reset.onclick=()=>{owner.value="all";filter.value="all";drawTasks()};drawTasks();
 const continuity=d.continuity;const continuityRows=new Map((continuity?.rows||[]).map(r=>[r.id,r]));
 if(continuity)add($("cards"),"p",continuity.baseline==="verified"?"Сопоставление с предыдущим проверенным отчётом.":"История состояний начинается заново: предыдущий отчёт "+(continuity.baseline==="missing"?"отсутствует.":"не прошёл проверку."));
 const history=d.preflight_history;
 if(history?.schema===1&&Array.isArray(history.snapshots)){
  const section=add($("cards"),"details","");section.className="ac-panel";add(section,"summary","История автоматических проверок · "+history.snapshots.length+" снимков");
  add(section,"p","Журнал читаемости входных файлов, а не доказательство корректности статистики или завершения исследования. Хеши отражают байты на момент проверки.");
  for(const snapshot of history.snapshots){
   const item=add(section,"details","");const c=snapshot.counts;
   add(item,"summary",snapshot.checked+" · читаются "+c.inputs_readable+" · недоступны "+c.inputs_unavailable+" · отложены "+c.deferred);
   add(item,"p",snapshot.mode==="scheduled_refresh"?"Сборка с обновлением":"Офлайн-сборка");
   for(const r of snapshot.rows){const box=add(item,"div","");add(box,"strong",r.id+" · "+r.status);for(const f of r.files)add(box,"p",f.name+" · "+f.status+(f.sha256?" · SHA-256 "+f.sha256:""));}
  }
 }
 const memory=d.signal_memory;
 if(memory?.schema===1&&Array.isArray(memory.rows)){
  const section=add($("cards"),"details","");section.className="ac-panel";add(section,"summary","Динамика макроэкономических сигналов");add(section,"p",memory.note);
  add(section,"p",memory.previous_built?"Предыдущий проверенный отчёт: "+memory.previous_built:"Первичный снимок — изменения не установлены.");
  const names={initial:"Первичная запись",new_signal:"Новый сигнал",persistent:"Сохраняющийся сигнал",cleared:"Сигнал снят",lost_observation:"Наблюдение недоступно",ordinary:"Обычное состояние",unavailable:"Сравнение недоступно",method_changed:"Методика изменилась",period_changed:"Период изменился"};
  for(const r of memory.rows){const box=add(section,"details","");add(box,"summary",r.title+" · "+names[r.transition]);add(box,"p",(r.year??"нет периода")+" · "+(r.value===null?"нет наблюдения":r.value+" "+r.unit));if(r.revision_delta!==null)add(box,"p","Изменение значения того же периода: "+r.revision_delta.toPrecision(5)+" "+r.unit);}
  if(memory.removed_ids.length)add(section,"p","Исключённые диагностические записи (не снятые сигналы): "+memory.removed_ids.join(", "));
 }
 const dossiers=d.signal_dossiers;
 if(dossiers?.schema===1&&Array.isArray(dossiers.rows)){
  const section=add($("cards"),"article","");section.className="ac-panel";add(section,"h3","Исследовательские досье по сигналам");add(section,"p",dossiers.note);
  const labels={ready_for_review:"Готово к рассмотрению",check_inputs:"Сначала сверить данные",refresh_first:"Сначала обновить данные",needs_data:"Нужны данные или история",unmatched_route:"Маршрут не подтверждён",review_transition:"Проверить изменение сигнала"};
  if(!dossiers.rows.length)add(section,"p","Нет досье по текущим сигналам; это не доказывает отсутствие экономических проблем.");
  for(const r of dossiers.rows){
   const item=add(section,"details","");add(item,"summary",r.title+" · "+labels[r.state]);add(item,"p",(r.year??"нет периода")+" · "+(r.value===null?"нет данных":r.value+" "+r.unit));add(item,"p","Методика: "+r.formula+" · "+r.limit);add(item,"p","Исходные ряды: "+r.codes.join(", "));
   for(const href of r.sources){if(/^https?:\/\//.test(href)){const link=add(item,"a","Первичный ряд");link.href=href;link.rel="noopener noreferrer";add(item,"p","");}}
   if(r.route){add(item,"p",r.route.title+" · "+r.route.action);if(/^[a-z0-9-]+\.html(?:#[a-z0-9-]+)?$/.test(r.route.href)){const link=add(item,"a","Открыть инструмент планирования");link.href=r.route.href;}}
  }
 }
 const literature=d.literature_dossiers;
 if(literature?.schema===1&&Array.isArray(literature.rows)){
  const section=add($("cards"),"article","");section.className="ac-panel";section.id="eaia-literature-dossiers";
  section.style.cssText="min-width:0;max-width:100%;overflow-wrap:anywhere";
  add(section,"h3","Научно-исследовательский агент");add(section,"p",literature.note);
  add(section,"p","Уникальных библиографических записей: "+literature.unique_valid+" из "+literature.catalogue+"; связанных с маршрутами: "+literature.mapped_papers+". Темы пересекаются.");
  const label=add(section,"label","Тема ");const pick=add(label,"select","");pick.id="eaia-literature-pick";pick.style.cssText="display:block;width:100%;min-width:0;max-width:100%";
  pick.replaceChildren(...literature.rows.map((r,i)=>new Option(r.topic+" · "+r.matched,String(i))));
  const result=add(section,"div","");result.id="eaia-literature-result";let active=null;
  const states={no_papers:"Нет публикаций по этому маршруту",check_inputs:"Требуется проверить наличие исходных рядов",review_full_text:"Требуется изучить полный текст"};
  const inputStates={observed:"Есть наблюдения",no_observations:"Нет наблюдений",missing:"Ряд отсутствует",ambiguous:"Неоднозначный ряд"};
  function draw(){
   result.replaceChildren();active=literature.rows[Number(pick.value)];if(!active)return;
   const r=active;add(result,"h4",r.topic);add(result,"p",states[r.state]);add(result,"p","Исследовательский вопрос, предложенный системой: "+r.question);
   add(result,"h4","Публикации: "+r.shown+" из "+r.matched+" (последние по дате в каталоге)");
   for(const p of r.papers){
    const row=add(result,"p","");const a=add(row,"a",p.title);a.href="https://doi.org/"+p.doi.split("/").map(encodeURIComponent).join("/");a.rel="noopener noreferrer";add(row,"small"," · "+p.date+" · "+p.source+" · DOI "+p.doi);
   }
   add(result,"h4","Кандидаты на статистическую проверку");
   for(const s of r.inputs){
    const row=add(result,"p","");add(row,"strong",s.title||s.code);add(row,"span"," · "+inputStates[s.status]+(s.unit?" · "+s.unit:"")+(s.count!==undefined?" · наблюдений "+s.count:""));
    if(s.id){const a=add(row,"a"," Открыть ряд");a.href="data-registry.html?id="+encodeURIComponent(s.id);}
   }
   add(result,"h4","Порядок проверки");const list=add(result,"ol","");r.checks.forEach(c=>add(list,"li",c));
   if(/^[a-z0-9-]+\.html(?:#[a-z0-9-]+)?$/.test(r.href)){const a=add(result,"a","Перейти к исследовательскому инструменту");a.href=r.href;}
  }
  pick.onchange=draw;draw();
  const exp=add(section,"button","Скачать исследовательское досье JSON");exp.type="button";exp.id="eaia-literature-export";exp.onclick=()=>{if(!active)return;const u=URL.createObjectURL(new Blob([JSON.stringify({schema:1,fingerprint:m.data_fingerprint,hashes:literature.hashes,note:literature.note,topic:active},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="literature-research-dossier.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }
 const stats=d.statistical_dossiers;
 if(stats?.schema===1&&Array.isArray(stats.rows)){
  const section=add($("cards"),"article","");section.className="ac-panel";section.id="eaia-statistical-dossiers";
  add(section,"h3","Статистический агент: проверка отклонений");add(section,"p",stats.note);
  add(section,"p","В области расчёта: "+stats.scanned+" · оценено: "+stats.scored+" · не оценено: "+stats.unassessed+" · сигналов: "+stats.warnings);
  add(section,"p",stats.baseline?"Исторический снимок: "+stats.baseline.observed_at:"Недостаточно истории для недельного сравнения.");
  const filter=add(section,"label","Набор данных ");const select=add(filter,"select","");select.id="eaia-statistical-filter";
  select.add(new Option("Все наборы",""));const groups={wdi:"Всемирный банк",national:"Макростатистика",industry:"Промышленность"};
  for(const g of [...new Set(stats.rows.map(r=>r.group))])select.add(new Option(groups[g]||g,g));
  const results=add(section,"div","");results.id="eaia-statistical-results";
  const fmt=v=>Number.isFinite(v)?v.toLocaleString("ru-RU",{maximumSignificantDigits:7}):"—";
  const transitions={no_baseline:"Нет исторического снимка",not_compared:"Нет сопоставления",new_signal:"Новый сигнал",still_flagged:"Сигнал сохраняется",incompatible:"Несопоставимые определения",unassessed:"Не оценён ранее",coverage_changed:"Изменился охват"};
  function draw(){
   results.replaceChildren();
   const rows=stats.rows.filter(r=>!select.value||r.group===select.value);
   if(!rows.length)add(results,"p","Нет сигналов в выбранной группе; это не подтверждает отсутствие рисков.");
   for(const r of rows){
    const box=add(results,"details","");add(box,"summary",r.title+" · "+r.period+" · оценка "+fmt(r.score));
    add(box,"p",r.comparison+" → "+r.period+" · годовая разность "+fmt(r.change)+" "+r.unit+" · медиана "+fmt(r.median)+" · MAD "+fmt(r.mad)+" · исторических разностей "+r.history_n);
    add(box,"p",transitions[r.transition]||r.transition);if(r.recurring_periods.length)add(box,"p","Сигнал в различных периодах: "+r.recurring_periods.join(", "));
    if(r.definition)add(box,"p",r.definition);if(r.caution)add(box,"p",r.caution);
    if(r.source){const a=add(box,"a","Первичный источник");a.href=r.source;a.rel="noopener noreferrer";}
    const a=add(box,"a","Открыть ряд в каталоге");a.href="data-registry.html?id="+encodeURIComponent(r.id);
    add(box,"p","Порядок независимой проверки");const list=add(box,"ol","");for(const check of r.checks)add(list,"li",check);
    add(box,"small","Набор "+r.source_file+" · SHA-256 "+r.source_sha256);
   }
  }
  select.onchange=draw;draw();
  const exp=add(section,"button","Скачать досье JSON");exp.type="button";exp.id="eaia-statistical-export";exp.onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({fingerprint:m.data_fingerprint,...stats},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="statistical-agent-dossiers.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }
 const sector=d.sector_dossiers;
 if(sector?.schema===1&&Array.isArray(sector.rows)&&Array.isArray(sector.names)){
  const section=add($("cards"),"article","");section.className="ac-panel";section.id="eaia-sector-dossiers";
  add(section,"h3","Отраслевой агент: производственные цепочки");add(section,"p",sector.note);
  const label=add(section,"label","Группа продукции ");const pick=add(label,"select","");pick.id="eaia-sector-pick";pick.style.cssText="display:block;width:100%;max-width:100%;min-width:0";
  pick.replaceChildren(...sector.names.map((name,i)=>new Option(name,String(i))));
  const result=add(section,"div","");result.id="eaia-sector-result";result.style.overflowWrap="anywhere";
  const fmt=v=>Number.isFinite(v)?v.toLocaleString("ru-RU",{maximumSignificantDigits:6}):"—";
  const table=(parent,heads,rows)=>{const wrap=add(parent,"div","");wrap.className="table-scroll";const t=add(wrap,"table",""),h=t.createTHead().insertRow(),b=t.createTBody();for(const name of heads){const th=add(h,"th",name);th.scope="col";}for(const r of rows){const tr=b.insertRow();for(const v of r)tr.insertCell().textContent=v;}};
  let active=null;
  function draw(){
   result.replaceChildren();active=sector.rows[Number(pick.value)];if(!active)return;
   const r=active;add(result,"h4",r.name);add(result,"p","Выпуск в базе: "+fmt(r.output_million/1000)+" млрд ₽. Отечественные затраты на рубль конечного спроса: первый раунд "+fmt(r.domestic_first)+", второй раунд "+fmt(r.domestic_second)+".");
   add(result,"p","Прямые импортные затраты: "+fmt(r.import_direct)+" руб./руб.; импорт для выпуска первого раунда: "+fmt(r.import_via_first_round)+" руб./руб. Это не полный импортный эффект.");
   add(result,"h4","Прямые поставщики");table(result,["Группа","Коэффициент","Доля закупок, %"],r.suppliers.map(a=>[sector.names[a.group],fmt(a.coefficient),fmt(a.share*100)]));
   add(result,"h4","Покупатели промежуточной продукции");table(result,["Группа","Поставка, млрд ₽","Доля поставок, %"],r.buyers.map(a=>[sector.names[a.group],fmt(a.flow/1000),fmt(a.share*100)]));
   add(result,"h4","Косвенные связи второго раунда");table(result,["Поставщик","Прямая связь","Второй раунд","Три крупнейших пути через группы","Прочие пути"],r.upstream.map(a=>[sector.names[a.group],fmt(a.direct),fmt(a.second_round),a.top_paths.map(p=>sector.names[p.group]+": "+fmt(p.value)).join("; "),fmt(a.other_paths)]));
   add(result,"h4","Следующие проверки");const list=add(result,"ol","");r.checks.forEach(c=>add(list,"li",c));const link=add(result,"a","Проверить ресурсный сценарий");link.href="plan-feasibility.html";
  }
  pick.onchange=draw;draw();
  const exp=add(section,"button","Скачать отраслевое досье JSON");exp.type="button";exp.id="eaia-sector-export";exp.onclick=()=>{if(!active)return;const u=URL.createObjectURL(new Blob([JSON.stringify({schema:1,year:sector.year,names:sector.names,fingerprint:m.data_fingerprint,hashes:sector.hashes,note:sector.note,row:active},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="sector-agent-dossier.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }
 const queue=d.research_queue;
 if(queue?.schema===1&&queue.mode==="recommendations_only"&&Array.isArray(queue.tasks)){
  const section=add($("cards"),"article","");section.className="ac-panel";add(section,"h3","Очередь исследовательских задач");
  add(section,"p","Рекомендации по состоянию модулей, не автоматический запуск действий. Зависимости обозначают предварительные проверки, а не доказанные причины.");
  const states={ready_for_review:"Готова к рассмотрению",blocked:"Сначала проверить зависимые модули",needs_data:"Ожидает данных"};
  if(!queue.tasks.length)add(section,"p","По текущим статусам задач нет; это не подтверждает полноту или истинность данных.");
  const preflight=new Map((d.preflight?.rows||[]).map(r=>[r.id,r]));
  for(const task of queue.tasks){
   const item=add(section,"details","");add(item,"summary","Приоритет "+task.priority+" · "+task.title);add(item,"p",states[task.state]||"Неизвестный статус");
   const check=preflight.get(task.id);if(check){add(item,"p","Автоматическая проверка файлов: "+({inputs_readable:"входы читаются",inputs_unavailable:"есть недоступные входы",deferred:"отложена"}[check.status]||"неизвестно")+". Читаемость не подтверждает полноту или истинность данных.");for(const f of check.files||[])add(item,"small",f.name+" · "+f.status+(f.sha256?" · SHA-256 "+f.sha256:""));}
   if(task.blockers?.length)add(item,"p","Предварительные проверки: "+task.blockers.map(k=>labels[k]||k).join(", "));
   add(item,"p","Состояние модуля сохраняется "+task.consecutive+" снимков, с "+task.since+".");
   if(/^[a-z0-9-]+\.(?:html|json)$/.test(task.href)){const link=add(item,"a","Открыть материалы");link.href=task.href}
  }
 }
 for(const a of d.agents){const panel=add($("cards"),"details","");panel.className="ac-panel";panel.id="eaia-agent-"+a.id;add(panel,"summary",labels[a.id]||a.id);add(panel,"p",states[a.state]||a.state);const x=a.metrics;const run=continuityRows.get(a.id);if(run)add(panel,"p","Состояние: "+(run.transition==="initial"?"первичная запись":run.transition==="changed"?"изменилось":"не изменилось")+" · последовательных снимков "+run.consecutive+" · с "+run.since+" (не календарные дни; не история отдельных проблем).");
 if(a.id==="coverage"){add(panel,"p","Рядов с данными: "+x.series_with_values+" · групп: "+Object.keys(x.groups).length);add(panel,"p","Новые ряды: "+x.catalogue_changes.added+" · отсутствуют в новом снимке: "+x.catalogue_changes.missing)}
 if(a.id==="coverage"&&x.physical){const c=x.physical;add(panel,"h4","Физическая экономика");add(panel,"p",c.note);add(panel,"p","Сверка документов: "+c.counts.document_rechecked+" · импорт Ember: "+c.counts.machine_import+" · ожидают: "+c.counts.pending);for(const r of c.rows){const box=add(panel,"details","");add(box,"summary",r.title+" · "+(r.year??"нет проверенного года")+" · "+(r.value===null?"нет данных":r.value+" "+r.unit));add(box,"p",r.scope+" · "+r.limit);if(r.yoy!==null)add(box,"p","К предыдущему году: "+r.yoy.toFixed(2)+"%");if(r.newer_unverified)add(box,"p","Более новый год требует сверки: "+r.latest_available_year);if(r.source&&/^https:\/\//.test(r.source)){const a=add(box,"a","Источник");a.href=r.source;a.rel="noopener noreferrer";}add(box,"small","Проверка: "+(r.checked||"нет"));}}
 if(a.id==="discovery")add(panel,"p","Кандидатов: "+x.candidates+" · доступных: "+x.available+" · наблюдений: "+x.observations+" · сохранено после ошибок: "+x.cached_after_error);
 if(a.id==="discovery"&&x.eurostat){add(panel,"p",x.eurostat_note);for(const r of x.eurostat)add(panel,"p",r.title+" · "+r.status+" · наблюдений "+r.count+(r.latest?" · "+r.latest.period+": "+r.latest.value+" млн евро · флаг "+(r.latest.flag||"нет"):"")+" · проверка "+(r.checked||"не выполнялась"))}
 if(a.id==="discovery"&&x.eurostat_comparison){const c=x.eurostat_comparison;add(panel,"p",c.note);add(panel,"p","Согласовано: "+c.counts.within_tolerance+" · проверить: "+c.counts.review+" · неполные годы: "+c.counts.missing);if(c.latest){const r=c.latest;add(panel,"p",r.period+" · оборот "+(r.turnover??"нет данных")+" · сальдо расчётное "+(r.calculated_balance??"нет данных")+" · сальдо источника "+(r.reported_balance??"нет данных")+" млн евро");}}
 if(a.id==="discovery"&&x.corporate_discovery){const c=x.corporate_discovery;add(panel,"h4","Поиск корпоративных документов");add(panel,"p",c.note);add(panel,"p","Кандидатов: "+c.count);for(const r of c.sources)add(panel,"p",r.title+" · "+r.status+" · "+(r.checked||"нет проверки"));for(const r of c.recent){const line=add(panel,"p","");const a=add(line,"a",r.title);if(/^https:\/\//.test(r.url))a.href=r.url;a.rel="noopener noreferrer";add(line,"small"," · "+r.first_seen+" · "+(r.initial?"исходная выборка":"обнаружено позднее")+" · не сверено");}}
 if(a.id==="quality"){add(panel,"p","В очереди контроля: "+x.backlog+" · отклонённых событий в журнале: "+x.recent_rejected);for(const r of a.items)add(panel,"p",(r.title||r.id)+" · "+r.state+" · "+(r.next_check||"срок не указан"))}
 if(a.id==="quality"&&x.corporate){const c=x.corporate,labels={waiting:"Ожидает проверки",baseline:"Первичный хеш",unchanged:"Без изменений",markup_only:"Изменилась разметка",changed:"Изменился текст",blocked:"Доступ ограничен",error:"Ошибка загрузки"};add(panel,"h4","Корпоративные документы");add(panel,"p",c.note);add(panel,"p","В очереди повторной сверки: "+c.review);for(const r of c.rows){const box=add(panel,"details","");add(box,"summary",r.title+" · "+labels[r.status]);add(box,"p","Проверка "+(r.checked||"нет")+" · последняя успешная "+(r.success||"нет")+(r.review?" · требуется повторная сверка":""));if(r.changed_at)add(box,"p","Последнее изменение текста: "+r.changed_at);const a=add(box,"a","Исходный документ");if(/^https:\/\//.test(r.url))a.href=r.url;a.rel="noopener noreferrer";}}
 if(a.id==="quality"&&x.corporate_pdf){const c=x.corporate_pdf;add(panel,"h4","Извлечение таблицы PDF");add(panel,"p",c.note);add(panel,"p",c.status+" · "+(c.success||"успешная загрузка не подтверждена"));for(const r of c.comparison)add(panel,"p",r.year+" · PDF "+r.value+" / архив "+(r.archived??"нет")+" "+c.unit+" · "+r.status);const l=add(panel,"a","Отчёт, стр. 10");l.href=c.url;l.rel="noopener noreferrer";}
 if(a.id==="quality"&&x.corporate_review){const c=x.corporate_review,labels={matched_archive:"Совпадает с архивом",review_difference:"Расхождение",missing_archive:"Нет архивного значения",cached:"Сохранённая копия",superseded:"Предыдущая версия"};add(panel,"h4","Реестр кандидатов");add(panel,"p",c.note);for(const [k,v] of Object.entries(c.counts))add(panel,"p",labels[k]+": "+v);for(const r of c.rows){const box=add(panel,"details","");add(box,"summary",r.year+" · "+r.value+" "+r.unit+" · "+labels[r.state]);add(box,"p","Архив: "+(r.archived??"нет")+" · отклонение: "+(r.residual??"нет")+" · страница PDF "+r.page);add(box,"small","ID "+r.id+" · SHA-256 "+r.sha256);const l=add(box,"a","Документ");l.href=r.url;l.rel="noopener noreferrer";}}
 if(a.id==="quality"&&x.comparability){const c=x.comparability,labels={different:"Разные определения",unknown:"Не подтверждено",candidate:"Требуется проверка наблюдений",same_origin:"Общий источник"};add(panel,"h4","Сопоставимость источников");add(panel,"p",c.note);for(const r of c.rows){const box=add(panel,"details","");add(box,"summary",r.title+" · "+labels[r.verdict]);for(const check of r.checks)add(box,"p",check.title+": "+({match:"совпадает",different:"различается",unknown:"не подтверждено"}[check.status]));add(box,"p",r.notes);}}
 if(a.id==="research"){add(panel,"p",(x.baseline_available?"Новых в архиве: ":"Первичный архив: ")+"новости "+(x.baseline_available?x.news.added:x.news.total)+", статьи "+(x.baseline_available?x.papers.added:x.papers.total));for(const r of a.items){const p=add(panel,"p",""),u=new URL(r.url);if(["https:","http:"].includes(u.protocol)&&!u.username&&!u.password){const l=add(p,"a",r.title);l.href=u.href;l.rel="noopener noreferrer"}add(p,"small"," · "+r.date+" · "+r.source)}}
 if(a.id==="forecast"&&x.revision_audit?.schema===1){
 const audit=add(panel,"details","");add(audit,"summary","Устойчивость прогнозов к пересмотрам статистики");add(audit,"p",x.revision_audit.note);
 const labels={waiting:"Нет пар фактических наблюдений",small_sample:"Малая выборка",diagnostic:"Диагностическая оценка",duplicate_targets:"Повторные целевые периоды — оценка исключена"};
 for(const r of x.revision_audit.rows){
  const item=add(audit,"details","");add(item,"summary",r.code+" · горизонт "+r.horizon+" · "+labels[r.status]);add(item,"p","Зафиксировано "+r.frozen+" · первые факты "+r.first_scored+" · сопоставимых пар "+r.paired+" · "+r.unit);
  if(r.first_mae!==null){add(item,"p","MAE модели: первая редакция "+r.first_mae.toPrecision(5)+" / последняя "+r.latest_mae.toPrecision(5));add(item,"p","MAE наивного прогноза: "+r.first_naive_mae.toPrecision(5)+" / "+r.latest_naive_mae.toPrecision(5));add(item,"p","Пересмотрено "+r.revised+" · средний абсолютный пересмотр "+r.revision_mae.toPrecision(5)+(r.advantage_changed?" · сравнительное преимущество изменилось":" · сравнительное преимущество не изменилось"));}
 }
 }
 if(a.id==="forecast"){if(x.trials){add(panel,"p","Независимые будущие испытания: "+x.trials.length);const states={collecting:"Накопление фактов",confirmed:"MAE ниже базовой",not_confirmed:"Преимущество не подтверждено"};for(const r of x.trials)add(panel,"p",r.code+" · горизонт "+r.horizon+" · "+r.candidate+" · "+r.scored+"/6 фактов · "+states[r.status]+(r.candidate_mae===null?"":" · MAE "+r.candidate_mae.toPrecision(4)+" / "+r.naive_mae.toPrecision(4)+" "+r.unit));}if(x.tournament){add(panel,"p","Турнир методов: "+x.tournament.frozen+" прогнозов · оценено "+x.tournament.scored+" · кандидатов "+x.tournament.candidates);for(const r of x.tournament_results||[])add(panel,"p",r.code+" · горизонт "+r.horizon+" · целей "+r.n+" · "+(r.recommendation?"Кандидат: "+r.recommendation:r.status==="insufficient"?"Недостаточно фактов":"Улучшение не подтверждено"));}add(panel,"p","Зафиксировано: "+x.frozen+" · оценено: "+x.scored+" · групп с выборкой от 10: "+x.adequate_sample_groups);for(const r of a.items)add(panel,"p",r.code+" · горизонт "+r.horizon+" · MAE "+r.mae.toPrecision(4)+" / базовая "+r.naive_mae.toPrecision(4)+" "+r.unit+" · "+(r.action==="review_model"?"проверить алгоритм":"продолжать наблюдение"))}
 if(a.id==="search"){const names={tool:"Инструменты",series:"Статистические ряды",news:"Новости",paper:"Статьи",discovered:"Новые WDI-ряды",external:"arXiv",web:"FEDS"};add(panel,"p","Терминов в индексе: "+x.terms+" · размер: "+(x.index_bytes/1048576).toFixed(2)+" МиБ");for(const [k,v] of Object.entries(x.counts))add(panel,"p",(names[k]||k)+": "+v.total+(x.baseline_available?" · добавлено "+v.added+" · исключено "+v.removed:" · первичный снимок"));if(x.abstracts){const a=x.abstracts;add(panel,"p","Лицензированные аннотации в индексе: "+a.indexed+" из "+a.catalogue+" статей каталога"+(a.baseline_available?" · добавлено "+a.added+" · исключено "+a.removed:" · первичный снимок"));}for(const s of a.items)add(panel,"p",s.title+" · "+s.status+" · записей "+s.records+" · последняя успешная проверка "+(s.success||"не подтверждена"))}
 if(a.id==="diagnostics"){add(panel,"p","Последний закрытый год: "+x.closed_year+" · сигналов: "+x.counts.signal+" · устаревших рядов: "+x.stale);add(panel,"p",x.note);const labels={signal:"Необычное изменение",ordinary:"Обычное изменение",missing:"Нет данных",short:"Мало истории",constant:"Нулевая оценка разброса",unavailable:"Оценка недоступна"};for(const r of a.items){add(panel,"p",r.title+" · "+(r.year??"нет года")+" · "+(r.value===null?"нет значения":r.value.toPrecision(5)+" "+r.unit)+" · "+(labels[r.status]||r.status)+(r.age>1?" · устаревшее наблюдение":""));}}
 if(a.id==="planning"){const names={investigate:"Исследовать сигнал",refresh_first:"Сначала обновить данные",data_required:"Нужны данные",history_required:"Недостаточно истории",monitor:"Наблюдать"};add(panel,"p",x.note);for(const r of a.items){const box=add(panel,"div","");add(box,"h4",r.title+" · "+names[r.priority]);add(box,"p",r.action);add(box,"small","Основание: "+r.diagnostic+" · "+(r.year??"нет года")+" · "+r.limit);if(/^[a-z0-9-]+\.html(?:#[a-z0-9-]+)?$/.test(r.href)){const l=add(box,"a","Открыть инструмент");l.href=r.href}}}
 for(const path of a.links){if(!/^[a-z0-9-]+\.(?:html|json)$/.test(path))continue;const l=add(panel,"a",path);l.href=path;add(panel,"p","")}
 }
 }catch(e){$("status").textContent="Автоматический обзор недоступен или не прошёл контроль целостности."}
});


if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",async()=>{
 const host=document.getElementById("eaia-cards");if(!host)return;
 const add=(p,t,v)=>{const e=document.createElement(t);e.textContent=v;p.append(e);return e;};
 const section=add(host,"article","");section.className="ac-panel";section.id="eaia-synthesis";section.style.cssText="min-width:0;max-width:100%;overflow-wrap:anywhere";
 add(section,"h3","Комплексное исследовательское заключение");
 const status=add(section,"p","Проверка заключений…");status.setAttribute("role","status");
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json")),entry=await Provenance.get(manifest,"research-synthesis.json",root),d=entry.data;
  if(d.schema!==1||!Array.isArray(d.rows))throw Error("Некорректный отчёт");
  for(const [name,sha] of Object.entries(d.hashes)){if(manifest.files[name]?.sha256!==sha)throw Error("Несовпадение источника: "+name);}
  status.textContent="Требуют проверки: "+d.counts.verify_first+" · черновики исследований: "+d.counts.research_draft+".";
  add(section,"p",d.note);
  const label=add(section,"label","Исследовательская задача ");const pick=add(label,"select","");pick.id="eaia-synthesis-pick";pick.style.cssText="display:block;width:100%;min-width:0;max-width:100%";pick.replaceChildren(...d.rows.map(r=>new Option(r.title,r.id)));
  const body=add(section,"div","");body.id="eaia-synthesis-result";
  const fmt=v=>Number.isFinite(v)?v.toLocaleString("ru-RU",{maximumSignificantDigits:7}):"Нет наблюдения";
  const audit={reproduced:"Арифметика воспроизведена",mismatch:"Несовпадение",unavailable:"Проверка недоступна",not_covered:"Не охвачено перепроверкой"};
  const modelState={needs_assumptions:"Требуются допущения",review_inputs:"Проверить входы",missing_inputs:"Нет входов"};
  const forecastState={descriptive_advantage:"Описательное преимущество",fragile_advantage:"Неустойчивое преимущество",baseline_not_beaten:"Преимущество не подтверждено"};
  let active=null;
  function draw(){
   body.replaceChildren();active=d.rows.find(r=>r.id===pick.value);if(!active)return;
   const r=active,o=r.observation;
   add(body,"h4",r.title);add(body,"p",r.state==="verify_first"?"Сначала устранить ограничения проверки.":"Черновик исследования: требуется работа исследователя.");
   if(r.blockers.length)add(body,"p","Блокировки: "+r.blockers.map(k=>({diagnostic:"диагностика",inputs:"входы",arithmetic:"арифметика"})[k]).join(", "));
   add(body,"h4","Наблюдение");add(body,"p",(o.year??"Нет года")+" · "+fmt(o.value)+" "+o.unit+" · "+o.formula);add(body,"p",o.limit);
   add(body,"p",r.question);
   add(body,"h4","Связанные статистические сигналы");if(!r.signals.length)add(body,"p","Нет совпадений по точному коду ряда. Это не отсутствие риска.");
   for(const s of r.signals)add(body,"p",s.title+" · "+s.period+" · изменение "+fmt(s.change)+" "+s.unit+" · "+audit[s.audit]);
   add(body,"h4","Библиографические связи (не доказательства)");
   if(!r.literature.length)add(body,"p","Нет связанных тематических маршрутов.");
   for(const l of r.literature){add(body,"p",l.topic+" · "+l.matched+" записей · общий код: "+l.shared_codes.join(", "));for(const p of l.papers){const a=add(body,"a",p.title);a.href="https://doi.org/"+p.doi.split("/").map(encodeURIComponent).join("/");a.style.display="block";a.rel="noopener noreferrer";}}
   if(r.forecasts.length){add(body,"h4","Связанные прогнозы ВВП");for(const p of r.forecasts){add(body,"p",p.target+" · "+fmt(p.point)+"% · "+forecastState[p.comparison]+" · "+audit[p.audit]+(p.target_status==="closed_period"?" · завершённый период":""));add(body,"p",p.limit);}}
   add(body,"h4","Математические инструменты");
   for(const m of r.models){add(body,"p",m.title+" · "+modelState[m.state]+" · "+audit[m.arithmetic]);add(body,"p",m.limit);const a=add(body,"a","Открыть инструмент");const u=new URL(m.href,location.href);if(u.origin===location.origin){if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);a.href=u.href;}}
   add(body,"h4","Порядок дальнейшей проверки");const list=add(body,"ol","");r.next_steps.forEach(s=>add(list,"li",s));
  }
  pick.onchange=draw;draw();
  const exp=add(section,"button","Скачать заключение JSON");exp.type="button";exp.id="eaia-synthesis-export";exp.onclick=()=>{if(!active)return;const u=URL.createObjectURL(new Blob([JSON.stringify({schema:1,built:d.built,fingerprint:manifest.data_fingerprint,report_sha256:entry.sha256,hashes:d.hashes,note:d.note,brief:active},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="economic-research-brief.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }catch(e){status.textContent="Заключения недоступны: "+e.message;}
});
