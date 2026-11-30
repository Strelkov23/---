/* Read-only, bounded evidence for model interpretation. No network here. */
const EconomicModelEvidence=(()=>{
 const finite=Number.isFinite,hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
 const num=v=>{if(!finite(v))throw Error('Некорректное число расчёта');return String(Number(v.toPrecision(10)));};
 const pct=v=>num(100*v);
 const fmt=(v,u='')=>v===null||v===undefined?'не задано':num(v)+(u?' '+u:'');
 const defs={
  capital:{title:'Оптимизация инвестиционного горизонта',href:'scenario.html#cr-horizon',limit:'Условный валовой выпуск в оценке 2021; не ВВП, не прогноз. Коэффициенты капитала и труда — допущения. Не учитываются стоимость перехода и инвестиционные товары.'},
  price:{title:'Отраслевой перенос затрат',href:'prices.html#price-transmission',limit:'Индекс корзины отечественного конечного спроса 2021; не ИПЦ. Перенос затрат задан пользователем; неперенесённый эффект не измеренная прибыль.'},
  forecast:{title:'Многофакторная оценка роста ВВП',href:'forecast.html#forecast-multivariate',limit:'Последние редакции статистики; не исторические даты публикации. Диапазон описательный, не вероятностный. Ассоциации не причинность.'},
  substitution:{title:'Замещение импортных промежуточных затрат',href:'technology.html#domestic-substitution',limit:'Условная замена в оценке 2021; не подтверждение физической взаимозаменяемости. Стоимость перехода и труд не учтены.'}
 };
 function packet(kind,r,p,meta){
  const d=defs[kind];if(!d||!r||!p||!meta||!hash(meta.fingerprint)||!hash(meta.sha256))throw Error('Нет проверенного расчёта');
  if(kind==='capital'&&r.importEnabled&&!hash(meta.importSha256))throw Error('Нет проверенного источника импортных коэффициентов');
  const cards=[];const add=(title,desc,limit=d.limit)=>{
   const description=desc+' · SHA-256 исходных данных: '+meta.sha256+(kind==='capital'&&r.importEnabled?' · SHA-256 импорта: '+meta.importSha256:'');
   if(description.length>800||limit.length>300||cards.length>=5)throw Error('Превышен размер карточки');
   cards.push({id:'knowledge-'+(cards.length+1),title,description,limit,href:d.href});
  };
  if(kind==='capital'){
   if(!Array.isArray(r.rows)||!r.rows.length||r.rows.length>10||!['terminal','cumulative'].includes(r.objective)||!finite(r.tolerance)||r.tolerance<0||Math.abs(r.score-r.upper)>r.tolerance)throw Error('Оптимум не подтверждён');
   const last=r.rows.at(-1);
   add(d.title,'Горизонт '+num(p.years)+' периодов; цель '+(r.objective==='terminal'?'выпуск в конце':'сумма выпуска')+'; бюджет '+num(p.budget)+' млрд ₽/период; значение цели '+num(r.score)+' млрд ₽; верхняя оценка '+num(r.upper)+'; разрыв '+num(r.gap)+'; фактические модельные инвестиции '+num(r.totalInvestment)+' млрд ₽.');
   add('Ограничения последнего периода','Доля цели '+pct(last.alpha)+'%; предел капитала '+pct(last.capacityUpper)+'%; труда '+(r.laborEnabled?pct(last.laborUpper)+'%':'не задан')+'; импорта '+(r.importEnabled?pct(last.importUpper)+'%':'не задан')+'; труд использован '+fmt(last.laborUsed,'человеко-лет')+'; импорт '+fmt(last.importUsed,'млрд ₽')+'; дефицит капитала '+num(last.gap)+' млрд ₽.');
   add('Параметры и охват','Групп '+num(last.groups.length)+'; капиталоёмкость '+num(Math.min(...p.ratio))+'–'+num(Math.max(...p.ratio))+'; амортизация '+num(Math.min(...p.depreciation))+'–'+num(Math.max(...p.depreciation))+'%; рост спроса '+num(Math.min(...p.growth))+'–'+num(Math.max(...p.growth))+'%; общий трудовой лимит '+fmt(p.fullLabor?.cap)+'; импортный лимит '+fmt(p.fullImports?.cap,'млрд ₽')+'. Переданы агрегаты, не полный календарь и не все отраслевые параметры.');
  }else if(kind==='price'){
   if(!Array.isArray(r.rows)||!r.rows.length)throw Error('Нет результатов');
   add(d.title,'Индекс корзины '+num(r.basket)+' (база 100); импортный вклад '+num(r.basketImport)+' п.п.; остаточные затраты '+num(r.basketResidual)+' п.п.; групп '+num(r.rows.length)+'.');
   const top=[...r.rows].sort((a,b)=>Math.abs(b.contribution)-Math.abs(a.contribution)).slice(0,3);
   for(const a of top)add('Вклад: '+a.name,'Вес '+pct(a.weight)+'%; изменение индекса '+num(a.change)+'%; вклад '+num(a.contribution)+' п.п.; прямой '+num(a.direct)+' п.п.; косвенный '+num(a.indirect)+' п.п.');
  }else if(kind==='forecast'){
   if(!Array.isArray(r.folds)||r.folds.length!==5||!r.holdout||!r.baseline)throw Error('Нет контрольных ошибок');
   add(d.title,'Отсечение '+num(r.origin)+'; цель '+num(r.target)+'; горизонт '+num(r.horizon)+' лет; оценка '+num(r.point)+'%; описательный диапазон '+num(r.low)+'…'+num(r.high)+'%; обучение '+num(r.training_n)+' примеров.');
   add('Историческая проверка на пяти точках','MAE модели '+num(r.holdout.mae)+' п.п.; наивная MAE '+num(r.baseline.mae)+' п.п.; RMSE '+num(r.holdout.rmse)+' п.п.; смещение '+num(r.holdout.bias)+' п.п.; улучшение '+fmt(r.skill_vs_last_pct,'%')+'. Признаки: рост ВВП, инфляция, инвестиции, безработица.');
  }else{
   if(!r.base||!r.changed||!Array.isArray(r.rows))throw Error('Нет результатов');
   add(d.title,'Конечный спрос '+num(r.changed.finalDemand)+' млрд ₽; валовой выпуск: '+num(r.base.totalOutput)+' → '+num(r.changed.totalOutput)+' млрд ₽; промежуточный импорт: '+num(r.base.totalImports)+' → '+num(r.changed.totalImports)+' млрд ₽; доля достижимого спроса '+pct(r.changed.alpha)+'%; индекс затрат '+fmt(r.changed.basket)+'.');
   add('Допущения и ограничения','Резерв выпуска '+num(p.spare)+'%; рост спроса '+num(p.growth)+'%; импортный лимит '+num(p.importLimit)+' млрд ₽; выбранных ненулевых маршрутов '+num(p.routes.filter(a=>a.share>0).length)+'; предел мощностей '+pct(r.changed.capacityUpper)+'%; предел импорта '+pct(r.changed.importUpper)+'%.');
  }
  return {kind,fingerprint:meta.fingerprint,cards,total:cards.length,eligible:cards.length};
 }
 function attach(after,get,status){
  const b=document.createElement('button');b.type='button';b.textContent='Подготовить анализ с ИИ';b.id=after.id+'-ai';after.after(b);
  b.onclick=()=>{try{const data=get();if(!data)throw Error('Сначала выполните актуальный расчёт');const e=new CustomEvent('economic-model-evidence',{detail:data,cancelable:true});if(document.dispatchEvent(e))throw Error('Панель ИИ недоступна');}catch(e){status.textContent=e.message;}};
  return b;
 }
 return {packet,attach,defs};
})();
if(typeof module!=='undefined')module.exports=EconomicModelEvidence;
