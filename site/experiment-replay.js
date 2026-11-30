/* Replay a saved integrated-policy experiment against the exact published input snapshot.
   Reuses the production algorithm; separate ledger checks do not prove economic validity. */
const ExperimentReplay=(()=>{
 const I=typeof module!=='undefined'?require('./sector-integrated.js'):SectorIntegrated;
 const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));
 function diff(expected,actual,path='result',out=[]){
  if(out.length>=50)return out;
  if(typeof expected==='number'){if(!near(expected,actual))out.push(path);return out;}
  if(expected===null||typeof expected!=='object'){if(expected!==actual)out.push(path);return out;}
  if(!actual||typeof actual!=='object'||Array.isArray(expected)!==Array.isArray(actual)){out.push(path);return out;}
  const keys=Object.keys(expected);
  if(keys.length!==Object.keys(actual).length)out.push(path+' (структура)');
  for(const k of keys){if(!Object.hasOwn(actual,k)){if(out.length<50)out.push(path+'.'+k);}else diff(expected[k],actual[k],path+'.'+k,out);if(out.length>=50)break;}
  return out;
 }
 function ledger(result){
  const failures=[];
  for(const key of ['A','B']){
   const x=result[key];if(!x||!Array.isArray(x.rows)||!x.totals){failures.push(key+'.структура');continue}
   for(const r of x.rows){
    if(!near(r.producer+r.publicFlow+r.bank,r.resource))failures.push(key+'.год '+r.year+'.денежный баланс');
    if(!r.ceilings||!near(r.output,Math.min(...Object.values(r.ceilings))))failures.push(key+'.год '+r.year+'.ресурсный предел');
   }
   const t=x.totals;if(!near(t.producerPV+t.publicPV+t.bankPV,t.resourcePV)||!near(x.producerAdjustedPV+x.bankAdjustedPV+t.publicPV,t.resourcePV))failures.push(key+'.приведённый баланс');
  }
  return failures.slice(0,50);
 }
 function verify(exp,manifest,entry){
  if(exp?.kind!=='integrated')return {state:'unsupported',differences:[],ledger:[]};
  const d=exp.data;
  if(!d||d.schema!==1||typeof d.fingerprint!=='string'||d.fingerprint!==manifest?.data_fingerprint||d.source_sha256!==entry?.sha256||d.source_sha256!==manifest?.files?.['capital-data.json']?.sha256)return {state:'snapshot_mismatch',differences:[],ledger:[]};
  const obs=d.observation,matches=entry.data?.capacity?.filter(r=>r.code===obs?.code&&r.year===obs?.year)||[];
  if(matches.length!==1||diff(matches[0],obs,'observation').length)return {state:'observation_mismatch',differences:[],ledger:[]};
  if(d.base_output!==100||!Array.isArray(d.assumptions)||d.assumptions.length!==2)throw Error('Неполные предпосылки');
  const expected=I.compare(matches[0].utilization_pct,d.common,...d.assumptions),differences=diff(expected,d.result),failures=ledger(d.result);
  return {state:differences.length||failures.length?'mismatch':'reproduced',differences,ledger:failures};
 }
 async function run(exp){
  const manifest=await Provenance.validateManifest(await load('data-manifest.json'));
  if(exp.data.fingerprint!==manifest.data_fingerprint)return {state:'snapshot_mismatch',differences:[],ledger:[]};
  const entry=await Provenance.get(manifest,'capital-data.json',root);
  return verify(exp,manifest,entry);
 }
 function description(r){
  const messages={unsupported:'Для этой модели повторный расчёт пока недоступен.',snapshot_mismatch:'Редакция или контрольная сумма исходного файла отличается. Повторный расчёт не выполнен.',observation_mismatch:'Исходное наблюдение не совпадает с опубликованным.',mismatch:'Результат не воспроизведён. Обнаружены расхождения.',reproduced:'Результат воспроизведён на той же редакции данных; денежные и ресурсные балансы совпали.'};
  return [messages[r.state],...r.differences.map(x=>'Расхождение: '+x),...r.ledger.map(x=>'Баланс: '+x),'Повторный расчёт тем же алгоритмом; не независимая научная валидация модели.'].join('\n');
 }
 return {verify,diff,ledger,run,description};
})();
if(typeof module!=='undefined')module.exports=ExperimentReplay;
