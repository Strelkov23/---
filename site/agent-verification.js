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
  const names={sector:"Межотраслевые связи",signal:"Статистические сигналы",signal_source:"Источники сигналов",forecast:"Прогнозы"};
  const states={checked:"Проверено",no_cases:"Нет случаев для проверки",unavailable:"Проверка недоступна"};
  for(const r of d.domains)add(section,"p",(names[r.domain]||r.domain)+": "+states[r.state]+" · "+r.count);
  const label=add(section,"label","Показать ");const select=add(label,"select","");select.style.cssText="width:100%;min-width:0;max-width:100%";select.replaceChildren(new Option("Все результаты","all"),new Option("Только несовпадения","mismatch"),new Option("Воспроизведённые","reproduced"));
  const body=add(section,"div","");
  const draw=()=>{body.replaceChildren();const rows=d.rows.filter(r=>select.value==="all"||r.state===select.value);if(!rows.length)add(body,"p","Нет результатов в выбранной категории.");for(const r of rows){const box=add(body,"details","");add(box,"summary",(names[r.domain]||r.domain)+" · "+r.title+" · "+(r.state==="reproduced"?"совпадает":"несовпадение"));for(const c of r.checks)add(box,"p",c.id+": "+(c.match?"совпадает":"не совпадает"));}};
  select.onchange=draw;draw();
  const exp=add(section,"button","Скачать протокол перепроверки JSON");exp.type="button";exp.onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({fingerprint:m.data_fingerprint,report_sha256:entry.sha256,...d},null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="agent-verification.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 }catch(e){status.textContent="Протокол недоступен: "+e.message;}
});
