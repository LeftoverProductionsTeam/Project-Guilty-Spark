import { copyTexture } from './haloDds.ts';
import type { AssetResult, Project, SceneObject, Vec3 } from './types';

// A repeated copy shares the existing material bindings. Hash the complete
// source (including the selected image and collision) only on a name match.
export async function matchingModelCopy(project:Project,copy:CopiedModel){
  const candidates=project.assets.filter(a=>a.kind==='obj'&&a.name===copy.name+'.obj');
  if(!candidates.length)return;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(copy.obj));
  const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  const matches=candidates.filter(a=>a.sha256===hash);
  if(matches.length>1)throw Error('Several copies have the same geometry. Choose the one with your preferred material in the Asset Library.');
  return matches[0];
}

// Native registration owns the file only. Placement belongs to document history.
export function importedPlacement(target:Project,latest:Project|undefined,
  result:Pick<AssetResult,'project'|'asset'>,position:Vec3=[0,0,0],reuse=false,placement?:CopiedModel['placement']){
  const {project,asset}=result;
  if(!latest||latest.id!==target.id||project.id!==target.id||
      latest.source?.sha256!==target.source?.sha256||project.source?.sha256!==target.source?.sha256)
    throw Error('The map changed during import. Return to the original map and place the model from its Asset Library.');
  const registered=project.assets.filter(row=>row.id===asset.id);
  if(registered.length!==1||registered[0].sha256!==asset.sha256||
      (reuse ? !latest.assets.some(row=>row.kind==='obj'&&row.id===asset.id&&row.sha256===asset.sha256)
        : project.scene.some(row=>row.assetId===asset.id)))
    throw Error(reuse?'The library model changed. Select it again in the Asset Library.':'The imported model could not be matched to one unplaced asset. Reopen the map before placing it.');
  const rotation:Vec3=placement?[...placement.rotation]:[0,0,0];
  if(placement?.position)position=[...placement.position];
  if(rotation.length!==3||position.length!==3||![...rotation,...position].every(Number.isFinite))
    throw Error('The model placement is invalid. Choose a location in the destination map.');
  const object:SceneObject={id:'asset-'+crypto.randomUUID(),name:asset.name,kind:'Workshop mesh',
    tagId:null,assetId:asset.id,position,rotation,scale:[1,1,1],visible:true,sourceOffset:null,rotationOffset:null};
  return {object,project:{...latest,assets:reuse?latest.assets:project.assets,scene:[...latest.scene,object]}};
}

// One explicitly selected source per window. Placement uses the usual project
// asset writer, so no temporary file or editor-only reference survives Save.
export type CopiedModel={name:string;obj:string;impact?:string;placement?:{rotation:Vec3;position?:Vec3}};
export function copiedPlacement(pose:readonly number[]|undefined,mode:'local'|'rotation'|'exact'):CopiedModel['placement']{
  if(mode==='local'||!pose)return undefined;
  const [x,y,z,yaw,pitch,roll]=pose;
  if(![x,y,z,yaw,pitch,roll].every(Number.isFinite))throw Error('Select a scenery placement with a valid position and rotation.');
  const placement:NonNullable<CopiedModel['placement']>={rotation:[yaw,pitch,roll]};
  if(mode==='exact')placement.position=[x,y,z];
  return placement;
}
export function withModelArtwork(model:CopiedModel, encoded:string, payloadHash:string):CopiedModel{
  if(!/^[a-f0-9]{64}$/.test(payloadHash)||encoded.length>Math.ceil(16*1024*1024/3)*4)
    throw Error('Choose a texture up to 16 MiB.');
  const parts=['# spark-dds-v1 '+payloadHash];
  for(let i=0;i<encoded.length;i+=1024)parts.push('#:'+encoded.slice(i,i+1024));
  parts.push('# end-spark-dds',model.obj);
  const obj=parts.join('\n');
  if(new TextEncoder().encode(obj).length>64*1024*1024)
    throw Error('Model and artwork exceed 64 MiB together. Copy them separately.');
  return {...model,name:model.name+'_dds',obj};
}
// Keep ordinary geometry exports free of artwork. A requested texture must
// belong to the selected model revision before any download starts.
export async function workshopModelExport(model:CopiedModel,payloadHash:string|undefined,
  readArtwork?:()=>Promise<string>){
  if(!readArtwork)return model;
  if(!payloadHash)throw Error('This model has no verified texture. Select the saved model again.');
  const encoded=await readArtwork();
  return withModelArtwork(model,encoded,payloadHash);
}
let selection:CopiedModel|null=null;
const listeners=new Set<()=>void>();
export const currentModelCopy=()=>selection;
export function subscribeModelCopy(listener:()=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export function setModelCopy(source:CopiedModel|null, texture?:File){
  // Validate the artwork before replacing a previous model. Keep the File
  // outside the native OBJ request and available after successful placement.
  if(texture)copyTexture(texture);
  selection=source;
  for(const listener of listeners)listener();
}

/** Dropped FBX files keep the animation route. The model picker explicitly
 * requests static geometry from the same file type. */
export function isModelDrop(path: string): boolean {
  return /\.(obj|glb|gltf|jms)$/i.test(path);
}

export function isAssetDrop(path: unknown): path is string {
  return typeof path === 'string' && (isModelDrop(path) || /\.(wav|ogg)$/i.test(path));
}

export function isAnimationDrop(path: string): boolean {
  return /\.(jma|jmm|jmo|jmr|jmt|jmz|fbx|model_animations)$/i.test(path);
}

export const modelImportHelp = 'Choose OBJ, GLB, glTF, JMS 8200 or static FBX. Static FBX needs Halo CE Mod Tools (H1A) and one parent named frame. Dropping FBX imports animation.';
export const modelImportScope = 'Spark stores geometry, normals, UVs and material groups as OBJ. Use GLB, embedded glTF or glTF with a matching .bin alongside it. One Halo unit is 3.048 metres.';
