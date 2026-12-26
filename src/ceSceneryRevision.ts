import type { AssetResult, Project } from './types';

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
      !imported.assets.some(a => a.id === originalId && a.kind === 'obj' && a.sha256 === original.sha256) ||
      latest.assets.some(a => a.id === asset.id && (a.kind !== 'obj' || a.sha256 !== reviewedSha256)) ||
      !stored || stored.kind !== 'obj' || asset.kind !== 'obj' ||
      stored.sha256 !== reviewedSha256 || asset.sha256 !== reviewedSha256) {
    throw Error(placementId ? 'The project or OBJ changed. Select the original model and try again.' :
      'The project or OBJ changed. Review the Blender geometry again before applying it.');
  }
  const selected = (object: Project['scene'][number]) =>
    object.assetId === originalId && (placementId === undefined || object.id === placementId);
  const count = latest.scene.filter(selected).length;
  if (placementId !== undefined && count !== 1) throw Error('The original placement changed. Select it and try again.');
  const bindings = latest.ceSceneryMaterials;
  const source = bindings?.[originalId];
  const target = { ...imported.ceSceneryMaterials?.[asset.id], ...bindings?.[asset.id] };
  const matches = source && !latest.quickForge ? stored.materials.filter(name =>
    original.materials.includes(name) && asset.materials.includes(name) &&
    Object.hasOwn(source, name) && !Object.hasOwn(target, name)) : [];
  if (!count && !matches.length) return { count, project: latest };
  const project: Project = {
    ...latest,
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
