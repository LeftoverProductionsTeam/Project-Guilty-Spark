import assert from 'node:assert/strict';
import { matchLocalShaderTextures } from '../src/shaderTextureMatching.ts';
const shader={id:10,class:'senv',path:'levels/test/shaders/stone',references:[{class:'bitm',label:'Base map',targetId:15}]};
const bitm={id:15,class:'bitm',path:'levels/test/bitmaps/stone_base',references:[]};
const fallback={id:20,class:'senv',path:'levels/test/shaders/metal',references:[]};
const inspection={tags:[shader,bitm,fallback]};
let result=matchLocalShaderTextures(inspection,[10,20],[{name:'stone_base.dds',size:500},{name:'metal.png',size:800}]);
assert.equal(result.assignments.length,2);
assert.deepEqual(result.assignments.map(x=>x.method),['bitmap-dependency','shader-basename']);
result=matchLocalShaderTextures(inspection,[10],[{name:'stone.dds',size:200}]);
assert.equal(result.assignments.length,0); // never fall back to shader if known bitmap differs
result=matchLocalShaderTextures(inspection,[10],[{name:'stone_base.dds',size:200},{name:'stone_base.png',size:200}]);
assert.equal(result.assignments.length,0);assert.match(result.skipped[0].reason,/Ambiguous/);
result=matchLocalShaderTextures({tags:[{...shader,references:[{class:'bitm',label:'Detail map',targetId:15},{class:'bitm',label:'Second map',targetId:16}]},bitm,{id:16,class:'bitm',path:'elsewhere',references:[]}]},[10],[{name:'stone_base.dds',size:200}]);
assert.equal(result.assignments.length,0);
assert.match(result.skipped[0].reason,/base map/);
result=matchLocalShaderTextures({tags:[{...shader,references:[{class:'bitm',label:'Bump map',targetId:15}]} ,bitm]},[10],[{name:'stone_base.dds',size:200}]);
assert.equal(result.assignments.length,0);
assert.throws(()=>matchLocalShaderTextures(inspection,[10],Array(257).fill({name:'x.dds',size:1})),/256/);
assert.equal(matchLocalShaderTextures(inspection,[10],[{name:'stone_base.dds',size:0}]).assignments.length,0);
result=matchLocalShaderTextures(inspection,[10],[{name:'stone_base.dds',size:200,webkitRelativePath:'local/levels/test/bitmaps/stone_base.dds'}]);
assert.equal(result.assignments[0].expectedPath,'levels/test/bitmaps/stone_base');
// Two identical basenames in different imported tag folders must not share one guessed file.
const duplicateBitmap={...bitm,id:16,path:'different/path/stone_base'};
result=matchLocalShaderTextures({tags:[shader,bitm,duplicateBitmap]},[10],[{name:'stone_base.dds',size:200}]);
assert.equal(result.assignments.length,0);
assert.match(result.skipped[0].reason,/Shared basename/);
result=matchLocalShaderTextures({tags:[shader,bitm,duplicateBitmap]},[10],[{name:'stone_base.dds',size:200,webkitRelativePath:'mine/levels/test/bitmaps/stone_base.dds'}]);
assert.equal(result.assignments.length,1);
const duplicateShader={...fallback,id:22,path:'other/place/metal'};
result=matchLocalShaderTextures({tags:[...inspection.tags,duplicateShader]},[20,22],[{name:'metal.png',size:200}]);
assert.equal(result.assignments.length,0);
const resolved = { ...shader, primaryBitmapStatus: 'resolved' };
const shared = { ...resolved, id: 11, class: 'soso', path: 'objects/stone',
  references: [{ class: 'bitm', label: 'Diffuse map', targetId: 15 }] };
const other = { ...shared, id: 12, path: 'objects/another',
  references: [{ class: 'bitm', label: 'Diffuse map', targetId: 16 }] };
const left = { name: 'stone_base.dds', size: 200, webkitRelativePath: 'Root/LEVELS/test/bitmaps/stone_base.dds' };
const right = { ...left, webkitRelativePath: 'Root\\different\\path\\stone_base.dds' };
const tags = [resolved, shared, other, bitm, duplicateBitmap];
result = matchLocalShaderTextures({tags}, [12, 10, 11, 10], [left, right]);
assert.deepEqual(result.assignments.map(m => [m.shaderTagId, m.fileIndex]), [[12, 1], [10, 0], [11, 0]]);
assert.deepEqual(result.skipped, []);
assert.deepEqual(matchLocalShaderTextures({tags}, [10, 12], [left]).assignments.map(m => m.shaderTagId), [10]);
assert.equal(matchLocalShaderTextures({tags}, [10], [left, {...left, webkitRelativePath:'second/'+left.webkitRelativePath}]).assignments.length, 0);
assert.deepEqual(matchLocalShaderTextures({tags}, [10], [{...left,name:'foreign.dds'}]).assignments, []);
assert.deepEqual(matchLocalShaderTextures({tags:[{...resolved,references:[...resolved.references,...other.references]},
  bitm,duplicateBitmap]}, [10], [left,right]).assignments, []);

// Neither a legacy shader name nor one good reference can hide a bad primary.
const primary = shader.references[0];
for (const broken of [
  {...shader, references:[{...primary,targetId:999}]},
  {...shader, references:[{...primary,class:'snd!'}]},
  {...shader, references:[{...primary,targetId:20}]},
  {...shader, references:[{...primary,label:'Detail map',targetId:999}]},
  {...resolved, references:[]},
  {...resolved, references:[primary,{...primary,targetId:999}]},
  {...resolved, references:[primary,{...primary,class:'snd!'}]},
  {...resolved, references:[primary,{...primary,targetId:16}]},
  {...resolved, class:'snd!'},
]) {
  result = matchLocalShaderTextures({tags:[broken,bitm,fallback]}, [10], [left,{name:'stone.png',size:10}]);
  assert.deepEqual(result.assignments, []);
  assert.equal(result.skipped.length, 1);
}
for (const conflict of [
  {...bitm,id:16,path:bitm.path.toUpperCase()}, {...bitm,path:'duplicate/id'},
  {...shader,id:21}, {...shader,path:'duplicate/shader'},
]) assert.deepEqual(matchLocalShaderTextures({tags:[resolved,bitm,conflict]}, [10], [left]).assignments, []);

// Preserve the stronger folder match in either order. Two equally strong
// unrelated claims cannot use a single image, including nested folder suffixes.
const unrelated = { ...fallback, path:'unrelated/stone_base' };
for (const ids of [[10,20],[20,10]]) {
  const mixed = { tags:[resolved,bitm,unrelated] };
  assert.deepEqual(matchLocalShaderTextures(mixed, ids, [left]).assignments.map(m => m.shaderTagId), [10]);
  assert.deepEqual(matchLocalShaderTextures(mixed, ids, [{name:left.name,size:10}]).assignments, []);
  const nested = { ...unrelated, path:'bitmaps/stone_base' };
  assert.deepEqual(matchLocalShaderTextures({tags:[resolved,bitm,nested]}, ids, [left]).assignments, []);
}
console.log('PASS: exact shader and bitmap matching, shared primary attribution and conflicting claim rejection');
