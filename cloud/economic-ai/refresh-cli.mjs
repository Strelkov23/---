import {readFile,writeFile,rename,mkdir} from "node:fs/promises";
import {dirname} from "node:path";
import {refreshKnowledge} from "./knowledge-refresh.mjs";
const path="site/data/public-research-knowledge.json",contact=process.env.CATALOG_CONTACT_EMAIL;
if(!contact||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))throw Error("Configure CATALOG_CONTACT_EMAIL");
let previous=null;
try{previous=JSON.parse(await readFile(path,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;}
const next=await refreshKnowledge(previous,contact);
if(!next.coverage.some(c=>c.providers?.some(p=>p.state==="ok")))throw Error("No successful source; retaining previous archive");
await mkdir(dirname(path),{recursive:true});
await writeFile(path+".tmp",JSON.stringify(next,null,2)+"\n");
await rename(path+".tmp",path);
