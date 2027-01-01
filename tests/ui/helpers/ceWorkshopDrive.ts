import { expect, type Locator, type Page } from '@playwright/test';
import type { OpenProject } from '../../../src/types';
import { configureArenaTarget } from './ceArena.ts';
import { chooseTool, createMultiplayerMap, openDrawer } from './navigation.ts';

export async function prepareWorkshopDrive(main: Page, reference: OpenProject, usePendingKit = false, grouped = false, retryGroup = false): Promise<OpenProject> {
  const title = 'Workshop Warthog route';
  const shader = 'levels/test/bloodgulch/shaders/cap_metal';
  const sky = 'levels/test/bloodgulch/bloodgulch';
  const vehicle = grouped ? 'vehicles/ghost/ghost_mp' : 'vehicles/warthog/mp_warthog';
  const model = grouped ? 'ghost_mp' : 'mp_warthog';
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
  // while leaving a step on foot between the spawn and the driver's side.
  const starts = [[5.07, 2.2], [5.13, 2.2], [5.07, 2.26], [5.13, 2.26]];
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
  async function openKit() {
    if (!await shelf.isVisible()) await openDrawer(main, 'Asset Library');
    await shelf.getByLabel('Asset library map', { exact: true }).selectOption('kits');
  }
  if (usePendingKit) {
    await openKit();
    const files = shelf.getByRole('region', { name: 'Editing kit files' });
    const save = files.getByRole('button', { name: 'Save & load', exact: true });
    await expect(save).toBeEnabled({ timeout: 10000 });
    await save.click();
    await expect(files.getByRole('button', { name: /Save & load|Saving…/ })).toHaveCount(0, { timeout: 30000 });
  } else await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const configured = (await read()).project;
  const folder = configured.buildTargets?.find(t => t.id === configured.activeBuildTarget)?.tagsDirectory;
  if (!folder || folder !== reference.project.buildTargets?.find(t => t.id === reference.project.activeBuildTarget)?.tagsDirectory)
    throw Error('The route did not retain its reviewed Custom Edition source folder.');
  if (!usePendingKit) await openKit();
  await expect(shelf.getByTitle(folder, { exact: true })).toBeVisible({ timeout: 20000 });
  const filter = shelf.getByRole('button', { name: 'Build folder only', exact: true });
  if (await filter.isVisible() && await filter.getAttribute('aria-pressed') === 'false') await filter.click();
  await shelf.getByLabel('Search loaded assets').fill(vehicle + '.vehicle');
  const hog = shelf.getByRole('button', { name: grouped ? /ghost_mp\.vehicle.*Drag to place/i : /mp_warthog\.vehicle.*Drag to place/i }).first();
  const canvas = main.locator('.forge-viewport canvas').first();
  await expect(hog).toBeVisible({ timeout: 10000 }).catch(async error => {
    throw Error(String(error) + ' Shelf: ' + (await shelf.innerText()).slice(-550));
  });
  await hog.dragTo(canvas, { timeout: 15000 });
  const inspector = main.locator('.forge-inspector');
  if (!await inspector.isVisible()) await openDrawer(main, 'Inspector');
  const properties = inspector.getByRole('button', { name: 'Properties', exact: true });
  if (await properties.isVisible()) await properties.click();
  await expect(inspector.locator('.forge-tag-reference')).toContainText(model);
  const label = inspector.getByLabel('Selected object name', { exact: true });
  await expect(label).toHaveValue(model);
  await number(inspector, 'Position X', 5);
  await number(inspector, 'Position Y', 0);
  await number(inspector, 'Position Z', .5);
  if (grouped) {
    const flag = (name: string) => inspector.getByRole('checkbox', { name, exact: true });
    await label.fill('Driver');
    await label.press('Tab');
    await flag('Oddball default').uncheck({ timeout: 6000 });
    await hog.dragTo(canvas, { timeout: 12000 });
    await expect(label).toHaveValue(model);
    await label.fill('Reserve');
    await label.press('Tab');
    await number(inspector, 'Position X', -3);
    await number(inspector, 'Position Y', 3);
    await number(inspector, 'Position Z', .5);
    await number(inspector, 'Rotation Z', 90);
    await flag('Slayer default').uncheck();
    await flag('Slayer allowed').uncheck();
    await main.keyboard.press('Control+s');
    await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
    const initial = (await read()).project;
    expect(initial.quickForge!.placements).toMatchObject([
      { name: 'Driver', tagPath: vehicle, vehicleSpawnFlags: 0xf07, position: [5, 0, .5] },
      { name: 'Reserve', tagPath: vehicle, vehicleSpawnFlags: 0xe0e, position: [-3, 3, .5] },
    ]);
    const previous = initial.nativeAssetImports ?? [];
    console.log('Existing vehicle fixture imports', previous.map(b => [b.tagClass, b.tagPath]));
    const sourceProjectId = reference.project.id;
    if (!reference.inspection) throw Error('Expected the original Blood Gulch inspection.');
    const sourceSha256 = reference.inspection.sha256;
    const tag = reference.inspection.tags.find(t => t.class === 'vehi' &&
      t.path.replaceAll('\\', '/').toLowerCase() === 'vehicles/warthog/mp_warthog');
    if (!tag) throw Error('The donor has no MP Warthog.');
    await inspector.getByRole('button', { name: 'Select matching objects', exact: true }).click();
    await shelf.getByLabel('Asset library map', { exact: true }).selectOption(sourceProjectId, { timeout: 10000 });
    await shelf.getByLabel('Asset library type', { exact: true }).selectOption('vehi');
    await shelf.getByLabel('Search loaded assets').fill('mp_warthog');
    const snapshot = () => main.evaluate(async projectId => {
      const h = (await (window as any).__TAURI_INTERNALS__.invoke('read_workspace_history', { projectId })).history;
      const p = h.snapshots.find((s: { key: string }) => s.key === h.head.current).project;
      return { head: h.head, data: { items: p.quickForge.placements, bindings: p.nativeAssetImports ?? [] } };
    }, id);
    const current = async () => (await snapshot()).data;
    const summary = panel.locator('.forge-build-summary');
    if (retryGroup && await summary.getAttribute('aria-expanded') === 'false') await summary.click();
    const before = retryGroup ? await snapshot() : undefined;
    await shelf.getByRole('button', { name: /^Replace 2 selected objects with mp[ _]warthog$/i }).click({ timeout: 10000 });
    if (before) {
      await panel.getByRole('button', { name: /^Cancel (build|import)$/i }).click({ timeout: 15000 });
      const retry = shelf.getByRole('button', { name: /^Retry placing mp[ _]warthog$/i });
      const failure = shelf.locator('.asset-placement-unavailable').filter({ hasText: /mp[ _]warthog/i });
      await expect(failure).toContainText(/cancel/i, { timeout: 30000 });
      expect(await snapshot()).toEqual(before);
      await expect(main.locator('.runtime-dock-save')).toHaveText('Saved');
      console.log('Cancelled grouped import without changing history, vehicles or bindings', await failure.innerText());
      await retry.click();
      await expect(retry).toHaveCount(0, { timeout: 90000 });
      if (await summary.getAttribute('aria-expanded') === 'true') await summary.click();
    }
    try {
      await expect.poll(async () => {
        const result = await current();
        if (await shelf.getByRole('button', { name: /Retry placing/ }).count()) return 'failed';
        return result.items.filter((p: { tagId: number }) => p.tagId === tag.id).length;
      }, { timeout: 90000 }).toBe(2);
    } catch (error) {
      console.log('Vehicle replacement status', await main.locator('[role=alert],.toast,.gs-toast').allTextContents(),
        (await shelf.innerText()).slice(-550));
      throw error;
    }
    const after = await current();
    expect(after.bindings.slice(0, previous.length)).toEqual(previous);
    expect(after.bindings).toHaveLength(previous.length + 1);
    const binding = after.bindings.at(-1);
    expect(binding).toMatchObject({ tagClass: 'vehi', tagId: tag.id, sourceProjectId, sourceSha256 });
    expect(binding.fileCount).toBeGreaterThan(1);
    expect(binding.nativePath).toMatch(/^gs_assets_[0-9a-f]{32}\/vehicles\/warthog\/mp_warthog$/);
    expect(after.items).toEqual(initial.quickForge!.placements.map(p => ({
      ...p, tagId: tag.id, sourceProjectId, sourceSha256, tagPath: after.items[0].tagPath,
    })));
    expect(after.items[0].tagPath.replaceAll('\\', '/')).toBe('vehicles/warthog/mp_warthog');
    await main.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await main.keyboard.press('Control+z');
    await expect.poll(current).toEqual({ items: initial.quickForge!.placements, bindings: previous });
    await main.keyboard.press('Control+y');
    await expect.poll(current).toEqual(after);
    console.log('Replaced both Ghosts with one Warthog import', JSON.stringify(binding));
  }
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
  if (grouped) {
    expect(doc.placements.map(p => p.vehicleSpawnFlags)).toEqual([0xf07, 0xe0e]);
    expect(saved.nativeAssetImports?.filter(b => b.tagClass === 'vehi' && b.sourceProjectId === reference.project.id)).toHaveLength(1);
  } else expect(doc.placements).toMatchObject([{ tagClass: 'vehi', tagPath: vehicle, position: [5, 0, .5], rotation: [0, 0, 0] }]);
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
  if (grouped) expect(reopened.project.nativeAssetImports).toEqual(saved.nativeAssetImports);
  expect(reopened.project.activeBuildTarget).toBe(saved.activeBuildTarget);
  return reopened;
}

/** The optional branch starts the drive in Room B, facing the arched passage. */
export async function extendWorkshopDrive(main: Page, id: string, route: 'straight' | 'branch' | 'rise' = 'straight'): Promise<OpenProject> {
  const rise = route === 'rise';
  const branch = rise || route === 'branch';
  const starts = [[25.8, .07], [25.8, .13], [25.74, .07], [25.74, .13]];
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
  for (const [axis, value] of [['X', '24'], ['Y', '22'], ...(rise ? [['Z','1']] : [])]) {
    const input = position.getByRole('spinbutton', { name: axis, exact: true });
    await input.fill(value);
    await input.press('Enter');
    await idle();
    await expect(input).toHaveValue(value);
  }
  await roomB.click();
  await fields.getByLabel('BSP source face', { exact: true }).selectOption('face-4'); // +Y
  const join = fields.locator('.bsp-seam-tools');
  if (!await join.evaluate(el => (el as HTMLDetailsElement).open)) await join.locator(':scope > summary').click();
  await join.getByLabel('Join target volume').selectOption({ label: 'Room C' });
  await join.getByLabel('Join target face').selectOption('face-5'); // −X
  await join.getByLabel('Passage shape').selectOption(branch ? 'arch' : 'rectangle');
  if (branch) {
    if(rise)await join.getByLabel('Slope to the other floor').check();
    await join.getByLabel('Passage height').fill('4');
    const widen = join.getByRole('button', { name: 'Widen to fit' });
    const headroom = join.getByLabel('Headroom', { exact: true });
    await expect(join.getByRole('img', { name: 'Passage cross-section' })).toBeVisible();
    await join.getByLabel('Clear width', { exact: true }).fill('10');
    await headroom.fill('4');
    await expect(widen).toBeDisabled();
    await headroom.fill('1.5');
    await expect(widen).toBeEnabled();
    await widen.click();
    await expect(join).toContainText('Usable width 10.00 at 1.5 units');
    await expect(widen).toBeDisabled();
  }
  await expect(join.getByLabel('Passage width')).toHaveValue(branch ? '10' : '4');
  await expect(join.getByLabel('Passage height')).toHaveValue(branch ? '4' : '3');
  await expect(join.getByLabel('Fit visibility portals at both ends')).toBeChecked();
  await expect(join.getByRole('status').filter({ hasText: '90° bend · 32.00 units long' })).toBeVisible();
  await join.getByRole('button', { name: 'Create connecting bend', exact: true }).click();
  await counts(rise?8:6, 4);
  await main.keyboard.press('Control+z');
  await counts(4, 2);
  await main.keyboard.press('Control+y');
  await counts(rise?8:6, 4);
  await expect(workshop).toHaveAttribute('data-source-valid', 'true', { timeout: 30000 });
  async function setNumber(scope: Locator, label: string, value: number) {
    const control = scope.getByRole('spinbutton', { name: label, exact: true });
    // Wait for the committed value to replace the padded draft.
    await control.fill(value.toFixed(4));
    await control.press('Enter');
    await expect(control).toHaveValue(String(value));
  }
  if (branch) {
    const summary = fields.locator('summary').filter({ hasText: 'Halo material paths & player starts' });
    if (!await summary.evaluate(el => (el.parentElement as HTMLDetailsElement).open)) await summary.click();
    for (const [i, [x, y]] of starts.entries()) {
      const label = 'Player start ' + (i + 1);
      const group = fields.getByRole('group', { name: label, exact: true });
      await setNumber(group, 'X', x);
      await idle();
      await setNumber(group, 'Y', y);
      await idle();
      await setNumber(fields, label + ' facing', 90);
      await idle();
    }
    await expect(workshop).toHaveAttribute('data-source-valid', 'true', { timeout: 30000 });
  }
  await mode.getByRole('button', { name: 'Objects & gameplay', exact: true }).click();
  if (branch) {
    const tree = main.getByRole('complementary', { name: 'World Outliner', exact: true });
    if (!await tree.isVisible()) await openDrawer(main, 'Build tools');
    const search = tree.getByLabel('Search scene objects');
    await search.fill('mp_warthog');
    await tree.locator('.forge-tree-select[title="mp_warthog"]').click();
    await search.clear();
    await tree.getByRole('button', { name: 'Selected properties', exact: true }).click();
    const inspector = main.locator('.forge-inspector');
    await expect(inspector.getByLabel('Selected object name', { exact: true })).toHaveValue('mp_warthog');
    await setNumber(inspector, 'Position X', 28);
    await expect(inspector.getByLabel('Position Y', { exact: true })).toHaveValue('0');
    await expect(inspector.getByLabel('Position Z', { exact: true })).toHaveValue('0.5');
    await setNumber(inspector, 'Rotation Z', 90);
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const saved = (await read()).project.quickForge!;
  const { brushes, portals } = saved.workshop!;
  expect(brushes.slice(0, 3)).toEqual(straight.workshop!.brushes);
  expect(portals.slice(0, 2)).toEqual(straight.workshop!.portals);
  if (branch) {
    const north = expect.closeTo(Math.PI / 2, 6);
    expect(saved.spawns).toMatchObject(starts.map(([x, y]) => ({ position: [x, y, .1], facing: north })));
    expect(saved.placements).toMatchObject([{
      id: straight.placements[0].id, tagPath: 'vehicles/warthog/mp_warthog', position: [28, 0, .5], rotation: [0, 0, north],
    }]);
  } else {
    expect(saved.spawns).toEqual(straight.spawns);
    expect(saved.placements).toEqual(straight.placements);
  }
  expect(brushes).toHaveLength(rise?8:6);
  expect(portals).toHaveLength(4);
  const [room, first] = brushes.slice(3);
  const last=brushes[brushes.length-1];
  expect(room).toMatchObject({ name: 'Room C', position: [24, 22, rise?1:0], vertices: brushes[2].vertices });
  const ring = branch ? 11 : 4;
  if (branch) {
    expect(first.vertices).toHaveLength(22);
    expect(last.vertices).toHaveLength(22);
    const corner=rise?brushes[5]:first;
    const z = rise ? 0.5 : 0;
    expect(corner.vertices.slice(11, 13)).toEqual([[33, 17, z], [23, 27, z]]);
    expect(corner.vertices[17]).toEqual([28, 22, z+4]);
  } else {
    expect(first.vertices.slice(4)).toEqual([[30, 20, 0], [26, 24, 0], [26, 24, 3], [30, 20, 3]]);
  }
  for(let i=5;i<brushes.length;i++)
    expect(brushes[i].vertices.slice(0, ring)).toEqual(brushes[i-1].vertices.slice(ring));
  // Each portal sits one eighth of the short side beyond the room wall.
  const inset = rise ? 10.875 / 8 : branch ? 11 / 8 : 14 / 8;
  for (const [i, leg] of [first, last].entries()) {
    const portal = portals[2 + i];
    expect(portal.fit).toMatchObject({ brushId: leg.id, faceId: i ? 'end' : 'base' });
    expect(portal.points).toHaveLength(ring);
    for (const point of portal.points) expect(point[i ? 0 : 1]).toBeCloseTo(i ? 44 - inset : 6 + inset, 5);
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

/** Exercise capture from the actual structure job on our disposable map.
 * Two boxes are separate in world units. Their facing edges coincide after
 * Tool's JMS centimetre conversion, producing a four-face vertical edge. */
export async function workshopStructureErrors(main: Page, id: string, previousJob: string | null) {
  const mode = main.getByRole('group', { name: 'Geometry authoring mode' });
  const workshop = main.getByLabel('Native BSP Workshop', { exact: true });
  const fields = workshop.locator('.bsp-source-fields');
  if (!await workshop.isVisible()) await mode.getByRole('button', { name: 'BSP Workshop', exact: true }).click();
  const idle = () => expect(fields).toHaveAttribute('aria-busy', 'false', { timeout: 15000 });
  const shapes = workshop.locator('.bsp-shape-toolbar details').first();
  const position = fields.getByRole('group', { name: 'Position', exact: true });
  async function move(axis: string, value: number) {
    const control = position.getByRole('spinbutton', { name: axis, exact: true });
    await control.fill(String(value));
    await control.press('Enter');
    await idle();
    await expect(control).toHaveValue(String(Number(value.toPrecision(7))));
  }
  for (const [i, x] of [27.000004, 29.000006].entries()) {
    if (await shapes.getAttribute('open') === null) await shapes.locator('summary').click();
    await shapes.getByRole('button', { name: 'Place BSP box', exact: true }).click();
    await expect(workshop.locator('footer')).toContainText(((previousJob === null ? 4 : 7) + i) + ' editable volumes');
    await idle();
    await move('X', x);
    await move('Y', i ? 1 : -1);
    await move('Z', 2);
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const read = (): Promise<OpenProject> => main.evaluate(projectId =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id: projectId }), id);
  const doc = (await read()).project.quickForge!;
  const pair = doc.workshop!.brushes.slice(-2);
  expect(pair.map(b => b.position)).toEqual([[27.000004, -1, 2], [29.000006, 1, 2]]);
  const edge = (x: number) => Math.fround(100 * Math.fround(x));
  expect(edge(pair[0].position[0] + 1)).toEqual(edge(pair[1].position[0] - 1));
  await expect(workshop).toHaveAttribute('data-source-valid', 'true', { timeout: 15000 });
  if (previousJob === null) {
    const warning = workshop.locator('.bsp-diagnostics [title="WORKSHOP_JMS_PRECISION"]');
    await expect(warning).toBeVisible({ timeout: 15000 });
    const volumes = pair.map(b => b.name);
    for (const name of volumes) {
      await warning.getByRole('button', { name: 'Inspect ' + name, exact: true }).click();
      await expect(fields.getByLabel('Volume name', { exact: true })).toHaveValue(name);
    }
    await move('X', 30);
    await expect(warning).toHaveCount(0);
    await expect(workshop).toHaveAttribute('data-source-valid', 'true', { timeout: 15000 });
    await main.keyboard.press('Control+s');
    await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
    const corrected = (await read()).project.quickForge!;
    expect(corrected.workshop!.brushes.at(-1)?.position).toEqual([30, 1, 2]);
    expect(corrected.placements).toEqual(doc.placements);
    return { volumes, cleared: true, kit: corrected.placements[0]?.tagPath };
  }
  const panel = main.getByRole('region', { name: 'QuickForge build & playtest' });
  await panel.getByRole('button', { name: 'Build map', exact: true }).click({ timeout: 10000 });
  let result: any;
  await expect.poll(async () => {
    result = await main.evaluate(projectId =>
      (window as any).__TAURI_INTERNALS__.invoke('quickforge_build_report', { projectId }), id);
    return result?.jobId !== previousJob && result?.status;
  }, { timeout: 145000, intervals: [1000, 2000] }).toMatch(/^(failed|validated|blocked)$/);
  expect(result.status, JSON.stringify(result.blockers)).toBe('failed');
  expect(result.projectId).toBe(id);
  expect(result.sources?.jmsSha256).toMatch(/^[0-9a-f]{64}$/);
  expect(result.structureWrl, JSON.stringify(result.blockers)).toMatch(/#VRML/);
  const { parseHaloWrl } = await import('../../../src/haloWrl.ts');
  const overlay = parseHaloWrl(result.structureWrl);
  expect(overlay.segments.length + overlay.faces.length).toBeGreaterThan(0);
  const summary = panel.locator('.forge-build-summary');
  if (await summary.getAttribute('aria-expanded') === 'true') await summary.click();
  const show = panel.getByRole('button', { name: 'Show last build errors in viewport', exact: true });
  await expect(show).toHaveCount(1);
  await expect(show).toBeEnabled();
  await show.click();
  if (await summary.getAttribute('aria-expanded') === 'false') await summary.click();
  await expect(panel.getByText('These errors came from the build for the current geometry.')).toBeVisible();
  await expect(show).toHaveCount(1);
  await move('X', 30);
  await expect(show).toBeDisabled();
  await expect(panel.getByText(/This overlay is hidden/)).toBeVisible();
  return { jms: result.sources.jmsSha256, job: result.jobId,
    segments: overlay.segments.length, faces: overlay.faces.length, hiddenOnRevision: true };
}
