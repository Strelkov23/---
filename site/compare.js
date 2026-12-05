function trend(series, years) {
  const points = years.filter(year => series.values[year] != null);
  if (!points.length) return node('p','В этом периоде наблюдений нет.');
  const values = points.map(year => series.values[year]);
  const low = Math.min(...values), high = Math.max(...values);
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 420 120');
  svg.setAttribute('role','img');
  svg.setAttribute('aria-label',series.title+' за выбранные годы. Все значения есть в таблице.');
  function shape(tag, attributes) {
    const item = document.createElementNS(svg.namespaceURI,tag);
    for (const [key,value] of Object.entries(attributes)) item.setAttribute(key,value);
    svg.append(item);
    return item;
  }
  let previous;
  for (const year of points) {
    const x=10+400*(year-years[0])/Math.max(1,years.at(-1)-years[0]);
    const y=high===low?60:108-96*(series.values[year]-low)/(high-low);
    if(previous && year===previous.year+1)
      shape('line',{x1:previous.x,y1:previous.y,x2:x,y2:y,stroke:'#14746c','stroke-width':2});
    const dot=shape('circle',{cx:x,cy:y,r:3,fill:'#14746c'});
    const label=document.createElementNS(svg.namespaceURI,'title');
    label.textContent=year+' · '+fmt(series.values[year])+' '+series.unit;
    dot.append(label); previous={year,x,y};
  }
  const figure=node('figure','');
  figure.append(svg,node('figcaption',points[0]+'–'+points.at(-1)+' · Диапазон: '+fmt(low)+'…'+fmt(high)+' '+series.unit));
  return figure;
}
document.addEventListener('DOMContentLoaded',async()=>{
  const fields=['left','right','begin','finish'];
  const commonOnly=el('pair-common'),swap=el('pair-swap'),reset=el('pair-reset'),exportButton=el('pair-csv');
  const reportLink=el('pair-report-link'),reportNote=el('pair-report-note');
  const clearReportLink=()=>{reportLink.hidden=true;reportLink.removeAttribute('href');reportNote.hidden=true;};
  try {
    await ensureVersion();
    const manifest=await Provenance.validateManifest(await load('data-manifest.json'));
    const verified=await Provenance.get(manifest,'compare.json',root),series=verified.data;
    const valid=(s,y)=>Number.isFinite(s.values[y]);
    const codes=Object.keys(series);
    if(!codes.length)throw Error('Нет рядов в архиве');
    const allYears=Object.values(series).flatMap(s=>Object.keys(s.values).map(Number)).filter(y=>Number.isInteger(y)&&y>=1991&&y<=9999);
    if(!allYears.length)throw Error('Нет годовых наблюдений');
    const last=Math.max(...allYears);
    for(const id of fields.slice(0,2))for(const [code,r] of Object.entries(series))el(id).add(new Option(r.title,code));
    el('left').value=codes.includes('NE.EXP.GNFS.ZS')?'NE.EXP.GNFS.ZS':codes[0];
    el('right').value=codes.includes('NE.IMP.GNFS.ZS')?'NE.IMP.GNFS.ZS':codes[1]||codes[0];
    for(const id of fields.slice(2)){el(id).max=last;el(id).required=true;}
    el('begin').value=1991;el('finish').value=last;restore(fields);
    commonOnly.checked=params.get('paired')==='1';
    el('pair-provenance').textContent='Исходный файл compare.json · целостность проверена SHA-256 · отпечаток манифеста: '+manifest.data_fingerprint;
    function draw(){
      exportButton.disabled=true;exportButton.onclick=null;clearReportLink();
      el('pair-summary').replaceChildren();el('pair-table').replaceChildren();el('pair-coverage').replaceChildren();el('pair-method-warning').textContent='';
      save(fields);
      const url=new URL(location.href);if(commonOnly.checked)url.searchParams.set('paired','1');else url.searchParams.delete('paired');history.replaceState(null,'',url);
      const first=series[el('left').value],second=series[el('right').value],begin=Number(el('begin').value),finish=Number(el('finish').value);
      if(!first||!second||!el('begin').validity.valid||!el('finish').validity.valid||begin>finish){
        el('pair-status').textContent='Проверьте период: целые годы от 1991 до '+last+', начало не позже окончания.';return;
      }
      const years=Array.from({length:finish-begin+1},(_,i)=>begin+i),leftYears=years.filter(y=>valid(first,y)),rightYears=years.filter(y=>valid(second,y)),common=years.filter(y=>valid(first,y)&&valid(second,y));
      const shown=commonOnly.checked?common:years;
      el('pair-status').textContent=common.length?'Совместных наблюдений: '+common.length+' · '+common[0]+'–'+common.at(-1):'За выбранный период общих наблюдений нет.';
      el('pair-method-warning').textContent=first.unit!==second.unit?'Разные единицы: численные уровни не сравниваются напрямую.':'Одинаковые единицы не доказывают сопоставимость: проверьте знаменатели, цены, определения и охват. Графики имеют независимые шкалы.';
      for(const [label,value] of [['Лет в периоде',years.length],['Первый ряд',leftYears.length],['Второй ряд',rightYears.length],['Общие наблюдения',common.length]]){
        const item=node('div','');item.append(node('dt',label),node('dd',String(value)));el('pair-coverage').append(item);
      }
      const headers=['Год',first.title+' ('+first.unit+')',second.title+' ('+second.unit+')'];
      const table=node('table',''),head=table.createTHead().insertRow();
      for(const h of headers){const th=node('th',h);th.scope='col';head.append(th);}
      const body=table.createTBody(),rows=shown.map(y=>[y,valid(first,y)?first.values[y]:'',valid(second,y)?second.values[y]:'']);
      for(const row of rows){const tr=body.insertRow();row.forEach((v,i)=>tr.insertCell().textContent=v===''?'—':i?fmt(v):v);}
      if(shown.length)el('pair-table').append(table);
      for(const [i,s] of [first,second].entries()){
        const box=node('article',''),a=node('a','График и источник'),code=el(fields[i]).value;
        a.href='indicator-'+code+'.html';box.append(node('h2',s.title),node('p',s.unit));
        if(common.length>=2){const delta=s.values[common.at(-1)]-s.values[common[0]];box.append(node('p','Изменение за общий период: '+fmt(delta)+' '+(s.unit.startsWith('%')?'п. п.':s.unit)));}
        const method=node('a','Паспорт методики и ограничения');method.href='data-registry.html?id='+encodeURIComponent('wdi:'+code)+(pinned?'&snapshot='+pinned:'');
        box.append(trend(s,shown),a,node('p',''),method);
        if(shown.some(y=>valid(s,y)))chartTools(box,s.title,s.unit,shown,[{name:s.title,code,values:shown.map(y=>valid(s,y)?s.values[y]:null)}]);
        el('pair-summary').append(box);
      }
      exportButton.disabled=!shown.length;
      if(el('left').value!==el('right').value&&leftYears.length&&rightYears.length&&finish-begin<=2400){
        reportLink.href=DataRegistry.reportHref(['wdi:'+el('left').value,'wdi:'+el('right').value],manifest.data_fingerprint,pinned,{start:String(begin),end:String(finish)});
        reportLink.hidden=false;reportNote.hidden=false;
      }
      const urls=fields.slice(0,2).map(id=>'https://data.worldbank.org/indicator/'+el(id).value+'?locations=RU');
      const policy=commonOnly.checked?'Только общие наблюдения':'Все годы, пропуски не заполнены';
      exportButton.onclick=()=>csv('comparison.csv',[[...headers,'Источник 1','Источник 2','Начало периода','Конец периода','Выборка','Отпечаток манифеста','Файл данных','SHA-256'],...rows.map(r=>[...r,...urls,begin,finish,policy,manifest.data_fingerprint,'compare.json',verified.sha256])],manifest.data_fingerprint);
    }
    el('compare-form').oninput=draw;el('compare-form').onsubmit=e=>{e.preventDefault();draw()};
    swap.onclick=()=>{const left=el('left').value;el('left').value=el('right').value;el('right').value=left;draw()};
    reset.onclick=()=>{el('begin').value=1991;el('finish').value=last;commonOnly.checked=false;draw()};
    swap.disabled=false;reset.disabled=false;draw();
  }catch(e){el('pair-status').textContent='Не удалось загрузить ряды для выбранной версии: '+e.message;exportButton.disabled=true;exportButton.onclick=null;}
});
