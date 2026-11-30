/* Compare exact OKVED2 section/year keys; no synthetic sector score. */
const SectorDisparities=(()=>{
 const sections=[['B','Добыча полезных ископаемых','mining'],['C','Обрабатывающая промышленность','manufacturing'],['D','Энергетика','energy'],['E','Водоснабжение и отходы','utilities']];
 const num=v=>typeof v==='number'&&Number.isFinite(v);
 const annual=s=>s.classification==='ОКВЭД2'&&s.kind==='Индекс производства с начала года'&&s.unit==='% к тому же периоду прошлого года'&&s.frequency==='месячная'&&typeof s.definition==='string'&&s.definition.includes('база 2023');
 function cell(rows,read,meta){
  if(rows.length!==1)return {value:null,state:rows.length?'ambiguous':'missing',source:null};
  const r=rows[0],value=read(r);
  return {value:num(value)?value:null,state:num(value)?'numeric':r.sign==='negative_unspecified'?'negative_unspecified':'missing',source:meta(r)};
 }
 function compare(industry,passports,capital,year,wearThreshold){
  if(!Number.isInteger(year)||year<1900||year>2100||!num(wearThreshold)||wearThreshold<0||wearThreshold>100)throw Error('Некорректный год или порог.');
  return sections.map(([code,title,profile])=>{
   const series=industry.series.filter(s=>s.code===code&&annual(s));
   const dec=series.flatMap(s=>s.values.filter(r=>r.period===year+'-12').map(r=>({...r,series:s})));
   const production=series.length>1?{value:null,state:'ambiguous',source:null}:cell(dec,r=>num(r.value)&&r.value>=0?r.value-100:null,r=>({url:r.series.source,sheet:r.series.sheet,row:r.row,column:r.column,period:r.period,definition:r.series.definition}));
   const p=passports.profiles.filter(p=>p.id===profile);
   const finance=metric=>p.length>1?{value:null,state:'ambiguous',source:null}:cell((p[0]?.finance||[]).filter(r=>r.year===year&&r.local_code===code&&r.metric===metric),r=>r.sign==='numeric'?r.value:null,r=>({url:r.source,sheet:r.sheet,row:r.row,column:r.column,raw:r.raw,sha256:r.sha256,success:r.success,status:r.status,title:r.title}));
   const sales=finance('sales'),assets=finance('assets');
   const wear=cell(capital.assets.filter(r=>r.code===code&&r.year===year),r=>num(r.wear_pct)&&r.wear_pct>=0&&r.wear_pct<=100?r.wear_pct:null,r=>({url:r.source,tables:r.tables,pages:r.pages,verification:capital.verification}));
   const flags=[];
   if(production.value!==null&&production.value<0)flags.push('production_decline');
   for(const [id,r] of [['sales',sales],['assets',assets]])if(r.state==='negative_unspecified'||r.value!==null&&r.value<0)flags.push(id+'_negative');
   if(wear.value!==null&&wear.value>=wearThreshold)flags.push('wear_threshold');
   const fields=[production,sales,assets,wear];
   return {code,title,year,production,sales,assets,wear,flags,known:fields.filter(r=>['numeric','negative_unspecified'].includes(r.state)).length};
  });
 }
 function years(industry,passports,capital){
  return [...new Set([...industry.series.filter(annual).flatMap(s=>s.values.filter(r=>/^\d{4}-12$/.test(r.period)).map(r=>Number(r.period.slice(0,4)))),...passports.profiles.flatMap(p=>(p.finance||[]).map(r=>r.year)),...capital.assets.map(r=>r.year)].filter(y=>Number.isInteger(y)&&y>=1900&&y<=2100))].sort((a,b)=>b-a);
 }
 return {compare,years};
})();
if(typeof module!=='undefined')module.exports=SectorDisparities;
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',async()=>{
 const $=id=>document.getElementById(id);if(!$('sp-disparities'))return;
 const year=$('sp-disparities-year'),threshold=$('sp-disparities-wear'),host=$('sp-disparities-table'),status=$('sp-disparities-status'),exp=$('sp-disparities-export');
 const names=['industrial.json','sector-passports.json','capital-data.json'];
 try{
  const manifest=await Provenance.validateManifest(await load('data-manifest.json'));
  const entries=await Promise.all(names.map(n=>Provenance.get(manifest,n,root)));
  const data=entries.map(e=>e.data);
  year.replaceChildren(...SectorDisparities.years(...data).map(y=>new Option(String(y),String(y))));
  if(!year.options.length)throw Error('Нет доступных лет.');
  const ids=['sp-disparities-year','sp-disparities-wear'];restore(ids);
  const fields=['production','sales','assets','wear'];
  const labels={production_decline:'Сокращение выпуска',sales_negative:'Отрицательная рентабельность продаж',assets_negative:'Отрицательная рентабельность активов',wear_threshold:'Износ от выбранного порога'};
  const show=r=>r.state==='numeric'?fmt(r.value):r.state==='negative_unspecified'?'Отр (без числа)':r.state==='ambiguous'?'Неоднозначно':'Нет данных';
  function draw(){
   host.replaceChildren();exp.disabled=true;
   const rows=SectorDisparities.compare(...data,Number(year.value),Number(threshold.value));
   status.textContent='Год '+year.value+' · полные числовые или знаковые данные: '+rows.filter(r=>r.known===4).length+' из '+rows.length+' разделов. Порог износа — пользовательский, не нормативный.';
   const table=node('table',''),h=table.createTHead().insertRow(),body=table.createTBody();
   for(const v of ['Раздел ОКВЭД2','Выпуск, % г/г','Продажи к затратам, %','Активы, %','Износ фондов, %','Наблюдаемые сигналы','Охват']){const th=node('th',v);th.scope='col';h.append(th)}
   for(const r of rows){
    const tr=body.insertRow();tr.insertCell().textContent=r.code+' · '+r.title;
    for(const k of fields){const cell=tr.insertCell(),v=r[k];cell.append(node('span',show(v)));if(v.source?.url&&/^https:\/\/[^ ]+$/.test(v.source.url)){const link=node('a','Источник');link.href=v.source.url;link.style.display='block';cell.append(link)}}
    tr.insertCell().textContent=r.flags.map(k=>labels[k]).join('; ')||'Нет срабатываний по имеющимся данным';
    tr.insertCell().textContent=r.known+'/4';
   }
   host.append(table);
   exp.disabled=false;
   exp.onclick=()=>csv('sector-disparities-'+year.value+'.csv',[['Код','Раздел','Год','Показатель','Значение, %','Статус','Источник и координаты JSON','Порог износа, %','Сигналы','SHA-256 набора'],...rows.flatMap(r=>fields.map((k,i)=>[r.code,r.title,r.year,k,r[k].value,r[k].state,JSON.stringify(r[k].source),Number(threshold.value),r.flags.join('; '),entries[[0,1,1,2][i]].sha256]))],manifest.data_fingerprint);
   save(ids);
  }
  year.onchange=threshold.onchange=draw;draw();
 }catch(e){status.textContent='Проверенное сопоставление недоступно: '+e.message;exp.disabled=true}
});
