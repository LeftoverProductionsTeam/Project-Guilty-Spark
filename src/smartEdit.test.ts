import { expect, it } from 'vitest';
import { changedEditInputs, editRevisionKey } from './smartEdit';
import type { Project } from './types';
const p = {
  id: 'map',
  source: { sha256: 'a'.repeat(64), resourceDirectory: null, resourceSha256: {} },
  scene: [],
  tagEdits: [],
  assets: [],
} as unknown as Project;
it('audio-only discovery and save history do not expire native authoring plans', () => {
  const before = editRevisionKey(p),
    after = editRevisionKey({
      ...p,
      modifiedAt: 'later',
      history: [],
      builds: [],
      source: { ...p.source!, audioResources: { previewOnly: true } } as unknown as Project['source'],
    });
  expect(after).toBe(before);
  expect(changedEditInputs(before, after)).toEqual([]);
});
it('expires save plans for compiled world, conversion and lighting edits only', () => {
  const before = editRevisionKey(p);
  const empty = {sourceSha256:p.source!.sha256, vertices:[]};
  expect(editRevisionKey({...p,bspSurfaceDraft:empty,ceSceneryMaterials:{},ceSceneryLods:{}})).toBe(before);
  const changes: [Partial<Project>,string][] = [
    [{bspSurfaceDraft:{...empty,vertices:[{} as import('./bspSurfaceEdit').BspVertexEdit]}},'Terrain edits'],
    [{ceSceneryMaterials:{rock:{trim:'stone'}}},'Scenery materials'],
    [{ceSceneryLods:{rock:{nearAssetId:'near',nearSha256:'a',farSha256:'b',switchPixels:32}}},'Scenery detail models'],
    [{ceWorldTranslation:[1,0,0]},'World position'],
    [{nativeLighting:{quality:'final'} as Project['nativeLighting']},'Map lighting'],
    [{shapeDraft:{vehicleMount:{}} as Project['shapeDraft']},'Vehicle attachment'],
  ];
  for(const [edit,label] of changes){
    const after=editRevisionKey({...p,...edit});
    expect(changedEditInputs(before,after)).toEqual([label]);
    expect(changedEditInputs(after,before)).toEqual([label]);
  }
});
it('reports a changed dependency binding separately from a changed authored field', () => {
  const before = editRevisionKey(p);
  expect(
    changedEditInputs(
      before,
      editRevisionKey({ ...p, source: { ...p.source!, resourceSha256: { 'bitmaps.map': 'b'.repeat(64) } } }),
    ),
  ).toEqual(['Source bindings']);
  expect(
    changedEditInputs(
      before,
      editRevisionKey({ ...p, tagEdits: [{ tagId: 1, fieldKey: 'bounding-radius', value: 2 }] }),
    ),
  ).toEqual(['Tag edits']);
});
