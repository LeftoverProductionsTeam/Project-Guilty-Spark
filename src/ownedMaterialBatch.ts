/** Read-only Halo CE cache material preview planner.
 *
 * A task is emitted ONLY for an exact source-cache tag identity. The renderer
 * can then ask the native, SHA-256-checked bounded batch reader to decode
 * exactly identified bitmap images from one preserved snapshot. This module does not read or redistribute game
 * pixels, infer texture names, or claim Halo shader/radiosity equivalence.
 *
 * H1 BSPs can share lightmap page indices. Page 0 in BSP A MUST NOT be assumed
 * to be image 0 of BSP B's lightmap bitmap tag.
 */
import type { MapInspection, MeshData, Tag } from './types';
import { indexMaterialTags } from './materialAudit.ts';
import { inspectLightmapPages, lightmapPageKey } from './haloLightmap.ts';

export const MAX_OWNED_PREVIEWS_PER_CLICK = 24;

/** This only schedules native validation; it never admits pixels. Indexed CE
 * bodies are resolved by exact native slot/path/resource pins in Rust. */
export function canRequestBitmapMetadata(tag:Pick<Tag,'class'|'external'>|undefined,version:number):boolean{
  return tag?.class==='bitm'&&(!tag.external||version===609);
}

export type OwnedMaterialPreviewTask =
  | { kind: 'shader'; shaderTagId: number; bitmapTagId: number; imageIndex: 0; key: string }
  | { kind: 'lightmap'; bspIndex: number; page: number; bitmapTagId: number; imageIndex: number; key: string };

export interface OwnedMaterialPreviewPlan {
  shaderTasks: Extract<OwnedMaterialPreviewTask, {kind:'shader'}>[];
  lightmapTasks: Extract<OwnedMaterialPreviewTask, {kind:'lightmap'}>[];
  skipped: {key: string; reason: string}[];
  sourceSha256: string;
}

/** Caller must pass ALL BSP material ranges, not just the selected viewport BSP.
 * Previously assigned local textures take precedence over auto previews.
 */
export function planOwnedMaterialPreviews(
  inspection: Pick<MapInspection, 'sha256' | 'header' | 'tags'>,
  mesh: MeshData | null | undefined,
  assignedShaders: ReadonlySet<number> = new Set<number>(),
  assignedLightmaps: ReadonlySet<string> = new Set<string>(),
): OwnedMaterialPreviewPlan {
  return materialPreviewBatch(inspection).plan(mesh,assignedShaders,assignedLightmaps);
}

// The source audit includes full UV coverage and every BSP material. A texture
// arriving or being removed changes eligibility only, never that audit.
export function remainingMaterialTasks<T extends {key:string}>(
  plan: OwnedMaterialPreviewPlan & {detailTasks: readonly T[]},
  shaders: Readonly<Record<number,unknown>>,
  pages: Readonly<Record<string,unknown>>,
  extras: Readonly<Record<string,unknown>>,
) {
  return {
    shaderTasks: plan.shaderTasks.filter(task=>!Object.hasOwn(shaders,task.shaderTagId)),
    lightmapTasks: plan.lightmapTasks.filter(task=>!Object.hasOwn(pages,task.key)),
    detailTasks: plan.detailTasks.filter(task=>!Object.hasOwn(extras,task.key)),
  };
}

export function materialPreviewBatch(inspection:Pick<MapInspection,'sha256'|'header'|'tags'>) {
  let index:ReturnType<typeof indexMaterialTags> | undefined;
  const tags=()=>index??=indexMaterialTags(inspection);
  return {
    tag:(id:number)=>tags().get(id),
    plan:(mesh:MeshData|null|undefined, shaders:ReadonlySet<number>=new Set(), pages:ReadonlySet<string>=new Set())=>
      planMesh(inspection,mesh,shaders,pages,tags),
  };
}

function planMesh(
  inspection:Pick<MapInspection,'sha256'|'header'>,mesh:MeshData|null|undefined,
  assignedShaders:ReadonlySet<number>,assignedLightmaps:ReadonlySet<string>,
  getIndex:()=>ReturnType<typeof indexMaterialTags>,
):OwnedMaterialPreviewPlan {
  if (!/^[a-f0-9]{64}$/i.test(inspection.sha256)) throw new Error('An inspected source SHA-256 is required');
  const result: OwnedMaterialPreviewPlan = {shaderTasks:[], lightmapTasks:[], skipped:[],sourceSha256:inspection.sha256};
  if (!mesh?.materialRanges?.length) return result;
  if (![5,6,7,13,609].includes(inspection.header.version)) {
    result.skipped.push({key:'runtime',reason:'Automatic classic cache previews are not supported by this runtime'});
    return result;
  }
  const tags = getIndex();
  const audit = tags.audit(mesh);
  for (const shader of audit.shaders) {
    const key = `shader:${shader.shaderTagId}`;
    if (assignedShaders.has(shader.shaderTagId)) continue;
    if(shader.status==='not-required')continue;
    if (shader.status !== 'resolved' || shader.bitmapTagId === null) {
      result.skipped.push({key,reason:`Shader primary map ${shader.status}; no automatic guessing`});
      continue;
    }
    const bitmap = tags.get(shader.bitmapTagId);
    if (!bitmap || !canRequestBitmapMetadata(bitmap,inspection.header.version) || !Number.isSafeInteger(bitmap.id) || bitmap.id < 0) {
      result.skipped.push({key,reason:'Bitmap tag metadata is external or invalid'});
      continue;
    }
    result.shaderTasks.push({kind:'shader',shaderTagId:shader.shaderTagId,bitmapTagId:bitmap.id,imageIndex:0,key});
  }
  // Validate every positive-length section, including conflicting metadata
  // from ranges omitted by the UV coverage summary. Page indices are BSP-local.
  const pages=inspectLightmapPages(mesh).filter(page=>page.withRealUvs&&!assignedLightmaps.has(page.key));
  if (!pages.length) return result;
  const sections=new Map<string,{id:number|null|undefined;complete:boolean;conflict:boolean}>();
  for (const range of mesh.materialRanges) {
    const {bspIndex,lightmapPage:page,lightmapBitmapTagId:id}=range;
    if (!(range.indexCount>0) || page==null) continue;
    let address:string;
    try { address=lightmapPageKey(bspIndex,page); } catch { continue; }
    const section=sections.get(address);
    if (!section) sections.set(address,{id,complete:range.hasLightmapUvs===true,conflict:false});
    else {
      section.complete &&= range.hasLightmapUvs===true;
      section.conflict ||= section.id!==id;
    }
  }
  for (const page of pages) {
    const section=sections.get(page.key);
    if (!section?.complete) {
      result.skipped.push({key:page.key,reason:'Incomplete secondary lightmap UV data'});
      continue;
    }
    if (section.conflict) {
      result.skipped.push({key:page.key,reason:'BSP material sections disagree about their lightmap bitmap tag'});
      continue;
    }
    const id=section.id;
    const tag = id == null ? undefined : tags.get(id);
    if (!Number.isSafeInteger(id) || id! < 0 || id! > 0xffffffff || !tag || !canRequestBitmapMetadata(tag,inspection.header.version)) {
      result.skipped.push({key:page.key,reason:'No verified internal lightmap bitmap metadata for this BSP'});
      continue;
    }
    // Re-derive, don't trust a serialized key to address an image.
    const key = lightmapPageKey(page.bspIndex, page.page);
    result.lightmapTasks.push({kind:'lightmap',bspIndex:page.bspIndex,page:page.page,
      bitmapTagId:id!,imageIndex:page.page,key});
  }
  return result;
}
