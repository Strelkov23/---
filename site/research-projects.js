/* Local, bounded and independently portable research projects.
   No server requests or changes to the existing collection without a user action. */
const ResearchProjects=(()=>{
 const KEY='economics-research-projects-v1',BASKET='economics-research-collection-v1',LIMIT=50,ITEM_LIMIT=3000,MAX_BYTES=8_000_000;
 const text=(v,n=2000)=>typeof v==='string'?v.slice(0,n):'';
 const fields=['title','date','type','source','topics','authors','doi','issn','volume','issue','pages','article_number','metadata_checked','archive_revision'];
 function item(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Некорректный источник');
  let u;try{u=new URL(raw.url)}catch{throw Error('Некорректная ссылка')}
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.href.length>4096)throw Error('Недопустимая ссылка');
  if(['doi.org','dx.doi.org'].includes(u.hostname.toLowerCase())){
   let d;try{d=decodeURIComponent(u.pathname.slice(1)).toLowerCase()}catch{throw Error('Некорректный DOI')}
   if(!/^10\.\d{4,9}\/\S+$/.test(d))throw Error('Некорректный DOI');
   u=new URL('https://doi.org/'+d.split('/').map(encodeURIComponent).join('/'));
  }
  const x={url:u.href};for(const k of fields)x[k]=text(raw[k],k==='title'?4000:2000);
  if(u.hostname==='doi.org')x.doi=decodeURIComponent(u.pathname.slice(1));
  if(!x.title.trim())throw Error('Отсутствует название');
  return x
 }
 function merge(existing,incoming){
  const map=new Map();
  for(const raw of [...existing,...incoming]){
   const x=item(raw),old=map.get(x.url);
   if(old){for(const k of fields)if(x[k])old[k]=x[k]}
   else map.set(x.url,x);
   if(map.size>ITEM_LIMIT)throw Error('Лимит источников проекта: '+ITEM_LIMIT)
  }
  return [...map.values()]
 }
 const EXP_LIMIT=30,EXP_BYTES=1_000_000;
 const EXP_KINDS=new Set(['potential','investment','policy','fiscal','credit','portfolio','resilience','integrated','technology','workforce','trade','placement']);
 function experiment(raw){
  if(!raw||typeof raw.id!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(raw.id)||typeof raw.title!=='string'||!raw.title.trim()||raw.title.length>160||!EXP_KINDS.has(raw.kind)||typeof raw.saved!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.saved)||!Number.isFinite(Date.parse(raw.saved)))throw Error('Некорректный эксперимент');
  const data=raw.data,hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
  if(!data||data.schema!==1||!hash(data.fingerprint)||!hash(data.source_sha256||data.hashes?.['capital-data.json'])||!data.result||typeof data.result!=='object'||Array.isArray(data.result))throw Error('Некорректный протокол эксперимента');
  let nodes=0;
  function walk(x,depth){
   if(++nodes>100000||depth>30)throw Error('Слишком сложный протокол');
   if(x===null||typeof x==='boolean'||typeof x==='string')return;
   if(typeof x==='number'){if(!Number.isFinite(x))throw Error('Неконечное число');return}
   if(!x||typeof x!=='object')throw Error('Недопустимый тип');
   for(const [k,v] of Object.entries(x)){if(['__proto__','constructor','prototype'].includes(k))throw Error('Недопустимый ключ');walk(v,depth+1)}
  }
  walk(data,0);const s=JSON.stringify(data);if(new TextEncoder().encode(s).length>EXP_BYTES)throw Error('Протокол превышает 1 МБ');
  return {id:raw.id,title:raw.title.trim(),kind:raw.kind,saved:raw.saved,data:JSON.parse(s)};
 }
 function experiments(rows){
  if(!Array.isArray(rows)||rows.length>EXP_LIMIT)throw Error('Лимит экспериментов: '+EXP_LIMIT);
  const a=rows.map(experiment);if(new Set(a.map(x=>x.id)).size!==a.length)throw Error('Повтор идентификатора эксперимента');return a;
 }
 function addExperiment(state,id,raw){
  const next=validate(state),p=next.projects.find(x=>x.id===id);if(!p)throw Error('Проект не найден');
  p.experiments=experiments([...(p.experiments||[]),raw]);return next;
 }
 const EXCERPT_LIMIT=100;
 function excerpt(raw){
  if(!raw||typeof raw.id!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(raw.id)||typeof raw.locator!=='string'||!raw.locator.trim()||raw.locator.length>100||typeof raw.quote!=='string'||!raw.quote.trim()||raw.quote.length>600)throw Error('Нужны фрагмент до 600 символов и страница или раздел.');
  return {id:raw.id,source:item(raw.source),locator:raw.locator.trim(),quote:raw.quote.trim()};
 }
 function excerpts(rows){if(!Array.isArray(rows)||rows.length>EXCERPT_LIMIT)throw Error('Лимит фрагментов: '+EXCERPT_LIMIT);const a=rows.map(excerpt);if(new Set(a.map(x=>x.id)).size!==a.length)throw Error('Повтор идентификатора фрагмента');return a;}
 function validProject(raw){
  if(!raw||typeof raw.id!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(raw.id)||typeof raw.title!=='string'||!raw.title.trim()||raw.title.length>160||typeof raw.note!=='string'||raw.note.length>20000||!Array.isArray(raw.items)||raw.items.length>ITEM_LIMIT)throw Error('Некорректный проект');
  const e=experiments(raw.experiments===undefined?[]:raw.experiments),q=excerpts(raw.excerpts===undefined?[]:raw.excerpts);return {id:raw.id,title:raw.title.trim(),note:raw.note,items:merge([],raw.items),...(e.length?{experiments:e}:{}),...(q.length?{excerpts:q}:{})}
 }
 function validate(raw){
  if(!raw||raw.schema!==1||!Array.isArray(raw.projects)||raw.projects.length>LIMIT)throw Error('Некорректная схема проектов');
  const projects=raw.projects.map(validProject);
  if(new Set(projects.map(p=>p.id)).size!==projects.length)throw Error('Повтор идентификатора проекта');
  return {schema:1,projects}
 }
 function parse(s){if(typeof s!=='string'||new TextEncoder().encode(s).length>MAX_BYTES)throw Error('Файл слишком большой');return validate(JSON.parse(s))}
 function encode(raw){const s=JSON.stringify(validate(raw));if(new TextEncoder().encode(s).length>MAX_BYTES)throw Error('Превышен объём хранилища');return s}
 function importCopy(current,incoming,idFactory){
  const projects=[...validate(current).projects],used=new Set(projects.map(p=>p.id));
  for(const p of validate(incoming).projects){
   const id=idFactory();if(used.has(id))throw Error('Повтор идентификатора');used.add(id);projects.push({...p,id})
  }
  return validate({schema:1,projects})
 }
 function reference(x,i){return (i+1)+'. '+[x.authors,x.title].filter(Boolean).join('. ')+' // '+[x.source,x.date,x.volume&&'Т. '+x.volume,x.issue&&'№ '+x.issue,x.pages&&'С. '+x.pages,x.article_number&&'Статья '+x.article_number].filter(Boolean).join('. — ')+'. — URL: '+x.url}
 function addToProject(state,id,incoming){
  const next=validate(state);const p=next.projects.find(x=>x.id===id);
  if(!p)throw Error('Проект не найден. Обновите список проектов.');
  p.items=merge(p.items,incoming);return next
 }
 const clean=v=>String(v??'').replace(/[\r\n\t]+/g,' ').trim();
 const bib=v=>clean(v).replace(/\\/g,'/').replace(/[{}]/g,'').replace(/[%&#_$]/g,m=>'\\'+m);
 function bibtex(items){
  return merge([],items).map((x,i)=>{
   const article=x.type==='Научная статья'||Boolean(x.doi);
   const fields={title:x.title,author:clean(x.authors).split(/,\s*/).filter(Boolean).join(' and '),[article?'journal':'howpublished']:x.source,year:/^\d{4}/.test(x.date)?x.date.slice(0,4):'',volume:x.volume,number:x.issue,pages:x.pages,eid:x.article_number,issn:x.issn,doi:x.doi,url:x.url};
   return '@'+(article?'article':'misc')+'{project'+(i+1)+',\n'+Object.entries(fields).filter(([,v])=>v).map(([k,v])=>'  '+k+' = {'+bib(v)+'}').join(',\n')+'\n}'
  }).join('\n\n')
 }
 function ris(items){
  return merge([],items).map(x=>{
   const article=x.type==='Научная статья'||Boolean(x.doi);
   const pages=clean(x.pages).split(/[-–—]/);
   return ['TY  - '+(article?'JOUR':'GEN'),'TI  - '+clean(x.title),...clean(x.authors).split(/,\s*/).filter(Boolean).map(v=>'AU  - '+v),...Object.entries({[article?'JO':'T2']:x.source,PY:/^\d{4}/.test(x.date)?x.date.slice(0,4):'',VL:x.volume,IS:x.issue,SP:pages[0],EP:pages.length===2?pages[1]:'',SN:x.issn,DO:x.doi,UR:x.url}).filter(([,v])=>v).map(([k,v])=>k+'  - '+clean(v)),'ER  - '].join('\r\n')
  }).join('\r\n\r\n')
 }
 return {KEY,BASKET,LIMIT,ITEM_LIMIT,MAX_BYTES,item,merge,validate,parse,encode,importCopy,reference,addToProject,bibtex,ris,experiment,addExperiment,EXP_LIMIT,EXP_BYTES,excerpt,excerpts,EXCERPT_LIMIT}
})();
if(typeof module!=='undefined')module.exports=ResearchProjects;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',()=>{
 const P=ResearchProjects,$=id=>document.getElementById(id);if(!$('rp-select'))return;
 let state={schema:1,projects:[]},selected='',locked=false;
 const status=s=>$('rp-status').textContent=s;
 const get=()=>state.projects.find(p=>p.id===selected);
 const uid=()=>globalThis.crypto.randomUUID();
 function download(name,s,type){const u=URL.createObjectURL(new Blob([s],{type})),a=node('a','');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000)}
 function persist(next){const encoded=P.encode(next);localStorage.setItem(P.KEY,encoded);state=P.parse(encoded)}
 function change(action){try{if(locked)throw Error('Хранилище недоступно или повреждено; старые данные не перезаписаны');action()}catch(e){status('Не сохранено: '+e.message)}}
 try{state=P.parse(localStorage.getItem(P.KEY)||'{"schema":1,"projects":[]}')}catch(e){locked=true;status('Не удалось прочитать проекты. Старые данные не перезаписаны.')}
 function draw(){
  const p=get(),list=$('rp-select');list.replaceChildren(new Option('Новый проект',''));for(const x of state.projects)list.add(new Option(x.title,x.id));list.value=selected;
  $('rp-title').value=p?.title||'';$('rp-note').value=p?.note||'';
  for(const id of ['rp-save','rp-add','rp-delete'])$(id).disabled=locked||!p;
  for(const id of ['rp-csv','rp-txt','rp-bibtex','rp-ris','rp-to-basket'])$(id).disabled=!p?.items.length;
  $('rp-create').disabled=locked;$('rp-import').disabled=locked;$('rp-export').disabled=locked;
  $('rp-count').textContent=p?'Источников: '+p.items.length:'Выберите или создайте проект.';
  if(typeof ResearchExperiments!=='undefined')ResearchExperiments.draw(p,{locked,add:entry=>change(()=>{if(get()?.id!==p.id)throw Error('Проект изменился');update({...draft(),experiments:[...(get().experiments||[]),entry]});draw();status('Эксперимент сохранён')}),update:next=>change(()=>{update({...draft(),experiments:next});draw();status('Эксперименты сохранены')})});
  if(typeof ResearchSynthesisReport!=='undefined')ResearchSynthesisReport.draw(p);
  if(typeof LiteratureEvidence!=='undefined')LiteratureEvidence.draw(p,{locked,save:next=>change(()=>{if(get()?.id!==p.id)throw Error('Проект изменился');update({...draft(),excerpts:next});draw();status('Фрагменты сохранены')})});
  const host=$('rp-items');host.replaceChildren();if(!p?.items.length)return;
  const table=node('table',''),tr=table.createTHead().insertRow();for(const k of ['Источник','Авторы / дата','Библиографические сведения','Действие'])tr.append(node('th',k));
  const body=table.createTBody();p.items.forEach(x=>{
   const row=body.insertRow(),link=node('a',x.title);link.href=x.url;link.target='_blank';link.rel='noopener noreferrer';row.insertCell().append(link);
   row.insertCell().textContent=[x.authors,x.date].filter(Boolean).join(' · ');row.insertCell().textContent=[x.source,x.issn,x.volume,x.issue,x.pages||x.article_number].filter(Boolean).join(' · ');
   const btn=node('button','Удалить');btn.type='button';btn.disabled=locked;btn.setAttribute('aria-label','Удалить источник: '+x.title);btn.onclick=()=>change(()=>{update({...draft(),items:p.items.filter(z=>z.url!==x.url)});draw();status('Источник удалён')});row.insertCell().append(btn)
  });host.append(table)
 }
 function draft(){const p=get();return {...p,title:$('rp-title').value,note:$('rp-note').value}}
 function update(p){persist({schema:1,projects:state.projects.map(x=>x.id===p.id?p:x)})}
 function readBasket(){const raw=JSON.parse(localStorage.getItem(P.BASKET)||'[]');if(!Array.isArray(raw)||raw.length>P.ITEM_LIMIT)throw Error('Общая подборка превышает лимит или повреждена');return P.merge([],raw)}
 function dirty(){const p=get();return $('rp-title').value!==(p?.title||'')||$('rp-note').value!==(p?.note||'')}
 $('rp-select').onchange=()=>{if(dirty()&&!confirm('Переключить проект без сохранения изменений?')){$('rp-select').value=selected;return}selected=$('rp-select').value;draw();status('')};
 $('rp-create').onclick=()=>change(()=>{const title=$('rp-title').value.trim();if(!title)throw Error('Введите название');const id=uid();persist({schema:1,projects:[...state.projects,{id,title,note:$('rp-note').value,items:[]}]});selected=id;draw();status('Проект создан')});
 $('rp-save').onclick=()=>change(()=>{update(draft());draw();status('Изменения сохранены')});
 $('rp-add').onclick=()=>change(()=>{const items=P.merge(get().items,readBasket());update({...draft(),items});draw();status('Общая подборка добавлена, повторные ссылки объединены')});
 $('rp-delete').onclick=()=>change(()=>{if(!confirm('Удалить выбранный проект? Общая подборка останется без изменений.'))return;persist({schema:1,projects:state.projects.filter(x=>x.id!==selected)});selected='';draw();status('Проект удалён')});
 $('rp-to-basket').onclick=()=>change(()=>{const items=P.merge(readBasket(),get().items);localStorage.setItem(P.BASKET,JSON.stringify(items));status('Источники добавлены в общую подборку без удаления прежних')});
 $('rp-csv').onclick=()=>csv('research-project-bibliography.csv',[['Название проекта','Авторы','Название','Дата','Источник','ISSN','Том','Номер','Страницы','Номер статьи','DOI','URL','Редакция каталога'],...get().items.map(x=>[get().title,x.authors,x.title,x.date,x.source,x.issn,x.volume,x.issue,x.pages,x.article_number,x.doi,x.url,x.archive_revision])]);
 $('rp-txt').onclick=()=>download('research-project-references.txt','Рабочая библиография: '+get().title+'\n\n'+get().items.map(P.reference).join('\n'),'text/plain;charset=utf-8');
 $('rp-bibtex').onclick=()=>download('research-project.bib',P.bibtex(get().items),'text/plain;charset=utf-8');
 $('rp-ris').onclick=()=>download('research-project.ris',P.ris(get().items),'application/x-research-info-systems');
 $('rp-export').onclick=()=>change(()=>{if(dirty())throw Error('Сначала сохраните изменения');download('research-projects.json',P.encode(state),'application/json')});
 $('rp-import').onchange=async()=>{const input=$('rp-import'),file=input.files[0];if(!file)return;try{if(locked||file.size>P.MAX_BYTES)throw Error('Файл слишком большой или хранилище недоступно');if(dirty())throw Error('Сначала сохраните изменения');const incoming=P.parse(await file.text());persist(P.importCopy(state,incoming,uid));draw();status('Импортированы отдельные проекты: '+incoming.projects.length)}catch(e){status('Импорт отклонён: '+e.message)}finally{input.value=''}};
 draw()
});
