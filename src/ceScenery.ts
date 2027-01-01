import { ceImpactMaterials } from './haloObj';
import { importedPlacement } from './modelImport';
import type { Asset, AssetResult, CeSceneryLod, MapInspection, MeshData, OpenProject, Project, Tag, Vec3 } from './types';
import { assignNearModel, nearModelChoices } from './ceSceneryLods';

function standardCeSource(project: Project, inspection: MapInspection) {
  return project.source?.sha256 === inspection.sha256 && [6, 7, 609].includes(inspection.header.version) &&
    inspection.header.scenarioType <= 1 && !inspection.header.extended && !inspection.header.compressed;
}

export function isCeSourceBuild(project: Project, inspection?: MapInspection | null) {
  const target = project.buildTargets?.find(item => item.id === project.activeBuildTarget);
  return !project.quickForge && target?.builder === 'invader-ce' &&
    ['haloCustomEdition', 'chupathingyCe'].includes(target.runtimeId) && target.ceCompatibleTagset && !target.openSauce &&
    !!inspection && standardCeSource(project,inspection);
}

/** Model compilation resolves the JMS basename against the editable tags. */
export function ceShaderPath(input: string): string {
  const path = input.trim().replaceAll('\\', '/').toLowerCase();
  const parts = path.split('/');
  if (new TextEncoder().encode(path).length > 240 || parts.some(part =>
    !part || /[. ]$|[<>:"|?*]|^(con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part) ||
    Array.from(part).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) ||
    !/^[a-z0-9_ -]{1,100}$/.test(parts.at(-1)!)) {
    throw Error('Enter a relative shader path without the tags folder or extension. Use letters, numbers, spaces, underscores or hyphens in the shader name.');
  }
  return path;
}

/** Only a unique local shader can supply this map's bitmap data. A typed
 * path outside the map is still a valid build input, never a filename guess. */
export function ceMapShaders(tags: MapInspection['tags']) {
  const byPath = new Map<string, Tag | null>();
  for (const tag of tags) {
    if (tag.external || (tag.class !== 'soso' && tag.class !== 'senv')) continue;
    try {
      const path = ceShaderPath(tag.path);
      const prior = byPath.get(path);
      if (prior === undefined) byPath.set(path, tag);
      else if (prior && (prior.id !== tag.id || prior.class !== tag.class)) byPath.set(path, null);
    } catch { /* The native scenery builder cannot use this basename. */ }
  }
  return byPath;
}

export type CeMapShaders = ReadonlyMap<string, Tag | null>;

export function ceShaderChoices(shaders: CeMapShaders) {
  return [...shaders].flatMap(([path, tag]) => tag ? [[path, tag.class] as const] : [])
    .sort(([a], [b]) => a.localeCompare(b));
}

export function impactSuffix(path?:string) {
  const suffix=path?.match(/^scenery\/spark_art\/gs_[a-f0-9]{32}_art(_(?:0|[1-9][0-9]?))$/)?.[1];
  return suffix && Number(suffix.slice(1))<ceImpactMaterials.length?suffix:'';
}
export function usesSavedTexture(path:string,base?:string) {
  return !!base && path===base+impactSuffix(path);
}
export function savedSceneryPath(digest?:string|null) {
  return digest && /^[a-f0-9]{64}$/.test(digest)
    ? 'scenery/spark_art/gs_'+digest.slice(0,32)+'_art' : undefined;
}

/** Export the active saved-texture assignment, never an obsolete source comment. */
export function workshopImpact(project:Project,asset:Asset,digest?:string){
  if(asset.materials.length!==1)return undefined;
  const path=project.ceSceneryMaterials?.[asset.id]?.[asset.materials[0]];
  if(!path||!usesSavedTexture(path,savedSceneryPath(digest)))return undefined;
  const suffix=impactSuffix(path);
  return suffix?ceImpactMaterials[Number(suffix.slice(1))]:undefined;
}

export function workshopArtworkParts(project:Project,asset:Asset,digest?:string){
  const paths=project.ceSceneryMaterials?.[asset.id],base=savedSceneryPath(digest);
  if(!base||!paths||asset.materials.length<2)return undefined;
  return Object.fromEntries(asset.materials.flatMap(name=>{
    if(!Object.hasOwn(paths,name)||!usesSavedTexture(paths[name],base))return [];
    const suffix=impactSuffix(paths[name]);
    return [[name,suffix?ceImpactMaterials[Number(suffix.slice(1))][0]:'-']];
  }));
}

// An asset-only workspace can carry the donor's assignments without a CE build.
// An editable CE project owns its choices, including intentionally cleared slots.
export function workshopTextureExport(project:Project,asset:Asset,
  mesh:Pick<MeshData,'artworkSha256'|'artworkMaterials'|'artworkImpact'>){
  const digest=mesh.artworkSha256;
  if(!savedSceneryPath(digest))return {};
  const target=project.buildTargets?.find(row=>row.id===project.activeBuildTarget);
  if(target?.builder==='invader-ce'||Object.hasOwn(project.ceSceneryMaterials??{},asset.id)){
    return {impact:workshopImpact(project,asset,digest),parts:workshopArtworkParts(project,asset,digest)};
  }
  if(asset.materials.length===1){
    const name=asset.materials[0],slots=mesh.artworkMaterials;
    const id=slots&&Object.hasOwn(slots,name)?slots[name]:mesh.artworkImpact;
    return {impact:ceImpactMaterials.find(([key])=>key===id)};
  }
  return {parts:mesh.artworkMaterials};
}

// File picker, dropped OBJ and in-window transfers share the native mesh and
// the same undoable placement. Never infer artwork from the file name.
export function placeImportedScenery(target:Project,latest:Project|undefined,
  result:Pick<AssetResult,'project'|'asset'|'mesh'>,inspection:MapInspection|null|undefined,
  position?:Vec3,reuse=false,impact='',placement?:import('./modelImport').CopiedModel['placement']){
  const {object,project:placed}=importedPlacement(target,latest,result,position,reuse,placement);
  // Undo keeps the registered source but rolls back its first material binding.
  // Only restore a dormant copy. Never change a placed or paired model on reuse.
  const id=result.asset.id;
  const inUse=reuse&&(latest?.scene.some(row=>row.assetId===id)||
    !!latest?.ceSceneryLods?.[id]||Object.values(latest?.ceSceneryLods??{}).some(lod=>lod.nearAssetId===id));
  const project=applyCopiedSceneryArtwork(placed,inspection,result.asset,result.mesh,inUse,impact||result.mesh.artworkImpact);
  return {object,project,assignedArtwork:project!==placed};
}

export function missingArtwork(asset:Asset,mesh:Pick<MeshData,'artworkSha256'|'artworkMaterials'|'artworkImpact'>,
  shaders:CeMapShaders,prior:Record<string,string>={}){
  const path=savedSceneryPath(mesh.artworkSha256);
  if(!path||!asset.hasUvs)return [];
  const parts=mesh.artworkMaterials;
  const named=!!parts&&Object.keys(parts).length>0;
  return asset.materials.flatMap((name):[string,string][]=>{
    if(Object.hasOwn(prior,name))return [];
    const id=named&&parts&&Object.hasOwn(parts,name)?parts[name]:
      !named&&asset.materials.length===1?mesh.artworkImpact||'-':undefined;
    const index=ceImpactMaterials.findIndex(([key])=>key===id);
    if(index<0&&id!=='-')return [];
    const shader=index<0?path:path+'_'+index;
    return shaders.has(shader)?[]:[[name,shader]];
  });
}

// Never change a reused model's
// existing placements, even if its creator deliberately left it unassigned.
export function applyCopiedSceneryArtwork(project:Project,inspection:MapInspection|null|undefined,
  asset:Asset,mesh:Pick<MeshData,'artworkSha256'|'artworkMaterials'>,reused:boolean,impact=''):Project {
  const path=savedSceneryPath(mesh.artworkSha256);
  if (!path || reused || !asset.hasUvs || !asset.materials.length ||
      project.ceSceneryMaterials?.[asset.id] || !isCeSourceBuild(project,inspection)) return project;
  if(asset.materials.length>1 || Object.keys(mesh.artworkMaterials??{}).length){
    if(!inspection)return project;
    const assigned=missingArtwork(asset,mesh,ceMapShaders(inspection.tags));
    if(!assigned.length)return project;
    if(!project.assets.some(row=>row.id===asset.id&&row.kind==='obj'&&row.sha256===asset.sha256))
      throw Error('Refresh the Asset Library before applying saved materials.');
    return {...project,ceSceneryMaterials:{...project.ceSceneryMaterials,[asset.id]:Object.fromEntries(assigned)}};
  }
  const index=ceImpactMaterials.findIndex(([id])=>id===impact);
  const shader=index<0?path:path+'_'+index;
  if (inspection && ceMapShaders(inspection.tags).has(shader)) return project;
  return assignCeShader(project,asset,asset.materials[0],shader);
}

// Only locally bound artwork uses negative renderer IDs. Native tag IDs are unsigned.
function savedLayerKey(mesh:MeshData){
  return mesh.artworkDetailSha256?mesh.artworkSha256+':'+mesh.artworkDetailSha256:mesh.artworkSha256;
}
export function savedScenerySlots(assets:Asset[],meshes:Record<string,MeshData>,bindings:Project['ceSceneryMaterials']) {
  const slots = new Map<string,{id:number;assetId:string;assetSha256:string;detail?:string}>();
  if (!bindings) return slots;
  for (const asset of assets) {
    const digest=meshes[asset.id]?.artworkSha256;
    const path=savedSceneryPath(digest);
    const key=digest&&savedLayerKey(meshes[asset.id]);
    if (!key || !path || slots.has(key) || !Object.values(bindings[asset.id]??{}).some(value=>usesSavedTexture(value,path))) continue;
    slots.set(key,{id:-1-slots.size,assetId:asset.id,assetSha256:asset.sha256,detail:meshes[asset.id].artworkDetailSha256});
  }
  return slots;
}

// Renderer slot numbers can shift when a binding is removed. Only reuse an
// upload for the same verified source, library asset and file revision.
export function sceneryTexturePlan(projectId:string,source:string|undefined,
  slots:Iterable<{id:number;assetId:string;assetSha256:string;detail?:string}>,visible:ReadonlySet<number>){
  return [...slots].filter(s=>visible.has(s.id)).map(s=>({
    ...s,key:JSON.stringify([projectId,source,s.assetId,s.assetSha256]),
  }));
}

export function retainedSceneryTextures<T>(plan:readonly {id:number;key:string}[],loaded:ReadonlyMap<string,T>){
  const result:Record<number,T>={};
  for(const {id,key} of plan){
    const image=loaded.get(key);
    if(image!==undefined)result[id]=image;
  }
  return result;
}

// Keep derived meshes local to one source's tag index. Immutable bindings let
// placements, Undo and unrelated edits share the same renderer buffers.
export function cePreviewMeshes(shaders: CeMapShaders, slots = new Map<string,{id:number}>()) {
  const cache = new WeakMap<MeshData, WeakMap<Record<string,string>, MeshData>>();
  function bind(mesh: MeshData, bindings: Record<string,string>): MeshData {
    if (mesh.source !== 'obj' || !mesh.parts?.length || !mesh.uvs?.length ||
        mesh.uvs.length * 3 !== mesh.positions.length * 2) return mesh;
    let byBindings = cache.get(mesh);
    if (!byBindings) cache.set(mesh, byBindings = new WeakMap());
    const cached = byBindings.get(bindings);
    if (cached) return cached;
    const materialRanges: NonNullable<MeshData['materialRanges']> = [];
    for (const {name,indexStart,indexCount} of mesh.parts) {
      if (!Object.hasOwn(bindings, name)) continue;
      const digest=mesh.artworkSha256;
      const tag = digest && usesSavedTexture(bindings[name],savedSceneryPath(digest))
        ? slots.get(savedLayerKey(mesh)!) : shaders.get(bindings[name]);
      if (!tag) continue;
      materialRanges.push({indexStart,indexCount,shaderTagId:tag.id,bspIndex:0,lightmapIndex:0,
        lightmapPage:-1,hasLightmapUvs:false,hasIncidentRadiosity:false,lightmapBitmapTagId:null});
    }
    // Match the native JMS import's V inversion in model_build.rs. The OBJ
    // triangles already face their normals in the editor's coordinate system.
    const result = materialRanges.length ? {
      ...mesh, materialRanges, uvs:mesh.uvs.map((uv,i) => i%2 ? 1-uv : uv),
    } : mesh;
    byBindings.set(bindings, result);
    return result;
  }
  return (meshes: Record<string,MeshData>, materials: Project['ceSceneryMaterials']) => {
    if (!materials || (!shaders.size && !slots.size)) return meshes;
    let result = meshes;
    for (const [assetId, bindings] of Object.entries(materials)) {
      if (!Object.hasOwn(meshes, assetId)) continue;
      const preview = bind(meshes[assetId], bindings);
      if (preview === meshes[assetId]) continue;
      if (result === meshes) result = {...meshes};
      result[assetId] = preview;
    }
    return result;
  };
}

// Match model_build.rs. The exporter bakes scale and rotation into the JMS
// vertices and places an identity frame at the original OBJ origin. Rotation
// preserves distance. Never substitute an AABB or scale an enclosing sphere.
const scaledRadii=new WeakMap<MeshData['positions'],{x:number;y:number;z:number;radius:number}>();
function scaledRadius(mesh:MeshData,[x,y,z]:Vec3){
  const p=mesh.positions;
  if(mesh.source!=='obj'||!p.length||p.length%3||![x,y,z].every(v=>Number.isFinite(v)&&v>0))return null;
  const prior=scaledRadii.get(p);
  if(prior&&prior.x===x&&prior.y===y&&prior.z===z)return prior.radius;
  let squared=0;
  for(let i=0;i<p.length;i+=3){
    const a=p[i]*x,b=p[i+1]*y,c=p[i+2]*z;
    squared=Math.max(squared,a*a+b*b+c*c);
  }
  if(!Number.isFinite(squared))return null;
  const radius=Math.sqrt(squared);
  scaledRadii.set(p,{x,y,z,radius});
  return radius;
}

export function ceSceneryLightingRadius(mesh:MeshData,scale:Vec3,near?:MeshData){
  if(!mesh.materialRanges?.length)return null;
  const farRadius=scaledRadius(mesh,scale),nearRadius=near?scaledRadius(near,scale):0;
  if(farRadius===null||nearRadius===null)return null;
  const radius=Math.fround(Math.max(farRadius,nearRadius)+.01);
  return radius<=1000?radius:null;
}

export function assignCeShader(project: Project, asset: Asset, material: string, input: string): Project {
  if (project.quickForge || asset.kind !== 'obj' || !asset.materials.includes(material) ||
      !project.assets.some(a => a.id === asset.id && a.sha256 === asset.sha256))
    throw Error('Select the current imported OBJ and one of its materials.');
  const path = input ? ceShaderPath(input) : '';
  const all = { ...project.ceSceneryMaterials };
  const bindings = { ...all[asset.id] };
  if (Object.hasOwn(bindings, material) ? bindings[material] === path : !path) return project;
  if (path) all[asset.id] = { ...bindings, [material]: path };
  else {
    delete bindings[material];
    if (Object.keys(bindings).length) all[asset.id] = bindings;
    else delete all[asset.id];
  }
  const next: Project = { ...project, ceSceneryMaterials: all };
  if (!Object.keys(all).length) delete next.ceSceneryMaterials;
  return next;
}

/** Copy one chosen shader to empty slots in a single history entry. */
export function fillCeMaterials(project:Project,asset:Asset,from:string):Project {
  const paths=project.ceSceneryMaterials?.[asset.id];
  if(!paths || !Object.hasOwn(paths,from) || !paths[from] || !asset.materials.includes(from) ||
     project.quickForge || asset.kind!=='obj' || !project.assets.some(a=>a.id===asset.id && a.sha256===asset.sha256))
    throw Error('Select an assigned material on the current model.');
  const missing=asset.materials.filter(name=>!Object.hasOwn(paths,name)||!paths[name]);
  if(!missing.length)return project;
  const shader=ceShaderPath(paths[from]);
  return {...project,ceSceneryMaterials:{...project.ceSceneryMaterials,
    [asset.id]:{...paths,...Object.fromEntries(missing.map(name=>[name,shader]))}}};
}

/** Check a donor's pair before copying either model. The donor can have a
 * different active build target, but its inspected map and both pins must match. */
export function transferCeDetail(
  target: Project, inspection: MapInspection | null, source: OpenProject | null, original: Asset,
): CeSceneryLod | undefined {
  const lods = source?.project.ceSceneryLods;
  if (!isCeSourceBuild(target,inspection) || !source || !lods || !Object.hasOwn(lods,original.id)) return;
  if (!source.inspection || source.project.quickForge || !standardCeSource(source.project,source.inspection))
    throw Error('Reopen the source CE map to verify its scenery detail levels before copying.');
  const pair = lods[original.id];
  const far = source.project.assets.find(a => a.id === original.id);
  if (!pair || !far || original.kind !== 'obj' || far.sha256 !== original.sha256 || pair.farSha256 !== far.sha256)
    throw Error('The source far model changed. Refresh the Asset Library and review the pair.');
  if (!Number.isInteger(pair.switchPixels) || pair.switchPixels < 1 || pair.switchPixels > 4096)
    throw Error('Set the source switch size to a whole number from 1 to 4,096 pixels before copying.');
  if (!nearModelChoices(source.project,far).some(a => a.id === pair.nearAssetId && a.sha256 === pair.nearSha256))
    throw Error('The source near model is missing, changed or incompatible. Review Near model in the source Inspector.');
  return pair;
}

/** A copied OBJ has its own asset ID. Reuse a destination shader only when
 * the source proves the same full path and class. Shader pixels can differ
 * between maps. Private materials instead require the digest read from the copied OBJ. */
export function transferCeMaterials(
  target: Project, inspection: MapInspection | null, copy: Asset,
  source: OpenProject | null, original: Asset, nearCopy?: Asset | null, copiedArtwork?: string | Pick<MeshData,'artworkSha256'|'artworkImpact'|'artworkMaterials'> | null,
) {
  if (copy.kind !== 'obj' || copy.sha256 !== original.sha256 || original.kind !== 'obj' ||
      !target.assets.some(a => a.id === copy.id && a.sha256 === copy.sha256 && a.kind === 'obj'))
    throw Error('The copied OBJ does not match the selected model. Refresh the Asset Library.');
  if (!inspection || !isCeSourceBuild(target,inspection)) return target;
  const pair = transferCeDetail(target,inspection,source,original);
  if (pair) {
    if (!nearCopy || nearCopy.kind !== 'obj' || nearCopy.sha256 !== pair.nearSha256)
      throw Error('The matching near model was not copied. Refresh the Asset Library and copy both levels together.');
    const prior = target.ceSceneryLods?.[copy.id];
    if (prior && (prior.nearAssetId !== nearCopy.id || prior.nearSha256 !== nearCopy.sha256 ||
        prior.farSha256 !== copy.sha256 || prior.switchPixels !== pair.switchPixels))
      throw Error('The destination model already has different detail settings. Refresh the Asset Library.');
    target = assignNearModel(target,copy,nearCopy,pair.switchPixels);
  } else if (nearCopy) {
    throw Error('The source detail pair changed during the copy. Refresh the Asset Library and try again.');
  }
  const bindings = source?.project.ceSceneryMaterials?.[original.id];
  if (!source?.project.assets.some(a => a.id===original.id && a.kind==='obj' && a.sha256===copy.sha256))
    return target;
  // A fresh library copy carries its own decoded artwork even when the donor
  // has no CE tags. Never substitute it for an unresolved authored shader.
  const artwork=typeof copiedArtwork==='string'?{artworkSha256:copiedArtwork}:copiedArtwork;
  if (!bindings && artwork && copy.id!==original.id && copy.materials.length===original.materials.length &&
      copy.materials.every((name,i)=>original.materials[i]===name)) {
    return applyCopiedSceneryArtwork(target,inspection,copy,artwork,false,artwork.artworkImpact);
  }
  if (!bindings) return target;
  const donor = source.inspection && source.project.source?.sha256 === source.inspection.sha256 &&
    [6,7,609].includes(source.inspection.header.version) ? ceMapShaders(source.inspection.tags) : null;
  const local = ceMapShaders(inspection.tags);
  const privatePath = savedSceneryPath(artwork?.artworkSha256);
  const originalNames = new Set(original.materials);
  const prior = target.ceSceneryMaterials?.[copy.id] ?? {};
  const matches = copy.materials.flatMap(name => {
    if (!Object.hasOwn(bindings,name) || !originalNames.has(name) || Object.hasOwn(prior,name)) return [];
    const path = bindings[name];
    if (path.startsWith('scenery/spark_art/'))
      return copy.hasUvs && usesSavedTexture(path,privatePath) && !local.has(path) ? [[name,path]] : [];
    const shader = donor?.get(path);
    return shader && local.get(path)?.class===shader.class ? [[name,path]] : [];
  });
  return matches.length ? {...target, ceSceneryMaterials: {
    ...target.ceSceneryMaterials, [copy.id]:{...prior,...Object.fromEntries(matches)},
  }} : target;
}
