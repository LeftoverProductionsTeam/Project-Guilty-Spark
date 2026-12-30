import { describe, expect, it } from 'vitest';
import { addBuildTarget, compatibleToolPaths } from './components/BuildTargets';
import { reviseBuildTarget, dependencyContextMatches, mergeDependencyChoice } from './dependencyGuide';
import type { EngineBuildTarget, OpenProject, Project } from './types';

function project(): Project {
  const target: EngineBuildTarget = {
    id: 'profile',
    name: 'MCC map',
    runtimeId: 'mccSteam',
    builder: 'h1a-tool',
    hekDirectory: 'H:/old-kit',
    hekFlavor: 'h1aEk',
    tagsDirectory: 'H:/old-tags',
    invaderDirectory: 'H:/Invader',
    ceCompatibleTagset: false,
    openSauce: false,
  };
  return {
    schemaVersion: 1,
    id: 'map',
    title: 'Map',
    createdAt: '',
    modifiedAt: '',
    source: {
      originalPath: 'original.map',
      preservedPath: 'preserved.map',
      sha256: 'source-hash',
      cacheVersion: 13,
      engine: 'MCC',
      scenarioPath: 'levels/test',
      resourceDirectory: 'H:/old',
      resourceSha256: { paks: 'old' },
    },
    provenance: {
      creator: '',
      community: '',
      releaseYear: null,
      description: '',
      sourceUrl: '',
      permissions: '',
    },
    scene: [],
    assets: [],
    tagEdits: [],
    history: [],
    builds: [],
    buildTargets: [target],
    activeBuildTarget: 'profile',
  };
}
function opened(p: Project): OpenProject {
  return { project: p, inspection: null };
}
describe('dependency picker integration', () => {
  it('uses the CE builder for a new Forerunner campaign without inheriting MCC tags',()=>{
    const before=project();
    before.quickForge={gameMode:'campaign',template:'blank',runtimeId:'mccSteam'} as NonNullable<Project['quickForge']>;
    const result=addBuildTarget(before,{hekFlavor:'h1aEk',hekDirectory:'H:/kit',hekTagsDirectory:'H:/MCC'} as import('./types').Settings,true,'forerunner');
    expect(result.quickForge?.runtimeId).toBe('haloCustomEdition');
    expect(result.buildTargets?.at(-1)).toMatchObject({runtimeId:'haloCustomEdition',builder:'invader-ce',
      hekDirectory:'H:/kit',tagsDirectory:null,ceCompatibleTagset:false});
    expect(before.quickForge.runtimeId).toBe('mccSteam');
  });
  it('reconnects imported targets without borrowing MCC tags or clearing configured paths',()=>{
    const mcc={...project().buildTargets![0],hekDirectory:null,tagsDirectory:null,invaderDirectory:null};
    const defaults={hekFlavor:'h1aEk',hekDirectory:'H:/kit',hekTagsDirectory:'H:/MCC',invaderDirectory:'H:/invader'} as import('./types').Settings;
    const ce={...mcc,runtimeId:'haloCustomEdition' as const,builder:'invader-ce' as const};
    expect(compatibleToolPaths(mcc,defaults)).toEqual({hekDirectory:'H:/kit',tagsDirectory:'H:/MCC',invaderDirectory:'H:/invader'});
    expect(compatibleToolPaths(ce,defaults)).toEqual({hekDirectory:'H:/kit',invaderDirectory:'H:/invader'});
    expect(compatibleToolPaths({...ce,hekFlavor:'legacyHek'},defaults)).toEqual({invaderDirectory:'H:/invader'});
    const reviewed={...ce,tagsDirectory:'H:/CE',ceCompatibleTagset:true};
    expect(reviseBuildTarget(reviewed,compatibleToolPaths(reviewed,defaults))).toMatchObject({tagsDirectory:'H:/CE',ceCompatibleTagset:true});
    expect(compatibleToolPaths(project().buildTargets![0],{...defaults,hekDirectory:null,hekTagsDirectory:null,invaderDirectory:null})).toEqual({});
  });
  it('refuses MCC kit and SDK results on an active CE profile',()=>{
    const before=project();
    before.buildTargets![0].runtimeId='haloCustomEdition';
    for(const id of ['h1a.sdk','h1a.choose'])
      expect(()=>mergeDependencyChoice(before,before,opened(before),id)).toThrow(/profile/);
  });
  it('ties CE review to the current tag folder across setup and direct changes',()=>{
    const before=project();
    const profile=before.buildTargets![0];
    Object.assign(profile,{runtimeId:'haloCustomEdition',builder:'invader-ce',ceCompatibleTagset:true});
    expect(reviseBuildTarget(profile,{name:'Base'}).ceCompatibleTagset).toBe(true);
    expect(reviseBuildTarget(profile,{tagsDirectory:null}).ceCompatibleTagset).toBe(false);
    const chosen=structuredClone(before);
    chosen.buildTargets![0].tagsDirectory='H:/new-tags';
    const merged=mergeDependencyChoice(before,before,opened(chosen),'tags.choose');
    expect(merged.project.buildTargets![0].ceCompatibleTagset).toBe(false);
    expect(profile.ceCompatibleTagset).toBe(true);
  });
  it('retains authored edits while merging only the chosen per-map tool path', () => {
    const before = project(),
      current = structuredClone(before),
      native = structuredClone(before);
    current.title = 'Unsaved title';
    current.tagEdits.push({ tagId: 42, fieldKey: 'speed', value: 2 });
    current.scene.push({
      id: 'new',
      name: 'Unsaved object',
      kind: 'scenery',
      tagId: 1,
      position: [1, 2, 3],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      sourceOffset: null,
      rotationOffset: null,
      assetId: null,
    });
    current.buildTargets![0].name = 'Unsaved profile name';
    native.buildTargets![0].tagsDirectory = 'H:/chosen-tags';
    native.buildTargets![0].invaderDirectory = 'H:/stale-other-tool';
    const merged = mergeDependencyChoice(current, before, opened(native), 'tags.choose');
    expect(merged.project.scene).toBe(current.scene);
    expect(merged.project.tagEdits).toBe(current.tagEdits);
    expect(merged.project.title).toBe(current.title);
    expect(merged.project.buildTargets![0].name).toBe('Unsaved profile name');
    expect(merged.project.buildTargets![0].tagsDirectory).toBe('H:/chosen-tags');
    expect(merged.project.buildTargets![0].invaderDirectory).toBe(current.buildTargets![0].invaderDirectory);
    expect(merged.inspection).toBeNull();
  });
  it('updates source resource pins without accepting another source or stale authored resource selection', () => {
    const before = project(),
      current = structuredClone(before),
      native = structuredClone(before);
    native.source!.resourceDirectory = 'H:/exact-paks';
    native.source!.resourceSha256 = { paks: 'fresh' };
    const merged = mergeDependencyChoice(current, before, opened(native), 'resources.choose');
    expect(merged.project.source!.resourceDirectory).toBe('H:/exact-paks');
    expect(merged.project.source!.preservedPath).toBe(current.source!.preservedPath);
    current.source!.resourceDirectory = 'H:/concurrent';
    expect(() => mergeDependencyChoice(current, before, opened(native), 'resources.choose')).toThrow(
      'retained',
    );
    current.source!.sha256 = 'other-source';
    expect(() => mergeDependencyChoice(current, before, opened(native), 'resources.choose')).toThrow(
      'map/source changed',
    );
  });
  it('rejects a conflicting active target/path and stale reports after map/runtime switches', () => {
    const before = project(),
      current = structuredClone(before),
      native = structuredClone(before);
    current.buildTargets![0].tagsDirectory = 'H:/new-authored-choice';
    expect(() => mergeDependencyChoice(current, before, opened(native), 'tags.choose')).toThrow('retained');
    current.activeBuildTarget = 'another';
    expect(() => mergeDependencyChoice(current, before, opened(native), 'tags.choose')).toThrow(
      'active map tool profile',
    );
    const report = { runtimeId: 'mccSteam' as const, projectId: 'map' };
    expect(dependencyContextMatches(report, 'mccSteam', before)).toBe(true);
    expect(dependencyContextMatches(report, 'openCe', before)).toBe(false);
    expect(dependencyContextMatches(report, 'mccSteam', { ...before, id: 'another' })).toBe(false);
  });
});

it('merges prepared SDK tags while preserving unrelated unsaved work and refusing later path changes', () => {
  const before = project(),
    current = structuredClone(before),
    saved = structuredClone(before);
  current.title = 'Unsaved mission';
  current.buildTargets![0].name = 'Unsaved target';
  saved.buildTargets![0].tagsDirectory = 'H:/managed-sdk/tags';
  saved.buildTargets![0].hekDirectory = 'H:/MCC';
  saved.title = 'Stale title';
  const merged = mergeDependencyChoice(current, before, opened(saved), 'h1a.sdk');
  expect(merged.project.title).toBe('Unsaved mission');
  expect(merged.project.buildTargets![0].name).toBe('Unsaved target');
  expect(merged.project.buildTargets![0].tagsDirectory).toBe('H:/managed-sdk/tags');
  expect(merged.project.buildTargets![0].hekDirectory).toBe('H:/MCC');
  const changed = structuredClone(current);
  changed.buildTargets![0].hekDirectory = 'D:/Different';
  expect(() => mergeDependencyChoice(changed, before, opened(saved), 'h1a.sdk')).toThrow('retained');
  current.buildTargets![0].tagsDirectory = 'H:/newer-user-choice';
  expect(() => mergeDependencyChoice(current, before, opened(saved), 'h1a.sdk')).toThrow('retained');
});
