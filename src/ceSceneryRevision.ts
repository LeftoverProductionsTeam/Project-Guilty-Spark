import {ceImpactMaterials} from './haloObj';
import {assignCeShader, savedSceneryPath, impactSuffix} from './ceScenery';
import { assignNearModel, nearModelChoices } from './ceSceneryLods';
import type { Asset, AssetResult, Project } from './types';

/** A Spark OBJ carries one embedded image. Its users must change together. */
export function artworkTargets(asset:Asset,paths?:Record<string,string>){
  const linked=asset.materials.filter(name=>Object.hasOwn(paths??{},name)&&paths?.[name]?.startsWith('scenery/spark_art/'));
  return linked.length?[linked]:asset.materials.map(name=>[name]);
}

export function checkArtworkTargets(project:Project,asset:Asset,selected:string[]){
  if(!selected.length||!artworkTargets(asset,project.ceSceneryMaterials?.[asset.id]).some(group=>
      group.length===selected.length&&group.every((name,i)=>name===selected[i])))
    throw Error('Choose the parts that share this saved texture. To change a different part, assign a map shader to the linked parts first.');
}

export function artworkRevisionSlots(project:Project,asset:Asset,selected:string[]){
  checkArtworkTargets(project,asset,selected);
  return selected.map(name=>{
    const suffix=impactSuffix(project.ceSceneryMaterials?.[asset.id]?.[name]);
    return [name,suffix?ceImpactMaterials[Number(suffix.slice(1))][0]:'-'] as const;
  });
}

export function checkArtworkPlacements(project:Project,assetId:string,placementId:string,ids?:readonly string[]){
  if(!ids)return;
  const expected=new Set(ids);
  const live=project.scene.filter(row=>row.assetId===assetId);
  if(!expected.has(placementId)||expected.size!==ids.length||live.length!==ids.length||
      live.some(row=>!expected.delete(row.id)))
    throw Error('The placements changed. Review which objects use this model and try again.');
}

export function reviseSceneryArtwork(latest:Project,placementId:string,original:Asset,result:AssetResult,selected=original.materials,ids?:readonly string[]){
  checkArtworkPlacements(latest,original.id,placementId,ids);
  const {asset,mesh}=result;
  const path=savedSceneryPath(mesh.artworkSha256);
  checkArtworkTargets(latest,original,selected);
  if(!path || original.materials.length!==asset.materials.length ||
      original.materials.some((name,i)=>name!==asset.materials[i]) || original.vertices!==asset.vertices ||
      original.triangles!==asset.triangles || latest.scene.some(row=>row.assetId===asset.id))
    throw Error('The revised model could not be matched to this placement. The original is unchanged.');
  const {project}=reviewedGeometryRevision(latest,original.id,result,asset.sha256,ids?undefined:placementId);
  return selected.reduce((next,name)=>assignCeShader(next,asset,name,
    path+impactSuffix(latest.ceSceneryMaterials?.[original.id]?.[name])),project);
}

function sameGeometry(a: Asset, b: Asset) {
  return a.id === b.id && a.sha256 === b.sha256 && a.kind === b.kind && a.hasUvs === b.hasUvs &&
    a.triangles === b.triangles && a.vertices === b.vertices && a.materials.length === b.materials.length &&
    a.materials.every((name, i) => name === b.materials[i]);
}

function revisedDetail(latest: Project, original: Asset, imported: Project, stored: Asset, asset: Asset) {
  // The editor owns the current pairing. The native library may predate an unsaved cutoff edit.
  const pair = latest.ceSceneryLods?.[original.id];
  const existing = latest.ceSceneryLods?.[asset.id];
  for (const target of [existing, imported.ceSceneryLods?.[asset.id]]) {
    if (target && (!pair || target.nearAssetId !== pair.nearAssetId || target.nearSha256 !== pair.nearSha256 ||
        target.switchPixels !== pair.switchPixels || target.farSha256 !== asset.sha256)) {
      throw Error('The replacement has a different near model, switch threshold or file revision. Choose a separate OBJ or review its detail settings.');
    }
  }
  if (!pair) return latest;
  if (!existing && latest.scene.some(object => object.assetId === asset.id)) {
    throw Error('Other placements already use the replacement without a near model. Choose a separate OBJ to keep their detail unchanged.');
  }
  const near = nearModelChoices(latest, original).find(a => a.id === pair.nearAssetId && a.sha256 === pair.nearSha256);
  const library = { ...latest, assets: imported.assets };
  const retained = imported.assets.find(a => a.id === original.id);
  if (!near || pair.farSha256 !== original.sha256 || !Number.isInteger(pair.switchPixels) ||
      !retained || !sameGeometry(original, retained) ||
      !nearModelChoices(library, retained).some(a => sameGeometry(a, near))) {
    throw Error('The original detail pair changed or is missing. Review the near model in CE scenery materials before replacing this OBJ.');
  }
  if (!sameGeometry(stored, asset) || latest.assets.some(a => a.id === asset.id && !sameGeometry(a, stored)) ||
      !nearModelChoices(library, stored).some(a => sameGeometry(a, near))) {
    throw Error('The replacement cannot use the current near model. Keep the same material names and order, complete UVs and fewer triangles than the near model, up to 4,096. Or remove the pairing first.');
  }
  return assignNearModel(library, stored, near, pair.switchPixels);
}

/** The native handoff pins the original asset ID and the reviewed OBJ bytes.
 * Keep both library assets so Undo and later placements retain their own shaders. */
export function reviewedGeometryRevision(
  latest: Project, originalId: string, result: Pick<AssetResult, 'project' | 'asset'>, reviewedSha256: string,
  placementId?: string,
) {
  const { project: imported, asset } = result;
  const original = latest.assets.find(a => a.id === originalId);
  const stored = imported.assets.find(a => a.id === asset.id);
  if (latest.id !== imported.id || latest.source?.sha256 !== imported.source?.sha256 ||
      !original || original.kind !== 'obj' || original.id === asset.id ||
      !imported.assets.some(a => sameGeometry(a, original)) ||
      latest.assets.some(a => a.id === asset.id && !sameGeometry(a, asset)) ||
      !stored || stored.kind !== 'obj' || asset.kind !== 'obj' ||
      !sameGeometry(stored, asset) || asset.sha256 !== reviewedSha256) {
    throw Error(placementId ? 'The project or OBJ changed. Select the original model and try again.' :
      'The project or OBJ changed. Review the Blender geometry again before applying it.');
  }
  const selected = (object: Project['scene'][number]) =>
    object.assetId === originalId && (placementId === undefined || object.id === placementId);
  const count = latest.scene.filter(selected).length;
  if (placementId !== undefined && count !== 1) throw Error('The original placement changed. Select it and try again.');
  const detail = revisedDetail(latest, original, imported, stored, asset);
  const bindings = latest.ceSceneryMaterials;
  const source = bindings?.[originalId];
  const target = { ...imported.ceSceneryMaterials?.[asset.id], ...bindings?.[asset.id] };
  // Shared shaders affect every placement, including previously unassigned parts.
  const alreadyPlaced = latest.scene.some(object => object.assetId === asset.id);
  const matches = source && !latest.quickForge && !alreadyPlaced ? stored.materials.filter(name =>
    original.materials.includes(name) && asset.materials.includes(name) &&
    Object.hasOwn(source, name) && !Object.hasOwn(target, name)) : [];
  if (!count && !matches.length && detail.ceSceneryLods === latest.ceSceneryLods) return { count, project: latest };
  const project: Project = {
    ...detail,
    assets: imported.assets,
    scene: latest.scene.map(object => selected(object) ? { ...object, assetId: asset.id } : object),
  };
  if (source && matches.length) {
    project.ceSceneryMaterials = {
      ...bindings,
      [asset.id]: { ...target, ...Object.fromEntries(matches.map(name => [name, source[name]])) },
    };
  }
  return { count, project };
}
