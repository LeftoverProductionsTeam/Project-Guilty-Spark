import { expect, type Locator, type Page } from '@playwright/test';
import { open } from 'node:fs/promises';
import { chooseTool, revealPagedControl } from './navigation.ts';

type Transform = { id: string; position: number[]; rotation: number[] };
const display = (value: number) => Number(value.toPrecision(7)).toString();

async function changeNumber(main: Page, field: Locator, before: number, after: number) {
  await revealPagedControl(field);
  await expect(field).toHaveValue(display(before));
  await field.fill(String(after));
  await field.press('Enter');
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue(display(after));
  await main.keyboard.press('Control+z');
  await expect(field).toHaveValue(display(before));
  await main.keyboard.press('Control+y');
  await expect(field).toHaveValue(display(after));
}

/** Pass the same unedited Blood Gulch scene on both calls. The caller reopens the saved project. */
export async function editOriginalPlacements(main: Page, originals: any[], revision = false): Promise<Transform[]> {
  if (!revision) await chooseTool(main, 'Level editor');
  const outliner = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  const shortcut = main.getByRole('button', { name: 'World Outliner', exact: true });
  await expect(shortcut).toBeAttached();
  if (await shortcut.getAttribute('aria-expanded') === 'false') await shortcut.click();
  await expect(outliner).toBeVisible();
  const search = outliner.getByLabel('Search scene objects');
  const details = main.getByRole('region', { name: 'Inspector panel', exact: true }).locator('.world-inspector-selection');
  const x = details.getByRole('spinbutton', { name: 'Position X', exact: true });
  const yaw = details.getByRole('spinbutton', { name: 'Rotation Yaw', exact: true });
  const expected: Transform[] = [];
  for (const kind of ['Scenery', 'Vehicle', 'Player spawn', 'Netgame item']) {
    const original = originals.find(row => row.kind === kind && row.visible && row.sourceOffset != null &&
      row.rotationOffset != null && !row.sourceModel && (kind === 'Player spawn' || row.tagId != null));
    if (!original) throw Error('No original Blood Gulch placement found for ' + kind);
    await search.fill(kind);
    const select = outliner.locator('.object-row[data-object-id="' + original.id + '"] button.object-name');
    await select.click();
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    await outliner.getByRole('button', { name: 'Selected properties', exact: true }).click();

    await expect(details.getByRole('button', { name: 'Restore placement', exact: true })).toBeVisible();
    await expect(details.getByRole('spinbutton', { name: 'Scale X', exact: true })).toBeDisabled();
    if (kind === 'Player spawn' || kind === 'Netgame item') {
      await expect(details.getByRole('spinbutton', { name: 'Rotation Pitch', exact: true })).toBeDisabled();
    }
    const position = [...original.position];
    const rotation = [...original.rotation];
    const startingX = position[0];
    position[0] = Number((startingX + 0.12).toFixed(4));
    if (revision) {
      await expect(x).toHaveValue(display(position[0]));
      if (kind === 'Netgame item') {
        const revisedX = Number((startingX + 0.25).toFixed(4));
        await changeNumber(main, x, position[0], revisedX);
        position[0] = revisedX;
      }
    } else {
      await changeNumber(main, x, startingX, position[0]);
    }
    if (kind === 'Vehicle') {
      const degrees = Number((rotation[0] * 180 / Math.PI).toFixed(3));
      const turned = Number((degrees + 10).toFixed(3));
      if (revision) await expect(yaw).toHaveValue(display(turned));
      else await changeNumber(main, yaw, degrees, turned);
      rotation[0] = turned * Math.PI / 180;
    }
    expected.push({ id: original.id, position, rotation });
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  return expected;
}

// CE609 scenario reflexives and row strides from spark-core/maps.rs. Resolve the
// compiled tag table independently, without reusing any source cache offsets.
const blocks = {
  Scenery: { field: 0x210, stride: 72, xyz: 8, limit: 4096 },
  Vehicle: { field: 0x240, stride: 120, xyz: 8, limit: 4096 },
  spawn: { field: 0x354, stride: 52, xyz: 0, limit: 4096 },
  'netgame-equipment': { field: 0x384, stride: 144, xyz: 64, limit: 200 },
};

export async function verifyCompiledPlacements(path: string, expected: Awaited<ReturnType<typeof editOriginalPlacements>>) {
  expect(expected).toHaveLength(Object.keys(blocks).length);
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 2048) throw Error('Expected a local CE map file.');
    async function read(start: number, length: number) {
      const bytes = Buffer.alloc(length);
      for (let done = 0; done < length;) {
        const { bytesRead } = await file.read(bytes, done, length - done, start + done);
        if (!bytesRead) throw Error('Truncated CE map.');
        done += bytesRead;
      }
      return bytes;
    }
    const header = await read(0, 2048);
    if (header.readUInt32LE(0) !== 0x68656164 || header.readUInt32LE(0x7fc) !== 0x666f6f74 ||
        header.readUInt32LE(4) !== 609 || header.readUInt16LE(0x60) !== 1) {
      throw Error('Expected a Halo Custom Edition multiplayer cache.');
    }
    const start = header.readUInt32LE(0x10), size = header.readUInt32LE(0x14);
    if (start < 2048 || size < 40 || size > 128 * 1024 ** 2 || start + size > stat.size) {
      throw Error('Invalid CE tag region.');
    }
    const tags = await read(start, size);
    const u32 = (at: number) => tags.readUInt32LE(at);
    function pointer(at: number, length: number) {
      const offset = u32(at) - 0x40440000;
      if (offset < 40 || offset + length > size) throw Error('CE pointer escapes tag data.');
      return offset;
    }
    const count = u32(12);
    if (u32(36) !== 0x74616773 || !count || count > 65535) throw Error('Invalid CE tag index.');
    const table = pointer(0, count * 32);
    const entries = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const entry = table + i * 32, id = u32(entry + 12);
      if (entries.has(id)) throw Error('Duplicate CE tag identifier.');
      entries.set(id, entry);
    }
    function tag(id: number, code: string) {
      const entry = entries.get(id);
      if (entry === undefined || u32(entry) !== Buffer.from(code).readUInt32BE(0) || u32(entry + 24) !== 0) {
        throw Error('Missing local CE ' + code + ' tag ' + id);
      }
      return entry;
    }
    const scenario = pointer(tag(u32(4), 'scnr') + 20, 0x390);
    function row(field: number, stride: number, limit: number, index: number) {
      const n = u32(scenario + field);
      if (n > limit || index >= n || !Number.isSafeInteger(index)) throw Error('Invalid CE placement or palette row.');
      return pointer(scenario + field + 4, n * stride) + index * stride;
    }
    const seen = new Set<string>();
    return expected.map(({ id, position: target, rotation: angles }) => {
      const match = /^(Scenery|Vehicle|spawn|netgame-equipment)-(0|[1-9]\d*)$/.exec(id);
      if (!match || seen.has(match[1])) throw Error('Unexpected CE placement ' + id);
      const kind = match[1] as keyof typeof blocks;
      seen.add(kind);
      const { field, stride, xyz, limit } = blocks[kind];
      const at = row(field, stride, limit, Number(match[2]));
      if (kind === 'Scenery' || kind === 'Vehicle') {
        const palette = row(field + 12, 48, 4096, tags.readUInt16LE(at));
        tag(u32(palette + 12), kind === 'Scenery' ? 'scen' : 'vehi');
      } else if (kind === 'netgame-equipment') {
        expect(u32(at + 80)).toBe(Buffer.from('itmc').readUInt32BE(0));
        tag(u32(at + 92), 'itmc');
      }
      const p = at + xyz;
      const position = [0, 4, 8].map(delta => tags.readFloatLE(p + delta));
      const rotation = [tags.readFloatLE(p + 12), 0, 0];
      if (kind === 'Scenery' || kind === 'Vehicle') {
        rotation[1] = tags.readFloatLE(p + 16);
        rotation[2] = tags.readFloatLE(p + 20);
      }
      for (let axis = 0; axis < 3; axis++) {
        const delta = rotation[axis] - angles[axis];
        expect(Math.abs(position[axis] - target[axis]), id + ' position ' + axis).toBeLessThanOrEqual(0.0002);
        expect(Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))), id + ' rotation ' + axis).toBeLessThanOrEqual(0.0001);
      }
      return { id, offset: start + p, position, rotation };
    });
  } finally {
    await file.close();
  }
}
