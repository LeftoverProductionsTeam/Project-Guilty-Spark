import { expect, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { OpenProject } from '../../../src/types';
import { revealPagedControl } from './navigation.ts';

/** Sidewinder and Blood Gulch are already open, with Blood Gulch active. */
export async function dragPairedModel(main: Page, targetId: string, donor: OpenProject, farAssetId: string) {
  const source = donor.project;
  expect(source.id).not.toBe(targetId);
  const far = source.assets.find(a => a.id === farAssetId);
  const pair = source.ceSceneryLods?.[farAssetId];
  const near = source.assets.find(a => a.id === pair?.nearAssetId);
  const bindings = source.ceSceneryMaterials?.[farAssetId];
  if (!far || !near || !pair || !bindings) throw Error('The donor needs both OBJ levels and its shared CE shader.');
  expect(far).toMatchObject({name:'transfer_far.obj', kind:'obj', triangles:12, sha256:pair.farSha256});
  expect(near).toMatchObject({kind:'obj', triangles:4352, sha256:pair.nearSha256, materials:far.materials});
  expect(pair.switchPixels).toBe(225);
  expect(far.materials).toHaveLength(1);
  const material = far.materials[0], shader = bindings[material];
  expect(shader).toBeTruthy();

  const library = main.locator('.viewport-asset-library:visible');
  if (!await library.isVisible()) {
    const shelf = main.locator('.level-drawer-rail-bottom').getByRole('button', {name:'Asset Library', exact:true});
    await expect(shelf).toBeAttached({timeout:15000});
    if (await shelf.getAttribute('aria-expanded') === 'false') await shelf.click();
  }
  await library.getByLabel('Asset library map', {exact:true}).selectOption(source.id);
  await library.getByLabel('Asset library type', {exact:true}).selectOption('models');
  const search = library.getByLabel('Search loaded assets');
  await search.fill(far.name);
  await search.blur();
  const add = library.getByRole('button', {name:'Add '+far.name+' at view', exact:true});
  await expect(add).toBeEnabled({timeout:30000});
  await expect(add).toHaveAttribute('aria-description','Paired model · Near model '+near.name+' · Switch size 225 pixels');
  const picture = add.locator('..').locator('.asset-preview-drag');
  await revealPagedControl(picture);
  await expect(library.getByLabel('Asset library map', {exact:true})).toHaveValue(source.id);
  const from = await picture.boundingBox();
  const view = await main.getByTestId('viewport').boundingBox();
  if (!from || !view) throw Error('The donor preview and target viewport must both be visible.');
  await main.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await main.mouse.down();
  try {
    await main.mouse.move(view.x + view.width / 2, view.y + view.height / 2, {steps:12});
  } finally {
    await main.mouse.up();
  }

  const shortcut = main.getByRole('button', {name:'World Outliner', exact:true});
  if (await shortcut.getAttribute('aria-expanded') === 'false') await shortcut.click();
  const outliner = main.getByRole('complementary', {name:'World Outliner', exact:true});
  const filter = outliner.getByLabel('Search scene objects');
  await filter.fill(far.name);
  await filter.blur();
  const row = outliner.locator('.object-row[data-asset-id]').filter({hasText:far.name});
  await expect(row).toHaveCount(1,{timeout:45000});
  const objectId = await row.getAttribute('data-object-id');
  if (!objectId) throw Error('Missing transferred placement identity.');
  await row.locator('button.object-name').click();
  await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();

  const details = main.locator('.world-inspector-selection');
  const group = details.getByRole('group', {name:'CE scenery materials', exact:true});
  const model = group.getByRole('combobox', {name:'Near model', exact:true});
  const pixels = group.getByRole('spinbutton', {name:'Switch size (pixels)', exact:true});
  const choice = group.getByRole('combobox', {name:'Halo shader for '+material, exact:true});
  await expect(pixels).toHaveValue(String(pair.switchPixels), {timeout:60000});
  const assetId = await group.getAttribute('data-asset-id');
  const nearAssetId = await model.inputValue();
  if (!assetId || !nearAssetId) throw Error('The transferred placement has no detail pair.');
  expect(new Set([far.id, near.id, assetId, nearAssetId]).size).toBe(4);
  const detail = {...pair, nearAssetId};
  await expect(choice).toHaveValue(shader);

  await expect(row).toHaveAttribute('data-asset-id',assetId);
  // Read back the persisted target only. No project fields are written through IPC.
  async function save() {
    await main.keyboard.press('Control+s');
    await expect(main.locator('.runtime-dock-save')).toHaveText('Saved',{timeout:30000});
    return main.evaluate(async id => {
      const opened: OpenProject = await (window as any).__TAURI_INTERNALS__.invoke('open_project',{id});
      return opened.project;
    },targetId);
  }
  const first = await save();
  expect(first.ceSceneryLods?.[assetId]).toEqual(detail);
  expect(first.ceSceneryMaterials?.[assetId]).toEqual(bindings);
  expect(first.scene.filter(o => o.assetId === assetId).map(o => o.id)).toEqual([objectId]);
  await main.keyboard.press('Control+z');
  await expect(row).toHaveCount(0);
  const undone = await save();
  expect(undone.scene.some(o => o.id === objectId || o.assetId === assetId)).toBe(false);
  expect(undone.ceSceneryLods?.[assetId]).toBeUndefined();
  expect(undone.ceSceneryMaterials?.[assetId]).toBeUndefined();
  for (const id of [assetId,nearAssetId]) expect(undone.assets.some(a => a.id === id)).toBe(true);
  await main.keyboard.press('Control+y');
  await expect(row).toHaveAttribute('data-object-id',objectId);
  await expect(row).toHaveAttribute('data-asset-id',assetId);
  await row.locator('button.object-name').click();
  await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
  await expect(model).toHaveValue(nearAssetId);
  await expect(pixels).toHaveValue(String(detail.switchPixels));
  await expect(choice).toHaveValue(shader);
  for (const [label,value] of Object.entries({
    'Position X':66,'Position Y':-120,'Position Z':4,'Scale X':2,'Scale Y':2,
  })) {
    const input = details.getByRole('spinbutton',{name:label,exact:true});
    await revealPagedControl(input);
    await input.fill(String(value));
    await input.press('Enter');
    await expect(input).toHaveValue(String(value));
  }
  const saved = await save();
  expect(saved.id).toBe(targetId);
  expect(saved.ceSceneryLods?.[assetId]).toEqual(detail);
  expect(saved.ceSceneryMaterials?.[assetId]).toEqual(bindings);
  for (const [id,original] of [[assetId,far],[nearAssetId,near]] as const) {
    const copies = saved.assets.filter(a => a.id === id);
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({kind:'obj',sha256:original.sha256,triangles:original.triangles,materials:original.materials});
    expect(createHash('sha256').update(await readFile(copies[0].path)).digest('hex')).toBe(original.sha256);
  }
  const placed = saved.scene.filter(o => o.assetId === assetId || o.assetId === nearAssetId);
  expect(placed).toHaveLength(1);
  expect(placed[0]).toMatchObject({id:objectId,assetId,kind:'Workshop mesh',visible:true,
    position:[66,-120,4],rotation:[0,0,0],scale:[2,2,1]});
  return {objectId, position:placed[0].position, scale:placed[0].scale, assetId, nearAssetId, detail, shader};
}
