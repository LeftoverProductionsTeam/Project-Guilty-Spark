import { expect, type Page } from '@playwright/test';
import type { OpenProject } from '../../../src/types';
import { chooseTool, openDrawer } from './navigation.ts';

// Keep the template's .02 clearance above the floor, beyond the last rows of starts.
const brushes = [
  { name: 'Arena shell', kind: 'room', position: [0, 0, 4], dimensions: [28, 32, 8] },
  { name: 'Central ramp', kind: 'ramp', position: [0, 2, 1.02], dimensions: [4, 6, 2] },
  { name: 'Wall', kind: 'wall', position: [-6, -14, 1.52], dimensions: [4, .5, 3] },
  { name: 'Floor slab', kind: 'floor', position: [6, -14, .145], dimensions: [4, 2, .25] },
  { name: 'Platform', kind: 'platform', position: [-6, 14, .52], dimensions: [4, 2, 1] },
  { name: 'Stairs', kind: 'stairs', position: [6, 14, .52], dimensions: [3, 3, 1] },
];

export async function authorArenaBrushes(main: Page, projectId: string) {
  const read = (): Promise<OpenProject> => main.evaluate(id =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id }), projectId);
  const before = (await read()).project.quickForge!;
  expect(before.template).toBe('guiltySparkTestArena');
  expect(before.geometry).toHaveLength(6);
  const library = main.getByRole('region', { name: 'Asset library panel', exact: true });
  if (await library.isVisible())
    await library.getByRole('button', { name: 'Close Asset library', exact: true }).click();
  const outliner = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  const inspector = main.locator('.forge-inspector');
  async function number(name: string, value: number) {
    const field = inspector.getByRole('spinbutton', { name, exact: true });
    if (Number(await field.inputValue()) === value) return;
    // The controlled NumberField drops trailing zeros when the committed value re-renders.
    await field.fill(value.toFixed(4));
    await field.press('Enter');
    await expect(field).toHaveValue(String(value));
  }
  for (const brush of brushes) {
    const existing = brush.kind === 'room' || brush.kind === 'ramp';
    if (existing) {
      if (!await outliner.isVisible()) await openDrawer(main, 'Build tools');
      const search = outliner.getByRole('searchbox', { name: 'Search scene objects', exact: true });
      await search.fill(brush.name);
      await outliner.getByRole('button', { name: brush.name, exact: true }).click();
      await search.clear();
      await outliner.getByRole('button', { name: 'Selected properties', exact: true }).click();
      await inspector.getByRole('button', { name: 'Properties', exact: true }).click();
    } else {
      await inspector.getByRole('button', { name: 'Palette', exact: true }).click();
      await inspector.locator('.forge-brush-palette').getByRole('button', { name: brush.name, exact: true }).click();
    }
    await expect(inspector.getByLabel('Selected object name', { exact: true })).toHaveValue(brush.name);
    const material = inspector.getByRole('combobox', { name: 'Material', exact: true });
    await material.selectOption('surface');
    await expect(material).toHaveValue('surface');
    for (const [i, axis] of ['width', 'depth', 'height'].entries())
      await number('Brush ' + axis, brush.dimensions[i]);
    if (!existing) {
      for (const [i, axis] of ['X', 'Y', 'Z'].entries())
        await number('Position ' + axis, brush.position[i]);
    }
    if (brush.kind === 'stairs') await number('Stair steps', 4);
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const saved = (await read()).project.quickForge!;
  expect(saved.geometry).toHaveLength(10);
  expect(saved.spawns).toEqual(before.spawns);
  expect(saved.objectives).toEqual(before.objectives);
  expect(saved.placements).toEqual(before.placements);
  expect(saved.geometry.filter(b => b.kind === 'box')).toEqual(before.geometry.filter(b => b.kind === 'box'));
  const evidence = brushes.map(brush => {
    const matches = saved.geometry.filter(b => b.kind === brush.kind);
    expect(matches).toHaveLength(1);
    const { id, kind, position, dimensions, steps } = matches[0];
    expect(matches[0]).toMatchObject({ name: brush.name, rotation: [0, 0, 0], materialId: 'surface' });
    const original = before.geometry.find(b => b.kind === kind);
    if (original) expect(id).toBe(original.id);
    for (let i = 0; i < 3; i++) {
      expect(position[i]).toBeCloseTo(brush.position[i], 5);
      expect(dimensions[i]).toBeCloseTo(brush.dimensions[i], 5);
    }
    if (kind === 'stairs') expect(steps).toBe(4);
    return { id, kind, position, dimensions, ...(kind === 'stairs' ? { steps } : {}) };
  });
  await main.reload();
  await chooseTool(main, 'Map library');
  await main.locator('.map-card[data-project-id="' + projectId + '"]').click();
  await chooseTool(main, 'Level editor');
  await expect(main.locator('.forge-viewport canvas').first()).toBeVisible();
  expect((await read()).project.quickForge).toEqual(saved);
  return evidence;
}
