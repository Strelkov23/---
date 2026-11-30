/* Read-only preparation of a model research specification. */
document.addEventListener("DOMContentLoaded",async()=>{
 const $=id=>document.getElementById(id),host=$("ma-status");if(!host)return;
 const add=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 const task=$("ma-task"),model=$("ma-model"),notes=$("ma-assumptions"),prepare=$("ma-prepare"),exp=$("ma-export"),link=$("ma-open");
 let seq=0,report=null;
 const reset=()=>{seq++;report=null;exp.disabled=true;prepare.disabled=true;link.hidden=true;$("ma-preview").replaceChildren();};
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json")),entry=await Provenance.get(manifest,"economic-ai-planning.json",root),d=entry.data.model_passports;
  if(!d||d.schema!==1||!Array.isArray(d.models)||!Array.isArray(d.tasks))throw Error("Нет паспортов моделей");
  const registry=new Map(d.models.map(m=>[m.id,m]));
  task.replaceChildren(new Option("Самостоятельная исследовательская задача",""),...d.tasks.map(t=>new Option(t.diagnostic,t.id)));
  const currentTask=()=>d.tasks.find(t=>t.id===task.value)||null;
  const currentModel=()=>registry.get(model.value);
  const state={needs_assumptions:"Входы предварительно проверены; требуются допущения",review_inputs:"Требуется проверка состава входов",missing_inputs:"Нет части входных данных"};
  const taskState={verify_diagnostic:"Сначала сверить диагностический показатель",verify_model_inputs:"Сначала проверить входы моделей",prepare_assumptions:"Подготовить допущения"};
  const draw=()=>{
   reset();const m=currentModel(),t=currentTask(),preview=$("ma-preview");if(!m)return;
   host.textContent=state[m.state]||"Неизвестный статус";
   if(t){add(preview,"p",taskState[t.state]||t.state);add(preview,"p",t.question);add(preview,"p","Основание: "+t.diagnostic+" · "+(t.year??"нет года")+" · "+t.source_codes.join(", "));add(preview,"p",t.limit);}
   add(preview,"h3",m.title);add(preview,"p",m.purpose);add(preview,"p",m.limit);
   add(preview,"h4","Входные наборы");for(const f of m.inputs)add(preview,"p",f.name+" · "+(f.status==="readable"?"читается · SHA-256 "+f.sha256:"недоступен"));
   add(preview,"h4","Необходимые допущения");const a=add(preview,"ul","");for(const v of m.assumptions)add(a,"li",v);
   add(preview,"h4","Контроль результата");const c=add(preview,"ul","");for(const v of m.checks)add(c,"li",v);
   prepare.disabled=m.state!=="needs_assumptions"||!!t&&t.state!=="prepare_assumptions";
   if(/^[a-z0-9-]+\.html(?:#[a-z0-9-]+)?$/.test(m.href)){
    const u=new URL(m.href,location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);link.href=u.href;link.hidden=false;
   }
  };
  const repopulate=()=>{const t=currentTask(),ids=t?t.models:d.models.map(m=>m.id);model.replaceChildren(...ids.filter(k=>registry.has(k)).map(k=>new Option(registry.get(k).title,k)));notes.value="";draw();};
  task.onchange=repopulate;model.onchange=()=>{notes.value="";draw();};notes.oninput=draw;
  prepare.onclick=async()=>{
   const t=currentTask(),m=currentModel(),assumptions=notes.value.trim(),id=++seq;report=null;exp.disabled=true;prepare.disabled=true;
   if(!m||m.state!=="needs_assumptions"||t&&t.state!=="prepare_assumptions")return;
   if(!assumptions||assumptions.length>3000){host.textContent="Запишите допущения (до 3000 символов); значения не подставляются автоматически.";prepare.disabled=false;return;}
   host.textContent="Проверка точных входных файлов…";
   try{
    const sources=[];
    for(const f of m.inputs){const v=await Provenance.get(manifest,f.name,root);if(v.sha256!==f.sha256)throw Error("Хеш входа изменился: "+f.name);sources.push({name:f.name,sha256:v.sha256});}
    if(id!==seq)return;
    report={schema:1,kind:"model_research_specification",fingerprint:manifest.data_fingerprint,planning_sha256:entry.sha256,built:d.built,task:t,model:m.id,href:m.href,purpose:m.purpose,source_inputs:sources,required_assumptions:m.assumptions,user_assumptions:assumptions,checks:m.checks,limit:m.limit,status:"draft_not_executed"};
    host.textContent="Постановка задачи готова. Входные файлы сверены; пользовательские допущения ещё требуют проверки в самой модели.";
    exp.disabled=false;
   }catch(e){if(id===seq)host.textContent="Не удалось подтвердить входы: "+e.message;}
   finally{if(id===seq)prepare.disabled=false;}
  };
  exp.onclick=()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="model-research-specification.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
  repopulate();
 }catch(e){host.textContent="Паспорта расчёта недоступны: "+e.message;}
});
