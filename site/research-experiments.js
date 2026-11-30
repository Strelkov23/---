/* Local experiment archive. Imported hashes are claims, not independently verified here. */
const ResearchExperiments=(()=>{
 const E=typeof module!=='undefined'?require('./sector-ai-evidence.js'):SectorAIEvidence;
 const P=typeof module!=='undefined'?require('./research-projects.js'):ResearchProjects;
 const canonical=v=>v===undefined?'undefined':v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 const read=(o,path)=>path.split('.').reduce((a,k)=>a?.[k],o);
 function validate(raw){const r=P.experiment(raw);E.packet(r.kind,r.data);return r;}
 function identity(r){
  const d=r.data,k=r.kind;
  const fixed={kind:k,fingerprint:d.fingerprint,hashes:d.hashes||d.source_sha256,observation:d.observation,group:d.group,year:d.year,common:d.common,base_output:d.base_output};
  if(k==='portfolio'){fixed.products=d.projects?.map(p=>p.observation);fixed.objective=d.result.objective;fixed.step=d.result.step;fixed.base_output_per_product=d.base_output_per_product;if(!Array.isArray(fixed.products)||!fixed.products.length||fixed.products.some(x=>!x))throw Error('Нет состава портфеля')}
  if(k==='trade')fixed.exportShare=d.exportShare;
  if(k==='technology')fixed.shared=d.assumptions?.map(p=>Object.fromEntries(['years','discount','scope','laborShare'].map(x=>[x,p[x]])));
  if(k==='placement')fixed.regions=d.result.rows?.map(x=>[x.key,x.base]);
  if(k==='resilience')fixed.groups=d.result.base?.rows?.map(x=>x.name);
  return canonical(fixed);
 }
 function compare(a,b){
  a=validate(a);b=validate(b);
  if(a.id===b.id||identity(a)!==identity(b))throw Error('Для численного сравнения нужны разные эксперименты одной модели с одинаковой базой, единицами и общими предпосылками.');
  const [title,href,units,limit,metrics,keys=['A','B'],labels=['Вариант А','Вариант Б']]=E.defs[a.kind];
  const rows=keys.flatMap((k,i)=>metrics.map(([path,label])=>{
   const x=read(a.data.result[k],path),y=read(b.data.result[k],path);
   return {variant:labels[i],metric:label,a:x,b:y,delta:x===null||y===null?null:y-x};
  }));
  if(rows.some(r=>r.delta!==null&&!Number.isFinite(r.delta)))throw Error('Некорректная разность');
  return {title,units,limit,rows,fingerprint:a.data.fingerprint};
 }
 function report(a,b,r){return ['Исследовательское сравнение экономических экспериментов',r.title,'Первый эксперимент: '+a.title,'Второй эксперимент: '+b.title,'Единицы: '+r.units,'Отпечаток: '+r.fingerprint,'Ограничения: '+r.limit,'Импортированные протоколы: контрольные суммы и результаты не пересчитаны независимо. Сравнение не подтверждает достоверность исходных данных.','',...r.rows.map(x=>x.variant+' · '+x.metric+': '+(x.a??'—')+' → '+(x.b??'—')+'; разность '+(x.delta??'—')),'','Полный протокол первого эксперимента:',JSON.stringify(a.data,null,2),'','Полный протокол второго эксперимента:',JSON.stringify(b.data,null,2)].join('\n')}
 function draw(project,adapter){
  const $=id=>document.getElementById(id);if(!$('rp-exp-kind'))return;
  const status=$('rp-exp-status'),kind=$('rp-exp-kind'),input=$('rp-exp-file'),title=$('rp-exp-title'),a=$('rp-exp-a'),b=$('rp-exp-b'),host=$('rp-exp-results'),list=$('rp-exp-list'),button=$('rp-exp-compare'),exp=$('rp-exp-report');
  const rows=project?.experiments||[],oldKind=kind.value;
  kind.replaceChildren(...Object.entries(E.defs).map(([k,d])=>new Option(d[0],k)));if(Object.hasOwn(E.defs,oldKind))kind.value=oldKind;
  for(const el of [kind,input,title])el.disabled=!project||adapter.locked;
  const oldA=a.value,oldB=b.value;for(const e of [a,b])e.replaceChildren(...rows.map(x=>new Option(x.title,x.id)));
  a.value=rows.some(x=>x.id===oldA)?oldA:rows[0]?.id||'';b.value=rows.some(x=>x.id===oldB)?oldB:rows[1]?.id||'';
  a.disabled=b.disabled=button.disabled=rows.length<2;exp.disabled=true;host.replaceChildren();list.replaceChildren();status.textContent=project?'Экспериментов: '+rows.length+' / '+P.EXP_LIMIT:'Выберите или создайте проект.';
  for(const x of rows){const item=document.createElement('p'),label=document.createElement('span'),del=document.createElement('button');label.textContent=x.title+' · '+E.defs[x.kind][0]+' · '+x.saved.slice(0,10)+' ';del.type='button';del.textContent='Удалить';del.disabled=adapter.locked;del.setAttribute('aria-label','Удалить эксперимент: '+x.title);del.onclick=()=>{if(confirm('Удалить эксперимент?'))adapter.update(rows.filter(y=>y.id!==x.id))};item.append(label,del);if(typeof ExperimentReplay!=='undefined'&&ExperimentReplay.supported(x.kind)){const check=document.createElement('button'),out=document.createElement('p');check.type='button';check.textContent='Перепроверить расчёт';check.setAttribute('aria-label','Перепроверить расчёт: '+x.title);out.id='replay-'+x.id;out.setAttribute('role','status');out.style.whiteSpace='pre-wrap';check.onclick=async()=>{check.disabled=true;out.textContent='Сверка с опубликованными данными…';try{out.textContent=ExperimentReplay.description(await ExperimentReplay.run(x))}catch(e){out.textContent='Проверка недоступна: '+e.message}finally{check.disabled=false}};item.append(check,out)}list.append(item)}
  input.onchange=async()=>{const f=input.files[0],chosenKind=kind.value,chosenTitle=title.value.trim(),projectId=project?.id;if(!f)return;try{if(f.size>P.EXP_BYTES)throw Error('Протокол превышает 1 МБ');const raw=JSON.parse(await f.text());if($('rp-select').value!==projectId)throw Error('Проект изменился во время чтения файла');const entry=validate({id:crypto.randomUUID(),title:chosenTitle||f.name.slice(0,160),kind:chosenKind,saved:new Date().toISOString(),data:raw});adapter.add(entry);title.value=''}catch(e){status.textContent='Импорт отклонён: '+e.message}finally{input.value=''}};
  let latest=null;function invalidate(){latest=null;host.replaceChildren();exp.disabled=true}a.onchange=b.onchange=invalidate;
  button.onclick=()=>{invalidate();try{const x=rows.find(r=>r.id===a.value),y=rows.find(r=>r.id===b.value),r=compare(x,y);const table=document.createElement('table'),h=table.createTHead().insertRow(),body=table.createTBody();for(const t of ['Вариант','Показатель','Первый','Второй','Разность']){const th=document.createElement('th');th.textContent=t;h.append(th)}for(const row of r.rows){const tr=body.insertRow();for(const v of [row.variant,row.metric,row.a,row.b,row.delta])tr.insertCell().textContent=v===null?'—':typeof v==='number'?v.toLocaleString('ru-RU',{maximumFractionDigits:4}):v}host.append(table);status.textContent=r.units+'. '+r.limit;latest={x,y,r};exp.disabled=false}catch(e){status.textContent=e.message}};
  exp.onclick=()=>{if(!latest)return;const u=URL.createObjectURL(new Blob([report(latest.x,latest.y,latest.r)],{type:'text/plain;charset=utf-8'})),link=document.createElement('a');link.href=u;link.download='research-experiment-comparison.txt';link.click();setTimeout(()=>URL.revokeObjectURL(u),30000)};
 }
 return {validate,identity,compare,report,draw};
})();
if(typeof module!=='undefined')module.exports=ResearchExperiments;
