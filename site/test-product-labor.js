const assert=require("node:assert/strict"),P=require("./product-labor.js");
const m={schema:1,year:2021,products:[{code:"a",name:"A",output:100},{code:"b",name:"B",output:200}],L:[[1.2,.3],[.4,1.1]]};
const rows=[{code:"a",year:2021,output:100,hours:1000,input_kind:"documented_input",source:"test"},{code:"b",year:2021,output:200,hours:4000,input_kind:"assumption",source:"test"}];
const r=P.calculate(m,rows);
assert.equal(r.rows[0].direct,10);
assert.equal(r.rows[0].full,20);
assert.equal(r.rows[0].indirect,10);
assert.ok(Math.abs(r.rows[1].full-25)<1e-10);
assert.throws(()=>P.calculate(m,rows.slice(0,1)));
assert.throws(()=>P.calculate(m,[rows[0],{...rows[1],hours:null}]));
assert.throws(()=>P.calculate(m,[rows[0],{...rows[1],output:201}]));
assert.throws(()=>P.calculate(m,[rows[0],{...rows[1],source:""}]));
assert.equal(P.calculate(m,rows.map(r=>({...r,hours:0}))).rows[0].full,0);
console.log("Product labor checks passed");

assert.equal(r.result_kind,"conditional_calculation_not_official");
assert.equal(r.contains_assumptions,true);
assert.throws(()=>P.calculate(m,[rows[0],{...rows[1],input_kind:""}]));
assert.equal(P.calculate(m,rows.map(r=>({...r,input_kind:"documented_input"}))).contains_assumptions,false);
