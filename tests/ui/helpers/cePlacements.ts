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
  // Move every start by the same amount so even a random Slayer spawn can
  // be distinguished from the untouched layout by native player coordinates.
  const starts = originals.filter(row => row.kind === 'Player spawn');
  expect(starts.length).toBeGreaterThan(1);
  const shift = 0.125;
  if (!revision) {
    await search.fill('Player spawn');
    const header = outliner.locator('summary[aria-label="Player spawns folder"]');
    await header.click({ modifiers: ['Shift'] });
    await outliner.getByRole('button', { name: 'Selected properties', exact: true }).click();
    const inspector = main.getByRole('region', { name: 'Inspector panel', exact: true });
    const offset = inspector.getByRole('spinbutton', { name: 'Offset X', exact: true });
    await offset.fill(String(shift));
    await offset.press('Enter');
    await inspector.getByRole('button', { name: 'Move selected objects', exact: true }).click();
    await expect(offset).toHaveValue('0');
  }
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
    if (kind === 'Player spawn') {
      for (const start of starts) {
        const moved = [...start.position];
        moved[0] = Math.fround(Math.fround(moved[0]) + shift);
        expected.push({ id: start.id, position: moved, rotation: [...start.rotation] });
      }
      const current = Number(await x.inputValue());
      expect(current).toBeCloseTo(startingX + shift, 4);
      continue;
    }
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

// H1 CE609 and MCC13 scenario reflexives and row strides from spark-core/maps.rs. Resolve the
// compiled tag table independently, without reusing any source cache offsets.
const blocks = {
  Scenery: { field: 0x210, stride: 72, xyz: 8, limit: 4096 },
  Vehicle: { field: 0x240, stride: 120, xyz: 8, limit: 4096 },
  spawn: { field: 0x354, stride: 52, xyz: 0, limit: 4096 },
  'netgame-equipment': { field: 0x384, stride: 144, xyz: 64, limit: 200 },
};

async function readCeScenario(path: string) {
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
    const version = header.readUInt32LE(4);
    if (header.readUInt32LE(0) !== 0x68656164 || header.readUInt32LE(0x7fc) !== 0x666f6f74 ||
        (version !== 609 && version !== 13) || header.readUInt32LE(892) === 0x666f6f74 || header.readUInt16LE(0x60) !== 1) {
      throw Error('Expected a Halo 1 CE609 or MCC13 multiplayer cache.');
    }
    const start = header.readUInt32LE(0x10), size = header.readUInt32LE(0x14);
    if (start < 2048 || size < 40 || size > 128 * 1024 ** 2 || start + size > stat.size) {
      throw Error('Invalid CE tag region.');
    }
    const tags = await read(start, size);
    const u32 = (at: number) => tags.readUInt32LE(at);
    const base = version === 13 ? u32(0) - 40 : 0x40440000;
    if (base < 0) throw Error('Invalid H1 index base');
    function pointer(at: number, length: number) {
      const offset = u32(at) - base;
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
    return { start, tags, row, tag, u32, pointer, version };
  } finally {
    await file.close();
  }
}

export async function verifyCompiledPlacements(path: string, expected: Awaited<ReturnType<typeof editOriginalPlacements>>) {
  const kinds = new Set(expected.map(row => row.id.replace(/-\d+$/, '')));
  expect(kinds).toEqual(new Set(Object.keys(blocks)));
  const { start, tags, row, tag, u32, version } = await readCeScenario(path);
  expect(version).toBe(609);
  const seen = new Set<string>();
  return expected.map(({ id, position: target, rotation: angles }) => {
    const match = /^(Scenery|Vehicle|spawn|netgame-equipment)-(0|[1-9]\d*)$/.exec(id);
    if (!match || seen.has(id)) throw Error('Unexpected CE placement ' + id);
    const kind = match[1] as keyof typeof blocks;
    seen.add(id);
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
}

// The same inspector operation applies to compiled H1 maps and editable CE source.
export async function editMapPickup(main: Page, opened: any) {
  const source = await readCeScenario(opened.project.source.preservedPath);
  const block = blocks['netgame-equipment'];
  const pickup = opened.inspection.objects.find((o: Transform) => /^netgame-equipment-\d+$/.test(o.id));
  if (!pickup) throw Error('A multiplayer pickup is required in the vehicle fixture.');
  const index = Number(pickup.id.split('-').pop());
  const at = source.row(block.field, block.stride, block.limit, index);
  const wanted = Buffer.from(source.tags.subarray(at, at + block.stride));
  const before = wanted.readInt16LE(14);
  const after = before === 47 ? 48 : 47;
  const shortcut = main.getByRole('button', { name: 'World Outliner', exact: true });
  if (await shortcut.getAttribute('aria-expanded') === 'false') await shortcut.click();
  const list = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  await list.getByLabel('Search scene objects').fill(pickup.name);
  await list.locator('.object-row[data-object-id="' + pickup.id + '"] button.object-name').click();
  await list.getByRole('button', { name: 'Selected properties', exact: true }).click();
  const panel = main.getByRole('group', { name: 'Map pickup', exact: true });
  const seconds = panel.getByRole('spinbutton', { name: 'Pickup respawn (seconds)', exact: true });
  if (before < 0 || before > 3600)
    await panel.getByRole('button', { name: 'Use default timing' }).click();
  await changeNumber(main, seconds, before < 0 || before > 3600 ? 0 : before, after);
  wanted.writeInt16LE(after, 14);
  const floating = panel.getByRole('checkbox', { name: 'Float above ground' });
  await floating.click();
  wanted[0] ^= 1;
  await expect(floating).toBeChecked({ checked: !!(wanted[0] & 1) });
  const replace = panel.getByRole('button', { name: 'Replace filter with all games' });
  if (await replace.count()) await replace.click();
  const choices = panel.getByRole('checkbox');
  await expect(choices).toHaveCount(6);
  for (let i = 1; i < 6; i++) if (!await choices.nth(i).isChecked()) await choices.nth(i).check();
  const race = panel.getByRole('checkbox', { name: 'Race', exact: true });
  await race.uncheck();
  await main.keyboard.press('Control+z');
  await expect(race).toBeChecked();
  await main.keyboard.press('Control+y');
  await expect(race).not.toBeChecked();
  [2, 1, 3, 4].forEach((mode, i) => wanted.writeUInt16LE(mode, 4 + 2 * i));
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  return { index, after, wanted };
}

// Rebuilding from loose tags can renumber the collection, so compare its path,
// gameplay fields and pose independently of the cache's generated addresses.
export async function verifyRebuiltPickup(path: string, sourcePath: string, edit: Awaited<ReturnType<typeof editMapPickup>>) {
  async function read(file: string) {
    const { tags, row, tag, u32, pointer, version } = await readCeScenario(file);
    expect(version).toBe(609);
    const { field, stride, limit } = blocks['netgame-equipment'];
    const at = row(field, stride, limit, edit.index);
    expect(u32(at + 80)).toBe(Buffer.from('itmc').readUInt32BE(0));
    const entry = tag(u32(at + 92), 'itmc');
    const start = pointer(entry + 16, 1);
    const end = tags.indexOf(0, start);
    if (end <= start || end - start > 1024) throw Error('Invalid CE pickup path');
    return {
      collection: tags.toString('utf8', start, end).replaceAll('\\', '/').toLowerCase(),
      pose: [64, 68, 72, 76].map(offset => tags.readFloatLE(at + offset)),
      settings: tags.subarray(at, at + 16),
    };
  }
  const original = await read(sourcePath);
  const compiled = await read(path);
  expect(compiled.collection).toBe(original.collection);
  compiled.pose.forEach((value, i) => expect(value).toBeCloseTo(original.pose[i], 5));
  expect(compiled.settings).toEqual(edit.wanted.subarray(0, 16));
  return { index: edit.index, collection: compiled.collection, seconds: compiled.settings.readInt16LE(14),
    floating: !!(compiled.settings[0] & 1), modes: [4, 6, 8, 10].map(at => compiled.settings.readUInt16LE(at)) };
}

export async function verifyCopiedPickup(path: string, edit: Awaited<ReturnType<typeof editMapPickup>>) {
  const { tags, row } = await readCeScenario(path);
  const { field, stride, limit } = blocks['netgame-equipment'];
  const at = row(field, stride, limit, edit.index);
  expect(tags.subarray(at, at + stride)).toEqual(edit.wanted);
  return { index: edit.index, seconds: edit.after, floating: !!(tags[at] & 1), excluded: 'Race' };
}

function vehicleRow(cache: Awaited<ReturnType<typeof readCeScenario>>, id: string) {
  const match = /^Vehicle-(0|[1-9]\d*)$/.exec(id);
  if (!match) throw Error('Unexpected CE vehicle placement ' + id);
  const { start, tags, row, tag, u32, pointer } = cache;
  const { field, stride, limit } = blocks.Vehicle;
  const at = row(field, stride, limit, Number(match[1]));
  const palette = row(field + 12, 48, 4096, tags.readUInt16LE(at));
  const entry = tag(u32(palette + 12), 'vehi');
  const pathStart = pointer(entry + 16, 1);
  const pathEnd = tags.indexOf(0, pathStart);
  if (pathEnd <= pathStart || pathEnd - pathStart > 1024) throw Error('Invalid CE vehicle tag path.');
  const nativePath = tags.toString('utf8', pathStart, pathEnd).replaceAll('\\', '/').toLowerCase();
  return { id, nativePath, offset: start + at + 90, mask: tags.readUInt16LE(at + 90),
    team: tags.readInt8(at + 88), placementFlags: tags.readUInt16LE(at + 4) };
}

/** Use the original import on both calls. The first saved change must still be visible on revision. */
export async function editVehicleModes(main: Page, opened: any, revision = false, placementId?: string) {
  const inspection: import('../../../src/types').MapInspection = opened.inspection;
  const normalize = (path: string) => path.replaceAll('\\', '/').toLowerCase();
  const scenario = inspection.tags.find(tag => tag.class === 'scnr' && !tag.external &&
    normalize(tag.path) === normalize(inspection.scenarioPath));
  if (!scenario) throw Error('No local CE scenario tag was found.');
  const rules = new Map(scenario.fields.filter(field => field.kind === 'u16').map(field => [field.key, field.value]));
  const ruleKey = (id: string) => 'vehicle-spawn-flags-' + id.slice('Vehicle-'.length);
  const source = await readCeScenario(opened.project.source.preservedPath);
  const vehicles = inspection.objects.filter(object => object.kind === 'Vehicle' && object.visible &&
    object.sourceOffset != null && object.rotationOffset != null && object.tagId != null &&
    !object.sourceModel && rules.has(ruleKey(object.id))).map(object => vehicleRow(source, object.id))
    .filter(row => (row.team === 0 || row.team === 1) && !(row.placementFlags & 1));
  const vehicle = placementId ? vehicles.find(row => row.id === placementId) :
    vehicles.find(row => row.nativePath === 'vehicles/warthog/warthog' && (row.mask & 1)) ??
    vehicles.find(row => row.nativePath === 'vehicles/warthog/warthog') ?? vehicles.find(row => row.mask & 1) ?? vehicles[0];
  if (!vehicle) throw Error('No original team vehicle with a usable CE spawn rule.');
  const { id, nativePath, team, mask: originalMask } = vehicle;
  const fieldKey = ruleKey(id);
  expect(rules.get(fieldKey)).toBe(originalMask);
  const before = revision ? originalMask ^ 1 : originalMask;
  const mask = originalMask ^ (revision ? 0x400 : 1);

  if (!revision) await chooseTool(main, 'Level editor');
  const shortcut = main.getByRole('button', { name: 'World Outliner', exact: true });
  await expect(shortcut).toBeAttached();
  if (await shortcut.getAttribute('aria-expanded') === 'false') await shortcut.click();
  const outliner = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  await outliner.getByLabel('Search scene objects').fill('Vehicle');
  const select = outliner.locator('.object-row[data-object-id="' + id + '"] button.object-name');
  await select.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  await outliner.getByRole('button', { name: 'Selected properties', exact: true }).click();
  const panel = main.getByRole('region', { name: 'Inspector panel', exact: true });
  const modes = panel.getByRole('group', { name: 'Vehicle game modes', exact: true });
  const checkbox = (name: string) => modes.getByRole('checkbox', { name, exact: true });
  const change = checkbox(revision ? 'King of the Hill allowed' : 'Slayer default');
  await revealPagedControl(change);
  await expect(change).toBeEnabled();
  async function checkModes(value: number) {
    for (const [bit, mode] of ['Slayer', 'Capture the Flag', 'King of the Hill', 'Oddball'].entries()) {
      await expect(checkbox(mode + ' default')).toBeChecked({ checked: !!(value & (1 << bit)) });
      await expect(checkbox(mode + ' allowed')).toBeChecked({ checked: !!(value & (0x100 << bit)) });
    }
  }
  await checkModes(before);
  await change.click();
  await change.blur();
  const changed = revision ? before ^ 0x400 : mask;
  await checkModes(changed);
  await main.keyboard.press('Control+z');
  await checkModes(before);
  await main.keyboard.press('Control+y');
  await checkModes(changed);
  if (revision) {
    // Keep the King change while restoring the original Slayer default for the second run.
    await checkbox('Slayer default').click();
    await checkModes(mask);
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  return { id, tagId: scenario.id, fieldKey, nativePath, team, originalMask, mask };
}

/** Read the entire little-endian spawn word, including bits outside the eight displayed controls. */
export async function verifyCompiledVehicleModes(path: string, expected: Awaited<ReturnType<typeof editVehicleModes>>) {
  const result = vehicleRow(await readCeScenario(path), expected.id);
  expect(result).toMatchObject({ nativePath: expected.nativePath, team: expected.team, mask: expected.mask });
  return result;
}
