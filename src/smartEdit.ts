import type { Project, RuntimeId } from './types';
import { engineCameraShots } from './creatorStudio';

export type EditRoute = 'directCache' | 'nativeRebuild' | 'workingTags' | 'quickForge' | 'liveSession';
export type EditPreference = 'automatic' | EditRoute;
export type EditIntent =
  | {
      kind: 'setTagNumber';
      tagId: number;
      tagPath: string;
      class: string;
      fieldKey: string;
      before: number;
      after: number;
    }
  | {
      kind: 'transformPlacement';
      objectId: string;
      tagId: number | null;
      beforePosition: number[];
      position: number[];
      beforeRotation: number[];
      rotation: number[];
    }
  | {
      kind: 'moveLiveObject';
      datum: number;
      tagDatum: number;
      expectedPosition: number[];
      position: number[];
    }
  | { kind: 'nativeSourceRevision' | 'generatedGeometry' }
  | { kind: 'structuralSourceChange'; category: string };
export interface EditPlan {
  id: string;
  projectId: string;
  projectFingerprint: string;
  sourceSha256: string | null;
  runtimeId: RuntimeId;
  cacheVersion: number | null;
  intents: EditIntent[];
  choices: { route: EditRoute; available: boolean; reason: string; tools: string[] }[];
  selectedRoute: EditRoute | null;
  recovery: string;
  notes: string[];
  expiresAtUnix: number;
}
export interface EditExecution {
  route: EditRoute;
  jobId: string;
  status: string;
  record: Project['builds'][number] | null;
  liveReceipts: { datum: number; applied: boolean; observedPosition: number[] | null; message: string }[];
  warning?: string | null;
}
export const editRouteNames: Record<EditPreference, string> = {
  automatic: 'Automatic',
  directCache: 'Direct map copy',
  nativeRebuild: 'Extract & rebuild',
  workingTags: 'Build working tags',
  quickForge: 'Build QuickForge source',
  liveSession: 'Temporary live positions',
};
/** View state is deliberately excluded. This key only expires a UI preview; the
 * desktop recomputes its authoritative fingerprint and capabilities at execution. */
export function editRevisionKey(p: Project) {
  return JSON.stringify([
    p.id,
    p.source ? [p.source.sha256, p.source.resourceDirectory ?? null, p.source.resourceSha256 ?? {}] : null,
    p.tagEdits,
    p.scene,
    p.assets,
    p.quickForge,
    p.firefight,
    p.tagDuplicates ?? [],
    p.tagRenames ?? [],
    p.bspAssembly,
    p.animationAssignments ?? [],
    p.animations?.filter((asset) => p.animationAssignments?.some((a) => a.assetId === asset.id)) ?? [],
    p.powerups ?? [],
    p.studio?.engineMachinima?.enabled ? [p.studio.engineMachinima, engineCameraShots(p.studio)] : null,
    p.conversionProfile,
    p.activeBuildTarget,
    p.buildTargets?.find((t) => t.id === p.activeBuildTarget) ?? null,
    p.nativeAssetImports ?? [],
    p.soundReplacements ?? [],
    p.bspSurfaceDraft && (p.bspSurfaceDraft.vertices.length || p.bspSurfaceDraft.extrusions?.length || p.bspSurfaceDraft.gaps?.length) ? p.bspSurfaceDraft : null,
    p.ceSceneryMaterials ?? {},
    p.ceSceneryLods ?? {},
    p.ceWorldTranslation ?? null,
    p.nativeLighting ?? null,
    p.shapeDraft?.vehicleMount ? p.shapeDraft : null,
    p.audioPreview?.emitters.filter(e=>e.nativePlacement).map(e=>[e.id,e.sourceProjectId,e.sourceSha256,e.loopingSource?.tagId,e.position]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))) ?? [],
  ]);
}
/** Local UI diagnostics only; native fingerprints remain authoritative. */
export function changedEditInputs(before: string, after: string): string[] {
  const names = [
    'Map',
    'Source bindings',
    'Tag edits',
    'Placements',
    'Assets',
    'QuickForge source',
    'Firefight rules',
    'Tag duplicates',
    'Tag renames',
    'BSP assembly',
    'Animation assignments',
    'Animation sources',
    'Power-ups',
    'Engine camera',
    'Conversion profile',
    'Active build target',
    'Build tools',
    'Recursive tag imports',
    'Sound replacements',
    'Terrain edits',
    'Scenery materials',
    'Scenery detail models',
    'World position',
    'Map lighting',
    'Vehicle attachment',
    'Native sound emitters',
  ];
  const old = JSON.parse(before) as unknown[],
    next = JSON.parse(after) as unknown[];
  return names.filter((_, i) => JSON.stringify(old[i]) !== JSON.stringify(next[i]));
}
const objectFieldLabels: Record<string,string> = {
  'render-bounding-radius': 'Render radius', 'bounding-radius': 'Bounding radius',
  'acceleration-scale': 'Acceleration scale', 'ready-time': 'Ready time', 'autoaim-range': 'Autoaim range',
};

export function intentDescription(intent: EditIntent): string {
  switch (intent.kind) {
    case 'setTagNumber':
      return `${intent.tagPath} · ${objectFieldLabels[intent.fieldKey] ?? intent.fieldKey}: ${intent.before} → ${intent.after}`;
    case 'transformPlacement':
      return `Placement ${intent.objectId}: [${intent.beforePosition.join(', ')}] → [${intent.position.join(', ')}]; rotation [${intent.beforeRotation.join(', ')}] → [${intent.rotation.join(', ')}]`;
    case 'moveLiveObject':
      return `Live object #${intent.datum.toString(16)}: [${intent.expectedPosition.join(', ')}] → [${intent.position.join(', ')}]`;
    case 'nativeSourceRevision':
      return 'Compile the accepted native tag revision';
    case 'generatedGeometry':
      return 'Compile generated level geometry and collision';
    case 'structuralSourceChange':
      return intent.category;
  }
}
