const assert=require('node:assert/strict'),B=require('./index-builder.js');
const rows=[['2020',100],['2021',120],['2023',0],['2024',60]].map(([period,value])=>({period,value,territory:'R',kind:'Наблюдение'}));
const p={territory:'R',method:'delta',base:'2020',window:2};
assert.deepEqual(B.compute(rows,p).rows.map(r=>r.value),[null,20,null,null,60]);
const growth=B.compute(rows,{...p,method:'growth'}).rows.map(r=>r.value);assert.ok(Math.abs(growth[1]-20)<1e-9);assert.deepEqual(growth.filter((_,i)=>i!==1),[null,null,null,null]);
assert.deepEqual(B.compute(rows,{...p,method:'base'}).rows.map(r=>r.value),[100,120,null,0,60]);
assert.deepEqual(B.compute(rows,{...p,method:'mean'}).rows.map(r=>r.value),[null,110,null,null,30]);
assert.throws(()=>B.compute(rows,{...p,method:'base',base:'2023'}));
assert.throws(()=>B.compute([...rows,rows[0]],p));
assert.throws(()=>B.compute(rows.map(r=>({...r,kind:'Цель'})),p));
const month=[['2024-01',100],['2025-01',130]].map(([period,value])=>({period,value,territory:'R',kind:'Наблюдение'}));
const y=B.compute(month,{...p,method:'yoy'});assert.equal(y.rows.length,13);assert.ok(Math.abs(y.rows.at(-1).value-30)<1e-9);
assert.throws(()=>B.compute(rows,{...p,method:'yoy'}));
console.log('Indicator builder: gaps, zero denominators, exact calendar lags, duplicates and target rejection passed');

 // Restrict output only, not the reference calendar or base period.
 for(const method of ['delta','growth','base','mean','level']){
  const full=B.compute(rows,{...p,method}),part=B.compute(rows,{...p,method,start:'2021',end:'2023'});
  assert.deepEqual(part.rows,full.rows.slice(1,4));
  assert.deepEqual(part.output_interval,{start:'2021',end:'2023',reference_policy:'full_observed_calendar'});
 }
 assert.equal(B.compute(rows,{...p,method:'mean',start:'2021',end:'2021'}).rows[0].value,110);
 assert.equal(B.compute(rows,{...p,method:'delta',start:'2021',end:'2021'}).rows[0].reference,100);
 assert.ok(Math.abs(B.compute(month,{...p,method:'yoy',start:'2025-01',end:'2025-01'}).rows[0].value-30)<1e-9);
 for(const interval of [{start:'2021'},{start:'2023',end:'2021'},{start:'2019',end:'2021'},{start:'2020',end:'2025'},{start:'2021-01',end:'2022-01'}])assert.throws(()=>B.compute(rows,{...p,...interval}));
 console.log('Calendar output: full reference windows, base, missing periods and boundary rejection passed');

assert.equal(Object.keys(B.examples).length,Object.keys(B.methods).length);
assert.deepEqual(B.explainRow(rows,p,B.compute(rows,p)),{period:'2021',expression:'120 − (100)',value:20});
assert.deepEqual(B.explainRow(rows,{...p,method:'mean'},B.compute(rows,{...p,method:'mean',start:'2021',end:'2021'})),{period:'2021',expression:'(120 + 100) / 2',value:110});
assert.equal(B.explainRow(rows,p,B.compute(rows,{...p,start:'2022',end:'2022'})),null);
assert.equal(B.explainRow(month,{...p,method:'yoy'},y).period,'2025-01');
console.log('Worked examples use verified inputs, full reference calendar and preserve missing results');
