import type { QuickForgeDocument } from './forge';
import { sameJson } from './semanticJson';
type Point = [number, number, number];
export interface StudioCamera {
  origin: Point;
  rays: Point[];
}
export interface StudioCameraRequest {
  projectId: string;
  camera?: StudioCamera;
}

export function readStudioCamera(projectId: string) {
  const detail: StudioCameraRequest = {projectId};
  window.dispatchEvent(new CustomEvent('guilty-spark-studio-camera', {detail}));
  return detail.camera;
}

export function cameraOutline(camera: StudioCamera): Point[] {
  const corners = camera.rays.map(([x,y,z]): Point => [
    camera.origin[0]+x*3, camera.origin[1]+y*3, camera.origin[2]+z*3,
  ]);
  return corners.flatMap((corner,i) => [camera.origin,corner,corner,corners[(i+1)%4]]);
}

export function remoteCameras(view?: StudioView | null) {
  if (!view?.encrypted || !view.cameraPresence || !view.authorId) return [];
  return (view.participants ?? []).flatMap(p => {
    if (p.id===view.authorId || !p.online || !p.camera || p.camera.rays.length!==4) return [];
    return [{id:p.id,name:p.name,color:creatorColor(p.id),camera:p.camera}];
  });
}

export interface StudioPerson {
  camera?: StudioCamera;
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
  cameraPresence?: boolean;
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
export function creatorColor(id: string) {
  let hue = 180;
  for (const character of id) hue = (hue * 31 + character.charCodeAt(0)) % 360;
  return 'hsl(' + hue + ', 74%, 65%)';
}

export type WorkshopPresence = ReadonlyMap<string, { names: string; color: string }>;
export function workshopPresence(
  view: Pick<StudioView,'authorId'|'participants'|'selectionPresence'|'document'> | null,
  previous: WorkshopPresence,
): WorkshopPresence {
  const next = new Map<string, { names: string; color: string }>();
  if (view?.selectionPresence && view.authorId && view.document.workshop) {
    for (const person of view.participants ?? []) {
      if (!person.online || person.id === view.authorId) continue;
      for (const id of new Set(person.selectedObjects)) {
        if (!view.document.workshop.brushes.some(b => b.id === id)) continue;
        const marker = next.get(id);
        if (marker) marker.names += ', ' + person.name;
        else next.set(id, { names: person.name, color: creatorColor(person.id) });
      }
    }
  }
  if (previous.size !== next.size) return next;
  for (const [id, marker] of next) {
    const prior = previous.get(id);
    if (prior?.names !== marker.names || prior.color !== marker.color) return next;
  }
  return previous;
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
export type StudioReviewBase = Pick<QuickForgeDocument, 'logic' | 'workshop'> & {
  // Older retained edits only carried logic. Missing geometry there is unknown.
  workshopReviewed?: boolean;
};
export interface PendingStudioEdit {
  sessionId: string;
  operationId: string;
  revision: number;
  document: QuickForgeDocument;
  reviewBase?: StudioReviewBase;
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

function hasWorkshopBase(base?: StudioReviewBase): base is StudioReviewBase {
  return !!(base?.workshop || base?.workshopReviewed || (base && 'schemaVersion' in base));
}

function sourceDifferences(local: QuickForgeDocument, shared: QuickForgeDocument, base?: StudioReviewBase): StudioDifference[] {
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
        const path = label + '/' + id + '/' + String(field);
        const localValue = a[field], sharedValue = b[field], prior = c?.[field];
        if (label.startsWith('Workshop ') && Array.isArray(localValue) && Array.isArray(sharedValue)
            && (localValue.length > 12 || sharedValue.length > 12)) {
          for (let i = 0; i < Math.max(localValue.length, sharedValue.length) && overlapping.length < 12; i++) {
            compare(path + '/' + (i + 1), localValue[i], sharedValue[i], Array.isArray(prior) ? prior[i] : undefined);
          }
        } else {
          compare(path, localValue, sharedValue, prior);
        }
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
  if (hasWorkshopBase(base)) {
    compareEntries('Workshop brushes', row=>row.id, local.workshop?.brushes, shared.workshop?.brushes, base.workshop?.brushes);
    compareEntries('Workshop portals', row=>row.id, local.workshop?.portals, shared.workshop?.portals, base.workshop?.portals);
  }
  return [...overlapping, ...other].slice(0, 12);
}

/** A bounded semantic conflict review; the full retained source stays separate. */
export function studioDifferences(
  local: QuickForgeDocument,
  shared: QuickForgeDocument,
  base?: StudioReviewBase,
): StudioDifference[] {
  const rows = sourceDifferences(local, shared, base);
  if (rows.length >= 12) return rows;
  for (const key of ['geometry', 'materials', 'placements', 'spawns', 'objectives'] as const) {
    const index = (items:readonly {id:string}[]) => new Map(items.map(item=>[item.id,item as unknown as Record<string, unknown>]));
    const mine = index(local[key]), incoming = index(shared[key]);
    for (const id of new Set([...mine.keys(), ...incoming.keys()])) {
      const item = mine.get(id), other = incoming.get(id);
      if (!item || !other) {
        rows.push({
          target: key + '/' + id,
          mine: item ? 'Present' : 'Absent',
          shared: other ? 'Present' : 'Absent',
        });
        if (rows.length >= 12) return rows;
        continue;
      }
      for (const field of new Set([...Object.keys(item), ...Object.keys(other)])) {
        const value = item[field];
        if (field === 'sourceProjectId') continue; // Each creator resolves their own library UUID.
        const theirs = other[field];
        if (!sameJson(value, theirs))
          rows.push({ target: key + '/' + item.id + '/' + field, mine: brief(value), shared: brief(theirs) });
        if (rows.length >= 12) return rows;
      }
    }
  }
  for (const key of ['name', 'gameMode', 'skyPath', 'buildQuality', 'environment'] as const) {
    if (!sameJson(local[key], shared[key]))
      rows.push({ target: key, mine: brief(local[key]), shared: brief(shared[key]) });
    if (rows.length >= 12) return rows;
  }
  const mineEncounters=local.campaignEncounters??[], sharedEncounters=shared.campaignEncounters??[];
  for (const name of new Set([...mineEncounters,...sharedEncounters].map(entry=>entry.name))) {
    const mine=mineEncounters.find(entry=>entry.name===name), theirs=sharedEncounters.find(entry=>entry.name===name);
    if (!mine || !theirs) rows.push({target:`campaignEncounters/${name}`,mine:mine?'Present':'Absent',shared:theirs?'Present':'Absent'});
    else for (const field of [...new Set([...Object.keys(mine),...Object.keys(theirs)])] as (keyof typeof mine)[]) {
      if (!sameJson(mine[field], theirs[field]))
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
      if (!sameJson(mineProfile[field], sharedProfile[field]))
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
      if (!sameJson(mineLighting.environment[field], sharedLighting.environment[field]))
        rows.push({target:`nativeLighting/environment/${field}`,mine:brief(mineLighting.environment[field]),shared:brief(sharedLighting.environment[field])});
      if (rows.length >= 12) return rows;
    }
  }
  if (rows.length >= 12) return rows;
  if (!hasWorkshopBase(base)) for (const key of ['brushes', 'portals'] as const) {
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
        for (const field of new Set([...Object.keys(mine),...Object.keys(theirs)])) {
          if (field === 'id') continue;
          const a = (mine as unknown as Record<string, unknown>)[field],
            b = (theirs as unknown as Record<string, unknown>)[field];
          if (!sameJson(a, b))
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
      if (!sameJson(mine, theirs))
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
