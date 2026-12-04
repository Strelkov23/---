const assert=require('node:assert/strict');
const R=require('./regional-disparities.js');
let s=R.stats([1,2,3,4]);assert.equal(s.median,2.5);assert.equal(s.p10,1.3);assert.equal(s.p90,3.7);assert.equal(s.gini,.25);
assert.equal(R.stats([0,0]).gini,null);assert.equal(R.stats([-1,2]).cv,null);assert.ok(Math.abs(R.stats([0,1,2]).ratio-9)<1e-10);
const rows=[{region:'г. Москва',year:2020,value:1},{region:'Санкт-Петербург',year:2020,value:2},{region:'Российская Федерация',year:2020,value:3},{region:'Архангельская область',year:2020,value:4},{region:'Ненецкий автономный округ',year:2020,value:5},{region:'Москва',year:2021,value:6}];
assert.equal(R.sample(rows.filter(r=>r.year===2020)).out.size,3);assert.equal(R.panel(rows,[2020,2021],true).common,1);assert.equal(R.panel(rows,[2020,2021],true).years[0].stats.n,1);
assert.equal(R.sample([{region:'Москва',value:1},{region:'г. Москва',value:2}]).out.size,0);
assert.equal(R.pearson([{x:1,y:2},{x:2,y:4},{x:3,y:6}]),1);assert.equal(R.pearson([{x:1,y:2},{x:1,y:4},{x:1,y:6}]),null);
// Standard Spearman correlation on synthetic paired observations.
{
 const pairs=(x,y)=>x.map((v,i)=>({x:v,y:y[i]}));
 assert.equal(R.spearman(pairs([1,2,3],[10,100,1000])),1);
 assert.equal(R.spearman(pairs([1,2,3],[1000,100,10])),-1);
 assert.ok(Math.abs(R.spearman(pairs([1,1,3],[1,2,3]))-Math.sqrt(.75))<1e-12);
 assert.equal(R.spearman(pairs([1,1,1],[1,2,3])),null);
 assert.equal(R.spearman(pairs([1,2],[1,2])),null);
 assert.equal(R.spearman(pairs([1,NaN,3],[1,2,3])),null);
 const shuffled=pairs([1,3,2,1],[2,4,3,1]);
 assert.equal(R.spearman(shuffled),R.spearman([...shuffled].reverse()));
}
console.log('Regional dispersion tests passed');

// Synthetic panel: preserve year order, duplicate years, missing observations
// and conservative exclusion rules when replacing repeated archive scans.
{
 const input=[...rows,{region:'г. Москва',year:2021,value:8},{region:'Томская область',year:2021,value:0},{region:'Санкт-Петербург',year:2021,value:null},{region:'Томская область',year:2020,value:7}];
 const reference=(data,years,balanced)=>{
  const sets=years.map(y=>R.sample(data.filter(r=>r.year===y)));
  const ids=sets.length?[...sets[0].out.keys()].filter(id=>sets.every(s=>s.out.has(id))):[];
  return {common:ids.length,years:sets.map((s,i)=>{const entries=[...s.out.entries()].filter(([id])=>!balanced||ids.includes(id));return {year:years[i],entries,excluded:s.excluded,ambiguous:s.ambiguous,stats:R.stats(entries.map(([,r])=>r.value))}})};
 };
 for(const years of [[],[2020],[2021,2020],[2020,2021,2020],[2021,2022],[2022]])for(const balanced of [true,false])assert.deepEqual(R.panel(input,years,balanced),reference(input,years,balanced));
 console.log('Regional panels: indexed scan matches reference for incomplete and balanced samples');
}

// Synthetic matched endpoints: exclude missing, overlapping and ambiguous territories.
{
 const input=[
  {region:'Москва',year:2020,value:10},{region:'г. Москва',year:2022,value:15},
  {region:'Томская область',year:2020,value:5},{region:'Томская область',year:2022,value:0},
  {region:'Санкт-Петербург',year:2020,value:8},{region:'Санкт-Петербург',year:2021,value:20},
  {region:'Омская область',year:2022,value:3},
  {region:'Кемеровская область',year:2020,value:1},{region:'Кемеровская область - Кузбасс',year:2020,value:2},{region:'Кемеровская область',year:2022,value:4},
  {region:'Российская Федерация',year:2020,value:200},{region:'Российская Федерация',year:2022,value:300}
 ];
 const p=R.pairedChange(input,2020,2022);
 assert.equal(p.pairs.length,2);
 assert.deepEqual(p.pairs.map(r=>r.change),[5,-5]);
 assert.equal(p.firstCount,3);assert.equal(p.lastCount,4);
 assert.equal(p.firstAmbiguous,1);assert.equal(p.firstExcluded,3);
 assert.equal(p.changeStats.median,0);
 assert.equal(R.pairedChange(input,2021,2022).changeStats,null);
 assert.throws(()=>R.pairedChange(input,2022,2020));
 assert.throws(()=>R.pairedChange(input,2020,2020));
 console.log('Matched endpoint changes preserve observed zero and exclude unmatched regions');
}
