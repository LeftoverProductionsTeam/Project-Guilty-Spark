import type { QuickForgeDocument } from './forge';
import { sameJson } from './semanticJson';
import { sameWorkshopSection, workshopPortalSection } from './workshopSection';
type Workshop = NonNullable<QuickForgeDocument['workshop']>;
type Brush = Workshop['brushes'][number];
const same = sameJson;

type Portal = Workshop['portals'][number];

export class WorkshopFitConflict extends Error {}

// A fixed outline is authored geometry. A fitted outline is the projection
// of its attachment, so two independent moves must not compete over points.
const portalEdits = (w: Workshop) => w.portals.map(p => p.fit ? {...p, points: []} : p);

function projectPortals(out: Workshop, next: Workshop, current: Workshop, historyChanges?: Set<string>) {
  for (const portal of out.portals) {
    const fit = portal.fit;
    if (!fit) continue;
    const brush = out.brushes.find(b => b.id === fit.brushId);
    const anchor = brush?.faces.find(f => f.id === fit.faceId);
    if (!brush || !anchor) throw new WorkshopFitConflict('The portal lost its passage. Select the passage and fit the portal again.');
    // A peer edit is replayed through every Undo and Redo snapshot. Only
    // re-slice passages affected by that edit in an existing snapshot.
    if (historyChanges && !historyChanges.has(portal.id) && !historyChanges.has(brush.id)) {
      const prior = current.portals.find(p => p.id === portal.id);
      if (prior && same(prior.fit, fit)) {
        portal.points = structuredClone(prior.points);
        continue;
      }
    }
    const conflict = 'The portal wall changed. Review the passage and fit the portal again.';
    let points: Portal['points'];
    try { points = workshopPortalSection(brush, fit.faceId, fit.fraction); }
    catch { throw new WorkshopFitConflict(conflict); }
    let supported = false;
    for (const source of [next, current]) {
      const saved = source.portals.find(p => p.id === portal.id);
      if (!saved || !same(saved.fit, fit)) continue;
      const owner = source.brushes.find(b => b.id === fit.brushId);
      if (!owner || !same(owner.faces.find(f => f.id === fit.faceId)?.vertices, anchor.vertices)) continue;
      supported = true;
      // Keep exact saved coordinates and cyclic order on unchanged sections.
      if (sameWorkshopSection(saved.points, points)) {
        if (!portal.points.length) portal.points = structuredClone(saved.points);
        continue;
      }
      // A changed outline at the same fit must still be a real section
      // of its own passage before rebasing onto someone else's geometry.
      let original: Portal['points'];
      try { original = workshopPortalSection(owner, fit.faceId, fit.fraction); }
      catch { throw new WorkshopFitConflict(conflict); }
      if (!sameWorkshopSection(saved.points, original)) throw new WorkshopFitConflict(conflict);
    }
    if (!supported) throw new WorkshopFitConflict(conflict);
    if (!portal.points.length) portal.points = points;
  }
  return out;
}

export function mergeWorkshop(
  base: Workshop | null | undefined,
  next: Workshop | null | undefined,
  current: Workshop | null | undefined,
  force = false,
): Workshop | null | undefined {
  const field = <T>(b: T, n: T, c: T, path: string): T => {
    if (same(b, n)) return structuredClone(c);
    if (!force && !same(c, b) && !same(c, n)) throw Error(`Concurrent Workshop conflict: ${path}`);
    return structuredClone(n);
  };
  if (same(base, next)) return structuredClone(current);
  if (!base || !next || !current) return field(base, next, current, 'workshop/schema');
  const shape = (b: Brush) => ({ role: b.role, vertices: b.vertices, faces: b.faces });
  const historyChanges = force ? new Set<string>() : undefined;
  const rows = <T extends { id: string }>(
    before: T[],
    after: T[],
    now: T[],
    merge: (b: T, n: T, c: T) => T,
    target: string,
  ) => {
    const out = structuredClone(now);
    // Keep creator order for pasted sets. Portal numbers and brush order
    // must not depend on the random IDs generated during placement.
    for (const id of new Set([...before, ...after].map((v) => v.id))) {
      const b = before.find((v) => v.id === id),
        n = after.find((v) => v.id === id),
        i = out.findIndex((v) => v.id === id);
      if (same(b, n)) continue;
      historyChanges?.add(id);
      if (b && n && i >= 0) out[i] = merge(b, n, out[i]);
      else if (!b && n && i < 0) {
        // Undoing a deletion restores the old slot before its surviving
        // neighbour, while independent peer additions keep their order.
        let at = -1;
        for (let j = after.indexOf(n) + 1; j < after.length && at < 0; j++)
          at = out.findIndex(v => v.id === after[j].id);
        out.splice(at < 0 ? out.length : at, 0, structuredClone(n));
      }
      else if (!b && n && i >= 0 && (force || same(out[i], n))) out[i] = structuredClone(n);
      else if (b && !n && i < 0) continue;
      else if (b && !n && i >= 0 && (force || same(out[i], b))) out.splice(i, 1);
      // An edit to an existing row must not create it in a snapshot
      // from before its creation or after its removal.
      else if (force && b && n && i < 0) continue;
      else throw Error(`Concurrent Workshop edit/delete conflict: ${target}/${id}`);
    }
    return out;
  };
  return projectPortals({
    schemaVersion: field(base.schemaVersion, next.schemaVersion, current.schemaVersion, 'workshop/schema'),
    brushes: rows(
      base.brushes,
      next.brushes,
      current.brushes,
      (b, n, c) => {
        const out = structuredClone(c),
          path = `workshop/brushes/${b.id}`;
        Object.assign(out, field(shape(b), shape(n), shape(c), `${path}/structure`));
        // The native writer omits false. An older brush without this key
        // and one explicitly using local tiling have the same projection.
        const world = field(b.worldUv ?? false, n.worldUv ?? false, c.worldUv ?? false, `${path}/worldUv`);
        if (world) out.worldUv = true;
        else delete out.worldUv;
        out.name = field(b.name, n.name, c.name, `${path}/name`);
        for (const key of ['position', 'rotation', 'scale'] as const)
          out[key] = [0, 1, 2].map((axis) =>
            field(b[key][axis], n[key][axis], c[key][axis], `${path}/${key}/${axis}`),
          ) as [number, number, number];
        return out;
      },
      'workshop/brushes',
    ),
    portals: rows(
      portalEdits(base),
      portalEdits(next),
      portalEdits(current),
      (b, n, c) => field(b, n, c, `workshop/portals/${b.id}`),
      'workshop/portals',
    ),
  }, next, current, historyChanges);
}
