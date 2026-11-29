import {searchCatalogs} from "./catalog-search.mjs";
export const topics=Object.freeze(["Инфляция Россия","Производительность труда Россия","Межотраслевой баланс Россия","Инвестиции промышленность Россия","dataset regional economics Russia"]);
export async function refreshKnowledge(previous,contact,{search=searchCatalogs,now=new Date().toISOString()}={}){
 const rows=new Map();
 for(const r of previous?.records||[]){if(typeof r?.url==="string"&&typeof r?.title==="string")rows.set(r.url,r);}
 const coverage=[];
 for(const topic of topics){
  try{const result=await search(topic,contact);coverage.push({topic,providers:result.coverage});
   for(const r of result.sources){const old=rows.get(r.url);rows.set(r.url,{provider:r.provider,title:r.title,url:r.url,description:r.description,limit:r.limit,topics:[...new Set([...(old?.topics||[]),topic])],first_seen:old?.first_seen||now,last_seen:now,classification:r.provider==="datacite"?"dataset_metadata":r.provider==="crossref"?"publication_metadata":"reference_metadata"});}
  }catch{coverage.push({topic,state:"unavailable"});}
 }
 return {schema:1,scope:"public_catalog_metadata",updated_at:now,coverage,records:[...rows.values()].sort((a,b)=>b.last_seen.localeCompare(a.last_seen)||a.url.localeCompare(b.url)).slice(0,2000)};
}
