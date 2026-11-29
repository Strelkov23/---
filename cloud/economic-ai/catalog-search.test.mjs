import test from "node:test";
import assert from "node:assert/strict";
import {validateCatalog,catalogRequests,catalogRows,searchCatalogs,CATALOG_PATH,rankCatalogRows} from "./catalog-search.mjs";
import {handle,DailyAdmission,ORIGIN} from "./worker.mjs";
const contact="operator@example.org",query="Инфляция & rows=99";
const wiki={query:{search:[{pageid:123,title:"Инфляция",snippet:"<span>Рост цен</span>"}]}};
const crossref={status:"ok",message:{items:[{DOI:"10.1234/Example",title:["Prices"],"container-title":["Journal"],published:{"date-parts":[[2025]]},type:"journal-article"}]}};
const response=data=>new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});
test("strict query and fixed API hosts, encoded parameters",()=>{
 for(const bad of [{query},{query,confirm_public_search:1},{query,confirm_public_search:true,url:"https://x.org"},{query:"a\nb",confirm_public_search:true},{query:"x".repeat(241),confirm_public_search:true}])assert.throws(()=>validateCatalog(bad));
 const req=catalogRequests(query,contact);
 assert.deepEqual(req.map(x=>new URL(x.url).hostname),["ru.wikipedia.org","api.crossref.org"]);
 assert.equal(new URL(req[0].url).searchParams.get("srsearch"),query);
 assert.equal(new URL(req[1].url).searchParams.get("rows"),"6");
 assert.throws(()=>catalogRequests(query,"not-email"));
});
test("provider normalization, provenance and deduplication",()=>{
 const a=catalogRows("wikipedia",wiki,"ru"),b=catalogRows("crossref",crossref);
 assert.equal(a[0].description,"Рост цен");assert.match(a[0].url,/\/123$/);
 assert.equal(b[0].url,"https://doi.org/10.1234/example");
 assert.match(b[0].limit,/полный текст не получены/);
 const broken={status:"ok",message:{items:[{DOI:"https://evil.org",title:["X"]}]}};
 assert.deepEqual(catalogRows("crossref",broken),[]);
});
test("independent provider results and no redirects",async()=>{
 const calls=[];
 const result=await searchCatalogs(query,contact,{fetcher:async(url,opts)=>{calls.push(url);assert.equal(opts.redirect,"manual");return response(url.includes("wikipedia")?wiki:crossref);}});
 assert.equal(calls.length,2);assert.equal(result.scope,"public_catalog_metadata");assert.deepEqual(result.sources.map(x=>x.id),["catalog-1","catalog-2"]);
 const partial=await searchCatalogs(query,contact,{fetcher:async url=>url.includes("wikipedia")?response(wiki):new Response("",{status:429})});
 assert.equal(partial.sources.length,1);assert.equal(partial.coverage[1].state,"busy");
 const failed=await searchCatalogs(query,contact,{fetcher:async()=>new Response("",{status:302,headers:{Location:"https://evil.org"}})});
 assert.equal(failed.sources.length,0);assert.ok(failed.coverage.every(x=>x.state==="unavailable"));
});
test("bounded response and cancellation",async()=>{
 const large=await searchCatalogs(query,contact,{fetcher:async()=>new Response("x".repeat(262145),{headers:{"Content-Type":"application/json"}})});
 assert.ok(large.coverage.every(x=>x.state==="unavailable"));
 const ac=new AbortController();ac.abort();let calls=0;
 await assert.rejects(()=>searchCatalogs(query,contact,{signal:ac.signal,fetcher:async()=>{calls++;return response(wiki);}}));
 assert.equal(calls,0);
});
test("separate admission counters and global spacing",async()=>{
 const data=new Map(),storage={transaction:async f=>f({get:async k=>data.get(k),put:async(k,v)=>data.set(k,v)})};
 const obj=new DailyAdmission({storage},{DAILY_REQUEST_LIMIT:"1",DAILY_CATALOG_LIMIT:"2"}),req=p=>new Request("https://internal"+p,{method:"POST"});
 assert.equal((await obj.fetch(req("/admit"))).status,204);
 assert.equal((await obj.fetch(req("/admit"))).status,429);
 assert.equal((await obj.fetch(req("/admit-catalog"))).status,204);
 assert.equal((await obj.fetch(req("/admit-catalog"))).status,429);
 assert.equal(data.get("daily").used,1);assert.equal(data.get("catalog_daily").used,1);
 data.get("catalog_daily").last=Date.now()-2000;
 assert.equal((await obj.fetch(req("/admit-catalog"))).status,204);
 data.get("catalog_daily").last=Date.now()-2000;
 assert.equal((await obj.fetch(req("/admit-catalog"))).status,429);
});
test("disabled route and rejection before external fetch or inference",async()=>{
 const req=(origin=ORIGIN,body={query,confirm_public_search:true})=>new Request("https://worker.example.org"+CATALOG_PATH,{method:"POST",headers:{Origin:origin,"Content-Type":"application/json","CF-Connecting-IP":"192.0.2.1"},body:JSON.stringify(body)});
 let admissions=0;const env={ENABLE_CATALOG_SEARCH:"1",DAILY_CATALOG_LIMIT:"40",CATALOG_CONTACT:contact,IP_LIMIT:{limit:async p=>{assert.equal(p.key,"catalog:192.0.2.1");return {success:true};}},ADMISSION:{idFromName:x=>x,get:()=>({fetch:async(url)=>{admissions++;assert.match(url,/admit-catalog$/);return new Response(null,{status:429});}})},AI:{run:()=>{throw Error("must not infer");}}};
 assert.equal((await handle(req(),{...env,ENABLE_CATALOG_SEARCH:"0"})).status,404);
 assert.equal((await handle(req("https://other.example"),env)).status,403);
 assert.equal((await handle(req(ORIGIN,{query}),env)).status,400);
 assert.equal(admissions,0);
 assert.equal((await handle(req(),env)).status,429);assert.equal(admissions,1);
});

test("catalog ranking prefers title matches and preserves ties",()=>{
 const a={title:"Обзор",description:"Инфляция"},b={title:"Инфляция России",description:""},c={title:"ИНФЛЯЦИЯ",description:""};
 assert.deepEqual(rankCatalogRows("инфляция",[a,b,c]),[b,c,a]);
 assert.deepEqual(rankCatalogRows("неизвестное",[a,b,c]),[a,b,c]);
 assert.deepEqual(rankCatalogRows("расчёт",[{title:"Расчет",description:"" },a]).map(x=>x.title),["Расчет","Обзор"]);
});

test("World Bank indicator metadata is opt-in by query and never treated as values",()=>{
 const req=catalogRequests("World Bank GDP",contact);
 assert.equal(new URL(req[2].url).hostname,"api.worldbank.org");
 const data=[{page:1},[{id:"NY.GDP.MKTP.CD",name:"GDP (current US$)",sourceNote:"Gross domestic product"},{id:"SP.POP.TOTL",name:"Population",sourceNote:"Population total"}]];
 const rows=catalogRows("worldbank",data,undefined,"World Bank GDP");
 assert.equal(rows.length,1);assert.match(rows[0].url,/NY.GDP.MKTP.CD$/);assert.match(rows[0].limit,/значения показателя не загружены/);
});

test("DataCite dataset discovery and DOI deduplication",async()=>{
 const q="dataset inflation",req=catalogRequests(q,contact);
 assert.equal(new URL(req[2].url).hostname,"api.datacite.org");
 const dc={data:[{attributes:{doi:"10.1234/EXAMPLE",titles:[{title:"Prices dataset"}],publisher:"Archive",publicationYear:2024,types:{resourceTypeGeneral:"Dataset"}}}]};
 const rows=catalogRows("datacite",dc);
 assert.equal(rows[0].url,"https://doi.org/10.1234/example");
 assert.match(rows[0].limit,/не получено/);
 const result=await searchCatalogs(q,contact,{fetcher:async url=>response(url.includes("datacite")?dc:url.includes("crossref")?crossref:wiki)});
 assert.equal(result.sources.filter(x=>x.url===rows[0].url).length,1);
 assert.equal(result.coverage.length,3);
});

test("DataCite JSON API media type is accepted",async()=>{
 const result=await searchCatalogs("dataset inflation",contact,{fetcher:async url=>url.includes("datacite")?new Response(JSON.stringify({data:[{attributes:{doi:"10.1234/dataset",titles:[{title:"Inflation dataset"}]}}]}),{headers:{"Content-Type":"application/vnd.api+json; charset=utf-8"}}):response(url.includes("crossref")?crossref:wiki)});
 assert.equal(result.coverage.find(x=>x.provider==="datacite").state,"ok");
 assert.ok(result.sources.some(x=>x.provider==="datacite"));
});
