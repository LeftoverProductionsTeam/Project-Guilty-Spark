import { it, expect } from 'vitest';
import { applyWorkshopPortal, moveWorkshopVertices, previewWorkshopPortal, updateWorkshopVolume,
  matchPortalFit, placeLibrarySection, saveVolumePrefab, tunnelDefaults,
  workshopExample, workshopPortalSection, type BspBrush } from './bspWorkshop';
import { mergeForge, portableForge } from './forgeSession';
import type { QuickForgeDocument } from './forge';
const empty: QuickForgeDocument = {
  schemaVersion: 1,
  name: 'Shared Workshop',
  template: 'customBlank',
  runtimeId: 'mccSteam',
  gameMode: 'slayer',
  skyPath: null,
  buildQuality: 'draft',
  geometry: [],
  materials: [{ id: 'metal', name: 'metal', shaderPath: null, color: [1, 1, 1] }],
  placements: [],
  spawns: [],
  objectives: [],
};
const halfway = {brushId: 'corridor', faceId: 'face-3', fraction: 0.5};
const passage = (d: QuickForgeDocument) => d.workshop!.brushes.find(b => b.id === halfway.brushId)!;
const movePassage = (d: QuickForgeDocument, patch: Partial<BspBrush>) =>
  ({...d, workshop: updateWorkshopVolume(d.workshop!, {...passage(d), ...patch})});
const slide = (d: QuickForgeDocument, fraction: number) =>
  applyWorkshopPortal(d, {...halfway, fraction, moving: d.workshop!.portals[0]});

it('previews and moves the existing portal without replacing its material or editing a stale selection', () => {
  const source = applyWorkshopPortal(workshopExample(empty), halfway);
  const original = structuredClone(source);
  const draft = {...halfway, fraction: .52, moving: source.workshop!.portals[0]};
  const preview = previewWorkshopPortal(source.workshop!, draft);
  const moved = applyWorkshopPortal(source, draft);
  expect(source).toEqual(original);
  expect(moved.materials).toEqual(source.materials);
  expect(moved.workshop!.portals).toEqual([{...draft.moving, ...preview}]);
  expect(preview.points).toHaveLength(4);
  for (const point of preview.points) expect(point[0]).toBeCloseTo(13.72);
  expect(() => applyWorkshopPortal(moved, draft)).toThrow(/portal changed/);
  const removed = structuredClone(source);
  removed.workshop!.portals = [];
  expect(() => applyWorkshopPortal(removed, draft)).toThrow(/portal changed/);
});

it('keeps the portal on the combined passage in either order, including author-specific Undo', () => {
  const source = workshopExample(empty);
  const attached = applyWorkshopPortal(source, halfway);
  const x = movePassage(attached, {position: [1, 0, 0]});
  const moved = movePassage(source, {position: [1, 0, 0]});
  expect(mergeForge(source, attached, moved)).toEqual(x);
  expect(mergeForge(source, moved, attached)).toEqual(x);
  expect(x.workshop!.portals[0].points.every(p => p[0] === 15)).toBe(true);
  for (const [left, right] of [
    [x, movePassage(attached, {position: [0, 1, 0]})],
    [x, slide(attached, .25)],
    [movePassage(attached, {scale: [2, 1.4, 1.5]}), movePassage(attached, {rotation: [.1, .2, Math.PI / 2]})],
    [movePassage(attached, moveWorkshopVertices(passage(attached), [7], [0, 0, -.5])), slide(attached, .63)],
  ]) {
    const both = mergeForge(attached, left, right);
    expect(both).toEqual(mergeForge(attached, right, left));
    const portal = both.workshop!.portals[0];
    expect(portal.points).toEqual(workshopPortalSection(passage(both), halfway.faceId, portal.fit!.fraction));
    expect(mergeForge(left, attached, both)).toEqual(right);
  }
});

it('places a serialized distant passage, its fitted doorway and its detached cut after a saved quarter turn', () => {
  const source = applyWorkshopPortal(workshopExample(empty), halfway);
  const corridor = passage(source);
  const yaw = Math.fround(Math.PI / 2);
  const distant = movePassage(source, {
    rotation: [0, 0, yaw], scale: [1.5, 1, 1], position: [0, -500, 0],
    vertices: corridor.vertices.map(([x, y, z]) => [x + 500, y, z]),
  });
  const linked = distant.workshop!.portals[0];
  const fixed = {...structuredClone(linked), id: 'fixed'};
  delete fixed.fit;
  fixed.points = workshopPortalSection(passage(distant), halfway.faceId, .75);
  distant.workshop!.portals.push(fixed);
  const saved = JSON.stringify(saveVolumePrefab(distant, halfway.brushId, [], [linked.id, fixed.id]));
  const target = workshopExample(empty);
  const prefab = JSON.parse(saved) as ReturnType<typeof saveVolumePrefab>;
  for (const heading of [-90, 45]) {
    const placed = placeLibrarySection(target, 'prefab:' + prefab.id, [90, 120, 6], target.materials[0].id,
      {tunnel: tunnelDefaults, prefabs: [prefab], prefabHeading: heading});
    const out = placed.document.workshop!;
    const owner = out.brushes.find(b => b.id === placed.brushId)!;
    const [attached, free] = out.portals;
    const angle = (90 + heading) * Math.PI / 180;
    expect(owner.rotation[2]).toBeCloseTo(angle, 12);
    expect(attached.fit).toEqual({...halfway, brushId: owner.id});
    expect(attached.points).toEqual(workshopPortalSection(owner, halfway.faceId, .5));
    expect(free.fit).toBeUndefined();
    expect(matchPortalFit(owner, free.points)?.fraction).toBeCloseTo(.75);
    expect(mergeForge(target, placed.document, target)).toEqual(placed.document);
  }
  expect(JSON.stringify(prefab)).toBe(saved);
  expect(passage(distant).rotation[2]).toBe(yaw);
});

it('keeps doorway numbers after a grouped paste and restores a deleted doorway ahead of its neighbour', () => {
  const source = workshopExample(empty);
  const rooms = applyWorkshopPortal(applyWorkshopPortal(source, halfway), {...halfway, fraction: .75});
  rooms.workshop!.portals[0].id = 'z-first';
  rooms.workshop!.portals[1].id = 'a-second';
  const added = mergeForge(source, rooms, source);
  expect(added.workshop!.portals).toEqual(rooms.workshop!.portals);
  const removed = structuredClone(rooms);
  removed.workshop!.portals.shift();
  const peer = movePassage(removed, {position: [1, 0, 0]});
  expect(mergeForge(removed, rooms, peer)).toEqual(movePassage(rooms, {position: [1, 0, 0]}));
  expect(mergeForge(rooms, source, added)).toEqual(source);
});

it('keeps fixed cuts fixed and refuses competing positions, reversed outlines and missing walls', () => {
  const source = workshopExample(empty);
  const attached = applyWorkshopPortal(source, halfway);
  const fixed = structuredClone(attached);
  delete fixed.workshop!.portals[0].fit;
  const moved = movePassage(source, {position: [1, 0, 0]});
  expect(mergeForge(source, fixed, moved).workshop!.portals).toEqual(fixed.workshop!.portals);
  expect(() => mergeForge(attached, slide(attached, .4), slide(attached, .6))).toThrow(/conflict/);
  const reversed = structuredClone(attached);
  reversed.workshop!.portals[0].points.reverse();
  const shifted = movePassage(attached, {position: [1, 0, 0]});
  expect(() => mergeForge(attached, reversed, shifted)).toThrow(/wall changed/);
  expect(() => mergeForge(attached, shifted, reversed)).toThrow(/wall changed/);
  const missing = structuredClone(source);
  missing.workshop!.brushes = missing.workshop!.brushes.filter(b => b.id !== halfway.brushId);
  expect(() => mergeForge(source, attached, missing)).toThrow(/lost its passage/);
  expect(mergeForge(source, attached, missing, true)).toEqual(missing);
  expect(mergeForge(attached, slide(attached, .6), source, true)).toEqual(source);
});

it('reconciles independent Workshop brushes and preserves participant-specific inverse edits', () => {
  const base = workshopExample(empty),
    a = structuredClone(base),
    b = structuredClone(base);
  a.workshop!.brushes[0].faces[0].uvOffset[0] = 0.25;
  b.workshop!.brushes[1].faces[0].uvScale[0] = 0.5;
  const combined = mergeForge(base, a, b),
    undo = mergeForge(a, base, combined);
  expect(combined.workshop!.brushes[0]).toEqual(a.workshop!.brushes[0]);
  expect(combined.workshop!.brushes[1]).toEqual(b.workshop!.brushes[1]);
  expect(undo.workshop!.brushes[0]).toEqual(base.workshop!.brushes[0]);
  expect(undo.workshop!.brushes[1]).toEqual(b.workshop!.brushes[1]);
});
it('refuses coupled topology/material and edit/delete conflicts without altering either draft', () => {
  const base = workshopExample(empty),
    a = structuredClone(base),
    b = structuredClone(base);
  a.workshop!.brushes[0].vertices.forEach((v) => (v[0] *= 1.1));
  b.workshop!.brushes[0].faces[0].uvOffset[0] = 0.25;
  expect(() => mergeForge(base, a, b)).toThrow(/Workshop conflict/);
  expect(b.workshop!.brushes[0].faces[0].uvOffset[0]).toBe(0.25);
  b.workshop!.brushes.splice(0, 1);
  expect(() => mergeForge(base, a, b)).toThrow(/edit\/delete/);
});
it('preserves native f64 Workshop source precision and merges independent transform axes', () => {
  const base = workshopExample(empty);
  base.workshop!.brushes[0].position[0] = 0.123456789101112;
  expect(portableForge(base).workshop).toEqual(base.workshop);
  expect(portableForge(portableForge(base))).toEqual(portableForge(base));
  const a = structuredClone(base),
    b = structuredClone(base);
  a.workshop!.brushes[0].position[0] = 0.45678910111213;
  b.workshop!.brushes[0].position[1] = 2;
  expect(mergeForge(base, a, b).workshop!.brushes[0].position).toEqual([0.45678910111213, 2, 0]);
});
