import {readSourceTree,SOURCE_TREE_LIMIT} from './sourceZip.ts';
import { copyTexture, type SavedArtworkLayers } from './haloDds.ts';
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
export function packagePlacement(value:unknown):CopiedModel['placement']{
  if(value===undefined)return;
  const triple=(v:unknown):v is Vec3=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
  if(!value||typeof value!=='object'||!('rotation' in value)||!triple(value.rotation))
    throw Error('Invalid rotation in the model package. Export the model again.');
  if(!('position' in value))return {rotation:[...value.rotation]};
  if(!triple(value.position))throw Error('Invalid position in the model package. Export the model again.');
  return {rotation:[...value.rotation],position:[...value.position]};
}

function imageHeader(kind:'dds'|'detail',encoded:string,payloadHash:string){
  if(!/^[a-f0-9]{64}$/.test(payloadHash)||encoded.length>Math.ceil(16*1024*1024/3)*4)
    throw Error('Choose a texture up to 16 MiB.');
  const parts=['# spark-'+kind+'-v1 '+payloadHash];
  for(let i=0;i<encoded.length;i+=1024)parts.push('#:'+encoded.slice(i,i+1024));
  parts.push('# end-spark-dds');
  return parts.join('\n')+'\n';
}
export function withModelArtwork(model:CopiedModel, encoded:string, payloadHash:string):CopiedModel{
  const obj=imageHeader('dds',encoded,payloadHash)+model.obj;
  if(new TextEncoder().encode(obj).length>64*1024*1024)
    throw Error('Model and artwork exceed 64 MiB together. Copy them separately.');
  return {...model,name:model.name+'_dds',obj};
}
// Keep ordinary geometry exports free of artwork. A requested texture must
// belong to the selected model revision before any download starts.
export async function workshopModelExport(model:CopiedModel,payloadHash:string|undefined,
  readArtwork?:()=>Promise<SavedArtworkLayers>,detailHash?:string){
  if(!readArtwork)return model;
  if(!payloadHash)throw Error('This model has no verified texture. Select the saved model again.');
  const [encoded,detail,mapping]=await readArtwork();
  const repeat=mapping?.[4];
  if(Boolean(detail)!==Boolean(detailHash)|| (detail && !repeat))
    throw Error('The saved detail image changed. Reopen the model before exporting.');
  if(repeat===undefined)return withModelArtwork(model,encoded,payloadHash);
  if(!Number.isFinite(repeat)||repeat<=0||repeat>1024||!/^# CE texture /m.test(model.obj))
    throw Error('Assign the saved texture to a surface before exporting its detail layer.');
  // The mesh already carries the transformed UVs. Only detail repetition is still shader-side.
  const header=model.obj.match(/^(?:#[^\n]*\n)*/)?.[0]??'';
  const obj=(detail?imageHeader('detail',detail,detailHash!):'')+header+
    '# CE artwork UV 1 1 0 0 '+repeat+'\n'+model.obj.slice(header.length);
  return withModelArtwork({...model,obj},encoded,payloadHash);
}
export function copiedModelName(label:string,datum:number){
  const stem=label.split(/[\\/]/).pop()?.replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,60)||'model';
  return 'h2_'+stem+'_'+datum.toString(16);
}

/** Open Spark's flat Halo 2 model package in memory. Native OBJ and DDS validation
 * still runs before registration. Never follow paths from the material library. */
export async function readModelPackage(file:Blob):Promise<CopiedModel>{
  if('name' in file&&typeof file.name==='string'&&/\.obj$/i.test(file.name))return readSparkObj(file);
  const invalid=()=>Error('Choose a Spark Halo 2 textured OBJ ZIP. Export it again if the files were changed.');
  if(!file.size||file.size>SOURCE_TREE_LIMIT)throw invalid();
  const bytes=new Uint8Array(await file.arrayBuffer());
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const files=(()=>{try{return readSourceTree(bytes);}catch{throw invalid();}})();
  const text=(name:string)=>{
    const value=files.get(name);
    if(!value?.length)throw invalid();
    return decoder.decode(value);
  };
  const info=JSON.parse(text('source.json'));
  const datum=(n:unknown):n is number=>typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<0xffffffff;
  const hash=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/i.test(s);
  if(typeof info?.modelLabel!=='string'||info.schemaVersion!==1||info.game!=='Halo 2'||info.edition!=='MCC'||info.imageIndexBase!==0||
     ![info.model,info.shader,info.bitmap,info.image].every(datum)||info.image>65535||
     !hash(info.payloadSha)||!hash(info.mapSha))throw invalid();
  const name='h2_'+info.model.toString(16)+'_'+(info.image+1);
  const obj=text(name+'.obj'),mtl=text(name+'.mtl'),dds=files.get(name+'.dds');
  const material=obj.match(/^usemtl (.+)$/m)?.[1];
  if(!material||!obj.startsWith('mtllib '+name+'.mtl\n')||
     mtl!=='newmtl '+material+'\nKd 1 1 1\nmap_Kd '+name+'.dds\n'||
     !dds||dds.length<=128||new DataView(dds.buffer,dds.byteOffset,4).getUint32(0,true)!==0x20534444||
     files.size!==(info.collision?5:4)||files.has('collision.obj')!==!!info.collision)throw invalid();
  const linked=obj.includes('\n# spark-collision-v1\n');
  if(info.collision&&!linked)throw Error('This ZIP has separate collision. Export a linked model with up to 4,096 collision triangles or import the OBJ alone for visible geometry.');
  if(linked!==!!info.collision?.linkedInObj)throw invalid();
  const digest=await crypto.subtle.digest('SHA-256',dds.slice(128));
  const payload=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
  if(payload!==info.payloadSha.toLowerCase())throw Error('The DDS does not match this model package. Export the ZIP again.');
  const chunks:string[]=[];
  for(let i=0;i<dds.length;i+=16384)chunks.push(String.fromCharCode(...dds.subarray(i,i+16384)));
  const origin=['# Halo 2 MCC map SHA-256 '+info.mapSha,
    '# Render model '+info.model.toString(16)+' shader '+info.shader.toString(16),
    '# Bitmap '+info.bitmap.toString(16)+' image '+info.image+' payload SHA-256 '+payload];
  // Match the direct-copy object header so both routes reuse the same native source.
  const copyName=copiedModelName(info.modelLabel,info.model);
  const body=obj.slice(obj.indexOf('\n')+1).replace(/^o [^\n]+$/m,'o '+copyName.slice(0,60));
  return withModelArtwork({name:copyName,placement:packagePlacement(info.cePlacement),obj:[...origin,body].join('\n')},btoa(chunks.join('')),payload);
}

// Keep placement outside the registered source identity. The native reader
// accepts this comment before the visible geometry, never inside the hull.
const transferLine='\n# spark-placement-v1 ';
async function transferChecksum(obj:string,metadata:string){
  const bytes=new TextEncoder().encode(metadata+'\n'+obj);
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function sparkObjFile(model:CopiedModel){
  const start=model.obj.indexOf('\n# Bitmap ');
  const end=model.obj.indexOf('\n',start+1);
  if(start<0||end<0)throw Error('Choose a textured Halo 2 model again.');
  const metadata=JSON.stringify({name:model.name,placement:packagePlacement(model.placement)});
  const body=new Blob([model.obj]);
  if(body.size+transferLine.length+65+metadata.length>48*1024*1024)
    throw Error('This file exceeds 48 MiB. Use Copy to transfer the model directly.');
  const checksum=await transferChecksum(model.obj,metadata);
  // The DDS and the three source comments are ASCII, so end is also a byte offset.
  return new Blob([body.slice(0,end),transferLine,checksum,' ',metadata,body.slice(end)],{type:'text/plain;charset=utf-8'});
}
async function readSparkObj(file:Blob):Promise<CopiedModel>{
  const invalid=()=>Error('Choose a textured Spark OBJ saved from Halo 2. For other OBJ files use Import model.');
  if(!file.size||file.size>48*1024*1024)throw invalid();
  const bytes=await file.arrayBuffer();
  let text:string;
  try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw invalid();}
  const start=text.indexOf(transferLine),end=text.indexOf('\n',start+1);
  if(!text.startsWith('# spark-dds-v1 ')||start<0||end<0||end-start>512||
      text.indexOf(transferLine,end)>=0||!text.startsWith('# Bitmap ',text.lastIndexOf('\n',start-1)+1))throw invalid();
  const record=text.slice(start+transferLine.length,end);
  if(!/^[a-f0-9]{64} /.test(record))throw invalid();
  const metadata=record.slice(65);
  let data;
  try{data=JSON.parse(metadata);}catch{throw invalid();}
  if(typeof data?.name!=='string'||!/^h2_[a-zA-Z0-9_-]{1,60}_[a-f0-9]{1,8}_dds$/.test(data.name))throw invalid();
  const placement=packagePlacement(data.placement),obj=text.slice(0,start)+text.slice(end);
  if(await transferChecksum(obj,metadata)!==record.slice(0,64))
    throw Error('The Spark OBJ changed or is incomplete. Export it again from Halo 2. For intentional geometry edits use Import model.');
  return {name:data.name,placement,obj};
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
