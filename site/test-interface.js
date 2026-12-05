const assert=require('node:assert/strict'),I=require('./interface.js');
assert.equal(I.preference(null,null),'simple');
assert.equal(I.preference(null,'professional'),'professional');
assert.equal(I.preference('simple','professional'),'simple');
assert.equal(I.preference('bad','bad'),'simple');
assert.equal(I.matches('Валовой региональный продукт ВРП','Статистика','врп',''),true);
assert.equal(I.matches('Ёмкость','Модели','емкость','Модели'),true);
assert.equal(I.matches('Ёмкость','Модели','емкость','Карты'),false);
console.log('Interface mode and glossary tests passed');
assert.deepEqual(I.filterTools(['Валовой региональный продукт','Региональные инвестиции','Труд'],'регион инвест'),[false,true,false]);
assert.deepEqual(I.filterTools(['А','Б'],''),[true,true]);

assert.equal(I.theme('bogus'),'light');assert.equal(I.effectiveTheme('system',true),'dark');assert.equal(I.effectiveTheme('system',false),'light');assert.equal(I.effectiveTheme('light',true),'light');assert.equal(I.effectiveTheme('dark',false),'dark');

assert.equal(I.preference(null,'analytical'),'analytical');
assert.equal(I.preference('analytical','professional'),'analytical');
assert.equal(I.preference('unknown','analytical'),'analytical');
assert.equal(I.disclosure('simple',true),false);
assert.equal(I.disclosure('analytical',true),true);
assert.equal(I.disclosure('analytical',false),false);
assert.equal(I.disclosure('professional',false),true);
assert.equal(new Set(['simple','analytical','professional'].map(I.description)).size,3);

assert.deepEqual(I.filterTools([{text:'Сценарии',terms:'как проверить выполнимость плана'},{text:'Банки',terms:'кредит'}],'выполнимость плана'),[true,false]);
assert.deepEqual(I.filterTools([{text:'Сценарии',terms:'проверка ресурсов'},'Статистика'],'сценарии ресур'),[true,false]);
console.log('Task-oriented section search preserves existing title matching');

const catalogue=["Новости","Регионы","ВВП",{text:"Предприятия",terms:"финансовая диагностика регионов"},"Банки"];
assert.deepEqual(I.hubVisibility(catalogue,"",false),[true,true,true,false,false]);
assert.deepEqual(I.hubVisibility(catalogue,"",true),[true,true,true,true,true]);
assert.deepEqual(I.hubVisibility(catalogue,"финансовая диагностика",false),[false,false,false,true,false]);
assert.deepEqual(I.hubVisibility(catalogue,"none",true),[false,false,false,false,false]);
assert.deepEqual(I.hubVisibility(catalogue,"   ",false),[true,true,true,false,false]);
console.log("Compact section catalogue preserves full search coverage");

const revision="0123456789abcdef0123456789abcdef01234567";
assert.equal(I.snapshot(revision),revision);
assert.equal(I.snapshot(revision.toUpperCase()),revision.toUpperCase());
for(const bad of [null,undefined,"","../main","a".repeat(39),"g".repeat(40),revision+" "])assert.equal(I.snapshot(bad),"");
console.log("Header search preserves only valid pinned revisions");
