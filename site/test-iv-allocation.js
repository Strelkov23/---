const A=require('node:assert/strict'),C=require('./iv-allocation.js');const n=19,m={names:Array.from({length:n},(_,i)=>'G'+i),demand:Array(n).fill(1000000),output:Array(n).fill(1000000),imports:Array(n).fill(100000),effects:Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>i===j?1000000:0))};const p=C.parameters(n,100,20,10,20,Array(n).fill(1),2),r=C.summarize(m,p,1);A.ok(Math.abs(r.direct-100)<1e-6);A.ok(r.imports<=20);A.equal(r.rows.length,n);A.equal(r.alternatives.length,3);A.equal(C.summarize(m,{...p,budget:0},0).direct,0);A.throws(()=>C.summarize(m,p,3));A.throws(()=>C.summarize(m,{...p,budget:-1},1));console.log('IV allocation checks passed');
// Synthetic scenario, not official economic data. Exports must bind verified input identities.
const origin={sha256:'a'.repeat(64),fingerprint:'b'.repeat(64)},rows=C.exportRows(p,r,'Test',origin);
for(const pair of [['SHA-256 баланса',origin.sha256],['Отпечаток манифеста',origin.fingerprint],['Тип','Условный сценарий, не официальный план']])A.ok(rows.some(x=>JSON.stringify(x)===JSON.stringify(pair)));
A.equal(rows.slice(-n).length,n);A.equal(rows.at(-1)[2],p.cap[n-1]);A.equal(rows.at(-1)[3],p.maxDemand[n-1]);
for(const bad of [null,{}, {...origin,sha256:'wrong'}, {...origin,fingerprint:0}])A.throws(()=>C.exportRows(p,r,'Test',bad));
const html=require('node:fs').readFileSync(require('node:path').join(__dirname,'iv-lab.html'),'utf8');A.ok(html.indexOf('src="provenance.js"')>=0&&html.indexOf('src="provenance.js"')<html.indexOf('src="iv-allocation.js"'));
console.log('IV allocation provenance and conditional export tests passed');

// Synthetic scenario: diagnose all 40 constraints, including zero limits.
A.equal(r.constraints.length,40);
const budget=r.constraints.find(x=>x.label==='Лимит конечного спроса');A.equal(budget.state,'binding');A.ok(Math.abs(budget.used-100)<1e-6);
const zero=C.summarize(m,{...p,budget:0},0);A.equal(zero.constraints.find(x=>x.label==='Лимит конечного спроса').state,'zero_limit');A.equal(zero.direct,0);
const capped=C.summarize(m,{...p,cap:Array(n).fill(0)},1);A.equal(capped.direct,0);A.equal(capped.constraints.filter(x=>x.label.startsWith('Предел выпуска:')&&x.state==='zero_limit').length,n);
A.ok(rows.some(x=>x[0]==='Лимит конечного спроса'&&x[4]==='Исчерпан'));
A.ok(html.includes('id="allocation-constraints"'));A.ok(!html.includes('id="allocation-deep" href='));
console.log('IV allocation: full constraint diagnostics, zero limits and export');

// Synthetic sensitivity experiments: unchanged constraint set and objective.
{
 const near=(a,b)=>A.ok(Math.abs(a-b)<1e-6,[a,b]);
 const x=C.sensitivity(m,p,0,0,10);near(x.actual,10);near(x.estimate,10);near(x.demandChange,10);near(x.newLimit,110);
 const slack=C.sensitivity(m,p,0,1,1);near(slack.actual,0);near(slack.estimate,0);
 const limited=C.sensitivity(m,{...p,importLimit:10},0,1,20);near(limited.actual,0); // budget is already reached at the import cap
 const tight=C.sensitivity(m,{...p,budget:3000,importLimit:1000},0,2,10);near(tight.actual,10);near(tight.estimate,10);
 const plateau=C.sensitivity(m,p,0,0,3000);A.ok(plateau.actual<plateau.estimate);A.ok(plateau.actual>=0);
 for(const [i,d] of [[-1,1],[40,1],[0,0],[0,Infinity],[0,10001]])A.throws(()=>C.sensitivity(m,p,0,i,d));
 A.throws(()=>C.sensitivity(m,p,0,21,1)); // demand limit already at maximum 20%
 A.equal(p.budget,100);A.equal(p.cap[0],10);
 console.log('IV allocation: single-limit relaxation, shadow-price bound and unchanged assumptions');
}

// Synthetic model interpretation packet: exact source identity and matching experiment.
{
 const base=C.summarize(m,p,0),q=C.sensitivity(m,p,0,0,10),packet=C.evidence(base,q,p,0,origin);
 A.equal(packet.kind,'allocation-sensitivity');A.equal(packet.fingerprint,origin.fingerprint);A.equal(packet.cards.length,3);A.ok(packet.cards.every(x=>x.description.includes(origin.sha256)&&x.limit.includes('Условный эксперимент')&&x.description.length<=800));
 for(const change of [{baseObjective:999},{oldLimit:999},{estimate:999},{actual:NaN},{changedGap:100},{label:'Other'},{increment:0}])A.throws(()=>C.evidence(base,{...q,...change},p,0,origin));
 A.throws(()=>C.evidence(base,q,p,0,{}));
 console.log('Allocation AI evidence: matching scenario, source hashes and conditional interpretation');
}
