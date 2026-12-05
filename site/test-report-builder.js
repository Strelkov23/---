const assert=require('node:assert/strict'),R=require('./report-builder.js');
const rows=[['2020',100],['2022',150],['2023',0]].map(([period,value])=>({period,value,territory:'Россия',kind:'Наблюдение'}));
const p={start:'2020',end:'2023',territory:'Россия'};
const a=R.describe(rows,p);assert.equal(a.observed,3);assert.equal(a.coverage,75);assert.equal(a.delta,-100);assert.equal(a.growth,-100);assert.equal(a.rows[1].value,null);assert.equal(a.min,0);assert.equal(a.first_observed,'2020');assert.equal(a.last_observed,'2023');assert.equal(a.rows[2].change,null);assert.equal(a.rows[3].change,-150);assert.equal(a.rows[3].growth,-100);
const b=R.describe(rows,{...p,end:'2024'});assert.equal(b.last,null);assert.equal(b.delta,null);assert.equal(b.growth,null);
assert.equal(R.describe(rows,{...p,start:'2021'}).delta,null);
assert.throws(()=>R.describe(rows,{...p,start:'2020-01',end:'2023-01'}));assert.throws(()=>R.describe(rows,{...p,territory:'X'}));assert.throws(()=>R.describe(rows.map(x=>({...x,kind:'Цель'})),p));
assert.equal(R.bibliography([{title:'A',url:'https://a.example'},{title:'A2',url:'https://a.example'},{title:'X',url:'javascript:alert(1)'}]).length,1);
console.log('Report builder: exact endpoints, coverage, missing data, source selection passed');

{
 const fingerprint='a'.repeat(64),eligible=['wdi:A','wdi:B'];
 const settings={schema:1,kind:'report_settings',data_fingerprint:fingerprint,title:' Test ',start:'2020',end:'2024',territory:'Россия',ids:['wdi:A','wdi:B'],note:'Interpretation',bibliography:true,confirmed:true,result:{invented:1}};
 const restored=R.draft(settings,fingerprint,eligible);
 assert.equal(restored.title,'Test');assert.deepEqual(restored.ids,settings.ids);assert.notEqual(restored.ids,settings.ids);
 assert.equal(restored.note,'Interpretation');assert.equal(restored.bibliography,true);
 assert.ok(!('confirmed' in restored)&&!('result' in restored));
 for(const patch of [{schema:2},{kind:'executed_report'},{data_fingerprint:'b'.repeat(64)},{ids:[]},{ids:['wdi:A','wdi:A']},{ids:['wdi:Z']},{ids:Array(9).fill('wdi:A')},{start:'2025'},{end:'2024-01'},{title:' '},{note:'x'.repeat(20001)},{bibliography:'true'}])assert.throws(()=>R.draft({...settings,...patch},fingerprint,eligible));
 assert.throws(()=>R.draft(settings,'bad',eligible));
}
console.log('Report settings: exact snapshot, validated inputs, no stored confirmation or result');

{
 const observations=rows.map((r,i)=>({...r,source:'https://example.org/'+i,seen:'2026-12-01',note:'Документ '+i}));
 const summary=R.describe(observations,p);
 assert.equal(summary.rows[0].source,'https://example.org/0');
 assert.equal(summary.rows[1].source,null);assert.equal(summary.rows[1].seen,null);assert.equal(summary.rows[1].note,null);
 assert.equal(summary.rows[2].source,'https://example.org/1');assert.equal(summary.rows[2].note,'Документ 1');
 assert.equal(summary.rows[3].value,0);
 const report={data_fingerprint:'a'.repeat(64),series:[{passport:{id:'x',title:'Тест',unit:'%',source:'https://example.org/catalogue',source_class_label:'Официальный поставщик',value_class_label:'Оценка поставщика'},territory:'Россия',sha256:'b'.repeat(64),summary}]};
 const exported=R.exportRows(report),col=n=>exported[0].indexOf(n);
 assert.equal(exported[1][col('Источник наблюдения')],'https://example.org/0');
 assert.equal(exported[2][col('Источник наблюдения')],null);
 assert.equal(exported[2][col('Состояние наблюдения')],'Нет наблюдения');
 assert.equal(exported[4][col('Значение')],0);
 assert.equal(exported[1][col('Тип значения')],'Оценка поставщика');
 assert.ok(exported.every(r=>r.length===exported[0].length));
 console.log('Report evidence preserves period-specific sources, missing values and provider estimates');
}
