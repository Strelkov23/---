const assert=require('node:assert/strict'),crypto=require('node:crypto');
if(!globalThis.crypto)globalThis.crypto=crypto.webcrypto;
const P=require('./provenance.js');
(async()=>{
 const data=new TextEncoder().encode('{"x":1}'),hash=crypto.createHash('sha256').update(data).digest('hex');
 const files={'a.json':{sha256:hash,bytes:data.length}},m={schema:'1',files,data_fingerprint:crypto.createHash('sha256').update('a.json\t'+hash+'\t'+data.length+'\n').digest('hex')};
 await P.validateManifest(m);assert.equal(await P.verify(m,'a.json',data),hash);
 await assert.rejects(P.verify(m,'a.json',new TextEncoder().encode('{"x":2}')));
 await assert.rejects(P.validateManifest({...m,data_fingerprint:'0'.repeat(64)}));
 assert.equal(P.validPath('../a.json'),false);assert.equal(P.validPath('regional-data/a.json'),true);
 const csv=new TextEncoder().encode('year,value\n2025,1\n'),csvHash=crypto.createHash('sha256').update(csv).digest('hex');
 const combined={...files,'federal-budget.csv':{sha256:csvHash,bytes:csv.length}};
 const canonical=Object.keys(combined).sort().map(k=>k+'\t'+combined[k].sha256+'\t'+combined[k].bytes+'\n').join('');
 const mixed={schema:'1',files:combined,data_fingerprint:crypto.createHash('sha256').update(canonical).digest('hex')};
 await P.validateManifest(mixed);
 assert.equal(P.validPath('federal-budget.csv'),true);
 assert.equal(P.validPath('other.csv'),false);
 assert.equal(P.validPath('../federal-budget.csv'),false);
 for(const name of ['a.json\n','/a.json','regional-data/../a.json','a.txt','https://example.org/a.json'])assert.equal(P.validPath(name),false);
 for(const v of [null,[],{sha256:hash,bytes:true},{sha256:hash,bytes:-1},{sha256:hash,bytes:2**53},{sha256:hash.toUpperCase(),bytes:7},{sha256:hash,bytes:7,extra:1}]){
  await assert.rejects(P.validateManifest({...m,files:{'a.json':v}}));
  await assert.rejects(P.verify({...m,files:{'a.json':v}},'a.json',data));
 }
 await assert.rejects(P.validateManifest({...m,files:[]}));
 const originalFetch=globalThis.fetch;
 try{
  globalThis.fetch=async()=>new Response(csv);
  assert.equal((await P.getBytes(mixed,'federal-budget.csv')).sha256,csvHash);
  await assert.rejects(P.get(mixed,'federal-budget.csv'));
  globalThis.fetch=async()=>new Response('changed');
  await assert.rejects(P.getBytes(mixed,'federal-budget.csv'));

  // Identical concurrent requests share one verification, not mutable buffers.
  let calls=0,release;
  let gate=new Promise(resolve=>{release=resolve});
  globalThis.fetch=async()=>{calls++;await gate;return new Response(data)};
  const a=P.getBytes(m,'a.json'),b=P.getBytes(m,'a.json');
  release();const [ra,rb]=await Promise.all([a,b]);assert.equal(calls,1);
  new Uint8Array(ra.bytes)[0]=0;assert.equal(new Uint8Array(rb.bytes)[0],data[0]);
  // Different content identities must not share results even for the same URL.
  const other=new TextEncoder().encode('{"x":2}'),otherHash=crypto.createHash('sha256').update(other).digest('hex');
  const otherManifest={...m,files:{'a.json':{sha256:otherHash,bytes:other.length}}};
  calls=0;globalThis.fetch=async()=>new Response(++calls===1?data:other);
  const pair=await Promise.all([P.get(m,'a.json'),P.get(otherManifest,'a.json')]);
  assert.equal(calls,2);assert.deepEqual(pair.map(r=>r.data.x),[1,2]);
  // Rejected concurrent requests clear the pending entry and permit retry.
  calls=0;globalThis.fetch=async()=>{calls++;return new Response('broken')};
  const rejected=await Promise.allSettled([P.get(m,'a.json'),P.get(m,'a.json')]);
  assert.equal(calls,1);assert.ok(rejected.every(x=>x.status==='rejected'));
  globalThis.fetch=async()=>{calls++;return new Response(data)};
  assert.equal((await P.get(m,'a.json')).data.x,1);assert.equal(calls,2);
  // Opt-in search cache only: byte budget, independent parsed objects, exact snapshot.
  const reader=P.createReader({maxBytes:14,maxEntry:7,maxEntries:2});
  calls=0;globalThis.fetch=async()=>{calls++;return new Response(data)};
  const first=await reader.get(m,'a.json');first.data.x=999;
  assert.equal((await reader.get(m,'a.json')).data.x,1);assert.equal(calls,1);
  assert.deepEqual(reader.stats(),{entries:1,bytes:7});
  const two={...m,files:{...m.files,'b.json':files['a.json'],'c.json':files['a.json']}};
  await reader.get(two,'b.json');await reader.get(two,'c.json');
  assert.equal(calls,3);assert.deepEqual(reader.stats(),{entries:2,bytes:14});
  await reader.get(two,'a.json');assert.equal(calls,4); // least recently used entry was evicted
  const revised={...otherManifest,data_fingerprint:'f'.repeat(64)};
  globalThis.fetch=async()=>{calls++;return new Response(other)};
  assert.equal((await reader.get(revised,'a.json')).data.x,2);assert.equal(calls,5);
  assert.deepEqual(reader.stats(),{entries:1,bytes:7});
  assert.equal((await reader.get(revised,'a.json','https://example.org/')).data.x,2);assert.equal(calls,6);
  reader.clear();assert.deepEqual(reader.stats(),{entries:0,bytes:0});
  globalThis.fetch=async()=>{calls++;return new Response('broken')};
  await assert.rejects(reader.get(m,'a.json'));assert.equal(reader.stats().entries,0);
  globalThis.fetch=async()=>{calls++;return new Response(data)};
  assert.equal((await reader.get(m,'a.json')).data.x,1);
  const tiny=P.createReader({maxBytes:6,maxEntry:6,maxEntries:1});
  const before=calls;await tiny.get(m,'a.json');await tiny.get(m,'a.json');
  assert.equal(calls-before,2);assert.equal(tiny.stats().bytes,0);
  // Clearing during a read must not repopulate a retired snapshot.
  let finish;const delay=new Promise(resolve=>{finish=resolve});
  reader.clear();globalThis.fetch=async()=>{await delay;return new Response(data)};
  const pending=reader.get(m,'a.json');reader.clear();finish();await pending;
  assert.equal(reader.stats().entries,0);
 }finally{globalThis.fetch=originalFetch}
 console.log('Provenance exact-byte verification passed');
})().catch(e=>{console.error(e);process.exitCode=1});
