import type { QuickForgeDocument } from './forge';
import { sameJson } from './semanticJson';
export interface StudioPerson {
  id: string;
  name: string;
  role: 'owner' | 'editor' | 'viewer';
  online: boolean;
  selectedObjects?: string[];
}
export interface StudioView {
  sessionId: string;
  revision: number;
  document: QuickForgeDocument;
  peers: number;
  lastAuthor: string;
  detail: string;
  game?: { runtimeId: string; scenario: string; checksum: number; tagCount: number };
  authorId?: string;
  role?: 'owner' | 'editor' | 'viewer';
  encrypted?: boolean;
  durable?: boolean;
  participants?: StudioPerson[];
  selectionPresence?: boolean;
  activeBuildRevision?: number | null;
  history?: { id: string; author: string; kind: string; revision: number; acceptedAt?: string }[];
  canUndo?: boolean;
  canRedo?: boolean;
  acknowledgedOperationId?: string | null;
  leases?: { target: string; author: string; remainingMs: number }[];
  workshopPreviews?: WorkshopPreview[];
  acknowledgedOperations?: number;
  operationLimit?: number;
}
export interface WorkshopTransform {
  brushId: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number, number];
}
export interface WorkshopPreview {
  author: string;
  brush: WorkshopTransform;
  remainingMs: number;
}
export interface PendingStudioEdit {
  sessionId: string;
  operationId: string;
  revision: number;
  document: QuickForgeDocument;
  reviewBase?: Pick<QuickForgeDocument, 'logic'>;
}
export interface StudioInfo {
  projectId: string;
  projectTitle: string;
  sessionId: string;
  role: 'host' | 'guest';
  transport: 'lan' | 'steamSpacewar';
  endpoint: string;
  key: string | null;
  view: StudioView | null;
  lan: boolean;
  owned?: boolean;
  directoryId?: string | null;
  detail?: string | null;
  networkScope?: 'private' | 'radminVpn';
}
export interface StudioRecord {
  directoryId: string;
  sessionId: string;
  projectId: string;
  title: string;
  createdAt: string;
  previousSessionId?:string;
  previousRevision?:number;
}
interface StudioDifference {
  target: string;
  mine: string;
  shared: string;
  base?: string;
  overlapping?: boolean;
}
function brief(value: unknown): string {
  const text = JSON.stringify(value) ?? '(absent)';
  return text.length > 120 ? text.slice(0, 117) + '…' : text;
}

function logicDifferences(local: QuickForgeDocument, shared: QuickForgeDocument, base?: Pick<QuickForgeDocument, 'logic'>): StudioDifference[] {
  const overlapping: StudioDifference[] = [];
  const other: StudioDifference[] = [];
  function compare(target: string, mine: unknown, theirs: unknown, original: unknown, display = brief) {
    if (sameJson(mine, theirs)) return;
    const bothChanged = !!base && !sameJson(mine, original) && !sameJson(theirs, original);
    const rows = bothChanged ? overlapping : other;
    if (rows.length >= 12) return;
    rows.push({target, mine: display(mine), shared: display(theirs),
      ...(base ? {base: display(original), overlapping: bothChanged} : {})});
  }
  function compareEntries<T extends object>(label: string, identity: (value: T) => string,
    mine: T[] = [], theirs: T[] = [], original: T[] = []) {
    const entries = (items: T[]) => new Map(items.map(item => [identity(item), item]));
    const left = entries(mine), right = entries(theirs), ancestor = entries(original);
    for (const id of new Set([...left.keys(), ...right.keys()])) {
      const a = left.get(id), b = right.get(id), c = ancestor.get(id);
      if (!a || !b) {
        compare(label + '/' + id, a, b, c, value => value ? 'Present' : 'Absent');
        continue;
      }
      for (const field of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>) {
        if (field === 'id') continue;
        compare(label + '/' + id + '/' + String(field), a[field], b[field], c?.[field]);
      }
    }
    const ordering = (items: T[]) => items.map(identity);
    if (left.size === right.size && [...left.keys()].every(id => right.has(id))) {
      compare(label + '/order', ordering(mine), ordering(theirs), ordering(original));
    }
  }
  const mine = local.logic, theirs = shared.logic, original = base?.logic;
  compareEntries('Logic triggers', row=>row.id, mine?.triggers, theirs?.triggers, original?.triggers);
  compareEntries('Logic devices', row=>row.placementId, mine?.devices, theirs?.devices, original?.devices);
  compareEntries('Logic rules', row=>row.id, mine?.rules, theirs?.rules, original?.rules);
  compareEntries('Logic source files', row=>row.filename, mine?.handwrittenSources, theirs?.handwrittenSources, original?.handwrittenSources);
  compare('Logic manual source', mine?.manualSource ?? undefined, theirs?.manualSource ?? undefined, original?.manualSource ?? undefined);
  return [...overlapping, ...other].slice(0, 12);
}

/** A bounded semantic conflict review; the full retained source stays separate. */
export function studioDifferences(
  local: QuickForgeDocument,
  shared: QuickForgeDocument,
  base?: Pick<QuickForgeDocument, 'logic'>,
): StudioDifference[] {
  const rows = logicDifferences(local, shared, base);
  if (rows.length >= 12) return rows;
  for (const key of ['geometry', 'materials', 'placements', 'spawns', 'objectives'] as const) {
    for (const id of new Set([...local[key], ...shared[key]].map((value) => value.id))) {
      const item = local[key].find((value) => value.id === id);
      const other = shared[key].find((value) => value.id === id);
      if (!item || !other) {
        rows.push({
          target: key + '/' + id,
          mine: item ? 'Present' : 'Absent',
          shared: other ? 'Present' : 'Absent',
        });
        if (rows.length >= 12) return rows;
        continue;
      }
      for (const [field, value] of Object.entries(item)) {
        if (field === 'sourceProjectId') continue; // Each creator resolves their own library UUID.
        const theirs = (other as unknown as Record<string, unknown>)[field];
        if (JSON.stringify(value) !== JSON.stringify(theirs))
          rows.push({ target: key + '/' + item.id + '/' + field, mine: brief(value), shared: brief(theirs) });
        if (rows.length >= 12) return rows;
      }
    }
  }
  for (const key of ['name', 'gameMode', 'skyPath', 'buildQuality', 'environment'] as const) {
    if (JSON.stringify(local[key]) !== JSON.stringify(shared[key]))
      rows.push({ target: key, mine: brief(local[key]), shared: brief(shared[key]) });
    if (rows.length >= 12) return rows;
  }
  const mineEncounters=local.campaignEncounters??[], sharedEncounters=shared.campaignEncounters??[];
  for (const name of new Set([...mineEncounters,...sharedEncounters].map(entry=>entry.name))) {
    const mine=mineEncounters.find(entry=>entry.name===name), theirs=sharedEncounters.find(entry=>entry.name===name);
    if (!mine || !theirs) rows.push({target:`campaignEncounters/${name}`,mine:mine?'Present':'Absent',shared:theirs?'Present':'Absent'});
    else for (const field of [...new Set([...Object.keys(mine),...Object.keys(theirs)])] as (keyof typeof mine)[]) {
      if (JSON.stringify(mine[field])!==JSON.stringify(theirs[field]))
        rows.push({target:`campaignEncounters/${name}/${field}`,mine:brief(mine[field]),shared:brief(theirs[field])});
      if (rows.length>=12) return rows;
    }
    if (rows.length>=12) return rows;
  }
  const mineProfile = local.startingProfile, sharedProfile = shared.startingProfile;
  if (!mineProfile || !sharedProfile) {
    if (mineProfile !== sharedProfile)
      rows.push({target:'startingProfile',mine:mineProfile?'Present':'Absent',shared:sharedProfile?'Present':'Absent'});
  } else {
    for (const field of Object.keys(mineProfile) as (keyof typeof mineProfile)[]) {
      if (JSON.stringify(mineProfile[field]) !== JSON.stringify(sharedProfile[field]))
        rows.push({target:`startingProfile/${field}`,mine:brief(mineProfile[field]),shared:brief(sharedProfile[field])});
      if (rows.length >= 12) return rows;
    }
  }
  if (rows.length >= 12) return rows;
  const mineLighting = local.nativeLighting, sharedLighting = shared.nativeLighting;
  if (!mineLighting || !sharedLighting) {
    if (mineLighting !== sharedLighting)
      rows.push({target:'nativeLighting',mine:mineLighting?'Present':'Absent',shared:sharedLighting?'Present':'Absent'});
  } else {
    for (const field of ['skyPath', 'quality'] as const) {
      if (mineLighting[field] !== sharedLighting[field])
        rows.push({target:`nativeLighting/${field}`,mine:brief(mineLighting[field]),shared:brief(sharedLighting[field])});
      if (rows.length >= 12) return rows;
    }
    for (const field of Object.keys(mineLighting.environment) as (keyof typeof mineLighting.environment)[]) {
      if (JSON.stringify(mineLighting.environment[field]) !== JSON.stringify(sharedLighting.environment[field]))
        rows.push({target:`nativeLighting/environment/${field}`,mine:brief(mineLighting.environment[field]),shared:brief(sharedLighting.environment[field])});
      if (rows.length >= 12) return rows;
    }
  }
  if (rows.length >= 12) return rows;
  for (const key of ['brushes', 'portals'] as const) {
    for (const id of new Set(
      [...(local.workshop?.[key] ?? []), ...(shared.workshop?.[key] ?? [])].map((v) => v.id),
    )) {
      const mine = local.workshop?.[key].find((v) => v.id === id),
        theirs = shared.workshop?.[key].find((v) => v.id === id);
      if (!mine || !theirs) {
        if (mine !== theirs)
          rows.push({
            target: `Workshop ${key}/${id}`,
            mine: mine ? 'Present' : 'Absent',
            shared: theirs ? 'Present' : 'Absent',
          });
      } else {
        for (const field of Object.keys(mine).filter((k) => k !== 'id')) {
          const a = (mine as unknown as Record<string, unknown>)[field],
            b = (theirs as unknown as Record<string, unknown>)[field];
          if (JSON.stringify(a) !== JSON.stringify(b))
            rows.push({ target: `Workshop ${key}/${id}/${field}`, mine: brief(a), shared: brief(b) });
          if (rows.length >= 12) return rows;
        }
      }
      if (rows.length >= 12) return rows;
    }
  }
  if (local.native || shared.native) {
    for (const id of new Set(
      [...(local.native?.fields ?? []), ...(shared.native?.fields ?? [])].map((field) => field.id),
    )) {
      const mine = local.native?.fields.find((field) => field.id === id),
        theirs = shared.native?.fields.find((field) => field.id === id);
      if (JSON.stringify(mine) !== JSON.stringify(theirs))
        rows.push({
          target: 'Native field / ' + id,
          mine: mine ? String(mine.boundingRadius) : 'Original source value',
          shared: theirs ? String(theirs.boundingRadius) : 'Original source value',
        });
      if (rows.length >= 12) return rows;
    }
    for (const id of new Set(
      [...(local.native?.assets ?? []), ...(shared.native?.assets ?? [])].map((asset) => asset.id),
    )) {
      const mine = local.native?.assets.find((asset) => asset.id === id),
        theirs = shared.native?.assets.find((asset) => asset.id === id);
      if (mine?.sha256 !== theirs?.sha256 || mine?.name !== theirs?.name)
        rows.push({
          target: 'Published asset / ' + id,
          mine: mine
            ? `${mine.name} (${mine.bytes.length} bytes, ${mine.sha256.slice(0, 12)})`
            : 'Not published',
          shared: theirs
            ? `${theirs.name} (${theirs.bytes.length} bytes, ${theirs.sha256.slice(0, 12)})`
            : 'Not published',
        });
      if (rows.length >= 12) return rows;
    }
  }
  return rows;
}
export function announceStudio(projectId: string, view: StudioView | null, hosting = false, paused = false) {
  window.dispatchEvent(
    new CustomEvent('guilty-spark-studio-status', { detail: { projectId, view, hosting, paused } }),
  );
}
