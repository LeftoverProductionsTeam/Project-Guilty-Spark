/** Read-only OBJ geometry exporter for inspected Halo caches and user OBJ assets.
 * No game data is bundled; the caller explicitly selects a local mesh.
 * Shader IDs are diagnostic names, NOT actual decoded game materials.
 */
import { exportMeshJms, meshNormals } from './haloJms.ts';
import { encodeHaloSourceTiff, haloTiffSize, type RgbaSource } from './haloTiff.ts';
import { crc32, SOURCE_FILE_LIMIT, sourceTreeZip, sourceZip } from './sourceZip.ts';
import type { MeshData } from './types';
import { assertInterchangePrecision } from './haloInterchangePrecision.ts';
import { objSurfaceGroups, verifyOwnObjSerialization } from './haloObjRoundTrip.ts';
export interface MeshObjExport { text:string; vertices:number; triangles:number; groups:number; includesUvs:boolean; includesNormals:boolean; }
const name=(input:string) => input.replace(/[^A-Za-z0-9_-]+/g,'_').slice(0,60)||'mesh';
function finite(v:number):string {
  if (!Number.isFinite(v) || Math.abs(v)>1e8) throw new Error('Invalid or extreme mesh coordinate');
  return (Object.is(v,-0) ? 0 : Number(v.toFixed(6))).toString();
}
export function exportMeshObj(mesh:MeshData,requestedName='halo_inspected_mesh',impact?:string,artworkParts?:Record<string,string>):MeshObjExport {
  if (!mesh || !Array.isArray(mesh.positions) || !Array.isArray(mesh.indices) ||
      mesh.positions.length<9 || mesh.positions.length%3!==0 || mesh.positions.length>900_000 ||
      mesh.indices.length<3 || mesh.indices.length%3!==0 || mesh.indices.length>450_000)
    throw new Error('OBJ export requires bounded, triangulated mesh data');
  const vertices=mesh.positions.length/3, triangles=mesh.indices.length/3;
  // Do not silently discard damaged UV/normal arrays. Unavailable attributes
  // may be absent, but present nonempty attributes must be complete and valid.
  if ((mesh.uvs !== undefined && (!Array.isArray(mesh.uvs) || (mesh.uvs.length && mesh.uvs.length !== vertices*2))) ||
      (mesh.normals !== undefined && (!Array.isArray(mesh.normals) || (mesh.normals.length && mesh.normals.length !== vertices*3))))
    throw new Error('Incomplete or corrupt mesh UV/normal buffers; export refused');
  const hasUvs=Array.isArray(mesh.uvs) && mesh.uvs.length===vertices*2;
  const hasNormals=Array.isArray(mesh.normals) && mesh.normals.length===vertices*3;
  if (!mesh.indices.every(i=>Number.isSafeInteger(i) && i>=0 && i<vertices)) throw new Error('Invalid mesh vertex index');
  for (let i=0;i<mesh.indices.length;i+=3) {
    if (new Set(mesh.indices.slice(i,i+3)).size !== 3) throw new Error('Degenerate OBJ triangle references duplicate vertex indices');
  }
  if (mesh.positions.some(p=>!Number.isFinite(p) || Math.abs(p)>1e8)) throw new Error('Invalid or extreme mesh coordinate');
  assertInterchangePrecision(mesh,'obj');
  const origin=mesh.transferOrigin;
  if(origin!==undefined && (origin.length>320 ||
    !/^# Halo 2 MCC map SHA-256 [a-fA-F0-9]{64}\n# Render model [a-fA-F0-9]{1,8} shader [a-fA-F0-9]{1,8}\n# Bitmap [a-fA-F0-9]{1,8} image [0-9]{1,5} payload SHA-256 [a-fA-F0-9]{64}\n$/.test(origin)))
    throw Error('Invalid transfer source. Reopen the original model before exporting.');
  if(impact&&!ceImpactMaterials.some(([id])=>id===impact))throw Error('Choose a supported CE impact material.');
  const lines=[
    ...(origin?[origin.trimEnd()]:[]),
    ...(impact?['# CE impact '+impact]:[]),
    '# Project Guilty Spark - read-only local geometry export',
    '# Halo shader IDs are diagnostic. Spark artwork is stored in the optional DDS header.',
    `o ${name(requestedName)}`,
  ];
  for (let i=0;i<mesh.positions.length;i+=3) lines.push(`v ${finite(mesh.positions[i])} ${finite(mesh.positions[i+1])} ${finite(mesh.positions[i+2])}`);
  if (hasUvs) for (let i=0;i<mesh.uvs!.length;i+=2) lines.push(`vt ${finite(mesh.uvs![i])} ${finite(mesh.uvs![i+1])}`);
  if (hasNormals) for (let i=0;i<mesh.normals!.length;i+=3) lines.push(`vn ${finite(mesh.normals![i])} ${finite(mesh.normals![i+1])} ${finite(mesh.normals![i+2])}`);
  const groups=objSurfaceGroups(mesh);
  if(artworkParts){
    const names=new Set(groups.map(group=>group.material));
    const header:string[]=[];
    for(const [name,id] of Object.entries(artworkParts)){
      if(!names.has(name)||(id!=='-'&&!ceImpactMaterials.some(([key])=>key===id)))
        throw Error('Check the saved texture assignments before exporting this model.');
      header.push('# CE texture '+id+' '+name);
    }
    lines.splice(origin?1:0,0,...header);
  }
  for (const {start:from,end:to,group,material} of groups) {
    lines.push(`g ${group}`,`usemtl ${material}`);
    for (let i=from;i<to;i+=3) {
      const face=mesh.indices.slice(i,i+3).map(k=>{
        const n=k+1;
        return hasUvs && hasNormals?`${n}/${n}/${n}`:hasUvs?`${n}/${n}`:hasNormals?`${n}//${n}`:`${n}`;
      });
      lines.push(`f ${face.join(' ')}`);
    }
  }
  const text=lines.join('\n')+'\n';
  if (text.length>32*1024*1024) throw new Error('OBJ export exceeds 32 MiB limit');
  verifyOwnObjSerialization(mesh,text,groups); // Fail before returning a damaged interchange artifact.
  return {text,vertices,triangles,groups:groups.length,includesUvs:hasUvs,includesNormals:hasNormals};
}

/** Halo 2 MCC rigid scenery only. Decode the local section supplied by edition_maps.
 * Do not treat strip connectors as faces or invent a material for missing tags. */
export interface MccRigidSection {
  datum:number; shader:number; vertices:number; triangles:number; bounds:number[]; buffer:number[];
}
export function mccRigidMesh(section:MccRigidSection,label:string):MeshData {
  const {vertices,triangles,bounds,buffer,shader}=section;
  const data=new DataView(Uint8Array.from(buffer).buffer);
  const fail=():never=>{throw Error('This model does not match the supported rigid scenery layout. No geometry was exported.');};
  const u=(i:number)=>data.getUint32(i,true),short=(i:number)=>data.getUint16(i,true);
  const base=256;
  if(vertices<3||triangles<1||bounds.length!==10||!bounds.every(Number.isFinite)||
    data.byteLength<base+20||u(128)!==0x626c6b68||u(132)!==data.byteLength-base-4||
    u(data.byteLength-4)!==0x626c6b66||u(136)!==1||u(192)!==3||short(base+8)!==0)return fail();
  const count=u(168);
  if(count<3||count>65535||short(base+12)!==count||short(base+10)!==0)return fail();
  let end=base;
  const block=(slot:number,key:number,type:number,size:number)=>{
    const d=slot*16,at=base+u(d+12);
    if(u(d)!==key||u(d+4)!==type||u(d+8)!==size||at<end+4||
      at+size>data.byteLength-4||u(at-4)!==0x72737263)return fail();
    end=at+size;
    return at;
  };
  block(0,0x200,0x480000,72);
  block(1,0x80200,0x80008,8);
  const strip=block(2,0x200200,0x20020,count*2);
  const streams=block(3,0x380200,0x200038,96);
  if(u(streams)!==0xc01||u(streams+32)!==0x817||u(streams+64)!==0x2419)return fail();
  const xyz=block(4,0x380202,0x38,vertices*12);
  const uv=block(5,0x380202,0x10038,vertices*8);
  const basis=block(6,0x380202,0x20038,vertices*36);
  const positions:number[]=[],normals:number[]=[],uvs:number[]=[],indices:number[]=[];
  const expand=(at:number,axis:number)=>{
    const value=data.getFloat32(at,true),lo=bounds[axis*2],hi=bounds[axis*2+1];
    if(!Number.isFinite(value)||Math.abs(value)>1.00001||hi<lo)return fail();
    return lo+(hi-lo)*(value+1)/2;
  };
  for(let i=0;i<vertices;i++){
    for(let j=0;j<3;j++){
      positions.push(expand(xyz+i*12+j*4,j));
      normals.push(data.getFloat32(basis+i*36+j*4,true));
    }
    if(!(Math.abs(Math.hypot(...normals.slice(-3))-1)<0.01))return fail();
    // MCC uses top-left texture coordinates. OBJ uses bottom-left.
    uvs.push(expand(uv+i*8,3),1-expand(uv+i*8+4,4));
  }
  for(let i=0;i<count;i++){
    const c=short(strip+i*2);
    if(c>=vertices)return fail();
    if(i<2)continue;
    const a=short(strip+i*2-4),b=short(strip+i*2-2);
    if(a===b||b===c||a===c)continue;
    if(i%2)indices.push(b,a,c);else indices.push(a,b,c);
  }
  if(indices.length!==triangles*3)return fail();
  return {label,source:'halo2-mcc-rigid',positions,normals,uvs,indices,
    parts:[{name:'shader_'+shader.toString(16),indexStart:0,indexCount:indices.length}]};
}

export type MccCollision={datum:number;materials:number[];planes:number[];surfaces:number[];edges:number[];vertices:number[]};
export function mccCollisionMesh(data:MccCollision):MeshData {
  return collisionGeometry(data,index=>'collision_material_'+index);
}

function collisionGeometry(data:MccCollision,materialName:(index:number)=>string):MeshData {
  const view=(bytes:number[])=>new DataView(Uint8Array.from(bytes).buffer);
  const p=view(data.planes),s=view(data.surfaces),e=view(data.edges),v=view(data.vertices);
  const fail=():never=>{throw Error('Collision needs intact, closed convex faces. Export the visible model alone instead.');};
  if(!s.byteLength||s.byteLength%8||p.byteLength%16||v.byteLength%16||e.byteLength%12)return fail();
  const positions:number[]=[],indices:number[]=[],parts:NonNullable<MeshData['parts']>=[];
  for(let i=0;i<v.byteLength;i+=16)for(const k of [0,4,8]){
    const n=v.getFloat32(i+k,true);
    if(!Number.isFinite(n))return fail();
    positions.push(n);
  }
  const visited=new Set<number>();
  for(let i=0;i<s.byteLength;i+=8){
    const plane=s.getUint16(i,true),base=(plane&32767)*16,material=s.getUint16(i+6,true);
    if(base>=p.byteLength||material>=data.materials.length)return fail();
    const [x,y,z,d]=[0,4,8,12].map(k=>p.getFloat32(base+k,true));
    if(!Number.isFinite(d)||!(Math.abs(Math.hypot(x,y,z)-1)<0.001))return fail();
    const first=s.getUint16(i+2,true),ring:number[]=[],seen=new Set<number>();
    let edge=first,end=-1;
    do{
      const j=edge*12;
      if(j>=e.byteLength)return fail();
      const left=e.getUint16(j+8,true)===i/8,right=e.getUint16(j+10,true)===i/8;
      const side=edge*2+Number(right);
      if(left===right||visited.has(side))return fail();
      visited.add(side);
      const a=e.getUint16(j+(left?0:2),true);
      if(a*16>=v.byteLength||seen.has(a)||(ring.length&&a!==end))return fail();
      if(Math.abs(x*positions[a*3]+y*positions[a*3+1]+z*positions[a*3+2]-d)>0.0001)return fail();
      seen.add(a);ring.push(a);
      end=e.getUint16(j+(left?2:0),true);
      edge=e.getUint16(j+(left?4:6),true);
    }while(edge!==first);
    if(end!==ring[0]||ring.length<3)return fail();
    const start=indices.length;
    for(let k=2;k<ring.length;k++){
      const [a,b,c]=[ring[0],ring[k-1],ring[k]];
      const [u,w,t]=[0,1,2].map(n=>positions[b*3+n]-positions[a*3+n]);
      const [r,h,l]=[0,1,2].map(n=>positions[c*3+n]-positions[a*3+n]);
      if(!(((w*l-t*h)*x+(t*r-u*l)*y+(u*h-w*r)*z)*(plane&32768?-1:1)>0))return fail();
      indices.push(a,b,c);
    }
    parts.push({name:materialName(material),indexStart:start,indexCount:indices.length-start});
  }
  if(visited.size!==e.byteLength/6)return fail();
  return {label:'Collision',source:'halo2-mcc-collision',positions,indices,parts};
}

// Carry native collision in the same hashed OBJ as the render source. Other
// OBJ readers see comments only. Unassigned groups inherit the visible shader.
export function fillCollisionImpacts(shape:MeshData,current:Readonly<Record<number,string>>,impact:string){
  if(!ceImpactMaterials.some(([key])=>key===impact))throw Error('Choose a supported CE impact material.');
  const next={...current};
  for(const part of shape.parts??[]){
    const group=/^collision_material_(\d+)$/.exec(part.name);
    if(group&&part.indexCount>0)next[Number(group[1])]??=impact;
  }
  return next;
}

export function mccCollisionSource(data:MccCollision,overrides:Readonly<Record<number,string>>={}){
  return collisionComments(data,mccCollisionMesh(data),overrides);
}

function collisionComments(data:MccCollision,shape:MeshData,overrides:Readonly<Record<number,string>>){
  const metadata=JSON.stringify({datum:data.datum,materials:data.materials,groups:shape.parts});
  const selected=new Map(Object.entries(overrides).map(([slot,id])=>['collision_material_'+slot,id]));
  if(!selected.size)return '# Halo 2 collision '+metadata+'\n'+linkedCollisionSource(shape);
  const parts=shape.parts?.map(part=>{
    const id=selected.get(part.name);
    if(id!==undefined&&!ceImpactMaterials.some(([key])=>id===key))throw Error('Choose a supported CE impact material.');
    return {...part,name:id?'collision_'+id:'collision'};
  });
  for(const key of selected.keys())if(!shape.parts?.some(part=>part.name===key))
    throw Error('This collision group has no faces. Reset its material before copying.');
  return '# Halo 2 collision '+metadata+'\n'+linkedCollisionSource({...shape,parts});
}

export function linkedCollisionSource(shape:MeshData){
  if(shape.indices.length>4096*3)throw Error('CE collision supports up to 4096 triangles. Export the separate collision OBJ instead.');
  const grouped=shape.parts?.some(part=>ceImpactMaterials.some(([id])=>part.name==='collision_'+id));
  if(grouped&&new Set(shape.parts?.map(part=>part.name)).size>32)throw Error('Use at most 32 collision materials per CE model.');
  // These are authored OBJ names. A preview's part_ prefix would break native import.
  const obj=exportMeshObj({...shape,source:'obj',parts:grouped?shape.parts:[{name:'collision',indexStart:0,indexCount:shape.indices.length}],
    normals:meshNormals(shape),uvs:Array(shape.positions.length/3*2).fill(0)},'collision');
  return '# spark-collision-v1\n'+obj.text.trimEnd().split('\n').map(row=>'#|'+row).join('\n')+'\n';
}

/** Check the single-image layout written by scenery_bitmap before either download. */
export function verifyCeBitmapLayout(dds:Uint8Array,tag:Uint8Array) {
  const fail=()=>{throw Error('The CE tag does not match this texture. Export the original DDS instead.')};
  if(dds.length<=128||tag.length!==dds.length+156)fail();
  const src=new DataView(dds.buffer,dds.byteOffset,dds.byteLength);
  const view=new DataView(tag.buffer,tag.byteOffset,tag.byteLength);
  const entry=tag.length-48, fourCC=src.getUint32(84), flags=src.getUint32(80,true);
  const encoding=fourCC===0x44585431?14:fourCC===0x44585433?15:fourCC===0x44585435?16:
    fourCC===0&&flags===0x40?10:fourCC===0&&flags===0x41?11:0;
  if(!encoding||view.getUint32(36)!==0x6269746d||view.getUint32(44)!==64||
    view.getUint16(56)!==7||view.getUint32(60)!==0x626c616d||
    view.getUint16(66)!==(encoding>=14?encoding-14:4)||view.getUint16(68)!==1||
    view.getUint32(112)!==dds.length-128||view.getUint32(148)!==1||view.getUint32(160)!==1||
    view.getUint32(entry)!==0x6269746d||view.getUint16(entry+4)!==src.getUint32(16,true)||
    view.getUint16(entry+6)!==src.getUint32(12,true)||view.getUint16(entry+8)!==1||
    view.getUint16(entry+12)!==encoding||view.getUint16(entry+14)!==(encoding>=14?3:1)||
    view.getUint16(entry+20)+1!==(src.getUint32(28,true)||1))fail();
  for(let p=128;p<dds.length;p++)if(dds[p]!==tag[p+44])
    throw Error('The CE tag has different image data. Reload the preview and try again.');
  if(view.getUint32(40)!==((~crc32(tag.subarray(64)))>>>0))
    throw Error('The CE bitmap checksum failed. Reload the preview before exporting.');
  return {width:src.getUint32(16,true),height:src.getUint32(12,true)};
}

// Original Spark serializer for a CE v2 shader_model with only a base map.
// Layout checked against Invader's new-tag output (see COMMUNITY_CREDITS.md).
// MaterialType values checked against SnowyMouse/Invader, Aerocatia,
// 696830ff80af227e84e7237c2ef26eb2301ed110, src/tag/hek/definition/enum.json.
/** Direct CE scenery and standalone native tags do not use the source ZIP budget. */
export function ceTextureOptions(bytes:number,width:number,height:number){
  const validSize=Number.isSafeInteger(bytes)&&bytes>128;
  const direct=validSize&&bytes<=16*1024*1024&&[width,height].every(n=>
    Number.isInteger(n)&&n>0&&n<=4096&&(n&(n-1))===0);
  return {direct,zip:validSize&&bytes<=SOURCE_FILE_LIMIT,includeTag:direct&&bytes+156<=SOURCE_FILE_LIMIT};
}

// MaterialType order from SnowyMouse/Invader, Aerocatia, 696830ff80af227e84e7237c2ef26eb2301ed110, src/tag/hek/definition/enum.json.
export const ceImpactMaterials = [
  ['dirt','Dirt'],['sand','Sand'],['stone','Stone'],['snow','Snow'],['wood','Wood'],
  ['metal_hollow','Hollow metal'],['metal_thin','Sheet metal'],['metal_thick','Heavy steel'],
  ['rubber','Rubber'],['glass','Glass'],
  ['force_field','Force field'],
  ['grunt','Grunt'],
  ['hunter_armor','Hunter armor'],
  ['hunter_skin','Hunter skin'],
  ['elite','Elite'],
  ['jackal','Jackal'],
  ['jackal_energy_shield','Jackal energy shield'],
  ['engineer_skin','Engineer skin'],
  ['engineer_force_field','Engineer force field'],
  ['flood_combat_form','Flood combat form'],
  ['flood_carrier_form','Flood carrier form'],
  ['cyborg_armor','Cyborg armor'],
  ['cyborg_energy_shield','Cyborg energy shield'],
  ['human_armor','Human armor'],
  ['human_skin','Human skin'],
  ['sentinel','Sentinel'],
  ['monitor','Monitor'],
  ['plastic','Plastic'],
  ['water','Water'],
  ['leaves','Leaves'],
  ['elite_energy_shield','Elite energy shield'],
  ['ice','Ice'],
  ['hunter_shield','Hunter shield'],
] as const;

function ceBaseShader(material:string,impact=0) {
  const path=new TextEncoder().encode('bitmaps\\'+material);
  const bytes=new Uint8Array(504+path.length+1);
  const view=new DataView(bytes.buffer);
  view.setUint32(36,0x736f736f); // soso
  view.setUint32(44,64);
  view.setUint16(56,2);
  bytes[59]=255;
  view.setUint32(60,0x626c616d); // blam
  for(const offset of [228,252,284,420]){
    view.setUint32(offset,0x6269746d); // bitm
    view.setUint32(offset+12,0xffffffff);
  }
  view.setUint16(98,impact);
  view.setUint32(236,path.length);
  bytes.set(path,504);
  view.setUint32(40,~crc32(bytes.subarray(64)));
  return bytes;
}

/** Keep the chosen local image attached through a standard OBJ material library.
 * The source shader is identified but its runtime effects aren't reproduced. */
export function mccTexturedObj(mesh:MeshData,dds:Uint8Array,source:{
  mapSha:string; model:number; shader:number; bitmap:number; image:number; payloadSha:string;
  cePlacement?:import('./modelImport').CopiedModel['placement'];
},collision?:MccCollision,ceSource?:RgbaSource,ceBitmap?:Uint8Array,impact='',collisionOverrides:Readonly<Record<number,string>>={}) {
  const stem='h2_'+source.model.toString(16)+'_'+(source.image+1);
  const groups=objSurfaceGroups(mesh);
  if(mesh.source!=='halo2-mcc-rigid'||groups.length!==1||
      mesh.parts?.[0]?.name!=='shader_'+source.shader.toString(16)||
      !/^[a-f0-9]{64}$/i.test(source.mapSha)||!/^[a-f0-9]{64}$/i.test(source.payloadSha)||
      ![source.model,source.shader,source.bitmap,source.image].every(v=>Number.isSafeInteger(v)&&v>=0&&v<0xffffffff))
    throw Error('Choose a model and its matching local bitmap again.');
  if(!mesh.uvs?.length||!mesh.normals?.length)throw Error('The model needs UVs and normals for material export.');
  const material=groups[0].material;
  if(ceSource){
    // exportMeshJms validates buffers, topology and target precision. No OBJ is shipped here.
    if(!collision)throw Error('CE source export requires a linked collision model.');
    const impactIndex=ceImpactMaterials.findIndex(([value])=>value===impact);
    // Invader treats final digits as a permutation (SnowyMouse/Invader model.cpp:293,
    // Aerocatia 696830ff80af227e84e7237c2ef26eb2301ed110). Keep CE names under 32 bytes.
    // Share tags only for the same image layout, payload and impact selection.
    const layout=crc32(dds.subarray(0,128)).toString(16).padStart(8,'0');
    const key='gs_'+source.payloadSha.slice(0,12).toLowerCase()+layout+(impactIndex<0?'x':impactIndex);
    const visual=exportMeshJms({...mesh,parts:mesh.parts?.map(part=>({...part,name:key+'_v'}))});
    const overrides=Object.entries(collisionOverrides);
    for(const [slot,id] of overrides){
      if(!ceBitmap||!Number.isInteger(Number(slot))||String(Number(slot))!==slot||
          Number(slot)<0||Number(slot)>=collision.materials.length||!ceImpactMaterials.some(([key])=>key===id))
        throw Error('Use a CE bitmap and check each collision group before exporting. To keep the groups without a CE bitmap, export the ZIP with collision.');
    }
    const collisionImpacts=collision.materials.map((_,i)=>collisionOverrides[i]||impact);
    const collisionMaterialNames=collision.materials.map((_,i)=>{
      const choice=collisionImpacts[i];
      const suffix=choice===impact?'':ceImpactMaterials.findIndex(([id])=>id===choice).toString(36);
      const name=key+'_'+i.toString(16)+(suffix?suffix+'q':'p');
      if(name.length>31)throw Error('This collision group exceeds the CE material name limit.');
      return name;
    });
    const physics=exportMeshJms(collisionGeometry(collision,index=>collisionMaterialNames[index]));
    if(physics.topology.boundaryEdges)throw Error('Collision must form a closed surface for CE.');
    const bitmap='bitmaps/'+visual.materials[0]+'.tif';
    if(impact&&(!ceBitmap||impactIndex<0))throw Error('Choose a CE impact material and an image that supports CE bitmap export.');
    const assigned=!!impact||overrides.length>0;
    const physicsTags=assigned?physics.materials.map(name=>'tags/shaders/'+name+'.shader_model'):[];
    const physicsImpacts=physics.materials.map(name=>collisionImpacts[collisionMaterialNames.indexOf(name)]);
    if(overrides.some(([slot])=>!physics.materials.includes(collisionMaterialNames[Number(slot)])))
      throw Error('This collision group has no faces. Reset its material before exporting.');
    if(assigned&&physicsImpacts.some(id=>!id))
      throw Error('Fill unassigned groups or choose a default CE impact before exporting.');
    const bitmapTag=ceBitmap?'tags/bitmaps/'+visual.materials[0]+'.bitmap':null;
    const shaderTag=ceBitmap?'tags/shaders/'+visual.materials[0]+'.shader_model':null;
    if(ceBitmap){
      const size=verifyCeBitmapLayout(dds,ceBitmap);
      if(size.width!==ceSource.width||size.height!==ceSource.height)
        throw Error('The CE tag does not match this texture. Export the original DDS instead.');
    }
    const includeTiff=haloTiffSize(ceSource)<=SOURCE_FILE_LIMIT&&ceSource.width<=4096&&ceSource.height<=4096;
    const manifest={schemaVersion:1,game:'Halo 2',edition:'MCC',...source,modelLabel:mesh.label,
      target:'Halo CE JMS 8200 source',unitsPerWorldUnit:100,collision:collision.datum,
      coordinates:'model local',imageIndexBase:0,
      preserved:['selected DDS mip chain',...(bitmapTag?['CE bitmap mip payload']:[])],
      approximate:['JMS geometry and normals','collision surfaces',...(shaderTag?['base color']:[])],
      excluded:['original shader effects','other images','placement','original physics behavior'],
      renderTriangles:visual.triangles,collisionTriangles:physics.triangles,
      collisionMaterialIds:collision.materials,
      collisionMaterialNames,
      physicsMaterials:physics.materials,physicsTags,impactMaterial:impact||null,
      ...(assigned?{collisionImpacts,physicsImpacts}:{}),
      renderMaterials:visual.materials,texture:stem+'.dds',
      bitmapTag,shaderTag,bitmapSource:includeTiff?bitmap:null,bitmapWidth:ceSource.width,bitmapHeight:ceSource.height,
      pending:[...(bitmapTag?[]:['CE bitmap tag creation','shader assignment']),...(assigned?[]:['physics material assignment']),'native compilation','playtest']};
    return sourceTreeZip([
      ...physicsTags.map((name,i)=>{
        const index=ceImpactMaterials.findIndex(([id])=>id===physicsImpacts[i]);
        if(index<0)throw Error('Check the collision material names before exporting.');
        return {name,contents:ceBaseShader(visual.materials[0],index)};
      }),
      ...(shaderTag?[{name:shaderTag,contents:ceBaseShader(visual.materials[0],impactIndex<0?0:impactIndex)}]:[]),
      ...(bitmapTag&&ceBitmap?[{name:bitmapTag,contents:ceBitmap}]:[]),
      ...(includeTiff?[{name:bitmap,contents:encodeHaloSourceTiff(ceSource)}]:[]),
      {name:'models/base superhigh.jms',contents:visual.text},
      {name:'physics/base superhigh.jms',contents:physics.text},
      {name:stem+'.dds',contents:dds},
      {name:'source.json',contents:JSON.stringify(manifest,null,2)},
    ]);
  }
  const obj=exportMeshObj(mesh,stem,impact);
  const shape=collision?mccCollisionMesh(collision):null;
  const hull=shape?exportMeshObj(shape,'collision'):null;
  const linkable=shape&&shape.indices.length<=4096*3&&shape.positions.length<=65535*3;
  const linked=collision&&shape&&linkable?collisionComments(collision,shape,collisionOverrides):'';
  if(!linked&&Object.keys(collisionOverrides).length)
    throw Error('This collision shape cannot carry CE group materials. Reset groups to export separate geometry.');
  const main='mtllib '+stem+'.mtl\n'+obj.text+linked;
  if(linked&&new TextEncoder().encode(main).length>64*1024*1024)
    throw Error('The linked OBJ exceeds 64 MiB. Export the visible model separately or simplify the model.');
  const info={...(collision?{collision:{datum:collision.datum,materials:collision.materials,file:'collision.obj',linkedInObj:!!linked,groupOverrides:collisionOverrides}}:{}),schemaVersion:1,game:'Halo 2',edition:'MCC',...source,modelLabel:mesh.label,
    coordinates:'model local',...(source.cePlacement?{placementUnits:'world units and radians'}:{}),textureCoordinates:'OBJ bottom-left',imageIndexBase:0,
    preserved:['positions','normals','UVs','selected DDS mip chain'],
    approximate:['base color'],excluded:['shader effects','other images',...(collision?['physics behavior']:['collision']),...(source.cePlacement?.position?[]:['position']),...(source.cePlacement?[]:['rotation'])]};
  return sourceZip([
    {name:stem+'.obj',contents:main},
    {name:stem+'.mtl',contents:'newmtl '+material+'\nKd 1 1 1\nmap_Kd '+stem+'.dds\n'},
    {name:stem+'.dds',contents:dds},
    ...(hull?[{name:'collision.obj',contents:hull.text}]:[]),
    {name:'source.json',contents:JSON.stringify(info,null,2)},
  ]);
}
