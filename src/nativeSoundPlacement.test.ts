import { beforeEach, expect, it, vi } from 'vitest';
import { createEmitter, emptySoundScene } from './spatialAudio';
import { includePreparedSound, nativeSoundUnavailable, prepareNativeSound, prepareMissionSound,missionSoundUnavailable,missionSoundCueForImport } from './nativeSoundPlacement';
import {prepareAssetImport,prepareCampaignActor} from './nativeAssetImport';
import {missionSoundImport,missionSoundProblems,emptyCreatorStudio} from './creatorStudio';
import { editRevisionKey, changedEditInputs } from './smartEdit';
import { historyReducer, initialHistory } from './editor';
import type { NativeAssetImport, Project } from './types';
const api = vi.hoisted(() => ({ call: vi.fn(), native: true }));
vi.mock('./api', () => api);
const sourceId = '22222222-2222-4222-8222-222222222222',
  hash = 'a'.repeat(64);
const binding: NativeAssetImport = {
  id: '33333333-3333-4333-8333-333333333333',
  sourceProjectId: sourceId,
  sourceSha256: hash,
  tagId: 4,
  tagClass: 'lsnd',
  tagPath: 'sound/ambient/wind',
  nativePath: 'gs_assets_33333333333343338333333333333333/sound/ambient/wind',
  receiptSha256: 'b'.repeat(64),
  fileCount: 3,
};
it('keeps scenery and active weapon imports distinct for the same source tag',async()=>{
  const weapon={...binding,tagClass:'weap',tagPath:'weapons/pistol/pistol'};
  const scenery={...weapon,id:'scenery',tagClass:'scen'};
  const donor={sourceProjectId:sourceId,sourceSha256:hash,path:weapon.tagPath,tagId:4,class:'weap'};
  const target={id:'target',nativeAssetImports:[weapon,scenery]} as Project;
  api.call.mockResolvedValueOnce(scenery).mockResolvedValueOnce(weapon).mockResolvedValueOnce(weapon);
  expect(await prepareAssetImport(target,donor,false,true)).toBe(scenery);
  expect(api.call).toHaveBeenLastCalledWith('prepare_native_asset_import',expect.objectContaining({existing:scenery,asScenery:true}));
  expect(await prepareAssetImport(target,donor)).toBe(weapon);
  expect(api.call).toHaveBeenLastCalledWith('prepare_native_asset_import',expect.objectContaining({existing:weapon}));
  await expect(prepareAssetImport(target,donor,false,true)).rejects.toThrow('requested type');
  api.call.mockResolvedValueOnce(scenery);
  const pasted={...donor,class:'scen',path:'Weapons\\Pistol\\Pistol'};
  expect(await prepareAssetImport({...target,nativeAssetImports:[]},pasted)).toBe(scenery);
  expect(api.call).toHaveBeenLastCalledWith('prepare_native_asset_import',expect.objectContaining({existing:null,asScenery:true}));
});
function fixture() {
  const emitter = {
    ...createEmitter(5, 'Wind', [0, 0, 1]),
    loopingSource: { tagId: 4, track: 0 },
    sourceProjectId: sourceId,
    sourceSha256: hash,
  };
  const project = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Map',
    scene: [],
    tagEdits: [],
    assets: [],
    history: [],
    builds: [],
    quickForge: { runtimeId: 'mccSteam' },
    audioPreview: { ...emptySoundScene(), emitters: [emitter] },
  } as unknown as Project;
  return { project, emitter };
}
beforeEach(() => {
  api.call.mockReset();
  api.call.mockImplementation(async (command: string) => {
    if (command === 'open_project')
      return {
        inspection: {
          sha256: hash,
          header: { version: 13 },
          tags: [{ id: 4, class: 'lsnd', path: 'sound/ambient/wind' }],
        },
      };
    if (command === 'prepare_native_asset_import') return binding;
    throw Error(command);
  });
});
it('verifies the preserved loop before requesting an existing local recursive import', async () => {
  const { project, emitter } = fixture();
  const prepared = await prepareNativeSound(project, emitter, sourceId);
  expect(prepared.binding).toEqual(binding);
  expect(api.call.mock.calls.map((row) => row[0])).toEqual(['open_project', 'prepare_native_asset_import']);
  expect(api.call.mock.calls[1][1]).toEqual({
    projectId: project.id,
    sourceProjectId: sourceId,
    sourceSha256: hash,
    tagId: 4,
    existing: null,
  });
  api.call.mockClear();
  await expect(
    prepareNativeSound(project, { ...emitter, sourceSha256: 'c'.repeat(64) }, sourceId),
  ).rejects.toThrow('changed');
  expect(api.call).toHaveBeenCalledTimes(1);
});
it('checks source drafts even when a recursive import is already cached', async () => {
  const { project, emitter } = fixture();
  project.nativeAssetImports = [binding];
  api.call.mockImplementation(async (command: string) => {
    if (command === 'open_project') return { inspection: { sha256: hash, header: { version: 13 }, tags: [{ id: 4, class: 'lsnd', path: binding.tagPath }] } };
    throw Error('Source has tag changes; save a validated map copy');
  });
  await expect(prepareNativeSound(project, emitter, sourceId)).rejects.toThrow('validated map copy');
  expect(api.call.mock.calls.map(row => row[0])).toEqual(['open_project', 'prepare_native_asset_import']);
  expect(api.call.mock.calls[1][1].existing).toEqual(binding);
  expect(project.nativeAssetImports).toEqual([binding]);
});
it('merges only placement intent into the latest document and is one undoable edit', async () => {
  const { project, emitter } = fixture();
  const prepared = await prepareNativeSound(project, emitter, sourceId);
  const latest = {
    ...project,
    title: 'Changed during extraction',
    audioPreview: {
      ...project.audioPreview!,
      emitters: [{ ...emitter, position: [2, 3, 4] as [number, number, number], gain: 0.4 }],
    },
  };
  const next = includePreparedSound(latest, emitter, prepared);
  expect(next.title).toBe(latest.title);
  expect(next.audioPreview.emitters[0]).toMatchObject({
    nativePlacement: true,
    position: [2, 3, 4],
    gain: 0.4,
  });
  const history = historyReducer(historyReducer(initialHistory, { type: 'load', project: latest }), {
    type: 'edit',
    project: next,
    description: 'Include native loop',
  });
  expect(historyReducer(history, { type: 'undo' }).current).toEqual(latest);
  const removed = { ...latest, audioPreview: { ...latest.audioPreview, emitters: [] } };
  expect(() => includePreparedSound(removed, emitter, prepared)).toThrow('changed');
});
it('rejects duplicate full loops and unsupported source, runtime, custom clip and shared source routes', async () => {
  const { project, emitter } = fixture();
  const prepared = await prepareNativeSound(project, emitter, sourceId);
  expect(() =>
    includePreparedSound(
      {
        ...project,
        audioPreview: {
          ...project.audioPreview!,
          emitters: [emitter, { ...emitter, id: crypto.randomUUID(), nativePlacement: true }],
        },
      },
      emitter,
      prepared,
    ),
  ).toThrow('whole');
  expect(nativeSoundUnavailable({ ...project, quickForge: null }, emitter)).toContain('QuickForge');
  expect(
    nativeSoundUnavailable(
      { ...project, quickForge: { ...project.quickForge!, runtimeId: 'haloCustomEdition' } },
      emitter,
    ),
  ).toContain('MCC');
  expect(
    nativeSoundUnavailable(
      { ...project, quickForge: { ...project.quickForge!, native: {} as never } },
      emitter,
    ),
  ).toContain('SparkLink');
  expect(nativeSoundUnavailable(project, { ...emitter, loopingSource: null })).toContain('original');
});
it('native intent expires the save plan but rehearsal sliders do not', () => {
  const { project, emitter } = fixture();
  const before = editRevisionKey(project);
  const included = {
    ...project,
    audioPreview: { ...project.audioPreview!, emitters: [{ ...emitter, nativePlacement: true }] },
  };
  const key = editRevisionKey(included);
  expect(changedEditInputs(before, key)).toEqual(['Native sound emitters']);
  expect(
    editRevisionKey({
      ...included,
      audioPreview: {
        ...included.audioPreview,
        muted: true,
        master: 0,
        emitters: [{ ...included.audioPreview.emitters[0], gain: 0, pitch: 2, enabled: false }],
      },
    }),
  ).toBe(key);
  expect(
    editRevisionKey({
      ...included,
      audioPreview: {
        ...included.audioPreview,
        emitters: [{ ...included.audioPreview.emitters[0], position: [1, 2, 3] }],
      },
    }),
  ).not.toBe(key);
});


it('includes mission radio through the same owned native closure and rejects stale or unsupported audio',async()=>{
 const {project,emitter}=fixture();project.quickForge!.gameMode='campaign';const radio={...emitter,loopingSource:undefined,tagId:8};
 const sound={...binding,tagClass:'snd!',tagPath:'sound/radio',nativePath:binding.nativePath.replace('ambient/wind','radio'),tagId:8};
 api.call.mockImplementation(async(command:string)=>{
  if(command==='open_project')return {project:{id:sourceId,source:{sha256:hash,audioResources:{}}},inspection:{sha256:hash,header:{version:13},tags:[{id:8,class:'snd!',path:'sound/radio'}]}};
  if(command==='prepare_native_asset_import')return sound;throw Error(command);
 });
 const before=JSON.stringify(project);expect(await prepareMissionSound(project,radio)).toEqual(sound);expect(JSON.stringify(project)).toBe(before);
 expect(api.call.mock.calls.map(row=>row[0])).toEqual(['open_project','prepare_native_asset_import']);
 api.call.mockClear();await expect(prepareMissionSound(project,{...radio,sourceSha256:'c'.repeat(64)})).rejects.toThrow(/source changed/);expect(api.call).toHaveBeenCalledTimes(1);
 await expect(prepareMissionSound(project,{...radio,customSound:{assetId:'wav',sha256:hash}})).rejects.toThrow(/compiled sound tag/);
 await expect(prepareMissionSound(project,emitter)).rejects.toThrow(/one-shot/);
 project.quickForge!.gameMode='slayer';await expect(prepareMissionSound(project,radio)).rejects.toThrow(/Campaign/);
});


it('includes a genuine Xbox-cache actor identity through the existing source importer',async()=>{
 const {project}=fixture();project.quickForge!.gameMode='campaign';const original=JSON.stringify(project);
 const source={project:{id:sourceId,source:{sha256:hash}},inspection:{sha256:hash,header:{version:5},tags:[{id:42,class:'actv',path:'characters/marine_armored/marine_armored assault rifle'}]}} as unknown as import('./types').OpenProject;
 const actor={...binding,tagId:42,tagClass:'actv',tagPath:source.inspection!.tags[0].path,nativePath:'gs_assets_owned/characters/marine_armored/marine_armored assault rifle'};
 api.call.mockResolvedValue(actor);expect(await prepareCampaignActor(project,source,42)).toEqual(actor);
 expect(api.call).toHaveBeenLastCalledWith('prepare_native_asset_import',{projectId:project.id,sourceProjectId:sourceId,sourceSha256:hash,tagId:42,existing:null});
 expect(JSON.stringify(project)).toBe(original);await expect(prepareCampaignActor(project,source,43)).rejects.toThrow(/actor variant/);
 const stale=structuredClone(source);stale.inspection!.sha256='c'.repeat(64);await expect(prepareCampaignActor(project,stale,42)).rejects.toThrow(/exact source map/);
});

it('includes recovered solo mission audio without QuickForge and refuses stale or unsupported destinations',async()=>{
 const {project,emitter}=fixture();project.quickForge=null;project.source={sha256:hash,cacheVersion:609} as Project['source'];const inspection={sha256:hash,header:{version:609,scenarioType:0}} as import('./types').MapInspection;
 const radio={...emitter,loopingSource:undefined,tagId:8},sound={...binding,tagClass:'snd!',tagId:8,tagPath:'sound/radio',nativePath:'gs_assets_owned/sound/radio'};
 api.call.mockImplementation(async(command:string)=>{if(command==='open_project')return{project:{id:sourceId,source:{sha256:hash}},inspection:{sha256:hash,header:{version:609},tags:[{id:8,class:'snd!',path:'sound/radio'}]}};if(command==='prepare_native_asset_import')return sound;throw Error(command);});
 const before=JSON.stringify(project);expect(missionSoundUnavailable(project,inspection)).toBeNull();expect(await prepareMissionSound(project,radio,inspection)).toEqual(sound);expect(JSON.stringify(project)).toBe(before);
 for(const next of [{...inspection,sha256:'c'.repeat(64)},{...inspection,header:{...inspection.header,scenarioType:1}},{...inspection,header:{...inspection.header,version:5}}])await expect(prepareMissionSound(project,radio,next)).rejects.toThrow(/matching CE609 or MCC13 solo/);
 await expect(prepareMissionSound(project,radio)).rejects.toThrow(/matching CE609/);
});


it('reconnects an exact recovered native cue through verified import without resetting authored settings',async()=>{
 const {project}=fixture();project.quickForge=null;project.source={sha256:hash,cacheVersion:609} as Project['source'];
 const cue={importId:'lost-receipt',soundPath:'gs_assets_previous/sound/radio',phase:'complete' as const,gain:.35,delayMs:275,caption:'Return to the pad.'};
 const inspection={sha256:hash,header:{version:609,scenarioType:0},tags:[{id:17,class:'snd!',path:cue.soundPath.replaceAll('/','\\')},{id:18,class:'snd!',path:'other/sound/radio'}]} as import('./types').MapInspection;
 const sound={...binding,sourceProjectId:project.id,tagClass:'snd!',tagId:17,tagPath:inspection.tags[0].path,nativePath:'gs_assets_new/'+cue.soundPath};
 api.call.mockImplementation(async(command:string)=>{if(command==='open_project')return{project,inspection};if(command==='prepare_native_asset_import')return sound;throw Error(command);});
 const before=JSON.stringify(project),prepared=await prepareMissionSound(project,cue,inspection);expect(JSON.stringify(project)).toBe(before);
 expect(api.call).toHaveBeenLastCalledWith('prepare_native_asset_import',{projectId:project.id,sourceProjectId:project.id,sourceSha256:hash,tagId:17,existing:null});
 expect(missionSoundCueForImport(prepared,cue,.8)).toEqual({...cue,importId:sound.id,soundPath:sound.nativePath});
 project.nativeAssetImports=[sound];await prepareMissionSound(project,cue,inspection);
 expect(api.call).toHaveBeenLastCalledWith('prepare_native_asset_import',{projectId:project.id,sourceProjectId:project.id,sourceSha256:hash,tagId:17,existing:sound});
 const studio=emptyCreatorStudio();studio.missions=[{id:'radio',title:'Arrival',objective:'Return',trigger:'manual',encounterName:'',soundCue:missionSoundCueForImport(prepared,cue)}];project.studio=studio;
 expect(missionSoundProblems(project)).toEqual([]);expect(missionSoundImport(project,studio.missions[0].soundCue!)).toEqual(sound);
 project.nativeAssetImports=[{...sound,nativePath:'other/sound/radio'}];expect(missionSoundProblems(project)).toHaveLength(1);expect(missionSoundImport(project,studio.missions[0].soundCue!)).toBeUndefined();
 project.nativeAssetImports=[sound,sound];expect(missionSoundProblems(project)).toHaveLength(1);
});

it('refuses missing ambiguous stale or invalid recovered radio without guessing a basename or importing a substitute',async()=>{
 const {project}=fixture();project.quickForge=null;project.source={sha256:hash,cacheVersion:609} as Project['source'];
 const cue={importId:'lost',soundPath:'gs_assets_previous/sound/radio',phase:'start' as const,gain:.5,delayMs:0,caption:''};
 const inspection={sha256:hash,header:{version:609,scenarioType:0},tags:[{id:17,class:'snd!',path:'other/sound/radio'}]} as import('./types').MapInspection;
 api.call.mockImplementation(async(command:string)=>{if(command==='open_project')return{project,inspection};throw Error('Unexpected importer');});
 await expect(prepareMissionSound(project,cue,inspection)).rejects.toThrow(/missing or ambiguous/);
 inspection.tags=[{...inspection.tags[0],id:17,path:cue.soundPath},{...inspection.tags[0],id:18,path:cue.soundPath}];await expect(prepareMissionSound(project,cue,inspection)).rejects.toThrow(/missing or ambiguous/);
 inspection.tags.length=1;api.call.mockResolvedValue({project,inspection:{...inspection,sha256:'c'.repeat(64)}});await expect(prepareMissionSound(project,cue,inspection)).rejects.toThrow(/source changed/);
 await expect(prepareMissionSound(project,{...cue,soundPath:'../radio'},inspection)).rejects.toThrow(/valid saved radio/);
 expect(api.call.mock.calls.every(row=>row[0]==='open_project')).toBe(true);
});

it('replacing a mission sound keeps completion timing gain delay and caption while a new cue uses its selected gain',()=>{
 const sound={...binding,tagClass:'snd!'},cue={importId:'old',soundPath:'sound/old',phase:'complete' as const,gain:.4,delayMs:1500,caption:'Keep this transmission.'};
 expect(missionSoundCueForImport(sound,cue,.9)).toEqual({...cue,importId:sound.id,soundPath:sound.nativePath});
 expect(missionSoundCueForImport(sound,undefined,.75)).toEqual({importId:sound.id,soundPath:sound.nativePath,phase:'start',gain:.75,delayMs:0,caption:''});
 expect(()=>missionSoundCueForImport(binding,cue)).toThrow(/one-shot/);
});
