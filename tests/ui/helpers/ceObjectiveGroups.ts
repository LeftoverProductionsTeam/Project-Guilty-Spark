import { expect, type Page } from '@playwright/test';
import type { OpenProject } from '../../../src/types';
import { chooseTool } from './navigation.ts';

/** Start on the configured empty Arena. Only saved-project readback and native validation use IPC. */
export async function verifyCeObjectiveGroups(main: Page, configured: OpenProject['project']): Promise<OpenProject> {
  const inspector = main.locator('.forge-inspector');
  const status = main.locator('.runtime-dock-save');
  const read = (): Promise<OpenProject> => main.evaluate(id =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id }), configured.id);
  const palette = inspector.getByRole('button', { name: 'Palette', exact: true });
  async function save(count: number) {
    await expect(status).toHaveText('Unsaved changes', { timeout: 12000 });
    await main.keyboard.press('Control+s');
    await expect(status).toHaveText('Saved', { timeout: 30000 });
    const doc = (await read()).project.quickForge!;
    expect(doc.gameMode).toBe('king');
    expect(doc.spawns).toHaveLength(4);
    expect(doc.spawns.every(s => s.gameModes.includes('allGames'))).toBe(true);
    expect(doc.objectives).toHaveLength(count);
    expect(new Set(doc.objectives.map(o => o.id)).size).toBe(count);
    return doc;
  }
  expect(configured.quickForge?.objectives).toHaveLength(0);
  await inspector.getByLabel('QuickForge game mode').selectOption('king');
  await palette.click();
  const starts = inspector.getByRole('button', { name: 'Starts: all five modes', exact: true });
  if (await starts.isEnabled()) await starts.click();
  let previous = await save(0);
  for (const hill of [true, false]) {
    const kinds = hill ? ['hill', 'hill', 'hill', 'hill'] : ['teleportFrom', 'teleportTo'];
    const count = previous.objectives.length;
    await palette.click();
    await inspector.getByRole('button', { name: hill ? /Add four-corner hill/ : /Add linked teleporter pair/ }).click();
    const original = await save(count + kinds.length);
    expect(original.objectives.slice(0, count)).toEqual(previous.objectives);
    const markers = original.objectives.slice(count);
    expect(markers.map(o => o.kind)).toEqual(kinds);
    expect(markers.map(o => o.team)).toEqual(kinds.map(() => 0));
    await inspector.getByRole('button', {
      name: hill ? 'Select whole hill (4)' : 'Select linked teleporters (2)', exact: true,
    }).click();
    await expect(inspector.locator('.selection-details-header strong')).toHaveText(kinds.length + ' objects selected');
    await main.keyboard.press('Control+c');
    await main.keyboard.press('Control+v');
    const pasted = await save(count + kinds.length * 2);
    expect(pasted.objectives.slice(0, original.objectives.length)).toEqual(original.objectives);
    const copies = pasted.objectives.slice(original.objectives.length);
    expect(copies.map(o => o.kind)).toEqual(kinds);
    expect(copies.map(o => o.team)).toEqual(kinds.map(() => 1));
    for (const [i, copy] of copies.entries()) {
      const marker = markers[i];
      expect(copy.sequence).toBe(marker.sequence);
      expect(copy.facing).toBeCloseTo(marker.facing, 5);
      expect(copy.position[2]).toBeGreaterThan(0);
      expect(copy.position).toEqual([marker.position[0] + (hill?5.5:1), marker.position[1] + (hill?0:1), marker.position[2]]);
    }
    await main.keyboard.press('Control+z');
    expect(await save(original.objectives.length)).toEqual(original);
    await main.keyboard.press('Control+y');
    expect(await save(pasted.objectives.length)).toEqual(pasted);
    previous = pasted;
  }
  await main.reload();
  await chooseTool(main, 'Map library');
  await main.locator('.map-card[data-project-id="' + configured.id + '"]').click();
  await chooseTool(main, 'Level editor');
  await expect(main.locator('.forge-build-summary strong')).toHaveText(configured.title);
  const reopened = await read();
  expect(reopened.project.quickForge).toEqual(previous);
  const report=await main.evaluate(document=>(window as any).__TAURI_INTERNALS__.invoke('quickforge_validate',{document}),previous);
  expect(report.issues.filter((issue:{severity:string})=>issue.severity==='error')).toEqual([]);
  expect(report.valid).toBe(true);
  return reopened;
}
