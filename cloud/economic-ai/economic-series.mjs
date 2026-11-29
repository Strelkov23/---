// Fixed WDI indicators; no user-controlled upstream host or arbitrary URL.
export const INDICATORS=Object.freeze({
 gdp:{code:"NY.GDP.MKTP.CD",unit:"current USD",title:"GDP"},
 growth:{code:"NY.GDP.MKTP.KD.ZG",unit:"annual %",title:"Real GDP growth"},
 inflation:{code:"FP.CPI.TOTL.ZG",unit:"annual %",title:"Consumer price inflation"},
 population:{code:"SP.POP.TOTL",unit:"persons",title:"Population"},
 unemployment:{code:"SL.UEM.TOTL.ZS",unit:"% of labor force",title:"Unemployment (modeled ILO estimate)"},
 investment:{code:"NE.GDI.TOTL.ZS",unit:"% of GDP",title:"Gross capital formation"}
});
export function validateSeries(p){
 if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).sort().join(",")!=="confirm_public_search,country,end,indicator,start"||p.confirm_public_search!==true||!Object.hasOwn(INDICATORS,p.indicator)||typeof p.country!=="string"||!/^[A-Z]{3}$/.test(p.country)||!Number.isInteger(p.start)||!Number.isInteger(p.end)||p.start<1991||p.end>new Date().getUTCFullYear()||p.end<p.start||p.end-p.start>40)throw Error("request");
 return {country:p.country,indicator:p.indicator,start:p.start,end:p.end};
}
export function seriesURL(p){
 const u=new URL("https://api.worldbank.org/v2/country/"+p.country+"/indicator/"+INDICATORS[p.indicator].code);
 u.search=new URLSearchParams({format:"json",date:p.start+":"+p.end,per_page:"100",source:"2"}).toString();return u.href;
}
export function normalizeSeries(p,data){
 const meta=INDICATORS[p.indicator],rows=data?.[1];
 if(!Array.isArray(data)||!Array.isArray(rows)||rows.length>100||Number(data[0]?.pages)>1)throw Error("provider");
 const values=new Map();
 for(const r of rows){
  const year=Number(r?.date);
  if(r?.countryiso3code!==p.country||r?.indicator?.id!==meta.code||!/^\d{4}$/.test(r.date)||year<p.start||year>p.end||values.has(year)||!(r.value===null||typeof r.value==="number"&&Number.isFinite(r.value)))throw Error("provider");
  values.set(year,r.value);
 }
 const observations=Array.from({length:p.end-p.start+1},(_,i)=>({year:p.start+i,value:values.get(p.start+i)??null}));
 return {provider:"worldbank",dataset:"World Development Indicators",country:p.country,indicator:meta.code,title:meta.title,unit:meta.unit,source:"https://data.worldbank.org/indicator/"+meta.code+"?locations="+p.country,observations,available:observations.filter(r=>r.value!==null).length,missing:observations.filter(r=>r.value===null).length,retrieved_at:new Date().toISOString()};
}
export async function fetchSeries(p,{fetcher=globalThis.fetch,signal}={}){
 const ac=new AbortController(),abort=()=>ac.abort(),timer=setTimeout(abort,8000);
 signal?.addEventListener("abort",abort,{once:true});
 try{
  if(signal?.aborted)throw Error("cancelled");
  const r=await fetcher(seriesURL(p),{redirect:"manual",signal:ac.signal,headers:{Accept:"application/json"}});
  if(!r.ok||!r.body)throw Error("provider");
  const reader=r.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let size=0,text="";
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144)throw Error("size");text+=decoder.decode(value,{stream:true});}text+=decoder.decode();}
  finally{try{await reader.cancel();}catch{}reader.releaseLock();}
  if(ac.signal.aborted)throw Error("cancelled");
  return normalizeSeries(p,JSON.parse(text));
 }finally{clearTimeout(timer);signal?.removeEventListener("abort",abort);}
}

 // Compare only like-for-like annual observations; never interpolate gaps.
export function compareSeries(series,first,last){
 const a=series.observations.find(r=>r.year===first),b=series.observations.find(r=>r.year===last);
 if(!a||!b||!Number.isFinite(a.value)||!Number.isFinite(b.value)||last<=first)return null;
 const difference=b.value-a.value,rate=series.unit.includes("%");
 const relative=!rate&&a.value>0&&b.value>=0?100*difference/a.value:null;
 return {first,last,firstValue:a.value,lastValue:b.value,difference:Number.isFinite(difference)?difference:null,differenceUnit:rate?"percentage points":series.unit,relativePercent:Number.isFinite(relative)?relative:null};
}
