/* Independent audit dashboard: only active on the research agent page. */
document.addEventListener("DOMContentLoaded",async()=>{
 const host=document.getElementById("eaia-cards");if(!host)return;
 const add=(p,t,v)=>{const e=document.createElement(t);e.textContent=v;p.append(e);return e;};
 const section=add(host,"article","");section.className="ac-panel";section.id="eaia-independent-audit";section.style.cssText="min-width:0;max-width:100%;overflow-wrap:anywhere";
 add(section,"h3","Перекрёстная проверка расчётов");
 const status=add(section,"p","Проверка исходных файлов…");status.setAttribute("role","status");
 try{
  const m=await Provenance.validateManifest(await load("data-manifest.json")),entry=await Provenance.get(m,"agent-verification.json",root),d=entry.data;
  if(d.schema!==1||!Array.isArray(d.rows)||!Array.isArray(d.domains))throw Error("Некорректный отчёт");
  for(const [name,sha] of Object.entries(d.files)){if(m.files[name]?.sha256!==sha)throw Error("Несовпадение хеша "+name);}
  status.textContent="Воспроизведено: "+d.counts.reproduced+" · несовпадений: "+d.counts.mismatch+".";
  add(section,"p",d.note);
  const names={sector:"Межотраслевые связи",signal:"Статистические сигналы",signal_source:"Источники сигналов",forecast:"Прогнозы",macro:"Макроэкономическая диагностика",productivity:"Производительность труда"};
  const states={checked:"Проверено",no_cases:"Нет случаев для проверки",unavailable:"Проверка недоступна"};
  for(const r of d.domains)add(section,"p",(names[r.domain]||r.domain)+": "+states[r.state]+" · "+r.count);
  const label=add(section,"label","Показать ");const select=add(label,"select","");select.style.cssText="width:100%;min-width:0;max-width:100%";select.replaceChildren(new Option("Все результаты","all"),new Option("Только несовпадения","mismatch"),new Option("Воспроизведённые","reproduced"));
  const body=add(section,"div","");
  const draw=()=>{body.replaceChildren();const rows=d.rows.filter(r=>select.value==="all"||r.state===select.value);if(!rows.length)add(body,"p","Нет результатов в выбранной категории.");for(const r of rows){const box=add(body,"details","");add(box,"summary",(names[r.domain]||r.domain)+" · "+r.title+" · "+(r.state==="reproduced"?"совпадает":"несовпадение"));for(const c of r.checks)add(box,"p",c.id+": "+(c.match?"совпадает":"не совпадает"));}};
  select.onchange=draw;draw();
  const exp=add(section,"button","Скачать протокол перепроверки JSON");exp.type="button";exp.onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({fingerprint:m.data_fingerprint,report_sha256:entry.sha256,...d},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="agent-verification.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }catch(e){status.textContent="Протокол недоступен: "+e.message;}
});


document.addEventListener("DOMContentLoaded",async()=>{
 const host=document.getElementById("eaia-cards");if(!host)return;
 const add=(p,t,v)=>{const e=document.createElement(t);e.textContent=v;p.append(e);return e;};
 const section=add(host,"article","");section.className="ac-panel";section.id="eaia-coordination";section.style.cssText="min-width:0;max-width:100%;overflow-wrap:anywhere";
 add(section,"h3","Координация исследовательских задач");
 const status=add(section,"p","Проверка маршрутов…");status.setAttribute("role","status");
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json")),entry=await Provenance.get(manifest,"agent-coordination.json",root),d=entry.data;
  if(d.schema!==1||!Array.isArray(d.rows))throw Error("Некорректный отчёт");
  for(const [name,sha] of Object.entries(d.hashes)){if(manifest.files[name]?.sha256!==sha)throw Error("Несовпадение источника: "+name);}
  add(section,"p",d.note);
  const names={verify_diagnostic:"Сверить диагностику",verify_inputs:"Проверить входы",verify_arithmetic:"Перепроверить расчёт",prepare_assumptions:"Подготовить допущения"};
  const arithmetic={reproduced:"Арифметика исходного отчёта воспроизведена",mismatch:"Обнаружено несовпадение",unavailable:"Проверка недоступна",not_covered:"Нет арифметической проверки этого типа"};
  status.textContent=Object.entries(d.counts).map(([k,v])=>names[k]+": "+v).join(" · ");
  const label=add(section,"label","Статус маршрута ");const pick=add(label,"select","");pick.id="eaia-coordination-filter";pick.style.cssText="width:100%;min-width:0;max-width:100%";pick.replaceChildren(new Option("Все маршруты",""),...Object.entries(names).map(([k,v])=>new Option(v,k)));
  const body=add(section,"div","");body.id="eaia-coordination-results";
  const draw=()=>{body.replaceChildren();let count=0;for(const t of d.rows){const routes=t.routes.filter(r=>!pick.value||r.state===pick.value);if(!routes.length)continue;count++;const box=add(body,"details","");add(box,"summary",t.title+" · "+routes.length+" маршрутов");add(box,"p",t.question);add(box,"p","Год: "+(t.year??"нет данных")+" · входы: "+t.source_codes.join(", "));
   if(!t.signals.length)add(box,"p","Связанных предупреждений по точному коду нет; это не подтверждает отсутствие риска.");
   for(const s of t.signals)add(box,"p","Связанный ряд: "+s.title+" · "+s.period+" · "+arithmetic[s.state]);
   for(const r of routes){add(box,"h4",r.title+" — "+names[r.state]);add(box,"p",arithmetic[r.arithmetic]);add(box,"p",r.limit);if(r.blockers.length)add(box,"p","Блокировки: "+r.blockers.map(k=>({diagnostic:"диагностика",inputs:"входы",arithmetic:"арифметика"})[k]).join(", "));
    const handoff=add(box,"a","Открыть постановку с этой задачей");const target=new URL("planning-centre.html#modeling-agent",location.href);target.searchParams.set("task",t.id);target.searchParams.set("model",r.model);if(typeof pinned!=="undefined"&&pinned)target.searchParams.set("snapshot",pinned);handoff.href=target.href;add(box,"span"," · ");
    if(/^[a-z0-9-]+\.html(?:#[a-z0-9-]+)?$/.test(r.href)){const a=add(box,"a","Открыть инструмент для проверки");const u=new URL(r.href,location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);a.href=u.href;}
   }}if(!count)add(body,"p","Нет маршрутов с выбранным статусом.");};
  pick.onchange=draw;draw();
  const exp=add(section,"button","Скачать маршруты исследования JSON");exp.type="button";exp.id="eaia-coordination-export";exp.onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({fingerprint:manifest.data_fingerprint,report_sha256:entry.sha256,...d},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="agent-coordination.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }catch(e){status.textContent="Маршруты недоступны: "+e.message;}
});
