import type {OpenProject,MeshData,SceneObject,Vec3} from './types';
import {assemblySignature} from './bspAssembly';
import type {BspAssembly,AssemblyReport} from './bspAssembly';
import type {Project} from './types';
import type {OwnedSourceMesh} from './useOwnedForgeModels';
import {resolveBspMesh} from './renderView';

import {lookupTag, matchesSourceTag, type SourceTagIdentity} from './editor';
import {isMaterialShader} from './shaderTextureMatching';

// Render resources belong to the temporary preview. Only the saved source
// document can accept edits, even if both maps reuse the same tag number.
export function assemblyMaterialOwner(source: AssemblyViewportSource, plan: BspAssembly, tagId: number): SourceTagIdentity | null {
 const {project,inspection}=source.open;
 const sha256=plan.donorSource.sha256;
 if(!plan.donorProjectId || !sha256 || plan.donorProjectId===project.id ||
    !inspection || inspection.sha256!==sha256 || project.source?.sha256!==sha256 ||
    project.source.cacheVersion!==plan.donorSource.cacheVersion)return null;
 const shader=lookupTag(inspection.tags,tagId);
 if(!shader?.path || !isMaterialShader(shader.class))return null;
 return {projectId:plan.donorProjectId,sha256,tagId,tagClass:shader.class,path:shader.path};
}

// Only copy the shader path into the existing terrain recipe. The native
// join checks floor UVs, collision and clearance before Apply is enabled.
export function paintTerrainJoin(plan:BspAssembly, source:OpenProject|AssemblyViewportSource, pick:SourceTagIdentity) {
 const seam=plan.terrainSeam;
 if(!seam || plan.separateNativeBsps || plan.rebuildNativeConnector)return null;
 const donor='open' in source;
 if(donor){
   const owner=assemblyMaterialOwner(source,plan,pick.tagId);
   if(!owner || owner.projectId!==pick.projectId || owner.sha256!==pick.sha256 ||
      owner.tagClass!==pick.tagClass || owner.path!==pick.path)return null;
 }else if(pick.projectId===plan.donorProjectId || !matchesSourceTag(source,pick))return null;
 const map=donor?source.open:source;
 const tag=lookupTag(map.inspection?.tags,pick.tagId);
 if(tag?.class!=='senv'||tag.shaderPreview?.alphaTest||tag.shaderPreview?.alphaBlended||/clip/i.test(tag.path))return null;
 const part=donor?plan.donorBspIndex:(plan.baseBspIndex??0);
 if(!map.inspection?.renderMesh?.materialRanges?.some(range=>range.bspIndex===part && range.shaderTagId===tag.id && range.indexCount>=3))return null;
 const key=donor?'donorShaderPath':'baseShaderPath';
 if(seam[key]===tag.path)return plan;
 return {...plan,terrainSeam:{...seam,[key]:tag.path}};
}

export interface AssemblyViewportSource {open:OpenProject;terrain:MeshData;surfaces:OwnedSourceMesh[];placements:SceneObject[];warning:string|null;}
/** Read the exact saved donor. Region motion changes its matrix, never source
 * vertices, UVs, shader IDs or the identity used by native bitmap readers. */
export function assemblyViewportSource(open:OpenProject,plan:BspAssembly,includeGameplay=false):AssemblyViewportSource {
 const inspection=open.inspection,source=open.project.source;
 if(!inspection||!source||inspection.sha256!==plan.donorSource.sha256||source.sha256!==inspection.sha256||source.cacheVersion!==plan.donorSource.cacheVersion)throw Error('The donor preview belongs to another native source revision');
 const mesh=inspection.renderMesh?.indices.length?inspection.renderMesh:inspection.mesh;
 if(!Number.isInteger(plan.donorBspIndex)||plan.donorBspIndex<0||plan.donorBspIndex>=(mesh.parts?.length??0))throw Error('The selected donor BSP is unavailable');
 const terrain=resolveBspMesh(inspection,'render',plan.donorBspIndex);
 if(!terrain?.indices.length)throw Error('The donor BSP has no verified source geometry');
 // Render streams use generic BSP numbers; collision parts retain scenario
 // reference names in the same native BSP order. Never bind by render labels.
 const part=inspection.mesh.parts?.[plan.donorBspIndex];if(!part)throw Error('The selected donor scenario BSP is unavailable');
 const normalize=(path:string)=>path.replaceAll('\\','/').toLowerCase();const name=normalize(part.name),candidates=inspection.tags.filter(tag=>tag.class==='sbsp');
 let tags=candidates.filter(tag=>normalize(tag.path)===name);
 if(!tags.length&&!name.includes('/'))tags=candidates.filter(tag=>normalize(tag.path).split('/').at(-1)===name);
 if(tags.length!==1)throw Error(tags.length?'The donor BSP tag identity is ambiguous':'The donor scenario BSP tag identity is unavailable');
 const surfaces:OwnedSourceMesh[]=[{project:open.project,inspection,mesh:terrain,tagId:tags[0].id,bsp:true}];
 const tagsById=new Map(inspection.tags.map(tag=>[tag.id,tag]));
 const placements=inspection.mesh.parts?.length===1 ? inspection.objects.filter(object=>object.visible&&(
   plan.includeDonorScenery&&object.tagId!==null&&tagsById.get(object.tagId)?.class==='scen' ||
   includeGameplay&&['Player spawn','Vehicle','Netgame item'].includes(object.kind)
 )) : [];
 const seen=new Set<number>();
 for(const {tagId} of placements){
   if(tagId===null||seen.has(tagId))continue;
   const model=inspection.modelMeshes?.[tagId];
   if(model){seen.add(tagId);surfaces.push({project:open.project,inspection,mesh:model,tagId});}
 }
 const warning=!inspection.renderMesh?.indices.length?'Donor render surfaces unavailable; showing native collision geometry.':plan.includeDonorScenery&&inspection.mesh.parts?.length!==1?'Scenery preview is unavailable for this multi-BSP donor; native placement validation remains separate.':null;
 return {open,terrain,surfaces,placements,warning};
}
export function assemblyBounds(mesh:MeshData,translation:Vec3,yawDegrees:number):{min:Vec3;max:Vec3}{
 if(![...translation,yawDegrees].every(Number.isFinite))throw Error('Invalid donor transform');
 const min:Vec3=[Infinity,Infinity,Infinity],max:Vec3=[-Infinity,-Infinity,-Infinity],angle=yawDegrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
 for (const index of mesh.indices) {
  const offset = index * 3;
  if (!Number.isSafeInteger(index) || index < 0 || offset + 2 >= mesh.positions.length)
   throw Error('Invalid donor geometry index');
  const x = mesh.positions[offset], y = mesh.positions[offset + 1];
  const worldX = c * x - s * y + translation[0];
  const worldY = s * x + c * y + translation[1];
  const worldZ = mesh.positions[offset + 2] + translation[2];
  if (!Number.isFinite(worldX) || !Number.isFinite(worldY) || !Number.isFinite(worldZ))
   throw Error('Invalid donor geometry');
  min[0] = Math.min(min[0], worldX); max[0] = Math.max(max[0], worldX);
  min[1] = Math.min(min[1], worldY); max[1] = Math.max(max[1], worldY);
  min[2] = Math.min(min[2], worldZ); max[2] = Math.max(max[2], worldZ);
 }
 return {min,max};
}

/** A late check cannot replace another map, a newer edit or another donor. */
export function currentAssemblyPreview(project:Project,preview:AssemblyReport['viewport']){
 return preview&&preview.projectId===project.id&&preview.sourceSha256===project.source?.sha256&&preview.donorSha256===project.bspAssembly?.donorSource.sha256&&assemblySignature(preview.assembly)===assemblySignature(project.bspAssembly??null)?preview:undefined;
}

/** Only this window's draft based on the present saved revision may own a preview. */
export function currentAssemblyDraftPreview(project:Project,draft:BspAssembly|null,baseline:string,preview:AssemblyReport['viewport']){
 if(!draft||baseline!==assemblySignature(project.bspAssembly??null))return undefined;
 return currentAssemblyPreview({...project,bspAssembly:draft},preview);
}
