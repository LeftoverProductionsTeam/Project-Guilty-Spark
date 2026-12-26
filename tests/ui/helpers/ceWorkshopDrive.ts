import { expect, type Locator, type Page } from '@playwright/test';
import type { OpenProject } from '../../../src/types';
import { configureArenaTarget } from './ceArena.ts';
import { chooseTool, createMultiplayerMap, openDrawer } from './navigation.ts';

export async function prepareWorkshopDrive(main: Page, reference: OpenProject): Promise<OpenProject> {
  const title = 'Workshop Warthog route';
  const shader = 'levels/test/bloodgulch/shaders/cap_metal';
  const sky = 'levels/test/bloodgulch/bloodgulch';
  const vehicle = 'vehicles/warthog/mp_warthog';
  await createMultiplayerMap(main, title, 'haloCustomEdition');
  await chooseTool(main, 'Level editor');
  const mode = main.getByRole('group', { name: 'Geometry authoring mode' });
  const panel = main.getByRole('region', { name: 'QuickForge build & playtest' });
  await mode.getByRole('button', { name: 'QuickForge', exact: true }).click();
  await expect(panel.locator('.forge-build-summary strong')).toHaveText(title);
  const id = await main.locator('.map-tab.active[data-map-tab-id]').getAttribute('data-map-tab-id');
  if (!id || id === reference.project.id) throw Error('Expected a separate document for the Workshop route.');
  const read = (): Promise<OpenProject> => main.evaluate(projectId =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id: projectId }), id);
  await configureArenaTarget(main, reference);

  await mode.getByRole('button', { name: 'BSP Workshop', exact: true }).click();
  await main.getByRole('button', { name: 'Two rooms + corridor + ramp', exact: true }).click();
  const workshop = main.getByLabel('Native BSP Workshop', { exact: true });
  const fields = workshop.locator('.bsp-source-fields');
  const idle = () => expect(fields).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
  const footer = workshop.locator('footer');
  await expect(footer).toContainText('4 editable volumes');
  await workshop.locator('.bsp-source-list').getByRole('button', { name: /Ramp$/ }).click();
  await workshop.getByRole('button', { name: 'Delete volume', exact: true }).click();
  await expect(footer).toContainText('3 editable volumes');
  await idle();
  async function expand(label: string) {
    const summary = fields.locator('summary').filter({ hasText: label });
    if (!await summary.evaluate(el => (el.parentElement as HTMLDetailsElement).open)) await summary.click();
  }
  async function number(scope: Locator, name: string, value: number) {
    const input = scope.getByRole('spinbutton', { name, exact: true });
    if (await input.inputValue() === String(value)) return;
    await input.fill(value.toFixed(4));
    await input.press('Enter');
    await expect(input).toHaveValue(String(value), { timeout: 15000 });
  }
  await expand('Doorway portal');
  for (const [i, x] of [8, 20].entries()) {
    await number(fields, 'Doorway X', x);
    await fields.getByRole('button', { name: 'Add exact doorway portal', exact: true }).click();
    await expect(footer).toContainText((i + 1) + ' authored portals');
    await idle();
  }
  await expand('Halo material paths & player starts');
  for (const [label, value] of [['Shader path surface', shader], ['Halo sky tag', sky]]) {
    const input = fields.getByLabel(label, { exact: true });
    await input.fill(value);
    await input.press('Tab');
    await idle();
    await expect(input).toHaveValue(value);
  }
  // Single local driver only. Distinct starts clear the .05 duplicate threshold
  // while keeping every randomized Slayer spawn at the driver's side.
  const starts = [[5.07, .55], [5.13, .55], [5.07, .61], [5.13, .61]];
  for (const [i, [x, y]] of starts.entries()) {
    const name = 'Player start ' + (i + 1);
    const group = fields.getByRole('group', { name, exact: true });
    await number(group, 'X', x);
    await idle();
    await number(group, 'Y', y);
    await idle();
    await number(fields, name + ' facing', 0);
    await idle();
  }
  await mode.getByRole('button', { name: 'Objects & gameplay', exact: true }).click();
  const shelf = main.getByRole('region', { name: 'Asset library panel', exact: true });
  if (!await shelf.isVisible()) await openDrawer(main, 'Asset Library');
  await shelf.getByLabel('Asset library map', { exact: true }).selectOption('kits');
  await shelf.getByLabel('Search loaded assets').fill(vehicle + '.vehicle');
  const hog = shelf.getByRole('button', { name: /mp_warthog\.vehicle.*Drag to place/i }).first();
  const canvas = main.locator('.forge-viewport canvas').first();
  await hog.dragTo(canvas, { timeout: 30000 });
  const inspector = main.locator('.forge-inspector');
  await expect(inspector.getByLabel('Selected object name', { exact: true })).toHaveValue('mp_warthog');
  await number(inspector, 'Position X', 5);
  await number(inspector, 'Position Y', 0);
  await number(inspector, 'Position Z', .5);
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const saved = (await read()).project;
  const doc = saved.quickForge!;
  expect(doc).toMatchObject({ runtimeId: 'haloCustomEdition', gameMode: 'slayer', skyPath: sky });
  expect(doc.materials.find(m => m.id === 'surface')?.shaderPath).toBe(shader);
  expect(doc.workshop!.brushes.map(b => b.id)).toEqual(['room-a', 'corridor', 'room-b']);
  for (const space of doc.workshop!.brushes) {
    expect(space).toMatchObject({ role: 'space', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
    expect(Math.min(...space.vertices.map(v => v[2]))).toBe(0);
  }
  expect(doc.workshop!.portals.map(p => p.points)).toEqual([8, 20].map(x =>
    [[x, -2, 0], [x, 2, 0], [x, 2, 3], [x, -2, 3]]));
  expect(doc.spawns).toMatchObject(starts.map(([x, y]) => ({ position: [x, y, .1], facing: 0 })));
  expect(doc.placements).toMatchObject([{ tagClass: 'vehi', tagPath: vehicle, position: [5, 0, .5], rotation: [0, 0, 0] }]);
  await main.reload();
  await chooseTool(main, 'Map library');
  await main.locator('.map-card[data-project-id="' + id + '"]').click();
  await chooseTool(main, 'Level editor');
  await expect(main.locator('.map-tab.active[data-map-tab-id]')).toHaveAttribute('data-map-tab-id', id);
  await expect(panel.locator('.forge-build-summary strong')).toHaveText(title);
  await expect(panel.locator('.forge-build-actions').getByRole('button', { name: 'Play', exact: true }))
    .toBeEnabled({ timeout: 30000 });
  const reopened = await read();
  expect(reopened.project.quickForge).toEqual(doc);
  expect(reopened.project.activeBuildTarget).toBe(saved.activeBuildTarget);
  return reopened;
}

/** Add a side route without changing the straight Warthog run or its starts. */
export async function extendWorkshopDrive(main: Page, id: string): Promise<OpenProject> {
  const read = (): Promise<OpenProject> => main.evaluate(projectId =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id: projectId }), id);
  const active = main.locator('.map-tab.active[data-map-tab-id]');
  await expect(active).toHaveAttribute('data-map-tab-id', id);
  const original = (await read()).project;
  const straight = original.quickForge!;
  expect(straight.workshop!.brushes.map(b => b.id)).toEqual(['room-a', 'corridor', 'room-b']);
  expect(straight.workshop!.portals).toHaveLength(2);
  const mode = main.getByRole('group', { name: 'Geometry authoring mode' });
  await mode.getByRole('button', { name: 'BSP Workshop', exact: true }).click();
  const workshop = main.getByLabel('Native BSP Workshop', { exact: true });
  const fields = workshop.locator('.bsp-source-fields');
  const footer = workshop.locator('footer');
  const roomB = workshop.locator('.bsp-source-list').getByRole('button', { name: /Room B$/ });
  const idle = () => expect(fields).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
  async function counts(volumes: number, portals: number) {
    await expect(footer).toContainText(volumes + ' editable volumes · ' + portals + ' authored portals', { timeout: 15000 });
    await idle();
  }
  await counts(3, 2);
  await roomB.click();
  await fields.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await counts(4, 2);
  const name = fields.getByLabel('Volume name', { exact: true });
  await expect(name).toHaveValue('Room B copy');
  await name.fill('Room C');
  await name.press('Enter');
  await expect(workshop.locator('.bsp-source-list').getByRole('button', { name: /Room C$/ })).toBeVisible();
  await idle();
  // Room C occupies [44,60] × [16,28]. Leave the east wall of Room B intact.
  const position = fields.getByRole('group', { name: 'Position', exact: true });
  for (const [axis, value] of [['X', '24'], ['Y', '22']]) {
    const input = position.getByRole('spinbutton', { name: axis, exact: true });
    await input.fill(value);
    await input.press('Enter');
    await idle();
    await expect(input).toHaveValue(value);
  }
  await roomB.click();
  await fields.getByLabel('BSP source face', { exact: true }).selectOption('face-4'); // +Y
  const join = fields.locator('.bsp-seam-tools');
  if (!await join.evaluate(el => (el as HTMLDetailsElement).open)) await join.locator('summary').click();
  await join.getByLabel('Join target volume').selectOption({ label: 'Room C' });
  await join.getByLabel('Join target face').selectOption('face-5'); // −X
  await join.getByLabel('Passage shape').selectOption('rectangle');
  await expect(join.getByLabel('Passage width')).toHaveValue('4');
  await expect(join.getByLabel('Passage height')).toHaveValue('3');
  await expect(join.getByLabel('Fit visibility portals at both ends')).toBeChecked();
  await expect(join.getByRole('status')).toContainText('90° bend · 32.00 units long');
  await join.getByRole('button', { name: 'Create connecting bend', exact: true }).click();
  await counts(6, 4);
  await main.keyboard.press('Control+z');
  await counts(4, 2);
  await main.keyboard.press('Control+y');
  await counts(6, 4);
  await expect(workshop).toHaveAttribute('data-source-valid', 'true', { timeout: 30000 });
  await mode.getByRole('button', { name: 'Objects & gameplay', exact: true }).click();
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const saved = (await read()).project.quickForge!;
  const { brushes, portals } = saved.workshop!;
  expect(brushes.slice(0, 3)).toEqual(straight.workshop!.brushes);
  expect(portals.slice(0, 2)).toEqual(straight.workshop!.portals);
  expect(saved.spawns).toEqual(straight.spawns);
  expect(saved.placements).toEqual(straight.placements);
  expect(brushes).toHaveLength(6);
  expect(portals).toHaveLength(4);
  const [room, first, last] = brushes.slice(3);
  expect(room).toMatchObject({ name: 'Room C', position: [24, 22, 0], vertices: brushes[2].vertices });
  expect(first.vertices.slice(4)).toEqual([[30, 20, 0], [26, 24, 0], [26, 24, 3], [30, 20, 3]]);
  expect(last.vertices.slice(0, 4)).toEqual(first.vertices.slice(4));
  for (const [i, leg] of [first, last].entries()) {
    const portal = portals[2 + i];
    expect(portal.fit).toMatchObject({ brushId: leg.id, faceId: i ? 'end' : 'base' });
    expect(portal.points).toHaveLength(4);
    for (const point of portal.points) expect(point[i ? 0 : 1]).toBeCloseTo(i ? 42.25 : 7.75);
  }
  await main.reload();
  await chooseTool(main, 'Map library');
  await main.locator('.map-card[data-project-id="' + id + '"]').click();
  await chooseTool(main, 'Level editor');
  await expect(active).toHaveAttribute('data-map-tab-id', id);
  const panel = main.getByRole('region', { name: 'QuickForge build & playtest' });
  await expect(panel.locator('.forge-build-summary strong')).toHaveText(original.title);
  await expect(panel.locator('.forge-build-actions').getByRole('button', { name: 'Play', exact: true }))
    .toBeEnabled({ timeout: 30000 });
  const reopened = await read();
  expect(reopened.project.quickForge).toEqual(saved);
  expect(reopened.project.activeBuildTarget).toBe(original.activeBuildTarget);
  return reopened;
}
