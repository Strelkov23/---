/* Explicit bounded transfer of the latest successful calculation. */
const SectorAIEvidence=(()=>{
 const defs={
 integrated:['Комплексный сценарий','sector-passports.html#sp-integrated','Условные денежные и нормированные физические единицы','Один продукт; нет общего равновесия и эндогенных решений при дефиците.',[['totals.output','Суммарный выпуск'],['totals.unmet','Недостигнутый спрос'],['totals.publicPV','PV бюджета'],['totals.resourcePV','Совокупный PV'],['totals.cashGap','Кассовые разрывы']]],
 workforce:['Кадровое планирование','labor.html#labor-workforce','ВДС — долл. 2015; затраты — условные денежные единицы','Исходная занятость, оплата и темпы условные; нет миграции и связи зарплат с наймом.',[['endWorkforce','Занятость'],['totalGap','Дефицит, занятые × годы'],['totalUnmet','Недостигнутая ВДС'],['pvCosts','PV кадровых затрат']]],
 trade:['Валютные сценарии','prices.html#trade-exposure','Млрд руб. в оценке базы либо сценарной цены; индекс: база 100','Доля экспорта условная; не фактическая прибыль или прогноз спроса.',[['exportRevenue','Экспортная выручка'],['costIndex','Индекс затрат'],['netPriceEffect','Выручка минус моделируемые затраты'],['unmetExport','Недостигнутый экспорт']]]};
 const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
 const read=(o,path)=>path.split('.').reduce((a,k)=>a?.[k],o);
 function number(v){if(v===null)return 'не определено';if(!Number.isFinite(v))throw Error('Некорректный результат');return String(Number(v.toPrecision(10)));}
 const clean=s=>String(s??'').replace(/[\u0000-\u001f]/g,' ').slice(0,160);
 function packet(kind,data){
  const d=defs[kind];if(!d||data?.schema!==1||!hash(data.fingerprint)||!hash(data.source_sha256)||!data.result)throw Error('Сначала выполните актуальный расчёт с проверенным источником.');
  const [title,href,units,limit,metrics]=d,cards=[];
  function add(t,description){if(description.length>800)throw Error('Слишком длинная карточка');cards.push({id:'knowledge-'+(cards.length+1),title:t,description,limit,href});}
  const obs=data.observation||{},year=obs.year??data.year;
  const base=[clean(obs.title||data.group||'Выбранный набор'),Number.isInteger(year)?'год '+year:'',Number.isFinite(obs.utilization_pct)?'загрузка '+number(obs.utilization_pct)+'%':'',Number.isFinite(obs.productivity_usd2015_per_worker)?'ВДС на занятого '+number(obs.productivity_usd2015_per_worker)+' долл. 2015':'',data.base_output===100?'база выпуска 100':'',Number.isFinite(data.exportShare)?'условная доля экспорта '+number(data.exportShare)+'%':'',Number.isFinite(data.common?.years)?'горизонт '+number(data.common.years)+' лет':''].filter(Boolean).join('; ');
  add(title,base+'. Единицы: '+units+'. SHA-256 исходных данных: '+data.source_sha256+'. Переданы агрегаты, не все предпосылки и годовые строки.');
  for(const key of ['A','B']){const r=data.result[key];if(!r)throw Error('Нет пары результатов.');add('Вариант '+(key==='A'?'А':'Б'),metrics.map(([path,label])=>label+': '+number(read(r,path))).join('; ')+'.');}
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
