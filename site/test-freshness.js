const assert=require('node:assert/strict'),F=require('./freshness.js'),rows=[{title:'Банк России',group:'Финансы',state:'ok'},{title:'ЕМИСС',group:'Статистика',state:'cached'}];assert.equal(F.filter(rows,'','cached','').length,1);assert.equal(F.filter(rows,'Финансы','','банк').length,1);assert.equal(F.filter(rows,'Финансы','cached','').length,0);console.log('Freshness filter tests passed');
assert.equal(F.labels.partial,'Частичный импорт');assert.equal(F.filter([{title:'Минфин',group:'Финансы',state:'partial'}],'','partial','').length,1);

{
 const all=Object.keys(F.labels).map(state=>({state,title:state,group:state==="archive"?"История":"Текущие"}));
 assert.equal(F.filter(all,"","attention","").length,5);
 assert.equal(F.filter(all,"История","attention","").length,0);
 assert.equal(F.filter(all,"","attention","cached").length,1);
 const counts=F.counts(F.filter(all,"Текущие","",""));
 assert.equal(counts.archive,0);assert.equal(counts.ok,1);assert.equal(counts.cached,1);
 assert.equal(Object.values(counts).reduce((a,b)=>a+b,0),6);
 assert.deepEqual(F.counts([]),Object.fromEntries(Object.keys(F.labels).map(k=>[k,0])));
}
