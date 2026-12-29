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
export function setModelCopy(source:CopiedModel|null){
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
