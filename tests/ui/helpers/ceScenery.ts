import { expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { MapInspection, OpenProject } from '../../../src/types';
import { chooseTool, revealPagedControl } from './navigation.ts';

const fixture = fileURLToPath(new URL('../../../crates/spark-core/tests/fixtures/static_wedge.obj', import.meta.url));
const material = 'example_tutorial_metal_floor';
const shader = 'scenery/rocks/boulder_doublewide/shaders/boulder_doublewide';
const normalize = (path: string) => path.replaceAll('\\', '/').toLowerCase();
const display = (value: number) => Number(value.toPrecision(7)).toString();

async function savedWedge(main: Page, projectId: string, assetSha256: string) {
  const project = await main.evaluate(async id => {
    const opened: OpenProject = await (window as any).__TAURI_INTERNALS__.invoke('open_project', { id });
    return opened.project;
  }, projectId);
  const assets = project.assets.filter(a => a.sha256 === assetSha256);
  expect(assets).toHaveLength(1);
  const [asset] = assets;
  expect(asset).toMatchObject({ kind: 'obj', name: 'static_wedge.obj', triangles: 8, hasUvs: true, materials: [material] });
  expect(project.ceSceneryMaterials?.[asset.id]).toEqual({ [material]: shader });
  const placements = project.scene.filter(o => o.assetId === asset.id);
  expect(placements).toHaveLength(1);
  const [object] = placements;
  expect(object).toMatchObject({ kind: 'Workshop mesh', visible: true, rotation: [0, 0, 0], scale: [1, 1, 1] });
  return { projectId, assetId: asset.id, objectId: object.id, assetSha256, material, shader,
    position: object.position, scale: object.scale };
}

/** The caller owns the reviewed CE target, reopening the project and the two Play sessions. */
export async function editCeScenery(main: Page, opened: OpenProject, revision = false) {
  const projectId = opened.project.id;
  const assetSha256 = createHash('sha256').update(await readFile(fixture)).digest('hex');
  const shaders = opened.inspection?.tags.filter(tag => !tag.external && ['soso', 'senv'].includes(tag.class) &&
    normalize(tag.path).split('/').at(-1) === 'boulder_doublewide');
  if (shaders?.length !== 1 || normalize(shaders[0].path) !== shader || shaders[0].class !== 'soso') {
    throw Error('Expected the unique Blood Gulch boulder_doublewide model shader.');
  }
  const before = revision ? await savedWedge(main, projectId, assetSha256) : null;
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
  await outliner.getByLabel('Search scene objects').fill('static_wedge.obj');
  const row = outliner.locator('.object-row[data-asset-id]').filter({ hasText: 'static_wedge.obj' });
  await expect(row).toHaveCount(1, { timeout: 30000 });
  const objectId = await row.getAttribute('data-object-id');
  const assetId = await row.getAttribute('data-asset-id');
  if (!objectId || !assetId) throw Error('Missing OBJ placement identity in the World Outliner.');
  if (before) expect(before).toMatchObject({ objectId, assetId });
  await row.locator('button.object-name').click();
  await outliner.getByRole('button', { name: 'Selected properties', exact: true }).click();
  const details = main.locator('.world-inspector-selection');
  const group = details.getByRole('group', { name: 'CE scenery materials', exact: true });
  await expect(group).toHaveAttribute('data-asset-id', assetId);
  const choice = group.getByRole('combobox', { name: 'Halo shader for ' + material, exact: true });
  const x = details.getByRole('spinbutton', { name: 'Position X', exact: true });
  if (!before) {
    await revealPagedControl(choice);
    await expect(choice).toHaveValue('');
    await choice.selectOption(shader);
    await expect(choice).toHaveValue(shader);
    await choice.blur();
    await main.keyboard.press('Control+z');
    await expect(choice).toHaveValue('');
    await main.keyboard.press('Control+y');
  } else {
    await expect(choice).toHaveValue(shader);
    await revealPagedControl(x);
    await expect(x).toHaveValue(display(before.position[0]));
    const next = Number((before.position[0] + 0.25).toFixed(4));
    await x.fill(String(next));
    await x.press('Enter');
    await expect(x).not.toBeFocused();
    await main.keyboard.press('Control+z');
    await expect(x).toHaveValue(display(before.position[0]));
    await main.keyboard.press('Control+y');
    await expect(x).toHaveValue(display(next));
  }
  await expect(choice).toHaveValue(shader);
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const saved = await savedWedge(main, projectId, assetSha256);
  expect(saved).toMatchObject({ objectId, assetId });
  if (before) {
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
    expect(mesh.indices).toHaveLength(24);
    expect(mesh.materialRanges?.filter(range => range.shaderTagId === surface.id)
      .reduce((total, range) => total + range.indexCount, 0)).toBe(24);
  }
  return { tag, tagId: scenery.id, row: row.id, position: row.position, shader: expected.shader,
    previewTriangles: mesh ? mesh.indices.length / 3 : null };
}
