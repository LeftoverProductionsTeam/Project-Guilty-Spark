import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenProject, Project, MapInspection } from './types';
import type { VerifiedBatchImage } from './ownedBitmapBatch';
const mock = vi.hoisted(() => ({ call: vi.fn(), hosting: vi.fn(()=>'mccSteam') }));
vi.mock('./api', () => ({ call: mock.call }));
vi.mock('./mapSession', () => ({ readMapSession: mock.hosting }));
import { defaultPreviewMaterials, usesRuntimeDefaultPreview, fillRuntimeTexturePreviews, runtimeTextureSource, workshopTextureSource, invalidateRuntimeTextureSources } from './runtimeTexturePreview';
const sourceHash = 'a'.repeat(64),
  runtimeHash = 'b'.repeat(64),
  packHash = 'c'.repeat(64);
const tag = (id: number, path = 'textures/grass') => ({ id, path, class: 'bitm' });
const inspection = {
  header: { version: 6 },
  sha256: sourceHash,
  tags: [tag(1), tag(2, 'textures/embedded')],
} as MapInspection;
const project = { id: 'source', source: { sha256: sourceHash, cacheVersion:6, resourceSha256: {},originalPath:'/owned/original.map',preservedPath:'/library/source.map',scenarioPath:'levels/test/source' } } as Project;
const runtime = {
  project: { id: 'runtime', source: { sha256: runtimeHash, cacheVersion:13, resourceSha256: { 'mcc-textures': packHash } } },
  inspection: { sha256: runtimeHash, tags: [tag(9),tag(10,'textures/embedded')] },
} as unknown as OpenProject;
function preview() {
  const bytes = new Uint8Array(132),
    v = new DataView(bytes.buffer);
  bytes.set([68, 68, 83, 32]);
  for (const [at, n] of [
    [4, 124],
    [12, 1],
    [16, 1],
    [20, 4],
    [76, 32],
    [80, 0x41],
    [88, 32],
    [92, 0xff0000],
    [96, 0xff00],
    [100, 0xff],
    [104, 0xff000000],
  ])
    v.setUint32(at, n, true);
  bytes.set([30, 150, 60, 255], 128);
  return {
    bitmapTagId: 9,
    imageIndex: 0,
    width: 1,
    height: 1,
    format: 'BGRA8',
    sourceSha256: runtimeHash,
    resourceSha256: packHash,
    sourceKind: 'verified-resource',
    ddsBase64: btoa(String.fromCharCode(...bytes)),
  };
}
const target = { bitmapTagId: 1, imageIndex: 0, sourceSha256: sourceHash, resourceSha256: null };
const refusal = (code = 'missing-resource'): VerifiedBatchImage => ({
  bitmapTagId: 1,
  imageIndex: 0,
  image: null,
  sourceKind: null,
  error: 'Missing pixels',
  errorCode: code,
});
const mapping = { sourceBitmapTagId: 1, bitmapTagId: 9, imageIndex: 0, width: 1, height: 1, format: 'BGRA8' };
beforeEach(() => {
  invalidateRuntimeTextureSources();
  mock.call.mockReset();
  mock.hosting.mockClear();
  mock.call.mockImplementation(async (command: string,args:any) => {
    if(command==='original_bitmap_preview_sources')return [];
    if(command==='map_texture_source')return {identity:{schemaVersion:1,projectId:args.projectId,source:structuredClone(project.source)},runtimeId:'mccSteam',open:structuredClone(runtime)};
    if (command === 'runtime_texture_source') return structuredClone(runtime);
    if (command === 'compatible_bitmap_targets') return [mapping];
    if (command === 'preview_owned_cache_bitmap_batch')
      return {
        sourceSha256: runtimeHash,
        resourceSha256: packHash,
        items: [{ bitmapTagId: 9, imageIndex: 0, preview: preview() }],
      };
    throw Error(command);
  });
});
it('retires changed installation results without deleting a newer material request',async()=>{
  const pending:((value:OpenProject)=>void)[]=[];
  mock.call.mockImplementation(()=>new Promise<OpenProject>(resolve=>pending.push(resolve)));
  const old=runtimeTextureSource('openCe');
  const refused=expect(old).rejects.toThrow('Runtime installations changed');
  invalidateRuntimeTextureSources();
  const current=runtimeTextureSource('openCe');
  pending[0](runtime);await refused;
  expect(runtimeTextureSource('openCe')).toBe(current);
  pending[1](runtime);expect(await current).toBe(runtime);
  expect(mock.call).toHaveBeenCalledTimes(2);
});
describe('viewer-only compatible runtime pixels', () => {
  it('refuses a foreign native source plan and retries a corrected plan without changing compiler pins',async()=>{
    const p={...project,id:'foreign-plan'},decoded=new Map([['1:0',refusal()]]);
    const original=structuredClone(p);let foreign=true;
    mock.call.mockImplementation(async(command:string)=>{
      if(command==='original_bitmap_preview_sources')return [];
      if(command==='map_texture_source')return {identity:{schemaVersion:1,projectId:foreign?'other-map':p.id,source:structuredClone(p.source)},runtimeId:'mccSteam',open:structuredClone(runtime)};
      if(command==='compatible_bitmap_targets')return [mapping];
      if(command==='preview_owned_cache_bitmap_batch')return {sourceSha256:runtimeHash,resourceSha256:packHash,items:[{bitmapTagId:9,imageIndex:0,preview:preview()}]};
      throw Error(command);
    });
    expect(await fillRuntimeTexturePreviews(p,inspection,[target],decoded)).toBe(decoded);
    expect(mock.call.mock.calls.some(([command])=>command==='compatible_bitmap_targets')).toBe(false);
    foreign=false;
    expect((await fillRuntimeTexturePreviews(p,inspection,[target],decoded)).get('1:0')?.image).not.toBeNull();
    expect(p).toEqual(original);
  });
  it('resolves by preserved source identity without consulting the hosting runtime',async()=>{
    const result=await fillRuntimeTexturePreviews({...project,id:'hosting-independent'},inspection,[target],new Map([['1:0',refusal()]]));
    expect(result.get('1:0')?.image).not.toBeNull();expect(mock.hosting).not.toHaveBeenCalled();
    expect(mock.call).toHaveBeenCalledWith('map_texture_source',{projectId:'hosting-independent',sourceSha256:sourceHash});
  });
  it('keeps partially recovered original pixels and requests compatible pixels only for the unresolved remainder',async()=>{
    mock.call.mockImplementation(async(command:string,args:any)=>{
      if(command==='original_bitmap_preview_sources')return [{projectId:'original-partial',sourceSha256:sourceHash,resourceSha256:packHash}];
      if(command==='map_texture_source')return {identity:{schemaVersion:1,projectId:args.projectId,source:structuredClone(project.source)},runtimeId:'mccSteam',open:structuredClone(runtime)};
      if(command==='runtime_texture_source')return structuredClone(runtime);
      if(command==='compatible_bitmap_targets')return args.requests.map((r:any)=>({...mapping,sourceBitmapTagId:r.bitmapTagId,bitmapTagId:r.bitmapTagId===1?9:10}));
      if(command==='preview_owned_cache_bitmap_batch'&&args.projectId==='original-partial')return {sourceSha256:sourceHash,resourceSha256:packHash,items:[{bitmapTagId:1,imageIndex:0,preview:{...preview(),bitmapTagId:1,sourceSha256:sourceHash}},{bitmapTagId:2,imageIndex:0,preview:null,error:'No exact original image',errorCode:'missing-resource'}]};
      if(command==='preview_owned_cache_bitmap_batch')return {sourceSha256:runtimeHash,resourceSha256:packHash,items:args.requests.map((r:any)=>({bitmapTagId:r.bitmapTagId,imageIndex:0,preview:{...preview(),bitmapTagId:r.bitmapTagId}}))};
      throw Error(command);
    });
    const result=await fillRuntimeTexturePreviews({...project,id:'partial-original'},inspection,[target,{...target,bitmapTagId:2}],new Map([['1:0',refusal()],['2:0',{...refusal(),bitmapTagId:2}]]));
    expect(result.get('1:0')?.recoveredResourceProjectId).toBe('original-partial');
    expect(result.get('1:0')?.compatibleRuntime).toBeUndefined();expect(result.get('2:0')?.image).not.toBeNull();
    expect(mock.call).toHaveBeenCalledWith('compatible_bitmap_targets',{projectId:'partial-original',runtimeProjectId:'runtime',requests:[{bitmapTagId:2,imageIndex:0}]});
  });
  it('recovers missing tree pixels from an exact-map original pack without changing compiler bindings',async()=>{
    const original=structuredClone(project);
    mock.call.mockImplementation(async(command:string)=>{
      if(command==='original_bitmap_preview_sources')return [{projectId:'original-demo',sourceSha256:sourceHash,resourceSha256:packHash}];
      if(command==='preview_owned_cache_bitmap_batch')return {sourceSha256:sourceHash,resourceSha256:packHash,items:[{bitmapTagId:1,imageIndex:0,preview:{...preview(),bitmapTagId:1,sourceSha256:sourceHash}}]};
      throw Error('Unexpected runtime substitution');
    });
    const result=await fillRuntimeTexturePreviews(project,inspection,[target],new Map([['1:0',refusal('resource-mismatch')]]));
    expect(result.get('1:0')?.recoveredResourceProjectId).toBe('original-demo');expect(result.get('1:0')?.image?.pixels).toHaveLength(4);expect(project).toEqual(original);
    expect(mock.call.mock.calls.some(([name])=>name==='runtime_texture_source')).toBe(false);
  });
  it('uses exact native mappings and runtime pins while preserving the source map and embedded image', async () => {
    const original = structuredClone(project),
      embedded = {
        ...refusal(),
        bitmapTagId: 2,
        image: { width: 1, height: 1, pixels: new Uint8Array([1, 2, 3, 4]), format: 'BGRA8' },
        sourceKind: 'internal-cache',
        error: null,
      } as VerifiedBatchImage;
    const decoded = new Map([
      ['1:0', refusal()],
      ['2:0', embedded],
    ]);
    const result = await fillRuntimeTexturePreviews(
      project,
      inspection,
      [target, { ...target, bitmapTagId: 2 }],
      decoded,
    );
    expect([...result.get('1:0')!.image!.pixels]).toEqual([60, 150, 30, 255]);
    expect(result.get('1:0')).toMatchObject({
      bitmapTagId: 1,
      compatibleBitmapTagId: 9,
      compatibleRuntime: 'mccSteam',
      compatibleSourceSha256: runtimeHash,
    });
    expect(result.get('2:0')).toBe(embedded);
    expect(decoded.get('1:0')!.image).toBeNull();
    expect(project).toEqual(original);
    expect(mock.call).toHaveBeenCalledWith('compatible_bitmap_targets', {
      projectId: 'source',
      runtimeProjectId: 'runtime',
      requests: [{ bitmapTagId: 1, imageIndex: 0 }],
    });
  });
  it('refuses stale verification failures rather than concealing changed resources', async () => {
    for (const code of ['verification-failed', 'unsupported-layout']) {
      const decoded = new Map([['1:0', refusal(code)]]);
      expect(await fillRuntimeTexturePreviews(project, inspection, [target], decoded)).toBe(decoded);
    }
    expect(mock.call).not.toHaveBeenCalled();
  });
  it('refuses unsolicited mappings, contradictory layouts and wrongly pinned pixels', async () => {
    for (const broken of [
      { ...mapping, sourceBitmapTagId: 2 },
      { ...mapping, width: 2 },
      { ...mapping, format: 'DXT3' },
    ]) {
      mock.call.mockImplementation(async (command: string) =>
        command === 'compatible_bitmap_targets'
          ? [broken]
          : {
              sourceSha256: runtimeHash,
              resourceSha256: packHash,
              items: [{ bitmapTagId: 9, imageIndex: 0, preview: preview() }],
            },
      );
      const decoded = new Map([['1:0', refusal()]]);
      expect(
        (await fillRuntimeTexturePreviews(project, inspection, [target], decoded)).get('1:0')!.image,
      ).toBeNull();
    }
    mock.call.mockImplementation(async (command: string) =>
      command === 'compatible_bitmap_targets'
        ? [mapping]
        : {
            sourceSha256: runtimeHash,
            resourceSha256: packHash,
            items: [
              { bitmapTagId: 9, imageIndex: 0, preview: { ...preview(), resourceSha256: 'd'.repeat(64) } },
            ],
          },
    );
    const decoded = new Map([['1:0', refusal()]]);
    expect(await fillRuntimeTexturePreviews(project, inspection, [target], decoded)).toBe(decoded);
  });
  it('assigns only actual owned native shader paths to metal and grass defaults', () => {
    const owned = {
      inspection: {
        tags: [
          { class: 'senv', path: 'levels\\test\\bloodgulch\\shaders\\cap_metal' },
          { class: 'senv', path: 'levels/test/bloodgulch/shaders/blood ground' },
        ],
      },
    } as OpenProject;
    expect(defaultPreviewMaterials(owned).map((m) => [m.id, m.shaderPath])).toEqual([
      ['surface', 'levels/test/bloodgulch/shaders/cap_metal'],
      ['grass', 'levels/test/bloodgulch/shaders/blood ground'],
    ]);
    expect(defaultPreviewMaterials({ inspection: { tags: [] } } as unknown as OpenProject)).toEqual([]);
  });
});


it('reconnects only untouched factory preview bindings, never imported/custom shader assignments',()=>{
 const defaults=defaultPreviewMaterials({inspection:{tags:[{class:'senv',path:'levels/test/bloodgulch/shaders/cap_metal'},{class:'senv',path:'levels/test/bloodgulch/shaders/blood ground'}]}} as OpenProject);
 expect(usesRuntimeDefaultPreview(defaults)).toBe(true);
 expect(usesRuntimeDefaultPreview([...defaults,{id:'portal',name:'+portal',shaderPath:null,color:[0,0,0]}])).toBe(true);
 expect(usesRuntimeDefaultPreview([])).toBe(false);
 for(const patch of [{name:'Authored metal'},{shaderPath:'levels/custom/metal'},{id:'custom'},{shaderPath:null}])
   expect(usesRuntimeDefaultPreview(defaults.map((material,index)=>index?material:{...material,...patch}))).toBe(false);
});

it('keeps the Workshop Save waiting for the replacement installation', async()=>{
  let finish!: (value:OpenProject)=>void;
  mock.call.mockImplementationOnce(()=>new Promise<OpenProject>(resolve=>{finish=resolve;})).mockResolvedValueOnce(runtime);
  const lookup=workshopTextureSource('openCe',()=>true);
  invalidateRuntimeTextureSources();
  const current=runtimeTextureSource('openCe');
  finish({...runtime,project});
  expect(await lookup).toBe(await current);
  expect(mock.call).toHaveBeenCalledTimes(2);
});
