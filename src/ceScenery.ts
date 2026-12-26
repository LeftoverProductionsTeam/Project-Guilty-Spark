import type { Asset, MapInspection, Project } from './types';

export function isCeSourceBuild(project: Project, inspection?: MapInspection | null) {
  const target = project.buildTargets?.find(item => item.id === project.activeBuildTarget);
  return !project.quickForge && target?.builder === 'invader-ce' &&
    ['haloCustomEdition', 'chupathingyCe'].includes(target.runtimeId) && target.ceCompatibleTagset && !target.openSauce &&
    !!inspection && project.source?.sha256 === inspection.sha256 && [6, 7, 609].includes(inspection.header.version) &&
    inspection.header.scenarioType <= 1 && !inspection.header.extended && !inspection.header.compressed;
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

export function ceShaderChoices(tags: MapInspection['tags']) {
  const choices = new Map<string, string>();
  for (const tag of tags) {
    if (tag.external || (tag.class !== 'soso' && tag.class !== 'senv')) continue;
    try {
      choices.set(ceShaderPath(tag.path), tag.class);
    } catch { /* The native scenery builder cannot use this basename. */ }
  }
  return [...choices].sort(([a], [b]) => a.localeCompare(b));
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
