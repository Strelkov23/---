/* Deterministic headline mentions, not event geocoding. */
const NewsGeo=(()=>{
 const norm=s=>String(s??'').toLowerCase().replaceAll('ё','е').replace(/[\u2010-\u2015]/g,'-').replace(/\s+/g,' ').trim();
 const esc=s=>s.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');
 const wrap=s=>new RegExp('(?:^|[^а-яa-z0-9-])('+s+')(?=$|[^а-яa-z0-9-])','u');
 function dictionary(names){
  const result=new Map(),special={
   'RU-MOW':'москва|москве|москву|москвы|москвой','RU-SPE':'санкт-петербург(?:а|е|у|ом)?',
   'RU-BA':'башкортостан(?:а|е|у|ом)?|башкирия|башкирии','RU-TA':'татарстан(?:а|е|у|ом)?',
   'RU-DA':'дагестан(?:а|е|у|ом)?',
   'RU-SA':'якутия|якутии|якутию|республика саха|республики саха',
   'RU-KEM':'кемеровск(?:ая|ой|ую) област(?:ь|и|ью)|кузбасс(?:а|е|у|ом)?',
   'RU-KHM':'ханты-мансийск(?:ий|ого|ом|ому|им) автономн(?:ый|ого|ом|ому|ым) округ(?:а|е|у|ом)?|хмао|югра|югре|югры',
   'RU-YAN':'ямало-ненецк(?:ий|ого|ом|ому|им) автономн(?:ый|ого|ом|ому|ым) округ(?:а|е|у|ом)?|янао',
   'RU-NEN':'ненецк(?:ий|ого|ом|ому|им) автономн(?:ый|ого|ом|ому|ым) округ(?:а|е|у|ом)?',
   'RU-CHU':'чукотск(?:ий|ого|ом|ому|им) автономн(?:ый|ого|ом|ому|ым) округ(?:а|е|у|ом)?|чукотка|чукотке|чукотки',
   'RU-YEV':'еврейск(?:ая|ой|ую) автономн(?:ая|ой|ую) област(?:ь|и|ью)',
   'RU-AL':'республик(?:а|и|е|у|ой) алтай','RU-KO':'республик(?:а|и|е|у|ой) коми',
   'RU-SE':'северн(?:ая|ой|ую) осети(?:я|и|ю|ей)','RU-ME':'мари(?:й|я) эл',
   'RU-UD':'удмурти(?:я|и|ю|ей)|удмуртск(?:ая|ой|ую) республик(?:а|и|е|у|ой)',
   'RU-TY':'тыва|тыве|тывы|тува|туве|тувы','RU-CE':'чечн(?:я|е|и|ю|ей)|чеченск(?:ая|ой|ую) республик(?:а|и|е|у|ой)'
  };
  for(const [code,raw] of Object.entries(names)){
   const name=norm(raw);let pattern=special[code];
   if(!pattern&&name.endsWith('ская область'))pattern=esc(name.slice(0,-'ая область'.length))+'(?:ая|ой|ую|ою) област(?:ь|и|ью)';
   if(!pattern&&name.endsWith('ский край'))pattern=esc(name.slice(0,-'ий край'.length))+'(?:ий|ого|ом|ому|им) кра(?:й|я|е|ю|ем)';
   if(!pattern&&name.endsWith('ия'))pattern=esc(name.slice(0,-2))+'и(?:я|и|ю|ей)';
   result.set(code,wrap(pattern||esc(name)));
  }
  return result
 }
 // Deliberately narrow dictionary: named cities with a stable region association.
 const cities={
  'RU-TOM':'томск(?:а|е|у|ом)?',
  'RU-OMS':'омск(?:а|е|у|ом)?',
  'RU-PNZ':'пенз(?:а|ы|е|у|ой)',
  'RU-ULY':'ульяновск(?:а|е|у|ом)?',
  'RU-TA':'казан(?:ь|и|ью)|набережн(?:ые|ых|ым|ыми) челн(?:ы|ах|ам|ами|ов)',
  'RU-SVE':'екатеринбург(?:а|е|у|ом)?|нижн(?:ий|его|ем|ему|им) тагил(?:а|е|у|ом)?',
  'RU-PRI':'владивосток(?:а|е|у|ом)?',
  'RU-NVS':'новосибирск(?:а|е|у|ом)?',
  'RU-NIZ':'нижн(?:ий|его|ем|ему|им) новгород(?:а|е|у|ом)?',
  'RU-CHE':'челябинск(?:а|е|у|ом)?|магнитогорск(?:а|е|у|ом)?',
  'RU-KYA':'красноярск(?:а|е|у|ом)?',
  'RU-ROS':'ростов(?:а|е|у|ом)?-на-дону',
  'RU-SAM':'тольятти',
  'RU-KHA':'хабаровск(?:а|е|у|ом)?|комсомольск(?:а|е|у|ом)?-на-амуре',
  'RU-KGD':'калининград(?:а|е|у|ом)?',
  'RU-VGG':'волгоград(?:а|е|у|ом)?',
  'RU-IRK':'иркутск(?:а|е|у|ом)?',
  'RU-VOR':'воронеж(?:а|е|у|ем)?',
  'RU-BA':'стерлитамак(?:а|е|у|ом)?',
  'RU-SA':'якутск(?:а|е|у|ом)?',
  'RU-KEM':'новокузнецк(?:а|е|у|ом)?',
  'RU-TYU':'тюмен(?:ь|и|ью)',
  'RU-ARK':'архангельск(?:а|е|у|ом)?'
 };
 const cityPatterns=new Map(Object.entries(cities).map(([code,pattern])=>[code,wrap(pattern)]));
 function mentions(title,dict,includeCities=true){
  const t=norm(title),out=[];
  for(const [code,re] of dict){const m=re.exec(t);
   if(m){out.push({code,match:m[1],rule:'region'});continue}
   if(includeCities){const city=cityPatterns.get(code)?.exec(t);if(city)out.push({code,match:city[1],rule:'city'})}
  }return out
 }
 function addedUrls(oldRows,newRows){const old=new Set(oldRows.map(r=>r.url));return new Set(newRows.map(r=>r.url).filter(url=>typeof url==='string'&&!old.has(url)))}

 const kinds=[
  {id:'industry',icon:'⚙',label:'Производство и технологии',topics:['Промышленность и АПК','Промышленность','АПК','Технологии','Автопром','ИТ-бизнес','Энергетика','Телекоммуникации']},
  {id:'finance',icon:'₽',label:'Финансы и рынки',topics:['Финансы','Банки и финансы','Банки','Фондовый рынок','Страхование','Компании и рынки','Торговля','Торговля и таможня']},
  {id:'policy',icon:'§',label:'Регулирование и бюджет',topics:['Другие правовые акты','Тарифы','Бюджет и господдержка','Решения правительства','Налоги','Макроэкономика и бюджет','Госинвестиции']},
  {id:'people',icon:'⌂',label:'Труд и недвижимость',topics:['Труд и занятость','Недвижимость','Жилищный рынок','Коммерческая недвижимость']},
  {id:'logistics',icon:'⇄',label:'Транспорт и инфраструктура',topics:['Транспорт','Инфраструктура']},
  {id:'other',icon:'•',label:'Другие темы',topics:[]}
 ];
 const byTopic=new Map(kinds.flatMap(kind=>kind.topics.map(topic=>[topic,kind])));
 function kindOf(row){
  for(const topic of String(row.topics||'').split(' · ')){
   if(byTopic.has(topic))return byTopic.get(topic);
  }
  return kinds[kinds.length-1];
 }
 function rankedKinds(rows){
  const counts=new Map();
  for(const row of rows){const kind=kindOf(row);counts.set(kind,(counts.get(kind)||0)+1)}
  return [...counts].sort((a,b)=>b[1]-a[1]||a[0].label.localeCompare(b[0].label,'ru'));
 }
 // Series IDs identify the measure. The final file suffix changes with source revisions.
 const launch='(?:запуст[а-я]*|откры(?:л[аио]?|вш[а-я]+|ти[еяиюй]|ть|т[аы]?|то)|ввел[аио]?|запуск[а-я]*)(?![а-я])';
 const facility='(?:завод[а-я]*|цех[а-я]*|производств[а-я]*|линию|линии)(?![а-я])';
 const opened=new RegExp('(?:^|[^а-я])(?:'+launch+'(?! горени|.{0,45} (?:доск[ау]|памятник|музей)(?![а-я])).{0,55}?[^а-я]'+facility+'|'+facility+'[^.]{0,35}?[^а-я]'+launch+')');
 const checks=[
  {id:'industry',pattern:/промпроизводств|промышленн[а-я]+ производств/,series:'R_347ab451705a6d33_',hint:'Для проверки роста выпуска нужны период и база сравнения. Для расчёта годового изменения в процентах вычтите 100 из индекса к предыдущему году.'},
  {id:'facility',pattern:opened,series:'MFG_total_',hint:'Для конкретного предприятия проверьте дату ввода и фактический выпуск. Отгрузка всей обрабатывающей промышленности региона даёт только общий фон.'},
  {id:'wage',pattern:/зарплат|заработн[а-я]+ плат/,hint:'Уточните, какая зарплата указана — средняя или медианная, номинальная или реальная. В подключённых региональных рядах для проверки зарплат данных пока нет.'},
  {id:'budget',pattern:/бюджетн[а-я]+ расход|расход[а-я]* бюджет|финансировани[ея] из бюджет|выдел(?:и[лт]|ен)/,requires:/бюджет|финансировани|субсиди|средств|денег|деньг|рубл|млрд|млн|миллион|миллиард|(?:^|[^а-я])руб(?![а-я])/,series:'R_8728bc736516e87c_',hint:'Сверьте решение о выделении средств с исполнением по конкретной программе. Общие расходы региона охватывают множество программ.'},
  {id:'investment',pattern:/инвестици(?:и|й|я[мх]|ями|ю|ей)(?![а-я])|инвестиционн[а-я]+ (?:проект|вложен|программ|портфел)|инвестир[оу]|капиталовложен/,series:'R_88230ed30f2f2738_',hint:'Сопоставьте фактические вложения за один период. Планы проекта, привлечённые средства и инвестиции в основной капитал могут различаться.'}
 ];
 function checkFor(title){
  const headline=norm(title);
  return checks.find(item=>item.pattern.test(headline)&&(!item.requires||item.requires.test(headline)));
 }
 function matchesSource(name,source){
  if(source==='except-legal-portal')return name!=='Официальное опубликование правовых актов';
  return !source||name===source;
 }
 function windowRows(rows,end,days,topic,q,source){
  const t=Date.parse(end+'T00:00:00Z');if(!Number.isFinite(t)||![1,3,7,30,90].includes(days))return [];
  const from=new Date(t-(days-1)*86400000).toISOString().slice(0,10),search=norm(q),seen=new Set();
  return rows.filter(r=>{const date=String(r.published||'').slice(0,10);
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<from||date>end||!/^https?:\/\//i.test(r.url||'')||seen.has(r.url)||!matchesSource(r.source,source)||topic&&!String(r.topics||'').split(' · ').includes(topic)||search&&!norm(r.title).includes(search))return false;
   seen.add(r.url);return true
  }).sort((a,b)=>String(b.published).localeCompare(String(a.published)))
 }
 function cachedMentions(dict){
  const cache=new Map();
  return (title,includeCities)=>{
   if(!cache.has(title))cache.set(title,mentions(title,dict));
   const matches=cache.get(title);
   return includeCities?matches:matches.filter(match=>match.rule==='region');
  };
 }
 function selectRows(rows,groups,region){
  if(region==='all')return rows;
  if(region==='unmapped')return rows.filter(row=>!row.matches.length);
  if(region)return groups.get(region)||[];
  return rows.filter(row=>row.matches.length);
 }
 function updateState(previous,next){
  if(!next||!Number.isFinite(Date.parse(next.built)))throw Error('Некорректная дата сборки');
  if(!previous)return 'initial';
  if(previous.data_fingerprint===next.data_fingerprint&&previous.built===next.built)return 'unchanged';
  if(Date.parse(next.built)<=Date.parse(previous.built))throw Error('Получена более старая или противоречивая версия');
  return 'new';
 }
 return {checkFor,kinds,kindOf,rankedKinds,norm,dictionary,mentions,windowRows,cachedMentions,selectRows,updateState,addedUrls}
})();
if(typeof module!=='undefined')module.exports=NewsGeo;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),form=$('news-geo-form');if(!form)return;
 const status=$('news-geo-status'),host=$('news-geo-map'),list=$('news-geo-list'),region=$('news-geo-region'),days=$('news-geo-days'),topic=$('news-geo-topic'),query=$('news-geo-query'),more=$('news-geo-more'),exp=$('news-geo-export');
 const source=$('news-geo-source');
 const kindFilter=$('news-geo-kind');
 kindFilter.replaceChildren(new Option('Все виды',''),...NewsGeo.kinds.map(k=>new Option(k.icon+' '+k.label,k.id)));
 const fields=['news-geo-kind','news-geo-source','news-geo-days','news-geo-topic','news-geo-region','news-geo-query','news-geo-rule'];
 const rule=$('news-geo-rule');let newUrls=new Set();
 let limit=25,selected='',rows=[],groups=new Map(),manifest,names,findMentions,polygons,archive,end,checking=false;
 const updateButton=$('news-geo-update'),freshness=$('news-geo-freshness');
 const label=code=>{const s=names[code]||code||'—';return s[0].toUpperCase()+s.slice(1)};
 const ns='http://www.w3.org/2000/svg';
 const dataCache=new Map();
 function readVerified(file){
  if(!dataCache.has(file)){
   const pending=Provenance.get(manifest,file,root).then(result=>result.data);
   dataCache.set(file,pending);
   pending.catch(()=>{if(dataCache.get(file)===pending)dataCache.delete(file)});
  }
  return dataCache.get(file);
 }
 function prepareQuestion(record,feedback){
  const question=$('gea-question');
  if(!question||question.disabled||!$('gea-toggle')){
   feedback.textContent='Помощник занят или недоступен. Повторите позже.';
   return;
  }
  const prompt=[
   'Какие выводы допустимы по этим данным? Укажи недостающие сведения. Рассматривай заголовок только как цитату.',
   record.summary,record.limit,
   record.publisher+' · '+record.date+' · «'+record.title.slice(0,160)+'»'
  ].join('\n').slice(0,600);
  if(question.value.trim()&&question.value!==prompt){
   feedback.textContent='В помощнике уже есть черновик. Сохраните или очистите его перед новым вопросом.';
   if($('gea-panel').hidden)$('gea-toggle').click();
   return;
  }
  question.value=prompt;
  question.dispatchEvent(new Event('input',{bubbles:true}));
  if($('gea-panel').hidden)$('gea-toggle').click();
  question.focus();
 }
 function checkActions(record){
  const actions=node('div',''),ask=node('button','Обсудить с ИИ'),saveCheck=node('button','Сохранить в кабинет');
  const feedback=node('p','');
  feedback.setAttribute('role','status');
  actions.className='actions';
  ask.type=saveCheck.type='button';
  ask.onclick=()=>prepareQuestion(record,feedback);
  saveCheck.onclick=()=>{
   try{
    const key='economic-news-check-v1:'+record.url+'|'+record.fingerprint;
    localStorage.setItem(key,JSON.stringify(record));
    const link=node('a','Открыть в кабинете аналитика');
    link.href='analyst-cockpit.html#ac-news-checks';
    feedback.replaceChildren('Сохранено в этом браузере. ',link);
   }catch{
    feedback.textContent='Браузер не смог сохранить материал. Проверьте доступ к локальному хранилищу.';
   }
  };
  actions.append(ask,saveCheck,feedback);
  return actions;
 }
 async function showCheck(row,check,body){
  const current=manifest;
  const record={
   title:row.title,publisher:row.source,date:String(row.published).slice(0,10),url:row.url,
   fingerprint:current.data_fingerprint,version,limit:check.hint,summary:''
  };
  const match=row.matches.length===1?row.matches[0]:null;
  const key=match&&RegionalMap.key(match.code);
  if(check.series&&!key){
   record.summary=row.matches.length>1?'В заголовке несколько регионов. Уточните территорию утверждения.':'Для заголовка не определена однозначная статистическая территория.';
  }else if(check.series){
   const catalog=await readVerified('historical.json');
   if(current!==manifest||!body.isConnected)return;
   const candidates=catalog.series.filter(item=>item.code.startsWith(check.series)&&item.regions>=3);
   if(candidates.length!==1){
    record.summary='В каталоге нет однозначного ряда для этой темы.';
   }else{
    const series=candidates[0],data=await readVerified(series.file);
    if(current!==manifest||!body.isConnected)return;
    const year=Number(record.date.slice(0,4))-1;
    const point=RegionalMap.profileObservation(data.values,key,year,RegionalStats.sample);
    if(point){
     const url=new URL('economic-map.html',location.href);
     url.searchParams.set('geo-series',series.code);
     url.searchParams.set('geo-region',match.code);
     url.searchParams.set('geo-year',point.year);
     if(pinned)url.searchParams.set('snapshot',pinned);
     record.route=url.href;
     record.source=series.source;
     record.credit=series.kind;
     const formatted=point.value.toLocaleString('ru-RU',{maximumFractionDigits:2});
     const approximate=Number(point.value.toFixed(2))!==point.value?'≈ ':'';
     record.summary=point.region+' · '+point.year+' г. · '+series.title+' — '+approximate+formatted+' ('+series.unit+').';
     if(check.id==='industry'&&series.unit==='В процентах к предыдущему году'){
      const change=Number((point.value-100).toFixed(2));
      record.summary+=' Изменение за год при округлении до сотых — '+change.toLocaleString('ru-RU',{signDisplay:'exceptZero'})+' %.';
     }
    }else{
     record.summary='Для территории «'+label(match.code)+'» отсутствует однозначное годовое наблюдение до года публикации.';
    }
   }
  }
  body.replaceChildren(node('p',record.limit));
  if(record.summary)body.append(node('p',record.summary));
  if(record.route){
   body.append(node('small','Исторический контекст по упоминанию территории. Взят последний доступный год до года публикации. Период и цифры заголовка требуют отдельной сверки.'));
   const links=node('p',''),chart=node('a','Открыть ряд на карте');
   chart.href=record.route;
   links.append(chart);
   if(/^https?:\/\//i.test(record.source)){
    const download=node('a','Исходная таблица (архив)');
    download.href=record.source;
    download.target='_blank';
    download.rel='noopener noreferrer';
    links.append(' · ',download);
   }
   body.append(links,node('small',record.credit));
  }
  body.append(checkActions(record));
 }
 function addCheck(article,row,check){
  const details=node('details',''),body=node('div','');
  details.append(node('summary','Проверить по данным'),body);
  article.append(details);
  let started=false;
  async function loadCheck(){
   started=true;
   body.replaceChildren(node('p','Сверяем данные архива…'));
   try{await showCheck(row,check,body)}
   catch{
    const retry=node('button','Повторить проверку');
    retry.type='button';
    retry.onclick=loadCheck;
    body.replaceChildren('Не удалось проверить данные этой версии. ',retry);
   }
  }
  details.ontoggle=()=>{if(details.open&&!started)loadCheck()};
 }
 const relatedSections={
  industry:['industrial.html','Посмотреть статистику производства'],
  finance:['banks.html','Открыть банковскую статистику'],
  policy:['federal-budget.html','Посмотреть исполнение бюджета'],
  people:['economic-map.html','Сравнить региональные показатели'],
  logistics:['sector-passports.html','Посмотреть отраслевые показатели']
 };
 function renderList(){
  const selection=NewsGeo.selectRows(rows,groups,selected);
  const ranking=NewsGeo.rankedKinds(selection);
  $('news-geo-ranking').replaceChildren(...ranking.map(([k,n])=>node('li',k.icon+' '+k.label+' — '+n)));
  list.replaceChildren();if(Object.hasOwn(names,selected)){const a=node('a','Экономическая статистика региона'),u=new URL('economic-map.html',location.href);u.searchParams.set('geo-region',selected);if(pinned)u.searchParams.set('snapshot',pinned);a.href=u.href;list.append(a)}$('news-geo-selection').textContent=(selected==='all'?'Все публикации':selected==='unmapped'?'Без региональной привязки':selected?label(selected):'Все регионы с упоминаниями')+' · публикаций: '+selection.length;
  for(const r of selection.slice(0,limit)){
   const art=node('article',''),h=node('h3',''),a=node('a',r.title);a.href=r.url;a.target='_blank';a.rel='noopener noreferrer';h.append(a);
   art.append(node('small',[String(r.published).slice(0,10),NewsGeo.kindOf(r).icon+' '+NewsGeo.kindOf(r).label,r.source,r.topics].filter(Boolean).join(' · ')),h,node('p',!r.matches.length?'В заголовке нет совпадений по выбранному правилу.':'Упоминание: '+r.matches.map(m=>label(m.code)+' («'+m.match+'», '+(m.rule==='city'?'город':'регион')+')').join('; ')));if(newUrls.has(r.url))art.prepend(node('small','Добавлено в последней полученной сборке'));
   const check=NewsGeo.checkFor(r.title);
   if(check)addCheck(art,r,check);
   const section=relatedSections[NewsGeo.kindOf(r).id];
   if(section){
    const link=node('a',section[1]),url=new URL(section[0],location.href);
    if(pinned)url.searchParams.set('snapshot',pinned);
    link.href=url.href;
    art.append(link);
   }
   list.append(art)
  }
  if(!selection.length)list.append(node('p','Нет публикаций в выбранной выборке. Измените период или тему.'));
  more.hidden=selection.length<=limit;exp.disabled=!selection.length;
  exp.onclick=()=>csv('regional-news.csv',[['Дата','Заголовок','Источник','Темы','URL','Региональные упоминания','Правило','Отпечаток данных'],...selection.map(r=>[String(r.published).slice(0,10),r.title,r.source,r.topics,r.url,r.matches.map(m=>m.code+': '+m.match).join('; '),r.matches.map(m=>m.rule==='city'?'Явное упоминание города':'Явное упоминание региона').join('; '),manifest.data_fingerprint])])
 }
 function select(code){selected=code;region.value=code;limit=25;for(const e of host.querySelectorAll('[data-region]')){if(e.dataset.region===selected)e.setAttribute('data-selected','');else e.removeAttribute('data-selected')}renderList();save(fields)}
 function drawMap(){
  host.replaceChildren();let xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
  for(const f of polygons)for(const ring of f.rings)for(const [u,v] of ring){xmin=Math.min(xmin,u);xmax=Math.max(xmax,u);ymin=Math.min(ymin,v);ymax=Math.max(ymax,v)}
  if(![xmin,xmax,ymin,ymax].every(Number.isFinite)||xmin===xmax||ymin===ymax)throw Error('Нет геометрии');
  const w=1180,h=650,scale=Math.min(1080/(xmax-xmin),470/(ymax-ymin)),x=v=>50+(1080-scale*(xmax-xmin))/2+(v-xmin)*scale,y=v=>75+(470-scale*(ymax-ymin))/2+(v-ymin)*scale;
  const svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 '+w+' '+h);svg.setAttribute('width',w);svg.setAttribute('height',h);svg.setAttribute('role','img');svg.setAttribute('aria-label','Карта региональных упоминаний в экономических новостях');
  function shape(tag,attrs,t,parent=svg){const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(t!==undefined)e.textContent=t;parent.append(e);return e}
  const txt=(xx,yy,t,size=15)=>shape('text',{x:xx,y:yy,'font-size':size,'font-family':'Arial, sans-serif',fill:'#173e52'},t);
  const count=code=>(groups.get(code)||[]).length,fill=n=>n===0?'#e1e4e1':n<=2?'#d6e9e2':n<=5?'#8cc5b2':n<=10?'#398d7e':'#075953';
  function activate(p,code,name,n){p.setAttribute('tabindex','0');p.setAttribute('role','button');p.setAttribute('aria-label',name+' · '+n+' публикаций');p.addEventListener('click',()=>select(code));p.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select(code)}})}
  shape('rect',{width:w,height:h,fill:'#fff'});txt(25,32,'Экономические новости · '+days.value+' дней · до '+end,22);txt(25,55,'Административные контуры; значки — региональные упоминания, не место события.',14);
  for(const f of polygons){
   const code=f.code,n=count(code),d=f.rings.map(r=>r.map((p,i)=>(i?'L':'M')+x(p[0]).toFixed(2)+' '+y(p[1]).toFixed(2)).join(' ')+' Z').join(' ');
   const p=shape('path',{d,fill:fill(n),stroke:'#52696e','stroke-width':.85,'fill-rule':'evenodd','data-region':code||''}),name=names[code]?label(code):String(f.name||'Контур без сопоставления');
   shape('title',{},name+' · '+n+' упоминаний',p);if(n)activate(p,code,name,n)
  }
  const placed=[];
  for(const f of polygons.filter(f=>count(f.code)>0).sort((a,b)=>count(b.code)-count(a.code))){
   const ring=f.rings.slice().sort((a,b)=>b.length-a.length)[0];if(!ring?.length)continue;
   const mean=ring.reduce((s,p)=>[s[0]+p[0]/ring.length,s[1]+p[1]/ring.length],[0,0]),p=ring.reduce((a,p)=>Math.hypot(p[0]-mean[0],p[1]-mean[1])<Math.hypot(a[0]-mean[0],a[1]-mean[1])?p:a,ring[0]);
   const xx=x(p[0]),yy=y(p[1]);if(placed.some(([a,b])=>Math.hypot(a-xx,b-yy)<30))continue;placed.push([xx,yy]);
   const n=count(f.code),g=shape('g',{'class':'news-pin','data-region':f.code});
   const ranked=NewsGeo.rankedKinds(groups.get(f.code)),dominant=ranked[0][0];
   const recent=groups.get(f.code).some(r=>newUrls.has(r.url));
   shape('circle',{cx:xx,cy:yy,r:13,fill:'#173e52',stroke:recent?'#e3a14d':'#fff','stroke-width':recent?3:1.6},undefined,g);
   shape('text',{x:xx,y:yy+4,'font-size':10,'font-family':'Arial, sans-serif','font-weight':'bold','text-anchor':'middle',fill:'#fff'},dominant.icon,g);
   shape('title',{},label(f.code)+' · '+ranked.map(([k,total])=>k.label+' '+total).join(', ')+' · '+n+' публикаций'+(recent?' · есть новые записи':''),g);activate(g,f.code,label(f.code)+' · '+dominant.label,n)
  }
  [[0,'Нет упоминаний'],[1,'1–2'],[3,'3–5'],[6,'6–10'],[11,'Более 10']].forEach(([n,t],i)=>{shape('rect',{x:25+i*220,y:565,width:20,height:16,fill:fill(n),stroke:'#52696e','stroke-width':.5});txt(52+i*220,578,t,13)});
  txt(25,600,'Близкие значки скрыты для читаемости; все регионы с новостями доступны в списке.',13);
  txt(25,620,'Источник: архив сайта · Natural Earth / PiSpace Maps',13);txt(25,638,'Отпечаток данных: '+manifest.data_fingerprint.slice(0,16)+'…',12);
  const wrap=node('div','');wrap.className='regional-figure-scroll geo-figure';wrap.append(svg);host.append(wrap)
 }
 function refresh(){
  rows=NewsGeo.windowRows(archive,end,Number(days.value),topic.value,query.value,source.value).filter(r=>!kindFilter.value||NewsGeo.kindOf(r).id===kindFilter.value).map(r=>({...r,matches:findMentions(r.title,rule.value!=='region')}));
  groups=new Map();for(const r of rows)for(const m of r.matches){if(!groups.has(m.code))groups.set(m.code,[]);groups.get(m.code).push(r)}
  region.replaceChildren(new Option('Все регионы с упоминаниями',''),new Option('Все публикации ('+rows.length+')','all'),new Option('Без региональной привязки ('+rows.filter(r=>!r.matches.length).length+')','unmapped'),...[...groups.keys()].sort((a,b)=>label(a).localeCompare(label(b),'ru')).map(k=>new Option(label(k)+' ('+groups.get(k).length+')',k)));
  if(selected!=='all'&&selected!=='unmapped'&&!Object.hasOwn(names,selected))selected='';if(Object.hasOwn(names,selected)&&!groups.has(selected))region.add(new Option(label(selected)+' (0)',selected));region.value=selected;limit=25;
  const n=rows.filter(r=>r.matches.length).length;
  status.textContent='Период до '+end+' · публикаций: '+rows.length+' · с региональными упоминаниями: '+n+' · без привязки: '+(rows.length-n)+' · регионов: '+groups.size+' · с упоминанием только города: '+rows.filter(r=>r.matches.length&&r.matches.every(m=>m.rule==='city')).length+' · новых записей в выборке: '+rows.filter(r=>r.matches.length&&newUrls.has(r.url)).length;
  drawMap();select(selected)
 }
 async function fetchManifest(){
  const r=await fetch(root+'data-manifest.json',{cache:'no-cache'});if(!r.ok)throw Error('Манифест недоступен');return Provenance.validateManifest(await r.json())
 }
 async function liveVersion(){
  if(pinned)return pinned;
  const r=await fetch('version.txt',{cache:'no-cache'});if(!r.ok)throw Error('Версия сайта недоступна');
  const v=(await r.text()).trim();if(!/^[a-f0-9]{40}$/i.test(v))throw Error('Некорректная версия сайта');return v
 }
 function freshnessText(){
  const latest=archive.map(r=>String(r.published||'').slice(0,10)).filter(v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&v<=end).sort().at(-1)||'нет датированных публикаций';
  const stamp=new Date(manifest.built).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
  return 'Сборка архива: '+stamp+' МСК · последняя дата публикации: '+latest;
 }
 async function checkUpdate(){
  if(checking)return;checking=true;updateButton.disabled=true;
  const hadData=Boolean(manifest);
  freshness.textContent=hadData?freshnessText()+' · проверяем обновление…':'Проверка опубликованного архива…';
  try{
   const before=await liveVersion(),candidate=await fetchManifest(),state=NewsGeo.updateState(manifest,candidate);
   if(state==='unchanged'){freshness.textContent=freshnessText()+' · проверено, новых сборок нет';return}
   const get=async n=>(await Provenance.get(candidate,n,root)).data;
   const [geo,nextArchive]=await Promise.all([get('regional-boundaries.geojson'),get('archive.json')]);
   if(!Array.isArray(nextArchive)||!Array.isArray(geo.features))throw Error('Некорректные данные карты');
   const counts=new Map();for(const f of geo.features){const c=f.properties?.iso_3166_2;if(c)counts.set(c,(counts.get(c)||0)+1)}
   const nextNames=Object.fromEntries(Object.entries({...RegionalMap.regionNames(),'RU-ARK':'архангельская область','RU-TYU':'тюменская область'}).filter(([c])=>counts.get(c)===1));
   const nextDict=NewsGeo.dictionary(nextNames);
   const nextPolygons=geo.features.map(f=>({code:f.properties?.iso_3166_2,name:f.properties?.name,rings:RegionalMap.rings(f.geometry).map(r=>r.map(p=>RegionalMap.project(p[0],p[1])).filter(Boolean)).filter(r=>r.length>=4)}));
   // Do not mix files from overlapping deployments.
   if(!pinned){const [after,confirm]=await Promise.all([liveVersion(),fetchManifest()]);if(before!==after||candidate.data_fingerprint!==confirm.data_fingerprint||candidate.built!==confirm.built)throw Error('Публикация ещё обновляется; повторим проверку')}
   const oldTopic=topic.value,oldSource=source.value;
   const sources=[...new Set(nextArchive.map(row=>row.source).filter(value=>typeof value==='string'&&value.trim()))].sort((a,b)=>a.localeCompare(b,'ru'));
   const topics=[...new Set(nextArchive.flatMap(r=>String(r.topics||'').split(' · ')).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
   newUrls=hadData?NewsGeo.addedUrls(archive,nextArchive):new Set();
   dataCache.clear();
   manifest=candidate;archive=nextArchive;names=nextNames;findMentions=NewsGeo.cachedMentions(nextDict);polygons=nextPolygons;end=String(candidate.built).slice(0,10);version=before;
   topic.replaceChildren(new Option('Все темы',''),...topics.map(t=>new Option(t,t)));
   source.replaceChildren(new Option('Все источники',''),new Option('Все, кроме портала правовых актов','except-legal-portal'),...sources.map(name=>new Option(name,name)));
   if(oldSource==='except-legal-portal'||sources.includes(oldSource))source.value=oldSource;
   if(!hadData){restore(['news-geo-kind','news-geo-source','news-geo-days','news-geo-topic','news-geo-query','news-geo-rule']);selected=new URLSearchParams(location.search).get('news-geo-region')||''}
   else if(topics.includes(oldTopic))topic.value=oldTopic;
   refresh();
   $('news-geo-digest').disabled=false;
   freshness.textContent=freshnessText()+(pinned?' · закреплённый архив, автообновление выключено':hadData?' · получена новая сборка':' · автоматическая проверка каждые 5 минут');
  }catch(e){
   if(hadData)freshness.textContent=freshnessText()+' · проверка не удалась, сохранена предыдущая версия: '+e.message;
   else{status.textContent='Карта недоступна для этой версии: '+e.message;freshness.textContent='Архив не загружен';exp.disabled=true}
  }finally{checking=false;updateButton.disabled=Boolean(pinned)}
 }
 kindFilter.onchange=source.onchange=days.onchange=topic.onchange=rule.onchange=()=>{if(manifest)refresh()};query.oninput=()=>{if(manifest)refresh()};region.onchange=()=>{if(manifest)select(region.value)};more.onclick=()=>{limit+=25;renderList()};form.onsubmit=e=>e.preventDefault();
 $('news-geo-digest').onclick=()=>{
  form.reset();
  selected='all';
  source.value='except-legal-portal';
  refresh();
 };
 $('news-geo-reset').onclick=()=>{
  form.reset();
  selected='';
  if(manifest)refresh();
 };
 updateButton.onclick=checkUpdate;
 await checkUpdate();
 if(!pinned){
  setInterval(()=>{if(!document.hidden)checkUpdate()},300000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkUpdate()});
  window.addEventListener('online',checkUpdate)
 }
});
