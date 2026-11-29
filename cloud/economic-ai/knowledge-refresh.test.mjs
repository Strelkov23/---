import test from "node:test";
import assert from "node:assert/strict";
import {refreshKnowledge,topics} from "./knowledge-refresh.mjs";
test("preserves provenance, merges topics, survives failures",async()=>{
 const source={provider:"crossref",title:"Economics",url:"https://doi.org/10.1234/example",description:"Journal",limit:"Metadata only"};
 const search=async()=>({sources:[source],coverage:[]});
 const first=await refreshKnowledge(null,"test@example.org",{search,now:"2026-01-01T00:00:00Z"});
 assert.equal(first.records.length,1);assert.equal(first.records[0].topics.length,topics.length);
 const next=await refreshKnowledge(first,"test@example.org",{search:async()=>{throw Error("offline")},now:"2026-01-02T00:00:00Z"});
 assert.deepEqual(next.records,first.records);assert.equal(next.coverage.length,topics.length);
});
