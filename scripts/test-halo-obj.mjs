import assert from 'node:assert/strict';
import { exportMeshObj, mccRigidMesh } from '../src/haloObj.ts';
const mesh={positions:[0,0,0,1,0,0,0,1,0],normals:[0,0,1,0,0,1,0,0,1],uvs:[0,0,1,0,0,1],indices:[0,1,2],label:'x',source:'halo-render-untextured',materialRanges:[{indexStart:0,indexCount:3,shaderTagId:0x1234,bspIndex:0,lightmapIndex:1}]};
let obj=exportMeshObj(mesh,'bloodgulch BSP');
assert.equal(obj.triangles,1);assert.equal(obj.vertices,3);assert.equal(obj.groups,1);
assert.match(obj.text,/^g shader_1234_bsp0_lm1$/m);
assert.match(obj.text,/^usemtl shader_1234_bsp0_lm1$/m);
assert.match(obj.text,/^f 1\/1\/1 2\/2\/2 3\/3\/3$/m);
assert.equal(exportMeshObj({...mesh,uvs:[]}).includesUvs,false);
assert.match(exportMeshObj({...mesh,materialRanges:[]}).text,/^g geometry$/m);
assert.match(exportMeshObj({...mesh,materialRanges:[],parts:[{name:'metal wall',indexStart:0,indexCount:3}]}).text,/^g part_metal_wall$/m);
assert.throws(()=>exportMeshObj({...mesh,positions:[NaN,...mesh.positions.slice(1)]}),/Invalid or extreme/);
assert.throws(()=>exportMeshObj({...mesh,uvs:[1]}),/Incomplete or corrupt/);
assert.throws(()=>exportMeshObj({...mesh,normals:[1]}),/Incomplete or corrupt/);
assert.throws(()=>exportMeshObj({...mesh,indices:[0,0,2]}),/Degenerate OBJ/);
assert.throws(()=>exportMeshObj({...mesh,indices:[0,1,100]}),/Invalid mesh vertex/);
assert.throws(()=>exportMeshObj({...mesh,materialRanges:[{...mesh.materialRanges[0],indexCount:4}]}),/surface group range/g);
assert.throws(()=>exportMeshObj({...mesh,materialRanges:[...mesh.materialRanges,...mesh.materialRanges]}),/surface group range/g);
console.log('PASS: real indexed OBJ positions/UVs/normals/material spans and malformed geometry guards');

// Pipe a section from a locally owned Zanzibar through stdin. No map data is retained.
if(process.argv.includes('--zanzibar-section')){
  const {readFileSync}=await import('node:fs');
  const {createHash}=await import('node:crypto');
  const digest=value=>createHash('sha256').update(value).digest('hex');
  const section=JSON.parse(readFileSync(0,'utf8'));
  assert.equal(digest(Buffer.from(section.buffer)),'d6db5c04d3bce7cb3817e71efe431697bd87952941c9be5d8d3400218197620e');
  const model=mccRigidMesh(section,'no_swimming');
  const result=exportMeshObj(model,'no_swimming');
  assert.equal(result.vertices,40);
  assert.equal(result.triangles,24);
  assert(result.includesUvs&&result.includesNormals);
  assert.equal(digest(result.text),'bcd211395f785031cb92176024107fc2e1741b6ee867450a47dbd0dc8fa00aa8');
  for(let i=0;i<model.indices.length;i+=3){
    const [a,b,c]=model.indices.slice(i,i+3).map(index=>index*3);
    const edge=end=>[0,1,2].map(j=>model.positions[end+j]-model.positions[a+j]);
    const x=edge(b),y=edge(c);
    const cross=[0,1,2].map(j=>x[(j+1)%3]*y[(j+2)%3]-x[(j+2)%3]*y[(j+1)%3]);
    for(const offset of [a,b,c])assert(cross.reduce((sum,v,j)=>sum+v*model.normals[offset+j],0)>0);
  }
  for(const change of [
    row=>row.buffer.pop(),row=>row.buffer[348]=255,row=>row.buffer[256+208]=0,
    row=>row.buffer[4*16+12]=0,row=>row.triangles++,row=>row.bounds[1]=NaN,
  ]){
    const broken=structuredClone(section);
    change(broken);
    assert.throws(()=>mccRigidMesh(broken,'invalid'),/rigid scenery/);
  }
  console.log('PASS: Zanzibar rigid model OBJ, all face normals, UVs and six invalid section cases');
}
