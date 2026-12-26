import type { Asset, Project } from './types';

function pinnedModel(asset: Asset, limit: number) {
  return asset.kind === 'obj' && !!asset.id.trim() && /^[a-f0-9]{64}$/i.test(asset.sha256) &&
    asset.hasUvs && Number.isInteger(asset.vertices) && asset.vertices >= 3 && asset.vertices <= 65535 &&
    Number.isInteger(asset.triangles) && asset.triangles > 0 && asset.triangles <= limit &&
    asset.materials.length > 0 && asset.materials.length <= 256 && asset.materials.every(name => name.trim());
}

/** Far geometry supplies collision and shader assignments. The native build
 * checks actual OBJ bytes, complete UV coverage and equivalent bounds. */
export function nearModelChoices(project: Project, far: Asset): Asset[] {
  const lods = project.ceSceneryLods ?? {};
  if (project.quickForge || !pinnedModel(far, 4096) || new Set(far.materials).size !== far.materials.length ||
      Object.values(lods).some(lod => lod.nearAssetId === far.id)) return [];
  const ids = new Map<string,number>();
  for (const {id} of project.assets) ids.set(id, (ids.get(id) ?? 0) + 1);
  if (ids.get(far.id) !== 1 || !project.assets.some(a => a.id === far.id && a.sha256 === far.sha256)) return [];
  return project.assets.filter(near =>
    near.id !== far.id && ids.get(near.id) === 1 && !Object.hasOwn(lods, near.id) &&
    pinnedModel(near, 32768) && near.sha256.toLowerCase() !== far.sha256.toLowerCase() && near.triangles > far.triangles &&
    near.materials.length === far.materials.length &&
    near.materials.every((name, i) => name === far.materials[i]));
}

export function assignNearModel(project: Project, far: Asset, near?: Asset, switchPixels = 128): Project {
  const stored = project.assets.find(asset => asset.id === far.id);
  if (project.quickForge || stored?.kind !== 'obj' || stored.sha256 !== far.sha256)
    throw Error('Select the current CE scenery model before changing its detail.');
  const lods = { ...project.ceSceneryLods };
  const previous = lods[far.id];
  if (!near) {
    if (!previous) return project;
    delete lods[far.id];
  } else {
    if (!Number.isInteger(switchPixels) || switchPixels < 1 || switchPixels > 4096)
      throw Error('Enter a whole number from 1 to 4,096 pixels.');
    if (!nearModelChoices(project, stored).some(a => a.id === near.id && a.sha256 === near.sha256))
      throw Error('Choose a compatible higher-detail model from this project.');
    if (previous?.nearAssetId === near.id && previous.nearSha256 === near.sha256 &&
        previous.farSha256 === far.sha256 && previous.switchPixels === switchPixels) return project;
    lods[far.id] = {nearAssetId: near.id, nearSha256: near.sha256, farSha256: far.sha256, switchPixels};
  }
  const next: Project = {...project, ceSceneryLods: lods};
  if (!Object.keys(lods).length) delete next.ceSceneryLods;
  return next;
}
