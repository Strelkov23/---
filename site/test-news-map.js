const assert=require('node:assert/strict'),N=require('./news-map.js'),M=require('./regional-map.js');
const d=N.dictionary(M.regionNames()),codes=s=>N.mentions(s,d).map(x=>x.code);
assert.deepEqual(codes('Новый завод в Кемеровской области'),['RU-KEM']);
assert.deepEqual(codes('Инвестиции в Краснодарском крае'),['RU-KDA']);
assert.deepEqual(codes('В Москве и Татарстане обсудили инвестиции').sort(),['RU-MOW','RU-TA']);
assert.deepEqual(codes('Московская компания и Алтайский край'),['RU-ALT']);
assert.deepEqual(codes('Республика Алтай'),['RU-AL']);
assert.deepEqual(codes('Общероссийский индекс промышленности'),[]);
assert.deepEqual(codes('Белгородский завод'),[]);
assert.deepEqual(codes('В Ленинградской области'),['RU-LEN']);
const rows=[{published:'2026-11-24',url:'https://a.test/1',title:'Москва',topics:'Промышленность'},{published:'2026-11-18',url:'https://a.test/2',title:'Татарстан',topics:'Промышленность · Инвестиции'},{published:'2026-11-17',url:'https://a.test/3',title:'Москва',topics:'Промышленность'},{published:'2026-11-25',url:'https://a.test/4',title:'Москва',topics:'Промышленность'}];
assert.equal(N.windowRows(rows,'2026-11-24',7,'Промышленность','').length,2);
assert.equal(N.windowRows(rows,'2026-11-24',7,'Инвестиции','').length,1);
assert.equal(N.windowRows([...rows,rows[0]],'2026-11-24',7,'','москва').length,1);
console.log('Regional news mapping and calendar tests passed');
assert.deepEqual(codes('В Ямало-Ненецком автономном округе'),['RU-YAN']);

const old={built:'2026-11-23T08:00:00Z',data_fingerprint:'a'},fresh={built:'2026-11-24T08:00:00Z',data_fingerprint:'b'};
assert.equal(N.updateState(null,old),'initial');
assert.equal(N.updateState(old,{...old}),'unchanged');
assert.equal(N.updateState(old,fresh),'new');
assert.throws(()=>N.updateState(fresh,old));
assert.throws(()=>N.updateState(old,{...old,data_fingerprint:'c'}));
assert.throws(()=>N.updateState(old,{built:'bad'}));

assert.deepEqual(codes('В Казани открылась выставка'),['RU-TA']);
assert.deepEqual(codes('В Екатеринбурге и Владивостоке'),['RU-SVE','RU-PRI']);
assert.equal(N.mentions('В Казани',d,false).length,0);
assert.equal(N.mentions('В Казани',d)[0].rule,'city');
assert.equal(N.mentions('Казань и Татарстан',d)[0].rule,'region');
assert.deepEqual(codes('В Ростове-на-Дону'),['RU-ROS']);
assert.equal(N.windowRows(rows,'2026-11-24',1,'','').length,1);
assert.equal(N.windowRows(rows,'2026-11-24',3,'','').length,1);
assert.deepEqual([...N.addedUrls(rows.slice(0,2),rows)],['https://a.test/3','https://a.test/4']);
assert.deepEqual(codes('Московская компания'),[]);

assert.deepEqual(codes('Промышленность в Томске и Омске').sort(),['RU-OMS','RU-TOM']);
assert.deepEqual(codes('Производство в Пензе и Ульяновске').sort(),['RU-PNZ','RU-ULY']);
assert.deepEqual(codes('Томский завод открыл филиал'),[]);
assert.equal(N.mentions('В Томске',d,false).length,0);

const tagged={matches:[{code:'RU-TOM'}]}, untagged={matches:[]};
const articles=[tagged,untagged], groups=new Map([['RU-TOM',[tagged]]]);
assert.deepEqual(N.selectRows(articles,groups,''),[tagged]);
assert.deepEqual(N.selectRows(articles,groups,'unmapped'),[untagged]);
assert.deepEqual(N.selectRows(articles,groups,'RU-TOM'),[tagged]);
assert.deepEqual(N.selectRows(articles,groups,'RU-OMS'),[]);

const cached=N.cachedMentions(d), headline='В Томске и Татарстане обсудили инвестиции';
for(const cities of [true,false,true]){
 assert.deepEqual(cached(headline,cities),N.mentions(headline,d,cities));
}

const sourced=rows.map((row,index)=>({...row,source:index===1?'Росстат':'Минфин'}));
assert.deepEqual(N.windowRows(sourced,'2026-11-24',7,'Инвестиции','татар','Росстат'),[sourced[1]]);
assert.deepEqual(N.windowRows(sourced,'2026-11-24',7,'Инвестиции','','Минфин'),[]);

const legalPortal={...sourced[0],source:'Официальное опубликование правовых актов'};
assert.deepEqual(N.windowRows([legalPortal,...sourced],'2026-11-24',7,'','','except-legal-portal'),[sourced[0],sourced[1]]);
assert.deepEqual(N.selectRows(articles,groups,'all'),articles);

const typed=[{topics:'Транспорт · Банки'},{topics:'АПК'},{topics:'Промышленность и АПК'},{topics:'Новая тема'}];
assert.deepEqual(N.rankedKinds(typed).map(([k,n])=>[k.id,n]),[['industry',2],['other',1],['logistics',1]]);
assert.deepEqual(N.rankedKinds([]),[]);

assert.deepEqual(codes('Компенсация затрат Дагестана и Чечни').sort(),['RU-CE','RU-DA']);
assert.equal(N.checkFor('Промышленное производство выросло').id,'industry');
assert.equal(N.checkFor('В Карелии запустили производство').id,'facility');
assert.equal(N.checkFor('Новые инвестиции в технологическое развитие').id,'investment');
assert.equal(N.checkFor('Правительство выделило дополнительное финансирование').id,'budget');
assert.equal(N.checkFor('Средняя зарплата в Москве').id,'wage');
assert.equal(N.checkFor('Рост реальных зарплат').series,undefined);
assert.equal(N.checkFor('Региональный форум откроется в мае'),undefined);
assert.equal(N.checkFor('Корректировка тарифов ООО «Восточная Инвестиционная Газовая Компания»'),undefined);
assert.equal(N.checkFor('Инвестиционный форум пройдёт в Москве'),undefined);
assert.equal(N.checkFor('Соглашение о реализации инвестиционного проекта').id,'investment');
assert.equal(N.checkFor('Выделенные трамвайные маршруты сохранят'),undefined);
assert.equal(N.checkFor('Компания выделила ИИ в отдельное направление'),undefined);
assert.equal(N.checkFor('На ремонт дорог выделено 300 млн рублей').id,'budget');
assert.equal(N.checkFor('Тарифы открытого акционерного общества «Сахарный завод»'),undefined);
assert.equal(N.checkFor('Открытое горение ликвидировали на производстве'),undefined);
assert.equal(N.checkFor('В городе открыли новый завод').id,'facility');
assert.equal(N.checkFor('Завод открыли в мае').id,'facility');
assert.equal(N.checkFor('Открыта мемориальная доска в честь юбилея завода'),undefined);
