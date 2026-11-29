import test from "node:test";
import assert from "node:assert/strict";
import {validateSeries,seriesURL,normalizeSeries,fetchSeries,compareSeries} from "./economic-series.mjs";
const p=validateSeries({country:"RUS",indicator:"growth",start:2020,end:2022,confirm_public_search:true});
const row=(date,value)=>({countryiso3code:"RUS",indicator:{id:"NY.GDP.MKTP.KD.ZG"},date,value});
test("fixed URL and strict request",()=>{assert.equal(new URL(seriesURL(p)).hostname,"api.worldbank.org");assert.throws(()=>validateSeries({...p,confirm_public_search:true,country:"../"}));assert.throws(()=>validateSeries({...p,confirm_public_search:true,indicator:"constructor"}));});
test("missing is not zero, negative and zero preserved",()=>{const r=normalizeSeries(p,[{pages:1},[row("2022",0),row("2020",-2)]]);assert.deepEqual(r.observations,[{year:2020,value:-2},{year:2021,value:null},{year:2022,value:0}]);assert.equal(r.missing,1);assert.throws(()=>normalizeSeries(p,[{pages:1},[row("2020",1),row("2020",2)]]));});
test("fetch uses fixed URL and rejects redirects",async()=>{const r=await fetchSeries(p,{fetcher:async(url,opts)=>{assert.equal(opts.redirect,"manual");return new Response(JSON.stringify([{pages:1},[row("2020",1)]]));}});assert.equal(r.available,1);await assert.rejects(()=>fetchSeries(p,{fetcher:async()=>new Response(null,{status:302})}));});

test("comparison respects units, gaps and zero bases",()=>{
 const r=normalizeSeries(p,[{pages:1},[row("2020",-2),row("2022",3)]]);
 assert.equal(compareSeries(r,2020,2022).difference,5);
 assert.equal(compareSeries(r,2020,2022).differenceUnit,"percentage points");
 assert.equal(compareSeries(r,2020,2022).relativePercent,null);
 assert.equal(compareSeries(r,2020,2021),null);
});
