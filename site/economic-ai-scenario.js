/* Explicit scenario command and local deterministic preview. */
const EconomicAIScenario=(function scenarioCore(){
 const fields=[
 ["years","горизонт",1,15,5,1],
 ["growth","рост",-10,20,3,0.1],
 ["productivity","производительность",-10,20,2,0.1],
 ["laborGrowth","занятость",-10,10,0,0.1],
 ["capitalRatio","капитал",0.1,10,3,0.1],
 ["depreciation","выбытие",0,30,5,0.1],
 ["budget","бюджет",0,100,20,0.1]
 ];
 function parse(text){
  if(typeof text!=="string"||text.length>600)throw Error("Некорректная команда");
  const parts=text.trim().replace(/^сценарий\s*:\s*/i,"").split(";").map(s=>s.trim()).filter(Boolean);
  if(!parts.length)throw Error("Введите хотя бы один параметр.");
  const params=Object.fromEntries(fields.map(([k,_label,_min,_max,d])=>[k,d])),seen=new Set();let year=null;
  for(const part of parts){const m=part.match(/^([а-яё]+)\s*=\s*([+-]?\d+(?:[.,]\d+)?)$/i);if(!m)throw Error("Используйте формат: рост=4; горизонт=5.");
   const label=m[1].toLowerCase().replaceAll("ё","е"),v=Number(m[2].replace(",","."));if(seen.has(label))throw Error("Повтор параметра: "+label);seen.add(label);
   if(label==="база"){if(!Number.isInteger(v)||v<1991||v>2100)throw Error("Некорректный базовый год.");year=v;continue}
   const f=fields.find(x=>x[1]===label);if(!f)throw Error("Неизвестный параметр: "+label);
   if(!Number.isFinite(v)||v<f[2]||v>f[3]||Math.abs(v/f[5]-Math.round(v/f[5]))>1e-8)throw Error("Параметр вне допустимых границ: "+label);
   params[f[0]]=v;
  }
  return {params,year,provided:[...seen]};
 }
 function selectBase(bases,year,closedYear){
  const valid=bases.filter(b=>Number.isInteger(b.year)&&b.year<=closedYear).sort((a,b)=>b.year-a.year);
  const base=year===null?valid[0]:valid.find(b=>b.year===year);
  if(!base)throw Error("Нет сопоставимой базы для выбранного закрытого года.");
  return base;
 }
 function summary(rows){
  if(!Array.isArray(rows)||!rows.length)throw Error("Нет результатов");
  const last=rows.at(-1),sum=k=>rows.reduce((s,r)=>s+r[k],0);
  const out={year:last.year,gdp:last.gdp,investment:sum("required"),gap:sum("gap"),laborGap:last.laborGap};
  if(Object.values(out).some(x=>!Number.isFinite(x)))throw Error("Некорректный результат");
  return out;
 }
 function path(year,params){
  return "scenario.html?repro-base="+year+fields.map(([k])=>"&repro-"+k+"="+encodeURIComponent(params[k])).join("")+"#reproduction-plan";
 }
 function compare(base,a,b,calculate,summarize){
 if(a.year!==null&&a.year!==base.year||b.year!==null&&b.year!==base.year)throw Error("Для сравнения требуется одинаковый базовый год.");
 if(a.params.years!==b.params.years)throw Error("Для сравнения требуется одинаковый горизонт.");
 const left=summarize(calculate(base,a.params)),right=summarize(calculate(base,b.params));
 const delta=Object.fromEntries(["gdp","investment","gap","laborGap"].map(k=>[k,right[k]-left[k]]));
 if(Object.values(delta).some(v=>!Number.isFinite(v)))throw Error("Некорректная разность");
 return {left,right,delta};
}
 // A local, reproducible scenario planner, independent of the cloud model.
 function developmentRequest(input){
  if(typeof input!=="string"||input.length>240)throw Error("Введите короткий запрос о развитии России.");
  const q=input.trim().toLowerCase().replace(/ё/g,"е").replace(/\s+/gu," ").replace(/[.!?]$/u,"");
  const m=q.match(/^(?:(?:разработай|составь|построй|рассчитай|создай|покажи) )?(?:(?:сценари[ий]|план|варианты) )?(?:экономического )?развития россии (?:до (20\d{2})(?: года| г)?|на (\d{1,2}) (?:лет|год|года))(?: с ростом ввп ([+-]?\d{1,2}(?:[.,]\d)?)\s*%(?: в год)?)?$/u);
  if(!m)throw Error("Поддерживается запрос о горизонте развития России и, необязательно, целевом росте ВВП. Например: Сценарии развития России до 2035 года с ростом ВВП 4%. Другие цели пока не рассчитываются.");
  const years=m[2]?Number(m[2]):null,target=m[3]?Number(m[3].replace(",",".")):null;
  if(years!==null&&(years<1||years>15)||target!==null&&(target< -10||target>20))throw Error("Горизонт 1–15 лет, целевой рост от −10 до 20%.");
  return {endYear:m[1]?Number(m[1]):null,years,target};
 }
 function quantile(values,p){
  const sorted=[...values].sort((a,b)=>a-b),i=(sorted.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);
  return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);
 }
 function developmentPlan(bases,request,closedYear,calculate){
  const base=selectBase(bases,null,closedYear),years=request.endYear===null?request.years:request.endYear-base.year;
  if(!Number.isInteger(years)||years<1||years>15)throw Error("Для доступной базы "+base.year+" допустим горизонт от 1 до 15 лет.");
  const history=bases.filter(b=>b.year>=base.year-10&&b.year<=base.year).sort((a,b)=>a.year-b.year),changes=[];
  for(let i=1;i<history.length;i++){
   const a=history[i-1],b=history[i];
   if(b.year!==a.year+1||![a.gdp,b.gdp,a.employment,b.employment].every(v=>Number.isFinite(v)&&v>0))continue;
   changes.push({from:a.year,to:b.year,growth:100*(b.gdp/a.gdp-1),laborGrowth:100*(b.employment/a.employment-1),productivity:100*((b.gdp/b.employment)/(a.gdp/a.employment)-1)});
  }
  if(changes.length<3)throw Error("Недостаточно сопоставимых годовых наблюдений для исторической калибровки (минимум 3).");
  const rounded=x=>Math.round(x*10)/10;
  const estimate=(k,p)=>rounded(quantile(changes.map(r=>r[k]),p));
  const common={years,productivity:estimate("productivity",.5),laborGrowth:estimate("laborGrowth",.5),capitalRatio:3,depreciation:5,budget:20};
  const definitions=[["lower","Сдержанный",estimate("growth",.25)],["central","Базовый",estimate("growth",.5)],["upper","Ускоренный",estimate("growth",.75)]];
  if(request.target!==null)definitions.push(["target","Целевой",request.target]);
  const variants=definitions.map(([id,title,growth])=>{
   const params={...common,growth};
   for(const [k,label,lo,hi] of fields)if(!Number.isFinite(params[k])||params[k]<lo||params[k]>hi)throw Error("Историческая оценка вне границ модели: "+label);
   const rows=calculate(base,params);
   if(rows.length!==years||rows.at(-1).year!==base.year+years)throw Error("Несогласованный горизонт расчёта.");
   return {id,title,params,rows,summary:summary(rows)};
  });
  return {base,years,changes,variants,assumptions:{capitalRatio:3,depreciation:5,budget:20},note:"Исторические квантили роста задают условные траектории, не вероятности и не прогноз. Производительность и занятость — исторические медианы. Капитал/ВВП, выбытие и инвестиционный бюджет — условные параметры."};
 }
 // Separate IO stress exercise: GDP growth is not an IO demand forecast.
 function developmentSectorStress(matrix,plan,calculate){
  if(!Array.isArray(matrix?.names)||!matrix.names.length||!Array.isArray(plan?.variants)||!Number.isInteger(plan.years))throw Error("Недоступен межотраслевой баланс");
  const assumptions={spare:5,investment:1000,capitalRatio:3,depreciation:5,importLimit:500,allocation:"maximin"};
  const variants=plan.variants.map(v=>{
   const rate=v.params.growth;
   if(!Number.isFinite(rate)||rate<0||rate>20)return {id:v.id,title:v.title,state:"unsupported",reason:"Модель дополнительных мощностей поддерживает только неотрицательный рост спроса."};
   const params={...assumptions,years:plan.years,growth:matrix.names.map(()=>rate)};
   try{
    const rows=calculate(matrix,params),last=rows.at(-1);
    if(rows.length!==plan.years||![last?.alpha,last?.actualDemand,last?.demand,last?.actualImport].every(Number.isFinite)||last.alpha<0||last.alpha>1||!Array.isArray(last.groups))throw Error("Invalid sector result");
    const bottlenecks=last.groups.filter(g=>g.binding).map(g=>g.name);
    const totalInvestment=rows.slice(0,-1).reduce((a,r)=>a+r.investment,0);
    if(!Number.isFinite(totalInvestment))throw Error("Invalid investment");
    return {id:v.id,title:v.title,state:"calculated",params,rows,summary:{fraction:last.alpha,demand:last.demand,actualDemand:last.actualDemand,imports:last.actualImport,totalInvestment,bottlenecks}};
   }catch{return {id:v.id,title:v.title,state:"unavailable",reason:"Не удалось проверить результат межотраслевой модели."};}
  });
  return {assumptions,variants,note:"Отдельный стресс-тест на балансе отечественной продукции 2021 года: численно одинаковый темп задан всем группам конечного спроса. Это допущение, не перевод роста ВВП в спрос. Лимиты условные; дополнительный спрос и инвестиции выражены в млрд руб. базы модели. Трудовое ограничение здесь не включено. Результаты не суммируются с макросценарием."};
 }
 // Product-level calibration is separate from the 19-group IO matrix.
 function developmentCapacity(data,plan,closedYear){
  if(!Array.isArray(data?.capacity)||!Number.isInteger(closedYear)||!Array.isArray(plan?.variants)||!Number.isInteger(plan.years))throw Error("Некорректная база мощностей");
  const years=data.capacity.map(r=>r.year).filter(y=>Number.isInteger(y)&&y<=closedYear);
  if(!years.length)throw Error("Нет закрытых лет");
  const year=Math.max(...years),groups=new Map();
  for(const r of data.capacity.filter(r=>r.year===year&&typeof r.code==="string"&&r.code.trim())){
   const list=groups.get(r.code)||[];list.push(r);groups.set(r.code,list);
  }
  const products=[],excluded=[];
  for(const [code,rows] of groups){
   const r=rows[0],u=r.utilization_pct;
   if(rows.length!==1||!Number.isFinite(u)||u<=0||u>100||typeof r.title!=="string"||!r.title.trim()||typeof r.source!=="string"||!r.source.trim()||typeof r.coverage!=="string"||!r.coverage.trim()){
    excluded.push({code,reason:rows.length!==1?"ambiguous":"incomplete"});continue;
   }
   const headroom=100*(100/u-1);
   const scenarios=plan.variants.map(v=>{
    const change=100*((1+v.params.growth/100)**plan.years-1);
    if(!Number.isFinite(change))throw Error("Некорректный темп");
    return {id:v.id,change,capacityGap:Math.max(0,change-headroom),capacityBinding:change>headroom+1e-8};
   });
   products.push({code,title:r.title,group:r.group,year,utilization:u,headroom,source:r.source,coverage:r.coverage,scenarios});
  }
  return {year,products:products.sort((a,b)=>a.headroom-b.headroom||a.code.localeCompare(b.code)),excluded,note:"Расчёт только для отдельных видов продукции: неизменная установленная мощность, предельная загрузка 100%, условный прирост выпуска равен накопленному темпу сценария. Это арифметический верхний предел, не прогноз спроса, доступная мощность или оценка всего предприятия. Данные не переносятся на группы МРБ без сопоставления."};
 }
 // Regional allocation uses only comparable regional and national shipment observations.
 function developmentRegional(data,plan,closedYear,atlas,sample,territorial){
  if(!Array.isArray(data?.groups)||!Array.isArray(data?.rows)||!Array.isArray(plan?.variants)||!Number.isInteger(plan.years)||!Number.isInteger(closedYear))throw Error("Некорректный региональный набор");
  const groups=[],cap=10;
  for(const g of data.groups.filter(g=>["total","mining_total","energy_total"].includes(g.id))){
   const years=[...new Set(data.rows.filter(r=>r.group===g.id&&Number.isInteger(r.year)&&r.year<=closedYear).map(r=>r.year))].sort((a,b)=>b-a);
   if(!years.length){groups.push({id:g.id,title:g.title||g.id,state:"unavailable",reason:"Нет закрытого года."});continue;}
   const year=years[0];
   try{
    const prepared=territorial.prepare(data,g.id,year,atlas,sample);
    const eligible=prepared.rows.filter(r=>r.eligible);
    if(!eligible.length||!Number.isFinite(prepared.national)||prepared.national<=0||!Number.isFinite(prepared.coverage))throw Error("Нет сопоставимой базы");
    const rows=eligible.map(r=>({key:r.key,base:r.value,cap,weight:1})),by=new Map(eligible.map(r=>[r.key,r]));
    const variants=plan.variants.map(v=>{
     const change=100*((1+v.params.growth/100)**plan.years-1);
     if(!Number.isFinite(change)||change<0)return {id:v.id,title:v.title,state:"unsupported",reason:"Модель распределяет только неотрицательный прирост отгрузок."};
     const result=territorial.allocate(rows,prepared.national*change/100);
     return {id:v.id,title:v.title,state:"calculated",change,target:result.target,achieved:result.achieved,shortfall:result.shortfall,feasible:result.feasible,regions:result.rows.map(r=>({...r,region:by.get(r.key).region,edition:by.get(r.key).edition,version:by.get(r.key).version,sourceRow:by.get(r.key).row}))};
    });
    groups.push({id:g.id,title:g.title||g.id,state:"calculated",year,national:prepared.national,total:prepared.total,coverage:prepared.coverage,regions:eligible.length,excluded:prepared.excluded,ambiguous:prepared.ambiguous,variants});
   }catch{groups.push({id:g.id,title:g.title||g.id,year,state:"unavailable",reason:"Нет проверенной сопоставимой региональной и национальной базы."});}
  }
  return {cap,groups,note:"Самостоятельный условный расчёт по номинальным отгрузкам выбранного базового года (млн руб.). Накопленный темп ВВП используется только как численно равное допущение о приросте отгрузок, а не как прогноз. Условный предел каждого региона — 10% за весь горизонт; это не наблюдаемая мощность. Варианты распределяют цель от национальной базы только среди непересекающихся сопоставимых регионов; непокрытая часть не экстраполируется. Разделы не суммируются с ВВП и МРБ."};
 }
 // Selected-region transport experiment. Nominal shipment values are proxies, not tonnage.
 function developmentRegionalLogistics(regional,solve,p){
  const unavailable=reason=>({state:"unavailable",reason,transportNetworkEstablished:false,jointFeasibility:"not_established"});
  if(regional?.state!=="calculated"||typeof solve!=="function"||!Array.isArray(regional.datasets))return unavailable("Нет сопоставимой территориальной базы.");
  const valid=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((s,x)=>s+x,0),dot=(a,b)=>sum(a.map((x,i)=>x*b[i])),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(!p||typeof p.group!=="string"||typeof p.disrupted!=="string"||![p.growth,p.cap,p.cut,p.route].every(x=>valid(x)&&x<=100))throw Error("Некорректные территориальные предпосылки.");
  const matches=regional.datasets.flatMap(d=>(d.groups||[]).filter(g=>g.id===p.group&&g.state==="calculated").map(g=>({g,d})));
  if(matches.length!==1)return unavailable("Нет однозначной группы отгрузок.");
  const {g,d}=matches[0],v=g.variants.find(x=>x.id==="target"&&x.state==="calculated")||g.variants.find(x=>x.id==="central"&&x.state==="calculated")||g.variants.find(x=>x.state==="calculated");
  if(!v?.regions?.length||!valid(g.national)||g.national===0||!valid(g.total)||new Set(v.regions.map(r=>r.key)).size!==v.regions.length||v.regions.some(r=>typeof r.key!=="string"||typeof r.region!=="string"||!valid(r.base)||r.base===0)||!close(sum(v.regions.map(r=>r.base)),g.total))return unavailable("Нет сверенной выборки регионов.");
  const regions=[...v.regions].sort((a,b)=>b.base-a.base||a.key.localeCompare(b.key)).slice(0,6),n=regions.length;
  if(!regions.some(r=>r.key===p.disrupted))throw Error("Нарушенный регион не входит в выборку.");
  const target=regions.map(r=>r.base*p.growth/100),capacity=regions.map(r=>r.base*p.cap/100),totalTarget=sum(target),scale=Math.max(1,totalTarget,sum(capacity));
  function evaluate(id,caps,routeShare){
   const local=target.map((x,i)=>Math.min(x,caps[i])),surplus=caps.map((x,i)=>Math.max(0,x-local[i])),deficit=target.map((x,i)=>Math.max(0,x-local[i]));
   const pairs=[];
   for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(i!==j&&surplus[i]>0&&deficit[j]>0&&routeShare>0)pairs.push({i,j,limit:target[j]*routeShare/100});
   let flows=[],gap=0;
   if(pairs.length){
    const A=[],b=[],add=(a,z)=>{A.push(a);b.push(z/scale);};
    for(let i=0;i<n;i++)add(pairs.map(x=>x.i===i?1:0),surplus[i]);
    for(let j=0;j<n;j++)add(pairs.map(x=>x.j===j?1:0),deficit[j]);
    pairs.forEach((x,k)=>add(pairs.map((_,j)=>j===k?1:0),x.limit));
    const c=pairs.map(()=>1),r=solve(A,b,c,{fast:true});
    if(r?.x?.length!==pairs.length||!r.x.every(valid)||r.dual?.length!==b.length||r.dual.some(x=>!Number.isFinite(x)||x< -1e-7)||![r.objective,r.dualObjective,r.gap].every(Number.isFinite)||!close(r.objective,sum(r.x))||!close(r.dualObjective,dot(r.dual,b))||!close(r.objective,r.dualObjective)||A.some((a,i)=>dot(a,r.x)>b[i]+1e-7)||c.some((x,j)=>sum(A.map((a,i)=>a[j]*r.dual[i]))<x-1e-7))throw Error("Не подтверждён транспортный оптимум.");
    gap=r.gap*scale;flows=pairs.map((x,k)=>({...x,amount:r.x[k]*scale})).filter(x=>x.amount>0);
   }
   const rows=regions.map((r,i)=>{
    const sent=sum(flows.filter(x=>x.i===i).map(x=>x.amount)),received=sum(flows.filter(x=>x.j===i).map(x=>x.amount)),production=local[i]+sent,delivered=local[i]+received;
    if(production>caps[i]+1e-6*Math.max(1,caps[i])||delivered>target[i]+1e-6*Math.max(1,target[i]))throw Error("Нарушен территориальный баланс.");
    return {key:r.key,region:r.region,base:r.base,target:target[i],capacity:caps[i],local:local[i],sent,received,production,delivered,unmet:Math.max(0,target[i]-delivered)};
   });
   const transferred=sum(flows.map(x=>x.amount)),delivered=sum(rows.map(x=>x.delivered));
   if(flows.some(x=>x.amount>x.limit+1e-6*Math.max(1,x.limit))||!close(sum(rows.map(x=>x.sent)),transferred)||!close(sum(rows.map(x=>x.received)),transferred)||!close(sum(rows.map(x=>x.production)),delivered)||!close(delivered+sum(rows.map(x=>x.unmet)),totalTarget))throw Error("Невязка перевозок.");
   return {id,delivered,unmet:Math.max(0,totalTarget-delivered),transferred,dualGap:gap,rows,flows:flows.map(x=>({from:regions[x.i].key,to:regions[x.j].key,amount:x.amount,limit:x.limit}))};
  }
  const stressed=capacity.map((x,i)=>regions[i].key===p.disrupted?x*(1-p.cut/100):x),base=evaluate("base",capacity,p.route),local=evaluate("shock_local",stressed,0),network=evaluate("shock_network",stressed,p.route);
  if(network.delivered+1e-6*Math.max(1,totalTarget)<local.delivered||network.delivered>base.delivered+1e-6*Math.max(1,totalTarget))throw Error("Невязка вариантов.");
  const sampleBase=sum(regions.map(r=>r.base));
  return {state:"calculated",group:g.id,title:g.title,year:g.year,source:d.source,assumptions:{...p},sampleBase,nationalBase:g.national,sampleCoverage:sampleBase/g.national,totalTarget,base,local,network,recovered:Math.max(0,network.delivered-local.delivered),transportNetworkEstablished:false,jointFeasibility:"not_established",note:"До шести крупнейших сопоставимых регионов выбранной группы по отгрузкам. Отдельный условный эксперимент: прирост потребности и мощности — проценты от номинальных отгрузок одного базового года. Сначала обеспечивается местная потребность, затем избыток распределяется между дефицитными регионами с ограничением каждого направленного потока в процентах от потребности получателя. Максимум доставленной стоимости при фиксированном местном приоритете; не глобальный оптимум при иных правилах. Не наблюдаемый межрегиональный спрос, грузопоток, расстояние, тариф или договор поставки. Внешние регионы не участвуют; результаты не экстраполируются на РФ и не складываются с балансом 2021 г."};
 }
 // Allocate incremental shipments across the verified regional sample.
 function developmentRegionalResilience(regional,p,allocate){
  const unavailable=reason=>({state:"unavailable",reason,capacityVerified:false,jointFeasibility:"not_established"});
  if(regional?.state!=="calculated"||!Array.isArray(regional.datasets)||typeof allocate!=="function")return unavailable("Нет сопоставимой территориальной базы.");
  const valid=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((s,x)=>s+x,0),close=(a,b)=>Math.abs(a-b)<=1e-7*Math.max(1,Math.abs(a),Math.abs(b));
  if(!p||typeof p.group!=="string"||![p.growth,p.cap,p.cut].every(x=>valid(x)&&x<=100))throw Error("Некорректные параметры размещения.");
  const matches=regional.datasets.flatMap(d=>(d.groups||[]).filter(g=>g.id===p.group&&g.state==="calculated").map(g=>({g,d})));
  if(matches.length!==1)return unavailable("Нет однозначной группы.");
  const {g,d}=matches[0],v=g.variants.find(x=>x.id==="target"&&x.state==="calculated")||g.variants.find(x=>x.id==="central"&&x.state==="calculated")||g.variants.find(x=>x.state==="calculated");
  const regions=v?.regions;
  if(!Array.isArray(regions)||!regions.length||regions.length>100||!valid(g.national)||g.national===0||!valid(g.total)||new Set(regions.map(r=>r.key)).size!==regions.length||regions.some(r=>typeof r.key!=="string"||typeof r.region!=="string"||!valid(r.base)||r.base===0)||!close(sum(regions.map(r=>r.base)),g.total))return unavailable("Нет сверенного регионального среза.");
  const maxBase=Math.max(...regions.map(r=>r.base)),target=g.national*p.growth/100,caps=regions.map(r=>r.base*p.cap/100),totalCap=sum(caps),achieved=Math.min(target,totalCap);
  const traditional=allocate(regions.map(r=>({key:r.key,base:r.base,cap:p.cap,weight:10*r.base/maxBase})),target);
  if(!close(traditional.achieved,achieved)||traditional.rows?.length!==regions.length||traditional.rows.some((r,i)=>r.key!==regions[i].key))throw Error("Не воспроизведены исходные варианты.");
  // Minimize the largest absolute regional increment at a fixed total.
  // For a candidate peak M the attainable total is sum(min(cap_i,M)).
  let lo=0,hi=Math.max(...caps);
  if(achieved===0)hi=0;else for(let i=0;i<64;i++){const m=(lo+hi)/2;if(sum(caps.map(x=>Math.min(x,m)))<achieved)lo=m;else hi=m;}
  const distributed=caps.map(x=>Math.min(x,hi));
  if(!close(sum(distributed),achieved)||!close(lo,hi)||sum(caps.map(x=>Math.min(x,lo)))>achieved+1e-7*Math.max(1,achieved))throw Error("Не подтверждён минимум максимального прироста.");
  function describe(id,values){
   if(values.length!==regions.length||values.some((x,i)=>!valid(x)||x>caps[i]+1e-7*Math.max(1,caps[i]))||!close(sum(values),achieved))throw Error("Нарушен баланс размещения.");
   const peak=Math.max(...values),loss=peak*p.cut/100;
   return {id,peak,peakShare:achieved?peak/achieved:null,concentration:achieved?sum(values.map(x=>(x/achieved)**2)):null,worstLoss:loss,worstRemaining:Math.max(0,achieved-loss),active:values.filter(x=>x>1e-9).length,rows:regions.map((r,i)=>({key:r.key,region:r.region,base:r.base,nationalShare:r.base/g.national,sampleShare:r.base/g.total,limit:caps[i],increment:values[i],growth:100*values[i]/r.base,lossIfDisrupted:values[i]*p.cut/100}))};
  }
  const balanced=describe("balanced",traditional.rows.map(r=>r.balanced)),concentrated=describe("base_priority",traditional.rows.map(r=>r.priority)),resilient=describe("resilient",distributed);
  if(resilient.peak>Math.min(balanced.peak,concentrated.peak)+1e-7*Math.max(1,achieved))throw Error("Не подтверждено снижение максимального риска.");
  return {state:"calculated",group:g.id,title:g.title,year:g.year,source:d.source,assumptions:{...p},national:g.national,sampleBase:g.total,coverage:g.total/g.national,target,achieved,shortfall:Math.max(0,target-achieved),totalCap,balanced,concentrated,resilient,peakLowerBound:lo,capacityVerified:false,jointFeasibility:"not_established",note:"Все сопоставимые регионы выбранной группы. Наблюдаемая специализация здесь представлена только долей региона в отгрузках данной группы, не коэффициентом локализации. Цель — условный прирост от национальной базы, лимиты — проценты от отгрузок каждого региона. Три распределения одного достижимого объёма: равномерный относительный рост; приоритет крупнейшей базы; минимум наибольшего абсолютного прироста региона. Последний максимизирует оставшийся прирост при одинаковой доле потери новых объёмов в одном неизвестном регионе. Не моделирует потери существующих мощностей, стоимость строительства, транспорт, технологическую пригодность или коррелированные шоки. Не подтверждённый инвестиционный план."};
 }
 // Fiscal sensitivity is based on nominal documentary federal budget totals.
 function developmentFiscal(data,plan,closedYear){
  if(data?.unit!=="млрд руб."||data.scope!=="Федеральный бюджет РФ"||!Array.isArray(data.rows)||!Number.isInteger(closedYear)||!Number.isInteger(plan.years)||plan.years<1||plan.years>15||!Array.isArray(plan.variants))throw Error("Нет сопоставимого федерального бюджета.");
  const years=data.rows.map(r=>r.year).filter(y=>Number.isInteger(y)&&y<=closedYear);
  if(!years.length)throw Error("Нет закрытого года бюджета.");
  const year=Math.max(...years),same=data.rows.filter(r=>r.year===year);
  if(same.length!==1)throw Error("Неоднозначная бюджетная база.");
  const base=same[0],{revenue,expenditure,balance}=base.values||{};
  if(![revenue,expenditure,balance].every(Number.isFinite)||revenue<=0||expenditure<=0||Math.abs(revenue-expenditure-balance)>1e-8*Math.max(1,expenditure)||typeof base.source!=="string"||!base.source)throw Error("Невязка бюджетной базы.");
  const assumptions={revenueGrowth:0,nominalExpenseGrowth:"same numerical rate as macro scenario; independent assumption",currency:"млрд руб. в ценах базового года (условно без изменения цен)"};
  const variants=plan.variants.map(v=>{
   const growth=v.params.growth;
   if(!Number.isFinite(growth)||growth< -10||growth>20)throw Error("Некорректный темп.");
   const rows=Array.from({length:plan.years},(_,i)=>{
    const expense=expenditure*(1+growth/100)**(i+1),balance=revenue-expense;
    return {period:i+1,year:year+i+1,revenue,expenditure:expense,balance,deficit:Math.max(0,-balance),expenseChange:expense-expenditure,requiredRevenueGrowth:100*((expense/revenue)**(1/(i+1))-1)};
   });
   const last=rows.at(-1),cumulativeDeficit=rows.reduce((sum,r)=>sum+r.deficit,0);
   if(!Number.isFinite(cumulativeDeficit)||rows.some(r=>Object.values(r).some(x=>!Number.isFinite(x))))throw Error("Некорректный бюджетный результат.");
   return {id:v.id,title:v.title,growth,rows,last,cumulativeDeficit};
  });
  return {year,base:{revenue,expenditure,balance,source:base.source,lawNumber:base.law_number},assumptions,variants,note:"Отдельный стресс-тест федерального бюджета: доходы фиксированы, расходы изменяются с численно равным сценарию темпом, цены условно неизменны. Это не прогноз доходов, не план финансирования инвестиций и не бюджетный закон. База — документальный итог в текущих рублях исходного года; результаты нельзя складывать с ВВП в долларах или региональными отгрузками. Накопленный дефицит не равен изменению госдолга."};
 }
 // Actual bank disclosure statistics. Never infer lending capacity from profits.
 function developmentBankEvidence(entry){
  const d=entry?.data,unavailable=reason=>({state:"unavailable",reason,financingEstablished:false});
  if(!d||!/^[a-f0-9]{64}$/.test(entry.sha256||"")||d.schema!==1||!Array.isArray(d.rows)||!Array.isArray(d.cohort))return unavailable("Нет проверенного набора банковской отчётности.");
  const period=/^(\d{4})-Q([1-4])$/.exec(d.period),prior=/^(\d{4})-Q([1-4])$/.exec(d.prior_period),reg=x=>typeof x==="string"&&/^\d{1,6}$/.test(x),money=x=>x===null||typeof x==="string"&&/^-?\d{1,18}$/.test(x);
  if(!period||!prior||Number(period[1])!==Number(prior[1])+1||period[2]!==prior[2]||d.rows.length>5000||d.cohort.length>5000||!d.cohort.every(reg)||new Set(d.cohort).size!==d.cohort.length||new Set(d.rows.map(r=>r.registration_number)).size!==d.rows.length)throw Error("Несопоставимые периоды или охват банков.");
  const metrics=["profit","interest_income","interest_expense","net_interest"],cohort=new Set(d.cohort),rows=d.rows.filter(r=>cohort.has(r.registration_number));
  for(const r of d.rows){
   if(!reg(r.registration_number)||!/^[a-f0-9]{64}$/.test(r.sha256||"")||typeof r.source!=="string"||!r.source.startsWith("https://www.cbr.ru/banking_sector/credit/coinfo/f807/")||!r.source.endsWith("&regnum="+r.registration_number)||!metrics.every(k=>money(r.current?.[k])&&money(r.prior?.[k]))||r.current.profit===null)throw Error("Непроверяемая банковская строка.");
   for(const values of [r.current,r.prior])if(["interest_income","interest_expense","net_interest"].every(k=>values[k]!==null)&&BigInt(values.interest_income)-BigInt(values.interest_expense)!==BigInt(values.net_interest))throw Error("Невязка процентных доходов.");
  }
  const totals=metrics.map(key=>{
   const paired=rows.filter(r=>r.current[key]!==null&&r.prior[key]!==null),current=paired.reduce((s,r)=>s+BigInt(r.current[key]),0n),previous=paired.reduce((s,r)=>s+BigInt(r.prior[key]),0n);
   return {key,paired:paired.length,current:paired.length?current.toString():null,previous:paired.length?previous.toString():null,delta:paired.length?(current-previous).toString():null};
  });
  return {state:rows.length?"calculated":"unavailable",source:{name:"bank-profit.json",sha256:entry.sha256},period:d.period,priorPeriod:d.prior_period,cohort:d.cohort.length,matched:rows.length,totalReported:d.rows.length,lossMaking:rows.filter(r=>BigInt(r.current.profit)<0n).length,totals,unit:"тыс. руб. в текущих ценах",financingEstablished:false,note:"Форма ЦБ 0409807: отдельные кредитные организации, только совпавшие наблюдения заданной когорты. Для каждого показателя обе суммы рассчитаны по одной парной выборке; разные показатели могут иметь разный охват. Не вся банковская система, не объём свободной ликвидности или доступного кредита. Текущие рубли отчётных кварталов не складываются с инвестиционным балансом 2021 года."};
 }
 // Fast independent model checks for the chat; never equate demand with GDP.
 function developmentQuickChecks(plan,closedYear,sectorEntry,budgetEntry,calculate){
  const valid=entry=>entry&&/^[a-f0-9]{64}$/.test(entry.sha256||"")&&entry.data&&typeof entry.data==="object";
  const out={sector:{state:"unavailable"},fiscal:{state:"unavailable"}};
  if(valid(sectorEntry)&&typeof calculate==="function"){
   try{
    const r=developmentSectorStress(sectorEntry.data,plan,calculate);
    out.sector={state:r.variants.some(v=>v.state==="calculated")?"calculated":"unavailable",source:{name:"sectors.json",sha256:sectorEntry.sha256},...r};
   }catch{}
  }
  if(valid(budgetEntry)){
   try{out.fiscal={state:"calculated",source:{name:"federal-budget.json",sha256:budgetEntry.sha256},...developmentFiscal(budgetEntry.data,plan,closedYear)};}catch{}
  }
  return out;
 }
 // Independent coverage checks. No inferred supplier links, no cross-unit aggregation.
 function developmentCoverageChecks(plan,closedYear,entries,tools={}){
  const out={capacity:{state:"unavailable"},regional:{state:"unavailable",datasets:[]},enterprises:{state:"unavailable"}};
  const valid=e=>e&&typeof e.sha256==="string"&&/^[a-f0-9]{64}$/.test(e.sha256)&&e.data&&typeof e.data==="object";
  const run=(name,fn)=>{const e=entries?.[name];if(!valid(e))return {state:"unavailable",source:{name}};try{return {source:{name,sha256:e.sha256},...fn(e.data)};}catch{return {state:"unavailable",source:{name}};}};
  out.capacity=run("capital-data.json",data=>{const r=developmentCapacity(data,plan,closedYear);return {state:r.products.length?"calculated":"unavailable",...r};});
  out.enterprises=run("economic-ai-physical.json",data=>{const r=developmentEnterprises(data,plan,closedYear);return {state:r.rows.length?"calculated":"unavailable",...r};});
  for(const name of ["regional-manufacturing.json","regional-mining-energy.json"]){
   const d=run(name,data=>{const r=developmentRegional(data,plan,closedYear,tools.atlas,tools.sample,tools.territorial);return {state:r.groups.some(g=>g.state==="calculated"&&g.variants.some(v=>v.state==="calculated"))?"calculated":"unavailable",...r};});
   out.regional.datasets.push(d);if(d.state==="calculated")out.regional.state="calculated";
  }
  return out;
 }
 function developmentProgrammes(data,fiscal){
  if(!Array.isArray(data?.rows)||!Number.isInteger(fiscal?.year)||!Number.isFinite(fiscal?.base?.expenditure)||!Array.isArray(fiscal?.variants))throw Error("Нет сопоставимых данных госпрограмм.");
  const rows=data.rows.filter(r=>r.scope==="Отдельная госпрограмма, федеральный бюджет"&&r.year===fiscal.year&&r.unit==="млн руб."),counts=new Map();
  for(const r of rows)counts.set(r.id,(counts.get(r.id)||0)+1);
  const programmes=[],excluded=[];
  for(const r of rows){
   if(typeof r.id!=="string"||counts.get(r.id)!==1||typeof r.title!=="string"||!r.title||!Number.isFinite(r.actual)||r.actual<0||!Number.isFinite(r.appropriation)||r.appropriation<=0||typeof r.actual_source!=="string"||!r.actual_source){excluded.push(r.id??null);continue;}
   const actual=r.actual/1000,appropriation=r.appropriation/1000,share=actual/fiscal.base.expenditure;
   if(share>1){excluded.push(r.id);continue;}
   programmes.push({id:r.id,title:r.title,actual,appropriation,execution:100*actual/appropriation,share,source:r.actual_source,variants:fiscal.variants.map(v=>({id:v.id,terminal:v.last.expenditure*share}))});
  }
  return {year:fiscal.year,programmes,excluded,note:"Только документированные отдельные госпрограммы федерального бюджета в совпадающем году. Условные суммы последнего периода сохраняют долю фактических расходов каждой программы. Это не утверждённые ассигнования, оценка эффективности или полный перечень. Ведомственные расходы, проекты внутри программ и общие итоги не прибавляются."};
 }
 // Separate company physical series; no supplier links inferred from common products.
 function developmentEnterprises(data,plan,closedYear){
  if(data?.schema!==1||!Array.isArray(data.rows)||!Number.isInteger(closedYear)||!Number.isInteger(plan?.years)||plan.years<1||plan.years>15||!Array.isArray(plan.variants))throw Error("Нет проверенного корпоративного набора.");
  const counts=new Map();
  for(const r of data.rows)counts.set(r.id,(counts.get(r.id)||0)+1);
  const rows=[],excluded=[];
  for(const r of data.rows){
   if(r.origin==="external_compilation")continue;
   if(typeof r.id!=="string"||!r.id||counts.get(r.id)!==1||r.verification!=="document_rechecked"||!Number.isInteger(r.year)||r.year>closedYear||!Number.isFinite(r.value)||r.value<0||typeof r.title!=="string"||!r.title||typeof r.unit!=="string"||!r.unit||typeof r.scope!=="string"||!r.scope||typeof r.source!=="string"||!/^https:\/\//.test(r.source)||typeof r.checked!=="string"||!Number.isFinite(Date.parse(r.checked))){excluded.push({id:r.id??null,reason:"missing_or_unverified"});continue;}
   const scenarios=plan.variants.map(v=>{
    const growth=v.params.growth;
    if(!Number.isFinite(growth)||growth< -10||growth>20)throw Error("Некорректный темп.");
    const periods=Array.from({length:plan.years},(_,i)=>({year:r.year+i+1,value:r.value*(1+growth/100)**(i+1)}));
    if(periods.some(p=>!Number.isFinite(p.value)))throw Error("Некорректный результат.");
    return {id:v.id,title:v.title,periods,terminal:periods.at(-1).value};
   });
   rows.push({id:r.id,title:r.title,scope:r.scope,unit:r.unit,year:r.year,base:r.value,source:r.source,reference:r.reference??null,checked:r.checked,newerUnverified:!!r.newer_unverified,limit:r.limit??null,scenarios});
  }
  return {rows,excluded,note:"Отдельные показатели корпоративного раскрытия, сверенные с документами, не независимый аудит. Для каждого показателя условно применяется численно равный темп сценария. Это иллюстрация траектории, а не прогноз предприятия, не проверка мощности и не план поставок. Периоды отсчитываются от последнего проверенного года каждого ряда; разные единицы и контуры не суммируются. Связи поставщиков и потребителей требуют отдельных подтверждённых данных."};
 }
 // Cross-model diagnostic register, not a proof of joint feasibility.
 function developmentReview(plan,{sector,capacity,regional,fiscal,enterprises}){
  if(!Array.isArray(plan?.variants)||!Number.isInteger(plan.years)||!Number.isInteger(plan.base?.year)||new Set(plan.variants.map(v=>v.id)).size!==plan.variants.length)throw Error("Некорректный набор сценариев.");
  const tol=1e-8,positive=v=>Number.isFinite(v)&&v>tol,nonnegative=v=>Number.isFinite(v)&&v>=0;
  const variants=plan.variants.map(v=>{
   const checks=[],actions=new Set();
   const add=(domain,label,state,detail,action)=>{checks.push({domain,label,state,detail});if(action)actions.add(action)};
   const find=rows=>Array.isArray(rows)?rows.find(x=>x.id===v.id):null;
   const gap=v.summary?.gap,labor=v.summary?.laborGap;
   add("macro","Инвестиции",!nonnegative(gap)?"unknown":positive(gap)?"constraint":"within", {gap:nonnegative(gap)?gap:null,unit:"долл. 2015 г., сумма за горизонт"},positive(gap)?"Проверить источники финансирования, норму накопления и капиталоёмкость.":null);
   add("macro","Трудовые ресурсы",!nonnegative(labor)?"unknown":positive(labor)?"constraint":"within",{gap:nonnegative(labor)?labor:null,unit:"чел., последний год"},positive(labor)?"Сопоставить потребность в занятых с демографией, подготовкой кадров и производительностью.":null);
   const io=find(sector?.variants),f=io?.summary?.fraction,ioRows=io?.rows;
   if(io?.state==="calculated"&&Array.isArray(ioRows)&&ioRows.length===plan.years&&ioRows.every(r=>Number.isFinite(r.alpha)&&r.alpha>=0&&r.alpha<=1)){
    const limited=ioRows.filter(r=>r.alpha<1-tol),minimum=Math.min(...ioRows.map(r=>r.alpha));
    const groups=[...new Set(limited.flatMap(r=>(r.groups||[]).filter(g=>g.binding).map(g=>g.name)))];
    add("sector","Межотраслевой спрос",limited.length?"constraint":"within",{terminalFraction:f,minimumFraction:minimum,limitedPeriods:limited.map(r=>r.year),groups,importBinding:limited.some(r=>r.importBinding===true)},limited.length?"Пересчитать инвестиционный календарь и импортные ограничения для узких мест МРБ.":null);
   }else add("sector","Межотраслевой спрос","unknown",{reason:io?.reason||"Нет полного расчёта."},"Получить сопоставимую межотраслевую базу и поддерживаемые допущения.");
   const products=capacity?.products;
   const caps=Array.isArray(products)?products.map(p=>({p,x:find(p.scenarios)})):[];
   const valid=caps.filter(({x})=>nonnegative(x?.capacityGap));
   const exceeded=valid.filter(({x})=>positive(x.capacityGap));
   add("capacity","Продуктовые мощности",!valid.length?"unknown":exceeded.length?"constraint":valid.length<caps.length?"unknown":"within",{observed:valid.length,excluded:capacity?.excluded?.length??null,year:capacity?.year??null,products:exceeded.map(({p,x})=>({code:p.code,title:p.title,gap:x.capacityGap}))},!valid.length?"Пополнить проверенные наблюдения загрузки мощностей.":exceeded.length?"Проверить расширение мощностей по конкретным продуктам.":null);
   const datasets=regional?.datasets||[],regions=datasets.flatMap(d=>d.groups||[]),regionalVariants=regions.map(g=>({g,x:find(g.variants)}));
   const regionalValid=regionalVariants.filter(({g,x})=>g.state==="calculated"&&x?.state==="calculated"&&nonnegative(x.shortfall)&&nonnegative(g.coverage));
   const regionalGap=regionalValid.filter(({x})=>positive(x.shortfall));
   const incomplete=regionalValid.length<regionalVariants.length||regionalValid.some(({g})=>g.coverage<99.5)||datasets.some(d=>!d.groups?.length);
   add("regional","Территориальное распределение",!regionalValid.length?"unknown":regionalGap.length?"constraint":incomplete?"unknown":"within",{groups:regionalValid.map(({g,x})=>({id:g.id,title:g.title,year:g.year,coverage:g.coverage,shortfall:x.shortfall,unit:"млн руб. базового года"})),partialCoverage:incomplete},regionalGap.length?"Уточнить региональные пределы и инвестиционные условия; не распределять дефицит на отсутствующие территории.":incomplete||!regionalValid.length?"Расширить сопоставимый региональный охват.":null);
   const budget=find(fiscal?.variants);
   const deficit=budget?.cumulativeDeficit;
   add("fiscal","Федеральный бюджет",!nonnegative(deficit)?"unknown":positive(deficit)?"constraint":"within",{deficit:nonnegative(deficit)?deficit:null,year:fiscal?.year??null,unit:"млрд руб. базового года, сумма дефицитов"},positive(deficit)?"Проверить доходные сценарии, источники финансирования и долговые ограничения.":!nonnegative(deficit)?"Получить сопоставимые бюджетные итоги.":null);
   const programmeCount=fiscal?.programmes?.programmes?.length??0,enterpriseCount=enterprises?.rows?.length??0;
   // These observations alone cannot establish feasibility.
   add("programmes","Государственные программы","unknown",{observed:programmeCount},"Связать затраты программ с измеримыми целями и результатами.");
   add("enterprises","Предприятия и поставки","unknown",{observed:enterpriseCount},"Получить подтверждённые мощности предприятий, материальные потоки и договорные связи.");
   const years=[{domain:"macro",year:plan.base.year},{domain:"sector",year:sector?.state==="calculated"?2021:null},{domain:"capacity",year:capacity?.year??null},{domain:"fiscal",year:fiscal?.year??null},...regionalValid.map(({g})=>({domain:g.id,year:g.year})),...(enterprises?.rows||[]).map(r=>({domain:r.id,year:r.year}))].filter(x=>Number.isInteger(x.year));
   return {id:v.id,title:v.title,checks,actions:[...actions],baseYears:years,alignedYears:new Set(years.map(x=>x.year)).size===1,counts:{constraints:checks.filter(c=>c.state==="constraint").length,unknown:checks.filter(c=>c.state==="unknown").length,within:checks.filter(c=>c.state==="within").length},jointFeasibility:"not_established"};
  });
  return {variants,note:"Сводка ограничений по независимым условным моделям. Не складывает денежные величины разных лет, валют и контуров. Даже отсутствие выявленного разрыва не доказывает выполнимость общего плана. Статус «не установлено» означает недостающую проверку или неполный охват. Для единого плана нужны согласованные балансы и подтверждённые межмодельные связи."};
 }
 // Condense the reference variant's existing diagnostics without inventing a joint score.
 function developmentChatDiagnostics(plan,checks,calculate){
  const review=developmentReview(plan,checks),reference=plan.variants.find(v=>v.id==="target")||plan.variants.find(v=>v.id==="central");
  const selected=review.variants.find(v=>v.id===reference?.id);
  if(!selected)throw Error("Нет опорного сценария.");
  let alternatives=null;
  try{alternatives=developmentAlternatives(plan,calculate);}catch{}
  return {reference:selected.id,title:selected.title,checks:selected.checks.map(({domain,label,state})=>({domain,label,state})),actions:selected.actions,counts:selected.counts,jointFeasibility:selected.jointFeasibility,alternatives,note:review.note};
 }
 // Correct only the macro model; never certify feasibility across other models.
 function developmentAlternatives(plan,calculate){
  if(!Number.isInteger(plan?.years)||plan.years<1||plan.years>15||!Array.isArray(plan.variants)||!Number.isFinite(plan.base?.gdp)||plan.base.gdp<=0||!Number.isFinite(plan.base?.employment)||plan.base.employment<=0)throw Error("Нет макроэкономической базы.");
  const reference=plan.variants.find(v=>v.id==="target")||plan.variants.find(v=>v.id==="central");
  if(!reference||!Number.isFinite(reference.params?.growth))throw Error("Нет целевой траектории.");
  const p=reference.params,base=plan.base;
  const inspect=params=>{
   const rows=calculate(base,params);
   if(rows.length!==plan.years||rows.some(r=>![r.gdp,r.required,r.budget,r.gap,r.employmentNeed,r.employmentAvailable,r.laborGap].every(Number.isFinite)))throw Error("Некорректный расчёт.");
   const investmentOK=rows.every(r=>r.gap<=1e-9*Math.max(1,r.required,r.budget)),laborOK=rows.every(r=>r.laborGap<=1e-9*Math.max(1,r.employmentNeed,r.employmentAvailable));
   return {params,rows,summary:summary(rows),maxLaborGap:Math.max(...rows.map(r=>r.laborGap)),investmentOK,laborOK,within:investmentOK&&laborOK};
  };
  const original=inspect(p);
  let fixedResources={state:"unsupported",tested:0,alternative:null};
  if(p.growth>=0){
   // Exhaustively test a bounded 0.1 percentage-point grid and the exact target.
   const rates=[...new Set([...Array.from({length:Math.floor(p.growth*10+1e-8)+1},(_,i)=>i/10),p.growth])].filter(x=>x<=p.growth+1e-8).sort((a,b)=>b-a);
   let alternative=null;
   for(const growth of rates){const v=inspect({...p,growth});if(v.within){alternative=v;break;}}
   fixedResources={state:alternative?"calculated":"no_candidate",gridSize:rates.length,tested:alternative?rates.findIndex(x=>x===alternative.params.growth)+1:rates.length,alternative};
  }
  // With the growth target unchanged, compute the minimum budget share and
  // productivity growth implied by each annual capital and employment requirement.
  const budgetNeed=Math.max(0,...original.rows.map((r,i)=>100*r.required/(i?original.rows[i-1].gdp:base.gdp)));
  const productivityNeed=Math.max(...original.rows.map((r,i)=>100*((r.gdp/base.gdp*base.employment/r.employmentAvailable)**(1/(i+1))-1)));
  const ceilTenth=x=>Math.ceil((x-1e-10)*10)/10;
  const proposed={...p,budget:Math.max(p.budget,ceilTenth(budgetNeed)),productivity:Math.max(p.productivity,ceilTenth(productivityNeed))};
  let fixedTarget={state:"outside_model",budgetNeed,productivityNeed,alternative:null};
  if(fields.every(([k,_label,lo,hi])=>Number.isFinite(proposed[k])&&proposed[k]>=lo&&proposed[k]<=hi)){
   const v=inspect(proposed);
   fixedTarget={state:v.within?"calculated":"unresolved",budgetNeed,productivityNeed,alternative:v};
  }
  return {reference:{id:reference.id,title:reference.title},original,fixedResources,fixedTarget,note:"Автоматический подбор условных макроэкономических альтернатив: либо максимальный найденный на сетке 0,1 п.п. неотрицательный темп при прежних ресурсных предпосылках, либо сохранение цели с увеличением условной нормы инвестиций и производительности. Проверяются все годы. Не установлено, что необходимые инвестиции и рост производительности достижимы в реальности; отраслевые, территориальные и бюджетные ограничения этими расчётами не сняты."};
 }
 // Recalculate the same numerical rate under macro and IO constraints.
 function developmentResourceAlternatives(plan,matrix,macroCalculate,ioCalculate,macroAlternatives){
  const v=plan.variants.find(x=>x.id==="target")||plan.variants.find(x=>x.id==="central");
  if(!v||!Number.isInteger(plan.years)||plan.years<1||plan.years>15||!Number.isFinite(v.params.growth)||v.params.growth<0||v.params.growth>20)return {state:"unsupported",reason:"Подбор межотраслевых альтернатив поддерживает неотрицательные темпы до 20%."};
  const years=plan.years,rate=v.params.growth,p={years,spare:5,investment:1000,capitalRatio:3,depreciation:5,importLimit:500,allocation:"maximin",growth:matrix.names.map(()=>rate)};
  const inspectIO=(params)=>{
   const rows=ioCalculate(matrix,params);
   if(rows.length!==years||rows.some((r,i)=>r.year!==i+1||!Number.isFinite(r.alpha)||r.alpha<0||r.alpha>1||![r.investment,r.actualImport].every(x=>Number.isFinite(x)&&x>=0)))throw Error("Некорректная межотраслевая траектория.");
   return {params,rows,minimumFraction:Math.min(...rows.map(r=>r.alpha)),within:rows.every(r=>r.alpha>=1-1e-8),investment:rows.slice(0,-1).reduce((a,r)=>a+r.investment,0)};
  };
  const initial=inspectIO(p),sum=a=>a.reduce((x,y)=>x+y,0);
  let fixedResources={state:"no_candidate",tested:0,alternative:null};
  const upper=macroAlternatives?.fixedResources?.alternative?.params?.growth;
  if(macroAlternatives?.fixedResources?.state==="calculated"&&Number.isFinite(upper)&&upper>=0&&upper<=rate+1e-8){
   const rates=[...new Set([...Array.from({length:Math.floor(upper*10+1e-8)+1},(_,i)=>i/10),upper])].filter(x=>x<=upper+1e-8).sort((a,b)=>b-a);
   for(const growth of rates){
    fixedResources.tested++;
    const macroParams={...v.params,growth},macroRows=macroCalculate(plan.base,macroParams);
    if(macroRows.length!==years||macroRows.some(r=>![r.gap,r.required,r.budget,r.laborGap,r.employmentNeed,r.employmentAvailable].every(Number.isFinite)))throw Error("Некорректная макротраектория.");
    if(!macroRows.every(r=>r.gap<=1e-9*Math.max(1,r.required,r.budget)&&r.laborGap<=1e-9*Math.max(1,r.employmentNeed,r.employmentAvailable)))continue;
    const io=inspectIO({...p,growth:matrix.names.map(()=>growth)});
    if(io.within){fixedResources={state:"calculated",tested:fixedResources.tested,alternative:{growth,macroParams,macroRows,macroSummary:summary(macroRows),io}};break;}
   }
  }else if(macroAlternatives?.fixedResources?.state!=="no_candidate")fixedResources.state="unknown";
  // A constructive, just-in-time capacity schedule, with the original reserve
  // increased only enough to cover period one. Not a global minimum investment.
  const shock=t=>(1+rate/100)**t-1;
  const required=t=>matrix.effects.map(row=>sum(row)*shock(t)/1000);
  const base=matrix.output.map(x=>x/1000),roundUp=x=>Math.ceil(x*1e6)/1e6;
  const spare=roundUp(Math.max(p.spare,...required(1).map((r,i)=>100*r/base[i])));
  const capacity=base.map(x=>x*spare/100);
  let extra=base.map(()=>0),annual=0;
  const schedule=[];
  for(let t=1;t<years;t++){
   const retained=extra.map(x=>x*(1-p.depreciation/100)),next=required(t+1);
   const amounts=next.map((r,i)=>p.capitalRatio*Math.max(0,r-capacity[i]-retained[i]));
   const total=sum(amounts);annual=Math.max(annual,total);schedule.push({period:t,investment:total,groups:amounts});
   extra=retained.map((r,i)=>r+amounts[i]/p.capitalRatio);
  }
  const proposed={...p,spare,investment:roundUp(Math.max(p.investment,annual)),importLimit:roundUp(Math.max(p.importLimit,sum(matrix.imports)*shock(years)/1000))};
  const requirements={spare:proposed.spare,investment:proposed.investment,importLimit:proposed.importLimit,schedule};
  let fixedTarget={state:"outside_model",requirements,io:null,macro:macroAlternatives?.fixedTarget??null};
  if([proposed.spare,proposed.investment,proposed.importLimit].every(Number.isFinite)&&proposed.spare<=100&&proposed.investment<=100000&&proposed.importLimit<=100000){
   const io=inspectIO(proposed);fixedTarget={...fixedTarget,io,state:io.within&&fixedTarget.macro?.state==="calculated"?"calculated":"unresolved"};
  }
  return {state:"calculated",reference:{id:v.id,rate},initial,fixedResources,fixedTarget,note:"Совместная проверка численно одинакового темпа в двух независимых моделях, а не согласованный материально-финансовый баланс. При прежних условиях проверяется сетка 0,1 п.п. до макроэкономического предела. Для сохранения цели строится условный календарь ввода мощностей и повышаются лимиты резерва, импорта и вложений; это конструктивный вариант, не глобальный минимум затрат. Труд в МРБ не ограничен. Рубли баланса 2021 г. не суммируются с долларами макромодели. Региональная, бюджетная и корпоративная выполнимость не установлена."};
 }
 // Reuse the exact comparable regional sample and documentary budget base.
 function developmentRegionalFiscalAlternatives(plan,resources,regional,fiscal,matrix,macroCalculate,ioCalculate,allocate,capacity=null){
  const reference=plan.variants.find(v=>v.id==="target")||plan.variants.find(v=>v.id==="central");
  if(!reference||!Number.isInteger(plan.years)||plan.years<1||plan.years>15||resources?.state!=="calculated")return {state:"unavailable",reason:"Нужен проверенный расчёт макроэкономических и межотраслевых альтернатив."};
  const years=plan.years,rate=reference.params.growth,finite=Number.isFinite,tol=1e-8,change=g=>100*((1+g/100)**years-1);
  const datasets=regional?.datasets||[],groups=[],missing=[];
  for(const id of ["total","mining_total","energy_total"]){
   const matches=datasets.flatMap(d=>(d.groups||[]).filter(g=>g.id===id).map(g=>({g,d})));
   if(matches.length!==1){missing.push(id);continue;}
   const {g,d}=matches[0],v=g.variants?.find(v=>v.id===reference.id);
   if(g.state!=="calculated"||v?.state!=="calculated"||!Array.isArray(v.regions)||!v.regions.length||!finite(g.national)||g.national<=0||!finite(d.cap)||d.cap<0||d.cap>100||v.regions.some(r=>!finite(r.base)||r.base<=0)){missing.push(id);continue;}
   const total=v.regions.reduce((a,r)=>a+r.base,0);
   if(!finite(total)||total>g.national*1.005||Math.abs(total-g.total)>tol*Math.max(1,total)){missing.push(id);continue;}
   groups.push({id,title:g.title,year:g.year,national:g.national,total,coverage:100*total/g.national,cap:d.cap,regions:v.regions.map(r=>({key:r.key,region:r.region,base:r.base,weight:1,cap:d.cap})),rateCeiling:100*((1+d.cap/100*total/g.national)**(1/years)-1)});
  }
  const distribution=(g,growth,cap)=>{
   const target=g.national*change(growth)/100;
   const result=allocate(g.regions.map(r=>({...r,cap})),target);
   if(![result.target,result.achieved,result.shortfall].every(finite)||Math.abs(result.target-target)>tol*Math.max(1,target)||Math.abs(result.achieved+result.shortfall-target)>tol*Math.max(1,target))throw Error("Невязка территориального расчёта.");
   return {id:g.id,title:g.title,year:g.year,coverage:g.coverage,cap,target:result.target,achieved:result.achieved,shortfall:result.shortfall,within:result.feasible,regions:result.rows};
  };
  const b=fiscal?.base;
  const budgetReady=fiscal?.state==="calculated"&&Number.isInteger(fiscal.year)&&finite(b?.revenue)&&b.revenue>0&&finite(b?.expenditure)&&b.expenditure>0&&finite(b?.balance)&&Math.abs(b.revenue-b.expenditure-b.balance)<=tol*Math.max(1,b.expenditure);
  const fiscalTest=growth=>{
   if(!budgetReady)return {state:"unavailable"};
   const deficitLimit=Math.max(0,b.expenditure-b.revenue);
   const expense=Array.from({length:years},(_,i)=>b.expenditure*(1+growth/100)**(i+1));
   const needed=Math.max(0,...expense.map((x,i)=>100*((Math.max(0,x-deficitLimit)/b.revenue)**(1/(i+1))-1)));
   const revenueGrowth=Math.ceil(Math.max(0,needed)*1e6)/1e6;
   const rows=expense.map((expenditure,i)=>{
    const revenue=b.revenue*(1+revenueGrowth/100)**(i+1);
    return {year:fiscal.year+i+1,expenditure,revenue,deficit:Math.max(0,expenditure-revenue),fixedRevenueDeficit:Math.max(0,expenditure-b.revenue)};
   });
   if(!finite(revenueGrowth)||rows.some(r=>!Object.values(r).every(finite)||r.deficit>deficitLimit+tol*Math.max(1,r.expenditure)))throw Error("Невязка бюджетной альтернативы.");
   return {state:"conditional",baseYear:fiscal.year,deficitLimit,revenueGrowth,rows,fixedRevenueWithin:rows.every(r=>r.fixedRevenueDeficit<=deficitLimit+tol*Math.max(1,r.expenditure)),financingEstablished:false};
  };
  // Exogenous nominal revenue paths, not forecasts or funding commitments.
  const budgetScenarios=[0,3,5,10].map(revenueGrowth=>({revenueGrowth,state:budgetReady?"unknown":"unavailable",alternative:null}));
  // A separate observed-product stress screen, not an IO sector capacity estimate.
  const observed=capacity?.products;
  const capacityReady=capacity?.state==="calculated"&&Number.isInteger(capacity.year)&&Array.isArray(observed)&&observed.length>0&&observed.length<=10000&&new Set(observed.map(x=>x?.code)).size===observed.length&&observed.every(x=>typeof x?.code==="string"&&x.code&&typeof x.title==="string"&&x.title&&finite(x.utilization)&&x.utilization>0&&x.utilization<=100&&finite(x.headroom)&&x.headroom>=0&&Math.abs(x.headroom-100*(100/x.utilization-1))<=tol*Math.max(1,x.headroom));
  const productCheck=growth=>{
   const accumulated=change(growth);
   const blockers=observed.map(x=>({code:x.code,title:x.title,headroom:x.headroom,shortfall:Math.max(0,accumulated-x.headroom)})).filter(x=>x.shortfall>tol*Math.max(1,accumulated,x.headroom)).sort((a,b)=>b.shortfall-a.shortfall||a.code.localeCompare(b.code));
   return {accumulated,observed:observed.length,within:!blockers.length,blockers};
  };
  const productScenarios=[0,3,5,10].map(revenueGrowth=>({revenueGrowth,state:capacityReady&&budgetReady?"unknown":"unavailable",alternative:null}));
  const productScreen={state:capacityReady?"calculated":"unavailable",year:capacityReady?capacity.year:null,observed:capacityReady?observed.length:0,excluded:capacityReady&&Array.isArray(capacity.excluded)?capacity.excluded.length:null,rateCeiling:capacityReady?Math.min(...observed.map(x=>100*((1+x.headroom/100)**(1/years)-1))):null,target:capacityReady?productCheck(rate):null,scenarios:productScenarios,note:"Дополнительный стресс-тест только по наблюдаемым видам продукции: мощности фиксированы, выпуск условно растёт тем же темпом, что ВВП. Это не национальный предел роста; отраслевой перенос не установлен. Ниже выбирается темп на прежней сетке, одновременно проходящий проверки в доступных моделях."};
  const budgetPath=(growth,revenueGrowth)=>{
   const deficitLimit=Math.max(0,b.expenditure-b.revenue);
   const rows=Array.from({length:years},(_,i)=>{
    const expenditure=b.expenditure*(1+growth/100)**(i+1),revenue=b.revenue*(1+revenueGrowth/100)**(i+1);
    return {year:fiscal.year+i+1,expenditure,revenue,deficit:Math.max(0,expenditure-revenue)};
   });
   if(rows.some(r=>!Object.values(r).every(finite)))throw Error("Некорректная бюджетная траектория.");
   return {deficitLimit,rows,within:rows.every(r=>r.deficit<=deficitLimit+tol*Math.max(1,r.expenditure)),financingEstablished:false};
  };
  const fixedTarget={state:resources.fixedTarget?.state==="calculated"?"conditional":"unresolved",growth:rate,regional:groups.map(g=>{
   const requiredCap=Math.max(g.cap,Math.ceil(change(rate)*g.national/g.total*1e6)/1e6);
   return requiredCap<=100?{...distribution(g,rate,requiredCap),requiredCap,state:"conditional"}:{id:g.id,title:g.title,year:g.year,coverage:g.coverage,requiredCap,state:"outside_model"};
  }),fiscal:fiscalTest(rate)};
  const upper=resources.fixedResources?.alternative?.growth;
  let fixedResources={state:resources.fixedResources?.state==="no_candidate"?"no_candidate":"unknown",tested:0,alternative:null};
  if(groups.length&&resources.fixedResources?.state==="calculated"&&finite(upper)&&upper>=0&&upper<=rate+tol){
   const ceiling=Math.min(upper,...groups.map(g=>g.rateCeiling));
   const grid=[...new Set([...Array.from({length:Math.floor(ceiling*10+tol)+1},(_,i)=>i/10),upper].filter(x=>x<=ceiling+tol))].sort((a,b)=>b-a);
   fixedResources.state="no_candidate";
   for(const growth of grid){
    const pending=budgetReady?budgetScenarios.filter(x=>x.state==="unknown").map(x=>({scenario:x,budget:budgetPath(growth,x.revenueGrowth)})).filter(x=>x.budget.within):[];
    const productPending=capacityReady&&budgetReady&&growth<=productScreen.rateCeiling+tol?productScenarios.filter(x=>x.state==="unknown").map(x=>({scenario:x,budget:budgetPath(growth,x.revenueGrowth)})).filter(x=>x.budget.within):[];
    if(fixedResources.alternative&&!pending.length&&!productPending.length)continue;
    if(!fixedResources.alternative)fixedResources.tested++;
    const macroParams={...reference.params,growth},macroRows=macroCalculate(plan.base,macroParams);
    if(macroRows.length!==years||macroRows.some(r=>![r.gap,r.required,r.budget,r.laborGap,r.employmentNeed,r.employmentAvailable].every(finite)))throw Error("Некорректная макротраектория.");
    if(!macroRows.every(r=>r.gap<=1e-9*Math.max(1,r.required,r.budget)&&r.laborGap<=1e-9*Math.max(1,r.employmentNeed,r.employmentAvailable)))continue;
    const ioParams={...resources.initial.params,growth:matrix.names.map(()=>growth)},ioRows=ioCalculate(matrix,ioParams);
    if(ioRows.length!==years||ioRows.some(r=>!finite(r.alpha)||r.alpha<0||r.alpha>1))throw Error("Некорректная межотраслевая траектория.");
    if(!ioRows.every(r=>r.alpha>=1-tol))continue;
    const allocation=groups.map(g=>distribution(g,growth,g.cap));
    if(!allocation.every(g=>g.within))continue;
    if(!fixedResources.alternative)fixedResources={state:"conditional",tested:fixedResources.tested,alternative:{growth,macroParams,macroRows,macroSummary:summary(macroRows),ioParams,ioRows,regional:allocation,fiscal:fiscalTest(growth)}};
    for(const {scenario,budget} of pending){
     scenario.state="conditional";
     scenario.alternative={growth,...budget,macroParams,ioParams,minimumDemandFraction:Math.min(...ioRows.map(r=>r.alpha)),regional:allocation.map(({regions,...g})=>g)};
    }
    if(productPending.length){
     const product=productCheck(growth);
     if(product.within)for(const {scenario,budget} of productPending){
      scenario.state="conditional";
      scenario.alternative={growth,...budget,macroParams,macroSummary:summary(macroRows),ioParams,minimumDemandFraction:Math.min(...ioRows.map(r=>r.alpha)),regional:allocation.map(({regions,...g})=>g),product};
     }
    }
    if(!budgetReady||budgetScenarios.every(x=>x.state==="conditional")&&(!capacityReady||productScenarios.every(x=>x.state==="conditional")))break;
   }
  }
  if(budgetReady&&(fixedResources.state==="conditional"||fixedResources.state==="no_candidate")){
   for(const x of [...budgetScenarios,...productScenarios])if(x.state==="unknown")x.state="no_candidate";
  }
  const coverageComplete=!missing.length&&groups.every(g=>g.coverage>=99.5);
  return {state:"calculated",reference:reference.id,groups:groups.map(({regions,...g})=>g),missing,coverageComplete,fixedResources,fixedTarget,budgetScenarios,productScreen,budgetNote:"Иллюстративные темпы номинальных доходов федерального бюджета, не прогноз. Расходы условно растут тем же численным темпом, что реальный ВВП, без отдельной модели цен и налогов. Выбирается наибольший прошедший проверки темп из той же сетки 0,1 п.п.; неполный региональный охват ограничивает выводы. Это проверка условных лимитов, не подтверждение финансирования.",note:"При неизменных макроэкономических, межотраслевых и территориальных лимитах проверяется общая численная сетка темпов. Охват относится только к сопоставимым отгрузкам; для сохранения цели рассчитывается условное повышение регионального предела. Бюджет проверяется отдельно: годовой номинальный дефицит не должен превышать дефицит базового года (или ноль при профиците). Вычисленный рост доходов — требование, а не прогноз или подтверждённое финансирование. Не установлена совместная материально-финансовая выполнимость."};
 }
 // Compare three existing investment rules under exactly the same scenario and limits.
 function developmentInvestmentPolicy(plan,matrix,resources,calculate){
  const v=plan?.variants?.find(x=>x.id==="target")||plan?.variants?.find(x=>x.id==="central"),p=resources?.initial?.params;
  if(resources?.state!=="calculated"||!v||!p||!Array.isArray(matrix?.names)||!matrix.names.length||!Number.isInteger(plan.years)||plan.years<1||plan.years>15||!Number.isFinite(v.params.growth)||v.params.growth<0||v.params.growth>20||typeof calculate!=="function")return {state:"unavailable",reason:"Нет сопоставимых исходных условий для сравнения."};
  const finite=Number.isFinite,sum=xs=>xs.reduce((a,x)=>a+x,0),tol=1e-8,n=matrix.names.length,close=(a,b)=>Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b));
  const policies=[["output","Пропорционально базовому выпуску"],["gap","Пропорционально дефициту мощностей"],["maximin","Максимум выполнимой доли спроса следующего года"]];
  const variants=policies.map(([id,title])=>{
   const params={...p,years:plan.years,growth:matrix.names.map(()=>v.params.growth),allocation:id};
   const rows=calculate(matrix,params);
   if(rows.length!==plan.years||rows.some((r,i)=>r.year!==i+1||![r.alpha,r.demand,r.actualDemand,r.investment,r.actualImport].every(finite)||r.alpha<0||r.alpha>1||r.demand<0||r.actualDemand<0||r.investment<0||r.actualImport<0||!close(r.actualDemand,r.alpha*r.demand)||r.investment>params.investment+tol*Math.max(1,params.investment)||r.actualImport>params.importLimit+tol*Math.max(1,params.importLimit)||!Array.isArray(r.groups)||r.groups.length!==n||r.groups.some((x,j)=>x.name!==matrix.names[j]||![x.invest,x.shortfall,x.realized,x.available].every(finite)||x.invest<0||x.shortfall<0||x.realized>x.available+tol*Math.max(1,x.available))||!close(sum(r.groups.map(x=>x.invest)),r.investment)))throw Error("Некорректный результат инвестиционной стратегии.");
   const funded=rows.slice(0,-1);
   const sectors=matrix.names.map((name,j)=>({name,investment:sum(funded.map(r=>r.groups[j].invest)),maxShortfall:Math.max(...rows.map(r=>r.groups[j].shortfall)),bindingYears:rows.filter(r=>r.groups[j].binding===true).map(r=>r.year)}));
   return {id,title,params,rows,summary:{cumulativeDemand:sum(rows.map(r=>r.demand)),cumulativeRealized:sum(rows.map(r=>r.actualDemand)),minimumFraction:Math.min(...rows.map(r=>r.alpha)),terminalFraction:rows.at(-1).alpha,investment:sum(funded.map(r=>r.investment))},sectors};
  });
  const first=variants[0].summary.cumulativeDemand;
  if(variants.some(x=>!Object.values(x.summary).every(finite)||!close(x.summary.cumulativeDemand,first)))throw Error("Стратегии не сопоставимы.");
  // Explicit objective: maximize realized cumulative final demand, then minimize investment within numerical tolerance.
  const best=Math.max(...variants.map(x=>x.summary.cumulativeRealized));
  const tied=variants.filter(x=>close(x.summary.cumulativeRealized,best));
  const minInvestment=Math.min(...tied.map(x=>x.summary.investment));
  const preferred=tied.filter(x=>close(x.summary.investment,minInvestment)).map(x=>x.id);
  return {state:"calculated",reference:v.id,rate:v.params.growth,variants,preferred,objective:"cumulative_realized_demand_then_investment",note:"Сравнение трёх правил при одинаковом векторе конечного спроса, ежегодном инвестиционном и импортном лимите. Критерий: максимальный суммарный реализованный конечный спрос, затем минимальные вложения до последнего года. Это выбор среди трёх правил, не глобальный оптимум, не ВВП и не подтверждённое финансирование. Модельный календарь не учитывает отдельный трудовой лимит."};
 }
 // Explicit hypothetical GDP-to-domestic-demand link. No estimated
 // elasticity or exchange-rate conversion is implied.
 function developmentDemandLink(plan,matrix,resources,calculate){
  const v=plan?.variants?.find(x=>x.id==="target")||plan?.variants?.find(x=>x.id==="central"),p=resources?.initial?.params;
  const unavailable=reason=>({state:"unavailable",reason,empiricallyCalibrated:false,jointFeasibility:"not_established"});
  if(!v||resources?.state!=="calculated"||!p||!Number.isInteger(plan.base?.year)||!Number.isInteger(plan.years)||plan.years<1||plan.years>15||typeof calculate!=="function"||!Array.isArray(matrix?.names)||!matrix.names.length||!Array.isArray(matrix.demand)||matrix.demand.length!==matrix.names.length||matrix.demand.some(x=>!Number.isFinite(x)||x<0))return unavailable("Нет сопоставимых условий макроэкономического и отраслевого расчёта.");
  const rate=v.params?.growth,finite=Number.isFinite,total=matrix.demand.reduce((a,b)=>a+b,0)/1000,close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
  if(!finite(rate)||rate<0||rate>20||!finite(total)||total<=0)return unavailable("Поддерживается только неотрицательная цель и положительный исходный спрос.");
  const cases=[.5,1,1.5].map(elasticity=>{
   const demandGrowth=elasticity===1?rate:100*((1+rate/100)**elasticity-1);
   if(demandGrowth>20+1e-8)return {elasticity,demandGrowth,state:"outside_model"};
   const params={...p,years:plan.years,growth:matrix.names.map(()=>Math.min(20,demandGrowth))};
   try{
    const rows=calculate(matrix,params);
    if(!Array.isArray(rows)||rows.length!==plan.years)throw Error("Несогласованный горизонт");
    const periods=rows.map((r,i)=>{
     const period=i+1,gdpIndex=100*(1+rate/100)**period,demandIndex=100*(gdpIndex/100)**elasticity,target=total*(demandIndex/100-1);
     if(r.year!==period||![r.alpha,r.demand,r.actualDemand,r.actualImport,r.investment].every(finite)||r.alpha<0||r.alpha>1||r.demand<0||r.actualDemand<0||r.actualImport<0||r.investment<0||!close(r.demand,target)||!close(r.actualDemand,r.demand*r.alpha)||r.actualImport>params.importLimit+1e-8*Math.max(1,params.importLimit)||r.investment>params.investment+1e-8*Math.max(1,params.investment)||!Array.isArray(r.groups)||r.groups.length!==matrix.names.length||r.groups.some((g,j)=>g.name!==matrix.names[j]||![g.realized,g.available].every(finite)||g.realized<0||g.available<0||g.realized>g.available+1e-8*Math.max(1,g.available)))throw Error("Невязка");
     return {period,macroYear:plan.base.year+period,gdpIndex,demandIndex,realizedDemandIndex:100*(1+r.actualDemand/total),target:r.demand,realized:r.actualDemand,shortfall:Math.max(0,r.demand-r.actualDemand),fraction:r.alpha,imports:r.actualImport,investment:i<rows.length-1?r.investment:0,bottlenecks:r.groups.filter(g=>g.binding===true).map(g=>g.name),importBinding:r.importBinding===true};
    });
    return {elasticity,demandGrowth,state:"calculated",periods,minimumFraction:Math.min(...periods.map(x=>x.fraction)),terminal:periods.at(-1),within:periods.every(x=>x.fraction>=1-1e-8)};
   }catch{return {elasticity,demandGrowth,state:"unavailable"};}
  });
  const supported=cases.filter(x=>x.state==="calculated");
  return {state:supported.length?"calculated":"unavailable",reference:v.id,gdpGrowth:rate,macroBaseYear:plan.base.year,ioBaseYear:2021,cases,empiricallyCalibrated:false,jointFeasibility:"not_established",note:"Условная связь индекса отечественного конечного спроса с индексом ВВП: D/D0=(Y/Y0)^e; e=0,5; 1; 1,5 — заданные для чувствительности коэффициенты, не оценённые по данным. Периоды совпадают по порядку, но базы различаются. Спрос и ВВП не тождественны; рублёвые величины баланса 2021 г. не переводятся в ВВП. Проверяются прежние условные лимиты. Даже выполнение всех вариантов не подтверждает единый план. Исходная цель не изменяется."};
 }
 // A period-by-period ledger of independently validated resource screens.
 // Alignment by relative period is not calendar or accounting harmonization.
 function developmentResourceCalendar(plan,sector,fiscal){
  const v=plan?.variants?.find(x=>x.id==="target")||plan?.variants?.find(x=>x.id==="central");
  if(!v||!Number.isInteger(plan.base?.year)||!Number.isInteger(plan.years)||plan.years<1||plan.years>15)throw Error("Нет общей цели");
  const T=plan.years,finite=Number.isFinite,close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
  const lookup=rows=>{const matches=Array.isArray(rows)?rows.filter(x=>x.id===v.id):[];return matches.length===1?matches[0]:null;};
  const macro=Array.isArray(v.rows)&&v.rows.length===T&&v.rows.every((r,i)=>r.year===plan.base.year+i+1&&[r.required,r.budget,r.gap,r.employmentNeed,r.employmentAvailable,r.laborGap].every(x=>finite(x)&&x>=0)&&close(r.gap,Math.max(0,r.required-r.budget))&&close(r.laborGap,Math.max(0,r.employmentNeed-r.employmentAvailable)))?v.rows:null;
  const io=lookup(sector?.variants),ir=io?.rows;
  const industry=sector?.state==="calculated"&&io?.state==="calculated"&&Array.isArray(ir)&&ir.length===T&&ir.every((r,i)=>r.year===i+1&&[r.alpha,r.demand,r.actualDemand,r.requiredImport,r.actualImport].every(x=>finite(x)&&x>=0)&&r.alpha<=1&&close(r.actualDemand,r.demand*r.alpha)&&close(r.actualImport,r.requiredImport*r.alpha))?ir:null;
  const fv=lookup(fiscal?.variants),fr=fv?.rows;
  const budget=fiscal?.state==="calculated"&&Number.isInteger(fiscal.year)&&Array.isArray(fr)&&fr.length===T&&fr.every((r,i)=>r.period===i+1&&r.year===fiscal.year+i+1&&[r.revenue,r.expenditure,r.balance,r.deficit].every(finite)&&r.revenue>=0&&r.expenditure>=0&&close(r.balance,r.revenue-r.expenditure)&&close(r.deficit,Math.max(0,-r.balance)))?fr:null;
  const domains=[
   {id:"investment",title:"Инвестиционный разрыв",baseYear:plan.base.year,unit:"млрд долл. 2015 г.",state:macro?"calculated":"unavailable"},
   {id:"labor",title:"Разрыв занятости",baseYear:plan.base.year,unit:"млн чел.",state:macro?"calculated":"unavailable"},
   {id:"sector",title:"Неудовлетворённый конечный спрос",baseYear:2021,unit:"млрд руб. баланса",state:industry?"calculated":"unavailable"},
   {id:"fiscal",title:"Дефицит федерального бюджета",baseYear:budget?fiscal.year:null,unit:"млрд руб. базового года",state:budget?"calculated":"unavailable"}
  ];
  const test=(id,value,scale)=>({id,value:value===null?null:value/scale,state:value===null?"unknown":value>1e-8?"constraint":"within"});
  const periods=Array.from({length:T},(_,i)=>{
   const a=macro?.[i],b=industry?.[i],c=budget?.[i];
   const checks=[test("investment",a?.gap??null,1e9),test("labor",a?.laborGap??null,1e6),test("sector",b?Math.max(0,b.demand-b.actualDemand):null,1),test("fiscal",c?.deficit??null,1)];
   return {period:i+1,macroYear:plan.base.year+i+1,sectorRelativePeriod:b?i+1:null,fiscalYear:c?.year??null,checks};
  });
  const summaries=domains.map(d=>{const limited=periods.filter(p=>p.checks.find(c=>c.id===d.id).state==="constraint");return {...d,firstConstraint:limited[0]?.period??null,limitedPeriods:limited.map(p=>p.period)};});
  return {state:domains.some(x=>x.state==="calculated")?"calculated":"unavailable",reference:v.id,periods,domains:summaries,jointFeasibility:"not_established",note:"Сопоставлены номера периодов, не денежные величины и не единый календарный год. Макроэкономика, баланс 2021 г. и федеральный бюджет имеют самостоятельные базы. Дефициты показаны раздельно; отсутствие разрыва означает только условный результат конкретной модели. Региональные, продуктовые и корпоративные ограничения здесь не распределены по годам. Совместное финансирование, поставки и труд по отраслям не установлены."};
 }
 // Compare bounded demand mixes at an identical terminal aggregate demand target.
 function developmentSectorMix(plan,matrix,resources,calculate){
  const v=plan?.variants?.find(x=>x.id==="target")||plan?.variants?.find(x=>x.id==="central"),p=resources?.initial?.params;
  if(resources?.state!=="calculated"||!v||!p||!Array.isArray(matrix?.names)||!Number.isInteger(plan.years)||plan.years<1||plan.years>15||!Number.isFinite(v.params.growth)||v.params.growth<0||v.params.growth>20||typeof calculate!=="function")return {state:"unavailable",reason:"Нет сопоставимых условий для отраслевого расчёта."};
  const n=matrix.names.length,T=plan.years,rate=v.params.growth,finite=Number.isFinite,sum=xs=>xs.reduce((a,x)=>a+x,0),tol=1e-8,close=(a,b)=>Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b));
  if(n<1||n>25||new Set(matrix.names).size!==n||matrix.names.some(x=>typeof x!=="string"||!x)||[matrix.demand,matrix.imports,matrix.output].some(x=>!Array.isArray(x)||x.length!==n||x.some(y=>!finite(y)||y<0))||matrix.output.some(x=>x<=0)||!Array.isArray(matrix.effects)||matrix.effects.length!==n||matrix.effects.some(x=>!Array.isArray(x)||x.length!==n||x.some(y=>!finite(y)||y<0)))throw Error("Некорректный отраслевой баланс.");
  const total=sum(matrix.demand);
  if(!finite(total)||total<=0)return {state:"unavailable",reason:"Нет положительной базы конечного спроса."};
  const targetShock=(1+rate/100)**T-1,maxShock=1.2**T-1,target=total*targetShock/1000;
  const importIntensity=matrix.demand.map((d,j)=>d>0?matrix.imports[j]/d:0);
  // Pressure on the most affected supplying sector per unit of final demand,
  // scaled by its baseline output. No sector productivity inferred.
  const pressure=matrix.demand.map((d,j)=>d>0?Math.max(...matrix.effects.map((r,i)=>r[j]/matrix.output[i]))*total/d:0);
  const inverse=values=>{const mean=sum(values.map((x,j)=>x*(matrix.demand[j]/total)));return values.map((x,j)=>matrix.demand[j]>0?1/(1+(mean>0?x/mean:0)):1);};
  const iw=inverse(importIntensity),cw=inverse(pressure);
  if(![...iw,...cw,target].every(finite))throw Error("Некорректные веса отраслевого распределения.");
  const profiles=[["uniform","Единый темп",matrix.names.map(()=>1)],["import","Меньшая импортная нагрузка",iw],["capacity","Меньшая нагрузка на поставщиков",cw],["combined","Совместный приоритет",iw.map((x,i)=>Math.sqrt(x*cw[i]))]];
  const variants=profiles.map(([id,title,weights])=>{
   const normalize=scale=>weights.map((w,j)=>matrix.demand[j]>0?Math.min(maxShock,scale*w):targetShock);
   let lo=0,hi=maxShock/Math.min(...weights);
   if(!finite(hi))throw Error("Некорректный масштаб.");
   for(let i=0;i<64;i++){const mid=(lo+hi)/2;if(sum(normalize(mid).map((x,j)=>x*matrix.demand[j]))<target*1000)lo=mid;else hi=mid;}
   const growth=id==="uniform"||rate===0||rate===20?matrix.names.map(()=>rate):normalize(hi).map(x=>Math.max(0,Math.min(20,100*((1+x)**(1/T)-1))));
   const params={...p,years:T,growth,allocation:"maximin"},rows=calculate(matrix,params);
   if(rows.length!==T||rows.some((r,i)=>r.year!==i+1||![r.alpha,r.demand,r.actualDemand,r.actualImport,r.investment].every(finite)||r.alpha<0||r.alpha>1||r.demand<0||r.actualDemand<0||r.actualImport<0||r.investment<0||!close(r.actualDemand,r.alpha*r.demand)||r.actualImport>params.importLimit+tol*Math.max(1,params.importLimit)||r.investment>params.investment+tol*Math.max(1,params.investment)||!Array.isArray(r.groups)||r.groups.length!==n||r.groups.some((g,j)=>g.name!==matrix.names[j]||![g.realized,g.available,g.invest,g.shortfall].every(finite)||g.realized<0||g.invest<0||g.shortfall<0||g.realized>g.available+tol*Math.max(1,g.available))))throw Error("Проверка отраслевой траектории не пройдена.");
   const last=rows.at(-1);
   if(!close(last.demand,target))throw Error("Нарушена сопоставимость конечного спроса.");
   return {id,title,params,rows,summary:{terminalTarget:last.demand,terminalRealized:last.actualDemand,terminalFraction:last.alpha,terminalImport:last.actualImport,cumulativeRealized:sum(rows.map(r=>r.actualDemand)),investment:sum(rows.slice(0,-1).map(r=>r.investment))},sectors:matrix.names.map((name,j)=>({name,growth:growth[j],target:last.groups[j].demand,realized:last.groups[j].actualDemand,investment:sum(rows.slice(0,-1).map(r=>r.groups[j].invest))}))};
  });
  if(variants.some(x=>!Object.values(x.summary).every(finite)||x.sectors.some(y=>![y.growth,y.target,y.realized,y.investment].every(finite))))throw Error("Некорректный итог отраслевого расчёта.");
  const best=Math.max(...variants.map(x=>x.summary.terminalRealized)),tied=variants.filter(x=>close(x.summary.terminalRealized,best)),minImport=Math.min(...tied.map(x=>x.summary.terminalImport)),preferred=tied.filter(x=>close(x.summary.terminalImport,minImport)).map(x=>x.id);
  return {state:"calculated",reference:v.id,rate,target,variants,preferred,objective:"terminal_realized_demand_then_import",note:"Четыре условных структуры конечного спроса сохраняют одинаковый агрегат в последнем году. Темпы групп ограничены 0–20% в год. Эвристические веса зависят от промежуточного импорта и нагрузки на поставщиков по балансу 2021 г. Выбор: максимум реализованного конечного спроса последнего года, затем меньший промежуточный импорт. Промежуточные годовые цели различаются. Это не глобальный оптимум, не ВВП, не прогноз и не согласованный материально-финансовый план."};
 }
 // Retrospective calibration on one current data vintage: never label it a
 // real-time backtest. Select on earlier rolling errors, assess on last 4.
 function developmentCalibration(bases,plan,calculate){
  const unavailable=reason=>({state:"unavailable",reason});
  if(!Array.isArray(bases)||!Number.isInteger(plan?.base?.year)||!Number.isInteger(plan.years)||typeof calculate!=="function")return unavailable("Нет сопоставимой исторической базы.");
  const end=plan.base.year,history=bases.filter(x=>Number.isInteger(x.year)&&x.year>=end-25&&x.year<=end).sort((a,b)=>a.year-b.year);
  if(new Set(history.map(x=>x.year)).size!==history.length)return unavailable("Повторяющиеся базовые годы.");
  const finite=Number.isFinite,round=x=>Math.round(x*10)/10,keys=["growth","productivity","laborGrowth"],changes=new Map();
  for(let i=1;i<history.length;i++){
   const a=history[i-1],b=history[i];
   if(b.year!==a.year+1||![a.gdp,b.gdp,a.employment,b.employment].every(x=>finite(x)&&x>0))continue;
   const v={growth:100*(b.gdp/a.gdp-1),productivity:100*((b.gdp/b.employment)/(a.gdp/a.employment)-1),laborGrowth:100*(b.employment/a.employment-1)};
   if(Object.values(v).every(finite))changes.set(b.year,v);
  }
  const windows=[3,5,10],samples=[];
  for(const [year,fact] of changes){
   const past=Array.from({length:10},(_,i)=>changes.get(year-10+i));
   if(past.some(x=>!x))continue;
   const estimates=Object.fromEntries(windows.map(w=>[w,Object.fromEntries(keys.map(k=>[k,round(quantile(past.slice(-w).map(x=>x[k]),.5))]))]));
   samples.push({year,fact,estimates});
  }
  if(samples.length<9||samples.at(-1).year!==end||samples.slice(-4).some((x,i)=>x.year!==end-3+i))return unavailable("Недостаточно единой выборки: нужно не менее пяти ранних проверок и четыре последних последовательных года.");
  const training=samples.slice(0,-4),holdout=samples.slice(-4),recent=Array.from({length:10},(_,i)=>changes.get(end-9+i));
  if(recent.some(x=>!x))return unavailable("Последние десять годовых изменений неполны.");
  const baseline=plan.variants.find(x=>x.id==="central");
  if(!baseline)return unavailable("Нет базового сценария.");
  const mae=(rows,w,k)=>rows.reduce((a,x)=>a+Math.abs(x.estimates[w][k]-x.fact[k]),0)/rows.length;
  const results=keys.map(k=>{
   const range=fields.find(x=>x[0]===k),metrics=windows.map(window=>({window,trainMAE:mae(training,window,k),holdoutMAE:mae(holdout,window,k),estimate:round(quantile(recent.slice(-window).map(x=>x[k]),.5))}));
   const base=metrics.find(x=>x.window===10);
   // Prefer existing window on ties. Candidate selection never sees holdout.
   const selected=[...metrics].sort((a,b)=>a.trainMAE-b.trainMAE||b.window-a.window)[0];
   const accepted=selected.window!==10&&selected.trainMAE<base.trainMAE-1e-8&&selected.holdoutMAE<=base.holdoutMAE*.9&&selected.holdoutMAE<base.holdoutMAE-1e-8&&selected.estimate>=range[2]&&selected.estimate<=range[3];
   return {key:k,metrics,selectedWindow:selected.window,accepted,baseline:baseline.params[k],proposed:accepted?selected.estimate:baseline.params[k]};
  });
  const params={...baseline.params,...Object.fromEntries(results.map(x=>[x.key,x.proposed]))};
  const proposed=summary(calculate(plan.base,params));
  if(proposed.year!==end+plan.years)throw Error("Несогласованный горизонт калибровки.");
  return {state:"calculated",method:"rolling_current_vintage_train_holdout",trainingYears:training.map(x=>x.year),holdoutYears:holdout.map(x=>x.year),results,baseline:{params:baseline.params,summary:baseline.summary},experimental:{params,summary:proposed},adopted:false,note:"Медианы за 3, 5 и 10 лет оцениваются на одинаковых годах. Выбор окна — только на ранней выборке; допуск в экспериментальный вариант — снижение MAE последних четырёх лет не менее чем на 10% и допустимые границы. Использована текущая редакция статистики, не исторические версии данных. Малая выборка не доказывает превосходство; базовые сценарии и явная цель пользователя не изменяются."};
 }
 // Multi-horizon retrospective evaluation on the current vintage only.
 // All forecasts use observations at or before the origin; common origins
 // require a complete history and all three future outcomes.
 function developmentHorizonValidation(bases,plan,calculate){
  const unavailable=reason=>({state:"unavailable",reason});
  if(!Array.isArray(bases)||!Number.isInteger(plan?.base?.year)||typeof calculate!=="function")return unavailable("Нет сопоставимой базы.");
  const end=plan.base.year,history=bases.filter(x=>Number.isInteger(x.year)&&x.year>=end-30&&x.year<=end).sort((a,b)=>a.year-b.year);
  if(new Set(history.map(x=>x.year)).size!==history.length)return unavailable("Неоднозначные годы.");
  const valid=x=>x&&[x.gdp,x.employment].every(v=>Number.isFinite(v)&&v>0),by=new Map(history.map(x=>[x.year,x])),horizons=[1,3,5],origins=[],excluded=[];
  for(let origin=end-20;origin<=end-5;origin++){
   if(!Array.from({length:16},(_,i)=>by.get(origin-10+i)).every(valid)){excluded.push({origin,reason:"incomplete"});continue;}
   try{
    const past=history.filter(x=>x.year<=origin),results=[];
    for(const years of horizons){
     const actual=by.get(origin+years).gdp,p=developmentPlan(past,{endYear:null,years,target:null},origin,calculate);
     const lower=p.variants.find(x=>x.id==="lower").summary.gdp,central=p.variants.find(x=>x.id==="central").summary.gdp,upper=p.variants.find(x=>x.id==="upper").summary.gdp,flat=by.get(origin).gdp;
     if(![lower,central,upper,flat,actual].every(x=>Number.isFinite(x)&&x>0)||lower>central||central>upper)throw Error("Invalid result");
     const error=100*(central/actual-1),flatError=100*(flat/actual-1);
     if(!Number.isFinite(error)||!Number.isFinite(flatError))throw Error("Invalid error");
     results.push({years,actual,lower,central,upper,flat,error,flatError,inside:actual>=lower&&actual<=upper});
    }
    origins.push({origin,results});
   }catch{excluded.push({origin,reason:"calculation_unavailable"});}
  }
  if(origins.length<5)return unavailable("Не менее пяти общих исходных лет с полной историей и результатами через пять лет.");
  const metrics=horizons.map(years=>{
   const rows=origins.map(o=>o.results.find(r=>r.years===years)),mean=values=>values.reduce((a,b)=>a+b/values.length,0);
   return {years,count:rows.length,centralMAPE:mean(rows.map(r=>Math.abs(r.error))),flatMAPE:mean(rows.map(r=>Math.abs(r.flatError))),bias:mean(rows.map(r=>r.error)),insideCount:rows.filter(r=>r.inside).length};
  });
  if(metrics.some(r=>![r.centralMAPE,r.flatMAPE,r.bias].every(Number.isFinite)))return unavailable("Некорректные метрики.");
  return {state:"calculated",method:"rolling_current_vintage_common_origins",origins,excluded,metrics,adopted:false,note:"Ретроспективная проверка условных траекторий ВВП на общей выборке исходных лет. При каждом расчёте используются только годы до исходного включительно; сравнение — с неизменным ВВП. MAPE — средняя абсолютная процентная ошибка конечного ВВП. Попадание в диапазон не является вероятностью. Перекрывающиеся горизонты зависимы; текущая редакция статистики не воспроизводит сведения, доступные в прошлом. Параметры и целевой сценарий не изменяются."};
 }
 // Select a single growth estimator on early outcomes, then test it on
 // later origins. Embargo training outcomes that overlap the holdout.
 function developmentHorizonTournament(bases,plan,validation,calculate){
  const unavailable=reason=>({state:"unavailable",reason,adopted:false});
  if(validation?.state!=="calculated"||!Array.isArray(bases)||!Number.isInteger(plan?.base?.year)||!Array.isArray(validation.origins)||typeof calculate!=="function")return unavailable("Нет проверенной исторической выборки.");
  const end=plan.base.year,by=new Map(bases.filter(x=>Number.isInteger(x.year)&&x.year<=end).map(x=>[x.year,x])),windows=[3,5,10],horizons=[1,3,5];
  const origins=validation.origins.map(x=>x.origin);
  if(origins.length<12||new Set(origins).size!==origins.length||origins.some((x,i)=>!Number.isInteger(x)||x+5>end||i&&x<=origins[i-1]))return unavailable("Недостаточно общих исходных лет для раздельной проверки.");
  const holdout=origins.slice(-3),cutoff=holdout[0],training=origins.filter(y=>y+5<cutoff);
  if(training.length<4)return unavailable("Недостаточно ранних проверок без пересечения с контрольным периодом.");
  const used=[...training,...holdout],rows=[];
  for(const origin of used){
   const history=Array.from({length:11},(_,i)=>by.get(origin-10+i));
   if(history.some(x=>!x||!Number.isFinite(x.gdp)||x.gdp<=0||!Number.isFinite(x.employment)||x.employment<=0))return unavailable("Неполная история.");
   const growth=history.slice(1).map((x,i)=>100*(x.gdp/history[i].gdp-1)),base=history.at(-1);
   const rates=Object.fromEntries(windows.map(w=>[w,Math.round(quantile(growth.slice(-w),.5)*10)/10]));
   if(Object.values(rates).some(x=>!Number.isFinite(x)||x< -10||x>20))return unavailable("Темп вне границ модели.");
   for(const years of horizons){
    const actual=by.get(origin+years)?.gdp;
    if(!Number.isFinite(actual)||actual<=0)return unavailable("Нет контрольного наблюдения.");
    const errors=Object.fromEntries(windows.map(w=>[w,Math.abs(100*(base.gdp*(1+rates[w]/100)**years/actual-1))]));
    if(Object.values(errors).some(x=>!Number.isFinite(x)))return unavailable("Некорректная ошибка.");
    rows.push({origin,years,errors,flatError:Math.abs(100*(base.gdp/actual-1))});
   }
  }
  const mean=a=>a.reduce((s,x)=>s+x/a.length,0),metrics=windows.map(window=>{
   const train=rows.filter(x=>training.includes(x.origin)),test=rows.filter(x=>holdout.includes(x.origin));
   return {window,trainMAPE:mean(train.map(x=>x.errors[window])),holdoutMAPE:mean(test.map(x=>x.errors[window])),horizons:horizons.map(years=>({years,trainMAPE:mean(train.filter(x=>x.years===years).map(x=>x.errors[window])),holdoutMAPE:mean(test.filter(x=>x.years===years).map(x=>x.errors[window]))}))};
  });
  const baseline=metrics.find(x=>x.window===10),selected=[...metrics].sort((a,b)=>a.trainMAPE-b.trainMAPE||b.window-a.window)[0],flatMAPE=mean(rows.filter(x=>holdout.includes(x.origin)).map(x=>x.flatError));
  const accepted=selected.window!==10&&selected.trainMAPE<baseline.trainMAPE-1e-8&&selected.holdoutMAPE<baseline.holdoutMAPE-1e-8&&selected.holdoutMAPE<=baseline.holdoutMAPE*.9&&selected.holdoutMAPE<flatMAPE-1e-8&&selected.horizons.every((x,i)=>x.holdoutMAPE<=baseline.horizons[i].holdoutMAPE+1e-8);
  const central=plan.variants?.find(x=>x.id==="central");
  if(!central)return unavailable("Нет базовой траектории.");
  const latest=Array.from({length:11},(_,i)=>by.get(end-10+i));
  if(latest.some(x=>!x||!Number.isFinite(x.gdp)||x.gdp<=0))return unavailable("Нет последних десяти изменений.");
  const recent=latest.slice(1).map((x,i)=>100*(x.gdp/latest[i].gdp-1)),growth=Math.round(quantile(recent.slice(-selected.window),.5)*10)/10;
  let experimental=null;
  if(accepted&&Number.isFinite(growth)&&growth>=-10&&growth<=20){
   try{const params={...central.params,growth},result=summary(calculate(plan.base,params));if(result.year===end+plan.years)experimental={params,summary:result};}catch{}
  }
  return {state:"calculated",method:"current_vintage_embargoed_multi_horizon",training,holdout,embargoed:origins.filter(y=>!used.includes(y)),metrics,selectedWindow:selected.window,flatHoldoutMAPE:flatMAPE,accepted:!!experimental,experimental,adopted:false,note:"Выбор окна по ранней выборке, контроль по трём поздним исходным годам. Ранние конечные годы строго предшествуют контрольному периоду. Допуск экспериментального варианта: улучшение средней ошибки минимум на 10%, лучше неизменного ВВП и без ухудшения ни одного горизонта. Ошибки перекрывающихся горизонтов зависимы; использована текущая редакция данных. Это не доказательство будущего качества и не изменение заданной цели."};
 }
 // Prequential ensemble: only matured past forecasts can influence weights.
 function developmentAdaptiveForecast(bases,plan){
  const unavailable=reason=>({state:"unavailable",reason,adopted:false});
  const end=plan?.base?.year;
  if(!Array.isArray(bases)||!Number.isInteger(end))return unavailable("Нет сопоставимой исторической базы.");
  const history=bases.filter(r=>Number.isInteger(r.year)&&r.year>=end-35&&r.year<=end),valid=x=>Number.isFinite(x)&&x>0;
  if(new Set(history.map(r=>r.year)).size!==history.length||history.some(r=>!valid(r.gdp)))return unavailable("Неоднозначные или некорректные наблюдения ВВП.");
  const by=new Map(history.map(r=>[r.year,r.gdp])),horizons=[1,3,5],ids=["flat","median3","median5","median10"],mean=a=>a.reduce((s,v)=>s+v/a.length,0);
  function candidates(origin,h){
   const past=Array.from({length:11},(_,i)=>by.get(origin-10+i));
   if(!past.every(valid))return null;
   const changes=past.slice(1).map((x,i)=>100*(x/past[i]-1)),base=past.at(-1);
   if(!changes.every(Number.isFinite))return null;
   const values=[base,...[3,5,10].map(w=>base*(1+Math.max(-10,Math.min(20,quantile(changes.slice(-w),.5)))/100)**h)];
   return values.every(valid)?values:null;
  }
  const results=horizons.map(years=>{
   const records=[];
   for(let origin=end-25;origin+years<=end;origin++){
    const forecasts=candidates(origin,years),actual=by.get(origin+years);
    if(!forecasts||!valid(actual))continue;
    const errors=forecasts.map(x=>Math.abs(100*(x/actual-1)));
    if(errors.every(Number.isFinite))records.push({origin,outcomeYear:origin+years,actual,forecasts,errors});
   }
   function estimate(origin,forecasts){
    const training=records.filter(r=>r.outcomeYear<=origin).slice(-10);
    if(training.length<5)return null;
    const mae=ids.map((_,i)=>mean(training.map(r=>r.errors[i]))),raw=mae.map(x=>1/(1+x)),denom=raw.reduce((s,x)=>s+x,0),weights=raw.map(x=>x/denom),adaptive=forecasts.reduce((s,x,i)=>s+x*weights[i],0);
    if(!valid(adaptive)||!weights.every(x=>Number.isFinite(x)&&x>=0)||Math.abs(weights.reduce((s,x)=>s+x,0)-1)>1e-10)throw Error("Невязка весов прогноза.");
    return {adaptive,weights,training:training.map(r=>({origin:r.origin,outcomeYear:r.outcomeYear})),trainingMAPE:mae};
   }
   const evaluated=[];
   for(const r of records){
    const fit=estimate(r.origin,r.forecasts);
    if(!fit)continue;
    const error=x=>Math.abs(100*(x/r.actual-1)),equal=mean(r.forecasts);
    evaluated.push({...r,...fit,adaptiveError:error(fit.adaptive),equalError:error(equal)});
   }
   const latest=candidates(end,years),current=latest?estimate(end,latest):null;
   if(evaluated.length<5||!current)return {years,state:"unavailable",reason:"Недостаточно проверок с уже известными исходами."};
   const metrics=Object.fromEntries([...ids.map((id,i)=>[id,mean(evaluated.map(r=>r.errors[i]))]),["adaptive",mean(evaluated.map(r=>r.adaptiveError))],["equal",mean(evaluated.map(r=>r.equalError))]]);
   if(!Object.values(metrics).every(Number.isFinite))throw Error("Некорректные ошибки прогноза.");
   return {years,state:"calculated",metrics,count:evaluated.length,evaluated,current:{...current,origin:end,outcomeYear:end+years,forecasts:latest},beatsBaseline:metrics.adaptive<metrics.median10&&metrics.adaptive<metrics.flat};
  });
  return {state:results.some(r=>r.state==="calculated")?"calculated":"unavailable",reason:results.some(r=>r.state==="calculated")?null:"Недостаточно исторических наблюдений.",method:"matured_forecast_inverse_error_ensemble",ids,results,adopted:false,note:"Адаптивный ансамбль: неизменный ВВП и медианы темпов за 3, 5, 10 лет (границы −10…20%). Вес обратно пропорционален 1 плюс MAPE последних до десяти уже завершённых прогнозов того же горизонта; минимум пять. На каждом исходном году используются только результаты, конечный год которых уже наступил. Показатели сравниваются на одинаковых исходных годах с равновесным ансамблем и отдельными методами. Текущая редакция данных, а не архив публикаций на дату прогноза. Перекрывающиеся горизонты зависимы, выигрыш не гарантируется. Веса пересчитываются при обновлении ряда; пользовательская цель и базовые параметры не заменяются."};
 }
 // Monitor growth regimes and matured forecast errors without modifying the plan.
 function developmentForecastHealth(bases,plan,adaptive){
  const end=plan?.base?.year,unavailable=reason=>({state:"unavailable",reason,adopted:false});
  if(!Array.isArray(bases)||!Number.isInteger(end))return unavailable("Нет исторической базы.");
  const history=bases.filter(r=>Number.isInteger(r.year)&&r.year>=end-35&&r.year<=end),valid=x=>Number.isFinite(x)&&x>0,by=new Map(history.map(r=>[r.year,r.gdp])),mean=a=>a.reduce((s,x)=>s+x/a.length,0);
  if(by.size!==history.length||history.some(r=>!valid(r.gdp)))return unavailable("Неоднозначный ряд ВВП.");
  const median=a=>quantile(a,.5),close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
  function regime(origin){
   const values=Array.from({length:11},(_,i)=>by.get(origin-10+i));
   if(!values.every(valid))return null;
   const growth=values.slice(1).map((x,i)=>100*(x/values[i]-1));
   if(!growth.every(Number.isFinite))return null;
   const earlier=growth.slice(0,7),recent=growth.slice(7),old=median(earlier),now=median(recent),mad=median(earlier.map(x=>Math.abs(x-old))),threshold=Math.max(2,3*1.4826*mad),delta=now-old;
   return {origin,earlierYears:[origin-9,origin-3],recentYears:[origin-2,origin],earlierMedian:old,recentMedian:now,mad,threshold,delta,signal:Math.abs(delta)>=threshold?(delta>0?"upshift":"downshift"):"no_signal"};
  }
  const latest=regime(end);
  if(!latest)return unavailable("Нет десяти последовательных годовых изменений ВВП.");
  const regimes=[];
  for(let year=end-25;year<=end;year++){const r=regime(year);if(r)regimes.push(r);}
  const metrics=[];
  for(const years of [1,3,5]){
   const unavailableH={years,state:"unavailable",reason:"Нужно не менее восьми завершённых проверок."};
   const h=adaptive?.results?.find(x=>x.years===years);
   if(h?.state!=="calculated"||!Array.isArray(h.evaluated)){metrics.push(unavailableH);continue;}
   const rows=h.evaluated;
   if(rows.some((r,i)=>!Number.isInteger(r.origin)||r.outcomeYear!==r.origin+years||r.outcomeYear>end||(i>0&&r.origin<=rows[i-1].origin)||!valid(r.actual)||!valid(r.adaptive)||!close(r.actual,by.get(r.outcomeYear))||!Array.isArray(r.forecasts)||r.forecasts.length!==4||!r.forecasts.every(valid)||!close(r.forecasts[0],by.get(r.origin))||!close(r.adaptiveError,Math.abs(100*(r.adaptive/r.actual-1)))||!Array.isArray(r.training)||r.training.some(t=>!Number.isInteger(t.origin)||t.outcomeYear!==t.origin+years||t.outcomeYear>r.origin)))throw Error("Несогласованные исходы прогнозов.");
   function check(asOf){
    const past=rows.filter(r=>r.outcomeYear<=asOf);
    if(past.length<8)return null;
    const window=past.slice(-13),recent=window.slice(-3),earlier=window.slice(0,-3),err=(r,i)=>Math.abs(100*(r.forecasts[i]/r.actual-1));
    const priorMAE=mean(earlier.map(r=>r.adaptiveError)),recentMAE=mean(recent.map(r=>r.adaptiveError)),flatMAE=mean(recent.map(r=>err(r,0))),medianMAE=mean(recent.map(r=>err(r,3))),threshold=Math.max(priorMAE+2,priorMAE*1.5),degraded=recentMAE>=threshold,underperforms=recentMAE>Math.min(flatMAE,medianMAE)+1;
    return {asOf,earlierOutcomes:earlier.map(r=>r.outcomeYear),recentOutcomes:recent.map(r=>r.outcomeYear),priorMAE,recentMAE,flatMAE,medianMAE,threshold,degraded,underperforms,review:degraded||underperforms};
   }
   const current=check(end);
   if(!current){metrics.push(unavailableH);continue;}
   const monitoring=rows.map(r=>check(r.outcomeYear)).filter(Boolean);
   metrics.push({years,state:"calculated",current,monitoring});
  }
  const signals=[];
  if(latest.signal!=="no_signal")signals.push({id:"growth_shift",year:end,direction:latest.signal});
  for(const h of metrics)if(h.state==="calculated"&&h.current.review)signals.push({id:"forecast_review",years:h.years,year:end});
  return {state:"calculated",baseYear:end,regime:latest,regimes,metrics,signals,reviewRequired:signals.length>0,adopted:false,note:"Диагностические сигналы, не статистически доказанные структурные разрывы. Медиана роста за последние три года сравнивается с предыдущими семью; порог — максимум 2 п.п. и трёх масштабированных MAD. Для каждого горизонта сравниваются MAPE последних трёх завершённых прогнозов и пяти–десяти предшествующих; ухудшение — не менее 2 п.п. и в 1,5 раза, либо отставание от лучшей из двух баз на 1 п.п. Все ошибки доступны к указанному году; используется текущая редакция статистики, не исторические публикации. Перекрывающиеся горизонты зависимы. Пороги условны, сигнал требует проверки; параметры и цель не изменяются."};
 }
 // Investment financing stress test: distinguish nominal observed shares
 // from a hypothetical budget denominated in constant-price GDP.
 function developmentInvestmentSensitivity(bases,plan,calculate){
  const v=plan?.variants?.find(x=>x.id==="target")||plan?.variants?.find(x=>x.id==="central");
  if(!v||!Array.isArray(bases)||!Number.isInteger(plan.base?.year)||!Number.isInteger(plan.years)||plan.years<1||plan.years>15||typeof calculate!=="function")return {state:"unavailable",reason:"Нет сопоставимых условий инвестиционной модели."};
  const finite=Number.isFinite,close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b)),round=x=>Math.round(x*10)/10;
  const observed=bases.filter(x=>Number.isInteger(x.year)&&x.year>=plan.base.year-9&&x.year<=plan.base.year).sort((a,b)=>a.year-b.year);
  if(new Set(observed.map(x=>x.year)).size!==observed.length)throw Error("Неоднозначная историческая база.");
  const nominal=observed.filter(x=>finite(x.investment)&&x.investment>=0&&x.investment<=100).map(x=>({year:x.year,share:x.investment}));
  const nominalReference=nominal.length>=3?{observations:nominal,low:quantile(nominal.map(x=>x.share),.25),median:quantile(nominal.map(x=>x.share),.5),high:quantile(nominal.map(x=>x.share),.75),usedAsRealBudget:false}:null;
  const ratios=[2,3,4],depreciations=[3,5,7],budgets=[15,20,25,30],results=[];
  for(const capitalRatio of ratios)for(const depreciation of depreciations){
   const impliedRequired=Math.max(0,capitalRatio*(v.params.growth+depreciation));
   // With constant growth and K/Y this ratio is exactly the required
   // percentage of the previous period's GDP, not nominal GFCF / GDP.
   for(const budget of budgets){
    const params={...v.params,capitalRatio,depreciation,budget},rows=calculate(plan.base,params);
    if(!Array.isArray(rows)||rows.length!==plan.years||rows.some((r,i)=>{
     const prev=i?rows[i-1].gdp:plan.base.gdp;
     return r.year!==plan.base.year+i+1||![r.gdp,r.required,r.budget,r.gap].every(finite)||prev<=0||r.gdp<=0||!close(r.required,prev*impliedRequired/100)||!close(r.budget,prev*budget/100)||!close(r.gap,Math.max(0,r.required-r.budget));
    }))throw Error("Не согласован баланс инвестиционных потребностей.");
    const out=summary(rows);
    if(!close(out.gdp,v.summary.gdp)||!close(out.laborGap,v.summary.laborGap))throw Error("Изменены несопоставимые цели сценария.");
    results.push({capitalRatio,depreciation,budget,requiredBudget:impliedRequired,gap:out.gap,investment:out.investment,within:rows.every(r=>close(r.gap,0))});
   }
  }
  const growthCeiling=capitalRatio=>depreciation=>budget=>budget/capitalRatio-depreciation;
  const thresholds=ratios.flatMap(capitalRatio=>depreciations.map(depreciation=>{
   const requiredBudget=Math.max(0,capitalRatio*(v.params.growth+depreciation));
   return {capitalRatio,depreciation,requiredBudget,coveredBudgets:budgets.filter(b=>b>=requiredBudget-1e-8),growthAtBaseBudget:growthCeiling(capitalRatio)(depreciation)(v.params.budget)};
  }));
  const baseThreshold=Math.max(0,v.params.capitalRatio*(v.params.growth+v.params.depreciation));
  return {state:"calculated",reference:v.id,rate:v.params.growth,baseThreshold,nominalReference,thresholds,results,assumptions:{ratios,depreciations,budgets},note:"36 условных комбинаций капиталоёмкости, выбытия и реального инвестиционного бюджета. Порог равен max(0, K/ВВП × (рост + выбытие)) в процентах ВВП предыдущего года. Номинальная доля валового накопления показана только справочно и не используется как реальный бюджет. Выбытие, капиталоёмкость и бюджеты — допущения; это не оценка фактического капитала, не доказанное финансирование и не оптимальный рост."};
 }
 // Compare fixed demand compositions under identical exogenous stress cases.
 function developmentSectorRobustness(matrix,mix,calculate){
  if(mix?.state!=="calculated"||!Array.isArray(mix.variants)||mix.variants.length!==4||!Array.isArray(matrix?.names)||!matrix.names.length||typeof calculate!=="function")return {state:"unavailable",reason:"Нет сопоставимых структур спроса."};
  const finite=Number.isFinite,close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b)),sum=a=>a.reduce((x,y)=>x+y,0);
  const base=mix.variants.find(x=>x.id==="uniform")?.params;
  if(!base||!Number.isInteger(base.years)||base.years<1||base.years>15||!["spare","investment","importLimit","capitalRatio","depreciation"].every(k=>finite(base[k])&&base[k]>=0)||!finite(mix.target)||mix.target<0)throw Error("Некорректная база стресс-теста.");
  const cases=[
   {id:"base",title:"Исходные условия",spare:1,investment:1,importLimit:1},
   {id:"capacity",title:"Снижение резерва мощностей на 40%",spare:.6,investment:1,importLimit:1},
   {id:"import",title:"Снижение импортного лимита на 50%",spare:1,investment:1,importLimit:.5},
   {id:"investment",title:"Снижение инвестиций на 50%",spare:1,investment:.5,importLimit:1},
   {id:"combined",title:"Совместный стресс",spare:.6,investment:.5,importLimit:.5}
  ];
  if(new Set(mix.variants.map(x=>x.id)).size!==4||!["uniform","import","capacity","combined"].every(id=>mix.variants.some(x=>x.id===id)))throw Error("Неоднозначные варианты спроса.");
  const variants=mix.variants.map(v=>{
   if(!v.params||!["years","spare","investment","importLimit","capitalRatio","depreciation","allocation"].every(k=>v.params[k]===base[k])||!Array.isArray(v.params.growth)||v.params.growth.length!==matrix.names.length)throw Error("Несопоставимые исходные ограничения.");
   const results=cases.map(c=>{
    const params={...v.params,spare:base.spare*c.spare,investment:base.investment*c.investment,importLimit:base.importLimit*c.importLimit};
    const rows=calculate(matrix,params);
    if(!Array.isArray(rows)||rows.length!==base.years||rows.some((r,i)=>r.year!==i+1||![r.alpha,r.demand,r.actualDemand,r.actualImport,r.investment].every(finite)||r.alpha<0||r.alpha>1||r.demand<0||r.actualDemand<0||r.actualImport<0||r.investment<0||!close(r.actualDemand,r.alpha*r.demand)||r.actualImport>params.importLimit+1e-8*Math.max(1,params.importLimit)||r.investment>params.investment+1e-8*Math.max(1,params.investment)||!Array.isArray(r.groups)||r.groups.length!==matrix.names.length||r.groups.some((g,j)=>g.name!==matrix.names[j]||![g.realized,g.available,g.invest].every(finite)||g.realized<0||g.available<0||g.invest<0||g.realized>g.available+1e-8*Math.max(1,g.available))||!close(sum(r.groups.map(g=>g.invest)),r.investment)))throw Error("Невязка стресс-теста.");
    const last=rows.at(-1);
    if(!close(last.demand,mix.target))throw Error("Изменена общая конечная цель.");
    const bottlenecks=[...new Set(rows.flatMap(r=>r.groups.filter(g=>g.binding).map(g=>g.name)))];
    return {id:c.id,params:{spare:params.spare,investment:params.investment,importLimit:params.importLimit},terminalRealized:last.actualDemand,terminalFraction:last.alpha,minimumFraction:Math.min(...rows.map(r=>r.alpha)),cumulativeRealized:sum(rows.map(r=>r.actualDemand)),terminalImport:last.actualImport,investment:sum(rows.slice(0,-1).map(r=>r.investment)),bottlenecks,importLimited:rows.some(r=>r.importBinding===true)};
   });
   const baseline=results[0];
   if(!close(baseline.terminalRealized,v.summary.terminalRealized))throw Error("Не воспроизведён исходный сценарий.");
   return {id:v.id,title:v.title,results,worstTerminal:Math.min(...results.map(x=>x.terminalRealized)),worstFraction:Math.min(...results.map(x=>x.minimumFraction)),worstCases:results.filter(x=>close(x.terminalRealized,Math.min(...results.map(y=>y.terminalRealized)))).map(x=>x.id)};
  });
  const best=Math.max(...variants.map(x=>x.worstTerminal)),preferred=variants.filter(x=>close(x.worstTerminal,best)).map(x=>x.id);
  const uniform=variants.find(x=>x.id==="uniform");
  return {state:"calculated",target:mix.target,cases,variants,preferred,gainVsUniform:best-uniform.worstTerminal,objective:"maximin_terminal_realized_demand",note:"20 расчётов: четыре фиксированные структуры спроса при пяти условных наборах ограничений. Выбор по максимальному реализованному спросу в худшем из проверенных случаев. Стрессы заданы заранее, не вероятности и не прогноз; резерв, импорт и инвестиции условны. Нет доказательства устойчивости вне этих случаев, общего оптимума или выполнимости государственного плана."};
 }
 // Historical corporate trajectories at a common national calendar endpoint.
 // Keep each physical metric and verified source identity separate.
 function developmentEnterpriseHistory(data,enterprises,plan,closedYear){
  const v=plan?.variants?.find(x=>x.id==="target")||plan?.variants?.find(x=>x.id==="central");
  if(data?.schema!=="iv-physical-v1"||!Array.isArray(data.companies)||!Array.isArray(enterprises?.rows)||!v||!Number.isInteger(plan.base?.year)||!Number.isInteger(plan.years)||!Number.isInteger(closedYear))return {state:"unavailable",reason:"Нет сопоставимого корпоративного архива."};
  const end=plan.base.year+plan.years,finite=Number.isFinite,rows=[],excluded=[];
  if(!Number.isInteger(end)||plan.years<1||plan.years>15||!finite(v.params.growth)||v.params.growth< -10||v.params.growth>20||new Set(data.companies.map(c=>c.id)).size!==data.companies.length)throw Error("Некорректная цель или корпоративный архив.");
  for(const c of data.companies){
   if(!Array.isArray(c.metrics)||!Array.isArray(c.rows)||typeof c.scope!=="string"||!c.scope||new Set(c.metrics.map(m=>m.id)).size!==c.metrics.length||new Set(c.rows.map(r=>r.year)).size!==c.rows.length)throw Error("Неоднозначный корпоративный ряд.");
   for(const metric of c.metrics){
    const id=c.id+"-"+metric.id,refs=enterprises.rows.filter(r=>r.id===id);
    const ref=refs[0];
    const valid=refs.length===1&&ref.scope===c.scope&&ref.unit===metric.unit&&Number.isInteger(ref.year)&&ref.year<=closedYear&&end>ref.year&&end-ref.year<=20;
    if(!valid){excluded.push({id,reason:"missing_comparable_endpoint"});continue;}
    const points=c.rows.filter(r=>Number.isInteger(r.year)&&r.year<=ref.year&&r.year<=closedYear&&(r.verification??c.verification)==="source_rechecked"&&finite(r[metric.id])&&r[metric.id]>0&&typeof (r.source??c.source)==="string"&&/^https:\/\//.test(r.source??c.source)).sort((a,b)=>a.year-b.year).map(r=>({year:r.year,value:r[metric.id],source:r.source??c.source,reference:r.reference??c.page??null}));
    if(!points.length||points.at(-1).year!==ref.year||Math.abs(points.at(-1).value-ref.base)>1e-9*Math.max(1,ref.base)){excluded.push({id,reason:"verified_anchor_mismatch"});continue;}
    const rates=[];
    for(let i=1;i<points.length;i++)if(points[i].year===points[i-1].year+1)rates.push({year:points[i].year,rate:100*(points[i].value/points[i-1].value-1)});
    const median=rates.length>=3?quantile(rates.map(x=>x.rate),.5):null;
    const years=end-ref.year,target=ref.base*(1+v.params.growth/100)**years;
    const historic=median===null?null:ref.base*(1+median/100)**years;
    if(!finite(target)||historic!==null&&!finite(historic))throw Error("Некорректная корпоративная траектория.");
    rows.push({id,company:c.id,title:ref.title,unit:ref.unit,scope:ref.scope,baseYear:ref.year,base:ref.base,endYear:end,years,points,rates,median,target,historic,difference:historic===null?null:target-historic,newerUnverified:ref.newerUnverified,capacityVerified:false,supplyLinksVerified:false});
   }
  }
  return {state:rows.length?"calculated":"unavailable",reference:v.id,rate:v.params.growth,endYear:end,rows,excluded,note:"Физические показатели сверяются с последним подтверждённым корпоративным наблюдением. Используются только годы с документальной сверкой; вторичные неподтверждённые оригиналом данные исключены. Историческая медиана показана при наличии минимум трёх последовательных годовых изменений. Целевой и исторический варианты доводятся до одного календарного года; разрыв между ними не означает дефицит мощностей. Не складывать разные единицы и корпоративные контуры. Контракты, материальные потоки и установленная мощность предприятий не установлены."};
 }
 // Terminal-period demand allocation with a fixed commissioned capacity calendar.
 // Use the existing primal/dual-certified LP solver. No fictional firm links.
 function developmentChainAllocation(matrix,mix,solve){
  const v=mix?.variants?.find(x=>x.id==="uniform"),last=v?.rows?.at(-1),n=matrix?.names?.length;
  if(mix?.state!=="calculated"||!last||typeof solve!=="function"||!Number.isInteger(n)||n<1||n>25)return {state:"unavailable",reason:"Нет сопоставимого расчётного календаря мощностей."};
  const f=Number.isFinite,valid=x=>f(x)&&x>=0,sum=a=>a.reduce((x,y)=>x+y,0),dot=(a,b)=>sum(a.map((x,i)=>x*b[i])),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(new Set(matrix.names).size!==n||![matrix.demand,matrix.imports].every(a=>Array.isArray(a)&&a.length===n&&a.every(valid))||matrix.demand.some(x=>x<=0)||!Array.isArray(matrix.effects)||matrix.effects.length!==n||matrix.effects.some(a=>!Array.isArray(a)||a.length!==n||!a.every(valid))||!Array.isArray(last.groups)||last.groups.length!==n||!valid(v.params.importLimit)||!valid(mix.target)||!last.groups.every((g,i)=>g.name===matrix.names[i]&&valid(g.demand)&&valid(g.available)&&valid(g.required)))throw Error("Несопоставимые ресурсы последнего периода.");
  const coeff=matrix.effects.map(a=>a.map((x,j)=>x/matrix.demand[j])),imp=matrix.imports.map((x,j)=>x/matrix.demand[j]);
  const demand=last.groups.map(g=>g.demand),capacity=last.groups.map(g=>g.available),limit=v.params.importLimit;
  const need=coeff.map(a=>dot(a,demand)),needImport=dot(imp,demand),target=sum(demand);
  if(!close(target,mix.target)||!need.every((x,i)=>close(x,last.groups[i].required))||!close(needImport,last.requiredImport))throw Error("Не воспроизведены потребности межотраслевого баланса.");
  const labor=v.params.labor??null;
  if(labor!==null&&(!valid(labor.cap)||labor.cap>1e9||!f(labor.productivity)||labor.productivity< -10||labor.productivity>20||!Array.isArray(labor.intensity)||labor.intensity.length!==n||labor.intensity.some(x=>!valid(x)||x>1e6)||!Number.isInteger(last.year)||last.year<1||last.year>15))throw Error("Некорректное трудовое ограничение.");
  const laborCoeff=labor?matrix.names.map((_,j)=>sum(coeff.map((r,k)=>r[j]*labor.intensity[k]))/(1+labor.productivity/100)**last.year):null;
  const needLabor=labor?dot(laborCoeff,demand):null;
  if(labor&&(!laborCoeff.every(valid)||!valid(last.requiredLabor)||!close(needLabor,last.requiredLabor)))throw Error("Не воспроизведено трудовое ограничение.");
  const suppliers=matrix.names.map((name,i)=>({name,i,required:need[i],available:capacity[i],pressure:need[i]/Math.max(1e-9,capacity[i])})).filter(x=>x.required>0).sort((a,b)=>b.pressure-a.pressure||a.i-b.i).slice(0,3);
  const cases=[{id:"base",title:"Исходный календарь",caps:[...capacity],importLimit:limit,affected:[]},{id:"import",title:"Импортный лимит −50%",caps:[...capacity],importLimit:limit*.5,affected:[]}];
  for(const x of suppliers)cases.push({id:"supplier-"+x.i,title:"Мощность: "+x.name+" −30%",caps:capacity.map((a,i)=>i===x.i?a*.7:a),importLimit:limit,affected:[x.name]});
  cases.push({id:"joint",title:"Совместное ограничение",caps:capacity.map((a,i)=>suppliers.some(x=>x.i===i)?a*.7:a),importLimit:limit*.5,affected:suppliers.map(x=>x.name)});
  const identity=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:0)),A=[...coeff,imp,...(labor?[laborCoeff]:[]),...identity],objective=Array(n).fill(1);
  function optimize(caps,importLimit){
   const b=[...caps,importLimit,...(labor?[labor.cap]:[]),...demand],r=solve(A,b,objective,{fast:true});
   if(!Array.isArray(r?.x)||r.x.length!==n||!r.x.every(valid)||!Array.isArray(r.dual)||r.dual.length!==b.length||r.dual.some(x=>!f(x)||x< -1e-7)||!f(r.objective)||!f(r.dualObjective)||!f(r.gap)||r.gap<0||!close(r.objective,sum(r.x))||!close(r.dualObjective,dot(r.dual,b))||!close(r.objective,r.dualObjective)||A.some((a,i)=>dot(a,r.x)>b[i]+1e-6*Math.max(1,b[i]))||objective.some((x,j)=>sum(A.map((a,i)=>a[j]*r.dual[i]))<x-1e-6))throw Error("Не подтверждена допустимость или оптимальность распределения.");
   return r;
  }
  const results=cases.map(c=>{
   const alpha=Math.min(1,needImport>0?c.importLimit/needImport:1,labor&&needLabor>0?labor.cap/needLabor:1,...need.map((x,i)=>x>0?c.caps[i]/x:1));
   const proportional=demand.map(x=>x*alpha),r=optimize(c.caps,c.importLimit),realized=sum(r.x),proportionalTotal=sum(proportional);
   if(realized+1e-6*Math.max(1,target)<proportionalTotal)throw Error("Равномерное распределение не воспроизведено.");
   const output=coeff.map(a=>dot(a,r.x)),imports=dot(imp,r.x),reliefLimit=c.importLimit+(limit-c.importLimit)*.5;
   // Counterfactual availability, not domestic substitution or a production plan.
   const relief=reliefLimit>c.importLimit?optimize(c.caps,reliefLimit):null;
   const sectors=matrix.names.map((name,j)=>({name,target:demand[j],proportional:proportional[j],allocated:r.x[j],unmet:Math.max(0,demand[j]-r.x[j]),requiredOutput:need[j],output:output[j],capacity:c.caps[j],shadow:r.dual[j]}));
   const resource=(used,cap,shadow)=>({used,cap,remaining:Math.max(0,cap-used),atLimit:Math.abs(cap-used)<=1e-6*Math.max(1,cap),shadow});
   const resourceDiagnostics={capacity:sectors.map((z,j)=>({name:z.name,...resource(z.output,z.capacity,r.dual[j])})),imports:resource(imports,c.importLimit,r.dual[n]),labor:labor?resource(dot(laborCoeff,r.x),labor.cap,r.dual[n+1]):null};
   return {id:c.id,title:c.title,affected:c.affected,importLimit:c.importLimit,proportional:proportionalTotal,allocated:realized,gain:Math.max(0,realized-proportionalTotal),imports,laborUsed:labor?dot(laborCoeff,r.x):null,laborLimit:labor?labor.cap:null,unmet:Math.max(0,target-realized),dualGap:r.gap,importShadow:r.dual[n],resourceDiagnostics,relief:relief?{limit:reliefLimit,allocated:sum(relief.x),gain:Math.max(0,sum(relief.x)-realized),laborUsed:labor?dot(laborCoeff,relief.x):null}:null,sectors};
  });
  return {state:"calculated",target,reference:"uniform",period:last.year,laborConstrained:labor!==null,suppliers,results,objective:"maximum_terminal_additional_final_demand",note:"Распределение дополнительного конечного спроса последнего периода при фиксированном ранее рассчитанном календаре мощностей. Верхняя граница спроса каждой группы неизменна. Проверка прямой и двойственной задач подтверждает оптимальность только данной линейной задачи. Стрессы условны; частичное восстановление импортного лимита — контрфактическая проверка доступности, а не технологическое импортозамещение. Баланс в стоимостных единицах базового года, не физические поставки и не договоры предприятий. При наличии трудового ограничения оно сохраняется во всех стрессах, включая частичное восстановление импорта. Не прогноз ВВП и не оптимизация всего горизонта."};
 }
 // Explicit counterfactual substitution of import costs by domestic output.
 function developmentSupplySubstitution(matrix,mix,solve,p){
  const v=mix?.variants?.find(x=>x.id==="uniform"),last=v?.rows?.at(-1),n=matrix?.names?.length;
  const unavailable=reason=>({state:"unavailable",reason,technologyVerified:false,jointFeasibility:"not_established"});
  if(mix?.state!=="calculated"||!last||typeof solve!=="function"||!Number.isInteger(n)||n<1||n>25)return unavailable("Нет проверенного календаря мощностей.");
  const valid=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((x,y)=>x+y,0),dot=(a,b)=>sum(a.map((x,i)=>x*b[i])),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(!p||![p.consumer,p.supplier,p.disrupted].every(x=>Number.isInteger(x)&&x>=0&&x<n)||![p.importCut,p.capacityCut,p.share].every(x=>valid(x)&&x<=100)||!valid(p.factor)||p.factor<0.1||p.factor>10)throw Error("Некорректные предпосылки замещения.");
  if(new Set(matrix.names).size!==n||![matrix.demand,matrix.imports].every(a=>Array.isArray(a)&&a.length===n&&a.every(valid))||matrix.demand.some(x=>x<=0)||!Array.isArray(matrix.effects)||matrix.effects.length!==n||matrix.effects.some(a=>!Array.isArray(a)||a.length!==n||!a.every(valid))||!valid(v.params.importLimit)||last.groups?.length!==n||last.groups.some((g,j)=>g.name!==matrix.names[j]||!valid(g.demand)||!valid(g.available)))throw Error("Некорректные исходные ресурсы.");
  const coeff=matrix.effects.map(a=>a.map((x,j)=>x/matrix.demand[j])),imp=matrix.imports.map((x,j)=>x/matrix.demand[j]),demand=last.groups.map(g=>g.demand),caps=last.groups.map(g=>g.available),target=sum(demand),limit=v.params.importLimit;
  const shocked=caps.map((x,j)=>j===p.disrupted?x*(1-p.capacityCut/100):x),importLimit=limit*(1-p.importCut/100),zScale=Math.max(1,imp[p.consumer]*demand[p.consumer]);
  function optimize(id,capacity,ceiling,share){
   const A=[],b=[],row=()=>Array(n+1).fill(0),add=(a,z)=>{const scale=Math.max(1,z,...a.map(Math.abs));A.push(a.map(x=>x/scale));b.push(z/scale);};
   for(let j=0;j<n;j++){const a=row();a[j]=1;add(a,1);}
   for(let i=0;i<n;i++){const a=row();for(let j=0;j<n;j++)a[j]=coeff[i][j]*demand[j];if(i===p.supplier)a[n]=zScale*p.factor;add(a,capacity[i]);}
   const imports=row();for(let j=0;j<n;j++)imports[j]=imp[j]*demand[j];imports[n]=-zScale;add(imports,ceiling);
   const bound=row();bound[n]=zScale;bound[p.consumer]=-imp[p.consumer]*demand[p.consumer]*share/100;add(bound,0);
   const objective=[...demand.map(x=>x/Math.max(1,target)),0],r=solve(A,b,objective,{signed:true,fast:true});
   if(r?.x?.length!==n+1||!r.x.every(valid)||r.dual?.length!==b.length||r.dual.some(x=>!Number.isFinite(x)||x< -1e-7)||![r.objective,r.dualObjective,r.gap].every(Number.isFinite)||!close(r.objective,dot(objective,r.x))||!close(r.dualObjective,dot(r.dual,b))||!close(r.objective,r.dualObjective)||A.some((a,i)=>dot(a,r.x)>b[i]+1e-6)||objective.some((x,j)=>sum(A.map((a,i)=>a[j]*r.dual[i]))<x-1e-7))throw Error("Не подтверждён оптимум поставок.");
   const realized=demand.map((x,j)=>x*r.x[j]),substituted=zScale*r.x[n],grossImports=dot(imp,realized),netImports=Math.max(0,grossImports-substituted),outputs=coeff.map(a=>dot(a,realized));outputs[p.supplier]+=p.factor*substituted;
   if(realized.some((x,j)=>x>demand[j]+1e-6*Math.max(1,demand[j]))||substituted>imp[p.consumer]*realized[p.consumer]*share/100+1e-6*Math.max(1,grossImports)||grossImports-substituted< -1e-6*Math.max(1,grossImports)||netImports>ceiling+1e-6*Math.max(1,ceiling)||outputs.some((x,j)=>x>capacity[j]+1e-6*Math.max(1,capacity[j])))throw Error("Невязка исходных ограничений поставок.");
   return {id,realized:sum(realized),unmet:Math.max(0,target-sum(realized)),grossImports,netImports,substituted,extraDomesticOutput:p.factor*substituted,importLimit:ceiling,dualGap:r.gap,sectors:matrix.names.map((name,j)=>({name,target:demand[j],realized:realized[j],output:outputs[j],capacity:capacity[j]}))};
  }
  const base=optimize("base",caps,limit,0),shock=optimize("shock",shocked,importLimit,0),recovery=optimize("substitution",shocked,importLimit,p.share),lost=Math.max(0,base.realized-shock.realized),gain=Math.max(0,recovery.realized-shock.realized);
  if(shock.realized>base.realized+1e-6*Math.max(1,target)||recovery.realized+1e-6*Math.max(1,target)<shock.realized)throw Error("Невязка сравнительной оценки.");
  return {state:"calculated",period:last.year,target,assumptions:{...p},consumer:matrix.names[p.consumer],supplier:matrix.names[p.supplier],disrupted:matrix.names[p.disrupted],base,shock,recovery,lost,gain,technologyVerified:false,jointFeasibility:"not_established",note:"Последний период фиксированного инвестиционного календаря. Замещение допускается только для условной доли импортных затрат, связанных с конечным спросом выбранной группы; вместо них резервируется дополнительный отечественный выпуск выбранного поставщика по заданному стоимостному коэффициенту. Коэффициент не подтверждён технологически; нет повторного расчёта входов замещающего производства, труда, финансирования или переноса мощностей между периодами. Это иллюстрация потенциального замещения в ценах баланса 2021 г., не реальные физические поставки и не доказательство импортозамещения. Объём замещения при равном спросе не минимизируется."};
 }
 // Rank individual supplier-group outages and screen hypothetical replacements.
 function developmentSupplyNetwork(matrix,mix,solve,p){
  const n=matrix?.names?.length,v=mix?.variants?.find(x=>x.id==="uniform"),last=v?.rows?.at(-1);
  if(mix?.state!=="calculated"||!last||!Number.isInteger(n)||n<1||n>25||typeof solve!=="function")return {state:"unavailable",reason:"Нет проверенного отраслевого календаря."};
  const valid=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((s,x)=>s+x,0),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(!p||![p.consumer,p.disrupted].every(x=>Number.isInteger(x)&&x>=0&&x<n)||![p.capacityCut,p.importCut,p.share].every(x=>valid(x)&&x<=100)||!valid(p.factor)||p.factor<.1||p.factor>10||!Array.isArray(matrix.flows)||matrix.flows.length!==n||matrix.flows.some(r=>!Array.isArray(r)||r.length!==n||!r.every(valid))||matrix.output?.length!==n||matrix.output.some(x=>!valid(x)||x===0))throw Error("Некорректная сеть или условия.");
  const input=matrix.names.map((_,j)=>sum(matrix.flows.map(r=>r[j]))),sales=matrix.flows.map(sum),edges=[];
  for(let i=0;i<n;i++)for(let j=0;j<n;j++)if(matrix.flows[i][j]>0)edges.push({supplier:i,consumer:j,value:matrix.flows[i][j],purchaseShare:matrix.flows[i][j]/input[j],salesShare:matrix.flows[i][j]/sales[i],coefficient:matrix.flows[i][j]/matrix.output[j]});
  const outages=[],alternatives=[];let baseline=null,shock=null;
  for(let i=0;i<n;i++){
   const r=developmentSupplySubstitution(matrix,mix,solve,{...p,disrupted:i,supplier:i,importCut:0,share:0});
   if(r.state!=="calculated")throw Error("Не подтверждён отдельный стресс.");
   if(baseline===null)baseline=r.base.realized;
   if(!close(baseline,r.base.realized))throw Error("Разные исходные планы.");
   const losses=r.base.sectors.map((a,j)=>({name:a.name,change:r.shock.sectors[j].realized-a.realized})).sort((a,b)=>a.change-b.change);
   outages.push({i,name:matrix.names[i],lost:r.lost,realized:r.shock.realized,largestReductions:losses.filter(x=>x.change< -1e-6).slice(0,3)});
   const q=developmentSupplySubstitution(matrix,mix,solve,{...p,supplier:i});
   if(q.state!=="calculated"||!close(q.base.realized,baseline))throw Error("Не подтверждён вариант замещения.");
   if(shock===null)shock=q.shock.realized;
   if(!close(shock,q.shock.realized))throw Error("Разные исходные стрессы.");
   alternatives.push({i,name:matrix.names[i],gain:q.gain,realized:q.recovery.realized,substituted:q.recovery.substituted,extraOutput:q.recovery.extraDomesticOutput,observedDirectFlow:matrix.flows[i][p.consumer],purchaseShare:input[p.consumer]?matrix.flows[i][p.consumer]/input[p.consumer]:null});
  }
  outages.sort((a,b)=>b.lost-a.lost||a.i-b.i);alternatives.sort((a,b)=>b.gain-a.gain||a.i-b.i);
  const incoming=edges.filter(e=>e.consumer===p.consumer).sort((a,b)=>b.purchaseShare-a.purchaseShare||a.supplier-b.supplier);
  return {state:"calculated",period:last.year,assumptions:{...p},names:[...matrix.names],baseline,shock,edges,incoming,outages,alternatives,technologyVerified:false,enterpriseNetworkEstablished:false,jointFeasibility:"not_established",note:"Сеть прямых потоков отечественной продукции баланса 2021 г. (млн руб.), включая внутригрупповые потоки. Рейтинг потерь дополнительного конечного спроса (млрд руб.) при одинаковом снижении мощности каждой группы по отдельности, без импортного шока. Альтернативы: один общий импортный и производственный стресс, перебор каждой группы как гипотетического заместителя при одинаковом заданном коэффициенте. Наличие прямого потока не доказывает пригодность технологии или поставщика. Перераспределение спроса может увеличить выпуск отдельных групп; не моделируются реальные контракты, каскадные остановки и предприятия поимённо. Это не подтверждённые альтернативные цепочки снабжения."};
 }
 // Exhaustive single-group vulnerability and conditional restoration screen.
 function developmentSupplyCriticality(matrix,mix,solve,p={cut:30,importCut:50}){
  const v=mix?.variants?.find(x=>x.id==="uniform"),last=v?.rows?.at(-1),n=matrix?.names?.length;
  const unavailable=reason=>({state:"unavailable",reason,enterpriseLinksEstablished:false,jointFeasibility:"not_established"});
  if(mix?.state!=="calculated"||!last||typeof solve!=="function"||!Number.isInteger(n)||n<1||n>25)return unavailable("Нет проверенного отраслевого календаря.");
  const valid=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((x,y)=>x+y,0),dot=(a,b)=>sum(a.map((x,i)=>x*b[i])),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(!p||![p.cut,p.importCut].every(x=>valid(x)&&x<=100)||p.cut===0)throw Error("Некорректная глубина нарушения.");
  if(new Set(matrix.names).size!==n||![matrix.demand,matrix.imports].every(a=>Array.isArray(a)&&a.length===n&&a.every(valid))||matrix.demand.some(x=>x<=0)||![matrix.effects,matrix.flows].every(a=>Array.isArray(a)&&a.length===n&&a.every(r=>Array.isArray(r)&&r.length===n&&r.every(valid)))||!valid(v.params.importLimit)||last.groups?.length!==n||last.groups.some((g,j)=>g.name!==matrix.names[j]||!valid(g.demand)||!valid(g.available)))throw Error("Некорректная сеть ресурсов.");
  const target=last.groups.map(g=>g.demand),caps=last.groups.map(g=>g.available),total=sum(target),coeff=matrix.effects.map(a=>a.map((x,j)=>x/matrix.demand[j])),imp=matrix.imports.map((x,j)=>x/matrix.demand[j]),limit=v.params.importLimit*(1-p.importCut/100);
  const labor=v.params.labor??null;
  if(labor!==null&&(!valid(labor.cap)||labor.cap>1e9||!Number.isFinite(labor.productivity)||labor.productivity< -10||labor.productivity>20||!Array.isArray(labor.intensity)||labor.intensity.length!==n||labor.intensity.some(x=>!valid(x)||x>1e6)||!Number.isInteger(last.year)||last.year<1||last.year>15))throw Error("Некорректное трудовое ограничение.");
  const laborCoeff=labor?matrix.names.map((_,j)=>sum(coeff.map((r,k)=>r[j]*labor.intensity[k]))/(1+labor.productivity/100)**last.year):null;
  if(labor&&!laborCoeff.every(valid))throw Error("Не подтверждены трудовые коэффициенты.");
  function optimize(cap){
   const raw=[...coeff.map(a=>a.map((x,j)=>x*target[j])),imp.map((x,j)=>x*target[j]),...(labor?[laborCoeff.map((x,j)=>x*target[j])]:[]),...Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:0))],rhs=[...cap,limit,...(labor?[labor.cap]:[]),...Array(n).fill(1)],scales=raw.map((a,i)=>Math.max(1,rhs[i],...a.map(Math.abs))),A=raw.map((a,i)=>a.map(x=>x/scales[i])),b=rhs.map((x,i)=>x/scales[i]),c=target.map(x=>x/Math.max(1,total)),r=solve(A,b,c,{fast:true});
   if(r?.x?.length!==n||!r.x.every(valid)||r.dual?.length!==b.length||r.dual.some(x=>!Number.isFinite(x)||x< -1e-7)||![r.objective,r.dualObjective,r.gap].every(Number.isFinite)||!close(r.objective,dot(c,r.x))||!close(r.dualObjective,dot(r.dual,b))||!close(r.objective,r.dualObjective)||A.some((a,i)=>dot(a,r.x)>b[i]+1e-6)||c.some((x,j)=>sum(A.map((a,i)=>a[j]*r.dual[i]))<x-1e-7))throw Error("Не подтверждён оптимум сети.");
   const x=target.map((z,j)=>z*r.x[j]),output=coeff.map(a=>dot(a,x)),imports=dot(imp,x),laborUsed=labor?dot(laborCoeff,x):null;
   if(x.some((z,j)=>z>target[j]+1e-6*Math.max(1,target[j]))||output.some((z,j)=>z>cap[j]+1e-6*Math.max(1,cap[j]))||imports>limit+1e-6*Math.max(1,limit)||labor&&laborUsed>labor.cap+1e-6*Math.max(1,labor.cap))throw Error("Невязка производственных ограничений.");
   return {total:sum(x),imports,laborUsed,groups:x.map((realized,j)=>({name:matrix.names[j],realized,output:output[j],capacity:cap[j]})),dualGap:r.gap*Math.max(1,total)};
  }
  const base=optimize(caps),combinedCaps=caps.map(x=>x*(1-p.cut/100)),combined=optimize(combinedCaps);
  const rows=matrix.names.map((name,i)=>{
   const single=optimize(caps.map((x,j)=>i===j?combinedCaps[j]:x)),restore=optimize(combinedCaps.map((x,j)=>i===j?caps[j]:x));
   if(single.total>base.total+1e-6*Math.max(1,total)||single.total+1e-6*Math.max(1,total)<combined.total||restore.total+1e-6*Math.max(1,total)<combined.total||restore.total>base.total+1e-6*Math.max(1,total))throw Error("Нарушена монотонность сети.");
   const direct=matrix.flows[i].map((value,j)=>({name:matrix.names[j],value,index:j})).filter(x=>x.index!==i&&x.value>0),directTotal=sum(direct.map(x=>x.value)),customers=direct.sort((a,b)=>b.value-a.value||a.index-b.index).slice(0,3).map(x=>({name:x.name,share:directTotal?x.value/directTotal:0}));
   const exposed=target.map((d,j)=>({name:matrix.names[j],requiredOutput:coeff[i][j]*d,index:j})).filter(x=>x.requiredOutput>0).sort((a,b)=>b.requiredOutput-a.requiredOutput||a.index-b.index).slice(0,3);
   return {index:i,name,capacity:caps[i],capacityLost:caps[i]-combinedCaps[i],isolatedLoss:Math.max(0,base.total-single.total),restorationGain:Math.max(0,restore.total-combined.total),directCustomers:customers,exposedDemand:exposed,single,restore};
  });
  rows.sort((a,b)=>b.isolatedLoss-a.isolatedLoss||b.restorationGain-a.restorationGain||a.index-b.index);
  const restorationOrder=[...rows].sort((a,b)=>b.restorationGain-a.restorationGain||a.index-b.index).map(x=>x.index);
  return {state:"calculated",period:last.year,target:total,assumptions:{...p},importLimit:limit,laborLimit:labor?labor.cap:null,base,combined,rows,restorationOrder,enterpriseLinksEstablished:false,jointFeasibility:"not_established",note:"Полный перебор одиночного сокращения мощностей каждой группы и её восстановления на фоне общего сокращения; импортный и (если задан) трудовой лимиты одинаковы во всех вариантах. Потеря и эффект восстановления измерены по максимуму дополнительного конечного спроса в последнем периоде. Прямые потребители — три крупнейших внедиагональных потока матрицы отечественного промежуточного потребления 2021 г.; доли от суммы внедиагональных потоков данной группы. Подверженный спрос — три крупнейшие расчётные потребности в выпуске группы с учётом межотраслевых эффектов. Это сеть агрегированных групп продукции, не сеть договоров предприятий. Эффекты восстановления не суммируются; затраты, логистика, технология и финансирование не установлены."};
 }
 // Optimize each period of a fixed capacity calendar. Compare unrestricted
 // volume maximization with a floor that protects proportional allocations.
 function developmentAnnualAllocation(matrix,mix,solve){
  const v=mix?.variants?.find(x=>x.id==="uniform"),n=matrix?.names?.length,T=v?.params?.years;
  const unavailable=reason=>({state:"unavailable",reason,jointFeasibility:"not_established"});
  if(mix?.state!=="calculated"||typeof solve!=="function"||!Number.isInteger(n)||n<1||n>25||!Number.isInteger(T)||T<1||T>15||!Array.isArray(v.rows)||v.rows.length!==T)return unavailable("Нет полного календаря мощностей.");
  const finite=Number.isFinite,valid=x=>finite(x)&&x>=0,sum=a=>a.reduce((x,y)=>x+y,0),dot=(a,b)=>sum(a.map((x,i)=>x*b[i])),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(new Set(matrix.names).size!==n||![matrix.demand,matrix.imports].every(a=>Array.isArray(a)&&a.length===n&&a.every(valid))||matrix.demand.some(x=>x<=0)||!Array.isArray(matrix.effects)||matrix.effects.length!==n||matrix.effects.some(a=>!Array.isArray(a)||a.length!==n||!a.every(valid))||!valid(v.params.importLimit))throw Error("Некорректные исходные ресурсы.");
  const coeff=matrix.effects.map(a=>a.map((x,j)=>x/matrix.demand[j])),imp=matrix.imports.map((x,j)=>x/matrix.demand[j]),identity=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1:0)),objective=Array(n).fill(1),labor=v.params.labor??null;
  if(labor!==null&&(!valid(labor.cap)||labor.cap>1e9||!finite(labor.productivity)||labor.productivity< -10||labor.productivity>20||!Array.isArray(labor.intensity)||labor.intensity.length!==n||labor.intensity.some(x=>!valid(x)||x>1e6)))throw Error("Некорректное трудовое ограничение.");
  function optimize(A,b,floor){
   const residual=b.map((x,i)=>x-dot(A[i],floor));
   if(residual.some((x,i)=>x< -1e-6*Math.max(1,b[i])))throw Error("Недопустимая нижняя граница.");
   const remaining=residual.map(x=>Math.max(0,x)),r=solve(A,remaining,objective,{fast:true});
   if(!Array.isArray(r?.x)||r.x.length!==n||!r.x.every(valid)||!Array.isArray(r.dual)||r.dual.length!==b.length||r.dual.some(x=>!finite(x)||x< -1e-7)||![r.objective,r.dualObjective,r.gap].every(finite)||!close(r.objective,sum(r.x))||!close(r.dualObjective,dot(r.dual,remaining))||!close(r.objective,r.dualObjective)||A.some((a,i)=>dot(a,r.x)>remaining[i]+1e-6*Math.max(1,remaining[i]))||objective.some((x,j)=>sum(A.map((a,i)=>a[j]*r.dual[i]))<x-1e-6))throw Error("Оптимальность не подтверждена.");
   const x=r.x.map((z,i)=>z+floor[i]);
   if(A.some((a,i)=>dot(a,x)>b[i]+1e-6*Math.max(1,b[i])))throw Error("Нарушение исходного ограничения.");
   return {x,total:sum(x),imports:dot(imp,x),output:coeff.map(a=>dot(a,x)),dualGap:r.gap};
  }
  const periods=v.rows.map((row,i)=>{
   if(row.year!==i+1||!valid(row.alpha)||row.alpha>1||!Array.isArray(row.groups)||row.groups.length!==n||row.groups.some((g,j)=>g.name!==matrix.names[j]||![g.demand,g.actualDemand,g.available,g.required].every(valid)||!close(g.actualDemand,row.alpha*g.demand)))throw Error("Не согласован исходный календарь.");
   const target=row.groups.map(g=>g.demand),capacity=row.groups.map(g=>g.available),floor=row.groups.map(g=>g.actualDemand),need=coeff.map(a=>dot(a,target)),needImport=dot(imp,target);
   if(!need.every((x,j)=>close(x,row.groups[j].required))||!close(needImport,row.requiredImport)||!close(sum(target),row.demand)||!close(sum(floor),row.actualDemand))throw Error("Не воспроизведён баланс.");
   const laborCoeff=labor?matrix.names.map((_,j)=>sum(coeff.map((r,k)=>r[j]*labor.intensity[k]))/(1+labor.productivity/100)**row.year):null;
   if(labor&&(!laborCoeff.every(valid)||!valid(row.requiredLabor)||!valid(row.actualLabor)||!close(dot(laborCoeff,target),row.requiredLabor)||!close(dot(laborCoeff,floor),row.actualLabor)||row.actualLabor>labor.cap+1e-6*Math.max(1,labor.cap)))throw Error("Не воспроизведено трудовое ограничение.");
   const A=[...coeff,imp,...(labor?[laborCoeff]:[]),...identity],b=[...capacity,v.params.importLimit,...(labor?[labor.cap]:[]),...target],proportional=sum(floor),unrestricted=optimize(A,b,Array(n).fill(0)),protectedAllocation=optimize(A,b,floor);
   if(unrestricted.total+1e-6*Math.max(1,unrestricted.total)<protectedAllocation.total||protectedAllocation.total+1e-6*Math.max(1,proportional)<proportional)throw Error("Нарушена сопоставимость решений.");
   const sectors=matrix.names.map((name,j)=>({name,target:target[j],proportional:floor[j],unrestricted:unrestricted.x[j],protected:protectedAllocation.x[j],capacity:capacity[j],protectedOutput:protectedAllocation.output[j]}));
   return {period:row.year,target:sum(target),proportional,unrestricted:unrestricted.total,protected:protectedAllocation.total,protectedGain:Math.max(0,protectedAllocation.total-proportional),unrestrictedImports:unrestricted.imports,protectedImports:protectedAllocation.imports,laborLimit:labor?labor.cap:null,unrestrictedLabor:labor?dot(laborCoeff,unrestricted.x):null,protectedLabor:labor?dot(laborCoeff,protectedAllocation.x):null,groupsBelowProportional:sectors.filter(x=>x.unrestricted+1e-6*Math.max(1,x.proportional)<x.proportional).map(x=>x.name),sectors};
  });
  return {state:"calculated",periods,laborConstrained:labor!==null,totals:Object.fromEntries(["target","proportional","unrestricted","protected","protectedGain"].map(k=>[k,sum(periods.map(p=>p[k]))])),jointFeasibility:"not_established",note:"Два оптимума для каждого периода неизменного условного календаря мощностей: максимум суммарного дополнительного конечного спроса без нижней границы по группам и с гарантией не ниже исходного пропорционального распределения каждой группы. Проверка прямой и двойственной задач. Суммы относятся к одному балансу 2021 г.; это не ВВП, не новый инвестиционный календарь и не многопериодная оптимизация с обратной связью. При включённом трудовом ограничении обе оптимизации сохраняют лимит дополнительных человеко-лет и предпосылку производительности. Приоритеты по социальным потребностям и физические поставки не установлены."};
 }
 // Joint demand and investment LP, with one-period commissioning lag.
 function developmentJointInvestment(matrix,mix,solve,policy=null,minimizeCost=false,finance=null){
  const v=mix?.variants?.find(x=>x.id==="uniform"),p=v?.params,n=matrix?.names?.length,T=p?.years;
  const unavailable=reason=>({state:"unavailable",reason,jointFeasibility:"not_established"});
  if(mix?.state!=="calculated"||typeof solve!=="function"||!Number.isInteger(n)||n<1||n>25||!Number.isInteger(T)||T<1||T>10||v.rows?.length!==T)return unavailable("Нужен полный календарь до 10 периодов.");
  const valid=x=>Number.isFinite(x)&&x>=0,sum=a=>a.reduce((x,y)=>x+y,0),dot=(a,b)=>sum(a.map((x,i)=>x*b[i])),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
  if(new Set(matrix.names).size!==n||![matrix.output,matrix.demand,matrix.imports].every(a=>Array.isArray(a)&&a.length===n&&a.every(valid))||matrix.demand.some(x=>x<=0)||!Array.isArray(matrix.effects)||matrix.effects.length!==n||matrix.effects.some(a=>!Array.isArray(a)||a.length!==n||!a.every(valid))||![p.investment,p.spare,p.depreciation,p.capitalRatio,p.importLimit].every(valid)||p.capitalRatio<=0||p.spare>100||p.depreciation>100)throw Error("Некорректные ограничения.");
  if(finance&&(![finance.own,finance.public,finance.credit,finance.service].every(x=>valid(x)&&x<=1e7)||!valid(finance.rate)||finance.rate>100||!Number.isInteger(finance.term)||finance.term<1||finance.term>15))throw Error("Некорректные финансовые ограничения.");
  const B=p.investment,retention=1-p.depreciation/100,spare=matrix.output.map(x=>x*p.spare/100000),coeff=matrix.effects.map(a=>a.map((x,j)=>x/matrix.demand[j])),imp=matrix.imports.map((x,j)=>x/matrix.demand[j]);
  const target=v.rows.map((r,t)=>{
   if(r.year!==t+1||r.groups?.length!==n||r.groups.some((g,j)=>g.name!==matrix.names[j]||!valid(g.demand)))throw Error("Неверный календарь спроса.");
   return r.groups.map(g=>g.demand);
  });
  const targetBySector=matrix.names.map((_,j)=>sum(target.map(a=>a[j])));
  if(policy&&(!["priority","minimum","balanced"].includes(policy.mode)||![policy.weights,policy.minima].every(a=>Array.isArray(a)&&a.length===n&&a.every(valid))||policy.weights.some(x=>x>10)||policy.minima.some(x=>x>100)))throw Error("Некорректные веса или минимумы.");
  const mode=policy?.mode||"volume",weights=policy?.weights||Array(n).fill(1),minima=policy?.minima||Array(n).fill(0),minimumTargets=targetBySector.map((x,j)=>x*minima[j]/100);
  const protectedGroups=minimumTargets.map((x,j)=>x>0?j:-1).filter(j=>j>=0),useFloor=mode==="minimum"||mode==="balanced";
  if(useFloor&&!protectedGroups.length)throw Error("Задайте хотя бы один ненулевой минимум для группы с ненулевым спросом.");
  if((mode==="priority"||mode==="balanced")&&!weights.some((x,j)=>x>0&&targetBySector[j]>0))throw Error("Задайте положительный вес группы с ненулевым спросом.");
  const scale=Math.max(1,sum(target.flat())),weightedScale=Math.max(1,dot(targetBySector,weights)),q=n*(2*T-1),creditStart=q+(useFloor?1:0),count=creditStart+(finance?T-1:0),di=(t,j)=>t*n+j,ii=(t,j)=>(T+t)*n+j,A=[],b=[],row=()=>Array(count).fill(0),add=(a,z)=>{const s=Math.max(1,z,...a.map(Math.abs));A.push(a.map(x=>x/s));b.push(z/s)};
  const labor=p.labor;
  if(labor&&(!valid(labor.cap)||!Number.isFinite(labor.productivity)||labor.productivity<=-100||labor.intensity?.length!==n||!labor.intensity.every(valid)))throw Error("Некорректное трудовое ограничение.");
  for(let t=0;t<T;t++){
   for(let j=0;j<n;j++){const a=row();a[di(t,j)]=1;add(a,1);}
   for(let i=0;i<n;i++){
    const a=row();for(let j=0;j<n;j++)a[di(t,j)]=coeff[i][j]*target[t][j];
    for(let k=0;k<t;k++)a[ii(k,i)]=-B/p.capitalRatio*retention**(t-k-1);
    add(a,spare[i]);
   }
   const a=row();for(let j=0;j<n;j++)a[di(t,j)]=imp[j]*target[t][j];add(a,p.importLimit);
   if(labor){const a=row();for(let j=0;j<n;j++)a[di(t,j)]=sum(coeff.map((r,i)=>r[j]*labor.intensity[i]))*target[t][j]/(1+labor.productivity/100)**(t+1);add(a,labor.cap);}
   if(t<T-1){const a=row();for(let j=0;j<n;j++)a[ii(t,j)]=1;add(a,B>0?1:0);}
  }
  if(finance){
   // Credit variables are measured in fractions of the existing investment ceiling.
   const drawScale=Math.max(1,B);
   for(let t=0;t<T-1;t++){
    const cap=row();cap[creditStart+t]=drawScale;add(cap,finance.credit);
    const funding=row();for(let j=0;j<n;j++)funding[ii(t,j)]=B;
    funding[creditStart+t]=-drawScale;add(funding,finance.own+finance.public);
   }
   for(let t=1;t<T+finance.term;t++){
    const service=row();
    for(let k=0;k<T-1;k++){const age=t-k;if(age>=1&&age<=finance.term)service[creditStart+k]=drawScale*(1/finance.term+finance.rate/100*(1-(age-1)/finance.term));}
    add(service,finance.service);
   }
  }
  if(useFloor){
   const bound=row();bound[q]=1;add(bound,1);
   for(const j of protectedGroups){const a=row();a[q]=minimumTargets[j];for(let t=0;t<T;t++)a[di(t,j)]=-target[t][j];add(a,0);}
  }
  const c=row();for(let t=0;t<T;t++)for(let j=0;j<n;j++)c[di(t,j)]=mode==="volume"?target[t][j]/scale:mode==="minimum"?0:target[t][j]*weights[j]/weightedScale*(mode==="balanced"?0.5:1);
  if(useFloor)c[q]=mode==="minimum"?1:0.5;
  function checkedLP(a,z,objective,returnBasis=false){
   const r=solve(a,z,objective,{signed:true,fast:true,returnBasis});
   if(r?.x?.length!==objective.length||!r.x.every(valid)||r.dual?.length!==z.length||r.dual.some(x=>!Number.isFinite(x)||x< -1e-7)||![r.objective,r.dualObjective,r.gap].every(Number.isFinite)||!close(r.objective,dot(objective,r.x))||!close(r.dualObjective,dot(r.dual,z))||!close(r.objective,r.dualObjective)||a.some((row,i)=>dot(row,r.x)>z[i]+1e-6)||objective.some((x,j)=>sum(a.map((row,i)=>row[j]*r.dual[i]))<x-1e-7))throw Error("Оптимальность не подтверждена.");
   return r;
  }
  const primary=checkedLP(A,b,c,minimizeCost);
  let r=primary,efficiency=null;
  if(minimizeCost){
   // Reoptimize in the certified primary basis while keeping the original objective.
   const tolerance=1e-8,limit=Math.max(0,primary.objective-tolerance),costScale=Math.max(1,B*(T-1)),cost=row();
   for(let t=0;t<T-1;t++)for(let j=0;j<n;j++)cost[ii(t,j)]=B/costScale;
   const primaryCost=dot(cost,primary.x)*costScale;
   if(primaryCost<=1e-9){
    efficiency={state:"calculated",primaryObjective:primary.objective,objectiveTolerance:tolerance,initialInvestment:primaryCost,minimumInvestment:primaryCost,savings:0,lowerBound:0,certificateGap:primaryCost};
   }else{
    // The primary optimal basis supplies a feasible origin in nonbasic
    // coordinates. Avoid duplicated positive/negative decision columns.
    if(count>220)return unavailable("Для второго этапа минимизации затрат выберите горизонт до "+Math.floor((220/n+1)/2)+" периодов для данного числа групп.");
    const basis=primary.optimalBasis?.indices,tableau=primary.optimalBasis?.rows,m=b.length,N=count+m;
    if(!Array.isArray(basis)||basis.length!==m||new Set(basis).size!==m||basis.some(j=>!Number.isInteger(j)||j<0||j>=N)||!Array.isArray(tableau)||tableau.length!==m||tableau.some(row=>row.length!==N+1||row.some(v=>!Number.isFinite(v))))throw Error("Нет проверенного базиса.");
    const occupied=new Set(basis),free=Array.from({length:N},(_,j)=>j).filter(j=>!occupied.has(j));
    const base=Array(N).fill(0);basis.forEach((j,i)=>{base[j]=Math.max(0,tableau[i][N]);});
    if(primary.x.some((x,j)=>!close(x,base[j]))||primary.slack.some((x,i)=>!close(x,base[count+i])))throw Error("Базис не воспроизводит исходное решение.");
    const cFull=[...c,...Array(m).fill(0)],costFull=[...cost,...Array(m).fill(0)];
    const direction=(coeff,j)=>coeff[j]-sum(basis.map((k,i)=>coeff[k]*tableau[i][j]));
    const loss=free.map(j=>-direction(cFull,j)),saving=free.map(j=>-direction(costFull,j));
    const shifted=[],rhs=[],push=(a,z)=>{
     if(z< -1e-7||!Number.isFinite(z))throw Error("Исходный оптимум недопустим.");
     const scale=Math.max(1e-12,Math.max(0,z),...a.map(Math.abs));
     shifted.push(a.map(v=>v/scale));rhs.push(Math.max(0,z)/scale);
    };
    for(let i=0;i<m;i++)push(free.map(j=>tableau[i][j]),base[basis[i]]);
    push(loss,primary.objective-limit);
    const secondary=checkedLP(shifted,rhs,saving);
    const full=Array(N).fill(0);free.forEach((j,k)=>{full[j]=secondary.x[k];});
    basis.forEach((j,i)=>{full[j]=base[j]-sum(free.map((k,l)=>tableau[i][k]*secondary.x[l]));});
    if(full.some(v=>!Number.isFinite(v)||v< -1e-7))throw Error("Нарушена неотрицательность.");
    const next=full.slice(0,count).map(v=>Math.max(0,v)),nextValue=dot(c,next),nextCost=dot(cost,next)*costScale,lower=Math.max(0,primaryCost-secondary.dualObjective*costScale),gap=nextCost-lower;
    if(A.some((a,i)=>dot(a,next)>b[i]+1e-7)||nextValue<limit-1e-7||nextValue>primary.objective+1e-7||nextCost>primaryCost+1e-6*Math.max(1,primaryCost)||!close(nextCost,primaryCost-secondary.objective*costScale)||Math.abs(gap)>1e-6*Math.max(1,costScale))throw Error("Не подтверждён минимум вложений.");
    r={...primary,x:next,objective:nextValue};
    efficiency={state:"calculated",primaryObjective:primary.objective,objectiveTolerance:tolerance,initialInvestment:primaryCost,minimumInvestment:nextCost,savings:Math.max(0,primaryCost-nextCost),lowerBound:lower,certificateGap:Math.max(0,gap)};
   }
  }
  let extra=Array(n).fill(0);
  const periods=target.map((d,t)=>{
   const x=d.map((z,j)=>z*r.x[di(t,j)]),out=coeff.map(a=>dot(a,x)),imports=dot(imp,x),invest=extra.map((_,j)=>t<T-1?B*r.x[ii(t,j)]:0),capacity=extra.map((z,j)=>z+spare[j]),used=sum(invest),laborUsed=labor?dot(out,labor.intensity)/(1+labor.productivity/100)**(t+1):null;
   if(x.some((z,j)=>z>d[j]+1e-6*Math.max(1,d[j]))||out.some((z,j)=>z>capacity[j]+1e-6*Math.max(1,capacity[j]))||imports>p.importLimit+1e-6*Math.max(1,p.importLimit)||used>B+1e-6*Math.max(1,B)||labor&&laborUsed>labor.cap+1e-6*Math.max(1,labor.cap))throw Error("Нарушены исходные ограничения.");
   const sectors=matrix.names.map((name,j)=>({name,target:d[j],realized:x[j],output:out[j],capacity:capacity[j],investment:invest[j]}));
   extra=extra.map((z,j)=>z*retention+invest[j]/p.capitalRatio);
   return {period:t+1,target:sum(d),realized:sum(x),investment:used,imports,laborUsed,sectors};
  });
  const total=sum(periods.map(x=>x.realized)),baseline=sum(v.rows.map(x=>x.actualDemand));
  const sectors=matrix.names.map((name,j)=>{
   const realized=sum(periods.map(x=>x.sectors[j].realized)),requestedMinimum=minimumTargets[j];
   return {name,target:targetBySector[j],realized,coverage:targetBySector[j]>0?realized/targetBySector[j]:null,requestedMinimum,minimumShortfall:Math.max(0,requestedMinimum-realized),weight:weights[j]};
  });
  const minimumAttainment=protectedGroups.length?Math.min(1,...protectedGroups.map(j=>sectors[j].realized/minimumTargets[j])):null,weightedDemand=dot(sectors.map(x=>x.realized),weights);
  const value=mode==="volume"?total/scale:mode==="minimum"?minimumAttainment:mode==="balanced"?0.5*(weightedDemand/weightedScale+minimumAttainment):weightedDemand/weightedScale;
  if(!close(value,r.objective)||useFloor&&!close(r.x[q],minimumAttainment)||mode==="volume"&&!finance&&total+1e-6*Math.max(1,baseline)<baseline)throw Error("Не подтверждено значение целевой функции.");
  if(efficiency){
   if(!close(sum(periods.map(x=>x.investment)),efficiency.minimumInvestment))throw Error("Не согласованы затраты.");
   efficiency.achievedObjective=value;efficiency.objectiveLoss=Math.max(0,primary.objective-value);
   if(efficiency.objectiveLoss>1.1e-7)throw Error("Потеря целевой функции превышает численный допуск.");
   efficiency.note="Второй линейный оптимум: минимальная недисконтированная сумма вложений при сохранении максимума выбранной цели с численным допуском. Экономия относительно первого допустимого оптимума, не относительно фактических государственных расходов. Не доказательство финансирования.";
  }
  const investment=sum(periods.map(x=>x.investment)),financial=finance?developmentInvestmentFinance({state:"calculated",periods,investment},finance):null;
  if(financial&&(!financial.within||financial.state!=="calculated"))throw Error("Не подтверждено соблюдение финансового календаря.");
  if(finance)return {state:"calculated",mode,periods,sectors,total,investment,efficiency,financial,weightedDemand,minimumAttainment,objectiveValue:value,dualGap:r.gap,financingEstablished:false,jointFeasibility:"not_established",note:"Единый условный линейный расчёт дополнительного спроса, инвестиций и кредитных ограничений. Учитывает собственные средства, бюджетную поддержку, выдачу кредитов и обслуживание новых долгов, включая выплаты после горизонта. Финансовый календарь независимо проверен с приоритетом собственных средств и бюджета. Не учитывает существующий долг и не подтверждает реальные источники финансирования."};
  if(policy)return {state:"calculated",mode,efficiency,policy:{weights:[...weights],minima:[...minima]},periods,sectors,total,baseline,weightedDemand,minimumAttainment,minimaMet:minimumAttainment===null?null:minimumAttainment>=1-1e-6,investment:sum(periods.map(x=>x.investment)),objectiveValue:value,dualGap:r.gap,jointFeasibility:"not_established",note:"Минимумы относятся к суммарному дополнительному спросу за горизонт, а не к потребительской корзине или ежегодным гарантиям. Максимум минимумов — наибольшая общая доля выполнения заданных порогов; при равной цели выпуск дополнительно не максимизируется; расход минимизируется только при включённом втором этапе. Смешанный критерий — равные веса нормированного приоритетного спроса и доли выполнения минимумов; приоритетный режим не гарантирует минимумы. Все веса и пороги — пользовательские сценарные предпосылки, не официальные нормативы."};
  return {state:"calculated",efficiency,periods,total,baseline,gain:Math.max(0,total-baseline),investment:sum(periods.map(x=>x.investment)),dualGap:r.gap*scale,objective:"maximum_cumulative_additional_final_demand",jointFeasibility:"not_established",note:"Совместный линейный оптимум дополнительного спроса и инвестиций за горизонт; вложения вводятся в следующем периоде, в последний период вложения не начисляются. Учтены заданные мощности, выбытие, бюджет и импорт; трудовой лимит только при наличии коэффициентов. Без социальных минимумов и доказательства финансирования; минимизация вложений — отдельный второй этап. Базовые мощности поддерживаются вне модели. Не прогноз ВВП."};
 }
 // Sample the investment envelope using two explicitly different objectives.
 function developmentInvestmentFrontier(matrix,mix,solve,calculate,criteria={volume:80,minimum:50}){
  const v=mix?.variants?.find(x=>x.id==="uniform"),p=v?.params,n=matrix?.names?.length,T=p?.years;
  const unavailable=reason=>({state:"unavailable",reason,jointFeasibility:"not_established"});
  if(mix?.state!=="calculated"||typeof solve!=="function"||typeof calculate!=="function"||!Number.isInteger(n)||n<1||n>25||!Number.isInteger(T)||T<1||T>10||v.rows?.length!==T)return unavailable("Нужен полный исходный сценарий.");
  if(n*(2*T-1)>190)return unavailable("Для сравнения нескольких бюджетов сократите горизонт расчёта.");
  if(![criteria?.volume,criteria?.minimum].every(x=>Number.isFinite(x)&&x>=0&&x<=100)||!Number.isFinite(p.investment)||p.investment<0)throw Error("Некорректные пороги или бюджет.");
  const sum=a=>a.reduce((x,y)=>x+y,0),close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b)),targets=matrix.names.map((_,j)=>sum(v.rows.map(r=>r.groups[j].demand))),totalTarget=sum(targets);
  if(!(totalTarget>0)||targets.some(x=>!Number.isFinite(x)||x<0))return unavailable("Нет положительного дополнительного спроса для сопоставления.");
  const policy={mode:"minimum",weights:Array(n).fill(1),minima:Array(n).fill(100)};
  const shares=p.investment===0?[0]:[0,.25,.5,.75,1],rows=[];
  function summarize(r,mode){
   if(r.state!=="calculated")throw Error("Не получен сопоставимый оптимум.");
   const realized=matrix.names.map((_,j)=>sum(r.periods.map(a=>a.sectors[j].realized))),coverage=r.total/totalTarget,minimum=Math.min(1,...targets.map((x,j)=>x>0?realized[j]/x:1));
   if(![coverage,minimum,r.investment].every(Number.isFinite)||coverage<0||coverage>1+1e-6||minimum<0||!close(sum(realized),r.total))throw Error("Нарушено сопоставление результатов.");
   return {mode,total:r.total,coverage,minimum,investment:r.investment,periods:r.periods,meets:coverage+1e-7>=criteria.volume/100&&minimum+1e-7>=criteria.minimum/100};
  }
  for(const share of shares){
   const budget=p.investment*share,params={...p,investment:budget},calendar=calculate(matrix,params);
   if(calendar.length!==T||calendar.some((a,t)=>a.year!==v.rows[t].year||a.groups.length!==n||a.groups.some((g,j)=>g.name!==matrix.names[j]||!close(g.demand,v.rows[t].groups[j].demand))))throw Error("Изменена исходная цель.");
   const candidate={state:"calculated",variants:[{id:"uniform",params,rows:calendar}]};
   const volume=summarize(developmentJointInvestment(matrix,candidate,solve),"volume"),minimum=summarize(developmentJointInvestment(matrix,candidate,solve,policy),"minimum");
   if(volume.total+1e-6*Math.max(1,totalTarget)<minimum.total||minimum.minimum+1e-6<volume.minimum||[volume,minimum].some(a=>a.investment>budget*(T-1)+1e-6*Math.max(1,budget*T)))throw Error("Нарушено сравнение целей.");
   const previous=rows.at(-1);
   if(previous&&(volume.total+1e-6*Math.max(1,totalTarget)<previous.volume.total||minimum.minimum+1e-6<previous.minimum.minimum))throw Error("Нарушена монотонность оптимума по бюджету.");
   rows.push({share,budget,volume,minimum});
  }
  const first=rows.find(r=>r.volume.meets||r.minimum.meets),selected=first?{budget:first.budget,share:first.share,modes:[first.volume,first.minimum].filter(x=>x.meets).map(x=>x.mode)}:null;
  return {state:"calculated",criteria:{...criteria},totalTarget,baseBudget:p.investment,rows,selected,jointFeasibility:"not_established",note:"Пять условных ежегодных инвестиционных лимитов от нуля до исходного бюджета; при каждом — максимум суммарного дополнительного спроса и максимум минимальной доли удовлетворения спроса по группам за горизонт. Цели, импорт, труд и технология неизменны. Выбор — наименьший из проверенных лимитов, при котором хотя бы один из двух рассчитанных планов проходит оба порога. Не глобальный минимум бюджета, не полная граница Парето; расходы при равной цели не минимизируются. Минимумы относятся к дополнительному спросу, не к социальным нормативам. При отсутствии выбранного варианта нельзя заключать о невозможности иных компромиссов."};
 }
 // Financing screen of a fixed investment schedule, in its own price basis.
 function developmentInvestmentFinance(plan,assumptions){
  const unavailable=reason=>({state:"unavailable",reason,financingEstablished:false,jointFeasibility:"not_established"});
  if(plan?.state!=="calculated"||!Array.isArray(plan.periods)||!plan.periods.length||plan.periods.length>10)return unavailable("Нет проверенного инвестиционного календаря.");
  const a=assumptions,valid=x=>Number.isFinite(x)&&x>=0,close=(x,y)=>Math.abs(x-y)<=1e-8*Math.max(1,Math.abs(x),Math.abs(y)),sum=x=>x.reduce((s,v)=>s+v,0);
  if(!a||![a.own,a.public,a.credit,a.service].every(x=>valid(x)&&x<=1e7)||!valid(a.rate)||a.rate>100||!Number.isInteger(a.term)||a.term<1||a.term>15)throw Error("Некорректные финансовые предпосылки.");
  const T=plan.periods.length;
  if(plan.periods.some((r,t)=>r.period!==t+1||!valid(r.investment))||!valid(plan.investment)||!close(sum(plan.periods.map(r=>r.investment)),plan.investment))throw Error("Несогласованный инвестиционный календарь.");
  const loans=[],rows=[];
  for(let t=1;t<=T+a.term;t++){
   const investment=t<=T?plan.periods[t-1].investment:0;
   const own=Math.min(investment,a.own),publicFunding=Math.min(Math.max(0,investment-own),a.public),credit=Math.min(Math.max(0,investment-own-publicFunding),a.credit),unfunded=Math.max(0,investment-own-publicFunding-credit);
   const opening=sum(loans.map(l=>l.balance)),interest=opening*a.rate/100;
   let principal=0;
   for(const l of loans){const payment=Math.min(l.balance,l.amount/a.term);l.balance=Math.max(0,l.balance-payment);principal+=payment;}
   if(credit>0)loans.push({amount:credit,balance:credit});
   const closing=sum(loans.map(l=>l.balance)),service=principal+interest,serviceGap=Math.max(0,service-a.service);
   if(![investment,own,publicFunding,credit,unfunded,opening,interest,principal,closing,service,serviceGap].every(valid)||!close(investment,own+publicFunding+credit+unfunded)||!close(closing,opening+credit-principal))throw Error("Невязка финансового календаря.");
   rows.push({period:t,investment,own,publicFunding,credit,unfunded,opening,interest,principal,closing,service,serviceGap,afterHorizon:t>T});
  }
  const totals=Object.fromEntries(["investment","own","publicFunding","credit","unfunded","interest","principal","service","serviceGap"].map(k=>[k,sum(rows.map(r=>r[k]))]));
  if(!close(totals.principal,totals.credit)||!close(rows.at(-1).closing,0)||!close(totals.investment,plan.investment)||!close(totals.service,totals.principal+totals.interest))throw Error("Не согласовано погашение кредита.");
  return {state:"calculated",assumptions:{...a},priceBasis:"2021",rows,totals,horizon:T,debtAtHorizon:rows[T-1].closing,peakDebt:Math.max(...rows.map(r=>r.closing)),peakService:Math.max(...rows.map(r=>r.service)),within:rows.every(r=>r.unfunded<=1e-8*Math.max(1,r.investment)&&r.serviceGap<=1e-8*Math.max(1,r.service)),financingEstablished:false,jointFeasibility:"not_established",note:"Условная проверка фиксированного календаря в млрд руб. оценки баланса 2021 г. Сначала собственные средства, затем бюджетная поддержка, затем кредит; лимиты независимы, не переносятся и не подтверждены источниками. Обслуживание долга оплачивается из отдельного условного денежного потока, не из новых кредитов. Равные доли основного долга, проценты на остаток на начало периода, первое погашение и проценты в следующем периоде после выдачи. Ставка реальная условная, без инфляции, комиссий и налогов. При разрыве обслуживания остаток отражает договорный график, не фактическое погашение. Расчёт продолжен до окончания выплат; не включает существующий долг, прибыль, обеспечение, фактические банковские лимиты или бюджетный закон. Не доказательство финансирования."};
 }
 // Financial context by reported OKVED2 divisions; not an OKPD2 product mapping.
 function developmentEnterpriseFinance(entry,kind="reported"){
  const d=entry?.data,unavailable=reason=>({state:"unavailable",reason,financingEstablished:false,productMappingEstablished:false});
  if(!d||!/^[a-f0-9]{64}$/.test(entry.sha256||"")||d.schema!==1||d.status!=="diagnostic"||d.paired_sums_version!==1)return unavailable("Нет проверенной парной финансово-отраслевой статистики МСП.");
  if(!["declared","reported"].includes(kind)||!Number.isInteger(d.financial_year)||d.financial_year<1991||typeof d.sme_edition!=="string"||! /^\d{4}-\d{2}-\d{2}$/.test(d.sme_edition)||!Array.isArray(d[kind])||d[kind].length>20000)throw Error("Несопоставимая редакция МСП.");
  const count=x=>Number.isSafeInteger(x)&&x>=0,money=x=>typeof x==="string"&&/^-?\d{1,40}$/.test(x),sum=(a,k)=>a.reduce((s,r)=>s+r[k],0),exact=(a,k)=>a.reduce((s,r)=>s+BigInt(r[k]),0n);
  const cells=d[kind],seen=new Set(),groups=new Map();
  for(const r of cells){
   const key=r.region+"|"+r.class;
   if(typeof r.region!=="string"||!/^\d{2}$/.test(r.region)||typeof r.class!=="string"||! /^(\d{2}|missing_or_other_version)$/.test(r.class)||seen.has(key)||![r.sme_total,r.matched,r.paired_money,r.income_observations,r.expense_observations].every(count)||r.matched>r.sme_total||r.income_observations>r.matched||r.expense_observations>r.matched||r.paired_money<Math.max(0,r.income_observations+r.expense_observations-r.matched)||r.paired_money>Math.min(r.income_observations,r.expense_observations)||![r.paired_income_sum,r.paired_expense_sum].every(v=>r.paired_money?money(v):v===null))throw Error("Невязка финансовой ячейки.");
   seen.add(key);const list=groups.get(r.class)||[];list.push(r);groups.set(r.class,list);
  }
  if(!count(d.counts?.included)||sum(cells,"matched")!==d.counts.included||!count(d.eligible_regions)||new Set(cells.map(r=>r.region)).size!==d.eligible_regions)throw Error("Не согласован охват МСП.");
  const summarize=(a,code)=>{
   const paired=sum(a,"paired_money"),total=sum(a,"sme_total"),matched=sum(a,"matched"),known=a.filter(r=>r.paired_money>0),income=exact(known,"paired_income_sum"),expense=exact(known,"paired_expense_sum"),balance=income-expense;
   return {code,total,matched,paired,coverage:total?paired/total:null,incomeCents:paired?income.toString():null,expenseCents:paired?expense.toString():null,balanceCents:paired?balance.toString():null,expenseShare:paired&&income>0n&&expense>=0n?Number(expense*1000000n/income)/10000:null};
  };
  const rows=[...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([code,a])=>summarize(a,code)),total=summarize(cells,"all");
  if(!rows.length||!total.paired)return unavailable("В доступной редакции нет парных доходов и расходов.");
  if(sum(rows,"paired")!==total.paired||sum(rows,"matched")!==total.matched||exact(rows.filter(r=>r.paired),"balanceCents").toString()!==total.balanceCents)throw Error("Невязка агрегирования.");
  return {state:"calculated",source:{name:"sme-finance.json",sha256:entry.sha256},financialYear:d.financial_year,smeEdition:d.sme_edition,classification:kind,eligibleRegions:d.eligible_regions,rows,total,unit:"копейки, текущие цены отчётного года",financingEstablished:false,productMappingEstablished:false,note:"ФНС: парные доходы и расходы одних и тех же юридических лиц МСП, сопоставленных по ИНН. ОКВЭД и регион относятся к дате реестра МСП, не обязательно к финансовому году. Разность доходов и расходов не равна свободному денежному потоку, прибыли или инвестиционному ресурсу. Классы ОКВЭД2 не тождественны группам продукции ОКПД2 межотраслевого баланса. Не складывать текущие рубли с оценкой баланса 2021 г.; не экстраполировать выборку на все предприятия."};
 }
 // Cross-model register. Never combine unrelated units into a synthetic score.
 function developmentAlternativeFrontier(rows,rate){
  const domains=["macro","sector","regional","fiscal","capacity","programmes","enterprises"],tol=1e-8;
  const candidates=rows.filter(x=>/^product-(?:0|3|5|10)$/.test(x.id)&&Number.isFinite(x.growth)&&x.growth<=rate+tol&&x.checks.length===domains.length&&x.checks.every((c,i)=>c.id===domains[i])&&x.checks.slice(0,5).every(c=>c.state==="within")&&x.checks.slice(5).every(c=>c.state==="unknown")&&x.financingEstablished===false&&x.integratedFeasibilityEstablished===false).map(x=>({id:x.id,growth:x.growth,revenueGrowth:Number(x.id.slice(8))}));
  // Maximise conditional real growth while minimising the assumed nominal
  // revenue growth. Do not mix different resource-screen classes.
  const frontier=candidates.filter(x=>!candidates.some(y=>y.id!==x.id&&y.growth>=x.growth-tol&&y.revenueGrowth<=x.revenueGrowth&&(y.growth>x.growth+tol||y.revenueGrowth<x.revenueGrowth))).sort((a,b)=>a.revenueGrowth-b.revenueGrowth||b.growth-a.growth);
  return {scope:"conditional_five_screen_tradeoff",rows:frontier,dominated:candidates.filter(x=>!frontier.some(y=>y.id===x.id)).map(x=>x.id),financingEstablished:false,integratedFeasibilityEstablished:false};
 }
 function developmentDecisions(plan,review,alternatives,resources,regionalFiscal){
  const v=plan?.variants?.find(x=>x.id==="target")||plan?.variants?.find(x=>x.id==="central");
  if(!v||!Number.isInteger(plan.base?.year)||!Number.isInteger(plan.years)||!Number.isFinite(v.params.growth))throw Error("Нет общей цели расчёта.");
  const rate=v.params.growth,end=plan.base.year+plan.years,finite=Number.isFinite,tol=1e-8;
  const labels={macro:"Макроэкономика и занятость",sector:"Межотраслевой спрос",regional:"Территориальное распределение",fiscal:"Федеральный бюджет",capacity:"Продуктовые мощности",programmes:"Государственные программы",enterprises:"Предприятия и поставки"};
  const domains=Object.keys(labels),rows=[];
  const make=(id,title,growth,states,conditions,source)=>{
   if(growth!==null&&(!finite(growth)||growth< -10||growth>20))throw Error("Некорректный темп альтернативы.");
   const checks=domains.map(key=>({id:key,title:labels[key],state:states[key]||"unknown"}));
   if(checks.some(x=>!["unknown","within","constraint"].includes(x.state)))throw Error("Неизвестный результат проверки.");
   return {id,title,growth,macroEndYear:end,checks,conditions,source,financingEstablished:false,integratedFeasibilityEstablished:false};
  };
  const reviewed=review?.variants?.find(x=>x.id===v.id)?.checks||[];
  const stateFor=key=>{const a=reviewed.filter(x=>x.domain===key);return a.some(x=>x.state==="constraint")?"constraint":a.length&&a.every(x=>x.state==="within")?"within":"unknown"};
  rows.push(make("requested","Исходная цель",rate,Object.fromEntries(domains.map(k=>[k,stateFor(k)])),["Без изменения исходных предпосылок."],"developmentReview"));
  const ar=alternatives?.fixedResources;
  if(ar?.state==="calculated"&&ar.alternative?.within===true){
   rows.push(make("macro-limit","Прежние макроресурсы",ar.alternative.params.growth,{macro:"within"},["Прежние условные макроэкономические параметры; остальные проверки не переносились."],"developmentAlternatives.fixedResources"));
  }
  const io=resources?.fixedResources;
  if(io?.state==="calculated"&&io.alternative?.io?.within===true){
   rows.push(make("io-limit","Прежние макро- и отраслевые лимиты",io.alternative.growth,{macro:"within",sector:"within"},["Сохраняются условные производственные лимиты; модели используют разные единицы и базы."],"developmentResourceAlternatives.fixedResources"));
  }
  const rf=regionalFiscal,coverage=rf?.coverageComplete===true;
  const reg=rf?.fixedResources;
  if(reg?.state==="conditional"&&Array.isArray(reg.alternative?.regional)&&reg.alternative.regional.length&&reg.alternative.regional.every(x=>x.within===true)){
   rows.push(make("regional-limit","Добавлены региональные ограничения",reg.alternative.growth,{macro:"within",sector:"within",regional:coverage?"within":"unknown"},["Неполный региональный охват не считается пройденной проверкой.","Бюджетное финансирование не установлено."],"developmentRegionalFiscalAlternatives.fixedResources"));
  }
  const paths=rf?.productScreen?.state==="calculated"?rf.productScreen.scenarios:[];
  const budgetRows=rf?.budgetScenarios||[];
  for(const [kind,list] of [["budget",budgetRows],["product",paths]]){
   for(const x of list){
    const a=x.alternative;
    if(x.state!=="conditional"||!a||a.within!==true||!finite(x.revenueGrowth)||!finite(a.minimumDemandFraction)||a.minimumDemandFraction<1-tol||!Array.isArray(a.regional)||!a.regional.length||a.regional.some(z=>z.within!==true)||kind==="product"&&a.product?.within!==true)continue;
    rows.push(make(kind+"-"+x.revenueGrowth,(kind==="product"?"С продуктовыми мощностями":"С бюджетным лимитом")+"; доходы +"+x.revenueGrowth+"%/год",a.growth,{macro:"within",sector:"within",regional:coverage?"within":"unknown",fiscal:"within",capacity:kind==="product"?"within":"unknown"},["Условный рост номинальных доходов "+x.revenueGrowth+"%/год.","Дефицит ограничен базовым годом; цены и налоги не моделируются.","Финансирование и договоры предприятий не подтверждены."],kind==="product"?"developmentRegionalFiscalAlternatives.productScreen":"developmentRegionalFiscalAlternatives.budgetScenarios"));
   }
  }
  const target=alternatives?.fixedTarget;
  if(target?.state==="calculated"&&target.alternative?.within===true){
   const q=target.alternative.params;
   if(q.growth!==rate||![q.budget,q.productivity].every(finite))throw Error("Изменена фиксированная цель.");
   rows.push(make("preserve-target","Сохранение цели: изменение макропараметров",rate,{macro:"within"},["Необходимый условный инвестиционный бюджет "+q.budget+"% предыдущего ВВП.","Рост производительности "+q.productivity+"%/год.","Достижимость новых предпосылок не установлена."],"developmentAlternatives.fixedTarget"));
  }
  // Selection only within the same five-screen, fixed-resource policy class.
  // Never select from less restrictive classes or conceal unverified coverage.
  const comparable=rows.filter(x=>x.id.startsWith("product-")&&x.checks.slice(0,5).every(c=>c.state==="within")&&x.growth<=rate+tol);
  const best=comparable.length?Math.max(...comparable.map(x=>x.growth)):null;
  const preferred=best===null?[]:comparable.filter(x=>Math.abs(x.growth-best)<=tol).map(x=>x.id);
  return {state:"calculated",reference:v.id,rate,endYear:end,rows,preferred,selection:best===null?"not_established":"conditional_five_screen",bestGrowth:best,frontier:developmentAlternativeFrontier(rows,rate),objective:"maximum_growth_among_comparable_five_screen_alternatives",note:"Реестр отдельных проверок, не единый материально-финансовый баланс. При выборе сопоставляются только варианты с пятью пройденными условными проверками и полным региональным охватом в доступных группах. Отсутствие результата не означает отсутствие ограничения. Программы, реальные источники финансирования, поставки предприятий и общая выполнимость не установлены. Не используется суммарный балл по несопоставимым единицам."};
 }
 const developmentSchema=21;
 const revisionFiles=Object.freeze(["compare.json","sectors.json","capital-data.json","regional-manufacturing.json","regional-mining-energy.json","federal-budget.json","programme-budget.json","economic-ai-physical.json"]);
 const revisionHash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 const validTarget=x=>x===null||Number.isFinite(x)&&x>=-10&&x<=20&&Math.abs(x*10-Math.round(x*10))<1e-8;
 function developmentRevisionInputs(m){
  if(!revisionHash(m?.data_fingerprint)||!m.files||typeof m.built!=="string"||!Number.isFinite(Date.parse(m.built)))throw Error("Нет проверенного манифеста.");
  const hashes=Object.fromEntries(revisionFiles.map(name=>[name,m.files[name]?.sha256??null]));
  if(Object.values(hashes).some(x=>x!==null&&!revisionHash(x)))throw Error("Некорректные контрольные суммы.");
  return {closedYear:Number(m.built.slice(0,4))-1,hashes};
 }
 // Bounded research journal attached to each saved scenario version.
 const researchRevisionFiles=Object.freeze(["economic-ai-agents.json","economic-ai-discovery.json"]);
 function developmentResearchRevisionInputs(m){
  if(!revisionHash(m?.data_fingerprint)||!m.files)throw Error("Нет проверенного манифеста.");
  const hashes=Object.fromEntries(researchRevisionFiles.map(n=>[n,m.files[n]?.sha256??null]));
  if(Object.values(hashes).some(x=>x!==null&&!revisionHash(x)))throw Error("Некорректный источник исследований.");
  return hashes;
 }
 function validateResearchRevision(x){
  const ids=["investment","labor","sector","capacity","regional","fiscal","programmes","enterprises"],admissionStates=["source_unavailable","no_candidate","metadata_mismatch","invalid_values","conflict","insufficient_overlap","already_registered","experimental_extension"],codes=["NY.GDP.MKTP.KD","SL.TLF.TOTL.IN","SL.UEM.TOTL.ZS","NE.GDI.FTOT.ZS"];
  if(!x||x.schema!==1||!x.hashes||Object.keys(x.hashes).length!==2||!researchRevisionFiles.every(n=>Object.hasOwn(x.hashes,n)&&(x.hashes[n]===null||revisionHash(x.hashes[n])))||!Array.isArray(x.verified)||new Set(x.verified).size!==x.verified.length||!x.verified.every(n=>researchRevisionFiles.includes(n)&&revisionHash(x.hashes[n]))||!["calculated","unavailable"].includes(x.tasksState)||!["calculated","unavailable"].includes(x.admissionState)||!["calculated","unavailable"].includes(x.healthState)||!Array.isArray(x.tasks)||x.tasks.length>8||new Set(x.tasks.map(t=>t.id)).size!==x.tasks.length||x.tasks.some(t=>!ids.includes(t.id)||!["constraint","unknown"].includes(t.state)||!["ok","attention","waiting","unknown"].includes(t.agentState)||!["ready_for_review","blocked","needs_data","unknown"].includes(t.queueState)||!Number.isInteger(t.hints)||t.hints<0||t.hints>7)||!Array.isArray(x.admission)||x.admission.length>4||new Set(x.admission.map(t=>t.code)).size!==x.admission.length||x.admission.some(t=>!codes.includes(t.code)||!admissionStates.includes(t.state)||!Number.isInteger(t.added)||t.added<0||t.added>150||(t.added>0)!==(t.state==="experimental_extension"))||!Array.isArray(x.signals)||x.signals.length>4||new Set(x.signals).size!==x.signals.length||x.signals.some(t=>!["growth-upshift","growth-downshift","forecast-1","forecast-3","forecast-5"].includes(t))||x.tasksState==="unavailable"&&x.tasks.length||x.admissionState==="unavailable"&&x.admission.length||x.admissionState==="calculated"&&x.admission.length!==4||x.healthState==="unavailable"&&x.signals.length)throw Error("Некорректная история исследований.");
  return x;
 }
 function developmentResearchRevision(report,m){
  const hashes=developmentResearchRevisionInputs(m),b=report.agentBridge,a=report.admission,h=report.forecastHealth;
  if(report.fingerprint!==m.data_fingerprint)throw Error("Не совпадает версия исследований.");
  const matches=(source,name)=>source?.name===name&&revisionHash(source.sha256)&&source.sha256===hashes[name];
  const tasksState=b?.state==="calculated"&&b.fingerprint===report.fingerprint?"calculated":"unavailable",admissionState=a?.state==="calculated"&&a.fingerprint===report.fingerprint?"calculated":"unavailable",healthState=h?.state==="calculated"&&h.baseYear===report.base.year?"calculated":"unavailable";
  const verified=researchRevisionFiles.filter(n=>n==="economic-ai-agents.json"?tasksState==="calculated"&&matches(b.agentSource,n):admissionState==="calculated"&&matches(a.candidateSource,n));
  const tasks=tasksState==="calculated"?b.rows.map(t=>({id:t.id,state:t.state,agentState:t.agentState,queueState:t.queueState,hints:t.hints.length})).sort((a,b)=>a.id.localeCompare(b.id)):[];
  const admission=admissionState==="calculated"?a.rows.map(t=>({code:t.code,state:t.state,added:t.added.length})).sort((a,b)=>a.code.localeCompare(b.code)):[];
  const signals=healthState==="calculated"?h.signals.map(t=>t.id==="growth_shift"?"growth-"+t.direction:"forecast-"+t.years).sort():[];
  return validateResearchRevision({schema:1,hashes,verified,tasksState,admissionState,healthState,tasks,admission,signals});
 }
 function developmentResearchRevisionCompare(a,b){
  if(!a||!b)return {state:"not_comparable"};
  validateResearchRevision(a);validateResearchRevision(b);
  const comparable=a.tasksState==="calculated"&&b.tasksState==="calculated",before=new Map(a.tasks.map(t=>[t.id,t])),after=new Map(b.tasks.map(t=>[t.id,t]));
  return {state:"calculated",changedSources:researchRevisionFiles.filter(n=>a.hashes[n]!==b.hashes[n]),newTasks:comparable?b.tasks.filter(t=>!before.has(t.id)).map(t=>t.id):null,noLongerFlagged:comparable?a.tasks.filter(t=>!after.has(t.id)).map(t=>t.id):null,changedTasks:comparable?b.tasks.filter(t=>before.has(t.id)&&JSON.stringify(t)!==JSON.stringify(before.get(t.id))).map(t=>t.id):null,admittedDelta:a.admissionState==="calculated"&&b.admissionState==="calculated"?b.admission.reduce((s,t)=>s+t.added,0)-a.admission.reduce((s,t)=>s+t.added,0):null,newSignals:a.healthState==="calculated"&&b.healthState==="calculated"?b.signals.filter(t=>!a.signals.includes(t)):null,clearedSignals:a.healthState==="calculated"&&b.healthState==="calculated"?a.signals.filter(t=>!b.signals.includes(t)):null};
 }
 function developmentResearchRevisionNeedsRefresh(previous,m){
  const hashes=developmentResearchRevisionInputs(m);
  if(!previous)return true;
  validateResearchRevision(previous);
  return researchRevisionFiles.some(n=>previous.hashes[n]!==hashes[n]||hashes[n]!==null&&!previous.verified.includes(n));
 }
 function developmentRevisionSnapshot(report,m){
  const inputs=developmentRevisionInputs(m),v=report?.variants?.find(x=>x.id==="target")||report?.variants?.find(x=>x.id==="central");
  if(report?.schema!==developmentSchema||report.fingerprint!==m.data_fingerprint||!v||!Number.isInteger(report.base?.year)||!Number.isInteger(report.years)||report.years<1||report.years>15||v.summary?.year!==report.base.year+report.years||!validTarget(report.request?.target))throw Error("Нет согласованного расчёта.");
  const sources=[report.source,report.sector?.source,report.capacity?.source,...(report.regional?.datasets||[]).map(d=>d.source),report.fiscal?.source,report.fiscal?.programmes?.source,report.enterprises?.source].filter(Boolean);
  const verified=revisionFiles.filter(name=>sources.some(x=>x.name===name&&revisionHash(x.sha256)&&x.sha256===inputs.hashes[name]));
  if(!verified.includes("compare.json"))throw Error("Макроэкономическая база не сверена.");
  const snapshot={schema:developmentSchema,fingerprint:report.fingerprint,built:m.built,inputs,verified,baseYear:report.base.year,endYear:v.summary.year,target:report.request.target,reference:v.id,baseGdp:report.base.gdp,growth:v.params.growth,gdp:v.summary.gdp,gap:v.summary.gap,laborGap:v.summary.laborGap};
  if(report.agentBridge||report.admission||report.forecastHealth)snapshot.research=developmentResearchRevision(report,m);
  validateRevisionSnapshot(snapshot);return snapshot;
 }
 function validateRevisionSnapshot(x){
  const year=y=>Number.isInteger(y)&&y>=1991&&y<=2100;
  if(!x||!Number.isInteger(x.schema)||x.schema<15||!revisionHash(x.fingerprint)||typeof x.built!=="string"||!Number.isFinite(Date.parse(x.built))||!year(x.inputs?.closedYear)||x.inputs.closedYear!==Number(x.built.slice(0,4))-1||!x.inputs.hashes||Object.keys(x.inputs.hashes).length!==revisionFiles.length||!revisionFiles.every(name=>Object.hasOwn(x.inputs.hashes,name)&&(x.inputs.hashes[name]===null||revisionHash(x.inputs.hashes[name])))||!Array.isArray(x.verified)||new Set(x.verified).size!==x.verified.length||!x.verified.every(name=>revisionFiles.includes(name)&&revisionHash(x.inputs.hashes[name]))||!x.verified.includes("compare.json")||!year(x.baseYear)||!year(x.endYear)||x.endYear<=x.baseYear||x.endYear-x.baseYear>15||x.baseYear>x.inputs.closedYear||!validTarget(x.target)||x.reference!==(x.target===null?"central":"target")||![x.baseGdp,x.growth,x.gdp,x.gap,x.laborGap].every(Number.isFinite)||x.baseGdp<=0||x.gdp<=0||x.gap<0||x.laborGap<0||x.growth< -10||x.growth>20||x.target!==null&&x.growth!==x.target)throw Error("Некорректная версия сценария.");
  if(x.research!==undefined)validateResearchRevision(x.research);
  return x;
 }
 function developmentRevisionValidate(w){
  if(!w||w.schema!==1||!Number.isInteger(w.endYear)||!validTarget(w.target)||!Array.isArray(w.versions)||!w.versions.length||w.versions.length>8)throw Error("Некорректная история сценария.");
  for(const x of w.versions){validateRevisionSnapshot(x);if(x.endYear!==w.endYear||x.target!==w.target)throw Error("Изменена цель версии.");}
  return w;
 }
 function developmentRevisionCommand(w){
  developmentRevisionValidate(w);
  return "Сценарии развития России до "+w.endYear+" года"+(w.target===null?"":" с ростом ВВП "+w.target+"% в год");
 }
 function developmentRevisionChanges(old,inputs){
  validateRevisionSnapshot(old);
  if(!inputs||!Number.isInteger(inputs.closedYear)||!inputs.hashes||!revisionFiles.every(name=>Object.hasOwn(inputs.hashes,name)&&(inputs.hashes[name]===null||revisionHash(inputs.hashes[name]))))throw Error("Нет текущей версии данных.");
  return {files:revisionFiles.filter(name=>old.inputs.hashes[name]!==inputs.hashes[name]),closedYear:old.inputs.closedYear!==inputs.closedYear,model:old.schema!==developmentSchema};
 }
 function developmentRevisionAppend(w,x){
  validateRevisionSnapshot(x);
  if(!w)return developmentRevisionValidate({schema:1,endYear:x.endYear,target:x.target,versions:[x]});
  developmentRevisionValidate(w);
  if(w.endYear!==x.endYear||w.target!==x.target)throw Error("Нельзя менять цель отслеживаемого сценария.");
  const previous=w.versions.at(-1),changed=developmentRevisionChanges(previous,x.inputs);
  // A retry after missing input or a changed model can be meaningful even on identical files.
  const different=changed.files.length||changed.closedYear||previous.schema!==x.schema||JSON.stringify(previous.verified)!==JSON.stringify(x.verified)||["baseYear","baseGdp","growth","gdp","gap","laborGap"].some(k=>previous[k]!==x[k])||JSON.stringify(previous.research??null)!==JSON.stringify(x.research??null);
  return different?developmentRevisionValidate({...w,versions:[...w.versions,x].slice(-8)}):w;
 }
 function developmentRevisionCompare(a,b){
  validateRevisionSnapshot(a);validateRevisionSnapshot(b);
  if(a.endYear!==b.endYear||a.target!==b.target)throw Error("Разные конечные цели.");
  const sameBase=a.baseYear===b.baseYear;
  return {sameBase,baseGdpRevision:sameBase?b.baseGdp-a.baseGdp:null,terminalGdpDelta:b.gdp-a.gdp,growthDelta:b.growth-a.growth,investmentGapDelta:sameBase?b.gap-a.gap:null,laborGapDelta:b.laborGap-a.laborGap,changedFiles:developmentRevisionChanges(a,b.inputs).files,modelChanged:a.schema!==b.schema};
 }
 // A dedicated decision-analysis packet. No new assumptions or unrestricted
 // commands are accepted from the language model.
 // Independently rerun the macro/IO parts of registered alternatives.
 // Never take numeric parameters, commands or URLs from the language model.
 function developmentDecisionRecheck(report,matrix,macroCalculate,ioCalculate){
  const d=report?.decisions,v=report?.variants?.find(x=>x.id===d?.reference);
  if(d?.state!=="calculated"||!v||!Array.isArray(d.rows)||d.rows.length>14||!Number.isInteger(report.years)||report.years<1||report.years>15||typeof macroCalculate!=="function")throw Error("Нет актуального реестра.");
  const finite=Number.isFinite,close=(a,b)=>Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b)),valid=x=>finite(x)&&x>=0;
  const rows=[];
  for(const x of d.rows){
   const macro=x.checks.find(c=>c.id==="macro"),sector=x.checks.find(c=>c.id==="sector");
   if(x.id==="requested"||macro?.state!=="within")continue;
   const source=x.id==="preserve-target"?report.alternatives?.fixedTarget?.alternative?.params:null;
   if(x.id==="preserve-target"&&!source)throw Error("Нет параметров сохранения цели.");
   const p={...(source||v.params),growth:x.growth};
   if(p.years!==report.years||!finite(x.growth)||x.growth< -10||x.growth>20||fields.some(([key,,lo,hi])=>!finite(p[key])||p[key]<lo||p[key]>hi))throw Error("Недопустимая альтернатива.");
   const m=macroCalculate(report.base,p);
   if(m.length!==report.years||m.some((r,i)=>r.year!==report.base.year+i+1||![r.gdp,r.required,r.budget,r.gap,r.employmentNeed,r.employmentAvailable,r.laborGap].every(valid)||!close(r.gap,Math.max(0,r.required-r.budget))||!close(r.laborGap,Math.max(0,r.employmentNeed-r.employmentAvailable))))throw Error("Не пройдена проверка макробаланса.");
   const macroWithin=m.every(r=>r.gap<=1e-9*Math.max(1,r.required,r.budget)&&r.laborGap<=1e-9*Math.max(1,r.employmentNeed,r.employmentAvailable));
   let io=null;
   if(sector?.state==="within"){
    const q=report.resources?.initial?.params;
    if(!q||!Array.isArray(matrix?.names)||!matrix.names.length||typeof ioCalculate!=="function"||x.growth<0)throw Error("Нет отраслевых параметров.");
    const r=ioCalculate(matrix,{...q,years:report.years,growth:matrix.names.map(()=>x.growth)});
    if(r.length!==report.years||r.some((z,i)=>z.year!==i+1||![z.alpha,z.demand,z.actualDemand,z.actualImport,z.investment].every(valid)||z.alpha>1||!close(z.actualDemand,z.alpha*z.demand)||z.actualImport>q.importLimit+1e-8*Math.max(1,q.importLimit)||z.investment>q.investment+1e-8*Math.max(1,q.investment)))throw Error("Не пройдена проверка отраслевых лимитов.");
    io={minimumFraction:Math.min(...r.map(z=>z.alpha)),within:r.every(z=>z.alpha>=1-1e-8)};
   }
   rows.push({id:x.id,title:x.title,growth:x.growth,macro:summary(m),macroWithin,io,reproduced:macroWithin&&(!io||io.within),otherChecksRecomputed:false});
  }
  return {state:rows.length?"calculated":"unavailable",fingerprint:report.fingerprint,endYear:d.endYear,rows,originalTarget:d.rate,adopted:false,note:"Повторно рассчитаны только макроэкономические и межотраслевые части уже зарегистрированных альтернатив. Бюджетные, территориальные и продуктовые проверки не повторялись. Исходная цель и история не изменены; финансирование не подтверждено."};
 }
 function developmentDecisionActions(report){
  const row=report?.decisions?.rows?.find(x=>x.id==="requested");
  if(!row||!Array.isArray(row.checks)||report.decisions.state!=="calculated")throw Error("Нет проверенного реестра.");
  const routes={
   macro:{id:"investment",label:"Проверить инвестиционные пороги",section:"dev-plan-investment-sensitivity",ready:report.investmentSensitivity?.state==="calculated"},
   sector:{id:"chains",label:"Проверить распределение спроса и ограничения поставщиков",section:"dev-plan-chain-allocation",ready:report.chainAllocation?.state==="calculated"},
   regional:{id:"regions",label:"Проверить территориальные предпосылки",section:"dev-plan-decisions",ready:report.regionalFiscal?.state==="calculated"},
   fiscal:{id:"budget",label:"Сопоставить бюджетные ограничения",section:"dev-plan-decisions",ready:report.regionalFiscal?.state==="calculated"},
   capacity:{id:"capacity",label:"Проверить устойчивость отраслевых сценариев",section:"dev-plan-sector-robustness",ready:report.robustness?.state==="calculated"},
   programmes:{id:"research",label:"Посмотреть задачи на восполнение данных",section:"dev-plan-public",ready:true},
   enterprises:{id:"enterprises",label:"Проверить документальные наблюдения предприятий",section:"dev-plan-enterprise-history",ready:report.enterpriseHistory?.state==="calculated"}
  };
  const actions=row.checks.filter(x=>["constraint","unknown"].includes(x.state)&&Object.hasOwn(routes,x.id)).map(x=>{
   const a=routes[x.id];return {id:a.ready?a.id:"research",domain:x.id,label:a.ready?a.label:"Посмотреть задачи на восполнение данных",section:a.ready?a.section:"dev-plan-public"};
  }).filter((x,i,all)=>all.findIndex(y=>y.id===x.id)===i);
  if(report.decisions.rows.some(x=>x.id!=="requested"&&x.checks.some(c=>c.id==="macro"&&c.state==="within")))actions.unshift({id:"recheck",domain:"macro",label:"Повторно рассчитать альтернативы",section:"dev-plan-decision-recheck"});
  return actions;
 }
 function developmentDecisionEvidence(report){
  const d=report?.decisions,hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),num=x=>{if(!Number.isFinite(x))throw Error("Некорректное число.");return String(Number(x.toPrecision(10)));};
  if(d?.state!=="calculated"||!hash(report.fingerprint)||!hash(report.source?.sha256)||!Number.isInteger(d.endYear)||!Array.isArray(d.rows)||!d.rows.length||d.rows.length>14||!Array.isArray(d.preferred)||d.rows[0].id!=="requested")throw Error("Нет проверенного реестра решений.");
  const domains=["macro","sector","regional","fiscal","capacity","programmes","enterprises"],state={within:"проходит условно",constraint:"ограничение",unknown:"не установлено"},href="scenario.html#dev-plan-decisions",cards=[];
  if(new Set(d.rows.map(x=>x.id)).size!==d.rows.length||d.rows.some(x=>typeof x.id!=="string"||!/^[-a-z0-9]+$/.test(x.id)||!Number.isFinite(x.growth)||x.growth< -10||x.growth>20||x.financingEstablished!==false||x.integratedFeasibilityEstablished!==false||x.macroEndYear!==d.endYear||!Array.isArray(x.checks)||x.checks.length!==domains.length||x.checks.some((c,i)=>c.id!==domains[i]||!Object.hasOwn(state,c.state))))throw Error("Реестр решений не согласован.");
  const candidates=d.rows.filter(x=>x.id.startsWith("product-")&&x.checks.slice(0,5).every(c=>c.state==="within")&&x.growth<=d.rate+1e-8),best=candidates.length?Math.max(...candidates.map(x=>x.growth)):null;
  const preferred=best===null?[]:candidates.filter(x=>Math.abs(x.growth-best)<=1e-8).map(x=>x.id);
  if(d.bestGrowth!==best||JSON.stringify(preferred)!==JSON.stringify(d.preferred)||d.selection!==(best===null?"not_established":"conditional_five_screen")||d.rows[0].growth!==d.rate)throw Error("Выбор не воспроизведён.");
  if(d.frontier&&JSON.stringify(d.frontier)!==JSON.stringify(developmentAlternativeFrontier(d.rows,d.rate)))throw Error("Граница альтернатив не воспроизведена.");
  const add=(title,description,limit)=>{if(cards.length>=5||description.length>800||limit.length>300)throw Error("Превышен размер карточки.");cards.push({id:"knowledge-"+(cards.length+1),title,description,limit,href});};
  const domainTitles=["макро","отрасли","регионы","бюджет","продукты","госпрограммы","предприятия"];
  const row=x=>x.id+" — "+num(x.growth)+"%/год; "+x.checks.map((c,i)=>domainTitles[i]+": "+state[c.state]).join(", ");
  const limit="Условные проверки; финансирование, поставки и общая выполнимость не подтверждены.";
  add("Исходная цель и статус решения","Конечный год "+d.endYear+"; "+row(d.rows[0])+". "+(best===null?"Выбор по пяти сопоставимым проверкам не установлен.":"Условный выбор: "+preferred.join(", ")+"; темп "+num(best)+"%/год.")+" SHA-256 архива "+report.fingerprint+".",limit);
  const condensed=x=>x.id+" "+num(x.growth)+"%/год: "+x.checks.map(c=>c.state==="within"?"+":c.state==="constraint"?"!":"?").join(" ");
  const groups=[["Прежние ресурсные ограничения",d.rows.filter(x=>["macro-limit","io-limit","regional-limit","preserve-target"].includes(x.id))],["Бюджетные альтернативы",d.rows.filter(x=>x.id.startsWith("budget-"))],["Альтернативы с продуктовыми мощностями",d.rows.filter(x=>x.id.startsWith("product-"))]];
  for(const [title,rows] of groups)add(title,rows.length?rows.map(condensed).join(". ")+". Порядок: макро, отрасли, регионы, бюджет, продукты, программы, предприятия. + условно проходит; ! разрыв; ? не установлено.":"Рассчитанные альтернативы этой группы отсутствуют.",limit);
  const checks=d.rows[0].checks.filter(c=>c.state!=="within").map(c=>c.title);
  if(checks.some(x=>typeof x!=="string"||x.length>100))throw Error("Некорректные названия проверок.");
  const actions=developmentDecisionActions(report);
  add("Приоритеты проверки планового решения","Ограничения или неизвестные результаты исходной цели: "+(checks.join("; ")||"нет в перечисленных проверках")+". Доступные действия: "+(actions.map(a=>a.id).join(", ")||"нет")+". SHA-256 макробазы "+report.source.sha256+".","Предлагать только проверяемые следующие исследования и расчёты; не утверждать снятие ограничений, не менять цель и не выдумывать числа.");
  return {kind:"development-decisions",fingerprint:report.fingerprint,cards,total:cards.length,eligible:cards.length,actions:actions.map(a=>a.id)};
 }
 // Fresh calculation packet for the existing audited cloud-analysis flow.
 // Research assignments are derived from diagnostic states, not invented by an LLM.
 function developmentResearchTasks(diagnostic){
  if(!diagnostic||!Array.isArray(diagnostic.checks)||diagnostic.checks.length!==8||diagnostic.jointFeasibility!=="not_established")throw Error("Нет проверенной диагностики");
  const catalog=[
   ["investment","macro","Инвестиции","Инвестиционные источники","инвестиции основной капитал источники финансирования"],
   ["labor","macro","Трудовые ресурсы","Кадровая обеспеченность","занятость рабочая сила производительность труда"],
   ["sector","sector",null,"Межотраслевые связи","межотраслевой баланс конечный спрос импорт"],
   ["capacity","capacity",null,"Производственные мощности","загрузка производственных мощностей промышленность"],
   ["regional","regional",null,"Региональная обеспеченность","региональные отгрузки промышленное производство"],
   ["fiscal","fiscal",null,"Бюджетные ресурсы","федеральный бюджет доходы расходы дефицит"],
   ["programmes","programmes",null,"Эффекты государственных программ","государственные программы показатели результаты"],
   ["enterprises","enterprises",null,"Предприятия и поставки","предприятия мощности цепочки поставок материальные потоки"]
  ];
  const result=[];
  for(const [id,domain,label,title,query] of catalog){
   const matches=diagnostic.checks.filter(x=>x.domain===domain&&(!label||x.label===label));
   if(matches.length!==1||!["within","constraint","unknown"].includes(matches[0].state))throw Error("Несогласованные проверки");
   const state=matches[0].state;
   if(state!=="within")result.push({id,title,query,state,priority:state==="constraint"?1:2});
  }
  return result.sort((a,b)=>a.priority-b.priority);
 }
 // Connect scenario-specific evidence gaps to scheduled, verified agent reports.
 function developmentAgentBridge(report,manifest,entry,publication=null){
  const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),fingerprint=manifest?.data_fingerprint;
  if(!hash(fingerprint)||report?.fingerprint!==fingerprint||!manifest.files||report.source?.sha256!==manifest.files["compare.json"]?.sha256||!hash(report.source?.sha256))throw Error("Нет согласованного расчёта и манифеста.");
  const ref=report.variants?.find(v=>v.id==="target")||report.variants?.find(v=>v.id==="central"),review=report.review?.variants?.find(v=>v.id===ref?.id);
  if(!ref||!review)throw Error("Нет диагностики выбранной цели.");
  const tasks=developmentResearchTasks(review),catalog={
   investment:["planning",["compare.json"],"dev-plan-investment-finance"],
   labor:["coverage",["compare.json","labor-data.json"],"reproduction-plan"],
   sector:["planning",["sectors.json"],"dev-plan-supply-substitution"],
   capacity:["discovery",["capital-data.json"],"dev-plan-sector-robustness"],
   regional:["coverage",["regional-manufacturing.json","regional-mining-energy.json"],"dev-plan-regional-resilience"],
   fiscal:["quality",["federal-budget.json"],"dev-plan-decisions"],
   programmes:["planning",["programme-budget.json"],"dev-plan-decisions"],
   enterprises:["discovery",["economic-ai-physical.json","sme-finance.json"],"dev-plan-enterprise-history"]
  };
  const d=entry?.data,verified=hash(entry?.sha256)&&entry.sha256===manifest.files["economic-ai-agents.json"]?.sha256&&d?.schema===1&&Array.isArray(d.agents)&&d.agents.length<=20&&new Set(d.agents.map(a=>a.id)).size===d.agents.length;
  const agents=verified?d.agents:[],queue=verified&&d.research_queue?.schema===1&&Array.isArray(d.research_queue.tasks)?d.research_queue.tasks:[];
  const ex=publication?.researchExecution,pub=publication?.researchQueue;
  const hintsValid=publication?.schema===1&&publication.fingerprint===fingerprint&&pub?.schema===1&&pub.fingerprint===fingerprint&&pub.agentSha256===entry?.sha256&&ex?.schema===1&&ex.fingerprint===fingerprint&&Array.isArray(pub.tasks)&&Array.isArray(ex.rows)&&Array.isArray(ex.sources)&&ex.rows.length<=10&&pub.tasks.length<=10&&ex.sources.length<=10&&new Set(ex.rows.map(r=>r.id)).size===ex.rows.length&&new Set(ex.sources.map(r=>r.name)).size===ex.sources.length;
  const referenced=report.source?[report.source,report.sector?.source,report.capacity?.source,...(report.regional?.datasets||[]).map(x=>x.source),report.fiscal?.source,report.fiscal?.programmes?.source,report.enterprises?.source,report.enterpriseFinance?.source]:[];
  const rows=tasks.map(t=>{
   const [owner,files,section]=catalog[t.id],agent=agents.find(a=>a.id===owner),job=queue.find(q=>q.owner===owner);
   const agentState=["ok","attention","waiting"].includes(agent?.state)?agent.state:"unknown",queueState=["ready_for_review","blocked","needs_data"].includes(job?.state)?job.state:"unknown";
   const inputs=files.map(name=>{const sha=manifest.files[name]?.sha256;return {name,sha256:hash(sha)?sha:null,state:hash(sha)?referenced.some(r=>r?.name===name&&r.sha256===sha)?"used_in_report":"registered":"missing"};});
   let hints=[],searchState="not_available";
   if(verified&&hintsValid&&pub.tasks.some(x=>x.id==="scenario-"+t.id)){
    const row=ex.rows.find(x=>x.id==="scenario-"+t.id);
    if(row&&["evidence_found","not_configured","inputs_unavailable","no_match"].includes(row.state)&&row.taskResolved===false&&Array.isArray(row.findings)&&row.findings.length<=7&&Array.isArray(row.sources)&&row.sources.every(name=>ex.sources.some(x=>x.name===name&&x.state==="verified"&&hash(x.sha256)&&manifest.files[name]?.sha256===x.sha256))){
     searchState=row.state;
     hints=row.findings.filter(x=>["reference_observation","document_candidate"].includes(x.kind)&&typeof x.title==="string"&&x.title.length<=500&&typeof x.source==="string"&&/^https:\/\/[a-z0-9.-]+(?:\/[^\s\\]*)?$/i.test(x.source)&&row.sources.includes(x.dataset)).map(x=>({kind:x.kind,title:x.title,url:x.source,dataset:x.dataset,year:Number.isInteger(x.year)?x.year:null,planningEligible:false}));
    }
   }
   return {...t,owner,agentState,queueState,blockers:queueState==="blocked"&&Array.isArray(job.blockers)?job.blockers.filter(x=>typeof x==="string"&&/^[a-z-]+$/.test(x)).slice(0,10):[],section,inputs,searchState,hints,taskResolved:false,planningEligible:false};
  });
  return {state:"calculated",fingerprint,reference:ref.id,agentSource:verified?{name:"economic-ai-agents.json",sha256:entry.sha256,built:d.built}:null,rows,counts:{tasks:rows.length,withHints:rows.filter(r=>r.hints.length).length,missingInputs:rows.filter(r=>r.inputs.some(x=>x.state==="missing")).length},jointFeasibility:"not_established",note:"Задачи сформированы по текущей цели, а не по публичному демонстрационному сценарию. Состояния агентов — из сверенного архива. Материалы публичного поиска — только указатели на кандидатов; сверяются отпечаток и заявленные хеши каталогов, но сами найденные документы здесь не проверяются. Новые коэффициенты в модели не поступают, ограничения не снимаются. Очередь рекомендаций не означает запуск фоновой работы."};
 }
 // Narrow experimental admission: never replace an existing verified observation.
 function developmentAdmission(baseEntry,discoveryEntry,manifest,plan,baselines,calculate){
  const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),validEntry=(e,n)=>hash(e?.sha256)&&e.sha256===manifest?.files?.[n]?.sha256;
  if(!validEntry(baseEntry,"compare.json")||!hash(manifest?.data_fingerprint)||!Number.isInteger(plan?.base?.year)||typeof baselines!=="function"||typeof calculate!=="function")throw Error("Нет проверенной базы.");
  const closed=Number(manifest.built?.slice(0,4))-1;
  if(!Number.isInteger(closed)||closed<plan.base.year)throw Error("Некорректный год отсечения.");
  const specs=[
   ["NY.GDP.MKTP.KD","GDP (constant 2015 US$)","долл. США в ценах 2015 года",x=>Number.isFinite(x)&&x>0],
   ["SL.TLF.TOTL.IN","Labor force, total","человек",x=>Number.isFinite(x)&&x>0],
   ["SL.UEM.TOTL.ZS","Unemployment, total (% of total labor force) (modeled ILO estimate)","% рабочей силы",x=>Number.isFinite(x)&&x>=0&&x<100],
   ["NE.GDI.FTOT.ZS","Gross fixed capital formation (% of GDP)","% ВВП",x=>Number.isFinite(x)&&x>=0&&x<=100]
  ];
  const verified=validEntry(discoveryEntry,"economic-ai-discovery.json")&&discoveryEntry.data?.schema===1;
  const base=baseEntry.data,merged={...base},rows=[];
  for(const [code,title,unit,valid] of specs){
   const original=base?.[code],candidate=verified?discoveryEntry.data.rows?.[code]:null;
   const result={code,state:"no_candidate",overlap:0,conflicts:[],added:[],planningEligible:false};
   rows.push(result);
   if(!verified){result.state="source_unavailable";continue;}
   if(!candidate)continue;
   const expected="https://api.worldbank.org/v2/country/RUS/indicator/"+code+"?format=json&per_page=200";
   if(original?.unit!==unit||!original.values||candidate.title!==title||candidate.status!=="ok"||candidate.url!==expected||typeof candidate.definition!=="string"||!candidate.definition.trim()||!candidate.values||typeof candidate.values!=="object"||Array.isArray(candidate.values)){result.state="metadata_mismatch";continue;}
   const existing=original.values,values=candidate.values,years=Object.keys(values);
   if(years.length>150||years.some(y=>!/^\d{4}$/.test(y)||Number(y)<1991||!valid(values[y]))){result.state="invalid_values";continue;}
   const overlap=years.filter(y=>Number(y)<=closed&&Object.hasOwn(existing,y));
   result.overlap=overlap.length;result.conflicts=overlap.filter(y=>!valid(existing[y])||Math.abs(existing[y]-values[y])>1e-9*Math.max(1,Math.abs(existing[y]),Math.abs(values[y]))).sort();
   if(result.conflicts.length){result.state="conflict";continue;}
   if(overlap.length<3){result.state="insufficient_overlap";continue;}
   const added=years.filter(y=>Number(y)<=closed&&!Object.hasOwn(existing,y)).sort();
   if(!added.length){result.state="already_registered";continue;}
   merged[code]={...original,values:{...existing,...Object.fromEntries(added.map(y=>[y,values[y]]))}};
   result.added=added;result.state="experimental_extension";result.planningEligible=true;
  }
  const count=rows.reduce((s,r)=>s+r.added.length,0);
  let experiment=null;
  if(count){
   const b=baselines(merged),v=plan.variants?.find(x=>x.id==="target")||plan.variants?.find(x=>x.id==="central");
   if(v&&Array.isArray(b)){
    const compatible=b.filter(x=>Number.isInteger(x.year)&&x.year<=closed&&x.year<=plan.base.year+plan.years-1).sort((a,b)=>b.year-a.year),latest=compatible[0];
    const horizon=latest?plan.base.year+plan.years-latest.year:0;
    if(latest&&horizon>=1&&horizon<=15){
     const params={...v.params,years:horizon},output=summary(calculate(latest,params));
     if(output.year!==plan.base.year+plan.years||![output.gdp,output.gap,output.laborGap].every(Number.isFinite))throw Error("Несогласованный эксперимент.");
     experiment={baseYear:latest.year,params,summary:output,reference:v.id,originalBaseYear:plan.base.year,originalSummary:v.summary,adopted:false};
    }
   }
  }
  return {state:"calculated",fingerprint:manifest.data_fingerprint,source:{name:"compare.json",sha256:baseEntry.sha256},candidateSource:verified?{name:"economic-ai-discovery.json",sha256:discoveryEntry.sha256}:null,closedYear:closed,rows,admittedObservations:count,experiment,adopted:false,note:"Узкий экспериментальный допуск четырёх рядов WDI: точный код, название, исходная единица, URL России, статус источника, допустимые значения, не менее трёх совпадающих годовых наблюдений, отсутствие конфликтов. Дополняются только отсутствующие закрытые годы; основной архив и исходный сценарий не меняются. Совпадение не доказывает независимость источника. Эксперимент использует прежние темпы и конечный год; не подтверждает новую калибровку или общую выполнимость."};
 }
 function developmentChatEvidence(plan,checks,diagnostic,fingerprint,macroHash,href){
  const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
  if(!hash(fingerprint)||!hash(macroHash)||typeof href!=="string"||!/^scenario\.html\?dev-plan=[^\s\\#]+#development-planner$/.test(href))throw Error("Нет проверенного расчёта.");
  const v=plan.variants.find(x=>x.id==="target")||plan.variants.find(x=>x.id==="central");
  if(!v||v.summary.year!==plan.base.year+plan.years||diagnostic?.reference!==v.id||diagnostic.jointFeasibility!=="not_established")throw Error("Несогласованная диагностика.");
  const fmt=n=>{if(!Number.isFinite(n))throw Error("Некорректное число");return String(Number(n.toFixed(2)));};
  const cards=[];
  const add=(title,description,limit)=>{if(description.length>800||limit.length>300)throw Error("Размер карточки");cards.push({id:"knowledge-"+(cards.length+1),title,description,limit,href});};
  add("Исходная цель и макроэкономика","База "+plan.base.year+" г.; горизонт "+plan.years+" лет; "+v.title+": рост "+fmt(v.params.growth)+"%/год, конечный ВВП "+fmt(v.summary.gdp/1e9)+" млрд долл. 2015 г.; инвестиционный разрыв "+fmt(v.summary.gap/1e9)+" млрд долл. 2015 г.; разрыв занятости "+fmt(v.summary.laborGap/1e6)+" млн чел.; SHA-256 "+macroHash+".","Условная траектория, не прогноз. Инвестиционные и трудовые предпосылки не гарантированы.");
  const io=checks.sector?.variants?.find(x=>x.id===v.id&&x.state==="calculated"),f=checks.fiscal?.variants?.find(x=>x.id===v.id);
  add("Отраслевые и бюджетные ограничения",(io&&hash(checks.sector.source?.sha256)?"Баланс 2021 г.; выполнимая доля дополнительного спроса последнего периода "+fmt(io.summary.fraction*100)+"%. ":"Отраслевой расчёт не установлен. ")+(f&&hash(checks.fiscal.source?.sha256)?"Бюджет "+checks.fiscal.year+" г.; сальдо последнего периода "+fmt(f.last.balance)+" млрд руб.; накопленные дефициты "+fmt(f.cumulativeDeficit)+" млрд руб.":"Бюджетный расчёт не установлен."),"Самостоятельные стресс-тесты, не перевод роста ВВП в спрос; доходы бюджета фиксированы. Разные годы, цены и единицы не суммируются.");
  const state={within:"в условных пределах",constraint:"выявлен разрыв",unknown:"не установлено"};
  add("Сводка проверок",diagnostic.checks.map(x=>x.label+" — "+state[x.state]).join("; ")+".","Совместная выполнимость не установлена. Наличие наблюдений предприятий не подтверждает их мощности и поставки.");
  const a=diagnostic.alternatives;
  add("Условные макроальтернативы",(a?.fixedResources?.state==="calculated"?"При прежних ресурсах найден темп "+fmt(a.fixedResources.alternative.params.growth)+"%/год. ":"Темп при прежних ресурсах не установлен. ")+(a?.fixedTarget?.state==="calculated"?"При сохранении цели: норма инвестиций "+fmt(a.fixedTarget.alternative.params.budget)+"% предыдущего ВВП; рост производительности "+fmt(a.fixedTarget.alternative.params.productivity)+"%/год.":"Альтернатива с сохранением цели не установлена."),"Проверка только макромодели; финансирование и другие ограничения не сняты. Исходная цель не изменена.");
  add("Недостающие проверки",diagnostic.actions.slice(0,5).join(" ").slice(0,700)||"Дополнительная проверка источников и межмодельных связей.","Не утверждать выполнение исследований. Отсутствие подтверждения не означает отсутствие ограничения.");
  return {kind:"development-chat",fingerprint,cards,total:cards.length,eligible:cards.length};
 }
 // Bounded deterministic routing over the current verified calculation.
 function developmentToolRoute(query,report){
  const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
  if(typeof query!=="string"||!query.trim()||query.length>300)throw Error("Введите запрос длиной до 300 символов.");
  if(report?.kind!=="historical_calibrated_development_scenarios"||!hash(report.fingerprint)||!hash(report.source?.sha256))throw Error("Сначала выполните актуальный расчёт.");
  const q=query.toLowerCase().replace(/ё/g,"е"),num=x=>{if(!Number.isFinite(x))throw Error("Нет проверенного числа.");return String(Number(x.toPrecision(6)));};
  // Select the actual target (or central scenario), never a more favorable variant.
  const reviewCheck=(r,domain,label)=>{
   const reference=r.variants?.find(v=>v.id==="target")||r.variants?.find(v=>v.id==="central");
   if(!reference)return null;
   const rows=r.review?.variants?.filter(v=>v.id===reference.id);
   if(rows?.length!==1||!Array.isArray(rows[0].checks))return null;
   const checks=rows[0].checks.filter(x=>x.domain===domain&&(!label||x.label===label));
   return checks.length===1&&["within","constraint"].includes(checks[0].state)?checks[0]:null;
  };
  const nonnegative=x=>Number.isFinite(x)&&x>=0;
  const definitions=[
   {id:"labor",test:/занятост|безработиц|кадров|трудов|рабоч(?:ая|ей|ую) сил|производительност.*труд/,title:"Трудовые ресурсы и кадровый разрыв",section:"reproduction-plan",read:r=>{const x=reviewCheck(r,"macro","Трудовые ресурсы");const gap=x?.detail?.gap;return nonnegative(gap)?"Разрыв занятости последнего года: "+num(gap/1e6)+" млн чел.":null;},limit:"Условная потребность макромодели, не подтверждение доступности работников или квалификаций."},
   {id:"sector",test:/межотрасл|конечн.*спрос|отраслев.*диспропорц|мрб/,title:"Межотраслевые ограничения",section:"dev-plan-sector-robustness",read:r=>{const x=reviewCheck(r,"sector"),f=x?.detail?.minimumFraction;return nonnegative(f)&&f<=1?"Минимальная выполнимая доля спроса за горизонт: "+num(f*100)+"%.":null;},limit:"Стресс-тест на заданном балансе и допущениях; не доказательство общего равновесия."},
   {id:"capacity",test:/загрузк.*мощност|продуктов.*мощност|дефицит.*мощност/,title:"Продуктовые мощности",section:"development-planner",read:r=>{const x=reviewCheck(r,"capacity"),d=x?.detail;return Number.isInteger(d?.observed)&&d.observed>0&&Array.isArray(d.products)&&d.products.length<=d.observed?"Проверено продуктов: "+num(d.observed)+"; с выявленным разрывом мощности: "+num(d.products.length)+".":null;},limit:"Только охваченные продуктовые наблюдения; не национальная оценка производственных мощностей."},
   {id:"bottlenecks",test:/узк(?:ие|их|ими|ое|ого) мест|диспропорц|слаб(?:ые|ых|ое) звен/,title:"Диагностика диспропорций",section:"dev-plan-agent-bridge",read:r=>{const ref=r.variants?.find(v=>v.id==="target")||r.variants?.find(v=>v.id==="central");const rows=r.review?.variants?.filter(v=>v.id===ref?.id);if(!ref||rows?.length!==1)return null;const v=rows[0],tasks=developmentResearchTasks(v);return "Подтверждённых в условной модели разрывов: "+tasks.filter(t=>t.state==="constraint").length+"; неполных проверок: "+tasks.filter(t=>t.state==="unknown").length+". "+tasks.slice(0,3).map(t=>t.title).join("; ");},limit:"Разрывы условны; неполные проверки не считаются устранёнными. Общая выполнимость не установлена."},
   {id:"forecast",test:/прогноз|предсказ|точност|темп.*рост|динамик|ввп/,title:"Прогноз и контроль качества",section:"dev-plan-adaptive-forecast",read:r=>{const a=r.adaptiveForecast;if(a?.state!=="calculated")return null;const rows=a.results.filter(x=>x.state==="calculated");if(!rows.length)return null;return rows.map(x=>x.years+" г.: оценка ВВП "+num(x.current.adaptive/1e9)+" млрд долл. 2015 г., MAPE "+num(x.metrics.adaptive)+"%").join("; ")+(r.forecastHealth?.state==="calculated"?"; сигнал пересмотра: "+(r.forecastHealth.reviewRequired?"есть":"не выявлен"):"");},limit:"Историческая проверка на текущей редакции данных, не гарантия точности."},
   {id:"investment",test:/инвест|капитал|вложен|производственн.*мощност/,title:"Инвестиции и производственные мощности",section:"dev-plan-joint-investment",read:r=>{const a=r.jointInvestment;return a?.state==="calculated"?"Суммарный дополнительный спрос "+num(a.total)+"; вложения "+num(a.investment)+" млрд руб. оценки баланса 2021 г.":null;},limit:"Условный оптимум при заданных ограничениях, не подтверждённая финансовая обеспеченность."},
   {id:"finance",test:/финанс|кредит|долг|процентн.*ставк|бюджет/,title:"Финансовая реализуемость",section:"dev-plan-investment-finance",manual:true,prerequisite:r=>r.jointInvestment?.state==="calculated",read:r=>{const a=r.financeConstrainedPlan;return a?.state==="calculated"&&a.financial?.within===true?"Согласованный условный спрос "+num(a.total)+"; вложения "+num(a.investment)+" млрд руб. 2021 г.; лимиты финансового календаря соблюдены.":null;},limit:"Необходимы явные лимиты собственных средств, бюджета, кредита и обслуживания долга; реальные источники не установлены."},
   {id:"supply",test:/постав|импорт|замещ|цепоч|снабжен/,title:"Цепочки поставок и замещение",section:"dev-plan-supply-substitution",manual:true,prerequisite:r=>r.sectorMix?.state==="calculated",read:r=>{const a=r.supplyNetwork;if(a?.state==="calculated"&&a.outages?.length)return "Наибольшая потеря спроса: "+a.outages[0].name+" — "+num(a.outages[0].lost)+" млрд руб. оценки 2021 г.";const b=r.supplySubstitution;return b?.state==="calculated"?"Потеря спроса "+num(b.lost)+"; условное восстановление "+num(b.gain)+" млрд руб. оценки 2021 г.":null;},limit:"Нужно задать нарушение и коэффициент замещения. Нет подтверждения реальных поставщиков и технологии."},
   {id:"regional",test:/регион|территор|логист|транспорт|размещен/,title:"Территориальное размещение",section:"dev-plan-regional-resilience",manual:true,prerequisite:r=>r.regional?.state==="calculated",read:r=>{const a=r.regionalResilience;return a?.state==="calculated"?"База "+a.year+" г.; достижимый прирост "+num(a.achieved)+"; минимизированная максимальная потеря "+num(a.resilient.worstLoss)+" млн руб.":null;},limit:"Требуются выбранная группа, цель и региональные лимиты; не физическая мощность."},
   {id:"banks",test:/банк|банковск/,title:"Банковская отчётность",section:"dev-plan-bank-evidence",read:r=>{const a=r.bankEvidence;return a?.state==="calculated"?a.period+": охват "+num(a.matched)+" из "+num(a.cohort)+" банков когорты; убыточных "+num(a.lossMaking)+".":null;},limit:"Выборка отчётности ЦБ не равна доступному объёму кредитования."},
   {id:"enterprise",test:/предприяти|компани|мсп|оквэд|фнс/,title:"Финансовые показатели предприятий",section:"dev-plan-enterprise-finance",read:r=>{const a=r.enterpriseFinance;return a?.state==="calculated"?"Финансовый год "+a.financialYear+"; парных наблюдений "+num(a.total.paired)+" из "+num(a.total.total)+".":null;},limit:"Доходы и расходы выборки МСП, не свободный денежный поток или мощность."},
   {id:"decisions",test:/сценар|план|альтернатив|решени|развити|ограничен/,title:"Сравнение плановых решений",section:"dev-plan-decisions",read:r=>{const a=r.decisions;return a?.state==="calculated"?"Проверено вариантов: "+num(a.rows.length)+"; "+(a.bestGrowth===null?"условный выбор не установлен":"темп условного выбора "+num(a.bestGrowth)+"%/год")+".":null;},limit:"Совместная выполнимость государственного плана не подтверждена."}
  ];
  const matches=definitions.filter(d=>d.test.test(q)),tools=matches.slice(0,5).map(d=>{
   let description=null;try{description=d.read(report);}catch{}
   const state=description?"calculated":d.manual&&d.prerequisite(report)?"requires_input":"unavailable";
   return {id:d.id,title:d.title,section:d.section,state,description:description||(state==="requires_input"?"Расчёт требует явного выбора параметров в модуле.":"Проверенный результат недоступен."),limit:d.limit};
  });
  const cards=tools.map((d,i)=>({id:"knowledge-"+(i+1),title:d.title,description:d.description,limit:d.limit,href:"scenario.html#"+d.section}));
  return {state:tools.length?"routed":"unmatched",tools,omitted:Math.max(0,matches.length-tools.length),packet:tools.length?{kind:"development-tool-route",fingerprint:report.fingerprint,cards,total:cards.length,eligible:cards.length}:null,note:"Выбор по тематическим словам из запроса; не языковая модель и не свободное выполнение команд. Используются только результаты текущего расчёта. Неуказанные параметры не подставляются автоматически."};
 }
 // Execute only explicitly approved, bounded local tasks. Never invent assumptions.
 function developmentTaskBatch(query,report,approved,handlers){
  const route=developmentToolRoute(query,report),manual=new Set(["finance","supply","regional"]),ids=route.tools.map(t=>t.id);
  if(!Array.isArray(approved)||new Set(approved).size!==approved.length||approved.some(id=>!manual.has(id)||!ids.includes(id))||!handlers||typeof handlers!=="object")throw Error("Некорректный выбор задач.");
  const steps=[];
  for(const tool of route.tools){
   const {id,title,section}=tool;
   if(!approved.includes(id)){steps.push({id,title,section,state:tool.state==="calculated"?"reused":tool.state,description:tool.description,assumptions:null});continue;}
   const handler=Object.hasOwn(handlers,id)?handlers[id]:null;
   if(!handler||typeof handler.read!=="function"||typeof handler.run!=="function"||tool.state==="unavailable"){steps.push({id,title,section,state:"unavailable",description:"Нет доступного расчётного инструмента.",assumptions:null});continue;}
   let assumptions=null;
   try{
    assumptions=handler.read();
    if(!Array.isArray(assumptions)||!assumptions.length||assumptions.length>12||assumptions.some(x=>typeof x?.label!=="string"||x.label.length>200||typeof x.value!=="string"||!x.value.trim()||x.value.length>300))throw Error("Проверьте параметры.");
   }catch{steps.push({id,title,section,state:"requires_input",description:"Проверьте параметры в модуле.",assumptions:null});continue;}
   try{
    handler.run();
    const updated=developmentToolRoute(query,report).tools.find(x=>x.id===id);
    steps.push({id,title,section,state:updated?.state==="calculated"?"completed":"failed",description:updated?.state==="calculated"?updated.description:"Расчёт не подтверждён; откройте модуль.",assumptions});
   }catch{steps.push({id,title,section,state:"failed",description:"Расчёт не подтверждён; откройте модуль.",assumptions});}
  }
  return {state:!steps.length?"unmatched":steps.every(x=>["completed","reused"].includes(x.state))?"completed":"partial",fingerprint:report.fingerprint,query:query.trim(),steps,omitted:route.omitted,completed:steps.filter(x=>x.state==="completed").length,reused:steps.filter(x=>x.state==="reused").length,jointFeasibility:"not_established",note:"Последовательность локальных расчётов с явно подтверждёнными параметрами. Невыполненные задачи не считаются завершёнными; независимые результаты не доказывают общий оптимум. Облачный ИИ и внешние запросы не запускаются."};
 }
 // Reuse only an exactly matching, current published conditional scenario.
 function developmentPublishedAnswer(request,receipt,manifest,href){
  const no=()=>null;
  if(!revisionHash(manifest?.data_fingerprint)||!manifest.files||receipt?.schema!==1||receipt.fingerprint!==manifest.data_fingerprint||receipt.built!==manifest.built||!Array.isArray(receipt.cases)||receipt.cases.length!==2)return no();
  if(!request||request.years!==null||!Number.isInteger(request.endYear)||!validTarget(request.target)||typeof href!=="string"||!/^scenario\.html\?dev-plan=[^\s\\#]+#development-planner$/.test(href))return no();
  const cases=receipt.cases.filter(c=>c.endYear===request.endYear&&c.target===request.target&&c.state==="calculated");
  if(cases.length!==1)return no();
  const v=cases[0].current;
  if(!v||v.fingerprint!==manifest.data_fingerprint||v.built!==manifest.built||v.modelSchema!==developmentSchema||v.endYear!==request.endYear||!Number.isInteger(v.baseYear)||v.endYear-v.baseYear<1||v.endYear-v.baseYear>15||!Number.isFinite(v.growth)||request.target!==null&&v.growth!==request.target||!Number.isFinite(v.gdp)||v.gdp<=0||![v.investmentGap,v.laborGap].every(n=>Number.isFinite(n)&&n>=0))return no();
  const inputs=developmentRevisionInputs(manifest).hashes;
  if(!v.inputs||Object.keys(v.inputs).length!==revisionFiles.length||revisionFiles.some(n=>!Object.hasOwn(v.inputs,n)||v.inputs[n]!==inputs[n])||!Array.isArray(v.verified)||new Set(v.verified).size!==v.verified.length||!v.verified.includes("compare.json")||v.verified.some(n=>!revisionFiles.includes(n)||!revisionHash(inputs[n])))return no();
  const a=v.autonomy;if(a?.adopted!==false||a.jointFeasibility!=="not_established")return no();
  const fmt=n=>n.toLocaleString("ru-RU",{maximumFractionDigits:2});
  const blocks=["Готовый публичный сценарий до "+v.endYear+" года (база "+v.baseYear+" г.). Повторный расчёт не запускался.","Условный рост ВВП: "+fmt(v.growth)+"%/год; конечный ВВП: "+fmt(v.gdp/1e9)+" млрд долл. 2015 г.; инвестиционный разрыв: "+fmt(v.investmentGap/1e9)+" млрд долл. 2015 г.; разрыв занятости: "+fmt(v.laborGap/1e6)+" млн чел."];
  const fs=a.forecast?.rows;
  if(a.forecast?.state==="calculated"&&Array.isArray(fs)&&fs.length<=3&&new Set(fs.map(r=>r.years)).size===fs.length&&fs.every(r=>[1,3,5].includes(r.years)&&Number.isInteger(r.count)&&r.count>=5&&Number.isFinite(r.estimate)&&r.estimate>0&&Number.isFinite(r.mape?.adaptive)&&r.mape.adaptive>=0)&&fs.length)blocks.push("Адаптивные прогнозные оценки от базового года: "+fs.map(r=>r.years+" г. — "+fmt(r.estimate/1e9)+" млрд долл. 2015 г. (MAPE "+fmt(r.mape.adaptive)+"%, проверок "+r.count+")").join("; ")+".");
  if(a.health?.state==="calculated"&&Array.isArray(a.health.signals)&&a.health.signals.length<=4)blocks.push("Сигналов пересмотра: "+a.health.signals.length+".");
  if(a.research?.state==="calculated"&&Array.isArray(a.research.tasks)&&a.research.tasks.length<=8)blocks.push("Нерешённых исследовательских задач: "+a.research.tasks.length+".");
  blocks.push("Это опубликованная условная траектория, не государственный план и не гарантия прогноза. Общая выполнимость не установлена. Экспериментальные результаты не приняты в основную модель. Для других параметров нужен новый расчёт.");
  return {answer:blocks.join("\n"),note:"Совпадение отпечатка архива, версии модели и контрольных сумм исходных наборов; публичный результат, не новый расчёт.",sources:[{id:"development-plan",title:"Полный расчёт сценария",description:"Готовый публичный сценарий из development-public-scenarios.json; отпечаток исходного архива "+manifest.data_fingerprint+".",limit:"Опубликованный условный расчёт; не подтверждение общей выполнимости.",href}]};
 }
 function developmentEvidence(report){
  const hash=v=>typeof v==="string"&&/^[a-f0-9]{64}$/.test(v);
  if(!report||report.kind!=="historical_calibrated_development_scenarios"||!hash(report.fingerprint)||!hash(report.source?.sha256)||!Number.isInteger(report.base?.year)||!Number.isInteger(report.years)||report.years<1||report.years>15||!Array.isArray(report.variants)||report.variants.length<3||report.variants.length>4)throw Error("Нет проверенного расчёта сценариев.");
  const fmt=v=>{if(!Number.isFinite(v))throw Error("Некорректное число расчёта");return String(Number(v.toPrecision(10)));};
  const cards=[],href="scenario.html#development-planner";
  const add=(title,description,limit)=>{if(cards.length>=5||description.length>800||limit.length>300)throw Error("Размер карточки превышен.");cards.push({id:"knowledge-"+(cards.length+1),title,description,limit,href});};
  const v=report.variants.find(x=>x.id==="target")||report.variants.find(x=>x.id==="central");
  if(!v||v.summary.year!==report.base.year+report.years)throw Error("Несогласованный горизонт.");
  add("Сценарии развития России","База "+report.base.year+" г.; горизонт "+report.years+" лет; "+report.variants.map(x=>x.title+": рост "+fmt(x.params.growth)+"%/год, конечный ВВП "+fmt(x.summary.gdp/1e9)+" млрд долл. 2015 г.").join("; ")+"; SHA-256 базы "+report.source.sha256+".","Исторические квантили и заданная цель — условные траектории, не прогноз и не вероятности.");
  add("Инвестиции и труд: "+v.title,"Рост "+fmt(v.params.growth)+"%/год; инвестиционный разрыв за горизонт "+fmt(v.summary.gap/1e9)+" млрд долл. 2015 г.; разрыв труда последнего года "+fmt(v.summary.laborGap/1e6)+" млн чел.; бюджет инвестиций "+fmt(v.params.budget)+"% предыдущего ВВП; производительность "+fmt(v.params.productivity)+"%/год.","Капитал и инвестиционный бюджет — условные параметры; расчёт не доказывает выполнимость.");
  const io=report.sector?.variants?.find(x=>x.id===v.id&&x.state==="calculated");
  if(report.sector?.state==="calculated"&&hash(report.sector.source?.sha256)&&io){
   add("Межотраслевой стресс-тест: "+v.title,"Выполнимая доля спроса "+fmt(io.summary.fraction*100)+"%; дополнительные инвестиции до конца периода "+fmt(io.summary.totalInvestment)+" млрд руб.; SHA-256 "+report.sector.source.sha256+".","Рост ВВП условно перенесён на конечный спрос. Денежные единицы межотраслевого баланса не суммируются с макроэкономическим расчётом.");
  }else add("Межотраслевой стресс-тест","Проверенный результат для выбранного сценария недоступен.","Не подставлять отсутствующие показатели и не утверждать выполнимость.");
  const rf=report.regionalFiscal,f=rf?.fixedTarget?.fiscal;
  if(rf?.state==="calculated"){
   const g=rf.groups||[],alt=rf.fixedResources?.alternative;
   const description=(alt?"Найденный темп при прежних производственных и региональных лимитах "+fmt(alt.growth)+"%/год. ":"Подтверждённый темп при прежних лимитах не установлен. ")+(g.length?"Региональный охват: "+g.map(x=>x.title+" "+fmt(x.coverage)+"%").join("; ")+". ":"Региональные данные отсутствуют. ")+(f?.state==="conditional"?"База бюджета "+f.baseYear+" г.; требуемый рост номинальных доходов "+fmt(f.revenueGrowth)+"%/год; лимит дефицита "+fmt(f.deficitLimit)+" млрд руб.":"Бюджетные требования не установлены.");
   const envelope=Array.isArray(rf.budgetScenarios)?rf.budgetScenarios.map(x=>fmt(x.revenueGrowth)+"% доходов: "+(x.alternative?fmt(x.alternative.growth)+"% роста":"нет рассчитанного варианта")).join("; "):"";
   add("Территориальные и финансовые условия",description+(envelope?" Условные бюджетные варианты: "+envelope+".":""),"Охват может быть неполным. Рост доходов — условное требование, не прогноз. Финансирование не подтверждено; совместная материально-финансовая выполнимость не установлена.");
  }else add("Территориальные и финансовые условия","Согласованный расчёт региональных и бюджетных ограничений недоступен.","Отсутствие результата не означает отсутствие ограничений.");
  const ps=rf?.productScreen;
  const productText=ps?.state==="calculated"?" Мощности "+ps.year+" г.: "+ps.observed+" видов; исходная цель превышает резерв для "+ps.target.blockers.length+"; повторный расчёт (рост доходов → ВВП, %/год): "+ps.scenarios.map(x=>fmt(x.revenueGrowth)+" → "+(x.alternative?fmt(x.alternative.growth):"нет результата")).join("; ")+".":" Нет проверенного пересчёта по продуктовым мощностям.";
  const ip=report.investmentPolicy,ipText=ip?.state==="calculated"?" Выбранные правила вложений: "+ip.variants.filter(x=>ip.preferred.includes(x.id)).map(x=>x.id).join(", ")+". Критерий: суммарный реализованный конечный спрос, затем меньшие вложения.":"";
  const mix=report.sectorMix,mixText=mix?.state==="calculated"?" Структура спроса: "+mix.preferred.join(", ")+"; критерий — конечный спрос и импорт.":"";
  const d=report.decisions,decisionText=d?.state==="calculated"?(d.preferred.length?" Условный выбор по пяти проверкам: "+fmt(d.bestGrowth)+"%/год.":" Выбор по пяти сопоставимым проверкам не установлен."):"";
  add("Границы применимости","База архива SHA-256 "+report.fingerprint+"."+productText+ipText+mixText+decisionText+" Предприятия: "+(report.enterprises?.state==="calculated"?"есть расчёт по наблюдениям":"нет проверенного расчёта")+".","Передаются агрегаты. Продуктовый тест не национальный предел роста. Проверять источники, сопоставимость цен и охват; не выдавать условные альтернативы за управленческое решение.");
  return {kind:"development-scenarios",fingerprint:report.fingerprint,cards,total:cards.length,eligible:cards.length};
 }
 return {fields,parse,selectBase,summary,path,compare,developmentRequest,developmentPlan,developmentSectorStress,developmentCapacity,developmentRegional,developmentRegionalLogistics,developmentRegionalResilience,developmentFiscal,developmentBankEvidence,developmentQuickChecks,developmentCoverageChecks,developmentProgrammes,developmentEnterprises,developmentReview,developmentChatDiagnostics,developmentAlternatives,developmentResourceAlternatives,developmentRegionalFiscalAlternatives,developmentInvestmentPolicy,developmentDemandLink,developmentResourceCalendar,developmentSectorMix,developmentCalibration,developmentHorizonValidation,developmentHorizonTournament,developmentAdaptiveForecast,developmentForecastHealth,developmentInvestmentSensitivity,developmentSectorRobustness,developmentEnterpriseHistory,developmentChainAllocation,developmentSupplySubstitution,developmentSupplyNetwork,developmentSupplyCriticality,developmentAnnualAllocation,developmentJointInvestment,developmentInvestmentFrontier,developmentInvestmentFinance,developmentEnterpriseFinance,developmentDecisions,developmentSchema,developmentRevisionInputs,developmentRevisionSnapshot,developmentRevisionValidate,developmentRevisionCommand,developmentRevisionChanges,developmentRevisionAppend,developmentRevisionCompare,developmentResearchRevision,developmentResearchRevisionCompare,developmentResearchRevisionNeedsRefresh,developmentResearchTasks,developmentAgentBridge,developmentAdmission,developmentChatEvidence,developmentToolRoute,developmentTaskBatch,developmentPublishedAnswer,developmentEvidence,developmentDecisionEvidence,developmentDecisionActions,developmentDecisionRecheck};
})();
if(typeof module!=="undefined")module.exports=EconomicAIScenario;
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",()=>{
 const $=id=>document.getElementById("easc-"+id),command=$("command"),preview=$("preview"),apply=$("apply"),out=$("result"),status=$("status");if(!command)return;
 let pending=null,seq=0;const C=EconomicAIScenario,second=$("second"),applySecond=$("apply-second"),exportButton=$("export");let pendingSecond=null,report=null;
 const add=(tag,v)=>{const e=document.createElement(tag);e.textContent=v;out.append(e);return e};
 function script(name,ready){if(ready())return Promise.resolve();return new Promise((resolve,reject)=>{const s=document.createElement("script");s.src=name;s.onload=()=>ready()?resolve():reject(Error("Модуль недоступен"));s.onerror=()=>reject(Error("Модуль недоступен"));document.head.append(s)})}
 command.oninput=second.oninput=()=>{seq++;pending=null;pendingSecond=null;report=null;apply.disabled=applySecond.disabled=exportButton.disabled=true;out.replaceChildren();status.textContent="Параметры изменены; выполните предварительный расчёт."};
 preview.onclick=async()=>{const id=++seq;preview.disabled=true;pending=null;pendingSecond=null;report=null;apply.disabled=applySecond.disabled=exportButton.disabled=true;out.replaceChildren();status.textContent="Проверка базы и расчёт…";
 try{
  const parsed=C.parse(command.value),alternative=second.value.trim()?C.parse(second.value):null;
  await script("provenance.js",()=>typeof Provenance!=="undefined");
  await script("reproduction-plan.js",()=>typeof ReproductionPlan!=="undefined");
  const m=await Provenance.validateManifest(await load("data-manifest.json"));
  const data=(await Provenance.get(m,"compare.json",root)).data;
  const closed=Number(m.built.slice(0,4))-1,base=C.selectBase(ReproductionPlan.baselines(data),parsed.year??alternative?.year??null,closed);
  const rows=ReproductionPlan.calculate(base,parsed.params),s=C.summary(rows),comparison=alternative?C.compare(base,parsed,alternative,ReproductionPlan.calculate,C.summary):null;
  if(id!==seq)return;
  add("p","База: "+base.year+" · SHA-256 "+m.data_fingerprint.slice(0,12));
  for(const [k,label] of C.fields)add("p",label+": "+parsed.params[k]+(parsed.provided.includes(label)?" (введено)":" (допущение по умолчанию)"));
  const f=v=>v.toLocaleString("ru",{maximumFractionDigits:2});
  add("p","Последний год: "+s.year+"; целевой ВВП: "+f(s.gdp/1e9)+" млрд долл. 2015 г.");
  add("p","Сумма необходимых инвестиций: "+f(s.investment/1e9)+" млрд долл.; сумма инвестиционных разрывов: "+f(s.gap/1e9)+" млрд долл.");
  add("p","Разрыв занятости последнего года: "+f(s.laborGap/1e6)+" млн чел.");
  if(comparison){
   add("h4","Сценарий Б и разница Б − А");
   for(const [k,label] of C.fields)add("p",label+": "+alternative.params[k]+(alternative.provided.includes(label)?" (введено)":" (допущение по умолчанию)"));
   const table=add("table",""),head=table.createTHead().insertRow();for(const name of ["Показатель","А","Б","Б − А"]){const th=document.createElement("th");th.textContent=name;head.append(th)}
   const body=table.createTBody();for(const [k,label,scale] of [["gdp","ВВП, млрд долл.",1e9],["investment","Инвестиции, млрд долл.",1e9],["gap","Разрыв инвестиций, млрд долл.",1e9],["laborGap","Разрыв труда, млн чел.",1e6]]){const tr=body.insertRow();for(const v of [label,f(comparison.left[k]/scale),f(comparison.right[k]/scale),f(comparison.delta[k]/scale)])tr.insertCell().textContent=v}
   const altUrl=new URL(C.path(base.year,alternative.params),location.href);if(typeof pinned!=="undefined"&&pinned)altUrl.searchParams.set("snapshot",pinned);pendingSecond=altUrl.href;applySecond.disabled=false;
  }
  report={schema:1,note:"Условные сценарии, не прогноз и не доказательство выполнимости. Денежные величины в долл. 2015 г., занятость в людях.",fingerprint:m.data_fingerprint,base,scenarioA:{params:parsed.params,rows,summary:s},scenarioB:alternative?{params:alternative.params,rows:ReproductionPlan.calculate(base,alternative.params),summary:comparison.right}:null,delta:comparison?.delta??null};
  exportButton.disabled=false;
  add("small","Условная траектория, не прогноз и не доказательство выполнимости. Все параметры показаны до перехода. На текущем архиве повторный расчёт может измениться при обновлении данных.");
  const u=new URL(C.path(base.year,parsed.params),location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);pending=u.href;apply.disabled=false;status.textContent="Предварительный расчёт готов. Подтвердите переход.";
 }catch(e){if(id===seq)status.textContent=e.message||"Расчёт недоступен."}finally{preview.disabled=false}};
 apply.onclick=()=>{if(pending)location.assign(pending)};
 applySecond.onclick=()=>{if(pendingSecond)location.assign(pendingSecond)};
 exportButton.onclick=()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="economic-scenario-comparison.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000)};
});

/* User-facing scenario comparison: one ordinary-language request, verified data, no model download. */
if(typeof document!=="undefined")document.addEventListener("DOMContentLoaded",()=>{
 const host=document.getElementById("development-planner");if(!host)return;
 const $=id=>document.getElementById("dev-plan-"+id),form=$("form"),q=$("question"),status=$("status"),result=$("result"),button=$("run"),download=$("download");
 let serial=0,report=null,currentManifest=null,watch=null;
 const node=(tag,value,parent=result)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
 const ai=EconomicModelEvidence.attach(download,()=>report?EconomicAIScenario.developmentEvidence(report):null,status);
 ai.disabled=true;
 const key="economic-development-watch-v1",isPinned=typeof pinned!=="undefined"&&!!pinned,C=EconomicAIScenario;
 const publicHost=node("details","",host);publicHost.id="dev-plan-public";node("summary","Автоматически обновляемые публичные сценарии",publicHost);
 const publicStatus=node("p","Проверка опубликованных расчётов…",publicHost);
 if(isPinned)publicStatus.textContent="Публичные автоматические сценарии доступны в текущем архиве.";
 else (async()=>{try{
  const [m,d]=await Promise.all([Provenance.validateManifest(await load("data-manifest.json")),load("development-public-scenarios.json")]);
  if(d?.schema!==1||d.fingerprint!==m.data_fingerprint||!Array.isArray(d.cases)||d.cases.length!==2)throw Error("Не совпадает версия базы.");
  publicStatus.textContent="Расчёты выполнены при последнем обновлении архива. Условные сценарии, не прогноз. История не содержит личных запросов.";
  const table=node("table","",publicHost),h=table.createTHead().insertRow();
  for(const name of ["Сценарий","База","ВВП в конце, млрд долл. 2015 г.","Версий"]){const th=node("th",name,h);th.scope="col";}
  const body=table.createTBody();
  for(const x of d.cases){
   if(typeof x.title!=="string"||!Array.isArray(x.versions)||x.versions.length>8)throw Error("Некорректный архив.");
   const r=body.insertRow(),v=x.current;
   for(const val of [x.title,x.state==="calculated"&&v?.fingerprint===d.fingerprint?v.baseYear:"—",x.state==="calculated"&&v?.fingerprint===d.fingerprint&&Number.isFinite(v.gdp)?(v.gdp/1e9).toLocaleString("ru-RU",{maximumFractionDigits:2}):"Нет актуального расчёта",x.versions.length])r.insertCell().textContent=val;
  }
  const autonomous=d.cases.filter(x=>x.state==="calculated"&&x.current?.fingerprint===d.fingerprint&&x.current.autonomy?.adopted===false&&x.current.autonomy?.jointFeasibility==="not_established");
  if(autonomous.length){
   const auditHost=node("details","",publicHost);auditHost.id="dev-plan-public-autonomy";node("summary","Автоматическая проверка прогнозов и данных",auditHost);
   node("p","Расчёты при публикации архива, без личных запросов и облачной языковой модели. Экспериментальные результаты не заменяют утверждённые модели.",auditHost);
   for(const x of autonomous){
    const a=x.current.autonomy;node("h4",x.title,auditHost);
    const forecasts=a.forecast?.rows;
    if(a.forecast?.state==="calculated"&&Array.isArray(forecasts)&&forecasts.length<=3){
     const table=node("table","",auditHost),head=table.createTHead().insertRow();
     for(const title of ["Горизонт, лет","Исторических проверок","Оценка ВВП, млрд долл. 2015 г.","Средняя ошибка, %"]){const th=node("th",title,head);th.scope="col";}
     const body=table.createTBody();
     for(const r of forecasts){if(![1,3,5].includes(r.years)||!Number.isInteger(r.count)||r.count<5||!Number.isFinite(r.estimate)||!Number.isFinite(r.mape?.adaptive))continue;
      const row=body.insertRow();for(const v of [r.years,r.count,(r.estimate/1e9).toLocaleString("ru-RU",{maximumFractionDigits:2}),r.mape.adaptive.toLocaleString("ru-RU",{maximumFractionDigits:2})])row.insertCell().textContent=v;
     }
    }else node("p","Адаптивный прогноз недоступен.",auditHost);
    const signals=a.health?.signals;
    if(a.health?.state==="calculated"&&Array.isArray(signals)&&signals.length<=4)node("p","Сигналов пересмотра: "+signals.length+".",auditHost);
    const tasks=a.research?.tasks;
    if(a.research?.state==="calculated"&&Array.isArray(tasks)&&tasks.length<=8)node("p","Нерешённых исследовательских задач: "+tasks.length+".",auditHost);
    const rows=a.admission?.rows;
    if(a.admission?.state==="calculated"&&Array.isArray(rows)&&rows.length===4&&rows.every(r=>Number.isInteger(r.added)&&r.added>=0))node("p","Новых экспериментальных наблюдений: "+rows.reduce((s,r)=>s+r.added,0)+". Допуск в основную модель не выполнен.",auditHost);
   }
  }
  const matrix=d.constraintMatrix;
  if(matrix?.scope==="separate_resource_screens_only"&&matrix.fingerprint===d.fingerprint&&matrix.jointFeasibilityEstablished===false&&matrix.financingEstablished===false&&Array.isArray(matrix.rows)&&matrix.rows.length===8&&Array.isArray(matrix.cases)&&matrix.cases.length===d.cases.length&&matrix.cases.every((x,i)=>x.id===d.cases[i].id&&Number.isInteger(x.endYear))){
   const section=node("details","",publicHost);section.id="dev-plan-constraint-matrix";section.open=true;node("summary","Сводка ограничений по ресурсам",section);
   node("p","Сценарии имеют разные горизонты. Сопоставляются отдельные проверки на одной версии архива, а не единая выполнимость плана или эффект изменения цели. Непроверенные источники не считаются пройденными.",section);
   const statuses={within:"В пределах модели",constraint:"Ограничение",unknown:"Недостаточно данных"};
   const wrap=node("div","",section);wrap.className="table-scroll";const table=node("table","",wrap),header=table.createTHead().insertRow();
   for(const name of ["Ресурс",...matrix.cases.map(x=>String(x.endYear)), "Следующая проверка"])node("th",name,header).scope="col";
   const body=table.createTBody(),allowed=["investment","labor","sector","capacity","regional","fiscal","programmes","enterprises"];
   for(const r of matrix.rows){
    if(!allowed.includes(r.id)||typeof r.title!=="string"||typeof r.action!=="string"||!Array.isArray(r.cells)||r.cells.length!==matrix.cases.length||!r.cells.every((cell,i)=>cell.case===matrix.cases[i].id&&Object.hasOwn(statuses,cell.state)&&typeof cell.inputVerified==="boolean"&&(cell.inputVerified||cell.state==="unknown")))continue;
    const row=body.insertRow();row.insertCell().textContent=r.title;
    for(const cell of r.cells)row.insertCell().textContent=statuses[cell.state];
    const next=row.insertCell();
    if(r.cells.every(cell=>cell.state==="within"))next.textContent="Нет выявленного ограничения в отдельных проверках";
    else if(typeof r.href==="string"&&/^scenario\.html#(?:reproduction-plan|dynamic-plan|development-planner)$/.test(r.href))node("a",r.action,next).href=r.href;
    else next.textContent=r.action;
   }
  }
  const rq=d.researchQueue;
  if(rq?.schema===1&&rq.fingerprint===d.fingerprint&&Array.isArray(rq.tasks)&&rq.tasks.length<=10){
   const queueHost=node("details","",publicHost);queueHost.id="dev-plan-research-queue";node("summary","Задачи исследовательских агентов ("+rq.tasks.length+")",queueHost);
   node("p","Система выявила ограничения и нехватку данных. Это задачи для исследования, а не отчёт о выполненной работе. "+(rq.agentBaseline==="verified"?"Состояние исследовательских модулей сверено с архивом.":"Состояние исследовательских модулей не подтверждено."),queueHost);
   const names={planning:"Планирование",coverage:"Статистическое покрытие",discovery:"Поиск данных",quality:"Качество данных"};
   const states={ok:"Доступен",attention:"Требует проверки",waiting:"Ожидает данных",unknown:"Не подтверждён"};
   const wrap=node("div","",queueHost);wrap.className="table-scroll";const t=node("table","",wrap),h=t.createTHead().insertRow();
   for(const name of ["Направление","Задача","Модуль","Состояние"]){const th=node("th",name,h);th.scope="col";}
   const body=t.createTBody();for(const x of rq.tasks){if(!Object.hasOwn(names,x.owner)||!Object.hasOwn(states,x.agentState)||!["needs_data","review_constraint"].includes(x.state)||typeof x.title!=="string"||typeof x.action!=="string")continue;
    const r=body.insertRow();for(const value of [x.title,x.action,names[x.owner]+" · "+states[x.agentState],x.state==="needs_data"?"Нужны данные":"Проверить ограничение"])r.insertCell().textContent=value;
   }
   const ex=d.researchExecution;
   if(ex?.schema===1&&ex.fingerprint===d.fingerprint&&Array.isArray(ex.rows)&&ex.rows.length===rq.tasks.length){
    const detail=node("details","",queueHost);detail.id="dev-plan-research-execution";node("summary","Результаты автоматического поиска данных",detail);
    node("p","Поиск по сверенным опубликованным каталогам. Найденные наблюдения справочные; документы-кандидаты не считаются проверенными данными.",detail);
    const ac=ex.acquisition;
    if(ac&&["requested","attempted","populated"].every(k=>Array.isArray(ac[k])&&ac[k].length<=16)){
     node("p","Целевой сбор статистики при последнем обновлении: запрошено направлений "+ac.requested.length+", проверено рядов "+ac.attempted.length+", получено непустых рядов "+ac.populated.length+".",detail);
     if(ac.populated.length)node("p","Получены ряды: "+ac.populated.filter(x=>typeof x==="string"&&/^[A-Z0-9_.-]{1,80}$/.test(x)).join(", ")+". Это новые или обновлённые справочные наблюдения, а не автоматически принятые коэффициенты моделей.",detail);
    }
    const admission=ex.admission,supplement=ex.referenceSupplement;
    if(admission?.scope==="reference_admission_screen_only"&&Array.isArray(admission.rows)&&admission.rows.length<=16&&admission.planningEligibleCount===0){
     const screen=node("details","",detail);screen.id="dev-plan-reference-admission";node("summary","Проверка новых статистических рядов",screen);
     const names={already_registered:"Уже зарегистрирован",candidate_extension:"Кандидат на расширение",candidate_new_series:"Кандидат: новый ряд",conflict:"Противоречие",unverified_overlap:"Нет общих периодов для сверки",insufficient_metadata:"Недостаточно метаданных",no_candidate:"Нет нового наблюдения",inputs_unavailable:"Недоступна база сверки"};
     for(const r of admission.rows)if(typeof r.code==="string"&&Object.hasOwn(names,r.state))node("p",r.code+" — "+names[r.state],screen);
     if(supplement?.scope==="reference_supplement_only"&&supplement.planningEligibleCount===0&&Array.isArray(supplement.series)&&supplement.series.length<=16){
      node("p","Справочное дополнение: "+supplement.seriesCount+" рядов, "+supplement.observationCount+" новых наблюдений. Исходный архив не изменён. В расчётное ядро не допущены.",screen);
      for(const r of supplement.series){if(typeof r.title!=="string"||typeof r.unit!=="string"||!r.values||r.planningEligible!==false)continue;const years=Object.keys(r.values).filter(y=>/^\d{4}$/.test(y)).sort();if(!years.length)continue;const year=years.at(-1);node("p",r.title+" · "+year+" г. · "+String(r.values[year])+" "+r.unit+(r.unitOrigin==="provider_title_and_definition"?" · единица подтверждена названием и описанием поставщика":""),screen);}
     }
    }
    const invest=ex.investmentExperiment;
    if(invest?.scope==="fixed_capital_growth_retrospective_only"&&invest.adopted===false&&invest.planningEligible===false){
     const section=node("details","",detail);section.id="dev-plan-investment-experiment";node("summary","Эксперимент: динамика основного капитала",section);
     node("p","Валовое накопление основного капитала в постоянных ценах 2015 года. Ретроспективная проверка годового прироста, не прогноз ВВП, не оценка потребности в инвестициях и не изменение модели.",section);
     if(invest.state==="calculated"&&Number.isInteger(invest.firstYear)&&Number.isInteger(invest.lastYear)&&Number.isInteger(invest.observations)&&Array.isArray(invest.rows)&&invest.rows.length===5&&[invest.latestGrowth,invest.mae?.zero,invest.mae?.median5].every(Number.isFinite)){
      const f=x=>x.toLocaleString("ru-RU",{maximumFractionDigits:2});
      node("p",invest.firstYear+"–"+invest.lastYear+" · наблюдений: "+invest.observations+" · последний годовой прирост: "+f(invest.latestGrowth)+"%.",section);
      node("p","MAE (п.п.): нулевой прирост "+f(invest.mae.zero)+"; медиана пяти предшествующих лет "+f(invest.mae.median5)+".",section);
      for(const r of invest.rows)if(Number.isInteger(r.year)&&[r.actual,r.zero,r.median5].every(Number.isFinite))node("p",r.year+" · факт "+f(r.actual)+"% · медианная оценка "+f(r.median5)+"%",section);
     }else node("p","Недостаточно непрерывных сопоставимых данных для эксперимента.",section);
    }
    const link=ex.investmentGDPLink;
    if(link?.scope==="investment_gdp_paired_history_only"&&link.adopted===false&&link.planningEligible===false){
     const section=node("details","",detail);section.id="dev-plan-investment-gdp-link";node("summary","Инвестиции и реальный рост ВВП",section);
     node("p","Парное сравнение годовых темпов прироста. Корреляция не доказывает причинность, не определяет потребность в капитале и не заменяет расчётный коэффициент.",section);
     if(link.state==="calculated"&&Number.isInteger(link.firstYear)&&Number.isInteger(link.lastYear)&&Array.isArray(link.rows)&&link.rows.length>=10&&link.rows.length<=110){
      const f=x=>Number.isFinite(x)?x.toLocaleString("ru-RU",{maximumFractionDigits:3}):"не определена";
      node("p",link.firstYear+"–"+link.lastYear+" · парных лет: "+link.rows.length+" · корреляция: "+f(link.full?.correlation)+". Последние 10 пар: "+f(link.recent?.correlation)+".",section);
      const scroll=node("div","",section);scroll.className="table-scroll";const table=node("table","",scroll),header=table.createTHead().insertRow();
      for(const label of ["Год","Накопление капитала, %","Реальный ВВП, %"])node("th",label,header);
      const body=table.createTBody();
      for(const r of link.rows){if(!Number.isInteger(r.year)||![r.investment,r.gdp].every(Number.isFinite))continue;const row=body.insertRow();for(const v of [r.year,f(r.investment),f(r.gdp)])node("td",String(v),row);}
      const cases=(Array.isArray(d.cases)?d.cases:[]).filter(v=>v.state==="calculated"&&v.current?.fingerprint===d.fingerprint&&Number.isInteger(v.current.endYear)&&Number.isFinite(v.current.investmentGap)&&v.current.investmentGap>=0&&["within","constraint","unknown"].includes(v.current.checks?.investment));
      if(cases.length){
       node("h4","Связанные ограничения опубликованных сценариев",section);
       node("p","Исторические темпы приведены для контекста. Условные инвестиционные разрывы рассчитаны отдельно и не выводятся из корреляции.",section);
       const labels={within:"В пределах модели",constraint:"Ограничение",unknown:"Недостаточно данных"};
       for(const v of cases)node("p",v.current.endYear+" г. · "+labels[v.current.checks.investment]+" · накопленный разрыв: "+f(v.current.investmentGap/1e9)+" млрд долл. в ценах 2015 г.",section);
      }
     }else node("p","Недостаточно сопоставимых годовых наблюдений.",section);
    }
    const shadow=ex.shadowValidation;
    if(shadow?.scope==="retrospective_extension_check_only"&&shadow.planningEligibleCount===0&&Array.isArray(shadow.series)&&shadow.series.length<=16){
     const trial=node("details","",detail);trial.id="dev-plan-shadow-validation";node("summary","Пробная оценка прогноза на новых данных",trial);
     node("p","Ретроспективная проверка по новым закрытым годам, не прогноз из исторического архива. Сравниваются последнее значение и линейный дрейф; методы не меняются автоматически. Для предварительного отбора нужны минимум три разных года, снижение MAE минимум на 10% и преимущество в большинстве лет. Это эвристика, не статистическая значимость.",trial);
     if(!shadow.series.length)node("p","Нет сопоставимого непрерывного расширения ряда с достаточной историей.",trial);
     if(Array.isArray(shadow.coverage)&&shadow.coverage.length<=16){
      const reasons={new_series:"Новый ряд: нет зарегистрированной базы сравнения",inputs_unavailable:"База недоступна",missing_history:"Нет исходной истории",short_history:"Менее пяти последовательных лет",no_forward_window:"Нет следующего последовательного года",numeric_limit:"Числа вне границ пробного расчёта",evaluated:"Пробный расчёт выполнен"};
      node("p","Рядов оценено: "+shadow.series.length+" из "+shadow.coverage.length+".",trial);
      for(const r of shadow.coverage)if(typeof r.code==="string"&&Object.hasOwn(reasons,r.state)&&r.state!=="evaluated")node("p",r.code+" — "+reasons[r.state],trial);
     }
     for(const s of shadow.series){
      if(typeof s.code!=="string"||typeof s.unit!=="string"||s.planningEligible!==false||!Array.isArray(s.rows)||s.rows.length<1||s.rows.length>5||![s.mae?.last,s.mae?.drift].every(Number.isFinite))continue;
      const f=v=>v.toLocaleString("ru-RU",{maximumSignificantDigits:6});
      node("p",s.code+" · проверено лет: "+s.rows.length+" · MAE последнего значения: "+f(s.mae.last)+" · MAE дрейфа: "+f(s.mae.drift)+" "+s.unit,trial);
      const screen=s.methodScreen,labels={insufficient_targets:"Недостаточно отдельных лет",baseline_exact:"Базовый метод без ошибок на выборке",candidate_for_review:"Кандидат для дальнейшей проверки",no_robust_gain:"Устойчивое улучшение не показано"};
      if(screen?.adopted===false&&Object.hasOwn(labels,screen.state)&&screen.targets===s.rows.length&&Number.isInteger(screen.wins)&&screen.wins>=0&&screen.wins<=screen.targets&&(screen.relativeGain===null||Number.isFinite(screen.relativeGain))){
       node("p",labels[screen.state]+" · выигрышей дрейфа: "+screen.wins+" из "+screen.targets+(screen.relativeGain===null?"":" · изменение MAE: "+f(screen.relativeGain*100)+"%")+". Основная модель не изменена.",trial);
      }
     }
    }
    const history=d.shadowHistory;
    if(history?.scope==="retrospective_experiment_history_only"&&history.adopted===false&&Array.isArray(history.versions)&&history.versions.length<=8){
     const ledger=node("details","",detail);ledger.id="dev-plan-shadow-history";node("summary","История экспериментальных проверок",ledger);
     node("p","До восьми различающихся снимков. Повторные проверки одних и тех же лет не являются независимыми испытаниями. Методы основного расчёта не заменены.",ledger);
     if(!history.versions.length)node("p","Пока нет пригодных результатов для накопления.",ledger);
     for(const v of [...history.versions].reverse()){
      if(typeof v.built!=="string"||!/^\d{4}-\d{2}-\d{2}T/.test(v.built)||!Array.isArray(v.rows)||v.rows.length>16)continue;
      const version=node("details","",ledger);node("summary",v.built.slice(0,10)+" · рядов: "+v.rows.length,version);
      for(const r of v.rows){
       if(typeof r.code!=="string"||typeof r.unit!=="string"||!Number.isInteger(r.origin)||!Number.isInteger(r.tested)||r.tested<1||r.tested>5||![r.mae?.last,r.mae?.drift].every(x=>Number.isFinite(x)&&x>=0))continue;
       const f=x=>x.toLocaleString("ru-RU",{maximumSignificantDigits:6});
       node("p",r.code+" · "+(r.origin+1)+"–"+(r.origin+r.tested)+" · MAE: последнее "+f(r.mae.last)+", дрейф "+f(r.mae.drift)+" "+r.unit,version);
      }
     }
    }
    const labels={evidence_found:"Найдены материалы",not_configured:"Нет поискового маршрута",inputs_unavailable:"Каталог недоступен",no_match:"Совпадений нет"};
    for(const x of ex.rows){
     const t=rq.tasks.find(t=>t.id===x.id);if(!t||!Object.hasOwn(labels,x.state)||!Array.isArray(x.findings)||x.findings.length>7)continue;
     const item=node("details","",detail);node("summary",t.title+" — "+labels[x.state],item);
     for(const f of x.findings){
      if(typeof f.title!=="string")continue;
      if(f.kind==="reference_observation"&&Number.isFinite(f.value)&&Number.isInteger(f.year))node("p",f.title+" · "+f.year+" г. · "+f.value.toLocaleString("ru-RU",{maximumSignificantDigits:9})+" "+String(f.unit||"")+" · "+String(f.code||""),item);
      else if(f.kind==="document_candidate"){try{const u=new URL(f.source);if(u.protocol==="https:"&&["www.novatek.ru","report.rosatom.ru","www.report.rosatom.ru"].includes(u.hostname)){const row=node("p","Документ-кандидат: ",item);node("a",f.title,row).href=u.href;}}catch{}}
     }
    }
   }
   node("a","Открыть исследовательский центр",queueHost).href="research-centre.html";
  }
  node("a","Скачать публичную историю (JSON)",publicHost).href="development-public-scenarios.json";
 }catch{publicStatus.textContent="Проверенные публичные расчёты пока недоступны.";}})();
 const watchHost=node("section","",host);watchHost.id="dev-plan-watch";node("h3","История и пересмотр сценария",watchHost);
 node("p","Сохраните одну цель в этом браузере. При следующем открытии страницы система проверит обновление исходных наборов и при изменениях повторит расчёт до того же конечного года. Хранится до восьми версий. Закрытая вкладка не выполняет расчёты.",watchHost);
 const watchSave=node("button","Отслеживать этот сценарий",watchHost);watchSave.type="button";watchSave.id="dev-plan-watch-save";watchSave.disabled=true;
 const watchStop=node("button","Остановить отслеживание",watchHost);watchStop.type="button";watchStop.id="dev-plan-watch-stop";watchStop.disabled=true;
 const watchExport=node("button","Скачать историю версий",watchHost);watchExport.type="button";watchExport.id="dev-plan-watch-export";watchExport.disabled=true;
 const watchStatus=node("p","",watchHost);watchStatus.id="dev-plan-watch-status";watchStatus.setAttribute("role","status");
 const watchHistory=node("div","",watchHost);watchHistory.id="dev-plan-watch-history";watchHistory.className="table-scroll";
 const wf=x=>Number.isFinite(x)?x.toLocaleString("ru-RU",{maximumFractionDigits:2}):"—";
 try{const raw=localStorage.getItem(key);if(raw){if(raw.length>100000)throw Error("size");watch=C.developmentRevisionValidate(JSON.parse(raw));}}catch{watchStatus.textContent="Не удалось прочитать локальную историю.";}
 const persist=next=>{try{C.developmentRevisionValidate(next);localStorage.setItem(key,JSON.stringify(next));watch=next;renderWatch();return true;}catch{watchStatus.textContent="Не удалось сохранить историю в браузере.";return false;}};
 function renderWatch(){
  watchStop.disabled=!watch;watchExport.disabled=!watch;watchHistory.replaceChildren();
  if(!watch)return;
  node("p",C.developmentRevisionCommand(watch),watchHistory);
  const table=node("table","",watchHistory),h=table.createTHead().insertRow();
  for(const label of ["Дата базы","Базовый год","Конечный год","Рост, %/год","ВВП в конце, млрд долл. 2015 г.","Проверено наборов"]){const th=node("th",label,h);th.scope="col";}
  const body=table.createTBody();for(const x of watch.versions){const row=body.insertRow();for(const value of [x.built.slice(0,10),x.baseYear,x.endYear,wf(x.growth),wf(x.gdp/1e9),x.verified.length+" из 8"])row.insertCell().textContent=value;}
  const recent=watch.versions.at(-1).research;
  if(recent){
   const journal=node("details","",watchHistory);journal.id="dev-plan-research-history";node("summary","Журнал исследований и качества моделей",journal);
   for(const v of watch.versions){
    const r=v.research;if(!r)continue;
    node("h4",v.built.slice(0,16)+" · "+v.fingerprint.slice(0,12),journal);
    node("p","Задач: "+(r.tasksState==="calculated"?r.tasks.length:"—")+"; с материалами: "+(r.tasksState==="calculated"?r.tasks.filter(t=>t.hints>0).length:"—")+"; экспериментальных наблюдений: "+(r.admissionState==="calculated"?r.admission.reduce((s,t)=>s+t.added,0):"—")+"; сигналов: "+(r.healthState==="calculated"?r.signals.length:"—")+".",journal);
    for(const t of r.tasks)node("p",t.id+" · "+(t.state==="constraint"?"ограничение":"не установлено")+" · материалов "+t.hints,journal);
   }
  }
  if(watch.versions.length>1){
   const a=watch.versions.at(-2),b=watch.versions.at(-1),d=C.developmentRevisionCompare(a,b);
   node("p","Последний пересмотр: изменение конечного ВВП "+wf(d.terminalGdpDelta/1e9)+" млрд долл. 2015 г.; изменение темпа "+wf(d.growthDelta)+" п.п. "+(d.sameBase?"Изменение инвестиционного разрыва "+wf(d.investmentGapDelta/1e9)+" млрд долл. 2015 г.":"Базовый год изменился; суммарные инвестиционные разрывы не сопоставляются.")+" Это разница условных сценариев, не фактическое изменение экономики.",watchHistory);
   node("p","Изменившихся расчётных наборов: "+d.changedFiles.length+(d.modelChanged?"; изменена версия модели.":"."),watchHistory);
   const research=C.developmentResearchRevisionCompare(a.research,b.research);
   if(research.state==="calculated"){
    node("p","Исследовательские источники изменились: "+research.changedSources.length+"; новых задач: "+(research.newTasks?.length??"—")+"; больше не отмечено диагностикой: "+(research.noLongerFlagged?.length??"—")+"; изменилось задач: "+(research.changedTasks?.length??"—")+".",watchHistory);
    node("p","Изменение числа экспериментально допущенных наблюдений: "+(research.admittedDelta??"—")+"; новых прогнозных сигналов: "+(research.newSignals?.length??"—")+". Отсутствие сигнала или задачи не доказывает снятие ограничения.",watchHistory);
   }
  }
 }
 renderWatch();if(isPinned)watchStatus.textContent="В историческом снимке автоматический пересмотр отключён.";
 watchSave.onclick=()=>{
  if(!report||!currentManifest||isPinned)return;
  try{
   const x=C.developmentRevisionSnapshot(report,currentManifest),same=watch&&watch.endYear===x.endYear&&watch.target===x.target;
   if(watch&&!same&&!confirm("Заменить отслеживаемую цель? Сначала можно скачать предыдущую историю."))return;
   if(persist(C.developmentRevisionAppend(same?watch:null,x)))watchStatus.textContent="Цель сохранена. При обновлении данных пересчёт выполнится при следующем открытии страницы.";
  }catch(err){watchStatus.textContent=err.message;}
 };
 watchStop.onclick=()=>{try{localStorage.removeItem(key);watch=null;renderWatch();watchStatus.textContent="Отслеживание остановлено.";}catch{watchStatus.textContent="Не удалось удалить локальную историю.";}};
 watchExport.onclick=()=>{if(!watch)return;const url=URL.createObjectURL(new Blob([JSON.stringify(watch,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="development-scenario-history.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const clear=()=>{document.dispatchEvent(new CustomEvent("economic-model-invalidate",{detail:{kind:"development-tool-route"}}));serial++;report=null;currentManifest=null;result.replaceChildren();download.disabled=true;ai.disabled=true;watchSave.disabled=true;document.dispatchEvent(new CustomEvent("economic-model-invalidate",{detail:{kind:"development-scenarios"}}));document.dispatchEvent(new CustomEvent("economic-model-invalidate",{detail:{kind:"development-decisions"}}));};
 q.oninput=()=>{clear();status.textContent="Запрос изменён. Выполните расчёт.";};
 const exampleHost=document.getElementById("dev-plan-examples");
 if(exampleHost)for(const example of exampleHost.querySelectorAll("button[data-query]"))example.addEventListener("click",()=>{
  const value=example.dataset.query;
  if(typeof value!=="string"||!value.trim()||value.length>240)return;
  if(q.value!==value){q.value=value;q.dispatchEvent(new Event("input",{bubbles:true}));}
  q.focus();
 });

 form.onsubmit=async e=>{
  e.preventDefault();clear();const token=serial;button.disabled=true;status.textContent="Проверка статистики и построение вариантов…";
  try{
   const request=EconomicAIScenario.developmentRequest(q.value);
   const m=await Provenance.validateManifest(await load("data-manifest.json"));
   const entry=await Provenance.get(m,"compare.json",root);
   const bases=ReproductionPlan.baselines(entry.data),plan=EconomicAIScenario.developmentPlan(bases,request,Number(m.built.slice(0,4))-1,ReproductionPlan.calculate);
   if(token!==serial)return;
   const batchHandlers=Object.create(null);
   const batchFields=fields=>fields.map(a=>{
    if(!a.value||!a.validity.valid)throw Error("Проверьте параметры.");
    return {label:a.getAttribute("aria-label"),value:a.tagName==="SELECT"?a.selectedOptions[0]?.textContent||"":a.value};
   });
   const fmt=v=>v.toLocaleString("ru-RU",{maximumFractionDigits:2});
   const focus=plan.variants.find(v=>v.id==="target")||plan.variants.find(v=>v.id==="central")||plan.variants[0];
   const overview=node("section","");overview.id="dev-plan-overview";
   node("h3",focus.title+" · "+focus.summary.year+" г.",overview);
   const kpis=node("dl","",overview);kpis.className="dev-plan-kpis";
   for(const [label,value,unit] of [["Темп роста ВВП",focus.params.growth,"% в год"],["ВВП в конце горизонта",focus.summary.gdp/1e9,"млрд долл. 2015 г."],["Инвестиционный разрыв за период",focus.summary.gap/1e9,"млрд долл. 2015 г."],["Разрыв занятости",focus.summary.laborGap/1e6,"млн чел."]]){
    const cell=node("div","",kpis);node("dt",label,cell);const dd=node("dd","",cell);node("strong",fmt(value),dd);node("small",unit,dd);
   }
   node("p","Условная макроальтернатива, не прогноз. Совместная выполнимость ресурсов ещё не установлена; подробные ограничения проверяются ниже.",overview);
   node("h3","Сравнение сценариев до "+(plan.base.year+plan.years)+" года");
   node("p","База: "+plan.base.year+" г. · "+plan.changes.length+" годовых изменений · "+plan.changes[0].from+"–"+plan.changes.at(-1).to+" гг.");
   const wrap=node("div","");wrap.className="table-scroll";const table=node("table","",wrap),head=table.createTHead().insertRow();
   for(const name of ["Вариант","Рост ВВП, %/год","Целевой ВВП, млрд долл. 2015 г.","Инвестиционный разрыв за период, млрд долл. 2015 г.","Разрыв занятости, млн чел."]){const th=node("th",name,head);th.scope="col";}
   const body=table.createTBody();
   for(const v of plan.variants){const row=body.insertRow(),cell=row.insertCell(),link=node("a",v.title,cell);const u=new URL(EconomicAIScenario.path(plan.base.year,v.params),location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);link.href=u.href;for(const value of [fmt(v.params.growth),fmt(v.summary.gdp/1e9),fmt(v.summary.gap/1e9),fmt(v.summary.laborGap/1e6)])row.insertCell().textContent=value;}
   const details=node("details","");node("summary","Допущения и источники",details);
   node("p",plan.note,details);node("p","Производительность: "+fmt(plan.variants[0].params.productivity)+"% в год; доступная занятость: "+fmt(plan.variants[0].params.laborGrowth)+"% в год; капитал/ВВП: 3; выбытие: 5%; инвестиционный бюджет: 20% предыдущего ВВП.",details);
   for(const code of [ReproductionPlan.codes.gdp,ReproductionPlan.codes.labor,ReproductionPlan.codes.unemployment]){const p=node("p","",details);node("a",code,p).href="indicator-"+code+".html";}
   const sectorHost=node("section","");node("h3","Отраслевой стресс-тест",sectorHost);
   status.textContent="Макросценарии готовы. Проверка межотраслевого баланса…";
   let sector={state:"unavailable",reason:"Межотраслевые данные недоступны или не прошли проверку."};
   let ioMatrix=null;
   try{
    const io=await Provenance.get(m,"sectors.json",root);
    if(token!==serial)return;
    ioMatrix=io.data;
    const stress=EconomicAIScenario.developmentSectorStress(io.data,plan,DynamicPlan.calculate);
    sector={state:stress.variants.some(v=>v.state==="calculated")?"calculated":"unavailable",source:{name:"sectors.json",sha256:io.sha256},...stress};
    node("p",stress.note,sectorHost);
    node("p","Условные ограничения: резерв мощностей 5%; ежегодные дополнительные инвестиции до 1000 млрд руб.; дополнительный импорт до 500 млрд руб.; капиталоёмкость 3; выбытие 5%.",sectorHost);
    const sw=node("div","",sectorHost);sw.className="table-scroll";const st=node("table","",sw),sh=st.createTHead().insertRow();
    for(const label of ["Вариант","Выполнимая доля спроса, %","Дополнительный спрос в конце горизонта, млрд руб.","Инвестиции до последнего периода, млрд руб.","Ограничивающие группы"]){const th=node("th",label,sh);th.scope="col";}
    const sb=st.createTBody();for(const v of stress.variants){const r=sb.insertRow();r.insertCell().textContent=v.title;if(v.state!=="calculated"){const c=r.insertCell();c.colSpan=4;c.textContent=v.reason;continue;}for(const x of [fmt(v.summary.fraction*100),fmt(v.summary.actualDemand),fmt(v.summary.totalInvestment),v.summary.bottlenecks.join(", ")||"Не выявлены среди мощностей"])r.insertCell().textContent=x;}
   }catch{if(token!==serial)return;node("p",sector.reason,sectorHost);}
   if(token!==serial)return;
   const capacityHost=node("section","");node("h3","Фактическая загрузка производственных мощностей",capacityHost);
   let capacity={state:"unavailable",reason:"Данные о загрузке мощностей отсутствуют или не прошли проверку."};
   try{
    const observed=await Provenance.get(m,"capital-data.json",root);
    if(token!==serial)return;
    const c=EconomicAIScenario.developmentCapacity(observed.data,plan,Number(m.built.slice(0,4))-1);
    capacity={state:c.products.length?"calculated":"unavailable",source:{name:"capital-data.json",sha256:observed.sha256},...c};
    node("p",c.note,capacityHost);
    node("p",c.year+" г. · "+c.products.length+" сопоставимых уникальных продуктовых наблюдений · исключено "+c.excluded.length,capacityHost);
    if(c.products.length){
     const dw=node("div","",capacityHost);dw.className="table-scroll";const dt=node("table","",dw),dh=dt.createTHead().insertRow();
     for(const label of ["Продукция","Загрузка, %","Предельный прирост, %",...plan.variants.map(v=>v.title+": разрыв, п.п.")]){const th=node("th",label,dh);th.scope="col";}
     const db=dt.createTBody();for(const p of c.products){const r=db.insertRow();for(const value of [p.title,fmt(p.utilization),fmt(p.headroom),...p.scenarios.map(v=>fmt(v.capacityGap))])r.insertCell().textContent=value;}
     const a=node("a","Подробные продуктовые модели",capacityHost);a.href="sector-passports.html#sp-potential";
    }else node("p","Нет наблюдений, пригодных для расчёта.",capacityHost);
   }catch{if(token!==serial)return;node("p",capacity.reason,capacityHost);}
   if(token!==serial)return;
   const regionalHost=node("section","");node("h3","Территориальное распределение прироста",regionalHost);
   status.textContent="Проверка сопоставимости региональных отгрузок…";
   const regional={state:"unavailable",datasets:[]};
   for(const name of ["regional-manufacturing.json","regional-mining-energy.json"]){
    try{
     const source=await Provenance.get(m,name,root);
     if(token!==serial)return;
     const r=EconomicAIScenario.developmentRegional(source.data,plan,Number(m.built.slice(0,4))-1,ManufacturingAtlas,RegionalStats.sample,TerritorialPlan);
     regional.datasets.push({source:{name,sha256:source.sha256},...r});
     if(r.groups.some(g=>g.state==="calculated"&&g.variants.some(v=>v.state==="calculated")))regional.state="calculated";
    }catch{if(token!==serial)return;regional.datasets.push({source:{name},state:"unavailable",reason:"Проверенный набор недоступен."});}
   }
   if(token!==serial)return;
   for(const d of regional.datasets){
    if(!d.groups){node("p",d.source.name+": "+d.reason,regionalHost);continue;}
    node("p",d.note,regionalHost);
    for(const g of d.groups){
     node("h4",g.title,regionalHost);
     if(g.state!=="calculated"){node("p",g.reason,regionalHost);continue;}
     node("p",g.year+" г. · "+g.regions+" регионов · "+fmt(g.coverage)+"% национальных отгрузок в выборке · исключено "+g.excluded+" строк.",regionalHost);
     const rw=node("div","",regionalHost);rw.className="table-scroll";const rt=node("table","",rw),rh=rt.createTHead().insertRow();
     for(const label of ["Вариант","Цель, млн руб.","Распределено, млн руб.","Нераспределённая цель, млн руб."]){const th=node("th",label,rh);th.scope="col";}
     const rb=rt.createTBody();for(const v of g.variants){const r=rb.insertRow();r.insertCell().textContent=v.title;if(v.state!=="calculated"){const c=r.insertCell();c.colSpan=3;c.textContent=v.reason;continue;}for(const x of [fmt(v.target),fmt(v.achieved),fmt(v.shortfall)])r.insertCell().textContent=x;}
     const selected=g.variants.find(v=>v.id==="target"&&v.state==="calculated")||g.variants.find(v=>v.id==="central"&&v.state==="calculated")||g.variants.find(v=>v.state==="calculated");
     if(selected){
      const detail=node("details","",regionalHost);node("summary","Распределение по регионам: "+selected.title,detail);
      const tw=node("div","",detail);tw.className="table-scroll";const t=node("table","",tw),h=t.createTHead().insertRow();for(const label of ["Регион","Базовые отгрузки, млн руб.","Равномерный прирост, млн руб."]){const th=node("th",label,h);th.scope="col";}
      const tb=t.createTBody();for(const v of [...selected.regions].sort((a,b)=>b.balanced-a.balanced)){const row=tb.insertRow();for(const value of [v.region,fmt(v.base),fmt(v.balanced)])row.insertCell().textContent=value;}
     }
    }
   }
   const logisticsHost=node("details","",regionalHost);logisticsHost.id="dev-plan-regional-logistics";node("summary","Межрегиональное снабжение при нарушении производства",logisticsHost);
   const logisticsGroups=regional.datasets.flatMap(d=>(d.groups||[]).filter(g=>g.state==="calculated"&&g.variants.some(v=>v.state==="calculated")));
   if(logisticsGroups.length){
    node("p","Условная сеть до шести крупнейших регионов выбранной группы. Перевозки измеряются стоимостью, не тоннами; реальные маршруты не предполагаются.",logisticsHost);
    const group=node("select","",logisticsHost);group.setAttribute("aria-label","Группа региональных отгрузок");
    for(const g of logisticsGroups){const o=node("option",g.title,group);o.value=g.id;}
    const disrupted=node("select","",logisticsHost);disrupted.setAttribute("aria-label","Регион с нарушением производства");
    const defs=[["growth","Прирост условной потребности, %",5],["cap","Предел прироста производства, %",10],["cut","Сокращение мощности региона, %",75],["route","Лимит потока к получателю, % его потребности",50]];
    const inputs=defs.map(([key,label,value])=>{const l=node("label",label+" ",logisticsHost),a=node("input","",l);a.type="number";a.min=0;a.max=100;a.step="any";a.value=value;a.setAttribute("aria-label",label);return a;});
    const run=node("button","Рассчитать межрегиональное снабжение",logisticsHost);run.type="button";const output=node("div","",logisticsHost);output.setAttribute("aria-live","polite");
    const clear=()=>{output.replaceChildren();if(report)delete report.regionalLogistics;};
    const refresh=()=>{clear();const g=logisticsGroups.find(x=>x.id===group.value),v=g.variants.find(x=>x.id==="target"&&x.state==="calculated")||g.variants.find(x=>x.id==="central"&&x.state==="calculated")||g.variants.find(x=>x.state==="calculated");disrupted.replaceChildren(...[...v.regions].sort((a,b)=>b.base-a.base||a.key.localeCompare(b.key)).slice(0,6).map(r=>new Option(r.region,r.key)));};
    group.onchange=refresh;disrupted.onchange=clear;for(const a of inputs)a.oninput=clear;refresh();
    run.onclick=()=>{
     clear();if(inputs.some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте параметры.",output);return;}
     try{
      const r=C.developmentRegionalLogistics(regional,ResourcePlan.solve,{group:group.value,disrupted:disrupted.value,...Object.fromEntries(defs.map((d,i)=>[d[0],inputs[i].valueAsNumber]))});
      if(r.state!=="calculated"){node("p",r.reason,output);return;}
      if(report)report.regionalLogistics=r;
      node("p",r.note,output);node("p","Охват базы РФ: "+fmt(r.sampleCoverage*100)+"%; восстановлено снабжением: "+fmt(r.recovered)+" млн руб.",output);
      const table=(title,labels,rows)=>{node("h4",title,output);const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const l of labels){const th=node("th",l,h);th.scope="col";}const b=t.createTBody();for(const a of rows){const row=b.insertRow();for(const x of a)row.insertCell().textContent=x;}};
      table("Сравнение вариантов",["Вариант","Доставлено","Дефицит","Межрегиональный поток"],[["Без нарушения",r.base],["Нарушение без перевозок",r.local],["Нарушение с перевозками",r.network]].map(([l,x])=>[l,fmt(x.delivered),fmt(x.unmet),fmt(x.transferred)]));
      table("Распределение после нарушения",["Регион","Потребность","Мощность","Отправлено","Получено","Дефицит"],r.network.rows.map(x=>[x.region,...[x.target,x.capacity,x.sent,x.received,x.unmet].map(fmt)]));
      const names=new Map(r.network.rows.map(x=>[x.key,x.region]));
      table("Условные направления поставок",["Откуда","Куда","Поток","Лимит"],r.network.flows.map(x=>[names.get(x.from),names.get(x.to),fmt(x.amount),fmt(x.limit)]));
     }catch{node("p","Не удалось подтвердить территориальный баланс.",output);}
    };
   }else node("p","Нет сопоставимого регионального набора.",logisticsHost);
   const resilienceHost=node("details","",regionalHost);resilienceHost.id="dev-plan-regional-resilience";node("summary","Размещение прироста и устойчивость региональной структуры",resilienceHost);
   if(logisticsGroups.length){
    node("p","Сравните концентрацию в регионах с крупнейшей отраслевой базой и распределение, устойчивое к потере части нового выпуска в одном регионе. Все суммы в млн руб. выбранного базового года.",resilienceHost);
    const group=node("select","",resilienceHost);group.setAttribute("aria-label","Группа размещения");
    for(const g of logisticsGroups){const o=node("option",g.title,group);o.value=g.id;}
    const defs=[["growth","Целевой прирост отгрузок, %",10],["cap","Региональный предел прироста, %",20],["cut","Потеря нового выпуска одного региона, %",50]];
    const inputs=defs.map(([k,label,value])=>{const l=node("label",label+" ",resilienceHost),a=node("input","",l);a.type="number";a.min=0;a.max=100;a.step="any";a.value=value;a.setAttribute("aria-label",label);return a;});
    const run=node("button","Сравнить размещение прироста",resilienceHost);run.type="button";const output=node("div","",resilienceHost);output.setAttribute("aria-live","polite");
    const clear=()=>{output.replaceChildren();if(report)delete report.regionalResilience;};
    group.onchange=clear;for(const a of inputs)a.oninput=clear;
    run.onclick=()=>{
     clear();if(inputs.some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте параметры.",output);return;}
     try{
      const r=C.developmentRegionalResilience(regional,{group:group.value,...Object.fromEntries(defs.map((d,i)=>[d[0],inputs[i].valueAsNumber]))},TerritorialPlan.allocate);
      if(r.state!=="calculated"){node("p",r.reason,output);return;}
      if(report)report.regionalResilience=r;
      node("p",r.note,output);node("p","Достижимо "+fmt(r.achieved)+" из "+fmt(r.target)+" млн руб.; охват базы "+fmt(r.coverage*100)+"%.",output);
      const table=(title,labels,rows)=>{node("h4",title,output);const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const l of labels){const th=node("th",l,h);th.scope="col";}const b=t.createTBody();for(const a of rows){const row=b.insertRow();for(const x of a)row.insertCell().textContent=x;}};
      table("Альтернативы размещения",["Вариант","Максимальная доля нового выпуска, %","Концентрация HHI","Наибольшая потеря","Остаётся"],[["Равномерный рост",r.balanced],["Крупнейшая база",r.concentrated],["Устойчивое размещение",r.resilient]].map(([label,a])=>[label,a.peakShare===null?"—":fmt(100*a.peakShare),a.concentration===null?"—":fmt(a.concentration),fmt(a.worstLoss),fmt(a.worstRemaining)]));
      table("Региональная структура",["Регион","Доля отгрузок РФ, %","Лимит","Равномерный","Приоритетный","Устойчивый"],r.resilient.rows.map((a,i)=>[a.region,fmt(a.nationalShare*100),fmt(a.limit),fmt(r.balanced.rows[i].increment),fmt(r.concentrated.rows[i].increment),fmt(a.increment)]));
     }catch{node("p","Не удалось подтвердить оптимум размещения.",output);}
    };
    batchHandlers.regional={read:()=>batchFields([group,...inputs]),run:()=>run.onclick()};
   }else node("p","Нет сопоставимых региональных групп.",resilienceHost);
   const territoryLink=node("a","Настроить территориальные ограничения вручную",regionalHost);territoryLink.href="territorial-plan.html";
   const fiscalHost=node("section","");node("h3","Федеральный бюджет и государственные программы",fiscalHost);
   status.textContent="Проверка документальных бюджетных итогов…";
   let fiscal={state:"unavailable",reason:"Бюджетный набор недоступен или не прошёл проверку."};
   try{
    const budget=await Provenance.get(m,"federal-budget.json",root);
    if(token!==serial)return;
    const analysis=EconomicAIScenario.developmentFiscal(budget.data,plan,Number(m.built.slice(0,4))-1);
    fiscal={state:"calculated",source:{name:"federal-budget.json",sha256:budget.sha256},...analysis};
    node("p",analysis.note,fiscalHost);
    node("p","База "+analysis.year+" г.: доходы "+fmt(analysis.base.revenue)+"; расходы "+fmt(analysis.base.expenditure)+"; сальдо "+fmt(analysis.base.balance)+" млрд руб.",fiscalHost);
    const bw=node("div","",fiscalHost);bw.className="table-scroll";const bt=node("table","",bw),bh=bt.createTHead().insertRow();
    for(const label of ["Вариант","Расходы последнего года, млрд руб.","Сальдо последнего года, млрд руб.","Сумма дефицитов, млрд руб.","Среднегодовой рост доходов для баланса в последнем году, %"]){const th=node("th",label,bh);th.scope="col";}
    const bb=bt.createTBody();for(const v of analysis.variants){const r=bb.insertRow();for(const x of [v.title,fmt(v.last.expenditure),fmt(v.last.balance),fmt(v.cumulativeDeficit),fmt(v.last.requiredRevenueGrowth)])r.insertCell().textContent=x;}
    fiscal.programmes={state:"unavailable"};
    try{
     const source=await Provenance.get(m,"programme-budget.json",root);
     if(token!==serial)return;
     const programmes=EconomicAIScenario.developmentProgrammes(source.data,analysis);
     fiscal.programmes={state:programmes.programmes.length?"calculated":"unavailable",source:{name:"programme-budget.json",sha256:source.sha256},...programmes};
     node("h4","Условная структура расходов по госпрограммам",fiscalHost);node("p",programmes.note,fiscalHost);
     if(programmes.programmes.length){
      const pw=node("div","",fiscalHost);pw.className="table-scroll";const pt=node("table","",pw),ph=pt.createTHead().insertRow();
      for(const label of ["Программа","Факт, млрд руб.","Исполнение росписи, %",...plan.variants.map(v=>v.title+": млрд руб.")]){const th=node("th",label,ph);th.scope="col";}
      const pb=pt.createTBody();for(const p of programmes.programmes){const r=pb.insertRow();for(const x of [p.title,fmt(p.actual),fmt(p.execution),...p.variants.map(v=>fmt(v.terminal))])r.insertCell().textContent=x;}
     }else node("p","Нет программ в сопоставимом базовом году.",fiscalHost);
    }catch{if(token!==serial)return;node("p","Проверенный набор государственных программ недоступен.",fiscalHost);}
   }catch{if(token!==serial)return;node("p",fiscal.reason,fiscalHost);}
   if(token!==serial)return;
   let bankEvidence={state:"unavailable",reason:"Банковские данные не прошли проверку.",financingEstablished:false};
   const bankHost=node("details","",result);bankHost.id="dev-plan-bank-evidence";node("summary","Фактические финансовые результаты банков",bankHost);
   try{
    const bank=await Provenance.get(m,"bank-profit.json",root);
    if(token!==serial)return;
    bankEvidence=C.developmentBankEvidence(bank);
    if(bankEvidence.state==="calculated"){
     const b=bankEvidence;node("p",b.note,bankHost);node("p","Охват когорты: "+b.matched+" из "+b.cohort+"; убыточных организаций: "+b.lossMaking+".",bankHost);
     const w=node("div","",bankHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Показатель","Парных банков",b.priorPeriod+", млрд руб.",b.period+", млрд руб.","Изменение, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const labels={profit:"Прибыль",interest_income:"Процентные доходы",interest_expense:"Процентные расходы",net_interest:"Чистые процентные доходы"},body=t.createTBody(),money=x=>x===null?"—":fmt(Number(x)/1e6);
     for(const a of b.totals){const r=body.insertRow();for(const v of [labels[a.key],a.paired,money(a.previous),money(a.current),money(a.delta)])r.insertCell().textContent=v;}
    }else node("p",bankEvidence.reason||"В когорте нет подтверждённых наблюдений.",bankHost);
   }catch{if(token!==serial)return;node("p",bankEvidence.reason,bankHost);}
   node("p","Условные расчёты пока не образуют согласованный общий план финансирования. Требуются межмодельные связи и дополнительные данные.",result);
   const enterpriseHost=node("section","");node("h3","Предприятия: физические показатели",enterpriseHost);
   status.textContent="Проверка корпоративных наблюдений…";
   let enterprises={state:"unavailable",reason:"Сверенные корпоративные наблюдения недоступны."};
   try{
    const source=await Provenance.get(m,"economic-ai-physical.json",root);
    if(token!==serial)return;
    const c=EconomicAIScenario.developmentEnterprises(source.data,plan,Number(m.built.slice(0,4))-1);
    enterprises={state:c.rows.length?"calculated":"unavailable",source:{name:"economic-ai-physical.json",sha256:source.sha256},...c};
    node("p",c.note,enterpriseHost);node("p","Доступно рядов: "+c.rows.length+"; исключено: "+c.excluded.length+".",enterpriseHost);
    if(c.rows.length){
     const ew=node("div","",enterpriseHost);ew.className="table-scroll";const et=node("table","",ew),eh=et.createTHead().insertRow();
     for(const label of ["Показатель","База, год","Единица","Факт",...plan.variants.map(v=>v.title+": конец горизонта")]){const th=node("th",label,eh);th.scope="col";}
     const eb=et.createTBody();for(const p of c.rows){const r=eb.insertRow();const cell=r.insertCell();const link=node("a",p.title,cell);link.href=p.source;for(const x of [p.year,p.unit,fmt(p.base),...p.scenarios.map(v=>fmt(v.terminal))])r.insertCell().textContent=x;}
    }else node("p","Нет подходящих наблюдений.",enterpriseHost);
   }catch{if(token!==serial)return;node("p",enterprises.reason,enterpriseHost);}
   if(token!==serial)return;
   let enterpriseHistory={state:"unavailable",reason:"Нет сопоставимого корпоративного архива."};
   const ehistory=node("details","",enterpriseHost);ehistory.id="dev-plan-enterprise-history";node("summary","Исторические траектории предприятий до общего конечного года",ehistory);
   try{
    const source=await Provenance.get(m,"independent-physical.json",root);
    if(token!==serial)return;
    const c=C.developmentEnterpriseHistory(source.data,enterprises,plan,Number(m.built.slice(0,4))-1);
    enterpriseHistory={...c,source:{name:"independent-physical.json",sha256:source.sha256}};
    node("p",c.note||c.reason,ehistory);
    if(c.state==="calculated"){
     const w=node("div","",ehistory);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Показатель","База, год","Единица","Факт","Исторический темп, %","Цель "+c.endYear,"Историческая иллюстрация "+c.endYear]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const x of c.rows){const r=body.insertRow();for(const val of [x.title,x.baseYear,x.unit,fmt(x.base),x.median===null?"Мало данных":fmt(x.median),fmt(x.target),x.historic===null?"—":fmt(x.historic)])r.insertCell().textContent=val;}
     const d=node("details","",ehistory);node("summary","Исходные документальные наблюдения",d);
     for(const x of c.rows){node("h4",x.title,d);for(const r of x.points){const line=node("p",r.year+" · "+fmt(r.value)+" "+x.unit+" · ",d);node("a","Источник",line).href=r.source;}}
    }
   }catch{if(token!==serial)return;node("p",enterpriseHistory.reason,ehistory);}
   if(token!==serial)return;
   let enterpriseFinance={state:"unavailable",reason:"Финансово-отраслевая статистика МСП недоступна.",financingEstablished:false,productMappingEstablished:false};
   const financeEvidenceHost=node("details","",enterpriseHost);financeEvidenceHost.id="dev-plan-enterprise-finance";node("summary","Фактические доходы и расходы предприятий по ОКВЭД2",financeEvidenceHost);
   try{
    const source=await Provenance.get(m,"sme-finance.json",root);if(token!==serial)return;
    enterpriseFinance=C.developmentEnterpriseFinance(source);
    if(enterpriseFinance.state==="calculated"){
     const d=enterpriseFinance;node("p",d.note,financeEvidenceHost);
     node("p","Финансовый год "+d.financialYear+"; срез МСП "+d.smeEdition+"; территорий "+d.eligibleRegions+"; парных организаций "+d.total.paired+" из "+d.total.total+".",financeEvidenceHost);
     const w=node("div","",financeEvidenceHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Класс ОКВЭД2","ЮЛ МСП","Парные наблюдения","Охват, %","Доходы, млрд руб.","Расходы, млрд руб.","Разность, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody(),money=x=>x===null?"—":fmt(Number(x)/1e11);
     for(const a of d.rows){const r=body.insertRow();for(const v of [a.code==="missing_or_other_version"?"Нет ОКВЭД2 / другая версия":a.code,a.total,a.paired,a.coverage===null?"—":fmt(a.coverage*100),money(a.incomeCents),money(a.expenseCents),money(a.balanceCents)])r.insertCell().textContent=v;}
    }else node("p",enterpriseFinance.reason,financeEvidenceHost);
   }catch{if(token!==serial)return;node("p",enterpriseFinance.reason,financeEvidenceHost);}
   const review=EconomicAIScenario.developmentReview(plan,{sector,capacity,regional,fiscal,enterprises});
   const reviewHost=node("section","");result.prepend(reviewHost);node("h3","Сводка ограничений и дальнейших действий",reviewHost);node("p",review.note,reviewHost);
   const states={constraint:"Есть разрыв",within:"Разрыв не выявлен в модели",unknown:"Не установлено"};
   const rw=node("div","",reviewHost);rw.className="table-scroll";const rt=node("table","",rw),rh=rt.createTHead().insertRow();
   for(const name of ["Вариант","Выявленные ограничения","Неустановленные проверки","Без выявленного разрыва"]){const th=node("th",name,rh);th.scope="col";}
   const rb=rt.createTBody();for(const v of review.variants){const r=rb.insertRow();for(const x of [v.title,v.counts.constraints,v.counts.unknown,v.counts.within])r.insertCell().textContent=x;}
   const selected=review.variants.find(v=>v.id==="target")||review.variants.find(v=>v.id==="central");
   for(const v of review.variants){
    const detail=node("details","",reviewHost);detail.open=v===selected;node("summary",v.title+": проверки и действия",detail);
    if(!v.alignedYears)node("p","Базовые годы моделей различаются; календарное согласование не установлено.",detail);
    const checks=node("ul","",detail);for(const c of v.checks)node("li",c.label+" — "+states[c.state],checks);
    node("h4","Что необходимо проверить дальше",detail);const actions=node("ul","",detail);for(const action of v.actions)node("li",action,actions);
   }
   const alternativeHost=node("section","");reviewHost.after(alternativeHost);node("h3","Автоматический подбор альтернатив",alternativeHost);
   let alternatives={state:"unavailable"};
   try{
    const correction=EconomicAIScenario.developmentAlternatives(plan,ReproductionPlan.calculate);
    alternatives={state:"calculated",...correction};
    node("p",correction.note,alternativeHost);node("p","Исходная траектория: "+correction.reference.title+".",alternativeHost);
    const aw=node("div","",alternativeHost);aw.className="table-scroll";const at=node("table","",aw),ah=at.createTHead().insertRow();
    for(const label of ["Вариант","Рост ВВП, %/год","Инвестиционный бюджет, % ВВП","Производительность, %/год","Инвестиционный разрыв, млрд долл. 2015 г.","Максимальный разрыв труда, млн чел."]){const th=node("th",label,ah);th.scope="col";}
    const ab=at.createTBody();
    for(const [label,alt] of [["Исходный",correction.original],["Прежние ресурсы",correction.fixedResources.alternative],["Сохранение цели",correction.fixedTarget.alternative]]){
     const r=ab.insertRow();const cell=r.insertCell();if(!alt){cell.textContent=label;const td=r.insertCell();td.colSpan=5;td.textContent="Не найдено в допустимых границах модели";continue;}
     const link=node("a",label,cell),u=new URL(EconomicAIScenario.path(plan.base.year,alt.params),location.href);if(typeof pinned!=="undefined"&&pinned)u.searchParams.set("snapshot",pinned);link.href=u.href;
     for(const x of [fmt(alt.params.growth),fmt(alt.params.budget),fmt(alt.params.productivity),fmt(alt.summary.gap/1e9),fmt(alt.maxLaborGap/1e6)])r.insertCell().textContent=x;
    }
    node("p","Для сохранения цели расчётная минимальная инвестиционная норма: "+fmt(correction.fixedTarget.budgetNeed)+"% предыдущего ВВП; минимальный среднегодовой рост производительности: "+fmt(correction.fixedTarget.productivityNeed)+"%. Эти требования не являются оценкой доступных ресурсов.",alternativeHost);
   }catch{node("p","Подбор альтернатив недоступен для этой базы.",alternativeHost);}
   const resourceHost=node("section","");alternativeHost.after(resourceHost);node("h3","Альтернативы с учётом межотраслевых ограничений",resourceHost);
   let resources={state:"unavailable",reason:"Для подбора нужны проверенные макроэкономическая и межотраслевая базы."};
   try{
    if(!ioMatrix||alternatives.state!=="calculated")throw Error("Missing verified inputs");
    resources=EconomicAIScenario.developmentResourceAlternatives(plan,ioMatrix,ReproductionPlan.calculate,DynamicPlan.calculate,alternatives);
    if(resources.state!=="calculated")node("p",resources.reason,resourceHost);
    else{
     node("p",resources.note,resourceHost);
     const f=resources.fixedResources,t=resources.fixedTarget;
     const w=node("div","",resourceHost);w.className="table-scroll";const table=node("table","",w),h=table.createTHead().insertRow();
     for(const label of ["Вариант","Темп, %/год","Минимальная выполнимая доля спроса по годам, %","Резерв мощностей, %","Годовой лимит вложений, млрд руб.","Годовой лимит импорта, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const body=table.createTBody();
     for(const [label,rate,io] of [["Исходные условия",resources.reference.rate,resources.initial],["Прежние ресурсы",f.alternative?.growth,f.alternative?.io],["Сохранение цели",resources.reference.rate,t.io]]){
      const row=body.insertRow();row.insertCell().textContent=label;
      if(!io){const cell=row.insertCell();cell.colSpan=5;cell.textContent="Не найдено или вне границ модели";continue;}
      for(const x of [fmt(rate),fmt(io.minimumFraction*100),fmt(io.params.spare),fmt(io.params.investment),fmt(io.params.importLimit)])row.insertCell().textContent=x;
     }
     node("p",f.state==="calculated"?"При прежних ресурсах найден темп "+fmt(f.alternative.growth)+"% в год, прошедший проверки обеих моделей.":"При прежних ресурсах подтверждённый вариант не найден.",resourceHost);
     node("p",t.state==="calculated"?"Для сохранения цели построен условный календарь мощностей и макроэкономические параметры без выявленного разрыва.":"Для сохранения цели совместный набор условий не подтверждён.",resourceHost);
    }
   }catch{node("p",resources.reason||"Подбор ограничен доступностью расчётных данных.",resourceHost);}
   const tfHost=node("section","");resourceHost.after(tfHost);node("h3","Территориальные и финансовые условия альтернатив",tfHost);
   let regionalFiscal={state:"unavailable",reason:"Нет проверенной базы для пересчёта."};
   try{
    if(!ioMatrix)throw Error("Missing IO data");
    regionalFiscal=EconomicAIScenario.developmentRegionalFiscalAlternatives(plan,resources,regional,fiscal,ioMatrix,ReproductionPlan.calculate,DynamicPlan.calculate,TerritorialPlan.allocate,capacity);
    if(regionalFiscal.state!=="calculated")node("p",regionalFiscal.reason,tfHost);
    else{
     const r=regionalFiscal;
     node("p",r.note,tfHost);
     const f=r.fixedResources.alternative,t=r.fixedTarget;
     node("p",f?"При прежних производственных и территориальных лимитах найден темп "+fmt(f.growth)+"% в год.":"Темп, удовлетворяющий проверенным производственным и территориальным лимитам, не найден или не установлен.",tfHost);
     if(!r.coverageComplete)node("p","Региональный охват неполный: результат не распространяется на отсутствующие территории.",tfHost);
     const w=node("div","",tfHost);w.className="table-scroll";const table=node("table","",w),h=table.createTHead().insertRow();
     for(const label of ["Отраслевой раздел","Охват, %","Предел темпа при прежних лимитах, %/год","Требуемый региональный предел для цели, %"]){const th=node("th",label,h);th.scope="col";}
     const body=table.createTBody();for(const g of r.groups){const row=body.insertRow(),x=t.regional.find(x=>x.id===g.id);for(const v of [g.title,fmt(g.coverage),fmt(g.rateCeiling),fmt(x.requiredCap)+(x.state==="outside_model"?" (вне модели)":"")])row.insertCell().textContent=v;}
     node("h4","Темп развития при ограниченных доходах бюджета",tfHost);
     node("p",r.budgetNote,tfHost);
     const bw=node("div","",tfHost);bw.className="table-scroll";const bt=node("table","",bw),bh=bt.createTHead().insertRow();
     for(const label of ["Рост доходов, %/год","Найденный темп, %/год","Максимальный дефицит, млрд руб.","Лимит дефицита, млрд руб."]){const th=node("th",label,bh);th.scope="col";}
     const bb=bt.createTBody();for(const x of r.budgetScenarios){
      const row=bb.insertRow();row.insertCell().textContent=fmt(x.revenueGrowth);
      if(!x.alternative){const cell=row.insertCell();cell.colSpan=3;cell.textContent=x.state==="no_candidate"?"Нет варианта на расчётной сетке":"Недостаточно данных";continue;}
      const a=x.alternative;for(const value of [fmt(a.growth),fmt(Math.max(...a.rows.map(y=>y.deficit))),fmt(a.deficitLimit)])row.insertCell().textContent=value;
     }
     node("h4","Пересчёт с наблюдаемыми мощностями продукции",tfHost);
     const ps=r.productScreen;
     node("p",ps.note,tfHost);
     if(ps.state!=="calculated")node("p","Нет проверенных наблюдений для дополнительного ограничения.",tfHost);
     else{
      node("p",ps.year+" г. · "+ps.observed+" видов продукции · условный предел темпа "+fmt(ps.rateCeiling)+"%/год · исходная цель превышает предел для "+ps.target.blockers.length+" видов.",tfHost);
      const pw=node("div","",tfHost);pw.className="table-scroll";const pt=node("table","",pw),ph=pt.createTHead().insertRow();
      for(const label of ["Рост доходов, %/год","Темп после повторной проверки, %/год","ВВП последнего года, млрд долл. 2015 г."]){const th=node("th",label,ph);th.scope="col";}
      const pb=pt.createTBody();for(const x of ps.scenarios){const row=pb.insertRow();row.insertCell().textContent=fmt(x.revenueGrowth);if(!x.alternative){const cell=row.insertCell();cell.colSpan=2;cell.textContent=x.state==="no_candidate"?"Нет варианта на сетке":"Недостаточно данных";continue;}row.insertCell().textContent=fmt(x.alternative.growth);row.insertCell().textContent=fmt(x.alternative.macroSummary.gdp/1e9);}
      if(ps.target.blockers.length){
       const det=node("details","",tfHost);node("summary","Продукция с превышением наблюдаемого резерва",det);
       const list=node("ul","",det);for(const x of ps.target.blockers)node("li",x.title+": превышение на "+fmt(x.shortfall)+" п.п. базового выпуска",list);
      }
     }
     node("h4","Бюджетные требования (не подтверждённое финансирование)",tfHost);
     for(const [label,v] of [["Прежние производственные лимиты",f?.fiscal],["Сохранение цели",t.fiscal]]){
      if(v?.state!=="conditional")continue;
      node("p",label+": необходим рост доходов не менее "+fmt(v.revenueGrowth)+"% в год; предельный годовой дефицит "+fmt(v.deficitLimit)+" млрд руб. При неизменных доходах: "+(v.fixedRevenueWithin?"предел не превышен.":"предел превышен."),tfHost);
     }
    }
   }catch{node("p","Не удалось проверить территориальные и бюджетные альтернативы.",tfHost);}
   const invHost=node("section","",result);node("h3","Отраслевой выбор инвестиционной стратегии",invHost);
   let investmentPolicy={state:"unavailable",reason:"Нет проверенной межотраслевой базы."};
   try{
    if(ioMatrix)investmentPolicy=EconomicAIScenario.developmentInvestmentPolicy(plan,ioMatrix,resources,DynamicPlan.calculate);
    if(investmentPolicy.state!=="calculated")node("p",investmentPolicy.reason,invHost);
    else{
     const p=investmentPolicy;node("p",p.note,invHost);
     const wrap=node("div","",invHost);wrap.className="table-scroll";const table=node("table","",wrap),h=table.createTHead().insertRow();
     for(const label of ["Правило распределения","Реализованный спрос за горизонт, млрд руб.","Минимальная доля спроса, %","Вложения до последнего года, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const body=table.createTBody();for(const x of p.variants){const r=body.insertRow();for(const v of [x.title+(p.preferred.includes(x.id)?" (выбрано по критерию)":""),fmt(x.summary.cumulativeRealized),fmt(x.summary.minimumFraction*100),fmt(x.summary.investment)])r.insertCell().textContent=v;}
     for(const x of p.variants.filter(x=>p.preferred.includes(x.id))){const d=node("details","",invHost);node("summary","Отраслевой календарь: "+x.title,d);const w=node("div","",d);w.className="table-scroll";const t=node("table","",w),th=t.createTHead().insertRow();for(const label of ["Группа","Всего вложений, млрд руб.","Макс. дефицит мощности, млрд руб.",...Array.from({length:Math.max(0,plan.years-1)},(_,i)=>"Год "+(i+1)+", млрд руб.")]){const e=node("th",label,th);e.scope="col";}const tb=t.createTBody();for(const [i,y] of x.sectors.entries()){const r=tb.insertRow();for(const val of [y.name,fmt(y.investment),fmt(y.maxShortfall),...x.rows.slice(0,-1).map(z=>fmt(z.groups[i].invest))])r.insertCell().textContent=val;}}
    }
   }catch{investmentPolicy={state:"unavailable",reason:"Не удалось проверить инвестиционные стратегии."};node("p",investmentPolicy.reason,invHost);}
   const mixHost=node("section","",result);node("h3","Дифференцированные отраслевые сценарии",mixHost);
   let sectorMix={state:"unavailable",reason:"Нет проверенной межотраслевой базы."};
   try{
    if(ioMatrix)sectorMix=EconomicAIScenario.developmentSectorMix(plan,ioMatrix,resources,DynamicPlan.calculate);
    if(sectorMix.state!=="calculated")node("p",sectorMix.reason,mixHost);
    else{
     const p=sectorMix;node("p",p.note,mixHost);node("p","Общая цель дополнительного конечного спроса последнего года: "+fmt(p.target)+" млрд руб.",mixHost);
     const w=node("div","",mixHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Структура спроса","Реализованный спрос последнего года, млрд руб.","Выполнено, %","Промежуточный импорт, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const x of p.variants){const r=body.insertRow();for(const value of [x.title+(p.preferred.includes(x.id)?" (выбрано по критерию)":""),fmt(x.summary.terminalRealized),fmt(x.summary.terminalFraction*100),fmt(x.summary.terminalImport)])r.insertCell().textContent=value;}
     const d=node("details","",mixHost);node("summary","Сравнить отраслевые темпы всех вариантов",d);const dw=node("div","",d);dw.className="table-scroll";const dt=node("table","",dw),dh=dt.createTHead().insertRow();
     for(const label of ["Группа",...p.variants.map(x=>x.title+", %/год")]){const th=node("th",label,dh);th.scope="col";}
     const db=dt.createTBody();for(const [i,name] of ioMatrix.names.entries()){const row=db.insertRow();for(const val of [name,...p.variants.map(x=>fmt(x.params.growth[i]))])row.insertCell().textContent=val;}
    }
   }catch{sectorMix={state:"unavailable",reason:"Проверка дифференцированных отраслевых сценариев не пройдена."};node("p",sectorMix.reason,mixHost);}
   let demandLink={state:"unavailable",empiricallyCalibrated:false,jointFeasibility:"not_established"};
   const linkHost=node("details","",mixHost);linkHost.id="dev-plan-demand-link";node("summary","Связь цели ВВП с отраслевым спросом: чувствительность",linkHost);
   try{
    demandLink=C.developmentDemandLink(plan,ioMatrix,resources,DynamicPlan.calculate);
    if(demandLink.state==="calculated"){
     const a=demandLink;node("p",a.note,linkHost);
     const w=node("div","",linkHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Условный коэффициент","Рост спроса, %/год","Минимум выполненного спроса, %","Цель последнего периода, млрд руб.","Разрыв последнего периода, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const x of a.cases){const r=body.insertRow();for(const val of [fmt(x.elasticity),fmt(x.demandGrowth),...(x.state==="calculated"?[fmt(x.minimumFraction*100),fmt(x.terminal.target),fmt(x.terminal.shortfall)]:[x.state==="outside_model"?"Вне диапазона":"Недоступно","—","—"])])r.insertCell().textContent=val;}
     for(const x of a.cases.filter(x=>x.state==="calculated")){const d=node("details","",linkHost);node("summary","Годовые ограничения · коэффициент "+fmt(x.elasticity),d);for(const y of x.periods)node("p","Период "+y.period+": индекс цели ВВП "+fmt(y.gdpIndex)+"; индекс спроса "+fmt(y.demandIndex)+"; условно реализованный индекс спроса "+fmt(y.realizedDemandIndex)+"; ограничивающие группы: "+(y.bottlenecks.join(", ")||"не выявлены")+(y.importBinding?"; импортный лимит":"")+".",d);}
    }else node("p",demandLink.reason||"Нет проверенных результатов.",linkHost);
   }catch{node("p","Не удалось проверить чувствительность связи спроса.",linkHost);}
   let resourceCalendar={state:"unavailable",jointFeasibility:"not_established"};
   const calendarHost=node("details","",result);calendarHost.id="dev-plan-resource-calendar";node("summary","Годовой календарь ресурсных ограничений",calendarHost);
   try{
    resourceCalendar=C.developmentResourceCalendar(plan,sector,fiscal);
    const a=resourceCalendar;node("p",a.note,calendarHost);
    const w=node("div","",calendarHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
    for(const label of ["Период / макрогод","Год бюджета",...a.domains.map(x=>x.title+", "+x.unit)]){const th=node("th",label,h);th.scope="col";}
    const body=t.createTBody();for(const p of a.periods){const row=body.insertRow();for(const val of [p.period+" / "+p.macroYear,p.fiscalYear??"—",...p.checks.map(x=>x.state==="unknown"?"Нет данных":fmt(x.value)+(x.state==="constraint"?" · разрыв":""))])row.insertCell().textContent=val;}
    for(const d of a.domains)node("p",d.title+": "+(d.state!=="calculated"?"нет проверенной траектории":d.firstConstraint===null?"разрыв не выявлен":"первый разрыв — период "+d.firstConstraint)+".",calendarHost);
   }catch{node("p","Не удалось проверить календарь ограничений.",calendarHost);}
   let calibration={state:"unavailable",reason:"Проверка калибровки не выполнена."};
   const calibrationHost=node("details","",result);calibrationHost.id="dev-plan-calibration";node("summary","Проверка исторической калибровки",calibrationHost);
   try{
    calibration=C.developmentCalibration(bases,plan,ReproductionPlan.calculate);
    if(calibration.state==="calculated"){
     node("p",calibration.note,calibrationHost);
     node("p","Ранние проверки: "+calibration.trainingYears.join(", ")+"; контрольные годы: "+calibration.holdoutYears.join(", ")+".",calibrationHost);
     const w=node("div","",calibrationHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Показатель","Базовая MAE, п.п.","Контрольная MAE выбранного окна, п.п.","Окно, лет","Базовый параметр, %","Экспериментальный параметр, %"]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody(),labels={growth:"Рост ВВП",productivity:"Производительность",laborGrowth:"Занятость"};
     for(const x of calibration.results){const row=body.insertRow(),base=x.metrics.find(y=>y.window===10),selected=x.metrics.find(y=>y.window===x.selectedWindow);for(const v of [labels[x.key],fmt(base.holdoutMAE),fmt(selected.holdoutMAE),x.selectedWindow,fmt(x.baseline),fmt(x.proposed)])row.insertCell().textContent=v;}
     node("p","Экспериментальный ВВП в конце горизонта: "+fmt(calibration.experimental.summary.gdp/1e9)+" млрд долл. 2015 г. Исходный сценарий не заменён.",calibrationHost);
    }else node("p",calibration.reason,calibrationHost);
   }catch{calibration={state:"unavailable",reason:"Проверка исторической калибровки не пройдена."};node("p",calibration.reason,calibrationHost);}
   let horizonValidation={state:"unavailable",reason:"Историческая проверка недоступна."};
   const horizonHost=node("details","",result);horizonHost.id="dev-plan-horizon-validation";node("summary","Историческая проверка на горизонтах 1, 3 и 5 лет",horizonHost);
   try{
    horizonValidation=C.developmentHorizonValidation(bases,plan,ReproductionPlan.calculate);
    if(horizonValidation.state==="calculated"){
     node("p",horizonValidation.note,horizonHost);
     node("p","Общие исходные годы: "+horizonValidation.origins.map(x=>x.origin).join(", ")+". Исключено: "+horizonValidation.excluded.length+".",horizonHost);
     const w=node("div","",horizonHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Горизонт, лет","Проверок","MAPE базового сценария, %","MAPE неизменного ВВП, %","Среднее отклонение, %","Попаданий в диапазон"]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const x of horizonValidation.metrics){const r=body.insertRow();for(const value of [x.years,x.count,fmt(x.centralMAPE),fmt(x.flatMAPE),fmt(x.bias),x.insideCount+" из "+x.count])r.insertCell().textContent=value;}
    }else node("p",horizonValidation.reason,horizonHost);
   }catch{horizonValidation={state:"unavailable",reason:"Историческая проверка не пройдена."};node("p",horizonValidation.reason,horizonHost);}
   let horizonTournament={state:"unavailable",adopted:false,reason:"Нет сопоставимой проверки."};
   const tournamentHost=node("details","",horizonHost);tournamentHost.id="dev-plan-horizon-tournament";node("summary","Сравнение способов калибровки ВВП",tournamentHost);
   try{
    horizonTournament=C.developmentHorizonTournament(bases,plan,horizonValidation,ReproductionPlan.calculate);
    if(horizonTournament.state==="calculated"){
     const a=horizonTournament;node("p",a.note,tournamentHost);
     node("p","Ранние исходные годы: "+a.training.join(", ")+"; контрольные: "+a.holdout.join(", ")+"; исключены из-за пересечения: "+a.embargoed.join(", ")+".",tournamentHost);
     const w=node("div","",tournamentHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Окно, лет","Ранняя MAPE, %","Контрольная MAPE, %","1 год","3 года","5 лет"]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const m of a.metrics){const r=body.insertRow();for(const value of [m.window,fmt(m.trainMAPE),fmt(m.holdoutMAPE),...m.horizons.map(x=>fmt(x.holdoutMAPE))])r.insertCell().textContent=value;}
     node("p","Выбранное окно: "+a.selectedWindow+" лет. Контрольная MAPE неизменного ВВП: "+fmt(a.flatHoldoutMAPE)+"%. "+(a.experimental?"Экспериментальный темп: "+fmt(a.experimental.params.growth)+"% в год.":"Нет основания для экспериментальной замены.")+" Исходная цель сохранена.",tournamentHost);
    }else node("p",horizonTournament.reason,tournamentHost);
   }catch{horizonTournament={state:"unavailable",adopted:false,reason:"Проверка методов не пройдена."};node("p",horizonTournament.reason,tournamentHost);}
   let adaptiveForecast={state:"unavailable",adopted:false,reason:"Нет проверенного исторического ряда."};
   const adaptiveHost=node("details","",result);adaptiveHost.id="dev-plan-adaptive-forecast";node("summary","Адаптивный ансамбль прогнозов ВВП",adaptiveHost);
   try{
    adaptiveForecast=C.developmentAdaptiveForecast(bases,plan);
    if(adaptiveForecast.state==="calculated"){
     const a=adaptiveForecast;node("p",a.note,adaptiveHost);
     const w=node("div","",adaptiveHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const l of ["Горизонт","Проверок","MAPE ансамбля, %","Равные веса","Без роста","Медиана 3","Медиана 5","Медиана 10","Оценка ВВП, млрд долл. 2015 г."]){const th=node("th",l,h);th.scope="col";}
     const b=t.createTBody();for(const r of a.results){const row=b.insertRow();row.insertCell().textContent=r.years;if(r.state!=="calculated"){const c=row.insertCell();c.colSpan=8;c.textContent=r.reason;continue;}for(const x of [r.count,...["adaptive","equal","flat","median3","median5","median10"].map(k=>fmt(r.metrics[k])),fmt(r.current.adaptive/1e9)])row.insertCell().textContent=x;}
     for(const r of a.results.filter(r=>r.state==="calculated"))node("p",r.years+" лет · текущие веса (без роста / 3 / 5 / 10 лет): "+r.current.weights.map(x=>fmt(x*100)+"%").join(" / ")+". "+(r.beatsBaseline?"На проверенной выборке лучше медианы 10 лет и неизменного ВВП.":"Улучшение относительно обеих баз не установлено."),adaptiveHost);
    }else node("p",adaptiveForecast.reason,adaptiveHost);
   }catch{adaptiveForecast={state:"unavailable",adopted:false,reason:"Проверка ансамбля не пройдена."};node("p",adaptiveForecast.reason,adaptiveHost);}
   let forecastHealth={state:"unavailable",adopted:false,reason:"Нет проверенного ряда."};
   const healthHost=node("details","",result);healthHost.id="dev-plan-forecast-health";node("summary","Контроль качества прогнозов и изменения темпов роста",healthHost);
   try{
    forecastHealth=C.developmentForecastHealth(bases,plan,adaptiveForecast);
    if(forecastHealth.state==="calculated"){
     const a=forecastHealth,g=a.regime;node("p",a.note,healthHost);
     node("p","Медиана темпов: предыдущие 7 лет "+fmt(g.earlierMedian)+"%; последние 3 года "+fmt(g.recentMedian)+"%; разность "+fmt(g.delta)+" п.п.; порог "+fmt(g.threshold)+" п.п.",healthHost);
     node("p",a.reviewRequired?"Обнаружены диагностические сигналы: рекомендуется проверить модель.":"По заданным правилам сигналы не выявлены. Это не подтверждение точности.",healthHost);
     const w=node("div","",healthHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const l of ["Горизонт, лет","Предыдущая MAPE, %","Последняя MAPE, %","Порог ухудшения, %","Без роста, %","Медиана 10 лет, %","Контроль"]){const th=node("th",l,h);th.scope="col";}
     const b=t.createTBody();for(const r of a.metrics){const row=b.insertRow();row.insertCell().textContent=r.years;if(r.state!=="calculated"){const c=row.insertCell();c.colSpan=6;c.textContent=r.reason;continue;}const m=r.current;for(const x of [m.priorMAE,m.recentMAE,m.threshold,m.flatMAE,m.medianMAE].map(fmt))row.insertCell().textContent=x;row.insertCell().textContent=m.review?"Проверить":"Нет сигнала";}
    }else node("p",forecastHealth.reason,healthHost);
   }catch{forecastHealth={state:"unavailable",adopted:false,reason:"Проверка качества не пройдена."};node("p",forecastHealth.reason,healthHost);}
   let investmentSensitivity={state:"unavailable",reason:"Нет сопоставимого расчёта."};
   const sensitivityHost=node("details","",result);sensitivityHost.id="dev-plan-investment-sensitivity";node("summary","Инвестиционные пороги и чувствительность",sensitivityHost);
   try{
    investmentSensitivity=C.developmentInvestmentSensitivity(bases,plan,ReproductionPlan.calculate);
    if(investmentSensitivity.state==="calculated"){
     const a=investmentSensitivity;node("p",a.note,sensitivityHost);
     node("p","При исходной капиталоёмкости и выбытии необходимый условный бюджет: "+fmt(a.baseThreshold)+"% ВВП предыдущего года.",sensitivityHost);
     if(a.nominalReference){const n=a.nominalReference;node("p","Справочно: наблюдаемая номинальная доля накопления основного капитала, медиана "+fmt(n.median)+"%, межквартильный интервал "+fmt(n.low)+"–"+fmt(n.high)+"%, "+n.observations.length+" годовых наблюдений. Не подставляется в реальную модель.",sensitivityHost);}
     const w=node("div","",sensitivityHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Капитал / ВВП","Выбытие, %","Необходимый бюджет, %","Подходящие условные бюджеты, %","Темп при исходном бюджете, %"]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const x of a.thresholds){const row=body.insertRow();for(const value of [fmt(x.capitalRatio),fmt(x.depreciation),fmt(x.requiredBudget),x.coveredBudgets.map(fmt).join(", ")||"Нет среди проверенных",fmt(x.growthAtBaseBudget)])row.insertCell().textContent=value;}
     const detail=node("details","",sensitivityHost);node("summary","Все 36 расчётных комбинаций",detail);const dw=node("div","",detail);dw.className="table-scroll";const dt=node("table","",dw),dh=dt.createTHead().insertRow();
     for(const label of ["Капитал / ВВП","Выбытие, %","Бюджет, %","Суммарный разрыв, млрд долл. 2015 г."]){const th=node("th",label,dh);th.scope="col";}
     const db=dt.createTBody();for(const x of a.results){const row=db.insertRow();for(const value of [fmt(x.capitalRatio),fmt(x.depreciation),fmt(x.budget),fmt(x.gap/1e9)])row.insertCell().textContent=value;}
    }else node("p",investmentSensitivity.reason,sensitivityHost);
   }catch{investmentSensitivity={state:"unavailable",reason:"Проверка инвестиционных порогов не пройдена."};node("p",investmentSensitivity.reason,sensitivityHost);}
   let robustness={state:"unavailable",reason:"Нет сопоставимых отраслевых сценариев."};
   const robustHost=node("details","",result);robustHost.id="dev-plan-sector-robustness";node("summary","Устойчивость отраслевых сценариев",robustHost);
   try{
    robustness=C.developmentSectorRobustness(ioMatrix,sectorMix,DynamicPlan.calculate);
    if(robustness.state==="calculated"){
     const a=robustness;node("p",a.note,robustHost);node("p","Наиболее устойчивые варианты среди проверенных: "+a.variants.filter(x=>a.preferred.includes(x.id)).map(x=>x.title).join(", ")+". Преимущество над равномерной структурой в худшем случае: "+fmt(a.gainVsUniform)+" млрд руб. дополнительного конечного спроса.",robustHost);
     const w=node("div","",robustHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Структура спроса",...a.cases.map(x=>x.title+", %"),"Худший итог, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const x of a.variants){const r=body.insertRow();for(const val of [x.title+(a.preferred.includes(x.id)?" (выбрано по критерию)":""),...x.results.map(y=>fmt(y.terminalFraction*100)),fmt(x.worstTerminal)])r.insertCell().textContent=val;}
     const d=node("details","",robustHost);node("summary","Ограничивающие группы по стрессам",d);
     for(const x of a.variants)for(const y of x.results){node("p",x.title+" · "+a.cases.find(c=>c.id===y.id).title+": "+(y.bottlenecks.join(", ")||"Не выявлены среди мощностей")+(y.importLimited?"; импортный лимит":""),d);}
    }else node("p",robustness.reason,robustHost);
   }catch{robustness={state:"unavailable",reason:"Проверка устойчивости отраслевых сценариев не пройдена."};node("p",robustness.reason,robustHost);}
   let chainAllocation={state:"unavailable",reason:"Нет сопоставимого отраслевого расчёта."};
   const chainHost=node("details","",result);chainHost.id="dev-plan-chain-allocation";node("summary","Распределение спроса при нарушениях производственных цепочек",chainHost);
   try{
    chainAllocation=C.developmentChainAllocation(ioMatrix,sectorMix,ResourcePlan.solve);
    if(chainAllocation.state==="calculated"){
     const a=chainAllocation;node("p",a.note,chainHost);
     const w=node("div","",chainHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Условие","Равномерное сокращение, млрд руб.","Оптимизированный спрос, млрд руб.","Выигрыш, млрд руб.","Дополнительный спрос при частичном восстановлении импорта, млрд руб."]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const x of a.results){const row=body.insertRow();for(const value of [x.title,fmt(x.proportional),fmt(x.allocated),fmt(x.gain),x.relief?fmt(x.relief.gain):"—"])row.insertCell().textContent=value;}
     const diagnostics=node("details","",chainHost);diagnostics.id="dev-plan-chain-resource-diagnostics";node("summary","Какие ресурсы ограничивают сценарий",diagnostics);
     node("p","Исчерпание лимита означает близость к границе допустимого решения, а не обязательно причину дефицита. Двойственная оценка локальна для данной задачи; не является прогнозом или ценой ресурса.",diagnostics);
     if(!a.laborConstrained)node("p","Трудовые ресурсы не оценены: нет включённого трудового ограничения с коэффициентами.",diagnostics);
     for(const x of a.results){
      const d=node("details","",diagnostics);node("summary",x.title,d);
      const q=x.resourceDiagnostics,rows=[["Импорт (млрд руб.)",q.imports],...(q.labor?[["Труд (человеко-лет)",q.labor]]:[]),...q.capacity.map(z=>[z.name+" (млрд руб.)",z])];
      const dw=node("div","",d);dw.className="table-scroll";const dt=node("table","",dw),dh=dt.createTHead().insertRow();
      for(const label of ["Ресурс","Использовано","Лимит","Остаток","На границе"]){const th=node("th",label,dh);th.scope="col";}
      const db=dt.createTBody();for(const [name,z] of rows){const row=db.insertRow();for(const value of [name,fmt(z.used),fmt(z.cap),fmt(z.remaining),z.atLimit?"Да":"Нет"])row.insertCell().textContent=value;}
      if(q.labor&&x.relief)node("p","При частичном восстановлении импорта: "+fmt(x.relief.laborUsed)+" из "+fmt(q.labor.cap)+" дополнительных человеко-лет.",d);
     }
     const detail=node("details","",chainHost);node("summary","Отраслевые приоритеты и ограничения",detail);
     for(const x of a.results){const d=node("details","",detail);node("summary",x.title,d);const dw=node("div","",d);dw.className="table-scroll";const dt=node("table","",dw),dh=dt.createTHead().insertRow();
      for(const label of ["Группа","Цель","Распределено","Не удовлетворено","Выпуск","Предел выпуска","Предельная ценность ресурса"]){const th=node("th",label,dh);th.scope="col";}
      const db=dt.createTBody();for(const z of x.sectors){const row=db.insertRow();for(const value of [z.name,...[z.target,z.allocated,z.unmet,z.output,z.capacity,z.shadow].map(fmt)])row.insertCell().textContent=value;}
     }
    }else node("p",chainAllocation.reason,chainHost);
   }catch{chainAllocation={state:"unavailable",reason:"Проверка распределения ресурсов не пройдена."};node("p",chainAllocation.reason,chainHost);}
   let annualAllocation={state:"unavailable",jointFeasibility:"not_established"};
   const allocationHost=node("details","",chainHost);allocationHost.id="dev-plan-annual-allocation";node("summary","Распределение ресурсов по годам с защитой отраслей",allocationHost);
   try{
    annualAllocation=C.developmentAnnualAllocation(ioMatrix,sectorMix,ResourcePlan.solve);
    if(annualAllocation.state==="calculated"){
     const a=annualAllocation;node("p",a.note,allocationHost);
     const w=node("div","",allocationHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
     for(const label of ["Период","Целевой спрос","Пропорционально","Максимум без защиты","Максимум с защитой","Выигрыш с защитой"]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const p of a.periods){const row=body.insertRow();for(const value of [p.period,...[p.target,p.proportional,p.unrestricted,p.protected,p.protectedGain].map(fmt)])row.insertCell().textContent=value;}
     node("p","Все денежные значения — млрд руб. баланса 2021 г. Суммарный дополнительный спрос сверх пропорционального варианта с защитой: "+fmt(a.totals.protectedGain)+".",allocationHost);
     if(a.laborConstrained){
      const laborTable=node("details","",allocationHost);node("summary","Соблюдение трудового ограничения",laborTable);
      for(const p of a.periods)node("p","Период "+p.period+" · лимит "+fmt(p.laborLimit)+" · без защиты "+fmt(p.unrestrictedLabor)+" · с защитой "+fmt(p.protectedLabor)+" человеко-лет",laborTable);
     }
     for(const p of a.periods){const d=node("details","",allocationHost);node("summary","Период "+p.period+" — распределение по группам",d);node("p","Без защиты ниже пропорционального уровня: "+(p.groupsBelowProportional.join(", ")||"нет")+".",d);const w=node("div","",d);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Группа","Цель","Пропорционально","Без защиты","С защитой"]){const th=node("th",label,h);th.scope="col";}const body=t.createTBody();for(const x of p.sectors){const row=body.insertRow();for(const value of [x.name,...[x.target,x.proportional,x.unrestricted,x.protected].map(fmt)])row.insertCell().textContent=value;}}
    }else node("p",annualAllocation.reason,allocationHost);
   }catch{node("p","Проверка годового распределения не пройдена.",allocationHost);}
   const investmentHost=node("section","",result);investmentHost.id="dev-plan-investment-workbench";node("h3","Инвестиционное планирование",investmentHost);
   const substitutionHost=node("details","",result);substitutionHost.id="dev-plan-supply-substitution";node("summary","Нарушение поставок и условное импортозамещение",substitutionHost);
   if(sectorMix.state==="calculated"){
    node("p","Выберите группу спроса, отечественного поставщика и группу с нарушением мощностей. Стоимостной коэффициент и доля замещения — условные предпосылки, не технологические нормативы.",substitutionHost);
    const selects=["Группа конечного спроса","Отечественный поставщик","Группа с нарушением мощности"].map(label=>{const l=node("label",label+" ",substitutionHost),a=node("select","",l);a.setAttribute("aria-label",label);ioMatrix.names.forEach((name,i)=>{const o=node("option",name,a);o.value=i;});return a;});
    const defs=[["importCut","Снижение импортного лимита, %",50,0,100],["capacityCut","Снижение мощности, %",30,0,100],["share","Предельная доля замещения, %",50,0,100],["factor","Отечественный выпуск на единицу замещения",1,.1,10]];
    const inputs=defs.map(([key,label,value,min,max])=>{const l=node("label",label+" ",substitutionHost),a=node("input","",l);a.type="number";a.min=min;a.max=max;a.step="any";a.value=value;a.setAttribute("aria-label",label);return a;});
    const run=node("button","Рассчитать нарушение и замещение",substitutionHost);run.type="button";const output=node("div","",substitutionHost);output.setAttribute("aria-live","polite");
    const clear=()=>{output.replaceChildren();if(report){delete report.supplySubstitution;delete report.supplyNetwork;delete report.supplyCriticality;}};
    for(const a of [...selects,...inputs])a.addEventListener("input",clear);
    run.onclick=()=>{
     clear();if(inputs.some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте предпосылки.",output);return;}
     try{
      const p={consumer:Number(selects[0].value),supplier:Number(selects[1].value),disrupted:Number(selects[2].value),...Object.fromEntries(defs.map((d,i)=>[d[0],inputs[i].valueAsNumber]))},r=C.developmentSupplySubstitution(ioMatrix,sectorMix,ResourcePlan.solve,p);
      if(r.state!=="calculated"){node("p",r.reason,output);return;}
      if(report)report.supplySubstitution=r;
      node("p",r.note,output);node("p","Потеря спроса при нарушении: "+fmt(r.lost)+"; восстановление с замещением: "+fmt(r.gain)+" млрд руб.",output);
      const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Вариант","Реализованный спрос","Дефицит","Импорт после замещения","Замещено","Доп. отечественный выпуск"]){const th=node("th",label,h);th.scope="col";}
      const body=t.createTBody();for(const [label,x] of [["Без нарушения",r.base],["Нарушение",r.shock],["С замещением",r.recovery]]){const row=body.insertRow();for(const v of [label,...[x.realized,x.unmet,x.netImports,x.substituted,x.extraDomesticOutput].map(fmt)])row.insertCell().textContent=v;}
     }catch{node("p","Не удалось подтвердить расчёт замещения.",output);}
    };
    const network=node("button","Сравнить все группы поставщиков",substitutionHost);network.type="button";
    network.onclick=()=>{
     clear();if(inputs.some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте предпосылки.",output);return;}
     try{
      const p={consumer:Number(selects[0].value),disrupted:Number(selects[2].value),...Object.fromEntries(defs.map((d,i)=>[d[0],inputs[i].valueAsNumber]))},r=C.developmentSupplyNetwork(ioMatrix,sectorMix,ResourcePlan.solve,p);
      if(r.state!=="calculated"){node("p",r.reason,output);return;}
      if(report)report.supplyNetwork=r;
      node("p",r.note,output);
      const table=(title,labels,rows)=>{node("h4",title,output);const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of labels){const th=node("th",label,h);th.scope="col";}const b=t.createTBody();for(const a of rows){const row=b.insertRow();for(const x of a)row.insertCell().textContent=x;}};
      table("Критические группы",["Группа","Потеря спроса, млрд руб.","Наиболее сократившиеся группы"],r.outages.map(a=>[a.name,fmt(a.lost),a.largestReductions.map(x=>x.name).join("; ")||"—"]));
      table("Условные варианты замещения",["Группа","Восстановленный спрос","Замещено импорта","Прямой поток 2021, млн руб."],r.alternatives.map(a=>[a.name,fmt(a.gain),fmt(a.substituted),fmt(a.observedDirectFlow)]));
      table("Прямые закупки выбранной группы",["Поставщик","Поток, млн руб.","Доля закупок, %"],r.incoming.map(a=>[r.names[a.supplier],fmt(a.value),fmt(100*a.purchaseShare)]));
     }catch{node("p","Не удалось подтвердить сравнение поставщиков.",output);}
    };
    const restoreButton=node("button","Приоритеты восстановления отраслей",substitutionHost);restoreButton.type="button";
    restoreButton.onclick=()=>{
     clear();if(inputs.slice(0,2).some(a=>a.value===""||!a.validity.valid)||inputs[1].valueAsNumber===0){node("p","Укажите положительное снижение мощности и допустимый импортный лимит.",output);return;}
     try{
      const r=C.developmentSupplyCriticality(ioMatrix,sectorMix,ResourcePlan.solve,{cut:inputs[1].valueAsNumber,importCut:inputs[0].valueAsNumber});
      if(r.state!=="calculated"){node("p",r.reason,output);return;}
      if(report)report.supplyCriticality=r;
      node("p",r.note,output);
      node("p","При неизменном импортном лимите: до снижения мощностей "+fmt(r.base.total)+"; после общего снижения "+fmt(r.combined.total)+" млрд руб.",output);
      if(r.laborLimit!==null)node("p","Лимит труда: "+fmt(r.laborLimit)+" человеко-лет.",output);
      const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
      for(const label of ["Группа","Потеря при одиночном сбое, млрд руб.","Эффект восстановления, млрд руб.","Прямые потребители"]){const th=node("th",label,h);th.scope="col";}
      const body=t.createTBody(),byIndex=new Map(r.rows.map(x=>[x.index,x]));
      for(const i of r.restorationOrder){const a=byIndex.get(i),row=body.insertRow();for(const x of [a.name,fmt(a.isolatedLoss),fmt(a.restorationGain),a.directCustomers.map(c=>c.name+" ("+fmt(100*c.share)+"%)").join("; ")||"—"])row.insertCell().textContent=x;}
     }catch{node("p","Не удалось подтвердить расчёт восстановления.",output);}
    };
    batchHandlers.supply={read:()=>batchFields([selects[0],selects[2],...inputs]),run:()=>network.onclick()};
   }else node("p","Необходим отраслевой календарь.",substitutionHost);
   let jointInvestment={state:"unavailable",jointFeasibility:"not_established"};
   const jointHost=node("details","",investmentHost);jointHost.id="dev-plan-joint-investment";node("summary","Совместная оптимизация инвестиций и производства",jointHost);
   try{
    jointInvestment=C.developmentJointInvestment(ioMatrix,sectorMix,ResourcePlan.solve);
    if(jointInvestment.state==="calculated"){
     const a=jointInvestment;node("p",a.note,jointHost);node("p","Суммарный спрос: "+fmt(a.total)+"; исходный вариант: "+fmt(a.baseline)+"; вложения: "+fmt(a.investment)+" млрд руб. баланса 2021 г.",jointHost);
     const w=node("div","",jointHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Период","Целевой спрос","Реализованный спрос","Вложения","Импорт"]){const th=node("th",label,h);th.scope="col";}
     const body=t.createTBody();for(const p of a.periods){const row=body.insertRow();for(const value of [p.period,...[p.target,p.realized,p.investment,p.imports].map(fmt)])row.insertCell().textContent=value;
      const d=node("details","",jointHost);node("summary","Период "+p.period+" — инвестиции по группам",d);const w=node("div","",d);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Группа","Спрос","Выпуск","Мощность","Вложения"]){const th=node("th",label,h);th.scope="col";}const body=t.createTBody();for(const g of p.sectors){const row=body.insertRow();for(const value of [g.name,...[g.realized,g.output,g.capacity,g.investment].map(fmt)])row.insertCell().textContent=value;}
     }
    }else node("p",jointInvestment.reason,jointHost);
   }catch{node("p","Проверка совместного оптимума не пройдена.",jointHost);}
   const efficiencyHost=node("details","",investmentHost);efficiencyHost.id="dev-plan-investment-efficiency";node("summary","Минимальные вложения при сохранении цели",efficiencyHost);
   if(jointInvestment.state==="calculated"){
    node("p","Второй этап сохраняет максимум совокупного дополнительного спроса в пределах численного допуска и минимизирует сумму инвестиций. Для крупных задач ограничен размер расчёта.",efficiencyHost);
    const run=node("button","Минимизировать инвестиции",efficiencyHost);run.type="button";const output=node("div","",efficiencyHost);output.setAttribute("aria-live","polite");
    run.onclick=()=>{
     output.replaceChildren();if(report)delete report.investmentEfficiency;investmentHost.dispatchEvent(new Event("investment-calendar-change"));
     try{
      const p=C.developmentJointInvestment(ioMatrix,sectorMix,ResourcePlan.solve,null,true);
      if(p.state!=="calculated"){node("p",p.reason,output);return;}
      if(report)report.investmentEfficiency=p;
      const e=p.efficiency;node("p",e.note,output);node("p","Первый оптимум: "+fmt(e.initialInvestment)+"; минимум: "+fmt(e.minimumInvestment)+"; экономия: "+fmt(e.savings)+" млрд руб. Нижняя оценка: "+fmt(e.lowerBound)+".",output);
      const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Период","Спрос первого оптимума","Спрос при минимуме затрат","Вложения до","Вложения после"]){const th=node("th",label,h);th.scope="col";}
      const body=t.createTBody();for(const a of p.periods){const b=jointInvestment.periods[a.period-1],r=body.insertRow();for(const v of [a.period,...[b.realized,a.realized,b.investment,a.investment].map(fmt)])r.insertCell().textContent=v;}
     }catch{node("p","Не удалось подтвердить минимальные вложения.",output);}
    };
   }else node("p","Необходим подтверждённый совместный расчёт.",efficiencyHost);
   const frontierHost=node("details","",investmentHost);frontierHost.id="dev-plan-investment-frontier";node("summary","Сравнение планов при разных инвестиционных лимитах",frontierHost);
   if(jointInvestment.state==="calculated"){
    node("p","Задайте два порога: долю общего дополнительного спроса и минимальную долю спроса каждой группы за горизонт. Сравниваются варианты с одинаковой исходной целью.",frontierHost);
    const inputs=[["Суммарный спрос, %",80],["Минимальная обеспеченность группы, %",50]].map(([label,value])=>{const l=node("label",label+" ",frontierHost),a=node("input","",l);a.type="number";a.min=0;a.max=100;a.step="any";a.value=value;a.setAttribute("aria-label",label);return a;});
    const run=node("button","Сравнить инвестиционные лимиты",frontierHost);run.type="button";const output=node("div","",frontierHost);output.setAttribute("aria-live","polite");
    const clearFrontier=()=>{output.replaceChildren();if(report)delete report.investmentFrontier;};
    for(const a of inputs)a.addEventListener("input",clearFrontier);
    run.onclick=()=>{
     clearFrontier();if(inputs.some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте пороги.",output);return;}
     try{
      const f=C.developmentInvestmentFrontier(ioMatrix,sectorMix,ResourcePlan.solve,DynamicPlan.calculate,{volume:inputs[0].valueAsNumber,minimum:inputs[1].valueAsNumber});
      if(f.state!=="calculated"){node("p",f.reason,output);return;}
      if(report)report.investmentFrontier=f;
      node("p",f.note,output);node("p",f.selected?"Наименьший проверенный лимит: "+fmt(f.selected.budget)+" млрд руб. в год.":"Среди проверенных вариантов оба порога не достигнуты.",output);
      const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Лимит в год","Цель оптимизации","Суммарный спрос, %","Минимальная доля, %","Вложения за горизонт","Оба порога"]){const th=node("th",label,h);th.scope="col";}
      const body=t.createTBody();for(const a of f.rows)for(const x of [a.volume,a.minimum]){const r=body.insertRow();for(const v of [fmt(a.budget),x.mode==="volume"?"Объём":"Минимальная обеспеченность",fmt(100*x.coverage),fmt(100*x.minimum),fmt(x.investment),x.meets?"Да":"Нет"])r.insertCell().textContent=v;}
     }catch{node("p","Не удалось подтвердить сопоставимость вариантов.",output);}
    };
   }else node("p","Необходим исходный совместный расчёт.",frontierHost);
   const financeHost=node("details","",investmentHost);financeHost.id="dev-plan-investment-finance";node("summary","Бюджетное и кредитное финансирование инвестиций",financeHost);
   if(jointInvestment.state==="calculated"){
    node("p","Все суммы задаются в млрд руб. оценки 2021 г. Это условные лимиты, а не фактические данные бюджета или банков. Нулевые значения по умолчанию не предполагают наличие финансирования.",financeHost);
    const source=node("select","",financeHost);source.setAttribute("aria-label","Инвестиционный календарь");
    for(const [value,label] of [["jointInvestment","Максимум объёма"],["investmentEfficiency","Минимум вложений (если рассчитан)"],["investmentPriorities","Отраслевые приоритеты (если рассчитаны)"]]){const o=node("option",label,source);o.value=value;}
    const defs=[["own","Собственные средства в год",0,1e7],["public","Бюджетная поддержка в год",0,1e7],["credit","Новые кредиты в год",0,1e7],["service","Отдельный денежный поток на обслуживание долга в год",0,1e7],["rate","Реальная ставка, %",0,100],["term","Срок погашения, лет",5,15]];
    const inputs=defs.map(([key,label,value,max])=>{const l=node("label",label+" ",financeHost),a=node("input","",l);a.type="number";a.min=key==="term"?1:0;a.max=max;a.step=key==="term"?"1":"any";a.value=value;a.setAttribute("aria-label",label);return a;});
    const run=node("button","Проверить финансирование",financeHost);run.type="button";const output=node("div","",financeHost);output.setAttribute("aria-live","polite");
    const clearFinance=()=>{output.replaceChildren();if(report){delete report.investmentFinance;delete report.financeConstrainedPlan;}};
    source.addEventListener("change",clearFinance);for(const a of inputs)a.addEventListener("input",clearFinance);
    investmentHost.addEventListener("investment-calendar-change",clearFinance);
    const optimize=node("button","Построить план с финансовыми ограничениями",financeHost);optimize.type="button";
    optimize.onclick=()=>{
     clearFinance();if(inputs.some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте финансовые предпосылки.",output);return;}
     try{
      const p=C.developmentJointInvestment(ioMatrix,sectorMix,ResourcePlan.solve,null,false,Object.fromEntries(defs.map((d,i)=>[d[0],inputs[i].valueAsNumber])));
      if(p.state!=="calculated"){node("p",p.reason,output);return;}
      if(p.total>jointInvestment.total+1e-6*Math.max(1,jointInvestment.total))throw Error("Несогласованное сравнение.");
      if(report)report.financeConstrainedPlan=p;
      node("p",p.note,output);node("p","Дополнительный спрос: "+fmt(p.total)+" против "+fmt(jointInvestment.total)+" без финансовых ограничений; вложения: "+fmt(p.investment)+" млрд руб.",output);
      const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Период","Вложения","Спрос","Собственные средства","Бюджет","Кредит","Обслуживание долга"]){const th=node("th",label,h);th.scope="col";}
      const body=t.createTBody();for(const a of p.financial.rows){const r=body.insertRow();for(const v of [a.period+(a.afterHorizon?" (после плана)":""),fmt(a.investment),a.afterHorizon?"—":fmt(p.periods[a.period-1].realized),...[a.own,a.publicFunding,a.credit,a.service].map(fmt)])r.insertCell().textContent=v;}
     }catch{node("p","Не удалось подтвердить согласованный финансово-производственный оптимум.",output);}
    };
    run.onclick=()=>{
     clearFinance();if(inputs.some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте финансовые предпосылки.",output);return;}
     const selected=source.value==="jointInvestment"?jointInvestment:report?.[source.value];
     if(selected?.state!=="calculated"){node("p","Сначала рассчитайте выбранный календарь.",output);return;}
     try{
      const f=C.developmentInvestmentFinance(selected,Object.fromEntries(defs.map((d,i)=>[d[0],inputs[i].valueAsNumber])));
      if(f.state!=="calculated"){node("p",f.reason,output);return;}
      if(report)report.investmentFinance={...f,calendar:source.value};
      node("p",f.note,output);node("p",(f.within?"Условные лимиты соблюдены.":"Выявлены финансовые разрывы.")+" Непокрытые вложения: "+fmt(f.totals.unfunded)+"; разрыв обслуживания: "+fmt(f.totals.serviceGap)+"; проценты: "+fmt(f.totals.interest)+" млрд руб.",output);
      const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Период","Вложения","Собственные средства","Бюджет","Кредит","Разрыв вложений","Проценты","Погашение","Остаток долга","Разрыв обслуживания"]){const th=node("th",label,h);th.scope="col";}
      const body=t.createTBody();for(const a of f.rows){const r=body.insertRow();for(const v of [a.period+(a.afterHorizon?" (после плана)":""),...[a.investment,a.own,a.publicFunding,a.credit,a.unfunded,a.interest,a.principal,a.closing,a.serviceGap].map(fmt)])r.insertCell().textContent=v;}
     }catch{node("p","Не удалось согласовать финансовый календарь.",output);}
    };
    batchHandlers.finance={read:()=>batchFields(inputs),run:()=>optimize.onclick()};
   }else node("p","Необходим рассчитанный инвестиционный календарь.",financeHost);
   const priorityHost=node("details","",investmentHost);priorityHost.id="dev-plan-investment-priorities";node("summary","Отраслевые приоритеты и целевые минимумы",priorityHost);
   node("p","Настройте условные веса групп (0–10) и минимумы в процентах от их суммарного дополнительного спроса. Начальные веса равны 1, минимумы 50% — демонстрационные, а не социальные нормативы.",priorityHost);
   if(jointInvestment.state==="calculated"){
    const select=node("select","",priorityHost);select.setAttribute("aria-label","Критерий оптимизации");
    for(const [value,label] of [["minimum","Максимальная общая обеспеченность минимумов"],["priority","Максимум приоритетного спроса"],["balanced","Смешанный критерий"]]){const o=node("option",label,select);o.value=value;}
    const w=node("div","",priorityHost);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Группа продукции","Вес","Целевой минимум, %"]){const th=node("th",label,h);th.scope="col";}
    const body=t.createTBody(),inputs=ioMatrix.names.map(name=>{const r=body.insertRow();r.insertCell().textContent=name;return [ [1,10,"Вес"],[50,100,"Минимум"] ].map(([value,max,label])=>{const a=node("input","",r.insertCell());a.type="number";a.min=0;a.max=max;a.step="any";a.value=value;a.setAttribute("aria-label",label+": "+name);return a;});});
    const costLabel=node("label","",priorityHost),costToggle=node("input","",costLabel);costToggle.type="checkbox";node("span"," Минимизировать вложения при сохранении выбранной цели",costLabel);
    const run=node("button","Рассчитать приоритетный вариант",priorityHost);run.type="button";const output=node("div","",priorityHost);output.setAttribute("aria-live","polite");
    const clearPolicy=()=>{output.replaceChildren();if(report)delete report.investmentPriorities;investmentHost.dispatchEvent(new Event("investment-calendar-change"));};
    select.addEventListener("change",clearPolicy);costToggle.addEventListener("change",clearPolicy);for(const a of inputs.flat())a.addEventListener("input",clearPolicy);
    run.onclick=()=>{
     clearPolicy();if(inputs.flat().some(a=>a.value===""||!a.validity.valid)){node("p","Проверьте веса и минимумы.",output);return;}
     try{
      const p=C.developmentJointInvestment(ioMatrix,sectorMix,ResourcePlan.solve,{mode:select.value,weights:inputs.map(a=>a[0].valueAsNumber),minima:inputs.map(a=>a[1].valueAsNumber)},costToggle.checked);
      if(p.state!=="calculated"){node("p",p.reason,output);return;}
      if(report)report.investmentPriorities=p;
      node("p",p.note,output);if(p.efficiency){node("p",p.efficiency.note,output);node("p","Экономия вложений: "+fmt(p.efficiency.savings)+" млрд руб.",output);}node("p","Спрос: "+fmt(p.total)+" млрд руб.; максимум объёма без приоритетов: "+fmt(jointInvestment.total)+"; вложения: "+fmt(p.investment)+"; выполнение минимумов: "+(p.minimumAttainment===null?"не задано":fmt(100*p.minimumAttainment)+"%")+".",output);
      const w=node("div","",output);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();for(const label of ["Группа","Цель","Реализовано","Минимум","Недостаток до минимума"]){const th=node("th",label,h);th.scope="col";}const body=t.createTBody();for(const a of p.sectors){const r=body.insertRow();for(const v of [a.name,...[a.target,a.realized,a.requestedMinimum,a.minimumShortfall].map(fmt)])r.insertCell().textContent=v;}
     }catch{node("p","Не удалось подтвердить оптимум. Проверьте параметры.",output);}
    };
   }else node("p","Сначала необходим подтверждённый расчёт совместного инвестиционного календаря.",priorityHost);
   let decisions={state:"unavailable",reason:"Нет согласованного реестра проверок."};
   const decisionHost=node("section","",result);decisionHost.id="dev-plan-decisions";result.prepend(decisionHost);node("h3","Сопоставление вариантов плановых решений",decisionHost);
   try{
    decisions=C.developmentDecisions(plan,review,alternatives,resources,regionalFiscal);
    node("p",decisions.note,decisionHost);
    node("p",decisions.preferred.length?"Максимальный темп среди сопоставимых условных альтернатив: "+fmt(decisions.bestGrowth)+"%/год.":"Вариант, прошедший все пять сопоставимых проверок, не установлен.",decisionHost);
    const wrap=node("div","",decisionHost);wrap.className="table-scroll";const t=node("table","",wrap),h=t.createTHead().insertRow();
    for(const label of ["Вариант","Темп, %/год",...decisions.rows[0].checks.map(x=>x.title)]){const th=node("th",label,h);th.scope="col";}
    const body=t.createTBody(),labels={within:"Условно проходит",constraint:"Ограничение",unknown:"Не установлено"};
    for(const x of decisions.rows){const r=body.insertRow();for(const val of [x.title+(decisions.preferred.includes(x.id)?" (выбрано по критерию)":""),fmt(x.growth),...x.checks.map(c=>labels[c.state])])r.insertCell().textContent=val;}
    const tradeoff=node("details","",decisionHost);tradeoff.id="dev-plan-alternative-frontier";tradeoff.open=true;node("summary","Сопоставимые варианты: рост и бюджетные предпосылки",tradeoff);
    node("p","Отобраны недоминируемые варианты из одной группы пяти условных проверок: больший темп реального ВВП и меньший предполагаемый рост номинальных доходов. Это не оценка реального финансирования.",tradeoff);
    if(!decisions.frontier.rows.length)node("p","Нет вариантов с подтверждённым прохождением всех пяти отдельных проверок.",tradeoff);
    for(const x of decisions.frontier.rows)node("p","Рост ВВП "+fmt(x.growth)+"%/год · условный рост доходов бюджета "+fmt(x.revenueGrowth)+"%/год",tradeoff);
    if(decisions.frontier.dominated.length)node("p","Вариантов с невыгодным сочетанием этих двух критериев: "+decisions.frontier.dominated.length+".",tradeoff);
    const aiAnchor=node("span","",decisionHost);aiAnchor.id="dev-plan-decision";const decisionAI=EconomicModelEvidence.attach(aiAnchor,()=>report?C.developmentDecisionEvidence(report):null,status);decisionAI.textContent="Проанализировать варианты с ИИ";
    const recheckHost=node("details","",decisionHost);recheckHost.id="dev-plan-decision-recheck";node("summary","Повторный расчёт альтернатив",recheckHost);
    const recheckButton=node("button","Повторно рассчитать альтернативы",recheckHost);recheckButton.type="button";recheckButton.id="dev-plan-decision-recheck-run";
    recheckButton.disabled=!decisions.rows.some(x=>x.id!=="requested"&&x.checks.some(c=>c.id==="macro"&&c.state==="within"));
    const recheckOut=node("div","",recheckHost);recheckOut.id="dev-plan-decision-recheck-result";recheckOut.setAttribute("aria-live","polite");
    recheckButton.onclick=()=>{if(token!==serial||!report||report.decisions!==decisions)return;recheckHost.open=true;recheckOut.replaceChildren();
     try{const a=C.developmentDecisionRecheck(report,ioMatrix,ReproductionPlan.calculate,typeof DynamicPlan==="undefined"?null:DynamicPlan.calculate);
      report.decisionRecheck=a;node("p",a.note,recheckOut);
      const w=node("div","",recheckOut);w.className="table-scroll";const t=node("table","",w),h=t.createTHead().insertRow();
      for(const label of ["Вариант","Рост, %","ВВП, млрд долл. 2015 г.","Инвестиционный разрыв, млрд долл.","Минимальная доля отраслевого спроса, %","Повторная проверка"]){const th=node("th",label,h);th.scope="col";}
      const body=t.createTBody();for(const x of a.rows){const r=body.insertRow();for(const val of [x.title,fmt(x.growth),fmt(x.macro.gdp/1e9),fmt(x.macro.gap/1e9),x.io?fmt(x.io.minimumFraction*100):"Не проверялось",x.reproduced?"Пройдена":"Есть расхождение"])r.insertCell().textContent=val;}
      if(!a.rows.length)node("p","Нет подходящих альтернатив.",recheckOut);
     }catch{node("p","Повторный расчёт недоступен: проверьте исходные данные.",recheckOut);}
    };
    const d=node("details","",decisionHost);node("summary","Предпосылки каждого варианта",d);
    for(const x of decisions.rows){node("h4",x.title,d);for(const q of x.conditions)node("p",q,d);}
   }catch{decisions={state:"unavailable",reason:"Проверка реестра не пройдена."};node("p",decisions.reason,decisionHost);}
   report={schema:C.developmentSchema,kind:"historical_calibrated_development_scenarios",fingerprint:m.data_fingerprint,source:{name:"compare.json",sha256:entry.sha256},request,...plan,sector,capacity,regional,fiscal,bankEvidence,enterprises,review,alternatives,resources,regionalFiscal,investmentPolicy,sectorMix,demandLink,resourceCalendar,calibration,horizonValidation,horizonTournament,adaptiveForecast,forecastHealth,investmentSensitivity,robustness,enterpriseHistory,chainAllocation,annualAllocation,jointInvestment,enterpriseFinance,decisions};currentManifest=m;
   const bridgeHost=node("details","",result);bridgeHost.id="dev-plan-agent-bridge";node("summary","Исследовательские задачи для текущего сценария",bridgeHost);
   const bridgeStatus=node("p","Подготовка списка недостающих данных…",bridgeHost);
   try{
    let agentEntry=null,publication=null;
    try{agentEntry=await Provenance.get(m,"economic-ai-agents.json",root);}catch{}
    if(token!==serial)return;
    if(!isPinned)try{publication=await load("development-public-scenarios.json");}catch{}
    if(token!==serial)return;
    const bridge=C.developmentAgentBridge(report,m,agentEntry,publication);report.agentBridge=bridge;
    bridgeStatus.textContent="Задач: "+bridge.counts.tasks+"; с найденными материалами: "+bridge.counts.withHints+". "+(bridge.agentSource?"Состояние агентов сверено.":"Состояние агентов не подтверждено.");
    node("p",bridge.note,bridgeHost);
    const owners={planning:"Планирование",coverage:"Охват данных",discovery:"Поиск",quality:"Качество"};
    const states={ok:"Доступен",attention:"Требует проверки",waiting:"Ожидает",unknown:"Не подтверждено"};
    const queues={ready_for_review:"Готово к проверке",blocked:"Есть зависимости",needs_data:"Нужны данные",unknown:"Не подтверждено"};
    const searches={evidence_found:"Есть материалы",not_configured:"Нет поискового маршрута",inputs_unavailable:"Каталоги недоступны",no_match:"Нет совпадений",not_available:"Нет сверенной подборки"};
    for(const a of bridge.rows){
     const d=node("details","",bridgeHost);node("summary",a.title+" — "+(a.state==="constraint"?"Ограничение":"Не установлено"),d);
     node("p",owners[a.owner]+" · "+states[a.agentState]+" · "+queues[a.queueState]+". "+searches[a.searchState]+".",d);
     if(a.blockers.length)node("p","Зависимости: "+a.blockers.join(", "),d);
     for(const x of a.inputs)node("p",x.name+" — "+({used_in_report:"использовано",registered:"зарегистрировано, не подтверждено в расчёте",missing:"отсутствует"})[x.state],d);
     for(const h of a.hints){const p=node("p","",d);const link=node("a",h.title,p);link.href=h.url;link.rel="noopener noreferrer";link.target="_blank";node("small"," · "+(h.kind==="document_candidate"?"Документ-кандидат":"Справочное наблюдение")+"; не допущено в модель.",p);}
     const open=node("button","Перейти к расчёту",d);open.type="button";open.onclick=()=>{const el=document.getElementById(a.section);if(el){for(let p=el;p;p=p.parentElement)if(p.tagName==="DETAILS")p.open=true;el.scrollIntoView({block:"start"});}};
    }
   }catch{if(token!==serial)return;bridgeStatus.textContent="Не удалось согласовать исследовательские задачи с архивом.";}
   const admissionHost=node("details","",result);admissionHost.id="dev-plan-admission";node("summary","Экспериментальный допуск новых макроэкономических данных",admissionHost);
   try{
    let candidate=null;try{candidate=await Provenance.get(m,"economic-ai-discovery.json",root);}catch{}
    if(token!==serial)return;
    const a=C.developmentAdmission(entry,candidate,m,plan,ReproductionPlan.baselines,ReproductionPlan.calculate);report.admission=a;
    node("p",a.note,admissionHost);node("p","Допущено новых наблюдений в эксперимент: "+a.admittedObservations+". Исходный расчёт сохранён.",admissionHost);
    const states={no_candidate:"Нет кандидата",source_unavailable:"Источник недоступен",metadata_mismatch:"Несовместимые метаданные",invalid_values:"Некорректные значения",conflict:"Расхождение с архивом",insufficient_overlap:"Мало совпадений",already_registered:"Уже в архиве",experimental_extension:"Допущено в эксперимент"};
    for(const r of a.rows)node("p",r.code+" — "+states[r.state]+"; совпадающих лет: "+r.overlap+"; добавлены: "+(r.added.join(", ")||"—")+"; конфликт: "+(r.conflicts.join(", ")||"—"),admissionHost);
    if(a.experiment)node("p","Экспериментальная база "+a.experiment.baseYear+" г.; конечный ВВП "+fmt(a.experiment.summary.gdp/1e9)+" млрд долл. 2015 г. против "+fmt(a.experiment.originalSummary.gdp/1e9)+" в исходном сценарии.",admissionHost);
   }catch{if(token!==serial)return;report.admission={state:"unavailable",adopted:false};node("p","Не удалось подтвердить допуск.",admissionHost);}
   download.disabled=false;ai.disabled=false;watchSave.disabled=isPinned;
   const routerHost=node("section","");routerHost.id="dev-plan-tool-router";result.prepend(routerHost);node("h3","Подбор расчётных инструментов по вопросу",routerHost);
   node("p","Введите вопрос о прогнозе, финансировании, поставках или регионах. Будут подобраны подходящие модели и доступны проверенные результаты текущего сценария.",routerHost);
   const rq=node("input","",routerHost);rq.type="text";rq.maxLength=300;rq.placeholder="Например: оценить инвестиции и кредиты";rq.setAttribute("aria-label","Вопрос для подбора инструментов");
   const routeBtn=node("button","Подобрать инструменты",routerHost);routeBtn.type="button";const routed=node("div","",routerHost);routed.setAttribute("aria-live","polite");
   const renderRoute=()=>{
    routed.replaceChildren();
    try{
     const r=C.developmentToolRoute(rq.value,report);node("p",r.note,routed);
     if(r.state==="unmatched"){node("p","Не найдена поддерживаемая тема. Уточните вопрос о прогнозе, инвестициях, финансировании, поставках, регионах, банках или предприятиях.",routed);return;}
     const approved=[];
     for(const a of r.tools){
      const item=node("div","",routed);node("h4",a.title,item);node("p",a.description,item);node("p",a.limit,item);
      const link=node("button","Открыть модуль",item);link.type="button";link.onclick=()=>{const el=document.getElementById(a.section);if(!el)return;for(let p=el;p;p=p.parentElement)if(p.tagName==="DETAILS")p.open=true;el.scrollIntoView({block:"start"});};
      if(Object.hasOwn(batchHandlers,a.id)&&a.state!=="unavailable"){
       try{
        const fields=batchHandlers[a.id].read(),label=node("label","",item),check=node("input","",label);check.type="checkbox";check.setAttribute("aria-label","Подтвердить параметры: "+a.title);
        label.append(document.createTextNode(" Выполнить с указанными ниже параметрами"));
        node("p",fields.map(x=>x.label+": "+x.value).join("; "),item);
        approved.push({id:a.id,check,signature:JSON.stringify(fields)});
       }catch{node("p","Для запуска заполните параметры в модуле.",item);}
      }
     }
     if(r.omitted)node("p","Дополнительных совпадений: "+r.omitted+". Уточните вопрос для их отдельной проверки.",routed);
     const batch=node("button","Выполнить выбранные задачи",routed);batch.type="button";
     const batchOut=node("div","",routed);batchOut.setAttribute("aria-live","polite");
     batch.onclick=()=>{
      batchOut.replaceChildren();delete report.taskBatch;
      document.dispatchEvent(new CustomEvent("economic-model-invalidate",{detail:{kind:"development-tool-route"}}));
      try{
       const selected=approved.filter(x=>x.check.checked);
       if(selected.some(x=>JSON.stringify(batchHandlers[x.id].read())!==x.signature))throw Error("Параметры изменились. Подберите инструменты заново.");
       const b=C.developmentTaskBatch(rq.value,report,selected.map(x=>x.id),batchHandlers);report.taskBatch=b;
       node("p",b.note,batchOut);node("p","Выполнено: "+b.completed+"; использовано готовых результатов: "+b.reused+" из "+b.steps.length+".",batchOut);
       const labels={completed:"Выполнено",reused:"Готовый результат",requires_input:"Нужны параметры",unavailable:"Недоступно",failed:"Не подтверждено"};
       for(const step of b.steps)node("p",step.title+" — "+labels[step.state]+". "+step.description,batchOut);
      }catch(e){node("p",e.message,batchOut);}
     };
     const ask=node("button","Передать результаты ИИ",routed);ask.type="button";ask.onclick=()=>{
      try{const current=C.developmentToolRoute(rq.value,report);if(!current.packet)throw Error("Нет подобранных инструментов.");if(document.dispatchEvent(new CustomEvent("economic-model-evidence",{detail:current.packet,cancelable:true})))throw Error("Панель ИИ недоступна.");}catch(e){node("p",e.message,routed);}
     };
    }catch(e){node("p",e.message,routed);}
   };
   const invalidateRoute=()=>{routed.replaceChildren();if(report)delete report.taskBatch;document.dispatchEvent(new CustomEvent("economic-model-invalidate",{detail:{kind:"development-tool-route"}}));};
   rq.oninput=invalidateRoute;routeBtn.onclick=()=>{invalidateRoute();renderRoute();};
   // The result element persists; replace the previous listener rather than accumulating handlers.
   result.oninput=e=>{if(!routerHost.contains(e.target))invalidateRoute();};
   result.onchange=e=>{if(!routerHost.contains(e.target))invalidateRoute();};
   result.onclick=e=>{if(!routerHost.contains(e.target)&&e.target.closest?.("button"))invalidateRoute();};rq.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();invalidateRoute();renderRoute();}});
   if(watch&&!isPinned&&watch.endYear===plan.base.year+plan.years&&watch.target===request.target){try{const next=C.developmentRevisionAppend(watch,C.developmentRevisionSnapshot(report,m));if(next!==watch&&persist(next))watchStatus.textContent="Сценарий пересчитан; новая версия сохранена.";else if(next===watch)watchStatus.textContent="Расчёт повторён; существенных изменений нет.";}catch{watchStatus.textContent="Расчёт выполнен, но новая версия истории не сохранена.";}}
   status.textContent="Готово: "+plan.variants.length+" макросценария. "+(sector.state==="calculated"?"Отраслевой стресс-тест рассчитан.":"Отраслевой стресс-тест недоступен.")+" Облачный ИИ не требуется.";
  }catch(err){if(token===serial)status.textContent=err?.message||"Расчёт недоступен.";}
  finally{button.disabled=false;}
 };
 download.onclick=()=>{if(!report)return;const u=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=u;a.download="russia-development-scenarios.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000);};
 const route=new URL(location.href).searchParams.getAll("dev-plan");
 if(route.length===1){try{EconomicAIScenario.developmentRequest(route[0]);q.value=route[0];setTimeout(()=>{if(q.value===route[0]&&!button.disabled)form.requestSubmit();},0);}catch{status.textContent="Запрос из чата не поддерживается. Уточните горизонт.";} }
 else if(!route.length&&watch&&!isPinned){
  const saved=watch,command=C.developmentRevisionCommand(saved),token=serial;
  q.value=command;watchStatus.textContent="Проверка обновлений исходных данных…";
  (async()=>{try{
   const m=await Provenance.validateManifest(await load("data-manifest.json"));
   if(serial!==token||watch!==saved||q.value!==command||button.disabled)return;
   const last=saved.versions.at(-1),inputs=C.developmentRevisionInputs(m),change=C.developmentRevisionChanges(last,inputs);
   const retry=revisionNeedsRetry(last,inputs);
   if(change.files.length||change.closedYear||change.model||retry||C.developmentResearchRevisionNeedsRefresh(last.research,m)){watchStatus.textContent="Обнаружено обновление или неполный предыдущий расчёт. Повторный расчёт до "+saved.endYear+" года…";form.requestSubmit();}
   else watchStatus.textContent="Исходные наборы не изменились. Сохранённая история актуальна; новый расчёт можно запустить вручную.";
  }catch{if(serial===token&&watch===saved)watchStatus.textContent="Не удалось проверить обновление. История сохранена.";}})();
 }
 function revisionNeedsRetry(last,inputs){return Object.entries(inputs.hashes).some(([name,sha])=>sha!==null&&!last.verified.includes(name));}

});
