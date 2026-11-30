/* Explicit, bounded scientific drafting from selected local evidence. */
const ResearchSynthesisReport=(()=>{
 const P=typeof module!=='undefined'?require('./research-projects.js'):ResearchProjects;
 const E=typeof module!=='undefined'?require('./sector-ai-evidence.js'):SectorAIEvidence;
 const X=typeof module!=='undefined'?require('./research-experiments.js'):ResearchExperiments;
 const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 const clip=(v,n)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').slice(0,n):'';
 const fmt=v=>v===null?'нет наблюдения':Number.isFinite(v)?String(Number(v.toPrecision(10))):(()=>{throw Error('Некорректное число')})();
 function period(v){
  if(typeof v!=='string')return null;
  if(/^\d{4}$/.test(v))return {freq:'annual',key:Number(v)};
  if(/^\d{4}-(0[1-9]|1[0-2])$/.test(v))return {freq:'monthly',key:Number(v.slice(0,4))*12+Number(v.slice(5))-1};
  return null;
 }
 function statistical(report,index){
  if(report?.schema!==1||report.method_version!=='1.0'||!hash(report.data_fingerprint)||!Array.isArray(report.series)||report.series.length>20||!Number.isInteger(index))throw Error('Нужен JSON из конструктора статистических докладов.');
  const s=report.series[index],p=s?.passport,rows=s?.summary?.rows,a=period(report.start),b=period(report.end);
  if(!p||!clip(p.title,160)||!clip(p.unit,100)||!hash(s.sha256)||!a||!b||a.freq!==b.freq||b.key<a.key||!Array.isArray(rows)||rows.length!==b.key-a.key+1||rows.length>2401)throw Error('Несопоставимый статистический ряд.');
  const values=rows.map((r,i)=>{
   const t=period(r.period);if(!t||t.freq!==a.freq||t.key!==a.key+i||r.value!==null&&!Number.isFinite(r.value))throw Error('Нарушена последовательность наблюдений.');
   return {period:r.period,value:r.value};
  });
  const actual=values.filter(r=>r.value!==null),first=values[0].value,last=values.at(-1).value,delta=first===null||last===null?null:last-first;
  if(delta!==null&&!Number.isFinite(delta))throw Error('Недопустимое изменение');
  const source=P.item({title:p.title,url:p.source}).url;
  return {title:clip(p.title,160),unit:clip(p.unit,100),territory:clip(s.territory,100),start:report.start,end:report.end,observed:actual.length,expected:values.length,first,last,delta,source,sha256:s.sha256,fingerprint:report.data_fingerprint,rows:values};
 }
 const D=typeof module!=='undefined'?require('./data-registry.js'):DataRegistry;
 const B=typeof module!=='undefined'?require('./report-builder.js'):ReportBuilder;
 const R=typeof module!=='undefined'?require('./experiment-replay.js'):ExperimentReplay;
 const sourceFile=p=>['capital','capacity'].includes(p.group)?'capital-data.json':p.file;
 function identify(report,index,manifest,registry){
  statistical(report,index);
  const s=report.series[index];
  if(report.data_fingerprint!==manifest?.data_fingerprint)return {state:'snapshot_mismatch'};
  const matches=registry?.rows?.filter(p=>p.id===s.passport.id)||[];
  if(matches.length!==1)return {state:'passport_mismatch'};
  const p=matches[0],file=sourceFile(p);
  if(!p.count||['forecast','cbr'].includes(p.group)||p.measurement_kind==='Цель, не фактическое наблюдение'||R.diff(p,s.passport,'passport').length||s.file!==file)return {state:'passport_mismatch'};
  if(manifest.files?.[file]?.sha256!==s.sha256)return {state:'snapshot_mismatch'};
  return {state:'ready',passport:p,file};
 }
 function verifyStatistical(report,index,manifest,registry,entry){
  const found=identify(report,index,manifest,registry);
  if(found.state!=='ready')return {state:found.state,differences:[]};
  const s=report.series[index];
  if(entry?.sha256!==s.sha256)return {state:'snapshot_mismatch',differences:[]};
  const expected=B.describe(D.observations(found.passport,entry.data),{start:report.start,end:report.end,territory:s.territory});
  const differences=R.diff(expected,s.summary,'summary');
  // Imported observation levels must match exactly, not only within model tolerance.
  for(let i=0;i<expected.rows.length&&differences.length<50;i++)if(expected.rows[i].value!==s.summary.rows[i]?.value&&!differences.includes('summary.rows.'+i+'.value'))differences.push('summary.rows.'+i+'.value');
  return {state:differences.length?'mismatch':'reproduced',differences};
 }
 async function verifySources(exp,report,index){
  const m=await Provenance.validateManifest(await load('data-manifest.json'));
  if(report.data_fingerprint!==m.data_fingerprint)return {statistics:{state:'snapshot_mismatch',differences:[]},model:{state:'snapshot_mismatch'}};
  const registry=await Provenance.get(m,'data-registry.json',root),found=identify(report,index,m,registry.data);
  const statistics=found.state==='ready'?verifyStatistical(report,index,m,registry.data,await Provenance.get(m,found.file,root)):{state:found.state,differences:[]};
  const model=R.supported(exp.kind)?R.verify(exp,m,await Provenance.get(m,'capital-data.json',root)):{state:'unsupported'};
  return {statistics,model};
 }
 function verificationText(v){
  const labels={reproduced:'совпадает с повторным расчётом',snapshot_mismatch:'другая редакция или контрольная сумма',passport_mismatch:'паспорт ряда не совпадает',observation_mismatch:'исходное наблюдение не совпадает',mismatch:'обнаружены расхождения',unsupported:'повторный расчёт пока недоступен'};
  return ['Статистический ряд: '+labels[v.statistics.state],'Эксперимент: '+labels[v.model.state],...(v.statistics.differences||[]).map(x=>'Статистика: '+x),...(v.model.differences||[]).map(x=>'Модель: '+x),...(v.model.ledger||[]).map(x=>'Баланс: '+x),'Сверка с опубликованным снимком не подтверждает научную причинность или содержание статьи.'].join('\n');
 }
 function prepare(raw,report,index,item,question){
  const exp=X.validate(raw),s=statistical(report,index),bib=P.item(item);
  if(exp.data.fingerprint!==s.fingerprint)throw Error('Разные отпечатки статистических данных. Для совместного доклада выберите одну редакцию.');
  const q=clip(question,400).trim();if(!q)throw Error('Введите исследовательский вопрос.');
  const model=E.packet(exp.kind,exp.data),cards=model.cards.map(c=>({...c,limit:clip(c.limit+' Импортированный протокол, не пересчитан независимо.',300)}));
  cards.push({id:'knowledge-4',title:'Статистический ряд: '+s.title,description:s.territory+'; '+s.start+' — '+s.end+'; единица: '+s.unit+'; наблюдений '+s.observed+'/'+s.expected+'; начало '+fmt(s.first)+'; конец '+fmt(s.last)+'; разность '+fmt(s.delta)+'; SHA-256 '+s.sha256+'.',limit:'Описательные результаты по импортированным наблюдениям; подлинность источника не проверена повторно. Пропуски не заполнены. Не причинная оценка.',href:s.source});
  cards.push({id:'knowledge-5',title:clip(bib.title,220),description:[clip(bib.authors,180),clip(bib.source,160),clip(bib.date,40),clip(bib.doi,120)].filter(Boolean).join(' · ')||'Библиографическая запись без дополнительных метаданных.',limit:'Только библиографические сведения. Полный текст не анализировался; нельзя приписывать авторам выводы или цитаты.',href:bib.url});
  return {kind:'research-draft',fingerprint:model.fingerprint,cards,total:5,eligible:5,question:q,experiment:exp,statistic:s,bibliography:bib};
 }
 function canDraft(v){return v?.statistics?.state==='reproduced'&&['reproduced','unsupported'].includes(v?.model?.state);}
 function verifiedCards(cards,v){
  if(!canDraft(v))throw Error('Сначала завершите сверку источников без расхождений.');
  return cards.map((c,i)=>{
   if(i<3){
    const status=v.model.state==='reproduced'?'Повторный расчёт совпал; не независимая валидация. ':'Модель не поддерживает повторный расчёт; результат импортирован. ';
    return {...c,limit:clip(status+c.limit.replace(' Импортированный протокол, не пересчитан независимо.',''),300)};
   }
   if(i===3)return {...c,limit:'Значения сверены с опубликованным снимком и паспортом. Пропуски не заполнены. Не причинная оценка.'};
   return {...c};
  });
 }
 function report(d){return ['Научно-аналитический материал — исследовательский протокол','Вопрос: '+d.question,'Общий заявленный отпечаток: '+d.fingerprint,'Импортированные источники и расчёты не прошли независимую проверку. Сопоставимость редакции не доказывает причинной связи.','',...d.cards.flatMap(c=>['['+c.id+'] '+c.title,c.description,c.limit,c.href,'']),...(d.verification?['Сверка с опубликованными данными:',verificationText(d.verification),'']:[]),'Полный протокол эксперимента:',JSON.stringify(d.experiment.data,null,2),'','Статистические наблюдения:',JSON.stringify(d.statistic,null,2),'','Библиографическая запись:',P.reference(d.bibliography,0),'','Следующие шаги: проверить первоисточники, методику, альтернативные объяснения и устойчивость результатов.'].join('\n')}
 function draw(project){
  const $=id=>document.getElementById(id);if(!$('rp-syn-experiment'))return;
  const exp=$('rp-syn-experiment'),bib=$('rp-syn-paper'),file=$('rp-syn-file'),series=$('rp-syn-series'),question=$('rp-syn-question'),status=$('rp-syn-status'),host=$('rp-syn-preview'),build=$('rp-syn-build'),ai=$('rp-syn-ai'),save=$('rp-syn-save'),check=$('rp-syn-check'),checkStatus=$('rp-syn-check-status');
  const experiments=project?.experiments||[],items=project?.items||[];let stat=null,latest=null,epoch=0;
  const revoke=()=>document.dispatchEvent(new CustomEvent('economic-model-invalidate',{detail:{kind:'research-draft'}}));revoke();
  exp.replaceChildren(...experiments.map(x=>new Option(x.title,x.id)));bib.replaceChildren(...items.map((x,i)=>new Option(x.title,String(i))));
  file.value='';series.replaceChildren();question.value='';host.replaceChildren();checkStatus.textContent='';check.disabled=true;
  exp.disabled=!experiments.length;bib.disabled=!items.length;file.disabled=!project;question.disabled=!project;series.disabled=true;build.disabled=true;ai.disabled=save.disabled=true;
  function invalidate(){revoke();latest=null;host.replaceChildren();checkStatus.textContent='';check.disabled=true;ai.disabled=save.disabled=true;build.disabled=!stat||!experiments.length||!items.length||!series.options.length;}
  exp.onchange=bib.onchange=series.onchange=question.oninput=invalidate;
  const readFile=async()=>{const f=file.files[0],id=++epoch;stat=null;series.replaceChildren();series.disabled=true;invalidate();if(!f)return;
   try{if(f.size>2_000_000)throw Error('Файл превышает 2 МБ');const raw=JSON.parse(await f.text());if(id!==epoch||file.onchange!==readFile||$('rp-select').value!==project?.id)return;if(!Array.isArray(raw.series)||raw.series.length>20)throw Error('Нет допустимых рядов.');
    const options=[];for(let i=0;i<raw.series.length;i++){try{const s=statistical(raw,i);options.push(new Option(s.title+' · '+s.unit,String(i)))}catch{}}
    if(!options.length)throw Error('Нет сопоставимых рядов.');stat=raw;series.replaceChildren(...options);series.disabled=false;invalidate();status.textContent='Выберите ряд и сформируйте материал.';
   }catch(e){if(id===epoch&&file.onchange===readFile)status.textContent='Импорт отклонён: '+e.message}
  };
  file.onchange=readFile;
  function preview(cards){
   host.replaceChildren();
   for(const c of cards){const art=document.createElement('article');for(const [tag,value] of [['h3','['+c.id+'] '+c.title],['p',c.description],['p',c.limit]]){const el=document.createElement(tag);el.textContent=value;art.append(el)}host.append(art)}
  }
  build.onclick=()=>{invalidate();try{
   latest=prepare(experiments.find(x=>x.id===exp.value),stat,Number(series.value),items[Number(bib.value)],question.value);
   preview(latest.cards);status.textContent='Подготовлено 5 карточек. Выполняется сверка; заметки и полный протокол не передаются ИИ.';handler();
  }catch(e){status.textContent=e.message}};
  const handler=async()=>{
   if(!latest)return;revoke();const current=latest,raw=stat,index=Number(series.value);
   check.disabled=ai.disabled=save.disabled=true;checkStatus.textContent='Сверка с опубликованным снимком…';
   try{
    const v=await verifySources(current.experiment,raw,index);
    if(latest!==current||check.onclick!==handler)return;
    current.verification=v;checkStatus.textContent=verificationText(v);
    ai.disabled=!canDraft(v);
    preview(canDraft(v)?verifiedCards(current.cards,v):current.cards);
    status.textContent=canDraft(v)?(v.model.state==='unsupported'?'Статистика сверена. Модель не проверена повторно; ИИ получит это ограничение.':'Статистика и эксперимент сверены. Можно подготовить черновик.'):'Обнаружено препятствие для передачи ИИ. Скачайте локальный протокол для проверки.';
    save.disabled=false;
   }catch(e){if(latest!==current||check.onclick!==handler)return;delete current.verification;checkStatus.textContent='Сверка недоступна: '+e.message;status.textContent='Повторите сверку или скачайте локальный протокол. Передача ИИ недоступна.';preview(current.cards);ai.disabled=true;save.disabled=false;}
   finally{if(latest===current&&check.onclick===handler)check.disabled=false;}
  };
  check.onclick=handler;
  ai.onclick=()=>{if(!latest||ai.disabled||!canDraft(latest.verification))return;const {kind,fingerprint,total,eligible,question}=latest,cards=verifiedCards(latest.cards,latest.verification);if(document.dispatchEvent(new CustomEvent('economic-model-evidence',{detail:{kind,fingerprint,cards,total,eligible,question},cancelable:true})))status.textContent='Панель ИИ недоступна.'};
  save.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([report(latest)],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='research-synthesis.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)};
  status.textContent=project?'Выберите эксперимент, библиографическую запись и импортируйте статистический доклад.':'Выберите или создайте проект.';
 }
 return {statistical,identify,verifyStatistical,verifySources,verificationText,canDraft,verifiedCards,prepare,report,draw};
})();
if(typeof module!=='undefined')module.exports=ResearchSynthesisReport;
