document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('forecast-series'))return;
 const fmt=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumSignificantDigits:8}):'—';
 const table=(host,headers,rows)=>{const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();for(const v of headers){const th=document.createElement('th');th.scope='col';th.textContent=v;h.append(th)}for(const row of rows){const tr=b.insertRow();row.forEach(v=>tr.insertCell().textContent=String(v))}host.replaceChildren(t)};
 try{
  const data=await load('forecast.json'),sel=$('forecast-series'),hor=$('forecast-horizon');
  data.series.forEach(s=>sel.add(new Option(s.title,s.code)));
  const current=()=>data.series.find(s=>s.code===sel.value);
  function refresh(){const s=current();hor.replaceChildren(...s.results.map(r=>new Option(String(r.horizon)+(s.monthly?' мес.':' г.'),String(r.horizon))));hor.disabled=!s.results.length;draw()}
  function draw(){
   const s=current(),r=s.results.find(x=>x.horizon===Number(hor.value));
   for(const id of ['forecast-metrics','forecast-chart','forecast-methods','forecast-holdout','forecast-source','forecast-range-status','forecast-range-check'])$(id).replaceChildren();
   $('forecast-export').disabled=true;
   const source=document.createElement('a');source.href=s.source;source.textContent='Исходный ряд';
   $('forecast-source').append(source,' · Последняя успешная проверка: '+(s.checked||'не указана')+' · Сборка: '+s.built);
   $('forecast-status').textContent=s.status+' · '+s.used_count+' непрерывных наблюдений из '+s.input_count+' · '+(s.first||'—')+' — '+(s.last||'—')+' · '+s.unit;
   if(!r)return;
   const score=r.holdout[r.selected];
   const elapsed=r.target<(s.monthly?s.built.slice(0,7):s.built.slice(0,4));
   if(elapsed)$('forecast-status').append(' · Целевой период уже завершён: это оценка отсутствующего наблюдения, не прогноз будущего.');
   for(const [label,v] of [['Целевой период',r.target],['Прогноз',fmt(r.point)],['Описательный диапазон',fmt(r.low)+' … '+fmt(r.high)],['Контрольная MAE',fmt(score.mae)],['Улучшение MAE к последнему значению',Number.isFinite(r.skill_vs_last_pct)?fmt(r.skill_vs_last_pct)+'%':'Не определено']]){const d=document.createElement('div'),b=document.createElement('b'),a=document.createElement('span');d.className='metric';b.textContent=v;a.textContent=label;d.append(b,a);$('forecast-metrics').append(d)}
   table($('forecast-methods'),['Метод','Ранняя MAE','Контрольная MAE','Контрольная RMSE','Смещение (прогноз − факт)','Число контрольных ошибок'],Object.keys(r.development).map(k=>[(k===r.selected?'Выбран: ':'')+data.methods[k],fmt(r.development[k].mae),fmt(r.holdout[k].mae),fmt(r.holdout[k].rmse),fmt(r.holdout[k].bias),r.holdout[k].n]));
   table($('forecast-holdout'),['Дата отсечения','Целевой период','Прогноз','Факт','Ошибка'],r.holdout_folds[r.selected].map(x=>[x.origin,x.target,fmt(x.prediction),fmt(x.actual),fmt(x.error)]));
   const check=r.range_check;
   $('forecast-range-status').textContent='Попаданий в заранее построенный диапазон: '+check.covered+' из '+check.n+' · Радиус: '+fmt(check.radius)+' · Ранних ошибок: '+check.development_n+'.';
   table($('forecast-range-check'),['Целевой период','Нижняя граница','Верхняя граница','Факт','Попадание'],check.folds.map(x=>[x.target,fmt(x.low),fmt(x.high),fmt(x.actual),x.covered?'Да':'Нет']));
   const history=s.history.slice(-Math.min(s.used_count,s.monthly?36:15)),future=s.results.filter(x=>x.horizon<=r.horizon),periods=[...history.map(x=>x.period),...future.map(x=>x.target)];
   const fill=(fn)=>[...history.map(()=>null),...future.map(fn)];
   const series=[{name:'Факт',code:'actual',values:[...history.map(x=>x.value),...future.map(()=>null)]},{name:'Прогноз',code:'forecast',values:fill(x=>x.point)},{name:'Нижняя описательная граница',code:'low',values:fill(x=>x.low)},{name:'Верхняя описательная граница',code:'high',values:fill(x=>x.high)}];
   const chart=$('forecast-chart'),ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 760 280');svg.setAttribute('role','img');svg.setAttribute('aria-label','История и статистическая экстраполяция');
   const shape=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;svg.append(e);return e};
   const vals=series.flatMap(x=>x.values.filter(Number.isFinite)),min=Math.min(...vals),max=Math.max(...vals),pad=Math.max((max-min)*.08,Math.abs(max)*.0001,.0001),lo=min-pad,hi=max+pad,xx=i=>112+600*i/Math.max(1,periods.length-1),yy=v=>230-185*(v-lo)/(hi-lo);
   for(let i=0;i<5;i++){const v=lo+(hi-lo)*i/4;shape('line',{x1:112,x2:712,y1:yy(v),y2:yy(v),stroke:'#d4dcdf'});shape('text',{x:103,y:yy(v)+4,'font-size':10,'text-anchor':'end'},v.toLocaleString('ru',{maximumSignificantDigits:5}))}
   chartTickIndices(periods.length,6).forEach(i=>shape('text',{x:xx(i),y:253,'text-anchor':'middle','font-size':10},periods[i]));
   const sep=(xx(history.length-1)+xx(history.length))/2;shape('line',{x1:sep,x2:sep,y1:35,y2:230,stroke:'#89949b','stroke-dasharray':'4 3'});shape('text',{x:sep,y:23,'font-size':10,'text-anchor':'end'},'последний факт');
   series.forEach((srs,j)=>{const colors=['#527fa6','#006c69','#a24724','#a24724'];let d='';srs.values.forEach((v,i)=>{if(!Number.isFinite(v))return;d+=(i&&Number.isFinite(srs.values[i-1])&&chartAdjacent(periods[i-1],periods[i],s.monthly)?'L':'M')+xx(i)+' '+yy(v)+' ';shape('circle',{cx:xx(i),cy:yy(v),r:j<2?2.8:2,fill:colors[j]})});shape('path',{d,fill:'none',stroke:colors[j],'stroke-width':j<2?2:1.2,'stroke-dasharray':j?'5 4':'none'})});
   const legend=document.createElement('p');legend.textContent='Синий — факт; зелёный пунктир — прогноз; коричневые пунктиры — описательные границы. Горизонты могут использовать разные методы.';chart.append(legend,svg);
   chartTools(chart,s.title+' — статистическая экстраполяция',s.unit,periods,series,{monthly:s.monthly,source:'Исходный ряд и расчёт; последние редакции, описательные границы, не вероятностный прогноз',url:s.source});
   $('forecast-export').disabled=false;$('forecast-export').onclick=()=>csv('forecast-selected.csv',[['Показатель',s.title],['Единица',s.unit],['Источник',s.source],['Последний факт',s.last],['Отсечение выбора метода',r.selection_cutoff],['Горизонт',r.horizon],['Целевой период',r.target],['Метод',data.methods[r.selected]],['Прогноз',r.point],['Контрольное улучшение MAE к последнему значению, %',r.skill_vs_last_pct],['Описательная нижняя граница',r.low],['Описательная верхняя граница',r.high],['Тип','Последняя редакция, не реальный исторический прогноз'],['Радиус раннего диапазона',check.radius],['Контрольных попаданий',check.covered,check.n],['Цель','Нижняя граница раннего диапазона','Верхняя граница','Факт','Попадание'],...check.folds.map(x=>[x.target,x.low,x.high,x.actual,x.covered]),['Метод','Раздел','Отсечение','Цель','Прогноз','Факт','Ошибка'],...['development','holdout'].flatMap(split=>Object.entries(r[split+'_folds']).flatMap(([method,folds])=>folds.map(x=>[method,split,x.origin,x.target,x.prediction,x.actual,x.error])))]);
  }
  const frequency=$('forecast-board-period'),target=$('forecast-board-target'),boardExport=$('forecast-board-export');
  function eligible(){return data.series.filter(s=>s.monthly===(frequency.value==='monthly'))}
  function board(){
   const list=eligible(),key=target.value;
   const rows=list.map(s=>({s,r:s.results.find(x=>x.target===key)}));
   const headers=['Показатель','Единица','Последний факт','Горизонт','Метод','Оценка','Нижняя граница','Верхняя граница','Контрольная MAE','Улучшение MAE, %','Попадания в ранний диапазон'];
   const values=rows.map(({s,r})=>[s.title,s.unit,s.last||'—',r?.horizon??'—',r?data.methods[r.selected]:'Нет прогноза',r?.point??null,r?.low??null,r?.high??null,r?.holdout[r.selected].mae??null,r?.skill_vs_last_pct??null,r?r.range_check.covered+'/'+r.range_check.n:'—']);
   table($('forecast-board'),headers,values.map(row=>row.map((v,i)=>i>=5&&i<=9?fmt(v):v)));
   const available=rows.filter(x=>x.r).length,completed=key<(frequency.value==='monthly'?data.built.slice(0,7):data.built.slice(0,4));
   $('forecast-board-status').textContent='Целевой период: '+(key||'—')+' · доступно '+available+' из '+rows.length+(completed?' · Период завершён; оценки отсутствующих наблюдений, не прогноз будущего.':'')+'.';
   boardExport.disabled=!available;boardExport.onclick=()=>csv('forecast-overview.csv',[['Целевой период',key],['Частота',frequency.value],['Сборка',data.built],['Примечание','Последние редакции; описательные границы, не вероятности'],[...headers,'Источник','Последняя проверка'],...values.map((v,i)=>[...v,rows[i].s.source,rows[i].s.checked])]);
  }
  function boardPeriods(){const keys=[...new Set(eligible().flatMap(s=>s.results.map(r=>r.target)))].sort();target.replaceChildren(...keys.map(k=>new Option(k,k)));const cutoff=frequency.value==='monthly'?data.built.slice(0,7):data.built.slice(0,4);target.value=keys.find(k=>k>=cutoff)||keys.at(-1)||'';target.disabled=!keys.length;board()}
  frequency.addEventListener('change',boardPeriods);target.addEventListener('change',board);
  sel.addEventListener('change',refresh);hor.addEventListener('change',draw);refresh();boardPeriods();
 }catch(e){console.error(e);$('forecast-status').textContent='Не удалось загрузить прогнозный архив.'}
});


document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),host=$('forecast-multivariate');if(!host)return;
 const status=$('fm-status'),pick=$('fm-horizon'),exp=$('fm-export'),fmt=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumSignificantDigits:7}):'—';
 const table=(parent,heads,rows)=>{const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();for(const name of heads){const th=document.createElement('th');th.textContent=name;th.scope='col';h.append(th);}for(const r of rows){const tr=b.insertRow();for(const v of r){const td=tr.insertCell();td.textContent=v??'—';}}parent.replaceChildren(t);};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'forecast.json',root),d=entry.data.multivariate;
  if(!d||!Array.isArray(d.results)||!Array.isArray(d.sources))throw Error('Нет многофакторного расчёта');
  table($('fm-sources'),['Ряд','Единица','Источник','Последняя проверка'],d.sources.map(s=>[s.title,s.unit,s.source,s.checked]));
  if(!d.results.length){status.textContent='Недостаточно совместных непрерывных наблюдений или отсутствуют исходные ряды.';return;}
  pick.replaceChildren(...d.results.map(r=>new Option(String(r.horizon)+' г.',String(r.horizon))));pick.disabled=false;
  const agentBox=document.createElement('section');agentBox.id='forecast-agent-review';host.append(agentBox);
  const el=(parent,tag,text)=>{const e=document.createElement(tag);e.textContent=text;parent.append(e);return e;};
  const audit=entry.data.forecast_agent;
  function showAudit(h){
   agentBox.replaceChildren();el(agentBox,'h3','Агент прогнозирования: проверка качества');
   const a=audit?.rows?.find(x=>x.horizon===h);
   if(!a){el(agentBox,'p','Проверка для этого горизонта недоступна.');return;}
   const q=a.comparison,labels={baseline_not_beaten:'Преимущество не подтверждено',fragile_advantage:'Преимущество неустойчиво к исключению одной точки',descriptive_advantage:'Описательное преимущество сохраняется'};
   el(agentBox,'p',labels[q.status]||'Оценка недоступна');el(agentBox,'p',a.action);
   el(agentBox,'p','Побед / равенств / проигрышей: '+q.wins+' / '+q.ties+' / '+q.losses+' из '+q.n+'. Разность MAE (база − модель): '+fmt(q.mae_advantage)+' п.п. При исключении одной точки: '+fmt(q.leave_one_out_min)+' … '+fmt(q.leave_one_out_max)+' п.п.');
   el(agentBox,'p',a.limit);
   const p=el(agentBox,'div','');p.className='table-scroll';
   table(p,['Целевой год','Ошибка модели, п.п.','Ошибка базы, п.п.','Преимущество, п.п.'],q.pairs.map(r=>[r.target,fmt(r.model_error),fmt(r.baseline_error),fmt(r.advantage)]));
   const e=a.early_range;
   if(e){el(agentBox,'h4','Диапазон, зафиксированный до контрольных прогнозов');el(agentBox,'p','Ранних ошибок: '+e.development_n+' · последний целевой год ранней выборки: '+e.last_development_target+' · первое контрольное отсечение: '+e.first_control_origin+'. Радиус: '+fmt(e.radius)+' п.п. Попаданий: '+e.covered+'/'+e.folds.length+'. Это не вероятностная калибровка.');
    const w=el(agentBox,'div','');w.className='table-scroll';table(w,['Год','Нижняя граница','Верхняя граница','Факт','Попадание'],e.folds.map(r=>[r.target,fmt(r.low),fmt(r.high),fmt(r.actual),r.covered?'Да':'Нет']));
   }else el(agentBox,'p','Недостаточно ранних ошибок для независимой проверки диапазона.');
   const b=el(agentBox,'button','Скачать протокол проверки JSON');b.type='button';b.onclick=()=>{const u=URL.createObjectURL(new Blob([JSON.stringify({schema:1,fingerprint:manifest.data_fingerprint,sha256:entry.sha256,review:a},null,2)],{type:'application/json'})),link=document.createElement('a');link.href=u;link.download='forecast-agent-review.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
  }
  const draw=()=>{
   exp.disabled=true;$('fm-result').replaceChildren();$('fm-folds').replaceChildren();$('fm-coefficients').replaceChildren();
   const r=d.results.find(a=>a.horizon===Number(pick.value));if(!r)return;
   showAudit(r.horizon);
   status.textContent='Совместная история: '+d.first+'–'+d.last+' · целевой год '+r.target+' · обучающих примеров '+r.training_n+(r.target<Number(entry.data.built.slice(0,4))?' · завершённый период: оценка отсутствующего наблюдения.':'')+' · метод не выбирался на контрольной выборке.';
   table($('fm-result'),['Метод','Оценка роста, %','MAE, п.п.','RMSE, п.п.','Смещение, п.п.'],[['Ридж-регрессия',fmt(r.point),fmt(r.holdout.mae),fmt(r.holdout.rmse),fmt(r.holdout.bias)],['Последнее значение ВВП',fmt(d.history.at(-1).values[0]),fmt(r.baseline.mae),fmt(r.baseline.rmse),fmt(r.baseline.bias)]]);
   $('fm-range').textContent='Описательный диапазон: '+fmt(r.low)+' … '+fmt(r.high)+'% · улучшение MAE к наивному: '+(r.skill_vs_last_pct===null?'не определено':fmt(r.skill_vs_last_pct)+'%')+'.';
   table($('fm-folds'),['Отсечение','Цель','Обучающих примеров','Прогноз, %','Наивный, %','Факт, %','Ошибка, п.п.'],r.folds.map((a,i)=>[a.origin,a.target,a.training_n,fmt(a.prediction),fmt(r.baseline_folds[i].prediction),fmt(a.actual),fmt(a.error)]));
   table($('fm-coefficients'),['Признак','Среднее обучения','Масштаб','Коэффициент стандартизированного признака'],d.sources.map((s,i)=>[s.title,fmt(r.model.mean[i]),fmt(r.model.scale[i]),fmt(r.model.standardized_coefficients[i])]));
   exp.disabled=false;exp.onclick=()=>csv('multivariate-gdp-forecast.csv',[['Манифест',manifest.data_fingerprint],['SHA-256',entry.sha256],['Цель',r.target],['Горизонт',r.horizon],['Прогноз',r.point],['Нижняя описательная граница',r.low],['Верхняя описательная граница',r.high],['Штраф ridge',r.model.penalty],['Свободный член',r.model.intercept],['Признак','Источник','Среднее','Масштаб','Коэффициент'],...d.sources.map((s,i)=>[s.code,s.source,r.model.mean[i],r.model.scale[i],r.model.standardized_coefficients[i]]),['Отсечение','Цель','Обучающих примеров','Прогноз','Наивный','Факт','Ошибка'],...r.folds.map((a,i)=>[a.origin,a.target,a.training_n,a.prediction,r.baseline_folds[i].prediction,a.actual,a.error])]);
  };EconomicModelEvidence.attach(exp,()=>{const r=d.results.find(a=>a.horizon===Number(pick.value));return r&&!exp.disabled?EconomicModelEvidence.packet('forecast',r,{}, {fingerprint:manifest.data_fingerprint,sha256:entry.sha256}):null;},status);pick.onchange=draw;draw();
 }catch(e){status.textContent='Проверенный многофакторный расчёт недоступен: '+e.message;}
});
