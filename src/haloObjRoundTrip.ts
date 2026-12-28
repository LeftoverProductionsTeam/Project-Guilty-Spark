/** Independent, bounded parser for Spark's OWN OBJ export format.
 * Verifies that emitted (six-decimal) coordinates and face references are
 * structurally equivalent to the source mesh, including source material bindings.
 * This is NOT an imported BSP,
 * a complete generic OBJ parser, material/UV fidelity proof, or Halo collision test.
 */
import type { MeshData } from './types';
export interface ObjSerializationReceipt {
  vertices:number;
  textureCoordinates:number;
  normals:number;
  triangles:number;
  exactSourceOrder:boolean;
  haloBspVerified:false;
}
const component=/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const parseCoordinates=(raw:string,expected:number):number[]=>{
  const chunks=raw.trim().split(/\s+/);
  if(chunks.length!==expected || !chunks.every(s=>component.test(s)))throw new Error('OBJ serialized source has malformed numeric components');
  const values=chunks.map(Number);
  if(!values.every(Number.isFinite))throw new Error('OBJ serialized source contains non-finite components');
  return values;
};
// Only group identifiers are slugs. The importer uses the entire usemtl
// value as its shader binding key, including embedded spaces and Unicode.
export function objSurfaceGroups(mesh:MeshData) {
  const authored=mesh.source==='obj' && !!mesh.parts?.length;
  const ranges=mesh.materialRanges ?? [];
  const useParts=authored || !ranges.length;
  const byStart=(a:{indexStart:number},b:{indexStart:number})=>a.indexStart-b.indexStart;
  function checkRanges<T extends {indexStart:number;indexCount:number}>(items:T[]){
    const sorted=items.slice().sort(byStart);
    let end=0;
    for(const {indexStart:start,indexCount:count} of sorted){
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||count<=0||
         start%3||count%3||start<end||start+count>mesh.indices.length)
        throw new Error('Invalid/overlapping surface group range in inspected source');
      end=start+count;
    }
    return sorted;
  }
  // Attached preview ranges still need validation, even when the source
  // material slots take precedence over the current Halo shader choices.
  const shaders=checkRanges(ranges);
  const spans=useParts
    ? checkRanges(mesh.parts??[]).map(({indexStart,indexCount,name})=>({indexStart,indexCount,key:name}))
    : shaders.map(s=>({indexStart:s.indexStart,indexCount:s.indexCount,key:`shader_${s.shaderTagId.toString(16)}_bsp${s.bspIndex}_lm${s.lightmapIndex}`}));
  const sourceNames=new Set(spans.map(s=>s.key));
  const encoder=new TextEncoder();
  if(authored)for(const key of sourceNames){
    if(!key || key.trim()!==key || /[#\p{Cc}\p{Cs}]/u.test(key) || encoder.encode(key).length>128)
      throw new Error('Rename the OBJ material before exporting. Use 1–128 UTF-8 bytes without control characters, # or outer spaces.');
  }
  let gap=spans.length?'unassigned_surface':'geometry';
  for(let i=1;sourceNames.has(gap);i++)gap='unassigned_surface_'+i;
  const labels=new Map<string,string>();
  const used=new Set<string>();
  const groups:{start:number;end:number;group:string;material:string}[]=[];
  function add(start:number,end:number,key:string){
    if(start===end)return;
    let group=labels.get(key);
    if(!group){
      const raw=(useParts && key!==gap?'part_':'')+key;
      if(raw.length>256)throw new Error('Invalid surface group range in inspected source');
      const stem=raw.replace(/[^A-Za-z0-9_-]+/g,'_').slice(0,60);
      // A dot cannot occur in a slug. Only collisions need a suffix.
      group=used.has(stem)?stem+'.'+labels.size:stem;
      labels.set(key,group);
      used.add(group);
    }
    groups.push({start,end,group,material:authored?key:group});
  }
  let cursor=0;
  for(const s of spans){
    add(cursor,s.indexStart,gap);
    cursor=s.indexStart+s.indexCount;
    add(s.indexStart,cursor,s.key);
  }
  add(cursor,mesh.indices.length,gap);
  if(authored && (labels.size>256 || groups.length>8192))
    throw new Error('Consolidate the OBJ into at most 256 materials and 8192 surface groups before exporting.');
  return groups;
}
export function verifyOwnObjSerialization(mesh:MeshData,text:string,expected?:ReturnType<typeof objSurfaceGroups>):ObjSerializationReceipt {
  if(!mesh || !Array.isArray(mesh.positions) || !Array.isArray(mesh.indices) ||
     mesh.positions.length%3 || mesh.indices.length%3 || !mesh.indices.length ||
     text.length>32*1024*1024 || text.includes('\0'))throw new Error('Invalid or oversized OBJ verification input');
  const groups=expected??objSurfaceGroups(mesh);
  const vertexCount=mesh.positions.length/3;
  const uvs=Array.isArray(mesh.uvs) && mesh.uvs.length===vertexCount*2 ? mesh.uvs : null;
  const normals=Array.isArray(mesh.normals) && mesh.normals.length===mesh.positions.length ? mesh.normals : null;
  let v=0,vt=0,vn=0,triangles=0,section=0;
  let header:'group'|'material'|'faces'='group';
  for(const raw of text.split('\n')){
    const line=raw.trim();
    if(!line || line.startsWith('#'))continue;
    if(line.startsWith('v ')){
      if(v>=vertexCount)throw new Error('OBJ contains extra serialized vertices');
      const parsed=parseCoordinates(line.slice(2),3);
      if(parsed.some((x,i)=>Math.abs(x-mesh.positions[v*3+i])>0.00000051))throw new Error('OBJ serialized coordinates changed unexpectedly');
      v++;continue;
    }
    if(line.startsWith('vt ')){
      if(!uvs || vt>=vertexCount)throw new Error('OBJ contains unexpected UV coordinates');
      const parsed=parseCoordinates(line.slice(3),2);
      if(parsed.some((x,i)=>Math.abs(x-uvs[vt*2+i])>0.00000051))throw new Error('OBJ serialized UV coordinates changed unexpectedly');
      vt++;continue;
    }
    if(line.startsWith('vn ')){
      if(!normals || vn>=vertexCount)throw new Error('OBJ contains unexpected normals');
      const parsed=parseCoordinates(line.slice(3),3);
      if(parsed.some((x,i)=>Math.abs(x-normals[vn*3+i])>0.00000051))throw new Error('OBJ serialized normals changed unexpectedly');
      vn++;continue;
    }
    const current=groups[section];
    if(line.startsWith('g ')){
      if(!current || header!=='group' || current.start!==triangles*3 || line.slice(2)!==current.group)
        throw new Error('OBJ surface group changed or moved');
      header='material';continue;
    }
    if(line.startsWith('usemtl ')){
      if(!current || header!=='material' || line.slice(7)!==current.material)
        throw new Error('OBJ material assignment changed or moved');
      header='faces';continue;
    }
    if(line.startsWith('f ')){
      if(triangles>=mesh.indices.length/3)throw new Error('OBJ contains more faces than the source');
      if(!current || header!=='faces')throw new Error('OBJ face is missing its material assignment');
      const tokens=line.slice(2).trim().split(/\s+/);
      if(tokens.length!==3)throw new Error('OBJ contains a non-triangulated source face');
      for(let i=0;i<3;i++){
        const sourceIndex=mesh.indices[triangles*3+i]+1;
        const wanted=uvs&&normals?`${sourceIndex}/${sourceIndex}/${sourceIndex}`:
          uvs?`${sourceIndex}/${sourceIndex}`:normals?`${sourceIndex}//${sourceIndex}`:`${sourceIndex}`;
        if(tokens[i]!==wanted)throw new Error('OBJ face indices or attribute references differ from the source');
      }
      triangles++;
      if(triangles*3===current.end){section++;header='group';}
      continue;
    }
    if(/^o\s+\S/.test(line))continue;
    throw new Error('OBJ contains an unexpected source record');
  }
  if(section!==groups.length || v!==vertexCount || vt!==(uvs?vertexCount:0) || vn!==(normals?vertexCount:0) ||
     triangles!==mesh.indices.length/3)throw new Error('OBJ serialized source is incomplete');
  return {vertices:v,textureCoordinates:vt,normals:vn,triangles,exactSourceOrder:true,haloBspVerified:false};
}
