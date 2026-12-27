import assert from 'node:assert/strict';
import {MAX_OWNED_PREVIEWS_PER_CLICK,materialPreviewBatch,remainingMaterialTasks,planOwnedMaterialPreviews} from '../src/ownedMaterialBatch.ts';
const h = 'b'.repeat(64);
const inspection={sha256:h,header:{version:7,engine:'Halo CE'},tags:[
  {id:10,class:'senv',path:'levels/a/shaders/metal',primaryBitmapStatus:'resolved',references:[{label:'Base map',class:'bitm',targetId:100}]},
  {id:11,class:'soso',path:'vehicles/ghost',primaryBitmapStatus:'resolved',references:[{label:'Diffuse map',class:'bitm',targetId:101}]},
  {id:12,class:'senv',path:'levels/a/shaders/unknown',primaryBitmapStatus:'missing',references:[]},
  {id:100,class:'bitm',path:'levels/a/base',external:false},
  {id:101,class:'bitm',path:'vehicles/ghost_diffuse',external:true},
  {id:200,class:'bitm',path:'levels/a/bsp0_lm',external:false},
  {id:201,class:'bitm',path:'levels/a/bsp1_lm',external:false},
]};
const range=(shaderTagId,bspIndex,indexStart,lightmapBitmapTagId)=>({shaderTagId,bspIndex,indexStart,indexCount:3,lightmapIndex:0,lightmapPage:0,hasLightmapUvs:true,lightmapBitmapTagId});
const mesh={positions:new Array(36).fill(0),indices:Array.from({length:12},(_,i)=>i),lightmapUvs:new Array(24).fill(0),
  materialRanges:[range(10,0,0,200),range(12,0,3,200),range(11,1,6,201),range(10,1,9,201)]};
let report=planOwnedMaterialPreviews(inspection,mesh);
assert.deepEqual(report.shaderTasks.map(t=>t.bitmapTagId),[100]);
const ce={...inspection,header:{...inspection.header,version:609}};
assert.deepEqual(planOwnedMaterialPreviews(ce,mesh).shaderTasks.map(t=>t.bitmapTagId),[100,101]);
for(const conflict of [{label:'Diffuse map',class:'bitm',targetId:900},{label:'Base map',class:'snd!',targetId:101}]) {
  const tags=ce.tags.map(tag=>tag.id===11?{...tag,references:[...tag.references,conflict]}:tag);
  assert.deepEqual(planOwnedMaterialPreviews({...ce,tags},mesh).shaderTasks.map(t=>t.bitmapTagId),[100]);
}
assert.deepEqual(report.lightmapTasks.map(t=>[t.key,t.bitmapTagId,t.imageIndex]),[
  ['bsp0:page0',200,0],['bsp1:page0',201,0]
]);
assert(report.skipped.some(s=>s.key==='shader:11'&&s.reason.includes('external')));
assert(report.skipped.some(s=>s.key==='shader:12'&&s.reason.includes('missing')));
{
  const all={...report,detailTasks:[{key:'detail:10'},{key:'decal:11'}]};
  const pending=remainingMaterialTasks(all,{10:true},{'bsp0:page0':true},{'detail:10':true});
  const audited=planOwnedMaterialPreviews(inspection,mesh,new Set([10]),new Set(['bsp0:page0']));
  assert.deepEqual(pending.shaderTasks,audited.shaderTasks);
  assert.deepEqual(pending.lightmapTasks,audited.lightmapTasks);
  assert.deepEqual(pending.detailTasks,[{key:'decal:11'}]);
  const restored=remainingMaterialTasks(all,{},{},{});
  assert.deepEqual(restored.shaderTasks,report.shaderTasks);
  assert.deepEqual(restored.lightmapTasks,report.lightmapTasks);
  assert.equal(restored.detailTasks.length,2);
}
report=planOwnedMaterialPreviews(inspection,mesh,new Set([10]),new Set(['bsp0:page0']));
assert.equal(report.shaderTasks.length,0);
assert.deepEqual(report.lightmapTasks.map(t=>t.key),['bsp1:page0']);
report=planOwnedMaterialPreviews(inspection,{...mesh,materialRanges:[...mesh.materialRanges.slice(0,1),
  {...mesh.materialRanges[1],lightmapBitmapTagId:201},...mesh.materialRanges.slice(2)]});
assert(!report.lightmapTasks.some(t=>t.key==='bsp0:page0'));
assert(report.skipped.some(s=>s.reason.includes('disagree')));
report=planOwnedMaterialPreviews(inspection,{...mesh,materialRanges:[{...mesh.materialRanges[0],hasLightmapUvs:false},...mesh.materialRanges.slice(1)]});
assert(!report.lightmapTasks.some(t=>t.key==='bsp0:page0'));
report=planOwnedMaterialPreviews(inspection,{...mesh,materialRanges:[...mesh.materialRanges.slice(0,2),
  {...mesh.materialRanges[2],lightmapBitmapTagId:999},mesh.materialRanges[3]]});
assert(!report.lightmapTasks.some(t=>t.key==='bsp1:page0'));
report=planOwnedMaterialPreviews({...inspection,header:{...inspection.header,version:13}},mesh);
assert(report.shaderTasks.length>0,'MCC uses the verified PC-derived shader layout');
report=planOwnedMaterialPreviews({...inspection,header:{...inspection.header,version:5}},mesh);
assert.deepEqual(report.shaderTasks.map(task=>task.bitmapTagId),[100],'Xbox plans retain exact internal source IDs');
assert.deepEqual(report.lightmapTasks.map(task=>task.bitmapTagId),[200,201],'Xbox keeps distinct native BSP lightmap tags');
assert(report.skipped.some(row=>row.key==='shader:11'&&row.reason.includes('external')));
report=planOwnedMaterialPreviews({...inspection,header:{...inspection.header,version:9}},mesh);
assert.equal(report.shaderTasks.length+report.lightmapTasks.length,0);
// Invalid shader spans must still stop the whole preview before grouping pages.
const broken={...mesh.materialRanges[0],indexStart:999,lightmapBitmapTagId:201};
assert.throws(()=>planOwnedMaterialPreviews(inspection,{...mesh,materialRanges:[...mesh.materialRanges,broken]}),/Invalid BSP shader material section/);
const batch=materialPreviewBatch(inspection);
assert.equal(batch.tag(100),inspection.tags.find(tag=>tag.id===100));
for(const assigned of [new Set(),new Set([10])]){
  assert.deepEqual(batch.plan(mesh,assigned),planOwnedMaterialPreviews(inspection,mesh,assigned));
}
assert.throws(()=>planOwnedMaterialPreviews({...inspection,sha256:'bad'},mesh),/SHA-256/);
assert.throws(()=>planOwnedMaterialPreviews({...inspection,tags:[...inspection.tags,inspection.tags[0]]},mesh),/Duplicate tag/);
assert.equal(MAX_OWNED_PREVIEWS_PER_CLICK,24);
assert(!JSON.stringify(planOwnedMaterialPreviews(inspection,mesh)).includes('C:\\'));
console.log('PASS: exact-source owned materials, separate per-BSP lightmap tags, missing metadata, ambiguous UVs, preserved user choices and bounded batches');
