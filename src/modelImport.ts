import { copyTexture } from './haloDds.ts';
import type { AssetResult, Project, SceneObject, Vec3 } from './types';

// Native registration owns the file only. Placement belongs to document history.
export function importedPlacement(target:Project,latest:Project|undefined,
  result:Pick<AssetResult,'project'|'asset'>,position:Vec3=[0,0,0]){
  const {project,asset}=result;
  if(!latest||latest.id!==target.id||project.id!==target.id||
      latest.source?.sha256!==target.source?.sha256||project.source?.sha256!==target.source?.sha256)
    throw Error('The map changed during import. Return to the original map and place the model from its Asset Library.');
  const registered=project.assets.filter(row=>row.id===asset.id);
  if(registered.length!==1||registered[0].sha256!==asset.sha256||
      project.scene.some(row=>row.assetId===asset.id))
    throw Error('The imported model could not be matched to one unplaced asset. Reopen the map before placing it.');
  const object:SceneObject={id:'asset-'+crypto.randomUUID(),name:asset.name,kind:'Workshop mesh',
    tagId:null,assetId:asset.id,position,rotation:[0,0,0],scale:[1,1,1],visible:true,sourceOffset:null,rotationOffset:null};
  return {object,project:{...latest,assets:project.assets,scene:[...latest.scene,object]}};
}

// One explicitly selected source per window. Placement uses the usual project
// asset writer, so no temporary file or editor-only reference survives Save.
export type CopiedModel={name:string;obj:string};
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
