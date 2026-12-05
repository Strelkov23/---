const assert=require('node:assert/strict'),R=require('./data-registry.js');
const rows=[{id:'a',title:'Объём производства стали',code:'24',unit:'тонны',group:'industry',mode:'auto',count:12},{id:'b',title:'Износ основных фондов',code:'C',group:'capital',mode:'manual',count:3},{id:'c',title:'Резервы',group:'national',mode:'auto',count:0}];
const p={q:'',group:'',mode:'',availability:'',onlySelected:false};
assert.deepEqual(R.filter(rows,{...p,q:'объем стали'},new Set()).map(x=>x.id),['a']);
assert.deepEqual(R.filter(rows,{...p,mode:'manual'},new Set()).map(x=>x.id),['b']);
assert.deepEqual(R.filter(rows,{...p,availability:'empty'},new Set()).map(x=>x.id),['c']);
assert.deepEqual(R.filter(rows,{...p,onlySelected:true},new Set(['b'])).map(x=>x.id),['b']);
const w={id:'wdi:A',group:'wdi',code:'A',title:'A',territory:'Россия',unit:'%',source:'https://example.org',count:2};
assert.deepEqual(R.observations(w,{A:{values:{2020:1,2021:0,2022:null}}}).map(x=>x.value),[1,0]);
assert.throws(()=>R.observations({...w,count:3},{A:{values:{2020:1,2021:0}}}));
const f={...w,group:'forecast',count:1};
const v=R.observations(f,{series:[{code:'A',last:'2025',source:w.source,results:[{target:'2026',point:3,low:1,high:5,horizon:1,selected:'last'}]}]})[0];
assert.equal(v.kind,'Расчётная экстраполяция');assert.equal(v.low,1);assert.equal(v.high,5);
const a={...w,group:'capital',code:'C.wear_pct',count:1};
assert.equal(R.observations(a,{assets:[{code:'C',year:2024,wear_pct:54.4},{code:'D',year:2024,wear_pct:51.6}]}).at(0).value,54.4);
console.log('Deterministic registry search and observations export tests passed');

assert.deepEqual(R.filter(rows,{...p,exactId:"b"},new Set()).map(x=>x.id),["b"]);
assert.deepEqual(R.filter([{...rows[0],method_level:"source"},{...rows[1],method_level:"explained"}],{...p,methodLevel:"source"},new Set()).map(x=>x.id),["a"]);

const debt={id:'debt:payable',group:'debt',code:'payable',territory:'Россия',title:'Кредиторская задолженность',unit:'млрд руб.',source:'https://example.org',count:2};
const debtRows=R.observations(debt,{coverage:'test',debt:[{period:'2025-12',payable:100,table:'5'},{period:'2026-01',payable:110,table:'12'}]});
assert.deepEqual(debtRows.map(x=>x.value),[100,110]);
assert.equal(debtRows[0].period,'2025-12');

const energy={...w,group:'energy',code:'gas_production_twh',count:1};
assert.equal(R.observations(energy,{rows:[{year:2021,values:{gas_production_twh:70}},{year:2022,values:{}}],source:w.source,source_sha256:'a'}).at(0).value,70);
const law={...w,group:'budget_law',code:'balance',count:1};
const lawObs=R.observations(law,{rows:[{year:2025,source:'https://example.org/law',law_number:'340-ФЗ',law_date:'2026-10-19',article:1,original:{balance:'-5626540177.4'},values:{balance:-5626.5401774}}]});
assert.equal(lawObs[0].value,-5626.5401774);assert.equal(lawObs[0].source,'https://example.org/law');assert.ok(lawObs[0].note.includes('340-ФЗ'));
const original={...w,group:'finance_original',code:'A.sales',count:1};
const sourceRow={code:'A',metric:'sales',year:2025,value:0,sign:'numeric',source:'https://data.nalog.ru/a.xlsx',sheet:'Лист',row:4,column:2};
const originalRows=R.observations(original,{years:[{success:'2026-11-25',sha256:'a'.repeat(64),status:'Импортировано',rows:[sourceRow,{...sourceRow,year:2024,value:null,sign:'negative_unspecified'},{...sourceRow,metric:'assets',value:11}]}]});
assert.equal(originalRows.length,1);assert.equal(originalRows[0].value,0);assert.ok(originalRows[0].note.includes('4:2'));assert.equal(originalRows[0].source,sourceRow.source);

{
 const series={...w,frequency:"годовая",mode:"auto",count:5};
 const obs=(period,value=1)=>({id:series.id,period,value,unit:series.unit,territory:series.territory,kind:"Наблюдение"});
 const report=R.periodCoverage(series,[obs("2020",0),obs("2022"),obs("2022"),obs("2024"),obs("2027"),obs("2024-01")],"2026-11-30");
 assert.deepEqual(report.missing,["2021","2023"]);assert.deepEqual(report.duplicates,["2022"]);
 assert.equal(report.expected,5);assert.equal(report.unique,2);assert.equal(report.coverage,.4);
 assert.equal(report.invalid,1);assert.equal(report.future,1);assert.equal(report.lag,2);
 const monthly={...series,frequency:"месячная"};
 const months=R.periodCoverage(monthly,[obs("2023-12"),obs("2024-02",0)],"2024-03-01");
 assert.deepEqual(months.missing,["2024-01"]);assert.equal(months.lag,1);
 assert.equal(R.periodCoverage({...series,territory:"85 территорий"},[],"2026-11-30"),null);
 assert.equal(R.periodCoverage({...series,mode:"derived"},[],"2026-11-30"),null);
 assert.equal(R.periodCoverage(series,[],"2026-11-30").coverage,null);
 assert.equal(R.periodCoverage(series,[{...obs("2024"),unit:"USD"}],"2026-11-30").invalid,1);
 console.log("Published series coverage, gaps, duplicate periods and vintage lag checks passed");
}

{
 const series={...w,frequency:"годовая",mode:"auto"};
 const obs=(period,value)=>({id:series.id,period:String(period),value,unit:series.unit,territory:series.territory,kind:"Наблюдение"});
 const sample=[10,11,13,16,20,21,23,26,55].map((v,i)=>obs(2018+i,v));
 const signal=R.changeSignal(series,sample,"2026-11-30");
 assert.equal(signal.state,"unusual");assert.equal(signal.change,29);assert.equal(signal.n,7);assert.ok(signal.score>3.5);
 assert.equal(R.changeSignal(series,sample.slice(0,4),"2026-11-30").state,"insufficient");
 assert.equal(R.changeSignal(series,[...sample,sample[0]],"2026-11-30").state,"quality");
 assert.equal(R.changeSignal(series,sample.filter(r=>r.period!=="2025"),"2026-11-30").state,"missing");
 assert.equal(R.changeSignal(series,Array.from({length:9},(_,i)=>obs(2018+i,i)),"2026-11-30").state,"no_scale");
 assert.equal(R.changeSignal(series,sample.slice(0,8),"2026-11-30").state,"within");
 assert.equal(R.changeSignal(series,[10,11,13,14,17,18,20,21,50].map((v,i)=>obs(2018+i,v)),"2026-11-30").state,"no_scale");
 const monthly={...series,frequency:"месячная"};
 const data=sample.map(r=>({...r,period:r.period+"-03"}));
 assert.equal(R.changeSignal(monthly,[...data,obs("2025-02",999)],"2026-11-30").change,29);
 console.log("Robust year-over-year change signals, gaps and no-look-ahead checks passed");
}


(async()=>{
 const row=(id,code,extra={})=>({...w,id,code,title:id,count:9,frequency:"годовая",mode:"auto",file:"wdi.json",...extra});
 const a=row("a","A"),b=row("b","B"),bad=row("bad","X",{file:"broken.json"}),other=row("regional","C",{territory:"Регионы"}),wrong=row("wrong","A",{count:8});
 const values=arr=>({values:Object.fromEntries(arr.map((value,i)=>[2018+i,value]))});
 const data={A:values([10,11,13,16,20,21,23,26,55]),B:values([10,11,13,16,20,21,23,26,28])};
 const calls=[];
 const load=async path=>{calls.push(path);if(path==="broken.json")throw Error("integrity failure");return {data,sha256:"abc"};};
 const result=await R.signalBoard([b,a,bad,other,wrong],load,"2026-11-30");
 assert.deepEqual(result.map(r=>[r.id,r.state]),[["a","unusual"],["bad","error"],["wrong","error"],["regional","unsupported"],["b","within"]]);
 assert.equal(result[0].source_sha256,"abc");assert.equal(result[0].gaps,0);assert.equal(result[0].coverage,1);
 assert.deepEqual(calls,["wdi.json","broken.json"]);assert.match(result[1].error,/integrity failure/);
 await assert.rejects(R.signalBoard([],load,"2026-11-30"));
 await assert.rejects(R.signalBoard(Array(21).fill(a),load,"2026-11-30"));
 await assert.rejects(R.signalBoard([{...a,count:50001}],load,"2026-11-30"));
 await assert.rejects(R.signalBoard([{...a,count:-1}],load,"2026-11-30"));
 console.log("Signal dashboard: snapshot provenance, cache, quality states, partial failure and bounded selection passed");
})().catch(error=>{console.error(error);process.exitCode=1;});


{
 const r=(id,period,score,state="unusual",frequency="годовая")=>({id,period,score,state,frequency});
 const a=r("a","2025",4),b=r("b","2025",-5),c=r("c","2025",1,"within"),d=r("d","2024",6),m=r("m","2025-12",4,"unusual","месячная");
 const result=R.signalClusters([a,b,c,d,m,a,r("bad","2025",null,"quality"),r("wrong","2025",5,"unusual","месячная"),r("missing",null,5)]);
 assert.equal(result.excluded,3);assert.equal(result.groups.length,3);
 const annual=result.groups.find(g=>g.period==="2025");
 assert.deepEqual(annual,{frequency:"годовая",period:"2025",eligible:3,unusual:2,above:1,below:1,within:1,ids:["a","b"]});
 assert.equal(result.groups.find(g=>g.period==="2025-12").eligible,1);
 assert.deepEqual(R.signalClusters([]),{excluded:0,groups:[]});
 console.log("Concurrent signals: reference period isolation, deduplication and exclusions passed");
}


{
 const row=(id,state="unusual")=>({id,state,period:"2025",frequency:"годовая",score:state==="unusual"?4:1});
 const items=[row("wdi:A"),row("industry:A","within"),row("national:A"),row("industry:B","quality")];
 const link=(id,provider)=>({id,provider});
 const profiles=[{id:"one",title:"One",rows:[link("A","Всемирный банк, WDI"),link("A","Росстат"),link("A","Росстат"),link("B","Росстат"),link("A","Банк России")]},{id:"two",title:"Two",rows:[link("A","Росстат")]},{id:"none",title:"None",rows:[link("A","Банк России")]}];
 const r=R.sectorSignals(items,profiles);
 assert.deepEqual(r.unmapped,["national:A"]);
 assert.equal(r.profiles.length,2);
 assert.equal(r.profiles[0].selected,3);assert.equal(r.profiles[0].excluded,1);
 assert.equal(r.profiles[0].groups[0].eligible,2);assert.equal(r.profiles[0].groups[0].unusual,1);
 assert.equal(r.profiles[1].selected,1);
 assert.throws(()=>R.sectorSignals(items,null));
 console.log("Sector warnings: exact provider IDs, overlapping profiles, deduplication and unmapped rows passed");
}


{
 const meta={built:"2026-11-30",fingerprint:"a".repeat(64),registry_sha256:"b".repeat(64),source_revision:"revision",sector_sha256:"c".repeat(64)};
 const items=[{id:"wdi:A",title:"A",state:"unusual",period:"2025",frequency:"годовая",score:4,change:0,source_sha256:"d".repeat(64),private_field:"must not export"},{id:"wdi:B",title:"B",state:"missing",period:"2025",frequency:"годовая"}];
 const report=R.signalReport(items,meta,{profiles:[],unmapped:["wdi:A","wdi:B"]});
 assert.equal(report.schema,"economic-signal-evidence-v1");assert.equal(report.snapshot.fingerprint,meta.fingerprint);
 assert.equal(report.coverage.selected,2);assert.equal(report.coverage.states.unusual,1);
 assert.equal(report.signals[0].change,0);assert.equal(report.signals[1].change,null);assert.equal(report.signals[0].source_sha256,"d".repeat(64));
 assert.equal(report.signals[0].private_field,undefined);assert.equal(report.cooccurrence.excluded,1);
 assert.equal(report.sector_analysis.unmapped.length,2);assert.ok(report.limitations.some(s=>s.includes("не является прогнозом")));
 assert.equal(R.signalReport(items,meta).sector_analysis,null);
 assert.throws(()=>R.signalReport(items,{...meta,fingerprint:"invalid"}));assert.throws(()=>R.signalReport([],meta));
 console.log("Evidence report: explicit fields, null handling, provenance and research limitations passed");
}


{
 const snapshot={fingerprint:"a".repeat(64)};
 const signal=(i,state="unusual")=>({id:"wdi:"+i,title:"Ряд "+i,state,period:"2025",comparison:"2024",unit:"%",change:0,score:4,n:7,source_sha256:"b".repeat(64)});
 const report={schema:"economic-signal-evidence-v1",snapshot,signals:[...Array.from({length:6},(_,i)=>signal(i)),signal(6,"missing"),{...signal(7),source_sha256:null}]};
 const result=R.signalKnowledge(report);
 assert.equal(result.total,8);assert.equal(result.eligible,6);assert.equal(result.omitted,3);assert.equal(result.cards.length,5);
 assert.equal(result.cards[0].id,"knowledge-1");assert.ok(result.cards[0].description.includes("0 %"));assert.ok(result.cards[0].description.includes("b".repeat(64)));
 assert.equal(result.cards[0].href,"data-registry.html?id=wdi%3A0");assert.ok(result.cards[0].limit.includes(snapshot.fingerprint));
 assert.deepEqual(R.signalKnowledge({...report,signals:[signal(6,"missing")]}).cards,[]);
 assert.throws(()=>R.signalKnowledge({...report,snapshot:{fingerprint:"invalid"}}));
 console.log("Statistical AI handoff: bounded evidence, provenance, explicit omissions and no unsupported signals passed");
}


{
 const meta={built:"2026-11-30",fingerprint:"a".repeat(64),registry_sha256:"b".repeat(64)};
 const row=(id,extra={})=>({id,title:id,state:"within",period:"2025",comparison:"2024",frequency:"годовая",unit:"%",score:1,change:2,...extra});
 const before=R.historyEntry(R.signalReport([row("a"),row("b"),row("c"),row("d"),row("e"),row("f"),row("g")],meta));
 const after=R.historyEntry(R.signalReport([row("a",{state:"unusual",score:4}),row("b",{period:"2026",comparison:"2025"}),row("c",{unit:"руб."}),row("d",{state:"missing",score:null}),row("e",{score:2}),row("f"),row("h")],{...meta,fingerprint:"c".repeat(64)}));
 const compared=R.compareHistory(before,after);
 assert.deepEqual(compared.map(r=>[r.id,r.state]),[["a","state_changed"],["b","different_period"],["c","incompatible"],["d","unassessed"],["e","value_changed"],["f","unchanged"],["g","removed"],["h","added"]]);
 assert.equal(compared[0].score_delta,3);assert.equal(compared[1].score_delta,null);assert.equal(compared[5].score_delta,0);
 const reordered=R.historyEntry(R.signalReport([row("g"),row("f"),row("e"),row("d"),row("c"),row("b"),row("a")],meta));
 assert.deepEqual(reordered,before);
 assert.equal(R.appendHistory([before],reordered).length,1);
 assert.equal(R.appendHistory([before],before).length,1);assert.equal(R.appendHistory([before],after).length,2);
 const entries=Array.from({length:13},(_,i)=>({...before,fingerprint:String(i).padStart(64,"0")}));
 assert.equal(R.appendHistory(entries,after).length,12);
 assert.throws(()=>R.historyEntry(R.signalReport([row("a"),row("a")],meta)));
 console.log("Local statistical history: bounded deduplication and same-period comparable changes passed");
}

{
 const hash='a'.repeat(64),snapshot='b'.repeat(40),ids=['wdi:A','industry:B'];
 const href=R.reportHref(ids,hash,snapshot),query=new URL(href,'https://example.test/').search;
 assert.deepEqual(R.reportTransfer(query,hash,ids),ids);
 assert.equal(new URLSearchParams(query).get('snapshot'),snapshot);
 assert.equal(R.reportTransfer('?view=simple',hash,ids),null);
 assert.throws(()=>R.reportTransfer(query,'c'.repeat(64),ids));
 assert.throws(()=>R.reportTransfer(query,hash,['wdi:A']));
 assert.throws(()=>R.reportHref(['wdi:A','wdi:A'],hash));
 assert.throws(()=>R.reportHref(Array.from({length:9},(_,i)=>'id'+i),hash));
 assert.throws(()=>R.reportTransfer(query+'&fingerprint='+hash,hash,ids));
 assert.throws(()=>R.reportHref(ids,hash,'invalid'));
 const row={count:2,group:'wdi',frequency:'годовая',measurement_kind:'Наблюдение'};
 assert.equal(R.reportEligible(row),true);
 for(const patch of [{count:0},{group:'forecast'},{frequency:'дневная'},{measurement_kind:'Цель, не фактическое наблюдение'}])assert.equal(R.reportEligible({...row,...patch}),false);
}

{
 const hash='a'.repeat(64),ids=['wdi:A','wdi:B'];
 const href=R.reportHref(ids,hash,'',{start:'2010',end:'2020'}),q=new URL(href,'https://example.test/').search;
 const accepted=R.reportTransfer(q,hash,ids);
 assert.deepEqual(R.reportComparisonScope(q,accepted),{start:'2010',end:'2020',territory:'Россия'});
 assert.equal(R.reportComparisonScope('?series=wdi%3AA', ['wdi:A']),null);
 for(const s of ['compare_from=2010','compare_from=2010&compare_to=2000','compare_from=1990&compare_to=2020','compare_from=2010-01&compare_to=2020','compare_from=2010&compare_to=2020&compare_to=2021','compare_from=1991&compare_to=9999'])assert.throws(()=>R.reportComparisonScope(s,ids));
 assert.throws(()=>R.reportComparisonScope(q,['wdi:A','industry:B']));
 assert.throws(()=>R.reportComparisonScope(q,null));
 assert.throws(()=>R.reportHref(ids,hash,'',{start:'2020',end:'2010'}));
}

assert.deepEqual(R.cardProvenance({source_class_label:'Российский официальный источник',value_class_label:'Цель'}),['Российский официальный источник','Цель']);
assert.deepEqual(R.cardProvenance({}),['Источник не классифицирован','Тип значения не установлен']);
assert.deepEqual(R.cardProvenance({source_class_label:'Независимый агрегатор',value_class_label:'Условный расчёт',official_reference:true}),['Независимый агрегатор','Условный расчёт']);
console.log('Compact registry cards preserve explicit source and value classification');
