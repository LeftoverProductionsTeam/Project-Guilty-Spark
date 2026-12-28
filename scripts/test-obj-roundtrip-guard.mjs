import assert from 'node:assert/strict';
import { assembleSourceMeshes } from '../src/meshAssembly.ts';
import { exportMeshJms } from '../src/haloJms.ts';
import { exportMeshObj } from '../src/haloObj.ts';
import { verifyOwnObjSerialization } from '../src/haloObjRoundTrip.ts';
const mesh={label:'owned',source:'obj',positions:[0,0,0, 1,0,0, 0,1,0, 2,0,0, 2,1,0, 1,1,0],
  indices:[0,1,2, 3,4,5],uvs:[0,0,1,0,0,1,0,0,1,1,1,0],
  normals:Array.from({length:6},()=>[0,0,1]).flat(),
  parts:[{indexStart:0,indexCount:3,name:'world'},{indexStart:3,indexCount:3,name:'tunnel'}]};
const output=exportMeshObj(mesh);
const result=verifyOwnObjSerialization(mesh,output.text);
assert.equal(result.triangles,2);
assert.equal(result.textureCoordinates,6);
assert.equal(result.exactSourceOrder,true);
assert.equal(result.haloBspVerified,false);
assert.throws(()=>verifyOwnObjSerialization(mesh,output.text.replace('f 1/1/1 2/2/2 3/3/3','f 1/1/1 3/3/3 2/2/2')),/indices/);
assert.throws(()=>verifyOwnObjSerialization(mesh,output.text.replace('v 1 0 0','v 1.25 0 0')),/coordinates/);
assert.throws(()=>verifyOwnObjSerialization(mesh,output.text.replace('vt 0 0','vt 1 0')),/UV coordinates/);
assert.throws(()=>verifyOwnObjSerialization(mesh,output.text.replace('vn 0 0 1','vn 0 0 0.5')),/normals/);
assert.throws(()=>verifyOwnObjSerialization(mesh,output.text.replace('f 4/4/4 5/5/5 6/6/6','')),/incomplete/);
const bare={...mesh,uvs:[],normals:[]};
const bareExport=exportMeshObj(bare);
assert.equal(verifyOwnObjSerialization(bare,bareExport.text).triangles,2);
assert.throws(()=>verifyOwnObjSerialization(bare,bareExport.text+'f 1 2 3\n'),/more faces/);

// Same geometric edge with independent UVs and hard normals. An editor
// shader preview may cover both surfaces; it never replaces the OBJ keys.
const seam={...mesh,
  positions:[0,0,0,1,0,0,0,1,0,0,0,0,0,0,1,1,0,0],
  uvs:[0,0,1,0,0,1,0,1,1,1,1,0],
  normals:[0,0,1,0,0,1,0,0,1,0,1,0,0,1,0,0,1,0],
  materialRanges:[{indexStart:0,indexCount:6,shaderTagId:12,bspIndex:1,lightmapIndex:0}]};
const paired=(a,b)=>({...seam,parts:mesh.parts.map((part,i)=>({...part,name:i?b:a}))});
const materials=text=>text.split('\n').filter(l=>l.startsWith('usemtl ')).map(l=>l.slice(7));
for(const names of [['ice rim','ice_rim'],['梁','鋼'],['A'.repeat(127)+'1','A'.repeat(127)+'2'],['part_wall','part wall']]){
  const source=paired(...names);
  const {text}=exportMeshObj(source);
  assert.deepEqual(materials(text),names);
  assert.equal(new Set(text.match(/^g .+$/gm)).size,2);
  assert.equal(verifyOwnObjSerialization(source,text).triangles,2);
  assert.throws(()=>verifyOwnObjSerialization(source,text.replace('usemtl '+names[1],'usemtl '+names[0])),/material/);
  assert.throws(()=>verifyOwnObjSerialization(source,text.replace(/^usemtl .+\n/m,'')),/material/);
  assert.throws(()=>verifyOwnObjSerialization(source,text.replace(/^g .+\n/m,'')),/material|group/);
  assert.throws(()=>verifyOwnObjSerialization(source,text.replace('4/4/4','4/1/1')),/indices/);
}
const named=paired('ice rim','ice_rim');
const repeated={...named,indices:[...named.indices,0,1,2],parts:[...named.parts,{...named.parts[0],indexStart:6}]};
assert.deepEqual(materials(exportMeshObj(repeated).text),['ice rim','ice_rim','ice rim']);
const aligned=assembleSourceMeshes(named,named,{mode:'face',face:'x+'}).mesh;
assert.deepEqual(materials(exportMeshObj(aligned).text),['target_ice rim','target_ice_rim','moving_ice rim','moving_ice_rim']);
assert.equal(exportMeshJms(aligned).materials.length,4);
// Use a non-overlapping mesh for native-source serialization.
const jms=exportMeshJms(named);
assert.deepEqual(jms.materials,['ice_rim_1','ice_rim']);
assert.deepEqual(jms.renamedMaterials,[['ice rim','ice_rim_1']]);
assert.deepEqual(jms.text.trimEnd().split('\n').slice(-6),['0','0','0\t1\t2','0','1','3\t4\t5']);
assert.deepEqual(exportMeshJms(paired('Edge','edge')).materials,['Edge','edge_1']);
assert.deepEqual(exportMeshJms(paired('ice rim!','ice_rim!')).materials,['ice_rim_1!','ice_rim!']);
const clipped=exportMeshJms(paired('a'.repeat(57),'a'.repeat(56)));
assert.equal(new Set(clipped.materials).size,2);
assert(clipped.materials.every(n=>n.length<=56));
const gap={...seam,parts:[{...mesh.parts[1],name:'unassigned_surface'}]};
assert.deepEqual(materials(exportMeshObj(gap).text),['unassigned_surface_1','unassigned_surface']);
for(const bad of ['', ' leading','trailing ', 'red#cut','a\nf 1 2 3','\0','\ud800','é'.repeat(65)])
  assert.throws(()=>exportMeshObj(paired('valid',bad)),/Rename the OBJ material/);
const invalidRanges={...named,materialRanges:[{...seam.materialRanges[0],indexCount:9}]};
assert.throws(()=>exportMeshObj(invalidRanges),/surface group range/);
assert.throws(()=>exportMeshJms(invalidRanges),/surface group range/);
assert.throws(()=>assembleSourceMeshes(named,invalidRanges,{mode:'face',face:'x+'}),/surface group range/);
console.log('PASS: Spark OBJ serializer independently verifies source vertices/UVs/normals/material sections and exact triangle references; damaged interchange refuses');
