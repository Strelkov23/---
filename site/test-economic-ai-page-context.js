const assert=require('node:assert/strict');const core=require('./economic-ai-page-context.js');(function checks(c,assert){
 const num=(value,extra={})=>({tagName:"INPUT",type:"number",value,...extra});
 const sel=(value,textContent)=>({tagName:"SELECT",value,selectedOptions:[{textContent}]});
 const map={left:sel("A","ВВП"),begin:num("2020"),finish:num("2025"),password:{tagName:"INPUT",type:"password",value:"secret"}};
 const r=c.capture("compare.html",id=>map[id]);assert(r.length===3);assert(r[0].value==="ВВП");assert(r.every(x=>x.id!=="password"));assert(c.capture("unknown.html",id=>map[id]).length===0);assert(c.capture("compare.html",id=>id==="begin"?num("NaN"):null).length===0);assert(c.capture("compare.html",id=>id==="begin"?num("2020",{disabled:true}):null).length===0);assert(c.capture("scenario.html",id=>id==="repro-growth"?num("3"):null)[0].kind==="scenario_assumption");assert(c.capture("scenario.html",id=>id==="dyn-laborEnabled"?{tagName:"INPUT",type:"checkbox",checked:true}:null)[0].value==="Да");assert(c.note("Вопрос",{heading:"Раздел",parameters:r},[],"abc","Текст").includes("Черновик ИИ"));assert(!c.note("Вопрос",{heading:"Раздел"},[],"abc","").includes("Черновик ИИ"));
})(core,assert.ok);const newsControls={
 'news-geo-region':['RU-TOM','Томская область (2)'],
 'news-geo-days':['7','7 дней'],
 'news-geo-kind':['industry','Производство и технологии'],
 'news-geo-topic':['','Все темы'],
 'news-geo-source':['except-legal-portal','Все, кроме портала правовых актов'],
 'news-geo-rule':['region','Только явные названия регионов']
};
const parameters=core.capture('news-map.html',id=>{
 const [value,textContent]=newsControls[id];
 return {tagName:'SELECT',value,selectedOptions:[{textContent}]};
});
assert.deepEqual(parameters.map(p=>p.value),Object.values(newsControls).map(pair=>pair[1]));
assert.ok(parameters.every(p=>p.kind==='selection'));
assert.ok(core.note('Обзор',{heading:'Карта новостей',parameters},[],'abc','').includes('Источник публикаций: Все, кроме портала правовых актов'));
console.log('Page context checks passed');
