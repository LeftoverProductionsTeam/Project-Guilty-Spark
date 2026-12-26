import { expect, type Page } from '@playwright/test';
import type { OpenProject } from '../../../src/types';
import { chooseTool, openDrawer } from './navigation.ts';

const title = 'Guilty Spark Test Arena';
const normalize = (path: string) => path.replaceAll('\\', '/').toLowerCase();

function arenaProfile(reference: OpenProject) {
  const source = reference.project;
  const profile = source.buildTargets?.find(t => t.id === source.activeBuildTarget);
  if (!profile?.ceCompatibleTagset || profile.openSauce || profile.builder !== 'invader-ce' ||
      profile.hekFlavor !== 'h1aEk' || !profile.hekDirectory || !profile.tagsDirectory || !profile.invaderDirectory) {
    throw Error('The arena needs the reviewed H1A kit, corrected CE tags and Invader target.');
  }
  return profile;
}

export async function configureArenaTarget(main: Page, reference: OpenProject): Promise<void> {
  const profile = arenaProfile(reference);
  const panel = main.getByRole('region', { name: 'QuickForge build & playtest' });
  const summary = panel.locator('.forge-build-summary');
  if (await summary.getAttribute('aria-expanded') === 'false') await summary.click();
  const engine = panel.locator('.gs-build-targets');
  if (await engine.getAttribute('open') === null) await engine.locator(':scope > summary').click();
  await engine.getByLabel('New engine target runtime').selectOption('haloCustomEdition');
  await engine.getByRole('button', { name: 'Add runtime target', exact: true }).click();
  const target = engine.locator('.build-target-profile').last();
  await target.getByLabel('Authoring kit generation').selectOption('h1aEk');
  await target.getByLabel('Map Builder folder', { exact: true }).fill(profile.hekDirectory!);
  await target.getByLabel('Editable Halo Tags folder', { exact: true }).fill(profile.tagsDirectory!);
  await target.getByLabel('Invader folder', { exact: true }).fill(profile.invaderDirectory!);
  await target.getByRole('checkbox', { name: /I selected a CE base tagset/ }).check();
  await target.getByRole('button', { name: 'Use this target', exact: true }).click();
  await summary.click();
}

/** Reuse the reviewed Blood Gulch kit through the editor. Only saved-project readback uses invoke. */
export async function createCeArena(main: Page, reference: OpenProject): Promise<OpenProject> {
  const source = reference.project;
  const profile = arenaProfile(reference);
  function dependency(kind: string, path: string) {
    const tag = reference.inspection?.tags.find(t => !t.external && t.class.trim() === kind && normalize(t.path) === path);
    if (!tag) throw Error('Missing Blood Gulch ' + kind + ' tag ' + path);
    return normalize(tag.path);
  }
  const surface = dependency('senv', 'levels/test/bloodgulch/shaders/cap_metal');
  const sky = dependency('sky', 'levels/test/bloodgulch/bloodgulch');
  dependency('weap', 'weapons/shotgun/shotgun');
  await chooseTool(main, 'Map library');
  await main.getByRole('button', { name: 'Create a map', exact: true }).click();
  const dialog = main.getByRole('dialog', { name: 'New Multiplayer Map', exact: true });
  await dialog.getByLabel('New map name').fill(title);
  await dialog.getByLabel('New map template').selectOption('guiltySparkTestArena');
  await dialog.getByLabel('New map runtime').selectOption('haloCustomEdition');
  await dialog.getByRole('button', { name: 'Create editable map', exact: true }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 180000 });
  await chooseTool(main, 'Level editor');
  await main.getByRole('group', { name: 'Geometry authoring mode' })
    .getByRole('button', { name: 'QuickForge', exact: true }).click();
  const panel = main.getByRole('region', { name: 'QuickForge build & playtest' });
  const summary = panel.locator('.forge-build-summary');
  await expect(summary.locator('strong')).toHaveText(title);
  const id = await main.locator('.map-tab.active[data-map-tab-id]').getAttribute('data-map-tab-id');
  if (!id || id === source.id) throw Error('The new test arena must have its own map tab.');
  const read = (): Promise<OpenProject> => main.evaluate(projectId =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id: projectId }), id);
  const original = (await read()).project.quickForge;
  if (!original) throw Error('The named QuickForge template was not saved.');
  expect(original).toMatchObject({ template: 'guiltySparkTestArena', runtimeId: 'haloCustomEdition', gameMode: 'slayer' });
  expect(original.geometry.map(b => b.id)).toEqual(['arena-room', 'ramp', 'cover-0', 'cover-1', 'cover-2', 'cover-3']);
  expect(original.spawns).toHaveLength(32);
  expect(original.objectives).toHaveLength(21);
  expect(original.placements).toHaveLength(0);

  await configureArenaTarget(main, reference);

  const inspector = main.locator('.forge-inspector');
  if (!await inspector.isVisible()) await openDrawer(main, 'Inspector');
  await inspector.getByRole('button', { name: 'Properties', exact: true }).click();
  const world = inspector.locator('summary').filter({ hasText: 'Materials & world settings' });
  if (!await world.evaluate(el => (el.parentElement as HTMLDetailsElement).open)) await world.click();
  const fields = inspector.getByLabel('Existing shader tag path', { exact: true });
  await expect(fields).toHaveCount(original.materials.length);
  for (const [i, material] of original.materials.entries()) {
    const path = material.id === 'surface' || !material.shaderPath ? surface : dependency('senv', normalize(material.shaderPath));
    await fields.nth(i).fill(path);
  }
  const skyInput = inspector.getByLabel('Existing sky tag path', { exact: true });
  await skyInput.fill(sky);
  await skyInput.blur();
  async function save() {
    await main.keyboard.press('Control+s');
    await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
    return read();
  }
  const configured = (await save()).project;
  expect(configured.buildTargets?.find(t => t.id === configured.activeBuildTarget)).toMatchObject({
    runtimeId: 'haloCustomEdition', builder: 'invader-ce', hekFlavor: 'h1aEk', ceCompatibleTagset: true,
    tagsDirectory: profile.tagsDirectory, hekDirectory: profile.hekDirectory, invaderDirectory: profile.invaderDirectory,
  });
  expect(configured.quickForge?.skyPath).toBe(sky);
  expect(configured.quickForge?.materials.find(m => m.id === 'surface')?.shaderPath).toBe(surface);

  const shelf = main.getByRole('region', { name: 'Asset library panel', exact: true });
  if (!await shelf.isVisible()) await openDrawer(main, 'Asset Library');
  await shelf.getByLabel('Asset library map', { exact: true }).selectOption('kits');
  await shelf.getByLabel('Search loaded assets').fill('weapons/shotgun/shotgun.weapon');
  const shotgun = shelf.getByRole('button', { name: /shotgun\.weapon.*Drag to place/i }).first();
  await shotgun.dragTo(main.locator('.forge-viewport canvas').first(), { timeout: 30000 });
  const preview = main.locator('.forge-model-evidence').first();
  await expect(preview).toHaveAttribute('data-kit-vertices', /^[1-9]\d*$/, { timeout: 15000 });
  await expect(preview).toHaveAttribute('data-kit-materials', /^[1-9]\d*$/);
  await shelf.getByLabel('Search loaded assets').blur();
  const saved = (await save()).project.quickForge;
  expect(saved?.geometry).toEqual(original.geometry);
  expect(saved?.spawns).toEqual(original.spawns);
  expect(saved?.objectives).toEqual(original.objectives);
  expect(saved?.placements).toMatchObject([{ tagClass: 'weap', tagPath: 'weapons/shotgun/shotgun' }]);
  await main.reload();
  await chooseTool(main, 'Map library');
  await main.locator('.map-card[data-project-id="' + id + '"]').click();
  await chooseTool(main, 'Level editor');
  await expect(summary.locator('strong')).toHaveText(title);
  await expect(main.locator('.forge-viewport canvas').first()).toBeVisible();
  const reopened = await read();
  expect(reopened.project.quickForge).toEqual(saved);
  expect(reopened.project.activeBuildTarget).toBe(configured.activeBuildTarget);
  return reopened;
}

/** Exercise editable geometry before the export. The template starts at width 3. */
export async function widenArenaRamp(main:Page, projectId:string) {
  const tree=main.getByRole('complementary',{name:'World Outliner',exact:true});
  if(!await tree.isVisible()) await openDrawer(main,'Build tools');
  const search=tree.getByLabel('Search scene objects');
  await search.fill('Central ramp');
  await tree.locator('.forge-tree-select').filter({hasText:'Central ramp'}).click();
  await tree.getByRole('button',{name:'Selected properties',exact:true}).click();
  const width=main.locator('.forge-inspector').getByRole('spinbutton',{name:'Brush width',exact:true});
  await expect(width).toHaveValue('3');
  await width.fill('4');
  await width.blur();
  await expect(width).toHaveValue('4');
  await main.keyboard.press('Control+z');
  await expect(width).toHaveValue('3');
  await main.keyboard.press('Control+y');
  await expect(width).toHaveValue('4');
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved',{timeout:30000});
  const read = (): Promise<OpenProject> => main.evaluate(id =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project',{id}),projectId);
  const saved=(await read()).project.quickForge;
  expect(saved?.geometry.find(b=>b.id==='ramp')?.dimensions).toEqual([4,6,2]);
  await search.fill('');
  await search.blur();
  const panel=main.getByRole('region',{name:'QuickForge build & playtest'});
  const exportButton=panel.getByRole('button',{name:'Export JMS sources',exact:true});
  await expect(exportButton).toBeEnabled({timeout:30000});
  await exportButton.click();
  await expect.poll(async()=>main.evaluate(async id=>{
    const report=await (window as any).__TAURI_INTERNALS__.invoke('quickforge_build_report',{projectId:id});
    return report?.status;
  },projectId),{timeout:30000}).toBe('exported');
  await main.reload();
  await chooseTool(main,'Map library');
  await main.locator('.map-card[data-project-id="'+projectId+'"]').click();
  await chooseTool(main,'Level editor');
  await expect(main.locator('.forge-viewport canvas').first()).toBeVisible();
  expect((await read()).project.quickForge).toEqual(saved);
}
