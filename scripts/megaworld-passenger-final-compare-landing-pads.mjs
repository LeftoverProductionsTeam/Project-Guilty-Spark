import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
const root=process.argv[2],tag='levels/test/timberland/timberland.scenario';
const first=path.join(root,'working','seat-and-pad','readback',tag);
const next=path.join(root,'working','landed-pads','readback',tag);
const a=fs.readFileSync(first),b=fs.readFileSync(next);
assert.equal(a.length,b.length);
function encode(values){const buf=Buffer.alloc(values.length*4);values.forEach((v,i)=>buf.writeFloatBE(v,4*i));return buf;}
const changes=[
  ['Spirit deployment stop radius',[1.8],[2.6]],
  ['Spirit home stop',[1316,563,-12.88],[1317.3,564.5,-12.8]],
  ['Spirit home stop radius',[2.1],[3.2]],
  ['Spirit return zone',[11.5,8.25,4.6],[11.5,9.7,4.6]],
];
const patched=Buffer.from(a);
const readback=changes.map(([field,from,to])=>{
 const original=encode(from),desired=encode(to), matches=[];
 for(let i=44;i+original.length<=a.length;i++){
  if(a.subarray(i,i+original.length).equals(original)&&b.subarray(i,i+desired.length).equals(desired))matches.push(i);
 }
 assert.equal(matches.length,1,field);
 desired.copy(patched,matches[0]);
 return {field,offset:matches[0],from,to};
});
b.copy(patched,40,40,44);
assert.ok(patched.equals(b),'Unrelated compiled bytes changed');
const hash=JSON.parse(fs.readFileSync(path.join(root,'working','landed-pads','candidate-readback.json'),'utf8')).mapSha256;
fs.writeFileSync(path.join(root,'compiled-transport-comparison.json'),JSON.stringify({comparedWith:'46c3372c',thisMapSha256:hash,changes:readback},null,2)+'\n');
console.log(hash,readback);
