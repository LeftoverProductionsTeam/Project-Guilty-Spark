import type { MapInspection, OpenProject, Project } from './types';
import { publishTextureResources } from './textureResourceScope';
import { call } from './api';
export interface AssetSourceDocument {
  history: { current: Project | null };
  inspection: MapInspection | null;
}
export interface AssetSourceCandidate {
  id: string;
  name: string;
  location: string;
  engine: string;
  cacheVersion: number | null;
  archive: boolean;
  bytes: number;
  projectId?: string;
}
export interface AssetSourceInventory {
  maps: AssetSourceCandidate[];
  notices: string[];
  elapsedMs: number;
}
export interface AssetIndexEntry {
  id: number;
  class: string;
  path: string;
}

const assetIndexes = new Map<AssetSourceCandidate, {pending:Promise<AssetIndexEntry[]>;bytes:number}>();
function trimAssetIndexes() {
  let bytes=[...assetIndexes.values()].reduce((sum,index)=>sum+index.bytes,0);
  while(assetIndexes.size>96||bytes>8*1024*1024){
    const first=assetIndexes.keys().next().value!;
    bytes-=assetIndexes.get(first)!.bytes;
    assetIndexes.delete(first);
  }
}
export function readAssetSourceIndex(source: AssetSourceCandidate) {
  const cached=assetIndexes.get(source);
  if(cached){assetIndexes.delete(source);assetIndexes.set(source,cached);return cached.pending;}
  const pending=call<AssetIndexEntry[]>('read_asset_source_index', {sourceId:source.id});
  const entry={pending,bytes:0};
  assetIndexes.set(source,entry);
  trimAssetIndexes();
  void pending.then(tags=>{
    if(assetIndexes.get(source)!==entry)return;
    entry.bytes=tags.reduce((sum,tag)=>sum+48+tag.path.length*2,0);
    trimAssetIndexes();
  },()=>{if(assetIndexes.get(source)===entry)assetIndexes.delete(source);});
  return pending;
}

export const assetSourceEvent = 'guilty-spark-asset-source-ready';
export function retainAssetSource(open: OpenProject) {
  publishTextureResources(open.project);
  window.dispatchEvent(new CustomEvent(assetSourceEvent, { detail: open }));
}
export function mergeAssetSources(
  primary: AssetSourceDocument[],
  background: OpenProject[],
): AssetSourceDocument[] {
  const present = new Set(primary.map((row) => row.history.current?.id));
  return [
    ...primary,
    ...background
      .filter((row) => !present.has(row.project.id))
      .map((row) => ({ history: { current: row.project }, inspection: row.inspection })),
  ];
}


let inventoryPending: Promise<AssetSourceInventory> | null = null;
let inventoryStarted = 0, inventoryLoading = false;
export function discoverAssetSources(refresh = false): Promise<AssetSourceInventory> {
  if (!inventoryPending || (!inventoryLoading && (refresh || Date.now() - inventoryStarted > 30000))) {
    inventoryStarted = Date.now(); inventoryLoading = true;
    const pending: Promise<AssetSourceInventory> = call<AssetSourceInventory>('discover_asset_sources').then(value => {
      if (inventoryPending !== pending) return discoverAssetSources();
      inventoryLoading = false;
      return value;
    }, error => {
      if (inventoryPending !== pending) return discoverAssetSources();
      inventoryPending = null; inventoryLoading = false;
      throw error;
    });
    inventoryPending = pending;
  }
  return inventoryPending;
}
/** Adopt the native folder-link result so a focused selector cannot revive an older scan. */
export function updateAssetSourceInventory(inventory: AssetSourceInventory) {
  assetIndexes.clear();
  inventoryPending = Promise.resolve(inventory);
  inventoryStarted = Date.now(); inventoryLoading = false;
}
if (typeof window !== 'undefined') window.addEventListener('guilty-spark-runtime-connections-changed', () => {
  inventoryPending = null; inventoryLoading = false; assetIndexes.clear();
});
/** One existing native source opener for the browser and direct map selector.
 * Reading a donor never changes the destination or authorizes a placement. */
export async function loadAssetSource(sourceId: string, onReady?: (source:OpenProject)=>void): Promise<OpenProject[]> {
  const sources = await call<OpenProject[]>('open_asset_source', {sourceId, preparePreviewResources: false});
  const loaded: OpenProject[] = [];
  for (let source of sources) {
    const initial=source;
    // Populate the asset names as soon as the map is admitted. The same
    // resource connector refreshes previews once its checks complete.
    retainAssetSource(source);
    onReady?.(source);
    const version = source.inspection?.header.version;
    if ((version === 13 && !source.project.source?.resourceSha256?.['mcc-textures']) || [6,7,609].includes(version ?? 0)) {
      try {source = await call<OpenProject | null>(version === 13 ? 'connect_mcc_texture_resources' : 'auto_connect_classic_textures', {projectId: source.project.id}) ?? source;}
      catch {/* Native import/build independently require complete matching resources. */}
    }
    if(initial!==source)retainAssetSource(source);
    loaded.push(source);
  }
  if (!loaded.length) throw Error('No supported maps in the selected archive.');
  return loaded;
}
