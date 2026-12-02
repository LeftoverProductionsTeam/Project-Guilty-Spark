import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
const [root,label]=process.argv.slice(2);
const tag='levels/test/timberland/timberland.scenario';
const first=path.join(root,'working','field-settlement','readback',tag);
const next=path.join(root,'working',label,'readback',tag);
const a=fs.readFileSync(first),b=fs.readFileSync(next);
assert.equal(a.length,b.length);
function encoded(v){const z=Buffer.alloc(v.length*4);v.forEach((n,i)=>z.writeFloatBE(n,i*4));return z;}
const authorPatch=(from,to)=>({from,to,old:encoded(from),fresh:encoded(to)});
const diffs=[authorPatch([1.8],[2.25]),authorPatch([1313.5,564.25,-8.1],[1317.75,560.8,-7.95])];
const replica=Buffer.from(a);
const offsets=diffs.map(change=>{
  const offsets=[];
  for(let i=44;i+change.old.length<=a.length;i++){
    if(a.subarray(i,i+change.old.length).equals(change.old)&&b.subarray(i,i+change.fresh.length).equals(change.fresh))offsets.push(i);
  }
  assert.equal(offsets.length,1);
  change.fresh.copy(replica,offsets[0]);
  return {offset:offsets[0],from:change.from,to:change.to};
});
b.copy(replica,40,40,44);
assert.ok(b.equals(replica),'The final compiled change touched unrelated scenario bytes');
const prev=JSON.parse(fs.readFileSync(path.join(root,'field-settlement-source-diff.json'),'utf8'));
const pin=JSON.parse(fs.readFileSync(path.join(root,'working',label,'candidate-readback.json'),'utf8'));
const output={...prev,finalCompiledScenario:{before:'41b01aa0',after:pin.mapSha256.slice(0,8),offsets}};
fs.writeFileSync(path.join(root,'final-spirit-scenario-diff.json'),JSON.stringify(output,null,2)+'\n');
console.log(output);
