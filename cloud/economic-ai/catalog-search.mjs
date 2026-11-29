// Public metadata catalogs only; no arbitrary URLs or model invocations.
const enc=new TextEncoder(),MAX_RESPONSE=262144;
export const CATALOG_PATH="/v1/catalog/search";
export function validateCatalog(payload){
 if(!payload||typeof payload!=="object"||Array.isArray(payload)||Object.keys(payload).sort().join(",")!=="confirm_public_search,query"||payload.confirm_public_search!==true||typeof payload.query!=="string")throw Error("query");
 const q=payload.query.trim();
 if(!q||q.length>240||enc.encode(q).length>1024||/[\p{Cc}\p{Cs}]/u.test(q))throw Error("query");
 return q;
}
export function catalogRequests(query,contact){
 const q=validateCatalog({query,confirm_public_search:true});
 if(typeof contact!=="string"||contact.length>160||!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(contact))throw Error("contact");
 const lang=/\p{Script=Cyrillic}/u.test(q)?"ru":"en";
 const wiki=new URL("https://"+lang+".wikipedia.org/w/api.php");
 wiki.search=new URLSearchParams({action:"query",list:"search",srsearch:q,srnamespace:"0",srlimit:"6",srprop:"snippet",format:"json",formatversion:"2"}).toString();
 const crossref=new URL("https://api.crossref.org/works");
 crossref.search=new URLSearchParams({"query.bibliographic":q,rows:"6",select:"DOI,title,container-title,published,type",mailto:contact}).toString();
 const dc=new URL("https://api.datacite.org/dois");
 dc.search=new URLSearchParams({query:q,"page[size]":"6"}).toString();
 const wb=new URL("https://api.worldbank.org/v2/indicator");
 wb.search=new URLSearchParams({format:"json",per_page:"100",page:"1",source:"2"}).toString();
 return [{provider:"wikipedia",url:wiki.href,lang},{provider:"crossref",url:crossref.href},...(/dataset|data set|набор[а-я]* данн|датасет|datacite/i.test(q)?[{provider:"datacite",url:dc.href}]:[]),...(/world bank|всемирн[а-я]* банк|world development indicators|\bWDI\b/i.test(q)?[{provider:"worldbank",url:wb.href,query:q}]:[])];
}
const clean=(value,n)=>typeof value==="string"?value.replace(/<[^>]{0,500}>/g," ").replace(/[\p{Cc}\p{Cs}]/gu," ").replace(/\s+/gu," ").trim().slice(0,n):"";
export function catalogRows(provider,data,lang,query=""){
 const rows=[],seen=new Set();
 if(provider==="wikipedia"){
  if(!["ru","en"].includes(lang)||!Array.isArray(data?.query?.search)||data.query.search.length>6)throw Error("provider");
  for(const item of data.query.search){
   const title=clean(item?.title,240),id=item?.pageid;
   if(!title||!Number.isSafeInteger(id)||id<1||seen.has(id))continue;
   seen.add(id);
   rows.push({provider,title,url:"https://"+lang+".wikipedia.org/wiki/Special:Redirect/page/"+id,description:clean(item.snippet,500)||"Справочная статья; текст не получен.",limit:"Поисковый фрагмент Wikipedia; полный текст и достоверность не проверены."});
  }
 }else if(provider==="crossref"){
  if(data?.status!=="ok"||!Array.isArray(data?.message?.items)||data.message.items.length>6)throw Error("provider");
  for(const item of data.message.items){
   const doi=typeof item?.DOI==="string"?item.DOI.trim().toLowerCase():"",title=clean(item?.title?.[0],240);
   if(!title||!/^10\.\d{4,9}\/[a-z0-9._;()/:+-]{1,200}$/i.test(doi)||seen.has(doi))continue;
   seen.add(doi);
   const journal=clean(item["container-title"]?.[0],160),year=item.published?.["date-parts"]?.[0]?.[0];
   rows.push({provider,title,url:"https://doi.org/"+doi,description:[journal,Number.isInteger(year)&&year>=1500&&year<=2200?String(year):"",clean(item.type,60)].filter(Boolean).join(" · ")||"Библиографическая запись.",limit:"Метаданные Crossref; аннотация и полный текст не получены."});
  }
 }else if(provider==="datacite"){
  if(!Array.isArray(data?.data)||data.data.length>6)throw Error("provider");
  for(const item of data.data){
   const a=item?.attributes,doi=typeof a?.doi==="string"?a.doi.trim().toLowerCase():"",title=clean(a?.titles?.[0]?.title,240);
   if(!title||!/^10\.\d{4,9}\/[a-z0-9._;()/:+-]{1,200}$/i.test(doi)||seen.has(doi))continue;
   seen.add(doi);
   rows.push({provider,title,url:"https://doi.org/"+doi,description:[clean(a.publisher,160),Number.isInteger(a.publicationYear)&&a.publicationYear>=1500&&a.publicationYear<=2200?String(a.publicationYear):"",clean(a.types?.resourceTypeGeneral,80)].filter(Boolean).join(" · ")||"Библиографическая запись.",limit:"Метаданные DataCite; содержимое набора данных не получено и не проверено."});
  }
 }else if(provider==="worldbank"){
  if(!Array.isArray(data)||!Array.isArray(data[1])||data[1].length>100)throw Error("provider");
  const q=terms(query).filter(x=>!["world","bank","development","indicators","wdi","всемирный","банк"].includes(x));
  for(const item of data[1]){
   const id=item?.id,title=clean(item?.name,240),description=clean(item?.sourceNote,500);
   if(typeof id!=="string"||!/^([A-Z0-9]+\.)+[A-Z0-9]+$/.test(id)||!title||seen.has(id))continue;
   if(q.length&&!q.some(x=>terms(title+" "+description).includes(x)))continue;
   seen.add(id);
   rows.push({provider,title,url:"https://data.worldbank.org/indicator/"+id,description:description||"World Development Indicators",limit:"Официальный каталог Всемирного банка; значения показателя не загружены, охват ограничен первой страницей каталога."});
  }
  return rankCatalogRows(query,rows).slice(0,6);
 }else throw Error("provider");
 return rows;
}
async function boundedJSON(response){
 if(!response.ok||!/^application\/(?:json|vnd\.api\+json)(?:\s*;|$)/i.test(response.headers.get("content-type")||""))throw Error("provider");
 const len=response.headers.get("content-length");if(len!==null&&(!/^\d{1,8}$/.test(len)||Number(len)>MAX_RESPONSE))throw Error("size");
 if(!response.body)throw Error("body");
 const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_RESPONSE)throw Error("size");text+=decoder.decode(value,{stream:true});}
  return JSON.parse(text+decoder.decode());
 }catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
}
// Lexical ranking is a relevance heuristic, not a credibility score.
const terms=value=>[...new Set(value.normalize("NFKC").toLowerCase().replace(/ё/g,"е").match(/[\p{L}\p{N}]+/gu)||[])].filter(x=>x.length>=3||/^\d+$/.test(x));
export function rankCatalogRows(query,rows){
 const q=terms(query);
 return rows.map((row,index)=>{
  const title=new Set(terms(row.title)),description=new Set(terms(row.description));
  const score=q.reduce((n,term)=>n+(title.has(term)?4:0)+(description.has(term)?1:0),0);
  return {row,index,score};
 }).sort((a,b)=>b.score-a.score||a.index-b.index).map(x=>x.row);
}
export async function searchCatalogs(query,contact,{fetcher=globalThis.fetch,signal}={}){
 const run=async spec=>{
  const ac=new AbortController(),abort=()=>ac.abort(),timer=setTimeout(abort,8000);
  signal?.addEventListener("abort",abort,{once:true});
  try{
   if(signal?.aborted)throw Error("cancelled");
   const response=await fetcher(spec.url,{method:"GET",redirect:"manual",signal:ac.signal,headers:{Accept:"application/json","User-Agent":"EconomicReviewCatalog/1.0 ("+contact+")","Api-User-Agent":"EconomicReviewCatalog/1.0 ("+contact+")"}});
   if(ac.signal.aborted)throw Error("cancelled");
   if(response.status===429||response.status===503)return {provider:spec.provider,state:"busy",rows:[]};
   const data=await boundedJSON(response);
   if(ac.signal.aborted)throw Error("cancelled");
   const rows=catalogRows(spec.provider,data,spec.lang,spec.query);
   return {provider:spec.provider,state:rows.length?"ok":"empty",rows};
  }catch{return {provider:spec.provider,state:"unavailable",rows:[]};}
  finally{clearTimeout(timer);signal?.removeEventListener("abort",abort);}
 };
 const parts=await Promise.all(catalogRequests(query,contact).map(run));
 if(signal?.aborted)throw Error("cancelled");
 const sources=[];
 for(let i=0;i<6;i++)for(const p of parts)if(p.rows[i])sources.push(p.rows[i]);
 const unique=sources.filter((row,i)=>sources.findIndex(x=>x.url===row.url)===i);
 const ranked=rankCatalogRows(query,unique).map((row,i)=>({...row,id:"catalog-"+(i+1)}));
 return {scope:"public_catalog_metadata",sources:ranked,coverage:parts.map(p=>({provider:p.provider,state:p.state,count:p.rows.length}))};
}
