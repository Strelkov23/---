/* Exact-period comparison of published monthly year-on-year production indices. */
const SectorMomentum=(()=>{
 const month=p=>typeof p==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(p);
 const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 const eligible=s=>s.classification==='ОКВЭД2'&&s.kind==='Индекс производства г/г'&&s.unit==='% к тому же месяцу прошлого года'&&s.frequency==='месячная'&&typeof s.definition==='string'&&s.definition.includes('база 2023')&&typeof s.source==='string'&&typeof s.sheet==='string'&&typeof s.code==='string'&&/^(?:[BCDE]|\d{2})$/.test(s.code);
 const key=s=>JSON.stringify([s.source,s.sheet,s.definition]);
 function groups(series){
  const out=new Map();
  for(const s of series.filter(eligible)){const k=key(s);if(!out.has(k))out.set(k,[]);out.get(k).push(s)}
  return [...out].sort((a,b)=>a[0].localeCompare(b[0]));
 }
 function periods(series){return [...new Set(series.flatMap(s=>s.values.filter(r=>month(r.period)&&finite(r.value)).map(r=>r.period)))].sort()}
 function compare(series,a,b,level){
  if(!month(a)||!month(b)||a>=b||!['section','class'].includes(level))throw Error('Выберите два разных месяца в хронологическом порядке.');
  if(new Set(series.map(key)).size>1||series.some(s=>!eligible(s)))throw Error('Несопоставимая база.');
  const codes=new Map();
  for(const s of series){if((level==='section')!==/^[BCDE]$/.test(s.code))continue;if(!codes.has(s.code))codes.set(s.code,[]);codes.get(s.code).push(s)}
  const rows=[];
  for(const [code,list] of codes){
   const s=list[0],value=p=>{const hits=s.values.filter(r=>r.period===p);return hits.length===1&&finite(hits[0].value)?hits[0].value:null};
   const x=list.length===1?value(a):null,y=list.length===1?value(b):null;
   const state=list.length!==1?'ambiguous':x===null||y===null?'missing':'paired';
   rows.push({code,title:list.length===1?s.title:'Несколько рядов с одним кодом',id:list.length===1?s.id:null,earlier:x,later:y,growthEarlier:x===null?null:x-100,growthLater:y===null?null:y-100,delta:state==='paired'?y-x:null,state});
  }
  rows.sort((a,b)=>a.code.localeCompare(b.code));
  const paired=rows.filter(r=>r.state==='paired');
  return {rows,paired:paired.length,up:paired.filter(r=>r.delta>0).length,down:paired.filter(r=>r.delta<0).length,flat:paired.filter(r=>r.delta===0).length};
 }
 return {groups,periods,compare};
})();
if(typeof module!=='undefined')module.exports=SectorMomentum;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-momentum'))return;
 const src=$('sp-momentum-source'),a=$('sp-momentum-a'),b=$('sp-momentum-b'),level=$('sp-momentum-level'),status=$('sp-momentum-status'),host=$('sp-momentum-table'),exp=$('sp-momentum-export');
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json')),entry=await Provenance.get(manifest,'industrial.json',root);
  const groups=SectorMomentum.groups(entry.data.series);
  src.replaceChildren(...groups.map(([k],i)=>{const [url,sheet]=JSON.parse(k);return new Option(url.split('/').at(-1)+' · '+sheet,String(i))}));
  if(!groups.length)throw Error('Нет подходящих рядов.');
  const ids=['sp-momentum-source','sp-momentum-a','sp-momentum-b','sp-momentum-level'];
  restore([ids[0],ids[3]]);
  const labels={paired:'Сопоставлено',missing:'Нет пары наблюдений',ambiguous:'Неоднозначный код'};
  function draw(){
   host.replaceChildren();exp.disabled=true;
   try{
    const [k,series]=groups[Number(src.value)],r=SectorMomentum.compare(series,a.value,b.value,level.value),[url,sheet,definition]=JSON.parse(k);
    status.textContent='Парных рядов: '+r.paired+' из '+r.rows.length+' · ускорение: '+r.up+' · замедление: '+r.down+' · без изменения: '+r.flat+'. Не взвешенный индекс отраслей.';
    const t=node('table',''),h=t.createTHead().insertRow(),body=t.createTBody();
    for(const v of ['ОКВЭД2','Вид деятельности','Темп '+a.value+', % г/г','Темп '+b.value+', % г/г','Изменение, п.п.','Статус']){const th=node('th',v);th.scope='col';h.append(th)}
    const val=v=>v===null?'—':fmt(v);
    for(const x of r.rows){
     const tr=body.insertRow();tr.insertCell().textContent=x.code;const cell=tr.insertCell();
     if(x.id){const link=node('a',x.title),u=new URL('industrial.html',location.href);u.searchParams.set('ind-series',x.id);if(pinned)u.searchParams.set('snapshot',pinned);link.href=u.href;cell.append(link)}else cell.textContent=x.title;
     for(const v of [val(x.growthEarlier),val(x.growthLater),val(x.delta),labels[x.state]])tr.insertCell().textContent=v;
    }
    host.append(t);
    const source=node('a','Исходная таблица');if(/^https:\/\/[^ ]+$/.test(url))source.href=url;host.append(source,node('p',sheet+' · '+definition));
    exp.disabled=!r.rows.length;exp.onclick=()=>csv('sector-momentum-'+a.value+'-'+b.value+'.csv',[['Код','Вид деятельности','Ряд','Первый месяц','Второй месяц','Индекс A','Индекс B','Темп A, %','Темп B, %','Изменение, п.п.','Статус','Источник','Лист','Методика','SHA-256 JSON'],...r.rows.map(x=>[x.code,x.title,x.id,a.value,b.value,x.earlier,x.later,x.growthEarlier,x.growthLater,x.delta,labels[x.state],url,sheet,definition,entry.sha256])],manifest.data_fingerprint);
    save(ids);
   }catch(e){status.textContent=e.message}
  }
  function selectPeriods(first=false){
   const p=SectorMomentum.periods(groups[Number(src.value)][1]),oldA=a.value,oldB=b.value;
   a.replaceChildren(...p.map(v=>new Option(v,v)));b.replaceChildren(...p.map(v=>new Option(v,v)));
   a.value=p.includes(oldA)?oldA:p.at(-2)||'';b.value=p.includes(oldB)?oldB:p.at(-1)||'';
   if(first)restore(ids.slice(1,3));draw();
  }
  src.onchange=()=>selectPeriods();a.onchange=b.onchange=level.onchange=draw;selectPeriods(true);
 }catch(e){status.textContent='Сопоставление недоступно: '+e.message;exp.disabled=true}
});
