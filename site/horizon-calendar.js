/* Conditional comparison of investment envelopes. No automatic policy selection. */
const HorizonCalendar=(()=>{
 const sum=a=>a.reduce((s,v)=>s+v,0);
 const cap=100000;
 function envelopes(p){
  const T=p.years,L=p.lag,original=p.budgets;
  if(!Number.isInteger(T)||T<1||T>15||!Number.isInteger(L)||L<1||L>3||!Array.isArray(original)||original.length!==T||original.some(x=>!Number.isFinite(x)||x<0||x>cap))throw Error('Некорректный календарь');
  // Keep the entire budget, including years too late for commissioning.
  // Only redistribute among productive periods; freeze the late tail.
  const S=Math.max(0,T-L),total=sum(original.slice(0,S)),tail=original.slice(S);
  function distribute(order){
   const b=Array(S).fill(0);let left=total;
   for(const i of order){b[i]=Math.min(cap,Math.max(0,left));left-=b[i]}
   return b.concat(tail);
  }
  const seq=Array.from({length:S},(_,i)=>i);
  return [
   {id:'original',title:'Исходный календарь',budgets:original.slice()},
   {id:'even',title:'Равномерное распределение',budgets:Array(S).fill(S?total/S:0).concat(tail)},
   {id:'early',title:'Ускоренные инвестиции',budgets:distribute(seq)},
   {id:'late',title:'Отложенные инвестиции',budgets:distribute(seq.slice().reverse())}
  ];
 }
 function compare(m,p,solve,calculate){
  const variants=envelopes(p),total=sum(p.budgets),rows=[];
  for(const v of variants){
   if(Math.abs(sum(v.budgets)-total)>1e-8*Math.max(1,total))throw Error('Несопоставимые бюджеты');
   try{
    const r=calculate(m,{...p,budgets:v.budgets},solve);
    if(!Number.isFinite(r.beta)||r.beta<0||r.beta>1||!Number.isFinite(r.gap)||r.gap>1e-6||!Number.isFinite(r.upper)||!Array.isArray(r.rows)||r.rows.length!==p.years)throw Error('Непроверенный результат');
    rows.push({...v,state:'calculated',beta:r.beta,upper:r.upper,gap:r.gap,spent:sum(r.rows.map(x=>x.investment)),calendar:r.rows.map(x=>({period:x.period,budget:x.budget,investment:x.investment,commissioned:x.commissioned,target:x.target,actual:x.actual}))});
   }catch{rows.push({...v,state:'unavailable',beta:null,upper:null,gap:null,spent:null,calendar:[]})}
  }
  const baseline=rows[0].beta;
  return {scope:'conditional_equal_envelope_comparison',total,eligiblePeriods:Math.max(0,p.years-p.lag),rows:rows.map(r=>({...r,deltaPP:baseline===null||r.beta===null?null:100*(r.beta-baseline)})),automaticSelection:false};
 }
 return {envelopes,compare};
})();
if(typeof module!=='undefined')module.exports=HorizonCalendar;
