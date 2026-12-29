import type { QuickForgeDocument } from './forge';
import type { LibraryEntry } from './types';
import { mergeWorkshop, WorkshopFitConflict } from './studioWorkshop';
import {sameJson} from './semanticJson';
type Entity = Record<string, unknown> & { id: string };
const collections = ['geometry', 'materials', 'placements', 'spawns', 'objectives'];
const same = sameJson;
export function portableForge(doc: QuickForgeDocument): QuickForgeDocument {
  // QuickForge geometry is float32. Native semantic recipes and their admitted
  // baseline use the native reader's exact numeric output and must not be rounded.
  const result = JSON.parse(
    JSON.stringify(
      { ...doc, native: undefined, placements: doc.placements.map((p) => ({ ...p, sourceProjectId: null })) },
      (_key, value) => (typeof value === 'number' && !Number.isInteger(value) ? Math.fround(value) : value),
    ),
  ) as QuickForgeDocument;
  if (doc.native) result.native = structuredClone(doc.native);
  // Workshop planes/vertices/transforms are native source f64, unlike legacy
  // QuickForge f32 geometry. Sharing must preserve their authored precision.
  if (doc.workshop) result.workshop = structuredClone(doc.workshop);
  return result;
}
export function localForge(doc: QuickForgeDocument, entries: LibraryEntry[]): QuickForgeDocument {
  return {
    ...doc,
    placements: doc.placements.map((p) => ({
      ...p,
      sourceProjectId: entries.find((e) => e.sha256 && e.sha256 === p.sourceSha256)?.id ?? null,
    })),
  };
}
/** Retain edits made while a network proposal was in flight. The native host
 * independently validates and merges every proposal. */
export function mergeForge(
  base: QuickForgeDocument,
  next: QuickForgeDocument,
  current: QuickForgeDocument,
  forceRemote = false,
): QuickForgeDocument {
  const b = base as unknown as Record<string, unknown>,
    n = next as unknown as Record<string, unknown>,
    result = structuredClone(current) as unknown as Record<string, unknown>;
  for (const key of Object.keys(n)) {
    if (key === 'logic' || key === 'nativeLighting' || key === 'startingProfile' || key === 'campaignEncounters') continue; // Optional source recipes merge atomically below, including deletion.
    if (same(b[key], n[key])) continue;
    if (key === 'workshop') {
      try {
        result.workshop = mergeWorkshop(base.workshop, next.workshop, current.workshop, forceRemote);
      } catch (error) {
        if (forceRemote && error instanceof WorkshopFitConflict) return structuredClone(current);
        throw error;
      }
    } else if (key === 'native') {
      if (
        !base.native ||
        !next.native ||
        !current.native ||
        !same(base.native.source, next.native.source) ||
        !same(base.native.source, current.native.source)
      )
        throw new Error('Native source admission changed; review a new session');
      const mergeRows = (old: unknown[], after: unknown[], out: unknown[]) => {
        const fake = (rows: unknown[]) =>
          ({ ...base, native: undefined, geometry: rows }) as unknown as QuickForgeDocument;
        return mergeForge(fake(old), fake(after), fake(out), forceRemote).geometry;
      };
      result.native = {
        source: structuredClone(current.native.source),
        fields: mergeRows(base.native.fields, next.native.fields, current.native.fields),
        assets: mergeRows(base.native.assets, next.native.assets, current.native.assets),
      };
    } else if (collections.includes(key)) {
      const old = b[key] as Entity[],
        after = n[key] as Entity[],
        out = result[key] as Entity[];
      for (const id of new Set([...old, ...after].map((v) => v.id))) {
        const before = old.find((v) => v.id === id),
          value = after.find((v) => v.id === id),
          index = out.findIndex((v) => v.id === id);
        if (same(before, value)) continue;
        if (!value) {
          if (index < 0) continue;
          if (!forceRemote && !same(out[index], before))
            throw new Error(`Concurrent edit/delete conflict: ${key}/${id}`);
          out.splice(index, 1);
        } else if (!before) {
          if (index < 0) out.push(structuredClone(value));
          else if (forceRemote) out[index] = structuredClone(value);
          else if (!same(out[index], value)) throw new Error(`Concurrent creation conflict: ${key}/${id}`);
        } else if (index < 0) {
          if (forceRemote) out.push(structuredClone(value));
          else throw new Error(`Entity was removed: ${key}/${id}`);
        } else
          for (const field of new Set([...Object.keys(before), ...Object.keys(value)])) {
            if (same(before[field], value[field])) continue;
            const v = value[field],
              b = before[field],
              c = out[index][field];
            if (
              ['position', 'rotation', 'dimensions', 'color'].includes(field) &&
              Array.isArray(v) &&
              Array.isArray(b) &&
              Array.isArray(c) &&
              v.length === 3 &&
              b.length === 3 &&
              c.length === 3 &&
              [...v, ...b, ...c].every((n) => typeof n === 'number')
            ) {
              out[index][field] = c.map((n, i) => {
                if (v[i] === b[i]) return n;
                if (!forceRemote && n !== b[i] && n !== v[i])
                  throw new Error(`Concurrent edit conflict: ${key}/${id}/${field}/${i}`);
                return v[i];
              });
            } else {
              if (!forceRemote && !same(c, b) && !same(c, v))
                throw new Error(`Concurrent edit conflict: ${key}/${id}/${field}`);
              if (Object.hasOwn(value, field)) out[index][field] = structuredClone(v);
              else delete out[index][field];
            }
          }
      }
    } else if (
      key === 'environment' &&
      b[key] &&
      n[key] &&
      result[key] &&
      typeof b[key] === 'object' &&
      typeof n[key] === 'object'
    ) {
      const before = b[key] as Record<string, unknown>,
        next = n[key] as Record<string, unknown>,
        now = result[key] as Record<string, unknown>;
      for (const [field, value] of Object.entries(next)) {
        if (same(before[field], value)) continue;
        if (!forceRemote && !same(now[field], before[field]) && !same(now[field], value))
          throw new Error(`Concurrent edit conflict: environment/${field}`);
        now[field] = structuredClone(value);
      }
    } else {
      if (!forceRemote && !same(result[key], b[key]) && !same(result[key], n[key]))
        throw new Error(`Concurrent edit conflict: ${key}`);
      result[key] = structuredClone(n[key]);
    }
  }
  // Optional logic deletion must be merged too; absent JSON keys are otherwise
  // missed. Conflicting graphs remain explicit instead of overwriting peers.
  if(!same(base.logic,next.logic)) {
    if(!forceRemote&&!same(current.logic,base.logic)&&!same(current.logic,next.logic))throw Error('Concurrent Logic / Events conflict; retain both drafts');
    if(next.logic)result.logic=structuredClone(next.logic);else delete result.logic;
  }
  // The native bake recipe stays atomic; a peer must explicitly resolve a
  // competing bake or removal instead of silently combining different skies.
  if (!same(base.nativeLighting, next.nativeLighting)) {
    if (!forceRemote && !same(current.nativeLighting, base.nativeLighting) && !same(current.nativeLighting, next.nativeLighting))
      throw Error('Concurrent native lighting conflict; retain both drafts');
    if (next.nativeLighting) result.nativeLighting = structuredClone(next.nativeLighting);
    else delete result.nativeLighting;
  }
  if (!same(base.startingProfile, next.startingProfile)) {
    if (!forceRemote && !same(current.startingProfile, base.startingProfile) && !same(current.startingProfile, next.startingProfile))
      throw Error('Concurrent campaign loadout conflict; retain both drafts');
    if (next.startingProfile) result.startingProfile = structuredClone(next.startingProfile);
    else delete result.startingProfile;
  }
  if (!same(base.campaignEncounters??[], next.campaignEncounters??[])) {
    if (!forceRemote && !same(current.campaignEncounters??[], base.campaignEncounters??[]) && !same(current.campaignEncounters??[], next.campaignEncounters??[]))
      throw Error('Concurrent campaign encounter conflict; retain both drafts');
    if (next.campaignEncounters?.length) result.campaignEncounters = structuredClone(next.campaignEncounters);
    else delete result.campaignEncounters;
  }
  const merged = result as unknown as QuickForgeDocument;
  if (forceRemote && merged.workshop) {
    // A snapshot may predate the wall or its surface. Keep the whole
    // coherent document if a later edit needs something it did not own.
    const names = new Map(merged.materials.map(m => [m.id, m.name]));
    if (!merged.workshop.brushes.length || merged.workshop.brushes.some(b => b.faces.some(f => !names.has(f.materialId))) ||
        merged.workshop.portals.some(p => !['+portal','+exactportal'].includes(names.get(p.materialId) ?? '')))
      return structuredClone(current);
  }
  // A remote stroke can arrive after a local refinement or palette addition.
  // Never attach its cells to an older undo grid or invent missing materials.
  if (merged.geometry.some(brush => brush.terrainMaterials?.length)) {
    const ids = new Set(merged.materials.map(m => m.id));
    for (const brush of merged.geometry) {
      const fits = (cells: string[]) => brush.kind === 'terrain' && cells.length === brush.steps ** 2 &&
        cells.every(id => id === '' || ids.has(id));
      if (!brush.terrainMaterials?.length || fits(brush.terrainMaterials)) continue;
      if (!forceRemote) throw Error(`Concurrent edit conflict: geometry/${brush.id}/terrainMaterials`);
      const prior = current.geometry.find(b => b.id === brush.id)?.terrainMaterials;
      if (!prior?.length) delete brush.terrainMaterials;
      else if (fits(prior)) brush.terrainMaterials = [...prior];
      else return structuredClone(current);
    }
  }
  return merged;
}
