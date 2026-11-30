/* Explicit bounded transfer of the latest successful calculation. */
const SectorAIEvidence=(()=>{
 const defs={
 technology:['Технологическая модернизация','technology.html#tech-appraisal','Млрд руб. в оценке 2021; сроки — годы','Доля труда в остатке условная; выпуск неизменен, нет косвенных эффектов.',[['npv','NPV'],['breakEvenInvestment','Предельные вложения'],['payback','Окупаемость, лет']]],
 placement:['Региональное размещение','territorial-plan.html#territorial-placement','Млн руб. выбранного года','Капиталоёмкость и веса условные; нет труда, логистики и сроков ввода.',[['achieved','Достигнутый прирост'],['spent','Вложения'],['shortfall','Недостигнутая цель']],['volume','priority'],['Максимум прироста','Максимум приоритета']],

 potential:['Производственный потенциал','sector-passports.html#sp-potential','Выпуск, база 100','Условные ограничения труда, материалов, спроса и мощностей. Не прогноз.',[['output','Выпуск'],['unmetDemand','Неудовлетворённый спрос']]],
 investment:['Инвестиции и модернизация','sector-passports.html#sp-investment','Условные денежные и нормированные физические единицы','Без налогов, финансирования, остаточной стоимости и общих ресурсных ограничений.',[['npv','Дополнительный NPV'],['totalInvestment','Вложения'],['totalIncrementalOutput','Дополнительный выпуск']]],
 policy:['Государственная поддержка','sector-passports.html#sp-policy','Условные денежные и нормированные физические единицы','Субсидия не меняет выпуск сама по себе; совокупный поток не благосостояние.',[['extraOutput','Дополнительный выпуск'],['publicCost','Расходы бюджета'],['resourceNPV','Совокупный NPV']]],
 fiscal:['Бюджетно-налоговые сценарии','sector-passports.html#sp-fiscal','Условные денежные и нормированные физические единицы','Эффективный налог условный, не расчёт по НК РФ; частные вложения фиксированы.',[['totals.extraOutput','Дополнительный выпуск'],['totals.deltaBudgetPV','Изменение PV бюджета'],['totals.deltaProducerPV','Изменение PV производителя']]],
 credit:['Кредитование','sector-passports.html#sp-credit','Условные денежные единицы; DSCR — отношение','Нет автоматического дефолта и передачи ключевой ставки ЦБ. Остаток долга не стоимость предприятия.',[['endDebt','Остаток долга'],['minDSCR','Минимальный DSCR'],['cashGap','Кассовый разрыв'],['interestTotal','Проценты']]],
 portfolio:['Распределение инвестиций','sector-passports.html#sp-portfolio','Условные денежные единицы и пользовательский критерий','Независимые продукты; нет общих ресурсов. Взвешенный выпуск не физическая сумма.',[['annualInvestment','Годовые вложения'],['npv','NPV'],['score','Критерий'],['unused','Неиспользованные шаги']],['optimized','reference'],['Оптимальное распределение','Равномерное распределение']],
 resilience:['Устойчивость цепочек','sector-passports.html#sp-resilience','Млрд руб. в оценке 2021; покрытие в %','Не учитывает запасы, физических поставщиков и изменение цен.',[['optimized.coverage','Покрытие спроса, %'],['proportional.coverage','Пропорциональное покрытие, %'],['optimized.totalDemand','Достигнутый конечный спрос']],['base','changed'],['Без замещения','С замещением']],

 integrated:['Комплексный сценарий','sector-passports.html#sp-integrated','Условные денежные и нормированные физические единицы','Один продукт; нет общего равновесия и эндогенных решений при дефиците.',[['totals.output','Суммарный выпуск'],['totals.unmet','Недостигнутый спрос'],['totals.publicPV','PV бюджета'],['totals.resourcePV','Совокупный PV'],['totals.cashGap','Кассовые разрывы']]],
 workforce:['Кадровое планирование','labor.html#labor-workforce','ВДС — долл. 2015; затраты — условные денежные единицы','Исходная занятость, оплата и темпы условные; нет миграции и связи зарплат с наймом.',[['endWorkforce','Занятость'],['totalGap','Дефицит, занятые × годы'],['totalUnmet','Недостигнутая ВДС'],['pvCosts','PV кадровых затрат']]],
 trade:['Валютные сценарии','prices.html#trade-exposure','Млрд руб. в оценке базы либо сценарной цены; индекс: база 100','Доля экспорта условная; не фактическая прибыль или прогноз спроса.',[['exportRevenue','Экспортная выручка'],['costIndex','Индекс затрат'],['netPriceEffect','Выручка минус моделируемые затраты'],['unmetExport','Недостигнутый экспорт']]]};
 const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 const read=(o,path)=>path.split('.').reduce((a,k)=>a?.[k],o);
 function number(v){if(v===null)return 'не определено';if(!Number.isFinite(v))throw Error('Некорректный результат');return String(Number(v.toPrecision(10)));}
 const clean=s=>String(s??'').replace(/[\u0000-\u001f]/g,' ').slice(0,160);
 function packet(kind,data){
  const d=defs[kind];if(!d||data?.schema!==1||!hash(data.fingerprint)||!data.result)throw Error('Сначала выполните актуальный расчёт с проверенным источником.');
  const sha=data.source_sha256||data.hashes?.['capital-data.json'];if(!hash(sha)||kind==='potential'&&!hash(data.hashes?.['sector-passports.json']))throw Error('Нет контрольной суммы источника.');
  const [title,href,units,limit,metrics,keys=['A','B'],labels=['Вариант А','Вариант Б']]=d,cards=[];
  function add(t,description){if(description.length>800)throw Error('Слишком длинная карточка');cards.push({id:'knowledge-'+(cards.length+1),title:t,description,limit,href});}
  const obs=data.observation||{},year=obs.year??data.year;
  const base=[clean(obs.title||data.group||(kind==='portfolio'?data.projects?.map(p=>p.observation?.title||p.code).join(', '):null)||'Выбранный набор'),Number.isInteger(year)?'год '+year:'',Number.isFinite(obs.utilization_pct)?'загрузка '+number(obs.utilization_pct)+'%':'',Number.isFinite(obs.productivity_usd2015_per_worker)?'ВДС на занятого '+number(obs.productivity_usd2015_per_worker)+' долл. 2015':'',data.base_output===100?'база выпуска 100':'',Number.isFinite(data.exportShare)?'условная доля экспорта '+number(data.exportShare)+'%':'',Number.isFinite(data.common?.years)?'горизонт '+number(data.common.years)+' лет':'',kind==='portfolio'?'критерий '+(data.result.objective==='npv'?'NPV':'взвешенный нормированный выпуск'):''].filter(Boolean).join('; ');
  add(title,base+'. Единицы: '+units+'. SHA-256 исходных данных: '+sha+(kind==='potential'?'; SHA-256 паспортов: '+data.hashes['sector-passports.json']:'')+'. Переданы агрегаты, не все предпосылки и годовые строки.');
  for(const [i,key] of keys.entries()){const r=data.result[key];if(!r)throw Error('Нет пары результатов.');add(labels[i],metrics.map(([path,label])=>label+': '+number(read(r,path))).join('; ')+'.');}
  return {kind,fingerprint:data.fingerprint,cards,total:cards.length,eligible:cards.length};
 }
 function attach(kind,after,get,status){
  const button=document.createElement('button');button.type='button';button.textContent='Подготовить анализ с ИИ';button.id=after.id+'-ai';after.after(button);
  button.onclick=()=>{try{const data=get();if(after.disabled||!data)throw Error('Сначала выполните актуальный расчёт.');if(document.dispatchEvent(new CustomEvent('economic-model-evidence',{detail:packet(kind,data),cancelable:true})))throw Error('Панель ИИ недоступна.');}catch(e){status.textContent=e.message;}};
  return button;
 }
 return {packet,attach,defs};
})();
if(typeof module!=='undefined')module.exports=SectorAIEvidence;
