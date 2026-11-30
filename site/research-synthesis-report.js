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
 function prepare(raw,report,index,item,question){
  const exp=X.validate(raw),s=statistical(report,index),bib=P.item(item);
  if(exp.data.fingerprint!==s.fingerprint)throw Error('Разные отпечатки статистических данных. Для совместного доклада выберите одну редакцию.');
  const q=clip(question,400).trim();if(!q)throw Error('Введите исследовательский вопрос.');
  const model=E.packet(exp.kind,exp.data),cards=model.cards.map(c=>({...c,limit:clip(c.limit+' Импортированный протокол, не пересчитан независимо.',300)}));
  cards.push({id:'knowledge-4',title:'Статистический ряд: '+s.title,description:s.territory+'; '+s.start+' — '+s.end+'; единица: '+s.unit+'; наблюдений '+s.observed+'/'+s.expected+'; начало '+fmt(s.first)+'; конец '+fmt(s.last)+'; разность '+fmt(s.delta)+'; SHA-256 '+s.sha256+'.',limit:'Описательные результаты по импортированным наблюдениям; подлинность источника не проверена повторно. Пропуски не заполнены. Не причинная оценка.',href:s.source});
  cards.push({id:'knowledge-5',title:clip(bib.title,220),description:[clip(bib.authors,180),clip(bib.source,160),clip(bib.date,40),clip(bib.doi,120)].filter(Boolean).join(' · ')||'Библиографическая запись без дополнительных метаданных.',limit:'Только библиографические сведения. Полный текст не анализировался; нельзя приписывать авторам выводы или цитаты.',href:bib.url});
  return {kind:'research-draft',fingerprint:model.fingerprint,cards,total:5,eligible:5,question:q,experiment:exp,statistic:s,bibliography:bib};
 }
 function report(d){return ['Научно-аналитический материал — исследовательский протокол','Вопрос: '+d.question,'Общий заявленный отпечаток: '+d.fingerprint,'Импортированные источники и расчёты не прошли независимую проверку. Сопоставимость редакции не доказывает причинной связи.','',...d.cards.flatMap(c=>['['+c.id+'] '+c.title,c.description,c.limit,c.href,'']),'Полный протокол эксперимента:',JSON.stringify(d.experiment.data,null,2),'','Статистические наблюдения:',JSON.stringify(d.statistic,null,2),'','Библиографическая запись:',P.reference(d.bibliography,0),'','Следующие шаги: проверить первоисточники, методику, альтернативные объяснения и устойчивость результатов.'].join('\n')}
 function draw(project){
  const $=id=>document.getElementById(id);if(!$('rp-syn-experiment'))return;
  const exp=$('rp-syn-experiment'),bib=$('rp-syn-paper'),file=$('rp-syn-file'),series=$('rp-syn-series'),question=$('rp-syn-question'),status=$('rp-syn-status'),host=$('rp-syn-preview'),build=$('rp-syn-build'),ai=$('rp-syn-ai'),save=$('rp-syn-save');
  const experiments=project?.experiments||[],items=project?.items||[];let stat=null,latest=null,epoch=0;
  exp.replaceChildren(...experiments.map(x=>new Option(x.title,x.id)));bib.replaceChildren(...items.map((x,i)=>new Option(x.title,String(i))));
  file.value='';series.replaceChildren();question.value='';host.replaceChildren();
  exp.disabled=!experiments.length;bib.disabled=!items.length;file.disabled=!project;question.disabled=!project;series.disabled=true;build.disabled=true;ai.disabled=save.disabled=true;
  function invalidate(){latest=null;host.replaceChildren();ai.disabled=save.disabled=true;build.disabled=!stat||!experiments.length||!items.length||!series.options.length;}
  exp.onchange=bib.onchange=series.onchange=question.oninput=invalidate;
  file.onchange=async()=>{const f=file.files[0],id=++epoch;stat=null;series.replaceChildren();series.disabled=true;invalidate();if(!f)return;
   try{if(f.size>2_000_000)throw Error('Файл превышает 2 МБ');const raw=JSON.parse(await f.text());if(id!==epoch||$('rp-select').value!==project?.id)return;if(!Array.isArray(raw.series)||raw.series.length>20)throw Error('Нет допустимых рядов.');
    const options=[];for(let i=0;i<raw.series.length;i++){try{const s=statistical(raw,i);options.push(new Option(s.title+' · '+s.unit,String(i)))}catch{}}
    if(!options.length)throw Error('Нет сопоставимых рядов.');stat=raw;series.replaceChildren(...options);series.disabled=false;invalidate();status.textContent='Выберите ряд и сформируйте материал.';
   }catch(e){if(id===epoch)status.textContent='Импорт отклонён: '+e.message}
  };
  build.onclick=()=>{invalidate();try{latest=prepare(experiments.find(x=>x.id===exp.value),stat,Number(series.value),items[Number(bib.value)],question.value);for(const c of latest.cards){const art=document.createElement('article');for(const [tag,value] of [['h3','['+c.id+'] '+c.title],['p',c.description],['p',c.limit]]){const el=document.createElement(tag);el.textContent=value;art.append(el)}host.append(art)}ai.disabled=save.disabled=false;status.textContent='Подготовлено 5 карточек. Заметки проекта и полный протокол не передаются ИИ.'}catch(e){status.textContent=e.message}};
  ai.onclick=()=>{if(!latest)return;const {kind,fingerprint,cards,total,eligible,question}=latest;if(document.dispatchEvent(new CustomEvent('economic-model-evidence',{detail:{kind,fingerprint,cards,total,eligible,question},cancelable:true})))status.textContent='Панель ИИ недоступна.'};
  save.onclick=()=>{if(!latest)return;const url=URL.createObjectURL(new Blob([report(latest)],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='research-synthesis.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000)};
  status.textContent=project?'Выберите эксперимент, библиографическую запись и импортируйте статистический доклад.':'Выберите или создайте проект.';
 }
 return {statistical,prepare,report,draw};
})();
if(typeof module!=='undefined')module.exports=ResearchSynthesisReport;
