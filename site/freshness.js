const Freshness=(()=>{
 const labels={ok:'Успешная загрузка',cached:'Сохранённые данные / сбой',partial:'Частичный импорт',overdue:'Просрочена проверка',waiting:'Ожидается загрузка',unavailable:'Недоступно',archive:'Исторический архив'};
 const attention=new Set(["cached","partial","overdue","waiting","unavailable"]);
 function counts(rows){const out=Object.fromEntries(Object.keys(labels).map(k=>[k,0]));for(const r of rows)if(Object.hasOwn(out,r.state))out[r.state]++;return out;}
 function filter(rows,group,state,q){const term=String(q||'').toLowerCase().trim();return rows.filter(r=>(!group||r.group===group)&&(!state||(state==='attention'?attention.has(r.state):r.state===state))&&(!term||[r.title,r.url,r.status].join(' ').toLowerCase().includes(term)))}
 return {labels,filter,counts}
})();
if(typeof module!=='undefined')module.exports=Freshness;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),form=$('fresh-form');if(!form)return;
 const group=$('fresh-group'),state=$('fresh-state'),q=$('fresh-query'),status=$('fresh-status'),host=$('fresh-table'),summary=$('fresh-summary'),more=$('fresh-more'),exp=$('fresh-export');
 const date=v=>v?new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}):'—',priority={unavailable:0,cached:1,partial:2,overdue:3,waiting:4,ok:5,archive:6};
 let limit=30,selected=[];
 try{
  const m=await Provenance.validateManifest(await load('data-manifest.json')),verified=await Provenance.get(m,'freshness.json',root),data=verified.data;
  if(data.schema!==1||!Array.isArray(data.rows)||!data.rows.length)throw Error('Некорректный реестр');
  const attention=$('fresh-attention'),resetButton=$('fresh-reset'),shown=$('fresh-shown'),cards=new Map();
  $('fresh-provenance').textContent='Проверена целостность freshness.json · SHA-256: '+verified.sha256+' · отпечаток манифеста: '+m.data_fingerprint;
  for(const g of [...new Set(data.rows.map(r=>r.group))].sort())group.add(new Option(g,g));
  restore(['fresh-group','fresh-state','fresh-query']);
  for(const [k,label] of Object.entries(Freshness.labels)){
   const item=node('button','');item.type='button';item.className='metric';item.dataset.freshState=k;
   item.append(node('b','0'),node('span',label));item.onclick=()=>{state.value=state.value===k?'':k;reset();};summary.append(item);cards.set(k,item);
  }
  let body=null,rendered=0;
  function appendRows(){
   const target=Math.min(limit,selected.length),fragment=document.createDocumentFragment();
   for(const r of selected.slice(rendered,target)){
    const tr=node('tr',''),cell=tr.insertCell(),a=node('a',r.title);a.href=r.href;
    if(pinned&&dynamicPages.has(new URL(a.href).pathname.split('/').at(-1))){const u=new URL(a.href);u.searchParams.set('snapshot',pinned);a.href=u.href}
    cell.append(a,node('small',' · '+r.group));
    if(r.url&&/^https?:\/\//.test(r.url)){const l=node('a',' Первоисточник');l.href=r.url;l.target='_blank';l.rel='noopener noreferrer';cell.append(l)}
    for(const x of [Freshness.labels[r.state],r.observation||'—',date(r.checked),date(r.success),date(r.next_check),r.policy+' · '+r.status])tr.insertCell().textContent=x;
    fragment.append(tr);
   }
   body.append(fragment);rendered=target;more.hidden=selected.length<=limit;more.textContent='Показать ещё ('+Math.min(30,selected.length-target)+')';shown.textContent='Показано '+target+' из '+selected.length+(selected.length?'':' · измените фильтры.');
  }
  function draw(){
   const scope=Freshness.filter(data.rows,group.value,'',q.value),counts=Freshness.counts(scope);
   selected=Freshness.filter(scope,'',state.value,'').sort((a,b)=>priority[a.state]-priority[b.state]||String(a.title).localeCompare(String(b.title),'ru'));
   for(const [k,item] of cards){item.querySelector('b').textContent=String(counts[k]);item.setAttribute('aria-pressed',String(state.value===k));}
   attention.setAttribute('aria-pressed',String(state.value==='attention'));
   attention.textContent='Только требующие внимания ('+Freshness.filter(scope,'','attention','').length+')';
   status.textContent='Срез контроля: '+date(data.built)+' МСК · строк: '+selected.length+' из '+data.rows.length+' · это проверка загрузки, не оценка истинности данных.';
   const table=node('table',''),head=table.createTHead().insertRow();body=table.createTBody();rendered=0;
   for(const x of ['Источник / набор','Состояние','Период наблюдения','Последняя проверка (МСК)','Последний успех (МСК)','Следующая проверка (МСК)','Правило / результат']){const th=node('th',x);th.scope='col';head.append(th);}
   host.replaceChildren(table);appendRows();exp.disabled=!selected.length;save(['fresh-group','fresh-state','fresh-query']);
  }
  function reset(){limit=30;draw()}
  group.onchange=state.onchange=q.oninput=reset;form.onsubmit=e=>{e.preventDefault();reset()};
  attention.disabled=false;resetButton.disabled=false;
  attention.onclick=()=>{state.value=state.value==='attention'?'':'attention';reset();};
  resetButton.onclick=()=>{group.value=state.value=q.value='';reset();q.focus();};
  more.onclick=()=>{limit+=30;appendRows();};
  exp.onclick=()=>csv('source-freshness.csv',[['Срез UTC',data.built],['Отпечаток манифеста',m.data_fingerprint],['Файл','freshness.json'],['SHA-256',verified.sha256],['Группа фильтра',group.value],['Состояние фильтра',state.value],['Поиск',q.value],['Группа','Набор','Статус','Наблюдение','Проверка UTC','Успех UTC','Расчётный срок UTC','Правило','Результат','URL'],...selected.map(r=>[r.group,r.title,Freshness.labels[r.state],r.observation,r.checked,r.success,r.next_check,r.policy,r.status,r.url])],m.data_fingerprint);draw()
 }catch(e){status.textContent='Реестр обновлений недоступен для этой версии: '+e.message}
});
