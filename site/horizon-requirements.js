/* Conditional full-target resource requirement; just-in-time minimum investment
   with fixed capital ratio, depreciation and lag, without annual spending caps.
   No financing, construction supply or joint feasibility claim. */
const HorizonRequirements=(()=>{
 const sum=a=>a.reduce((s,v)=>s+v,0),finite=Number.isFinite;
 function build(result,p){
  const T=p.years,L=p.lag,k=p.capitalRatio,d=1-p.depreciation/100;
  if(!Number.isInteger(T)||T<1||T>15||!Number.isInteger(L)||L<1||L>3||!finite(k)||k<=0||!finite(d)||d<0||d>1||!Array.isArray(result.rows)||result.rows.length!==T)throw Error('Некорректный горизонт');
  if(p.totalBudget!==undefined&&(!finite(p.totalBudget)||p.totalBudget<0||p.totalBudget>100000*T))throw Error('Некорректный общий инвестиционный лимит');
  const first=result.rows[0].groups,n=first.length;
  if(!n||new Set(first.map(g=>g.name)).size!==n)throw Error('Некорректные группы');
  const stock=Array(n).fill(0),schedule=Array.from({length:T},()=>Array(n).fill(0)),early=[],needs=[];
  const valid=x=>finite(x)&&x>=0;
  for(let t=0;t<T;t++){
   const r=result.rows[t];
   if(r.period!==t+1||r.groups.length!==n||!valid(r.requiredImports)||!valid(r.importLimit)||!valid(r.budget)||!Array.isArray(r.resources))throw Error('Некорректный период');
   const groups=r.groups.map((g,i)=>{
    const spare=first[i].available;
    if(g.name!==first[i].name||!valid(g.required)||!valid(spare))throw Error('Некорректная мощность');
    stock[i]*=d;
    const required=Math.max(0,g.required-spare),gap=Math.max(0,required-stock[i]);
    if(t<L){if(gap>1e-8*Math.max(1,g.required))early.push({period:t+1,name:g.name,gap});}
    else{schedule[t-L][i]=gap*k;stock[i]+=gap;}
    return {name:g.name,required:g.required,spare,additionalCapacity:stock[i],uncovered:Math.max(0,g.required-spare-stock[i]),commissioned:t>=L?gap:0};
   });
   const resources=r.resources.map(v=>{
    if(!valid(v.required)||!valid(v.limit))throw Error('Некорректный ресурс');
    return {name:v.name,unit:v.unit,required:v.required,limit:v.limit,gap:Math.max(0,v.required-v.limit)};
   });
   needs.push({period:t+1,imports:r.requiredImports,importLimit:r.importLimit,importGap:Math.max(0,r.requiredImports-r.importLimit),resources,groups});
  }
  const rows=needs.map((r,t)=>{const investment=sum(schedule[t]),budget=result.rows[t].budget;
   return {...r,investment,budget,investmentGap:Math.max(0,investment-budget),investmentGroups:first.map((g,i)=>({name:g.name,value:schedule[t][i]}))};
  });
  const productiveBudget=sum(result.rows.slice(0,Math.max(0,T-L)).map(r=>r.budget)),investment=sum(rows.map(r=>r.investment));
  const investmentLimit=Math.min(productiveBudget,p.totalBudget??productiveBudget);
  return {scope:'conditional_full_target_requirements',rows,early,investment,productiveBudget,investmentLimit,totalGap:Math.max(0,investment-investmentLimit),minimumInvestment:early.length?null:investment,annualCapsRespected:rows.every(r=>r.investmentGap<=1e-8*Math.max(1,r.budget)),resourceGaps:rows.some(r=>r.importGap>0||r.resources.some(v=>v.gap>0)),jointFeasibilityEstablished:false};
 }
 return {build};
})();
if(typeof module!=='undefined')module.exports=HorizonRequirements;
