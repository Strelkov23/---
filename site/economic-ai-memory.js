/* Read-only autonomous knowledge inventory; all source data stay in the published archive. */
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",async()=>{
 const $=id=>document.getElementById("eaim-"+id),host=$("summary");if(!host)return;
 const add=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e};
 const link=(parent,label,href)=>{const a=add(parent,"a",label);a.href=href;return a};
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json"));
  const d=(await Provenance.get(manifest,"economic-ai-memory.json",root)).data;
  if(d.schema!==1||!d.latest||!Array.isArray(d.history)||!Array.isArray(d.backlog))throw Error("Schema");
  const x=d.latest;host.replaceChildren();
  add(host,"p","Сборка: "+d.built+" · файлов в памяти: "+Object.keys(d.files).length+" · сохранённых циклов: "+d.history.length);
  for(const [k,label] of [["series","Статистические ряды"],["news","Публикации и новости"],["papers","Научные работы"]]){
   const v=x.changes[k];add(host,"p",label+": "+v.total+" · "+(x.initial?"первичный снимок":("добавлено "+v.added+" · отсутствуют в новом снимке "+v.missing)));
  }
  add(host,"p","Изменены байты "+x.changed_files.length+" файлов; новых файлов "+x.new_files.length+". Это не число новых наблюдений.");
  add(host,"p","Изменения статистических наблюдений в журнале: "+Object.entries(x.observation_changes).map(([k,v])=>k+" "+v).join(" · "));
  const states={ok:"Успешная загрузка",cached:"Сохранённые данные",partial:"Частичный импорт",overdue:"Просрочено",waiting:"Ожидание",unavailable:"Недоступно",archive:"Архив"};
  add(host,"p",Object.entries(x.freshness).map(([k,v])=>(states[k]||k)+": "+v).join(" · "));
  add(host,"p","Очередь внимания: "+d.backlog.length+"; последние события импорта (ограниченный журнал): "+x.recent_import_events+", отклонено "+x.recent_rejected+".");
  const tracking=new Map((d.backlog_tracking||[]).map(r=>[r.id,r]));
  if(x.backlog_delta){
   const b=x.backlog_delta;
   add(host,"p",b.baseline_available?("Вошли в очередь: "+b.entered+" · вышли: "+b.left+" · изменили статус: "+b.state_changed+" · повторяются в сборках: "+b.persistent+". Выход из очереди не доказывает восстановление источника."):"Первый снимок истории очереди.");
  }
  const list=$("backlog");list.replaceChildren();for(const r of d.backlog.slice(0,20)){
   const t=tracking.get(r.id);
   add(list,"li",(r.title||r.id)+" — "+(states[r.state]||r.state)+" · "+(r.next_check||"срок не указан")+(t?" · в очереди с "+t.first_observed.slice(0,10)+" · снимков подряд: "+t.snapshots:""));
  }
  if(!d.backlog.length)add(list,"li","Нет записей в очереди.");
  if(d.source_tasks?.mode==="recommendations_only"&&Array.isArray(d.source_tasks.rows)){
   const section=add(host,"section","");
   add(section,"h3","Приоритетные задачи по источникам");
   add(section,"p","Приоритет 1: "+d.source_tasks.counts["1"]+" · 2: "+d.source_tasks.counts["2"]+" · 3: "+d.source_tasks.counts["3"]+". Повторные снимки не равны числу неудачных запросов. Задачи не запускают новые загрузки.");
   const details=add(section,"details","");add(details,"summary","Показать задачи и критерии проверки");
   const tasks=add(details,"ol","");
   const schedule={scheduled_later:"Срок ещё не наступил",due_or_elapsed:"Срок наступил или прошёл",unknown:"Срок не установлен"};
   for(const t of d.source_tasks.rows){
    const item=add(tasks,"li","");
    add(item,"strong",t.title+" · приоритет "+t.priority);
    add(item,"p",states[t.state]+" · "+t.snapshots+" снимков · "+schedule[t.schedule]+". "+t.action+".");
    add(item,"p","Критерий: "+t.acceptance+".");
   }
   if(!d.source_tasks.rows.length)add(tasks,"li","Нет задач по источникам.");
  }
  const history=$("history");history.replaceChildren();for(const b of d.history.slice(0,14))add(history,"li",b.time+" · "+(b.initial?"первичный снимок":("новые записи: ряды "+b.changes.series.added+", новости "+b.changes.news.added+", статьи "+b.changes.papers.added)));
  $("status").textContent="Память сверена с SHA-256 манифеста. Источники обновляются существующими загрузчиками по расписанию.";
 }catch(e){$("status").textContent="Память недоступна или не прошла проверку целостности."}
});
