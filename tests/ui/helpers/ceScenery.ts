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
const targetTriangles = 1024;
const subdivisions = 32;
const originalTriangles = 4 * subdivisions ** 2 + 8 * subdivisions;

/** Closed box with shared edge positions and separate UV and normal indices at hard edges. */
export function highPolyPad(): string {
  type Point = [number,number,number];
  const vertices = new Map<string,number>(), uvs: string[] = [], normals: string[] = [], faces: string[] = [];
  function face(normal: Point, rows: number, point: (u:number, v:number) => Point) {
    const n = normals.push('vn ' + normal.join(' '));
    const grid: string[][] = [];
    for (let j=0; j<=rows; j++) {
      const row: string[] = [];
      grid.push(row);
      for (let i=0; i<=subdivisions; i++) {
        const u = i / subdivisions, v = j / rows;
        const position = point(u,v).join(' ');
        if (!vertices.has(position)) vertices.set(position, vertices.size+1);
        const uv = uvs.push(`vt ${4*u} ${4*v}`);
        row.push(`${vertices.get(position)}/${uv}/${n}`);
        if (i && j) {
          const a = grid[j-1][i-1], b = grid[j-1][i], c = row[i], d = row[i-1];
          faces.push(`f ${a} ${b} ${c}`, `f ${a} ${c} ${d}`);
        }
      }
    }
  }
  face([0,0,1],subdivisions,(u,v)=>[48*u-24,58*v-29,0]);
  face([0,0,-1],subdivisions,(u,v)=>[24-48*u,58*v-29,-.25]);
  face([0,-1,0],1,(u,v)=>[48*u-24,-29,(v-1)/4]);
  face([1,0,0],1,(u,v)=>[24,58*u-29,(v-1)/4]);
  face([0,1,0],1,(u,v)=>[24-48*u,29,(v-1)/4]);
  face([-1,0,0],1,(u,v)=>[-24,29-58*u,(v-1)/4]);
  return [...Array.from(vertices.keys(), p=>'v '+p), ...uvs, ...normals, 'usemtl '+material, ...faces, ''].join('\n');
}

async function fileHash(path: string) {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

async function savedScenery(main: Page, opened: OpenProject, originalSha256: string, platform: boolean, revision: boolean, reduced = false) {
  const projectId = opened.project.id;
  const fixture = platform ? pad : wedge;
  const project = await main.evaluate(async id => {
    const opened: OpenProject = await (window as any).__TAURI_INTERNALS__.invoke('open_project', { id });
    return opened.project;
  }, projectId);
  const assets = project.assets.filter(a => a.sha256 === originalSha256);
  expect(assets).toHaveLength(1);
  const [original] = assets;
  expect(original).toMatchObject({ kind:'obj', name:fixture.name, triangles:reduced ? originalTriangles : fixture.triangles,
    hasUvs:true, materials:[material] });
  let asset = original;
  if (reduced) {
    const copies = project.assets.filter(a => a.name === 'landing_pad reduced.obj');
    expect(copies).toHaveLength(1);
    asset = copies[0];
    expect(asset).toMatchObject({ kind:'obj', hasUvs:true, materials:[material] });
    expect(asset.id).not.toBe(original.id);
    expect(asset.sha256).not.toBe(originalSha256);
    expect(asset.triangles).toBeGreaterThanOrEqual(12);
    expect(asset.triangles).toBeLessThanOrEqual(targetTriangles);
    expect(await fileHash(original.path)).toBe(originalSha256);
    const bytes = await readFile(asset.path);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(asset.sha256);
    const coordinates = [...bytes.toString('utf8').matchAll(/^vt (\S+) (\S+)/gm)];
    for (const axis of [1,2]) {
      const values = coordinates.map(entry => Number(entry[axis]));
      expect(Math.min(...values)).toBe(0);
      expect(Math.max(...values)).toBe(4);
    }
    expect(project.ceSceneryMaterials?.[original.id]).toEqual({ [material]: shader });
    expect(project.scene.some(o => o.assetId === original.id)).toBe(false);
  }
  expect(project.ceSceneryMaterials?.[asset.id]).toEqual({ [material]: shader });
  const placements = project.scene.filter(o => o.assetId === asset.id);
  expect(placements).toHaveLength(1);
  const [object] = placements;
  expect(object).toMatchObject({ kind: 'Workshop mesh', visible: true, rotation: [0, 0, 0], scale:fixture.scale });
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
  return { projectId, assetId: asset.id, objectId: object.id, assetSha256:asset.sha256, material, shader, triangles:asset.triangles, platform,
    reduction: reduced ? {originalAssetId:original.id,originalSha256,originalTriangles,targetTriangles} : undefined,
    position: object.position, scale: object.scale };
}

/** Rebind through the shared shader, then prove the saved bitmap and resident viewport image agree. */
async function editPadBitmap(main: Page, opened: OpenProject, revision: boolean, shaderId: number) {
  const path = revision ? 'weapons/flag/bitmaps/flags_blue' : 'weapons/flag/bitmaps/flag_red';
  const bitmap = opened.inspection!.tags.filter(tag => tag.class==='bitm' && normalize(tag.path)===path);
  expect(bitmap).toHaveLength(1);
  const edit = main.getByRole('button',{name:'Edit shared shader for '+material, exact:true});
  await revealPagedControl(edit);
  await edit.click();
  const properties = main.getByRole('tab',{name:'Properties',exact:true});
  await properties.click({timeout:15000});
  const picker = main.locator('#tag-panel-Properties:visible .material-bitmap-swap:visible').getByRole('combobox',{name:'Bitmap',exact:true});
  const value = String(bitmap[0].id);
  await expect(picker).toBeEnabled({timeout:15000});
  const previous = await picker.inputValue();
  expect(previous).not.toBe(value);
  await picker.selectOption(value);
  await expect(picker).toHaveValue(value,{timeout:20000});
  await expect(main.locator('#tag-panel-Properties:visible').getByRole('button',{name:'Reset Bitmap',exact:true})).toBeEnabled();
  await picker.blur();
  await main.keyboard.press('Control+z');
  await expect(picker).toHaveValue(previous);
  await main.keyboard.press('Control+y');
  await expect(picker).toHaveValue(value);
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', {timeout:30000});
  await chooseTool(main,'Level editor');
  await expect.poll(async()=>JSON.parse((await main.getByTestId('viewport')
    .getAttribute('data-viewport-bitmap-swaps')) || '{}')[shaderId],{timeout:30000}).toBe(bitmap[0].id);
  return {path,tagId:shaderId,fieldKey:'shader-base-bitmap',value:bitmap[0].id};
}

/** The caller owns the reviewed CE target, reopening the project and the two Play sessions. */
export async function editCeScenery(main: Page, opened: OpenProject, revision = false, platform = false, artPad?: string, highPolyPath?: string) {
  if (highPolyPath && (!platform || artPad)) throw Error('The reduced pad requires platform mode without bitmap swaps.');
  const { name } = platform ? pad : wedge;
  const fixture = highPolyPath ?? artPad ?? fileURLToPath(new URL('../../../crates/spark-core/tests/fixtures/' + name, import.meta.url));
  const originalSha256 = await fileHash(fixture);
  const shaders = opened.inspection?.tags.filter(tag => !tag.external && ['soso', 'senv'].includes(tag.class) &&
    normalize(tag.path).split('/').at(-1) === 'boulder_doublewide');
  if (shaders?.length !== 1 || normalize(shaders[0].path) !== shader || shaders[0].class !== 'soso') {
    throw Error('Expected the unique Blood Gulch boulder_doublewide model shader.');
  }
  const before = revision ? await savedScenery(main, opened, originalSha256, platform, false, !!highPolyPath) : null;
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
  let assetId = await row.getAttribute('data-asset-id');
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
    if (highPolyPath) {
      const originalId = assetId;
      await main.keyboard.press('Control+s');
      await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', {timeout:30000});
      const axes = ['Position X','Position Y','Position Z','Rotation Yaw','Rotation Pitch','Rotation Roll','Scale X','Scale Y','Scale Z'];
      const pose = () => Promise.all(axes.map(label => field(label).inputValue()));
      const prior = await pose();
      const target = group.getByRole('spinbutton',{name:'Target triangles',exact:true});
      await revealPagedControl(target);
      await target.fill(String(targetTriangles));
      await expect(group.getByRole('spinbutton',{name:'Max error (%)',exact:true})).toHaveValue('1');
      const create = group.getByRole('button',{name:'Create simplified copy',exact:true});
      await revealPagedControl(create);
      await create.click();
      await expect.poll(async()=>{
        const problem = await group.getByRole('alert').allTextContents();
        if (problem.length) return true;
        const current = await group.getAttribute('data-asset-id');
        return !!current && current !== originalId;
      },{timeout:75000}).toBe(true);
      expect(await group.getByRole('alert').allTextContents()).toEqual([]);
      assetId = await group.getAttribute('data-asset-id');
      if (!assetId || assetId === originalId) throw Error('Simplifying the pad did not create a new OBJ asset.');
      const checkCopy = async (id:string) => {
        await expect(group).toHaveAttribute('data-asset-id',id);
        await expect(row).toHaveAttribute('data-object-id',objectId);
        await expect(row).toHaveAttribute('data-asset-id',id);
        await expect(choice).toHaveValue(shader);
        expect(await pose()).toEqual(prior);
      };
      await checkCopy(assetId);
      await main.keyboard.press('Control+z');
      await checkCopy(originalId);
      await main.keyboard.press('Control+y');
      await checkCopy(assetId);
    }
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
  } else if (!artPad) {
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
  const artwork = artPad ? await editPadBitmap(main, opened, revision, shaders[0].id) : null;
  const saved = await savedScenery(main, opened, originalSha256, platform, !artPad && revision, !!highPolyPath);
  expect(saved).toMatchObject({ objectId, assetId });
  if (highPolyPath && before) expect(saved.assetSha256).toBe(before.assetSha256);
  if (before && !platform) {
    expect(saved.position[0] - before.position[0]).toBeCloseTo(0.25, 3);
    expect(saved.position.slice(1)).toEqual(before.position.slice(1));
  }
  return {...saved,artwork};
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
  if (expected.artwork) {
    const field = surface.fields.find(f=>f.key===expected.artwork!.fieldKey);
    const bitmap = inspection.tags.find(t=>t.id===field?.value && t.class==='bitm');
    expect(normalize(bitmap?.path??'')).toBe(expected.artwork.path);
  }
  // Preview decoding is capped. The harness checks the native model and collision receipt separately.
  const mesh = inspection.modelMeshes?.[scenery.id];
  if (mesh) {
    expect(mesh.indices).toHaveLength(expected.triangles * 3);
    expect(mesh.materialRanges?.filter(range => range.shaderTagId === surface.id)
      .reduce((total, range) => total + range.indexCount, 0)).toBe(expected.triangles * 3);
  }
  return { tag, tagId: scenery.id, row: row.id, position: row.position, shader: expected.shader, artwork:expected.artwork?.path,
    platform: expected.platform, triangles: expected.triangles, reduction: expected.reduction,
    previewTriangles: mesh ? mesh.indices.length / 3 : null };
}
