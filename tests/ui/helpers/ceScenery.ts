import { expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { MapInspection, OpenProject } from '../../../src/types';
import { chooseTool, revealPagedControl } from './navigation.ts';

const wedge = { name: 'static_wedge.obj', triangles: 8, scale: [1, 1, 1] };
const pad = { name: 'landing_pad.obj', triangles: 12, scale: [2, 2, 1] };
const material = 'example_tutorial_metal_floor';
const shader = 'scenery/rocks/boulder_doublewide/shaders/boulder_doublewide';
const normalize = (path: string) => path.replaceAll('\\', '/').toLowerCase();
const display = (value: number) => Number(value.toPrecision(7)).toString();

async function savedScenery(main: Page, opened: OpenProject, assetSha256: string, platform: boolean, revision: boolean) {
  const projectId = opened.project.id;
  const { name, triangles, scale } = platform ? pad : wedge;
  const project = await main.evaluate(async id => {
    const opened: OpenProject = await (window as any).__TAURI_INTERNALS__.invoke('open_project', { id });
    return opened.project;
  }, projectId);
  const assets = project.assets.filter(a => a.sha256 === assetSha256);
  expect(assets).toHaveLength(1);
  const [asset] = assets;
  expect(asset).toMatchObject({ kind: 'obj', name, triangles, hasUvs: true, materials: [material] });
  expect(project.ceSceneryMaterials?.[asset.id]).toEqual({ [material]: shader });
  const placements = project.scene.filter(o => o.assetId === asset.id);
  expect(placements).toHaveLength(1);
  const [object] = placements;
  expect(object).toMatchObject({ kind: 'Workshop mesh', visible: true, rotation: [0, 0, 0], scale });
  if (platform) {
    expect(object.position).toEqual([66, -120, revision ? 5 : 4]);
    const starts = opened.inspection!.objects.filter(o => o.kind === 'Player spawn');
    expect(starts.length).toBeGreaterThan(1);
    const shifted = project.scene.filter(o => o.kind === 'Player spawn');
    expect(shifted).toHaveLength(starts.length);
    for (const start of starts) {
      const saved = shifted.find(o => o.id === start.id);
      if (!saved) throw Error('Missing player start ' + start.id);
      expect(saved.position.slice(0, 2)).toEqual(start.position.slice(0, 2));
      expect(saved.position[2]).toBeCloseTo(start.position[2] + 6, 4);
      expect(saved.rotation).toEqual(start.rotation);
    }
  }
  return { projectId, assetId: asset.id, objectId: object.id, assetSha256, material, shader, triangles, platform,
    position: object.position, scale: object.scale };
}

/** The caller owns the reviewed CE target, reopening the project and the two Play sessions. */
export async function editCeScenery(main: Page, opened: OpenProject, revision = false, platform = false) {
  const { name } = platform ? pad : wedge;
  const fixture = fileURLToPath(new URL('../../../crates/spark-core/tests/fixtures/' + name, import.meta.url));
  const assetSha256 = createHash('sha256').update(await readFile(fixture)).digest('hex');
  const shaders = opened.inspection?.tags.filter(tag => !tag.external && ['soso', 'senv'].includes(tag.class) &&
    normalize(tag.path).split('/').at(-1) === 'boulder_doublewide');
  if (shaders?.length !== 1 || normalize(shaders[0].path) !== shader || shaders[0].class !== 'soso') {
    throw Error('Expected the unique Blood Gulch boulder_doublewide model shader.');
  }
  const before = revision ? await savedScenery(main, opened, assetSha256, platform, false) : null;
  if (!revision) {
    await chooseTool(main, 'Level editor');
    const library = main.locator('.viewport-asset-library:visible');
    if (!await library.isVisible()) {
      const shelf = main.locator('.level-drawer-rail-bottom').getByRole('button', { name: 'Asset Library', exact: true });
      await expect(shelf).toBeAttached({ timeout: 15000 });
      if (await shelf.getAttribute('aria-expanded') === 'false') await shelf.click();
    }
    await expect(library.getByRole('button', { name: 'Import OBJ model', exact: true })).toBeEnabled({ timeout: 30000 });
    // Supply the OS file-drop payload at the same boundary as App.onDragDropEvent.
    // World must claim the hit and invoke the real native import through App.importAsset.
    const claimed = await main.locator('[data-testid="viewport"]:visible').evaluate((viewport, file) => {
      const rect = viewport.getBoundingClientRect();
      return !window.dispatchEvent(new CustomEvent('guilty-spark-asset-file-drop', {
        cancelable: true, detail: { paths: [file], x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
      }));
    }, fixture);
    expect(claimed, 'The Level Editor must accept the OBJ drop inside its viewport').toBe(true);
  }

  const shortcut = main.getByRole('button', { name: 'World Outliner', exact: true });
  await expect(shortcut).toBeAttached();
  if (await shortcut.getAttribute('aria-expanded') === 'false') await shortcut.click();
  const outliner = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  const search = outliner.getByLabel('Search scene objects');
  await search.fill(name);
  const row = outliner.locator('.object-row[data-asset-id]').filter({ hasText: name });
  await expect(row).toHaveCount(1, { timeout: 30000 });
  const properties = outliner.getByRole('button', { name: 'Selected properties', exact: true });
  if (platform && !revision) {
    await search.fill('Player spawn');
    await outliner.locator('summary[aria-label="Player spawns folder"]').click({ modifiers: ['Shift'] });
    await properties.click();
    const inspector = main.getByRole('region', { name: 'Inspector panel', exact: true });
    const offset = inspector.getByRole('spinbutton', { name: 'Offset Z', exact: true });
    await offset.fill('6');
    await offset.press('Enter');
    await inspector.getByRole('button', { name: 'Move selected objects', exact: true }).click();
    await expect(offset).toHaveValue('0');
    await search.fill(name);
  }
  const objectId = await row.getAttribute('data-object-id');
  const assetId = await row.getAttribute('data-asset-id');
  if (!objectId || !assetId) throw Error('Missing OBJ placement identity in the World Outliner.');
  if (before) expect(before).toMatchObject({ objectId, assetId });
  await row.locator('button.object-name').click();
  await properties.click();
  const details = main.locator('.world-inspector-selection');
  const group = details.getByRole('group', { name: 'CE scenery materials', exact: true });
  await expect(group).toHaveAttribute('data-asset-id', assetId);
  const choice = group.getByRole('combobox', { name: 'Halo shader for ' + material, exact: true });
  const field = (label: string) => details.getByRole('spinbutton', { name: label, exact: true });
  if (!before) {
    await revealPagedControl(choice);
    await expect(choice).toHaveValue('');
    await choice.selectOption(shader);
    await expect(choice).toHaveValue(shader);
    await choice.blur();
    await main.keyboard.press('Control+z');
    await expect(choice).toHaveValue('');
    await main.keyboard.press('Control+y');
    await expect(choice).toHaveValue(shader);
    if (platform) {
      for (const [label, value] of Object.entries({
        'Position X': 66, 'Position Y': -120, 'Position Z': 4, 'Scale X': 2, 'Scale Y': 2,
      })) {
        const input = field(label);
        await revealPagedControl(input);
        await input.fill(String(value));
        await input.press('Enter');
        await expect(input).toHaveValue(display(value));
      }
    }
  } else {
    await expect(choice).toHaveValue(shader);
    const input = field(platform ? 'Position Z' : 'Position X');
    const previous = before.position[platform ? 2 : 0];
    const next = platform ? 5 : Number((previous + 0.25).toFixed(4));
    await revealPagedControl(input);
    await expect(input).toHaveValue(display(previous));
    await input.fill(String(next));
    await input.press('Enter');
    await expect(input).not.toBeFocused();
    await main.keyboard.press('Control+z');
    await expect(input).toHaveValue(display(previous));
    await main.keyboard.press('Control+y');
    await expect(input).toHaveValue(display(next));
  }
  await expect(choice).toHaveValue(shader);
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const saved = await savedScenery(main, opened, assetSha256, platform, revision);
  expect(saved).toMatchObject({ objectId, assetId });
  if (before && !platform) {
    expect(saved.position[0] - before.position[0]).toBeCloseTo(0.25, 3);
    expect(saved.position.slice(1)).toEqual(before.position.slice(1));
  }
  return saved;
}

export function verifyCompiledScenery(inspection: MapInspection, expected: Awaited<ReturnType<typeof editCeScenery>>) {
  expect(inspection.header).toMatchObject({ version: 609, scenarioType: 1 });
  const prefix = 'scenery/spark_' + expected.projectId.replaceAll('-', '').slice(0, 12).toLowerCase() + '/';
  const generated = inspection.tags.filter(t => t.class === 'scen' && !t.external && normalize(t.path).startsWith(prefix));
  expect(generated).toHaveLength(1);
  const [scenery] = generated;
  const tag = normalize(scenery.path);
  expect(tag.slice(prefix.length)).toMatch(/^(mesh_[a-f0-9]{20})\/\1$/);
  for (const kind of ['mod2', 'coll']) {
    const target = inspection.tags.find(t => t.class === kind && !t.external && normalize(t.path) === tag);
    if (!target) throw Error('Missing compiled ' + kind + ' for ' + tag);
    expect(scenery.references.some(ref => ref.class === kind && ref.targetId === target.id)).toBe(true);
  }
  const rows = inspection.objects.filter(o => o.kind === 'Scenery' && o.tagId === scenery.id);
  expect(rows).toHaveLength(1);
  const [row] = rows;
  expect(row.rotation).toEqual([0, 0, 0]);
  expected.position.forEach((axis, i) => expect(Math.abs(row.position[i] - axis)).toBeLessThan(0.001));
  const surface = inspection.tags.find(t => t.class === 'soso' && !t.external && normalize(t.path) === expected.shader);
  if (!surface) throw Error('Missing compiled OBJ shader ' + expected.shader);
  // Preview decoding is capped. The harness checks the native model and collision receipt separately.
  const mesh = inspection.modelMeshes?.[scenery.id];
  if (mesh) {
    expect(mesh.indices).toHaveLength(expected.triangles * 3);
    expect(mesh.materialRanges?.filter(range => range.shaderTagId === surface.id)
      .reduce((total, range) => total + range.indexCount, 0)).toBe(expected.triangles * 3);
  }
  return { tag, tagId: scenery.id, row: row.id, position: row.position, shader: expected.shader,
    platform: expected.platform, triangles: expected.triangles,
    previewTriangles: mesh ? mesh.indices.length / 3 : null };
}
