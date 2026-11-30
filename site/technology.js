/* Fixed-base valuation technology experiments, 19 aggregated product groups.
   No forecasts, physical engineering coefficients, or endogenous R&D costs. */
const Technology=(()=>{
 const P=typeof module!=='undefined'?require('./price-model.js'):PriceModel;
 const R=typeof module!=='undefined'?require('./resource-plan.js'):ResourcePlan;
 const sum=a=>a.reduce((s,v)=>s+v,0),dot=(a,b)=>sum(a.map((v,i)=>v*b[i])),finite=Number.isFinite;
 const within=(v,lo,hi)=>finite(v)&&v>=lo&&v<=hi;
 function structure(m,p){
  P.matrix(m);
  const n=m.names.length;
  if(!m.compatible||m.residual.some(v=>v< -1e-9)||m.imported.some(v=>v<0)||m.demand.some(v=>!finite(v)||v<0)||m.output.length!==n||m.output.some(v=>!finite(v)||v<=0))throw Error('Несовместимые исходные данные');
  const vector=(k,lo,hi)=>Array.isArray(p[k])&&p[k].length===n&&p[k].every(v=>within(v,lo,hi));
  if(!vector('material',-20,80)||!vector('imported',-20,80)||!vector('productivity',-20,200)||!vector('demand',0,20))throw Error('Недопустимые параметры технологии');
  if(p.hours!==null&&(!Array.isArray(p.hours)||p.hours.length!==n||p.hours.some(v=>!within(v,0,1e10))))throw Error('Введите все коэффициенты часов либо отключите труд');
  const A=m.A.map(row=>row.map((v,j)=>v*(1-p.material[j]/100)));
  const imp=m.imported.map((v,j)=>v*(1-p.imported[j]/100));
  const M=A.map((row,i)=>row.map((v,j)=>(i===j?1:0)-v));
  const transpose=M.map((_,i)=>M.map(row=>row[i]));
  const witness=P.linear(M,Array(n).fill(1));
  if(witness.some(v=>v<=0))throw Error('Изменённая технология не продуктивна: уменьшите рост затрат');
  const L=Array.from({length:n},(_,j)=>P.linear(M,Array.from({length:n},(_,i)=>i===j?1:0))).map((_,i,a)=>a.map(col=>col[i]));
  if(L.some(row=>row.some(v=>v< -1e-9)))throw Error('Некорректная обратная матрица');
  const demand=m.demand.map((v,i)=>v*p.demand[i]/100000);
  const hours=p.hours===null?null:p.hours.map((v,i)=>v/(1+p.productivity[i]/100));
  const costs=P.linear(transpose,imp.map((v,i)=>v+m.residual[i]));
  if(costs.some(v=>!finite(v)||v< -1e-9))throw Error('Недопустимый расчёт затрат');
  return {A,imp,M,L,demand,hours,costs};
 }
 function baseline(m,p){return structure(m,{...p,material:m.names.map(()=>0),imported:m.names.map(()=>0),productivity:m.names.map(()=>0)})}
 function summarize(s){
  const output=s.L.map(row=>dot(row,s.demand)),domestic=s.A.map(row=>dot(row,output));
  const imports=output.map((v,i)=>v*s.imp[i]),labor=s.hours===null?null:output.map((v,i)=>v*s.hours[i]);
  const residual=Math.max(...output.map((v,i)=>Math.abs(v-domestic[i]-s.demand[i])));
  if(residual>1e-7*Math.max(1,...output)||output.some(v=>v< -1e-8))throw Error('Ошибка баланса выпуска');
  return {output,domestic,imports,labor,totalOutput:sum(output),totalDomestic:sum(domestic),totalImports:sum(imports),totalLabor:labor===null?null:sum(labor),demand:sum(s.demand),basket:sum(s.demand)>0?100*dot(s.costs,s.demand)/sum(s.demand):null,residual};
 }
 function calculate(m,p){
  const s=structure(m,p),b=baseline(m,p);
  return {base:summarize(b),changed:summarize(s),structure:s,baseline:b};
 }
 function allocate(m,p,limits,changed=true,verifyMarginals=true){
  const s=changed?structure(m,p):baseline(m,p),n=m.names.length;
  if(!within(limits.budget,0,1e6)||!within(limits.importLimit,0,1e6)||!within(limits.spare,0,100)||s.hours!==null&&!within(limits.laborCap,0,1e13))throw Error('Недопустимые ресурсные ограничения');
  const priority=limits.priority;
  if(!Array.isArray(priority)||priority.length!==n||priority.some(v=>!within(v,0,10)))throw Error('Недопустимые веса');
  const importPer=s.L[0].map((_,j)=>sum(s.L.map((row,i)=>row[j]*s.imp[i])));
  const laborPer=s.hours===null?null:s.L[0].map((_,j)=>sum(s.L.map((row,i)=>row[j]*s.hours[i])));
  const constraints=[{id:'budget',title:'Бюджет конечного спроса',unit:'млрд ₽',a:Array(n).fill(1),b:limits.budget},{id:'imports',title:'Промежуточный импорт',unit:'млрд ₽',a:importPer,b:limits.importLimit},...s.L.map((a,i)=>({id:'capacity-'+i,title:'Мощность: '+m.names[i],unit:'млрд ₽',a,b:m.output[i]/1000*limits.spare/100}))];
  if(laborPer!==null)constraints.push({id:'labor',title:'Трудовые часы',unit:'часы',a:laborPer,b:limits.laborCap});
  constraints.push(...s.demand.map((b,i)=>({id:'demand-'+i,title:'Предел спроса: '+m.names[i],unit:'млрд ₽',a:Array.from({length:n},(_,j)=>i===j?1:0),b})));
  // Normalize rows and variables. Report duals back in original units.
  const scale=Math.max(1,limits.budget,...s.demand),objectiveScale=Math.max(1,scale*Math.max(...priority));
  const factors=constraints.map(r=>Math.max(1,r.b,...r.a.map(v=>Math.abs(v*scale))));
  const A=constraints.map((r,i)=>r.a.map(v=>v*scale/factors[i])),b=constraints.map((r,i)=>r.b/factors[i]),c=priority.map(v=>v*scale/objectiveScale);
  const lp=R.solve(A,b,c,{fast:true}),x=lp.x.map(v=>v*scale),score=dot(x,priority);
  const used=constraints.map(r=>dot(r.a,x));
  const dual=constraints.map((r,i)=>{
   const shadow=lp.dual[i]*objectiveScale/factors[i],slack=r.b-used[i],step=Math.max(r.b*.01,r.unit==='часы'?1000:.01);
   if(slack< -1e-6*Math.max(1,r.b))throw Error('Ошибка ресурсного ограничения');
   return {id:r.id,title:r.title,unit:r.unit,limit:r.b,used:used[i],slack,shadow,step};
  });
  // Selected-resource finite difference: valid LP shadow is an upper bound on objective gain
  // after a positive relaxation. Kinks can make it unequal to this finite increment.
  if(verifyMarginals)for(const d of dual.filter(r=>['budget','imports','labor'].includes(r.id)||r.shadow>1e-8&&r.id.startsWith('capacity-')).slice(0,8)){
   const i=constraints.findIndex(r=>r.id===d.id),next=[...b];next[i]+=d.step/factors[i];
   const test=R.solve(A,next,c,{fast:true});
   d.finiteGain=(test.objective-lp.objective)*objectiveScale;
   d.upperGain=d.shadow*d.step;
   if(d.finiteGain< -1e-5*Math.max(1,score)||d.finiteGain>d.upperGain+1e-5*Math.max(1,score))throw Error('Проверка двойственной оценки не пройдена');
  }
  return {x,score,totalDemand:sum(x),imports:dot(importPer,x),labor:laborPer===null?null:dot(laborPer,x),output:s.L.map(row=>dot(row,x)),dual,gap:lp.gap*objectiveScale,reference:{A,b,c,objective:lp.objective}};
 }
 function frontier(m,p,limits,axis='importLimit'){
  if(!['importLimit','budget','laborCap'].includes(axis)||axis==='laborCap'&&p.hours===null)throw Error('Недопустимое ограничение для сравнения');
  const ceiling=limits[axis];
  if(!finite(ceiling)||ceiling<0)throw Error('Недопустимый предел');
  const nodes=ceiling===0?[0]:Array.from({length:6},(_,i)=>ceiling*i/5);
  const rows=nodes.map(value=>{
   const local={...limits,[axis]:value},a=allocate(m,p,local,false,false),b=allocate(m,p,local,true,false);
   return {limit:value,base:a.score,changed:b.score,baseDemand:a.totalDemand,changedDemand:b.totalDemand,baseImport:a.imports,changedImport:b.imports,baseHours:a.labor,changedHours:b.labor};
  });
  for(let i=1;i<rows.length;i++)for(const key of ['base','changed'])if(rows[i][key]+1e-6*Math.max(1,rows[i-1][key])<rows[i-1][key])throw Error('Нарушена монотонность оптимальной цели');
  return {axis,rows};
 }
 // Replace selected imported intermediate inputs by explicit domestic suppliers.
 // Fixed 2021 valuation; the replacement cost ratio is a scenario assumption.
 function substitute(m,p){
  P.matrix(m);
  const n=m.names.length;
  if(!m.compatible||!Array.isArray(m.output)||m.output.length!==n||m.output.some(v=>!finite(v)||v<=0)||m.demand.some(v=>!finite(v)||v<0)||m.imported.some(v=>v<0)||m.residual.some(v=>v< -1e-9))throw Error('Несовместимый баланс');
  if(!Array.isArray(p.routes)||p.routes.length>n||!within(p.growth,0,20)||!within(p.spare,0,100)||!within(p.importLimit,0,1e7))throw Error('Некорректные параметры замещения');
  const A=m.A.map(r=>[...r]),imp=[...m.imported],seen=new Set(),routes=[];
  for(const r of p.routes){
   if(![r.buyer,r.supplier].every(i=>Number.isInteger(i)&&i>=0&&i<n)||seen.has(r.buyer)||!within(r.share,0,100)||!within(r.costRatio,.1,3))throw Error('Некорректный маршрут замещения');
   seen.add(r.buyer);const removed=imp[r.buyer]*r.share/100,added=removed*r.costRatio;
   imp[r.buyer]-=removed;A[r.supplier][r.buyer]+=added;
   routes.push({...r,removed,added});
  }
  const demand=m.demand.map(v=>v/1000*(1+p.growth/100));
  const evaluate=(a,q)=>{
   const M=a.map((r,i)=>r.map((v,j)=>(i===j?1:0)-v)),w=P.linear(M,Array(n).fill(1));
   if(w.some(v=>!finite(v)||v<=0))throw Error('Новая технология не продуктивна');
   const output=P.linear(M,demand),domestic=a.map(r=>dot(r,output));
   const residual=Math.max(...output.map((v,i)=>Math.abs(v-domestic[i]-demand[i])));
   if(output.some(v=>!finite(v)||v< -1e-8)||residual>1e-7*Math.max(1,...output))throw Error('Невязка баланса');
   const cost=P.linear(M.map((_,i)=>M.map(r=>r[i])),q.map((v,i)=>v+m.residual[i]));
   if(cost.some(v=>!finite(v)||v<0))throw Error('Некорректный индекс затрат');
   const imports=output.map((v,i)=>v*q[i]),totalImports=sum(imports),capacity=m.output.map(v=>v/1000*(1+p.spare/100));
   const capacityUpper=Math.min(1,...output.map((v,i)=>v>0?capacity[i]/v:1));
   const importUpper=totalImports>0?Math.min(1,p.importLimit/totalImports):1,alpha=Math.min(capacityUpper,importUpper);
   return {output,domestic,imports,cost,capacity,capacityUpper,importUpper,alpha,totalImports,totalOutput:sum(output),finalDemand:sum(demand),feasibleDemand:alpha*sum(demand),basket:sum(demand)>0?100*dot(cost,demand)/sum(demand):null,residual};
  };
  const base=evaluate(m.A,m.imported),changed=evaluate(A,imp);
  const flows=routes.map(r=>({...r,removedAtChangedOutput:r.removed*changed.output[r.buyer],addedAtChangedOutput:r.added*changed.output[r.buyer]}));
  return {base,changed,flows,A,imp,demand,rows:m.names.map((name,i)=>({name,outputBase:base.output[i],outputChanged:changed.output[i],importsBase:base.imports[i],importsChanged:changed.imports[i],capacity:changed.capacity[i],shortfall:Math.max(0,changed.output[i]-changed.capacity[i]),costIndex:100*changed.cost[i]}))};
 }
 return {structure,calculate,allocate,frontier,substitute};
})();
if(typeof module!=='undefined')module.exports=Technology;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('tech-form'))return;
 const fmt=v=>Number.isFinite(v)?v.toLocaleString('ru',{maximumSignificantDigits:7}):'—';
 const table=(host,headers,rows)=>{const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();for(const v of headers){const th=document.createElement('th');th.scope='col';th.textContent=v;h.append(th)}for(const r of rows){const tr=b.insertRow();for(const v of r){const td=tr.insertCell();if(v instanceof Node)td.append(v);else td.textContent=String(v)}}host.replaceChildren(t)};
 const field=(v,min,max,label)=>{const e=document.createElement('input');e.type='number';e.min=min;e.max=max;e.step='any';e.value=v;e.setAttribute('aria-label',label);return e};
 try{
  const m=await load('price-data.json'),n=m.names.length;
  const keys=[['material',0,-20,80,'Экономия отечественных затрат'],['imported',0,-20,80,'Экономия импортных затрат'],['productivity',0,-20,200,'Рост производительности'],['demand',3,0,20,'Целевой прирост спроса'],['hours','',0,1e10,'Часы на млрд выпуска'],['priority',1,0,10,'Вес приоритета']];
  const fields=Object.fromEntries(keys.map(([k,v,lo,hi,label])=>[k,m.names.map(name=>field(v,lo,hi,label+': '+name))]));
  table($('tech-controls'),['Продуктовая группа','Экономия отеч. затрат, %','Экономия имп. затрат, %','Рост производительности, %','Прирост спроса, %','Прямые часы на млрд ₽','Вес спроса'],m.names.map((name,i)=>[name,...keys.map(([k])=>fields[k][i])]));
  const clear=()=>{for(const id of ['tech-summary','tech-detail','tech-alloc','tech-dual','tech-chart','tech-frontier','tech-frontier-chart'])$(id).replaceChildren();$('tech-csv').disabled=true;$('tech-status').textContent='Параметры изменены. Запустите расчёт.'};
  const laborState=()=>{const enabled=$('tech-labor').checked;for(const e of [...fields.hours,$('tech-labor-cap')]){e.disabled=!enabled;e.required=enabled}const select=$('tech-axis');select.querySelector('option[value=laborCap]').disabled=!enabled;if(!enabled&&select.value==='laborCap')select.value='importLimit'};
  laborState();
  $('tech-form').addEventListener('input',()=>{laborState();clear()});$('tech-controls').addEventListener('input',clear);
  $('tech-form').addEventListener('submit',e=>{e.preventDefault();clear();
   try{
    const p=Object.fromEntries(keys.filter(([k])=>k!=='priority').map(([k])=>[k,k==='hours'&&!$('tech-labor').checked?null:fields[k].map(e=>e.valueAsNumber)])),limits={budget:$('tech-budget').valueAsNumber,importLimit:$('tech-import-limit').valueAsNumber,spare:$('tech-spare').valueAsNumber,laborCap:$('tech-labor-cap').valueAsNumber,priority:fields.priority.map(e=>e.valueAsNumber)};
    const r=Technology.calculate(m,p),a=Technology.allocate(m,p,limits,false),b=Technology.allocate(m,p,limits,true),front=Technology.frontier(m,p,limits,$('tech-axis').value);
    const metrics=[['Одинаковый целевой спрос, млрд ₽','demand'],['Требуемый валовой выпуск, млрд ₽','totalOutput'],['Отечественные промежуточные затраты, млрд ₽','totalDomestic'],['Импортные промежуточные затраты, млрд ₽','totalImports'],['Полная потребность в часах','totalLabor'],['Условный индекс затрат (исходный = 100)','basket']];
    table($('tech-summary'),['Показатель','Базовая технология','Изменённая технология','Разница'],metrics.map(([label,k])=>[label,fmt(r.base[k]),fmt(r.changed[k]),fmt(r.base[k]===null||r.changed[k]===null?null:r.changed[k]-r.base[k])]));
    table($('tech-detail'),['Группа','Выпуск до, млрд ₽','Выпуск после, млрд ₽','Импорт до, млрд ₽','Импорт после, млрд ₽','Часы до','Часы после','Индекс затрат после'],m.names.map((name,i)=>[name,...[r.base.output[i],r.changed.output[i],r.base.imports[i],r.changed.imports[i],r.base.labor?.[i],r.changed.labor?.[i],r.structure.costs[i]*100].map(fmt)]));
    table($('tech-alloc'),['Технология','Взвешенная цель','Конечный спрос, млрд ₽','Импорт, млрд ₽','Часы'],[['Базовая',a],['Изменённая',b]].map(([label,x])=>[label,...[x.score,x.totalDemand,x.imports,x.labor].map(fmt)]));
    const shown=b.dual.filter(x=>!x.id.startsWith('demand-'));
    table($('tech-dual'),['Ограничение','Единица','Лимит','Использовано','Остаток','Двойственная оценка за единицу','Шаг проверки','Прирост цели','Верхняя граница прироста'],shown.map(x=>[x.title,x.unit,...[x.limit,x.used,x.slack,x.shadow,x.finiteGain===undefined?null:x.step,x.finiteGain,x.upperGain].map(fmt)]));
    const chart=$('tech-chart'),max=Math.max(1,...[a,b].map(x=>x.score));for(const [label,x] of [['Базовая технология',a],['Изменённая технология',b]]){const d=document.createElement('div'),p=document.createElement('p'),track=document.createElement('div'),fill=document.createElement('div');d.className='dyn-bars';p.textContent=label+' · '+fmt(x.score);track.className='budget-bar-track';fill.className='budget-bar-fill';fill.style.width=(x.score/max*100)+'%';track.append(fill);d.append(p,track);chart.append(d)}
    const axisLabel={importLimit:'Импортный лимит, млрд ₽',budget:'Бюджет конечного спроса, млрд ₽',laborCap:'Лимит трудовых часов'}[front.axis];
    table($('tech-frontier'),[axisLabel,'Цель: база','Цель: новая технология','Конечный спрос: база, млрд ₽','Конечный спрос: новая, млрд ₽','Импорт: база, млрд ₽','Импорт: новая, млрд ₽','Часы: база','Часы: новая'],front.rows.map(x=>[x.limit,x.base,x.changed,x.baseDemand,x.changedDemand,x.baseImport,x.changedImport,x.baseHours,x.changedHours].map(fmt)));
    const plot=$('tech-frontier-chart'),ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 700 275');svg.setAttribute('role','img');svg.setAttribute('aria-label','Компромисс между лимитом и значением цели');
    const shape=(tag,attrs,text)=>{const e=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!==undefined)e.textContent=text;svg.append(e);return e};
    const ymax=Math.max(1,...front.rows.flatMap(x=>[x.base,x.changed])),xmax=front.rows.at(-1).limit,xx=v=>xmax?110+535*v/xmax:377,yy=v=>225-180*v/ymax;
    for(let i=0;i<5;i++){const v=ymax*i/4;shape('line',{x1:110,x2:645,y1:yy(v),y2:yy(v),stroke:'#d4dcdf'});shape('text',{x:100,y:yy(v)+4,'font-size':11,'text-anchor':'end'},fmt(v))}
    for(const x of front.rows)shape('text',{x:xx(x.limit),y:246,'font-size':10,'text-anchor':'middle'},fmt(x.limit));
    for(const [key,color,dash] of [['base','#527fa6','6 4'],['changed','#006c69','none']]){shape('path',{d:front.rows.map((x,i)=>(i?'L':'M')+xx(x.limit)+' '+yy(x[key])).join(' '),stroke:color,'stroke-width':2.5,'stroke-dasharray':dash,fill:'none'});for(const x of front.rows)shape('circle',{cx:xx(x.limit),cy:yy(x[key]),r:3,fill:color})}
    shape('text',{x:377,y:270,'text-anchor':'middle','font-size':12},axisLabel);
    const legend=document.createElement('p');legend.textContent='Пунктир — базовая технология; сплошная — изменённая. Точки — независимо решённые задачи; между ними показана лишь визуальная интерполяция.';plot.append(legend,svg);
    $('tech-status').textContent='Рассчитано '+n+' групп. Проверены балансовые равенства и двойственные оценки. Условный эксперимент, не прогноз.';
    $('tech-csv').disabled=false;$('tech-csv').onclick=()=>csv('technology-scenario.csv',[['Источник',m.source],['База',2021],['Трудовые часы',p.hours?'пользовательские допущения':'не учитываются'],...Object.entries(limits).filter(([k])=>k!=='priority'&&(k!=='laborCap'||p.hours)),['Группа',...keys.map(([k])=>k)],...m.names.map((name,i)=>[name,...keys.map(([k])=>k==='priority'?limits.priority[i]:p[k]?.[i])]),['Показатель','База','Сценарий'],...metrics.map(([label,k])=>[label,r.base[k],r.changed[k]]),['Группа','Выпуск до','Выпуск после','Импорт до','Импорт после','Часы до','Часы после','Индекс затрат','Распределение спроса до','Распределение спроса после'],...m.names.map((name,i)=>[name,r.base.output[i],r.changed.output[i],r.base.imports[i],r.changed.imports[i],r.base.labor?.[i],r.changed.labor?.[i],r.structure.costs[i]*100,a.x[i],b.x[i]]),['Технология','Ограничение','Единица','Лимит','Использовано','Остаток','Двойственная оценка','Шаг проверки','Прирост цели','Верхняя граница прироста'],...[[a,'Базовая'],[b,'Изменённая']].flatMap(([x,label])=>x.dual.map(d=>[label,d.title,d.unit,d.limit,d.used,d.slack,d.shadow,d.finiteGain===undefined?null:d.step,d.finiteGain,d.upperGain])),['Ограничение для компромисса',axisLabel],['Лимит','Цель: база','Цель: новая','Спрос: база','Спрос: новая','Импорт: база','Импорт: новая','Часы: база','Часы: новая'],...front.rows.map(x=>[x.limit,x.base,x.changed,x.baseDemand,x.changedDemand,x.baseImport,x.changedImport,x.baseHours,x.changedHours])]);
   }catch(err){$('tech-status').textContent='Расчёт остановлен: '+err.message}
  });
  $('tech-example').onclick=()=>{fields.material.forEach(e=>e.value=10);fields.imported.forEach(e=>e.value=5);fields.productivity.forEach(e=>e.value=15);clear()};
  $('tech-reset').onclick=()=>{$('tech-form').reset();keys.forEach(([k,v])=>fields[k].forEach(e=>e.value=v));laborState();clear()};clear();
 }catch(err){console.error(err);$('tech-status').textContent='Не удалось загрузить баланс.'}
});

if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id),host=$('tech-form');if(!host)return;
 const section=document.createElement('section');section.id='domestic-substitution';
 const make=(tag,txt,parent=section)=>{const e=document.createElement(tag);e.textContent=txt;parent.append(e);return e;};
 make('h2','Замещение импортных ресурсов отечественными поставками');
 make('p','Для каждой группы-покупателя выберите отечественного поставщика и долю заменяемых прямых импортных затрат. Коэффициент стоимости определяет, сколько рублей отечественных промежуточных затрат приходится на рубль снятого импорта в оценке 2021 года. Решается новая межотраслевая система при одинаковом конечном спросе. Это условная схема, не проверка взаимозаменяемости конкретных товаров.');
 const controls=make('div','');controls.className='project-controls';
 const field=(parent,label,id,v,min,max)=>{const l=make('label',label,parent),e=make('input','',l);e.id=id;e.setAttribute('aria-label',label);e.type='number';e.value=String(v);e.min=String(min);e.max=String(max);e.step='any';return e;};
 const growth=field(controls,'Прирост конечного спроса, %','sub-growth',0,0,20),spare=field(controls,'Резерв выпуска относительно базы, %','sub-spare',10,0,100),cap=field(controls,'Лимит промежуточного импорта, млрд ₽','sub-cap',100000,0,1e7);
 const inputs=make('div','');inputs.className='table-scroll';
 const status=make('p','Проверка данных…');status.id='sub-status';status.setAttribute('role','status');
 const run=make('button','Рассчитать замещение'),exp=make('button','Скачать расчёт CSV');run.type=exp.type='button';run.id='sub-run';exp.id='sub-export';run.disabled=exp.disabled=true;
 const summary=make('div',''),detail=make('div','');summary.id='sub-summary';detail.id='sub-results';summary.className=detail.className='table-scroll';
 make('p','Валовой выпуск не равен ВВП. Рост отечественных промежуточных затрат может увеличить валовой выпуск без роста конечного спроса. Индекс затрат не является ИПЦ. Лимиты мощности и импорта условны; инвестиционная стоимость перехода, труд и логистика не включены.');
 host.closest('section').after(section);
 const fmt=v=>Number.isFinite(v)?v.toLocaleString('ru-RU',{maximumFractionDigits:4}):'—';
 const table=(parent,heads,rows)=>{const t=document.createElement('table'),h=t.createTHead().insertRow(),b=t.createTBody();for(const name of heads){const th=document.createElement('th');th.textContent=name;th.scope='col';h.append(th);}for(const r of rows){const tr=b.insertRow();for(const v of r){const td=tr.insertCell();if(v instanceof Node)td.append(v);else td.textContent=v;}}parent.replaceChildren(t);};
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'price-data.json',root),m=entry.data;
  const routes=m.names.map((name,i)=>{const parent=document.createElement('div'),select=make('select','',parent);select.id='sub-supplier-'+i;select.setAttribute('aria-label','Поставщик для '+name);select.replaceChildren(...m.names.map((n,j)=>new Option(n,String(j))));select.value=String(i);return {select,share:field(parent,'Доля: '+name,'sub-share-'+i,0,0,100),ratio:field(parent,'Стоимость: '+name,'sub-ratio-'+i,1,.1,3)};});
  table(inputs,['Покупатель','Прямой импорт, % выпуска','Отечественный поставщик','Доля замещения, %','Коэффициент стоимости'],m.names.map((name,i)=>[name,fmt(100*m.imported[i]),routes[i].select,routes[i].share,routes[i].ratio]));
  let latest=null;const clear=()=>{latest=null;exp.disabled=true;summary.replaceChildren();detail.replaceChildren();status.textContent='Параметры изменены. Запустите расчёт.';};
  for(const e of [growth,spare,cap,...routes.flatMap(r=>[r.select,r.share,r.ratio])]){e.addEventListener('input',clear);e.addEventListener('change',clear);}
  run.onclick=()=>{clear();try{
   if([growth,spare,cap,...routes.flatMap(r=>[r.share,r.ratio])].some(e=>e.value===''||!e.validity.valid))throw Error('Проверьте параметры');
   const p={growth:growth.valueAsNumber,spare:spare.valueAsNumber,importLimit:cap.valueAsNumber,routes:routes.map((r,i)=>({buyer:i,supplier:Number(r.select.value),share:r.share.valueAsNumber,costRatio:r.ratio.valueAsNumber}))},r=Technology.substitute(m,p);latest={p,r};
   status.textContent='Баланс пересчитан. Изменение промежуточного импорта: '+fmt(r.changed.totalImports-r.base.totalImports)+' млрд ₽ · общая достижимая доля спроса: '+fmt(100*r.changed.alpha)+'%.';
   const metrics=[['Конечный спрос','finalDemand'],['Валовой выпуск','totalOutput'],['Промежуточный импорт','totalImports'],['Достижимый конечный спрос','feasibleDemand'],['Индекс затрат','basket']];
   table(summary,['Показатель','Исходная технология','Замещение','Изменение'],metrics.map(([name,k])=>[name,fmt(r.base[k]),fmt(r.changed[k]),fmt(r.base[k]===null||r.changed[k]===null?null:r.changed[k]-r.base[k])]));
   table(detail,['Группа','Выпуск до','Выпуск после','Импорт до','Импорт после','Лимит выпуска','Разрыв выпуска','Индекс затрат'],r.rows.map(a=>[a.name,...[a.outputBase,a.outputChanged,a.importsBase,a.importsChanged,a.capacity,a.shortfall,a.costIndex].map(fmt)]));exp.disabled=false;
  }catch(e){status.textContent='Расчёт недоступен: '+e.message;}};
  exp.onclick=()=>{if(!latest)return;const {r,p}=latest;csv('domestic-import-substitution.csv',[['Баланс',2021],['Манифест',manifest.data_fingerprint],['SHA-256',entry.sha256],['Прирост спроса, %',p.growth],['Резерв выпуска, %',p.spare],['Лимит импорта, млрд ₽',p.importLimit],['Доля исполнения базы',r.base.alpha],['Доля исполнения сценария',r.changed.alpha],['Покупатель','Поставщик','Доля замещения','Коэффициент стоимости','Снятый импортный коэффициент','Добавленный отечественный коэффициент','Снятый импорт при новом выпуске','Добавленная поставка при новом выпуске'],...r.flows.map(a=>[m.names[a.buyer],m.names[a.supplier],a.share,a.costRatio,a.removed,a.added,a.removedAtChangedOutput,a.addedAtChangedOutput]),['Группа','Выпуск до','Выпуск после','Импорт до','Импорт после','Лимит выпуска','Разрыв','Индекс затрат'],...r.rows.map(a=>[a.name,a.outputBase,a.outputChanged,a.importsBase,a.importsChanged,a.capacity,a.shortfall,a.costIndex])]);};
  EconomicModelEvidence.attach(exp,()=>latest?EconomicModelEvidence.packet('substitution',latest.r,latest.p,{fingerprint:manifest.data_fingerprint,sha256:entry.sha256}):null,status);
  run.disabled=false;run.onclick();
 }catch(e){status.textContent='Проверенные данные недоступны: '+e.message;}
});
