/* Reproducible batch artifact, not a calibrated model. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const E=require('./calibration-experiment.js'),A=require('./analyst-scenario.js');
const MODEL_FILES=Object.freeze(['analyst-scenario.js','calibration-experiment.js','calibration-grid-publish.js','dynamic-plan.js']);
function modelIdentity(){
 const files=Object.fromEntries(MODEL_FILES.map(n=>[n,crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,n))).digest('hex')]));
 const fingerprint=crypto.createHash('sha256').update(MODEL_FILES.map(n=>n+'\t'+files[n]+'\n').join(''),'ascii').digest('hex');
 return {method:'dynamic-2021-grid-v1',files,fingerprint};
}
function build(raw,built){
 if(!Number.isFinite(Date.parse(built)))throw Error('Invalid timestamp');
 const matrix=JSON.parse(raw);
 if(matrix.names?.length!==19||new Set(matrix.names).size!==19)throw Error('Invalid balance groups');
 const grid=E.screen(matrix,A.defaults,[2,3,4],[2,5,8]);
 return {schema:1,built,mode:'hypothetical_sensitivity',balanceYear:2021,hashes:{'sectors.json':crypto.createHash('sha256').update(raw).digest('hex')},...grid,modelIdentity:modelIdentity(),admission:'not_admitted'};
}
if(require.main===module){
 const folder=process.argv[2],built=process.argv[3];
 if(!folder||!built)throw Error('Specify folder and timestamp');
 const result=build(fs.readFileSync(path.join(folder,'sectors.json')),built);
 fs.writeFileSync(path.join(folder,'calibration-grid.json'),JSON.stringify(result,null,2));
}
module.exports={build,modelIdentity};
