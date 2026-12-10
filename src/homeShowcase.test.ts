import { beforeEach, expect, it, vi } from 'vitest';
import type { Bootstrap, OpenProject } from './types';
const mock = vi.hoisted(() => ({ call: vi.fn(), retain: vi.fn() }));
vi.mock('./api', () => ({ call: mock.call }));
vi.mock('./assetSources', () => ({ retainAssetSource: mock.retain }));
vi.mock('./forge', () => ({ catalogAssets: (open: { testAssets?: unknown[] }) => open.testAssets ?? [] }));
import { preloadHomeCharacter, preloadHomeModels,isHaloMonitor } from './homeShowcase';
const bootstrap = (id: string) =>
  ({ dataDirectory: id, installation: { mccPath: 'installed-MCC' }, entries: [] }) as unknown as Bootstrap;
const model = {
  name: 'monitor',
  path: 'characters/monitor/monitor',
  class: 'bipd',
  sourceProjectId: 'owned-c40',
  sourceSha256: 'a'.repeat(64),
  tagId: 7,
};
const source = {
  project: { id: 'owned-c40', source: { resourceSha256: { 'mcc-textures': 'b'.repeat(64) } } },
  inspection: { header: { version: 13 } },
  testAssets: [model],
} as unknown as OpenProject;
beforeEach(() => {
  mock.call.mockReset();
  mock.retain.mockReset();
});
it('only monitor tag paths qualify as the Spark emblem, independently of a chosen biped',()=>{
  for(const path of ['characters/monitor/monitor','characters\\monitor\\monitor','characters/343/343'])expect(isHaloMonitor({path})).toBe(true);
  for(const path of ['characters/cyborg/cyborg','characters/elite/elite','characters/monitoring/chief','weapons/3434/pistol'])expect(isHaloMonitor({path})).toBe(false);
});
it('shares one source preparation between preloading and home without retaining decoded pixels', async () => {
  mock.call.mockImplementation(async (command) =>
    command === 'discover_asset_sources'
      ? { maps: [{ id: 'campaign', name: 'c40.map', cacheVersion: 13 }] }
      : [source],
  );
  const data = bootstrap('deduplicated');
  const preload = preloadHomeModels(data),
    home = preloadHomeModels(data);
  expect(home).toBe(preload);
  expect(await home).toEqual([model]);
  expect(await preloadHomeModels(data)).toEqual([model]);
  expect(mock.call.mock.calls.map((args) => args[0])).toEqual([
    'discover_asset_sources',
    'open_asset_source',
  ]);
  expect(mock.retain).toHaveBeenCalledWith(source);
  expect(mock.call).toHaveBeenCalledWith('open_asset_source', {
    sourceId: 'campaign', preparePreviewResources: true, previewOnly: true,
  });
});
it('reopens an existing preserved monitor source before scanning or reimporting its installed map', async () => {
  mock.call.mockResolvedValue(source);
  const data = bootstrap('preserved');
  data.entries = [{ id: 'owned-c40', version: 13, title: 'c40' }] as Bootstrap['entries'];
  expect(await preloadHomeModels(data)).toEqual([model]);
  expect(mock.call.mock.calls).toEqual([['open_project', { id: 'owned-c40' }]]);
});
it('retries after missing content and keeps separately connected installations isolated', async () => {
  mock.call.mockResolvedValue({ maps: [] });
  const data = bootstrap('retry');
  expect(await preloadHomeModels(data)).toEqual([]);
  expect(await preloadHomeModels(data)).toEqual([]);
  expect(mock.call).toHaveBeenCalledTimes(2);
  const other = { ...data, installation: { ...data.installation, mccPath: 'new-owned-install' } };
  expect(await preloadHomeModels(other)).toEqual([]);
  expect(mock.call).toHaveBeenCalledTimes(3);
});

it('uses an owned Johnson variant only when its native graph can play a standing idle', async () => {
  const marine = { ...model, path: 'characters/marine_armored/marine_armored', cacheVersion: 5 };
  const unsupported = { ...marine, tagId: 21, sourceProjectId: 'xbox-a10' };
  const supported = { ...marine, tagId: 22, cacheVersion: 13, sourceProjectId: 'mcc-a10' };
  mock.call.mockImplementation(async (command, args) => {
    if (command === 'discover_asset_sources') return { maps: [
      { id: 'monitor', name: 'c40.map', cacheVersion: 13, location: 'MCC' },
      { id: 'xbox', name: 'a10.map', cacheVersion: 5, location: 'ChupathingyCE' },
      { id: 'mcc', name: 'a10.map', cacheVersion: 13, location: 'MCC' },
    ] };
    if (command === 'open_asset_source') {
      if (args.sourceId === 'monitor') return [source];
      const asset = args.sourceId === 'xbox' ? unsupported : supported;
      return [{ ...source, project: { ...source.project, id: asset.sourceProjectId },
        inspection: { header: { version: asset.cacheVersion } }, testAssets: [asset] }];
    }
    if (command === 'owned_character_variants') return ['marine-100', 'sgt_johnson-100'];
    if (command === 'preview_owned_object_animations') return { sourceSha256: marine.sourceSha256, animations: {
      objectTagId: args.tagId, clips: [{ name: args.tagId === unsupported.tagId ? 'G-driver idle' : 'stand pistol idle' }],
    } };
    throw Error(command);
  });
  const data = { ...bootstrap('johnson-standing-idle'), settings: { preferredHalo: 'chupathingyCe' } } as Bootstrap;
  expect(await preloadHomeCharacter(data, 'johnson')).toMatchObject({ sourceProjectId: 'mcc-a10', modelVariant: 'sgt_johnson-100' });
  const checked = mock.call.mock.calls.filter(([command]) => command === 'preview_owned_object_animations');
  expect(checked.map(([, args]) => args.projectId)).toEqual(['xbox-a10', 'mcc-a10']);
});
