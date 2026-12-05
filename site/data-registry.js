/* Local deterministic search; no network service other than the published JSON. */
const DataRegistry=(()=>{
 const normalize=v=>String(v??'').toLocaleLowerCase('ru').replace(/ё/g,'е').trim();
 const text=r=>normalize([r.title,r.code,r.unit,r.territory,r.classification,r.source,r.note,r.group,r.method_definition,r.measurement_kind,r.source_class_label,r.value_class_label].join(' '));
 function filter(rows,p,selected){
  const words=normalize(p.q).split(/\s+/).filter(Boolean);
  return rows.filter(r=>(!p.group||r.group===p.group)&&(!p.mode||r.mode===p.mode)&&(!p.origin||(p.origin==='official'?r.official_reference===true:r.source_class===p.origin||r.value_class===p.origin))&&(!p.methodLevel||r.method_level===p.methodLevel)&&(!p.exactId||r.id===p.exactId)&&(!p.availability||(p.availability==='present'?r.count>0:r.count===0))&&(!p.onlySelected||selected.has(r.id))&&words.every(w=>text(r).includes(w)));
 }
 // Visible provenance does not imply statistical authenticity or comparability.
 function cardProvenance(r){
  return [r.source_class_label||'Источник не классифицирован',r.value_class_label||'Тип значения не установлен'];
 }
 function observations(r,d){
  const row=(period,value,source,territory=r.territory,seen=null,note='',low=null,high=null)=>({id:r.id,title:r.title,source_class:r.source_class,source_class_label:r.source_class_label,value_class:r.value_class,value_class_label:r.value_class_label,official_reference:r.official_reference,source_policy_version:r.source_policy_version,kind:r.group==='forecast'?'Расчётная экстраполяция':r.measurement_kind==='Цель, не фактическое наблюдение'?'Цель':'Наблюдение',method_version:r.method_version,method_level:r.method_level,measurement_kind:r.measurement_kind,method_formula:r.method_formula,method_caution:r.method_caution,method_url:r.method_url,method_anchor:r.method_anchor,provider_metadata_seen:r.provider_metadata_seen,provider_definition:r.provider_definition,provider_organization:r.provider_organization,period:String(period),territory,unit:r.unit,value,low,high,source:source||r.source,seen,note});
  let result;
  if(r.group==='wdi')result=Object.entries(d[r.code].values).map(([period,value])=>row(period,value,r.source));
  else if(['national','cbr'].includes(r.group))result=d[r.code].values.map(v=>row(v.period||v.date,v.value,v.source,r.territory,v.seen));
  else if(r.group==='regional')result=d.values.map(v=>row(v.year,v.value,r.source,v.region,v.seen,[v.note,v.sheet?'Лист '+v.sheet:'',v.row?'Строка '+v.row:'',v.column?'Столбец '+v.column:''].filter(Boolean).join('; ')));
  else if(r.group==='industry'){const s=d.series.find(x=>x.id===r.code);if(!s)throw Error('Промышленный ряд не найден');result=s.values.map(v=>row(v.period,v.value,s.source,r.territory,v.seen,[v.note,s.sheet?'Лист '+s.sheet:'',v.row?'Строка '+v.row:'',v.column?'Столбец '+v.column:''].filter(Boolean).join('; ')))}
  else if(['capital','capacity'].includes(r.group)){const field=r.code.slice(r.code.lastIndexOf('.')+1),code=r.code.slice(0,r.code.lastIndexOf('.'));result=d[r.group==='capital'?'assets':'capacity'].filter(v=>v.code===code).map(v=>row(v.year,v[field],v.source,r.territory,null,[v.tables||v.table,v.pages||v.page,v.coverage,v.note].filter(Boolean).join('; ')))}
  else if(r.group==='energy')result=d.rows.map(v=>row(v.year,v.values[r.code],d.source,r.territory,d.success,'OWID Energy; SHA-256 исходного CSV: '+(d.source_sha256||'—')));
  else if(r.group==='fbs'){const [code,key]=r.code.split('.');result=d.rows.filter(v=>v.code===code).map(v=>row(v.year,v.values[key],v.source,r.territory,null,'FAOSTAT; флаг '+(v.flags[key]||'—')+'; '+(v.notes[key]||'')+'; '+d.mode))}
  else if(r.group==='cost'){const [code,key]=r.code.split('.');result=d.rows.filter(v=>v.code===code).map(v=>row(v.year,v[key],v.source,r.territory,null,'Таблица '+v.table+', стр. '+v.page+'; доля всех затрат'))}
  else if(r.group==='debt')result=d.debt.map(v=>row(v.period,v[r.code],v.source,r.territory,null,'Конец месяца; таблица '+v.table+'; '+d.coverage));
  else if(r.group==='finance'){const pos=r.code.lastIndexOf('.'),code=r.code.slice(0,pos),metric=r.code.slice(pos+1);result=d.rows.filter(v=>v.code===code&&v.metric===metric).map(v=>row(v.year,v.value,v.replica,r.territory,null,'ФНС; '+v.sign+'; '+v.level))}
  else if(r.group==='budget_law')result=d.rows.map(v=>row(v.year,v.values[r.code],v.source,r.territory,null,'Федеральный закон '+v.law_number+' от '+v.law_date+'; статья '+v.article+'; исходное значение '+v.original[r.code]+' тыс. руб.; документальный снимок'));
  else if(r.group==='finance_original'){const pos=r.code.lastIndexOf('.'),code=r.code.slice(0,pos),metric=r.code.slice(pos+1);result=d.years.flatMap(batch=>batch.rows.filter(v=>v.code===code&&v.metric===metric&&v.sign==='numeric').map(v=>row(v.year,v.value,v.source,r.territory,batch.success,'Оригинал ФНС; '+v.sheet+' / '+v.row+':'+v.column+'; SHA-256 '+batch.sha256+'; '+batch.status)))}
  else if(r.group==='forecast'){const s=d.series.find(x=>x.code===r.code);if(!s)throw Error('Прогнозный ряд не найден');result=s.results.map(v=>row(v.target,v.point,s.source,r.territory,null,'Последний факт: '+s.last+'; горизонт: '+v.horizon+'; метод: '+v.selected+'; границы описательные',v.low,v.high))}
  else throw Error('Неизвестный тип ряда');
  result=result.filter(v=>typeof v.value==='number'&&Number.isFinite(v.value));
  if(result.length!==r.count)throw Error('Версия набора не совпадает с каталогом: '+r.title+'. Обновите страницу.');
  return result;
 }
 // Coverage within the observed span is not completeness of the source.
 function periodCoverage(r,rows,built){
  if(!r||!Array.isArray(rows)||r.territory!=="Россия"||!["годовая","месячная"].includes(r.frequency)||r.mode==="derived"||r.group==="forecast"||r.measurement_kind==="Цель, не фактическое наблюдение")return null;
  const monthly=r.frequency==="месячная";
  const key=p=>{
   if(typeof p!=="string"||!(monthly?/^\d{4}-(0[1-9]|1[0-2])$/:/^\d{4}$/).test(p))return null;
   const y=Number(p.slice(0,4));if(y<1900||y>2100)return null;
   return monthly?y*12+Number(p.slice(5,7))-1:y;
  };
  const label=k=>monthly?Math.floor(k/12)+"-"+String(k%12+1).padStart(2,"0"):String(k);
  const ref=typeof built==="string"?key(built.slice(0,monthly?7:4)):null;
  const counts=new Map();let invalid=0,future=0;
  for(const row of rows){
   const k=key(row?.period);
   if(k===null||row.id!==r.id||row.territory!==r.territory||row.unit!==r.unit||row.kind!=="Наблюдение"||!Number.isFinite(row.value)){invalid++;continue;}
   if(ref!==null&&k>ref){future++;continue;}
   counts.set(k,(counts.get(k)||0)+1);
  }
  const keys=[...counts.keys()].sort((a,b)=>a-b),first=keys[0],last=keys.at(-1),missing=[],duplicates=[];
  if(keys.length)for(let k=first;k<=last;k++){const n=counts.get(k)||0;if(!n)missing.push(label(k));else if(n>1)duplicates.push(label(k));}
  const expected=keys.length?last-first+1:0,unique=keys.length-duplicates.length;
  return {first:keys.length?label(first):null,last:keys.length?label(last):null,expected,unique,missing,duplicates,invalid,future,coverage:expected?unique/expected:null,lag:ref!==null&&keys.length?ref-last:null,unit:monthly?"месяцев":"лет"};
 }
 // Robust descriptive signal on year-over-year differences; no future leakage.
 function changeSignal(r,rows,built){
  const coverage=periodCoverage(r,rows,built);
  if(!coverage)return null;
  if(!coverage.last||coverage.invalid||coverage.future||coverage.duplicates.length)return {state:"quality"};
  const monthly=r.frequency==="месячная",periods=new Map(rows.map(x=>[x.period,x.value]));
  const last=coverage.last,previous=p=>String(Number(p.slice(0,4))-1)+p.slice(4);
  const delta=p=>{const a=periods.get(p),b=periods.get(previous(p));return Number.isFinite(a)&&Number.isFinite(b)&&Number.isFinite(a-b)?a-b:null;};
  const current=delta(last);
  if(current===null)return {state:"missing",period:last};
  const history=[];
  // Monthly data: compare only the same calendar month in prior years.
  // Eight preceding years maximum; require five valid year-over-year changes.
  for(let p=previous(last),i=0;i<8;i++,p=previous(p)){
   const d=delta(p);if(d!==null)history.push(d);
  }
  const base={period:last,comparison:previous(last),change:current,n:history.length,unit:r.unit};
  if(history.length<5)return {...base,state:"insufficient"};
  const median=a=>{const b=[...a].sort((x,y)=>x-y),i=Math.floor(b.length/2);return b.length%2?b[i]:b[i-1]/2+b[i]/2;};
  const center=median(history),mad=median(history.map(x=>Math.abs(x-center)));
  if(!Number.isFinite(mad)||mad===0)return {...base,median:center,mad:Number.isFinite(mad)?mad:null,state:"no_scale"};
  const score=.67448975*(current-center)/mad;
  if(!Number.isFinite(score))return {...base,state:"no_scale",median:center,mad};
  return {...base,median:center,mad,score,state:Math.abs(score)>=3.5?"unusual":"within"};
 }
 // Audit a bounded, explicit selection using one verified snapshot.
 async function signalBoard(selection,loadSource,built){
  if(!Array.isArray(selection)||!selection.length||selection.length>20)throw Error("Выберите от 1 до 20 рядов");
  if(selection.some(r=>!Number.isSafeInteger(r.count)||r.count<0)||selection.reduce((n,r)=>n+r.count,0)>50000)throw Error("Недопустимый объём: максимум 50 000 наблюдений");
  const cache=new Map(),out=[];
  for(const r of selection){
   const base={id:r.id,title:r.title,unit:r.unit,frequency:r.frequency,source:r.source};
   if(!periodCoverage(r,[],built)){out.push({...base,state:"unsupported"});continue;}
   const path=["capital","capacity"].includes(r.group)?"capital-data.json":r.file;
   try{
    if(!cache.has(path))cache.set(path,Promise.resolve().then(()=>loadSource(path)));
    const verified=await cache.get(path),obs=observations(r,verified.data),audit=periodCoverage(r,obs,built),signal=changeSignal(r,obs,built);
    out.push({...base,...signal,first:audit.first,last:audit.last,coverage:audit.coverage,gaps:audit.missing.length,duplicates:audit.duplicates.length,invalid:audit.invalid,future:audit.future,lag:audit.lag,lag_unit:audit.unit,source_file:path,source_sha256:verified.sha256});
   }catch(e){out.push({...base,state:"error",source_file:path,error:String(e?.message||e)});}
  }
  const rank={unusual:0,error:1,quality:2,missing:3,insufficient:4,no_scale:5,unsupported:6,within:7};
  return out.sort((a,b)=>rank[a.state]-rank[b.state]||a.id.localeCompare(b.id));
 }
 // Co-occurrence, not a weighted index: never combine different frequencies or periods.
 function signalClusters(items){
  const groups=new Map(),seen=new Set();let excluded=0;
  for(const item of items){
   if(seen.has(item.id))continue;
   seen.add(item.id);
   const monthly=item.frequency==="месячная",annual=item.frequency==="годовая";
   if((!monthly&&!annual)||typeof item.period!=="string"||!(monthly?/^[0-9]{4}-(0[1-9]|1[0-2])$/:/^[0-9]{4}$/).test(item.period)||!["unusual","within"].includes(item.state)||!Number.isFinite(item.score)){
    excluded++;continue;
   }
   const key=item.frequency+"|"+item.period;
   if(!groups.has(key))groups.set(key,{frequency:item.frequency,period:item.period,eligible:0,unusual:0,above:0,below:0,within:0,ids:[]});
   const g=groups.get(key);g.eligible++;
   if(item.state==="unusual"){g.unusual++;if(item.score>0)g.above++;else g.below++;g.ids.push(item.id);}
   else g.within++;
  }
  return {excluded,groups:[...groups.values()].sort((a,b)=>b.period.localeCompare(a.period)||a.frequency.localeCompare(b.frequency))};
 }
 // Use exact published sector links only; profiles overlap and are not additive.
 function sectorSignals(items,profiles){
  if(!Array.isArray(profiles))throw Error("Нет проверенного отраслевого справочника");
  const byId=new Map(items.map(item=>[item.id,item])),matched=new Set(),results=[];
  for(const p of profiles){
   if(!p||typeof p.id!=="string"||typeof p.title!=="string"||!Array.isArray(p.rows))throw Error("Некорректный отраслевой паспорт");
   const ids=new Set();
   for(const r of p.rows){
    const prefix=r.provider==="Всемирный банк, WDI"?"wdi:":r.provider==="Росстат"?"industry:":null;
    if(prefix&&typeof r.id==="string"&&byId.has(prefix+r.id)){ids.add(prefix+r.id);matched.add(prefix+r.id);}
   }
   if(!ids.size)continue;
   const rows=[...ids].map(id=>byId.get(id)),summary=signalClusters(rows);
   results.push({id:p.id,title:p.title,note:p.note||"",selected:rows.length,excluded:summary.excluded,groups:summary.groups});
  }
  return {profiles:results,unmapped:items.filter(x=>!matched.has(x.id)).map(x=>x.id)};
 }
 // Portable evidence packet; no model request, no unsupported causal claims.
 function signalReport(items,meta,profiles=null){
  if(!Array.isArray(items)||!items.length||items.length>20)throw Error("Некорректная подборка");
  if(!meta||typeof meta.built!=="string"||!["fingerprint","registry_sha256"].every(k=>typeof meta[k]==="string"&&/^[a-f0-9]{64}$/i.test(meta[k])))throw Error("Нет подтверждённого снимка");
  const fields=["id","title","state","frequency","unit","period","comparison","change","n","median","mad","score","first","last","coverage","gaps","duplicates","invalid","future","lag","lag_unit","source","source_file","source_sha256","error"];
  const rows=items.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]??null])));
  const counts={};for(const r of rows)counts[r.state]=(counts[r.state]||0)+1;
  return {schema:"economic-signal-evidence-v1",snapshot:{built:meta.built,fingerprint:meta.fingerprint,registry_sha256:meta.registry_sha256,source_revision:meta.source_revision??null,sector_sha256:meta.sector_sha256??null},method:{type:"robust_yoy_difference",threshold:3.5,history_max:8,history_min:5,monthly:"same_calendar_month"},coverage:{selected:rows.length,states:counts},signals:rows,cooccurrence:signalClusters(rows),sector_analysis:profiles,limitations:["Подборка пользователя не репрезентативна для всей экономики.","Сигнал не является прогнозом, причинным объяснением или подтверждением кризиса.","Совпадение периода не доказывает корреляцию; пересекающиеся профили не суммируются.","Хеш подтверждает идентичность файла, а не истинность сведений.","Отсутствующее наблюдение не считается нулём."],research_questions:["Какие конкретные ряды и периоды требуют проверки первоисточника?","Могут ли пересмотры, изменение методики или пропуски влиять на наблюдаемые сигналы?","Какие дополнительные сопоставимые показатели нужны для проверки гипотез?"]};
 }
 // Bounded cards for the existing AI evidence interface; the full report stays local.
 function signalKnowledge(packet){
  if(packet?.schema!=="economic-signal-evidence-v1"||!Array.isArray(packet.signals)||!packet.signals.length||packet.signals.length>20||!(/^[a-f0-9]{64}$/i.test(packet.snapshot?.fingerprint||"")))throw Error("Некорректный доказательный отчёт");
  const eligible=packet.signals.filter(r=>["unusual","within"].includes(r.state)&&Number.isFinite(r.score)&&Number.isFinite(r.change)&&typeof r.id==="string"&&typeof r.period==="string"&&/^[a-f0-9]{64}$/i.test(r.source_sha256||""));
  const chosen=eligible.slice(0,5);
  const cards=chosen.map((r,i)=>({id:"knowledge-"+(i+1),title:(r.title+" · "+r.id).slice(0,240),description:("Период: "+r.period+"; сравнение: "+r.comparison+"; годовая разность: "+r.change+" "+r.unit+"; робастная оценка: "+r.score+"; число исторических разностей: "+r.n+"; состояние: "+(r.state==="unusual"?"необычное изменение":"порог не достигнут")+"; SHA-256 файла: "+r.source_sha256).slice(0,800),href:"data-registry.html?id="+encodeURIComponent(r.id),limit:("Снимок "+packet.snapshot.fingerprint+". Порог |оценка| ≥ 3,5. Не прогноз, не причинность; выборка не репрезентативна.").slice(0,300)}));
  return {cards,total:packet.signals.length,eligible:eligible.length,omitted:packet.signals.length-cards.length,fingerprint:packet.snapshot.fingerprint};
 }
 // Local research journal. Only persist calculated public data, never chat history.
 function historyEntry(packet){
  if(packet?.schema!=="economic-signal-evidence-v1"||!Array.isArray(packet.signals)||!packet.signals.length||packet.signals.length>20||!(/^[a-f0-9]{64}$/i.test(packet.snapshot?.fingerprint||""))||typeof packet.snapshot.built!=="string"||packet.snapshot.built.length>80||packet.method?.type!=="robust_yoy_difference"||packet.method.threshold!==3.5||packet.method.history_max!==8||packet.method.history_min!==5||packet.method.monthly!=="same_calendar_month")throw Error("Некорректный снимок диагностики");
  const states=["unusual","within","quality","missing","insufficient","no_scale","unsupported","error"],seen=new Set();
  const signals=packet.signals.map(r=>{
   if(typeof r.id!=="string"||!r.id||r.id.length>200||seen.has(r.id)||!states.includes(r.state))throw Error("Некорректный ряд");
   seen.add(r.id);
   const text=(x,max)=>typeof x==="string"?x.slice(0,max):null;
   const num=x=>Number.isFinite(x)?x:null;
   return {id:r.id,title:text(r.title,240),state:r.state,period:text(r.period,20),comparison:text(r.comparison,20),frequency:text(r.frequency,40),unit:text(r.unit,100),score:num(r.score),change:num(r.change),source_sha256:/^[a-f0-9]{64}$/i.test(r.source_sha256||"")?r.source_sha256:null};
  }).sort((a,b)=>a.id.localeCompare(b.id));
  return {schema:"economic-signal-history-v1",fingerprint:packet.snapshot.fingerprint,built:packet.snapshot.built,signals};
 }
 function appendHistory(history,entry){
  if(!Array.isArray(history)||entry?.schema!=="economic-signal-history-v1")throw Error("Некорректный журнал");
  const key=e=>JSON.stringify([e.fingerprint,e.signals.map(r=>r.id)]);
  return [entry,...history.filter(e=>key(e)!==key(entry))].slice(0,12);
 }
 function compareHistory(previous,current){
  if(previous?.schema!=="economic-signal-history-v1"||current?.schema!=="economic-signal-history-v1")throw Error("Нет двух снимков");
  const old=new Map(previous.signals.map(r=>[r.id,r])),fresh=new Map(current.signals.map(r=>[r.id,r]));
  const scored=r=>["unusual","within"].includes(r.state)&&Number.isFinite(r.score)&&Number.isFinite(r.change)&&typeof r.period==="string"&&typeof r.comparison==="string"&&typeof r.unit==="string"&&typeof r.frequency==="string";
  return [...new Set([...old.keys(),...fresh.keys()])].sort().map(id=>{
   const a=old.get(id),b=fresh.get(id);let state;
   if(!a)state="added";else if(!b)state="removed";
   else if(a.unit!==b.unit||a.frequency!==b.frequency)state="incompatible";
   else if(!scored(a)||!scored(b))state="unassessed";
   else if(a.period!==b.period||a.comparison!==b.comparison)state="different_period";
   else if(a.state!==b.state)state="state_changed";
   else if(a.score!==b.score||a.change!==b.change)state="value_changed";
   else state="unchanged";
   return {id,title:b?.title||a?.title,state,before:a||null,after:b||null,score_delta:["state_changed","value_changed","unchanged"].includes(state)?b.score-a.score:null};
  });
 }
 // Report handoffs contain only public series identifiers and the exact verified data fingerprint.
 const reportEligible=r=>r.count>0&&!['forecast','cbr'].includes(r.group)&&r.measurement_kind!=='Цель, не фактическое наблюдение'&&['годовая','месячная'].includes(r.frequency);
 function reportTransfer(query,fingerprint,eligible){
  const q=new URLSearchParams(query),ids=q.getAll('series');
  if(!ids.length&&!q.has('fingerprint'))return null;
  if(!/^[a-f0-9]{64}$/.test(fingerprint||'')||q.getAll('fingerprint').length!==1||q.get('fingerprint')!==fingerprint)throw Error('Редакция данных отличается');
  const allowed=new Set(eligible);
  if(!ids.length||ids.length>8||new Set(ids).size!==ids.length||ids.some(id=>!allowed.has(id)))throw Error('Передайте от одного до восьми доступных рядов без повторений');
  return ids;
 }
 // Comparison handoff is a calendar scope, never an assertion of paired-sample equivalence.
 function reportComparisonScope(query,ids){
  const q=new URLSearchParams(query),keys=['compare_from','compare_to'];
  if(!keys.some(k=>q.has(k)))return null;
  if(!Array.isArray(ids)||ids.length!==2||ids.some(id=>!/^wdi:[A-Za-z0-9._-]+$/.test(id))||keys.some(k=>q.getAll(k).length!==1))throw Error('Некорректный перенос периода сравнения');
  const start=q.get(keys[0]),end=q.get(keys[1]);
  if(!/^\d{4}$/.test(start)||!/^\d{4}$/.test(end)||Number(start)<1991||Number(start)>Number(end)||Number(end)-Number(start)>2400)throw Error('Недопустимый период сравнения');
  return {start,end,territory:'Россия'};
 }
 function reportHref(ids,fingerprint,snapshot='',scope=null){
  if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!id||id.length>200))throw Error('Некорректные идентификаторы');
  const q=new URLSearchParams();ids.forEach(id=>q.append('series',id));q.set('fingerprint',fingerprint);
  reportTransfer(q,fingerprint,ids);
  if(snapshot){if(!/^[a-f0-9]{40}$/i.test(snapshot))throw Error('Некорректная архивная редакция');q.set('snapshot',snapshot);}
  if(scope!==null){q.set('compare_from',scope.start);q.set('compare_to',scope.end);reportComparisonScope(q,ids);}
  return 'report-builder.html?'+q.toString();
 }
 return {normalize,filter,cardProvenance,observations,periodCoverage,changeSignal,signalBoard,signalClusters,sectorSignals,signalReport,signalKnowledge,historyEntry,appendHistory,compareHistory,reportEligible,reportTransfer,reportHref,reportComparisonScope};
})();
if(typeof module!=='undefined')module.exports=DataRegistry;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('registry-form'))return;
 const labels={wdi:'Международная статистика России (WDI)',national:'Российские макроэкономические данные',cbr:'Банк России: дополнительные ряды',regional:'Региональные и исторические ряды',industry:'Промышленная статистика',capital:'Основные фонды',capacity:'Загрузка мощностей',energy:'Энергетические ряды OWID',fbs:'Продовольственные балансы FAOSTAT',cost:'Структура затрат',debt:'Задолженность организаций',finance:'Финансы организаций — документальный снимок',finance_original:'Оригинальные таблицы ФНС',budget_law:'Федеральный бюджет по законам',forecast:'Прогнозные расчёты'};
 const modes={auto:'Автоматический сборщик',manual:'Ручной снимок',derived:'Расчётный ряд'};
 const key='economic-registry-selection-v1';let saved=new Set(),storage=true;
 try{const v=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(v))saved=new Set(v.filter(x=>typeof x==='string'))}catch(e){storage=false}
 function persist(){try{localStorage.setItem(key,JSON.stringify([...saved]))}catch(e){storage=false}}
 const fmt=v=>v===null||v===undefined||v===''?'—':String(v);
 let exactId=new URLSearchParams(location.search).get('id')||'';
 const p=()=>({exactId,origin:$('registry-origin')?.value||'',methodLevel:$('registry-method-level').value,q:$('registry-q').value,group:$('registry-group').value,mode:$('registry-mode').value,availability:$('registry-availability').value,onlySelected:$('registry-selected').checked});
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),verifiedRegistry=await Provenance.get(manifest,'data-registry.json',root),data=verifiedRegistry.data,rows=data.rows,ids=new Set(rows.map(r=>r.id));saved=new Set([...saved].filter(x=>ids.has(x)));
  const group=$('registry-group');group.add(new Option('Все наборы',''));for(const [k,n] of Object.entries(data.groups))group.add(new Option((labels[k]||k)+' ('+n+')',k));
  const list=$('registry-list'),size=20;let index=0,filtered=[],exporting=false;
  const link=(label,url)=>{const a=document.createElement('a');a.textContent=label;a.href=url;return a};
  const line=(label,value)=>{const p=document.createElement('p');const b=document.createElement('strong');b.textContent=label+': ';p.append(b,fmt(value));return p};
  const reportAction=document.createElement('p'),reportLink=link('Подготовить доклад из сохранённых рядов','#'),reportHint=document.createElement('span');
  reportLink.id='registry-report-link';reportHint.id='registry-report-hint';reportAction.append(reportLink,reportHint);$('registry-save-status').after(reportAction);
  function refreshReportLink(){
   const chosen=rows.filter(r=>saved.has(r.id)),supported=chosen.filter(DataRegistry.reportEligible);
   const usable=chosen.length>0&&chosen.length<=8&&supported.length===chosen.length;
   reportLink.hidden=!usable;
   if(usable){reportLink.href=DataRegistry.reportHref(chosen.map(r=>r.id),manifest.data_fingerprint,pinned);reportHint.textContent=' · '+chosen.length+' рядов. Период и территория задаются в конструкторе.';}
   else{reportLink.removeAttribute('href');reportHint.textContent=chosen.length?'Для переноса всей подборки оставьте до 8 доступных годовых или месячных рядов без прогнозов и целей.':'Сохраните ряды для перехода в конструктор докладов.';}
  }
  function selectedStatus(){refreshReportLink();$('registry-save-status').textContent='Сохранено рядов: '+saved.size+(storage?' · локально в браузере':' · только в текущей вкладке');$('registry-export-selected').disabled=!saved.size;$('registry-clear').disabled=!saved.size;$('registry-values').disabled=exporting||!saved.size||saved.size>20}
  function download(name,items){const fields=['id','group','code','title','unit','frequency','territory','count','first','last','source','checked','success','status','mode','page','file','note','classification','source_class','source_class_label','value_class','value_class_label','official_reference','source_policy_version','method_version','method_level','measurement_kind','method_definition','method_formula','method_caution','method_url','method_anchor','provider_definition','provider_organization','provider_metadata_seen'];csv(name,[['Сборка каталога',data.built],['Отпечаток данных',manifest.data_fingerprint],['SHA-256 каталога',verifiedRegistry.sha256],fields,...items.map(r=>fields.map(k=>r[k]))])}
  function draw(){
   filtered=DataRegistry.filter(rows,p(),saved);const pages=Math.max(1,Math.ceil(filtered.length/size));index=Math.min(index,pages-1);
   list.replaceChildren();
   for(const r of filtered.slice(index*size,(index+1)*size)){
    const article=document.createElement('article'),title=document.createElement('h3');title.textContent=r.title;article.append(title);
    const [sourceClass,valueClass]=DataRegistry.cardProvenance(r);
    const provenance=line('Происхождение / тип данных',sourceClass+' · '+valueClass);provenance.className='registry-card-provenance';
    article.append(provenance,line('Набор / код',(labels[r.group]||r.group)+' · '+r.code),line('Единицы и частота',r.unit+' · '+r.frequency),line('Охват',r.territory+' · '+r.count+' записей · '+fmt(r.first)+' — '+fmt(r.last)));
    const sourceDetails=document.createElement('details'),sourceSummary=document.createElement('summary');sourceDetails.dataset.registryPanel='source';sourceSummary.textContent='Источник, обновление и описание';sourceDetails.append(sourceSummary,line('Источник',r.source),line('Режим',modes[r.mode]),line('Последнее успешное получение / проверка источника',r.success),line('Последняя попытка',r.checked),line('Статус',r.status));
    if(r.note)sourceDetails.append(line('Описание',r.note));
    article.append(sourceDetails);
    if(r.territory==="Россия"&&["годовая","месячная"].includes(r.frequency)&&r.mode!=="derived"&&r.group!=="forecast"&&r.measurement_kind!=="Цель, не фактическое наблюдение"){
     const coverage=document.createElement("details"),summary=document.createElement("summary"),result=document.createElement("div");
     summary.textContent="Полнота временного ряда";coverage.dataset.registryPanel="coverage";result.setAttribute("aria-live","polite");coverage.append(summary,result);article.append(coverage);
     let loaded=false,loading=false;
     coverage.addEventListener("toggle",async()=>{
      if(!coverage.open||loaded||loading)return;
      loading=true;result.textContent="Проверка наблюдений…";
      try{
       if(r.count>50000)throw Error("Ряд слишком велик для проверки в браузере");
       const path=["capital","capacity"].includes(r.group)?"capital-data.json":r.file;
       const dataFile=await Provenance.get(manifest,path,root),observations=DataRegistry.observations(r,dataFile.data),audit=DataRegistry.periodCoverage(r,observations,data.built);
       if(!audit)throw Error("Неподдерживаемая периодичность");
       result.replaceChildren();
       result.append(line("Интервал наблюдений",fmt(audit.first)+" — "+fmt(audit.last)),line("Однозначные периоды / внутри интервала",audit.unique+" / "+audit.expected),line("Заполненность",audit.coverage===null?"Нет наблюдений":(audit.coverage*100).toFixed(1)+"%"),line("Внутренние пропуски",audit.missing.length?audit.missing.join(", "):"Нет"),line("Повторяющиеся периоды",audit.duplicates.length?audit.duplicates.join(", "):"Нет"),line("Некорректные / будущие записи",audit.invalid+" / "+audit.future),line("Отставание последнего периода от сборки",audit.lag===null?"—":audit.lag+" "+audit.unit));
       result.append(line("Ограничение","Проверяется только интервал между первым и последним наблюдениями. Отставание не означает нарушение графика публикации. Пропуски не заменяются нулями; повторные периоды исключены из однозначного покрытия."));
       const signal=DataRegistry.changeSignal(r,observations,data.built);
       if(signal){
        const heading=document.createElement("h4");heading.textContent="Диагностика необычных изменений";result.append(heading);
        const states={quality:"Не рассчитано: неоднозначные или некорректные наблюдения",missing:"Нет сопоставимого наблюдения годом ранее",insufficient:"Недостаточно исторических изменений",no_scale:"Исторический разброс нулевой или не определён",unusual:"Необычное изменение: требуется исследование",within:"Порог необычного изменения не достигнут"};
        const number=v=>Number.isFinite(v)?v.toLocaleString("ru-RU",{maximumSignificantDigits:7}):"—";
        result.append(line("Сигнал",states[signal.state]));
        if(signal.period)result.append(line("Периоды",signal.period+" / "+(signal.comparison||"—")));
        if(Number.isFinite(signal.change))result.append(line("Абсолютное годовое изменение",number(signal.change)+" "+r.unit),line("Число исторических изменений",signal.n));
        if(Number.isFinite(signal.score))result.append(line("Медиана прежних изменений",number(signal.median)+" "+r.unit),line("Медианное абсолютное отклонение (MAD)",number(signal.mad)),line("Робастная оценка / порог",number(signal.score)+" / ±3,5"));
        result.append(line("Методика сигнала","Разности в исходных единицах, тот же месяц для месячных рядов; до восьми предыдущих лет, минимум пять годовых разностей. Порог 3,5 — диагностическое правило, не доказательство кризиса, ошибки или причинности. Структурные сдвиги и пересмотры требуют отдельного анализа."));
       }
       loaded=true;
      }catch(e){result.textContent="Проверка не завершена: "+e.message+". Закройте и откройте блок для повтора.";}
      finally{loading=false;}
     });
    }

    const method=document.createElement('details'),summary=document.createElement('summary');method.dataset.registryPanel='method';summary.textContent='Методика и ограничения';method.append(summary,line('Происхождение',r.source_class_label||'Статус не установлен'),line('Тип данных',r.value_class_label||'Проверить исходный ряд'),line('Тип показателя',r.measurement_kind),line('Уровень описания',({explained:'Локальное пояснение; не полная верификация методики',source:'Требуется изучить методику первоисточника',calculated:'Расчёт сайта'})[r.method_level]),line('Определение',r.method_definition),line('Формула или способ получения',r.method_formula),line('Сопоставимость',r.method_caution),line('Версия паспорта',r.method_version),link('Метаданные источника',r.method_url),' · ',link('Методология сайта',r.method_anchor));if(r.group==='wdi'){method.append(line('Статус метаданных WDI',r.provider_metadata_status),line('Дата получения определения',r.provider_metadata_seen));if(r.provider_definition)method.append(line('Оригинальное определение WDI (EN)',r.provider_definition));if(r.provider_organization)method.append(line('Поставщик данных (EN)',r.provider_organization))}article.append(method);
    const actions=document.createElement('div');actions.className='registry-actions';const destination=new URL(r.page,location.href),supported=dynamicPages.has(destination.pathname.split('/').at(-1));if(pinned&&supported)destination.searchParams.set('snapshot',pinned);actions.append(link(pinned&&!supported?'Открыть текущий раздел':'Открыть раздел',destination.href),link('Файл данных',pinned?root+(['capital','capacity'].includes(r.group)?'capital-data.json':r.file):r.file),link('Первоисточник',r.source));
    const button=document.createElement('button');button.type='button';button.textContent=saved.has(r.id)?'Убрать из сохранённых':'Сохранить ряд';button.setAttribute('aria-pressed',String(saved.has(r.id)));button.onclick=()=>{if(saved.has(r.id))saved.delete(r.id);else saved.add(r.id);persist();if(p().onlySelected)draw();else{button.textContent=saved.has(r.id)?'Убрать из сохранённых':'Сохранить ряд';button.setAttribute('aria-pressed',String(saved.has(r.id)));selectedStatus()}};
    if(r.count>0&&r.group!=='forecast'&&r.group!=='cbr'&&r.measurement_kind!=='Цель, не фактическое наблюдение')actions.append(link('Рассчитать показатель','index-builder.html?id='+encodeURIComponent(r.id)+(pinned?'&snapshot='+pinned:'')));
    if(DataRegistry.reportEligible(r))actions.append(link('Подготовить доклад',DataRegistry.reportHref([r.id],manifest.data_fingerprint,pinned)));
    actions.append(button);article.append(actions);list.append(article);
   }
   $('registry-status').textContent='Найдено: '+filtered.length+' из '+rows.length+' · сборка '+data.built;
   $('registry-page').textContent='Страница '+(index+1)+' из '+pages;$('registry-prev').disabled=index===0;$('registry-next').disabled=index>=pages-1;$('registry-export').disabled=!filtered.length;selectedStatus();
  }
  // Explicit on-demand scan: no automatic cloud calls or hidden ranking of industries.
  const board=document.createElement("section"),boardTitle=document.createElement("h2"),boardHelp=document.createElement("p"),boardRun=document.createElement("button"),boardExport=document.createElement("button"),boardStatus=document.createElement("p"),boardResults=document.createElement("div"),clusterResults=document.createElement("div"),clusterExport=document.createElement("button"),sectorResults=document.createElement("div"),sectorExport=document.createElement("button"),reportExport=document.createElement("button"),aiPrepare=document.createElement("button");
  board.id="registry-signal-board";boardTitle.textContent="Сводка статистических сигналов";
  boardHelp.textContent="Сохраните до 20 рядов и запустите проверку. Сопоставляются годовые изменения внутри каждого ряда, а не значения разных показателей. Сигнал не является прогнозом или доказательством кризиса.";
  boardRun.id="registry-signal-run";boardExport.id="registry-signal-export";boardStatus.id="registry-signal-status";boardResults.id="registry-signal-results";boardRun.type=boardExport.type="button";boardRun.textContent="Проверить сохранённые ряды";boardExport.textContent="Скачать сводку CSV";boardExport.disabled=true;
  clusterResults.id="registry-signal-clusters";clusterExport.id="registry-cluster-export";clusterExport.type="button";clusterExport.textContent="Скачать совпадения сигналов CSV";clusterExport.disabled=true;
  sectorResults.id="registry-sector-signals";sectorExport.id="registry-sector-export";sectorExport.type="button";sectorExport.textContent="Скачать отраслевые предупреждения CSV";sectorExport.disabled=true;
  reportExport.id="registry-signal-report";reportExport.type="button";reportExport.textContent="Скачать доказательный отчёт JSON";reportExport.disabled=true;
  aiPrepare.id="registry-signal-ai";aiPrepare.type="button";aiPrepare.textContent="Подготовить анализ с ИИ";aiPrepare.disabled=true;
  boardStatus.setAttribute("role","status");board.append(boardTitle,boardHelp,boardRun," ",boardExport," ",clusterExport," ",sectorExport," ",reportExport," ",aiPrepare,boardStatus,clusterResults,sectorResults,boardResults);list.before(board);
  let boardRows=[],boardSelection="",clusters=null,sectors=null,sectorHash=null;
  const historyBox=document.createElement("details"),historyTitle=document.createElement("summary"),historySave=document.createElement("button"),historyClear=document.createElement("button"),historyStatus=document.createElement("p"),historyBefore=document.createElement("select"),historyAfter=document.createElement("select"),historyCompare=document.createElement("button"),historyOutput=document.createElement("div");
  historyBox.id="registry-signal-history";historyTitle.textContent="История проверок (локально)";historySave.id="registry-history-save";historyClear.id="registry-history-clear";historyCompare.id="registry-history-compare";historyBefore.id="registry-history-before";historyAfter.id="registry-history-after";historyOutput.id="registry-history-output";historyStatus.id="registry-history-status";historyStatus.setAttribute("role","status");
  historySave.type=historyClear.type=historyCompare.type="button";historySave.textContent="Сохранить текущую проверку";historyClear.textContent="Очистить историю";historyCompare.textContent="Сравнить снимки";historySave.disabled=true;
  const beforeLabel=document.createElement("label"),afterLabel=document.createElement("label");beforeLabel.append("Предыдущий снимок ",historyBefore);afterLabel.append("Сравниваемый снимок ",historyAfter);
  historyBox.append(historyTitle,line("Хранение","До 12 явно сохранённых подборок в этом браузере. История не синхронизируется и не обновляется в фоне."),historySave," ",historyClear,historyStatus,beforeLabel,afterLabel,historyCompare,historyOutput);board.append(historyBox);
  const historyKey="economic-signal-history-v1";let signalHistory=[],historyPersistent=true;
  function readHistory(){
   try{
    const raw=JSON.parse(localStorage.getItem(historyKey)||"[]");
    if(!Array.isArray(raw)||raw.length>12)throw Error("invalid");
    signalHistory=raw.map(e=>DataRegistry.historyEntry({schema:"economic-signal-evidence-v1",snapshot:{fingerprint:e.fingerprint,built:e.built},method:{type:"robust_yoy_difference",threshold:3.5,history_max:8,history_min:5,monthly:"same_calendar_month"},signals:e.signals}));
   }catch{signalHistory=[];historyPersistent=false;}
  }
  function persistHistory(){try{localStorage.setItem(historyKey,JSON.stringify(signalHistory));historyPersistent=true;}catch{historyPersistent=false;}}
  function drawHistory(){
   historyBefore.replaceChildren();historyAfter.replaceChildren();historyOutput.replaceChildren();
   signalHistory.forEach((e,i)=>{const label=e.built+" · "+e.signals.length+" рядов · "+e.fingerprint.slice(0,12);historyBefore.add(new Option(label,String(i)));historyAfter.add(new Option(label,String(i)));});
   if(signalHistory.length>1)historyBefore.value="1";
   historyCompare.disabled=signalHistory.length<2;historyClear.disabled=!signalHistory.length;
   historyStatus.textContent="Сохранено проверок: "+signalHistory.length+(historyPersistent?" · локально в браузере":" · только в текущей вкладке");
  }
  readHistory();drawHistory();
  historyClear.onclick=()=>{signalHistory=[];persistHistory();drawHistory();};
  historyCompare.onclick=()=>{
   const a=signalHistory[Number(historyBefore.value)],b=signalHistory[Number(historyAfter.value)];historyOutput.replaceChildren();
   if(!a||!b||a===b){historyOutput.textContent="Выберите два разных снимка.";return;}
   const labels={added:"Добавлен в подборку",removed:"Не выбран в новом снимке",incompatible:"Несопоставимые единицы или частота",unassessed:"Нет двух рассчитанных оценок",different_period:"Разные отчётные периоды",state_changed:"Изменился статус сигнала",value_changed:"Изменились расчётные значения",unchanged:"Без изменения оценки"};
   historyOutput.append(line("Ограничение","Сравниваются сохранённые диагностики. Изменение состава не означает исчезновение статистики. Разные отчётные периоды не сравниваются численно; причина изменений не устанавливается."));
   for(const r of DataRegistry.compareHistory(a,b))historyOutput.append(line(r.title||r.id,labels[r.state]+" · "+(r.before?.period||"—")+" → "+(r.after?.period||"—")+(Number.isFinite(r.score_delta)?" · изменение оценки: "+r.score_delta.toFixed(3):"")));
  };
  historySave.onclick=()=>{
   if(!boardRows.length||rows.filter(r=>saved.has(r.id)).map(r=>r.id).sort().join("\n")!==boardSelection){historyStatus.textContent="Подборка изменилась. Повторите проверку.";return;}
   try{
    const packet=DataRegistry.signalReport(boardRows,{built:data.built,fingerprint:manifest.data_fingerprint,registry_sha256:verifiedRegistry.sha256,source_revision:manifest.source_revision,sector_sha256:sectorHash},sectors);
    signalHistory=DataRegistry.appendHistory(signalHistory,DataRegistry.historyEntry(packet));persistHistory();drawHistory();
   }catch(e){historyStatus.textContent="Не удалось сохранить: "+e.message;}
  };

  const signalLabels={unusual:"Необычное изменение",error:"Ошибка проверки",quality:"Проблема качества",missing:"Нет годового сравнения",insufficient:"Недостаточно истории",no_scale:"Не определён разброс",unsupported:"Не поддерживается",within:"Порог не достигнут"};
  boardRun.onclick=async()=>{
   const selection=rows.filter(r=>saved.has(r.id));
   boardRun.disabled=true;historySave.disabled=true;aiPrepare.disabled=reportExport.disabled=boardExport.disabled=true;boardRows=[];clusters=null;sectors=null;sectorHash=null;sectorExport.disabled=clusterExport.disabled=true;sectorResults.replaceChildren();clusterResults.replaceChildren();boardResults.replaceChildren();boardStatus.textContent="Проверка выбранных рядов…";
   const selectedIds=selection.map(r=>r.id).sort().join("\n");
   try{
    boardRows=await DataRegistry.signalBoard(selection,path=>Provenance.get(manifest,path,root),data.built);
    const counts={};for(const item of boardRows)counts[item.state]=(counts[item.state]||0)+1;
    boardStatus.textContent="Снимок "+data.built+" · Проверенная подборка: "+boardRows.length+" · "+Object.entries(counts).map(([k,n])=>signalLabels[k]+": "+n).join(" · ")+". Изменение сохранённой подборки требует повторного запуска.";
    clusters=DataRegistry.signalClusters(boardRows);
    const clusterHeading=document.createElement("h3");clusterHeading.textContent="Одновременные статистические сигналы";clusterResults.append(clusterHeading,line("Не включено в сравнение",clusters.excluded));
    for(const g of clusters.groups){
     const block=document.createElement("div");block.append(line("Период",g.period+" · "+g.frequency),line("Рядов с оценкой",g.eligible),line("Необычные изменения",g.unusual+" из "+g.eligible),line("Выше / ниже исторической медианы",g.above+" / "+g.below),line("Без сигнала",g.within));clusterResults.append(block);
    }
    clusterResults.append(line("Интерпретация","Совпадение двух или более сигналов — повод для совместной проверки. Знаки относятся к исторической медиане изменения каждого ряда, а не к улучшению или ухудшению экономики. Выборка не репрезентативна для всей экономики; корреляция и причинность не оцениваются."));
    for(const item of boardRows){
     const article=document.createElement("article"),heading=document.createElement("h3");heading.textContent=item.title;article.append(heading,line("Состояние",signalLabels[item.state]),line("Период",item.period||item.last),line("Годовое изменение",Number.isFinite(item.change)?item.change.toLocaleString("ru-RU",{maximumSignificantDigits:7})+" "+item.unit:"—"),line("Робастная оценка",Number.isFinite(item.score)?item.score.toFixed(3):"—"),line("Исторических изменений",item.n),line("Заполненность",Number.isFinite(item.coverage)?(100*item.coverage).toFixed(1)+"%":"—"),line("Пропуски / дубли",Number.isInteger(item.gaps)?item.gaps+" / "+item.duplicates:"—"));
     if(item.error)article.append(line("Причина",item.error));
     const target=new URL(location.href);target.searchParams.set("id",item.id);article.append(link("Открыть паспорт ряда",target.href));boardResults.append(article);
    }
    const sectorHeading=document.createElement("h3");sectorHeading.textContent="Отраслевые предупреждения";sectorResults.append(sectorHeading);
    try{
     const verified=await Provenance.get(manifest,"sector-passports.json",root);
     sectors=DataRegistry.sectorSignals(boardRows,verified.data.profiles);sectorHash=verified.sha256;
     sectorResults.append(line("Без точной отраслевой привязки",sectors.unmapped.length),line("Ограничение","Только точные связи WDI и промышленных рядов с паспортами. Профили пересекаются; их результаты нельзя складывать. Предупреждение означает необходимость проверки, а не прогноз кризиса."));
     for(const p of sectors.profiles){
      const section=document.createElement("details"),heading=document.createElement("summary");
      heading.textContent=p.title+" · "+p.groups.reduce((n,g)=>n+g.unusual,0)+" необычных изменений";section.append(heading,line("Охват подборки / без оценки",p.selected+" / "+p.excluded),line("Границы профиля",p.note));
      for(const g of p.groups)section.append(line(g.period+" · "+g.frequency,g.unusual+" из "+g.eligible+" · "+(g.unusual>=2?"Совместная проверка":"Отдельная диагностика")));
      sectorResults.append(section);
     }
     if(!sectors.profiles.length)sectorResults.append(line("Результат","В подборке нет рядов с точной связью с отраслевыми паспортами."));
    }catch(e){sectorResults.append(line("Отраслевой анализ недоступен",e.message));}
    boardSelection=selectedIds;historySave.disabled=false;aiPrepare.disabled=reportExport.disabled=boardExport.disabled=false;clusterExport.disabled=!clusters.groups.length;sectorExport.disabled=!sectors?.profiles.some(p=>p.groups.length);
   }catch(e){boardStatus.textContent="Проверка не завершена: "+e.message;}
   finally{boardRun.disabled=false;}
  };
  aiPrepare.onclick=()=>{
   if(!boardRows.length)return;
   if(rows.filter(r=>saved.has(r.id)).map(r=>r.id).sort().join("\n")!==boardSelection){boardStatus.textContent="Подборка изменилась. Запустите проверку повторно.";aiPrepare.disabled=reportExport.disabled=sectorExport.disabled=clusterExport.disabled=boardExport.disabled=true;return;}
   try{
    const packet=DataRegistry.signalReport(boardRows,{built:data.built,fingerprint:manifest.data_fingerprint,registry_sha256:verifiedRegistry.sha256,source_revision:manifest.source_revision,sector_sha256:sectorHash},sectors);
    const prepared=DataRegistry.signalKnowledge(packet);
    if(!prepared.cards.length){boardStatus.textContent="Нет рассчитанных сигналов для анализа ИИ. Скачайте полный отчёт для ручной проверки.";return;}
    const event=new CustomEvent("economic-signal-evidence",{detail:prepared,cancelable:true});
    if(document.dispatchEvent(event))boardStatus.textContent="Интерфейс ИИ не принял отчёт. Используйте экспорт JSON.";
   }catch(e){boardStatus.textContent="Не удалось подготовить анализ: "+e.message;}
  };
  reportExport.onclick=()=>{
   if(!boardRows.length)return;
   if(rows.filter(r=>saved.has(r.id)).map(r=>r.id).sort().join("\n")!==boardSelection){boardStatus.textContent="Подборка изменилась. Запустите проверку повторно перед экспортом.";aiPrepare.disabled=reportExport.disabled=sectorExport.disabled=clusterExport.disabled=boardExport.disabled=true;return;}
   try{
    const packet=DataRegistry.signalReport(boardRows,{built:data.built,fingerprint:manifest.data_fingerprint,registry_sha256:verifiedRegistry.sha256,source_revision:manifest.source_revision,sector_sha256:sectorHash},sectors);
    const blob=new Blob([JSON.stringify(packet,null,2)],{type:"application/json;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download="economic-signal-evidence.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
   }catch(e){boardStatus.textContent="Отчёт не сформирован: "+e.message;}
  };
  sectorExport.onclick=()=>{
   if(!sectors||!sectorHash)return;
   if(rows.filter(r=>saved.has(r.id)).map(r=>r.id).sort().join("\n")!==boardSelection){boardStatus.textContent="Подборка изменилась. Запустите проверку повторно перед экспортом.";aiPrepare.disabled=reportExport.disabled=sectorExport.disabled=clusterExport.disabled=boardExport.disabled=true;return;}
   const fields=["profile","title","frequency","period","selected","excluded","eligible","unusual","above","below","within","ids"];
   csv("sector-statistical-warnings.csv",[["Сборка",data.built],["Отпечаток",manifest.data_fingerprint],["SHA-256 каталога",verifiedRegistry.sha256],["SHA-256 отраслевых паспортов",sectorHash],["Без отраслевой привязки",sectors.unmapped.join(" | ")],fields,...sectors.profiles.flatMap(p=>p.groups.map(g=>[p.id,p.title,g.frequency,g.period,p.selected,p.excluded,g.eligible,g.unusual,g.above,g.below,g.within,g.ids.join(" | ")]))]);
  };
  clusterExport.onclick=()=>{
   if(!clusters?.groups.length)return;
   if(rows.filter(r=>saved.has(r.id)).map(r=>r.id).sort().join("\n")!==boardSelection){boardStatus.textContent="Подборка изменилась. Запустите проверку повторно перед экспортом.";aiPrepare.disabled=reportExport.disabled=sectorExport.disabled=clusterExport.disabled=boardExport.disabled=true;return;}
   const fields=["frequency","period","eligible","unusual","above","below","within","ids"];
   csv("statistical-signal-clusters.csv",[["Сборка",data.built],["Отпечаток",manifest.data_fingerprint],["SHA-256 каталога",verifiedRegistry.sha256],["Исключено",clusters.excluded],fields,...clusters.groups.map(g=>fields.map(k=>k==="ids"?g.ids.join(" | "):g[k]))]);
  };
  boardExport.onclick=()=>{
   if(!boardRows.length)return;
   if(rows.filter(r=>saved.has(r.id)).map(r=>r.id).sort().join("\n")!==boardSelection){boardStatus.textContent="Подборка изменилась. Запустите проверку повторно перед экспортом.";aiPrepare.disabled=reportExport.disabled=sectorExport.disabled=boardExport.disabled=clusterExport.disabled=true;return;}
   const fields=["id","title","state","frequency","unit","period","comparison","change","n","median","mad","score","first","last","coverage","gaps","duplicates","invalid","future","lag","lag_unit","source","source_file","source_sha256","error"];
   csv("statistical-signals.csv",[["Сборка",data.built],["Отпечаток",manifest.data_fingerprint],["SHA-256 каталога",verifiedRegistry.sha256],["Метод","Годовые разности, MAD, порог 3,5; диагностический сигнал, не прогноз"],fields,...boardRows.map(r=>fields.map(k=>r[k]??""))]);
  };
  $('registry-values').onclick=async()=>{
   const selection=rows.filter(r=>saved.has(r.id)),status=$('registry-values-status');
   if(!selection.length||selection.length>20)return;
   if(selection.reduce((n,r)=>n+r.count,0)>50000){status.textContent='Более 50 000 строк. Уменьшите подборку.';return}
   exporting=true;selectedStatus();status.textContent='Загрузка выбранных наборов…';
   try{
    const cache=new Map(),values=[];
    for(const r of selection){
     const path=['capital','capacity'].includes(r.group)?'capital-data.json':r.file;
     if(!cache.has(path))cache.set(path,await Provenance.get(manifest,path,root));
     const source=cache.get(path);
     values.push(...DataRegistry.observations(r,source.data).map(v=>({...v,data_fingerprint:manifest.data_fingerprint,source_file:path,source_file_sha256:source.sha256,registry_sha256:verifiedRegistry.sha256,source_revision:manifest.source_revision})));
    }
    if(!values.length){status.textContent='В выбранных рядах нет наблюдений.';return}
    const fields=['id','title','kind','period','territory','unit','value','low','high','source','seen','note','source_class','source_class_label','value_class','value_class_label','official_reference','source_policy_version','method_version','method_level','measurement_kind','method_formula','method_caution','method_url','method_anchor','provider_definition','provider_organization','provider_metadata_seen','data_fingerprint','source_file','source_file_sha256','registry_sha256','source_revision'];
    csv('data-registry-observations.csv',[fields,...values.map(v=>fields.map(k=>v[k]))]);
    status.textContent='Выгружено строк: '+values.length+'; рядов в подборке: '+selection.length+'.';
   }catch(e){status.textContent='Выгрузка остановлена: '+e.message;console.error(e)}
   finally{exporting=false;selectedStatus()}
  };
  $('registry-form').addEventListener('input',()=>{exactId='';index=0;draw()});$('registry-form').addEventListener('submit',e=>e.preventDefault());$('registry-reset').onclick=()=>{$('registry-form').reset();exactId='';index=0;draw()};
  $('registry-prev').onclick=()=>{index--;draw()};$('registry-next').onclick=()=>{index++;draw()};$('registry-export').onclick=()=>download('data-registry-filtered.csv',filtered);$('registry-export-selected').onclick=()=>download('data-registry-selection.csv',rows.filter(r=>saved.has(r.id)));$('registry-clear').onclick=()=>{saved.clear();persist();draw()};
  draw();
 }catch(e){console.error(e);$('registry-status').textContent='Каталог не подтверждён: '+e.message+'. Откройте текущую сборку или раздел источников.'}
});
