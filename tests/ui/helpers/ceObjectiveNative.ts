import { createHash } from 'node:crypto';
import { expect } from '@playwright/test';
import type { ForgeObjective, QuickForgeDocument } from '../../../src/forge';
import type { MapInspection } from '../../../src/types';

// Independent CE609 readback of the rows written by quickforge.rs, in insertion
// order. The usage field is a channel or hill ID here, not a player team.
const flagTypes: Record<ForgeObjective['kind'], number> = {
  ctfFlag: 0, oddball: 2, raceCheckpoint: 3, raceVehicle: 4,
  teleportFrom: 6, teleportTo: 7, hill: 8,
};

export function verifyCeObjectiveGroups(
  bytes: Buffer, inspection: MapInspection, forge: QuickForgeDocument, cacheSha256: string,
) {
  expect(inspection.header).toMatchObject({ version: 609, scenarioType: 1 });
  expect(inspection.sha256).toBe(cacheSha256);
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(cacheSha256);
  const { tagOffset, tagSize } = inspection.header;
  expect(bytes.readUInt32LE(16)).toBe(tagOffset);
  const end = tagOffset + tagSize;
  expect(end).toBeLessThanOrEqual(bytes.length);
  const scenario = inspection.tags.find(t => t.class === 'scnr')?.dataOffset;
  if (scenario == null || scenario < tagOffset || scenario + 0x384 > end) throw Error('Missing CE scenario flag block');
  const count = bytes.readUInt32LE(scenario + 0x378);
  const begin = tagOffset + bytes.readUInt32LE(scenario + 0x37c) - 0x40440000;
  expect(count).toBe(forge.objectives.length);
  expect(count).toBeLessThanOrEqual(200);
  expect(begin).toBeGreaterThanOrEqual(tagOffset);
  expect(begin + count * 148).toBeLessThanOrEqual(end);

  const rows = forge.objectives.map((source, index) => {
    const p = begin + index * 148;
    const type = bytes.readUInt16LE(p + 16);
    const usage = bytes.readUInt16LE(p + 18);
    const position = [0, 4, 8].map(n => bytes.readFloatLE(p + n));
    const facing = bytes.readFloatLE(p + 12);
    const label = 'Native flag ' + index + ' ' + source.kind + ' ' + source.id;
    const sequence = source.kind === 'raceCheckpoint' ||
      (source.team < 0 && (source.kind === 'hill' || source.kind === 'oddball'));
    expect(type, label).toBe(flagTypes[source.kind]);
    expect(usage, label).toBe(sequence ? source.sequence : source.team);
    expect(Math.hypot(...position.map((v, i) => v - source.position[i])), label).toBeLessThan(.001);
    expect(Math.abs(Math.sin((facing - source.facing) / 2)), label).toBeLessThan(.0005);
    return { type, usage, position, facing };
  });

  // The fixture has an original and a copy of each group. IDs can overlap
  // between different kinds, but a copy must never join the original group.
  function groups(types: number[]) {
    const members = rows.filter(row => types.includes(row.type));
    const ids = [...new Set(members.map(row => row.usage))];
    expect(ids).toHaveLength(2);
    for (const id of ids) {
      expect(id).toBeLessThanOrEqual(15);
      const group = members.filter(row => row.usage === id);
      expect(group.map(row => row.type).sort()).toEqual(types);
      expect(new Set(group.map(row => row.position.slice(0, 2).join(','))).size).toBe(types.length);
    }
    return ids;
  }
  const course=rows.filter(row=>row.type===flagTypes.raceCheckpoint);
  expect(course.map(row=>row.usage)).toEqual([1,0,3,2]);
  expect(rows.filter(row=>row.type===flagTypes.oddball).map(row=>[row.usage,row.position[0]]))
    .toEqual([[1,-3],[0,3]]);
  return { hillIds: groups([8, 8, 8, 8]), channels: groups([6, 7]), rows };
}
