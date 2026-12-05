/* Verified route handoff; no numerical assumptions are inferred from diagnostic signals. */
const ModelHandoff=(()=>{
 function gate(task,model,coord){
  if(!model||model.state!=="needs_assumptions")return {ready:false,reason:"Входы модели не подтверждены."};
  if(!task)return {ready:true,route:null,reason:"Самостоятельный эксперимент; вне маршрута агента."};
  if(!coord||coord.schema!==1||!Array.isArray(coord.rows))return {ready:false,reason:"Нет проверенного отчёта координации."};
  const rows=coord.rows.filter(r=>r.id===task.id);
  const codes=v=>Array.isArray(v)&&v.every(x=>typeof x==="string"&&x.length>0)?JSON.stringify([...new Set(v)].sort()):null;
  if(rows.length!==1||rows[0].year!==task.year||rows[0].title!==task.diagnostic||rows[0].question!==task.question||codes(task.source_codes)===null||codes(rows[0].source_codes)!==codes(task.source_codes)||!Array.isArray(rows[0].routes))return {ready:false,reason:"Контекст исследовательской задачи не совпадает."};
  const routes=rows[0].routes.filter(r=>r.model===model.id);
  if(routes.length!==1)return {ready:false,reason:"Нет однозначного маршрута модели."};
  const route=routes[0];
  const ready=task.state==="prepare_assumptions"&&Array.isArray(task.models)&&task.models.includes(model.id)&&route.title===model.title&&route.href===model.href&&route.limit===model.limit&&route.state==="prepare_assumptions"&&route.arithmetic==="reproduced"&&Array.isArray(route.blockers)&&route.blockers.length===0;
  return {ready,route,reason:ready?"Маршрут и арифметика подтверждены; задайте допущения.":"Сначала проверьте диагностику, входы или арифметику."};
 }
 // A reduced model is available only if its exact input is in the checked
 // research specification. It does not inherit the full model's constraints.
 const reduced={balance:{id:"balance",file:"sectors.json"},capital:{id:"capital",file:"sectors.json"},substitution:{id:"substitution",file:"price-data.json"},price:{id:"price",file:"price-data.json"}};
 function executorHandoff(spec,manifest){
  if(!spec||spec.schema!==1||spec.kind!=="model_research_specification"||spec.status!=="draft_not_executed"||!Object.hasOwn(reduced,spec.model)||!manifest||!/^[a-f0-9]{64}$/.test(manifest.data_fingerprint||"")||spec.fingerprint!==manifest.data_fingerprint||!Array.isArray(spec.source_inputs))return null;
  const route=reduced[spec.model],hash=manifest.files?.[route.file]?.sha256;
  if(!/^[a-f0-9]{64}$/.test(hash||"")||spec.source_inputs.filter(f=>f?.name===route.file).length!==1||!spec.source_inputs.some(f=>f?.name===route.file&&f.sha256===hash))return null;
  return {model:route.id,fingerprint:spec.fingerprint,source:{name:route.file,sha256:hash}};
 }
 return {gate,executorHandoff};
})();
if(typeof module!=="undefined")module.exports=ModelHandoff;
/* Read-only preparation of a model research specification. */
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",async()=>{
 const $=id=>document.getElementById(id),host=$("ma-status");if(!host)return;
 const add=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
 const task=$("ma-task"),model=$("ma-model"),notes=$("ma-assumptions"),prepare=$("ma-prepare"),exp=$("ma-export"),link=$("ma-open");
 const execute=$("ma-execute");
 let seq=0,report=null;
 const reset=()=>{seq++;report=null;exp.disabled=true;prepare.disabled=true;if(execute)execute.disabled=true;link.hidden=true;if(execute)execute.disabled=true;$("ma-preview").replaceChildren();};
 try{
  const manifest=await Provenance.validateManifest(await load("data-manifest.json")),entry=await Provenance.get(manifest,"economic-ai-planning.json",root),d=entry.data.model_passports;
  if(!d||d.schema!==1||!Array.isArray(d.models)||!Array.isArray(d.tasks))throw Error("Нет паспортов моделей");
  let coord=null,coordHash=null;
  try{
   const c=await Provenance.get(manifest,"agent-coordination.json",root),v=c.data;
   const required=["economic-ai-planning.json","economic-ai-agents.json","agent-verification.json","data-registry.json"];
   if(v.schema!==1||!v.hashes||required.some(k=>!manifest.files[k]||v.hashes[k]!==manifest.files[k].sha256)||v.hashes["economic-ai-planning.json"]!==entry.sha256)throw Error("Несовместимый снимок");
   coord=v;coordHash=c.sha256;
  }catch{}
  const registry=new Map(d.models.map(m=>[m.id,m]));
  task.replaceChildren(new Option("Самостоятельная исследовательская задача",""),...d.tasks.map(t=>new Option(t.diagnostic,t.id)));
  const currentTask=()=>d.tasks.find(t=>t.id===task.value)||null;
  const currentModel=()=>registry.get(model.value);
  const state={needs_assumptions:"Входы предварительно проверены; требуются допущения",review_inputs:"Требуется проверка состава входов",missing_inputs:"Нет части входных данных"};
  const taskState={verify_diagnostic:"Сначала сверить диагностический показатель",verify_model_inputs:"Сначала проверить входы моделей",prepare_assumptions:"Подготовить допущения"};
  const draw=()=>{
   reset();const m=currentModel(),t=currentTask(),preview=$("ma-preview");
   if(task.value&&!t){host.textContent="Запрошенная задача отсутствует в данном снимке. Выберите доступную задачу или самостоятельный эксперимент.";return;}
   if(!m){host.textContent="Запрошенная модель недоступна для выбранной задачи. Выберите доступную модель.";return;}
   host.textContent=state[m.state]||"Неизвестный статус";
   if(t){add(preview,"p",taskState[t.state]||t.state);add(preview,"p",t.question);add(preview,"p","Основание: "+t.diagnostic+" · "+(t.year??"нет года")+" · "+t.source_codes.join(", "));add(preview,"p",t.limit);}
   add(preview,"h3",m.title);add(preview,"p",m.purpose);add(preview,"p",m.limit);
   add(preview,"h4","Входные наборы");for(const f of m.inputs)add(preview,"p",f.name+" · "+(f.status==="readable"?"читается · SHA-256 "+f.sha256:"недоступен"));
   add(preview,"h4","Необходимые допущения");const a=add(preview,"ul","");for(const v of m.assumptions)add(a,"li",v);
   add(preview,"h4","Контроль результата");const c=add(preview,"ul","");for(const v of m.checks)add(c,"li",v);
   const gate=ModelHandoff.gate(t,m,coord);
   add(preview,"p",gate.reason);
   prepare.disabled=!gate.ready;
   if(/^[a-z0-9-]+\.html(?:#[a-z0-9-]+)?$/.test(m.href)){
    const u=new URL(m.href,location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);link.href=u.href;link.hidden=false;
   }
  };
  const repopulate=()=>{const t=currentTask(),ids=t?t.models:d.models.map(m=>m.id);model.replaceChildren(...ids.filter(k=>registry.has(k)).map(k=>new Option(registry.get(k).title,k)));notes.value="";draw();};
  task.onchange=repopulate;model.onchange=()=>{notes.value="";draw();};notes.oninput=draw;
  prepare.onclick=async()=>{
   const t=currentTask(),m=currentModel(),assumptions=notes.value.trim(),id=++seq;report=null;exp.disabled=true;prepare.disabled=true;
   if(task.value&&!t||!m){host.textContent="Выберите доступную задачу и модель.";return;}
   const gate=ModelHandoff.gate(t,m,coord);
   if(!gate.ready)return;
   if(!assumptions||assumptions.length>3000){host.textContent="Запишите допущения (до 3000 символов); значения не подставляются автоматически.";prepare.disabled=false;return;}
   host.textContent="Проверка точных входных файлов…";
   try{
    const sources=[];
    for(const f of m.inputs){const v=await Provenance.get(manifest,f.name,root);if(v.sha256!==f.sha256)throw Error("Хеш входа изменился: "+f.name);sources.push({name:f.name,sha256:v.sha256});}
    if(id!==seq)return;
    report={schema:1,kind:"model_research_specification",fingerprint:manifest.data_fingerprint,planning_sha256:entry.sha256,coordination_sha256:t?coordHash:null,verified_route:gate.route??null,built:d.built,task:t,model:m.id,href:m.href,purpose:m.purpose,source_inputs:sources,required_assumptions:m.assumptions,user_assumptions:assumptions,checks:m.checks,limit:m.limit,status:"draft_not_executed"};
    host.textContent="Постановка задачи готова. Входные файлы сверены; пользовательские допущения ещё требуют проверки в самой модели.";
    exp.disabled=false;if(execute)execute.disabled=!ModelHandoff.executorHandoff(report,manifest);
   }catch(e){if(id===seq)host.textContent="Не удалось подтвердить входы: "+e.message;}
   finally{if(id===seq)prepare.disabled=false;}
  };
  if(execute)execute.onclick=()=>{
   const handoff=ModelHandoff.executorHandoff(report,manifest);if(!handoff)return;
   const event=new CustomEvent("fasp-executor-handoff",{detail:handoff,cancelable:true});
   if(document.dispatchEvent(event))host.textContent="Расчётный центр не принял переход. Выберите модель вручную.";
  };
  exp.onclick=()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="model-research-specification.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
  const query=new URLSearchParams(location.search),requested=query.get("task"),requestedModel=query.get("model");
  if(requested){
   if(!d.tasks.some(t=>t.id===requested))task.add(new Option("Запрошенная задача недоступна",requested));
   task.value=requested;
  }
  repopulate();
  if(requestedModel){
   if(!Array.from(model.options).some(o=>o.value===requestedModel))model.add(new Option("Запрошенная модель недоступна",requestedModel));
   model.value=requestedModel;draw();
  }
 }catch(e){host.textContent="Паспорта расчёта недоступны: "+e.message;}
});
