/* Conditional comparison of investment envelopes. No automatic policy selection. */
const HorizonCalendar=(()=>{
 const sum=a=>a.reduce((s,v)=>s+v,0);
 const cap=100000;
 function envelopes(p){
  const T=p.years,L=p.lag,original=p.budgets;
  if(!Number.isInteger(T)||T<1||T>15||!Number.isInteger(L)||L<1||L>3||!Array.isArray(original)||original.length!==T||Array.from(original).some(x=>!Number.isFinite(x)||x<0||x>cap))throw Error('Некорректный календарь');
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
  const variants=envelopes(p),total=sum(p.budgets),rows=[],S=Math.max(0,p.years-p.lag),productive=sum(p.budgets.slice(0,S));
  if(p.totalBudget!==undefined&&(!Number.isFinite(p.totalBudget)||p.totalBudget<0||p.totalBudget>cap*p.years))throw Error('Некорректный общий инвестиционный лимит');
  const investmentLimit=Math.min(productive,p.totalBudget??productive),lateBudget=sum(p.budgets.slice(S)),excludedByTotalCap=productive-investmentLimit;
  variants.push({id:'optimized',title:'Оптимальное распределение в модели',budgets:Array(S).fill(cap).concat(p.budgets.slice(S)),totalBudget:investmentLimit});
  for(const v of variants){
   if(v.id!=='optimized'&&Math.abs(sum(v.budgets)-total)>1e-8*Math.max(1,total))throw Error('Несопоставимые бюджеты');
   try{
    const r=calculate(m,{...p,budgets:v.budgets,...(v.id==='optimized'?{totalBudget:investmentLimit}:{})},solve);
    if(!Number.isFinite(r.beta)||r.beta<0||r.beta>1||!Number.isFinite(r.gap)||r.gap<0||r.gap>1e-6||!Number.isFinite(r.upper)||Math.abs(r.upper-r.beta)>1e-6||!Array.isArray(r.rows)||r.rows.length!==p.years)throw Error('Непроверенный результат');
    const close=(a,b)=>Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
    for(const [i,x] of r.rows.entries()){
     if(!x||x.period!==i+1||x.budget!==v.budgets[i]||![x.investment,x.commissioned,x.target,x.actual].every(z=>Number.isFinite(z)&&z>=0)||
        x.investment>x.budget+1e-6*Math.max(1,x.budget)||i>=S&&x.investment>1e-6||i<p.lag&&x.commissioned>1e-6||!close(x.actual,r.beta*x.target))throw Error('Несогласованный календарь');
    }
    const spent=sum(r.rows.map(x=>x.investment));
    if(!Number.isFinite(spent)||spent<0||spent>investmentLimit+1e-6*Math.max(1,investmentLimit))throw Error('Нарушен общий лимит');
    rows.push({...v,state:'calculated',beta:r.beta,upper:r.upper,gap:r.gap,spent,unusedBudget:Math.max(0,investmentLimit-spent),calendar:r.rows.map(x=>({period:x.period,budget:x.budget,investment:x.investment,commissioned:x.commissioned,target:x.target,actual:x.actual}))});
   }catch{rows.push({...v,state:'unavailable',beta:null,upper:null,gap:null,spent:null,unusedBudget:null,calendar:[]})}
  }
  const baseline=rows[0].beta;
  return {scope:'conditional_equal_envelope_comparison',total,productiveBudget:productive,lateBudget,excludedByTotalCap,investmentLimit,eligiblePeriods:S,rows:rows.map(r=>({...r,deltaPP:baseline===null||r.beta===null?null:100*(r.beta-baseline)})),automaticSelection:false};
 }
 return {envelopes,compare};
})();
if(typeof module!=='undefined')module.exports=HorizonCalendar;
