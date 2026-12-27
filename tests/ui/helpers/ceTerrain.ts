import { expect, type Page } from '@playwright/test';
import type { OpenProject } from '../../../src/types';
import type { QuickForgeDocument } from '../../../src/forge';
import { configureArenaTarget } from './ceArena.ts';
import { chooseTool, openDrawer } from './navigation.ts';

const surface = 'levels/test/bloodgulch/shaders/cap_metal';
const sky = 'levels/test/bloodgulch/bloodgulch';
const starts = [-1.5, -.5, .5, 1.5];
const cave = 'Hollow cave tunnel shell';

async function checkNotices(main: Page) {
  await chooseTool(main, 'Community Thanks');
  const openNotices=main.getByRole('button',{name:'Offline licenses and notices',exact:true});
  await openNotices.click();
  const reader=main.getByRole('region',{name:'Bundled notices'});
  const lookup=reader.getByRole('searchbox',{name:'Search licenses and notices'});
  await lookup.fill('@react-three/fiber');
  await expect(reader.locator('pre')).toContainText('Poimandres');
  await lookup.fill('CONTRIBUTORS.md');
  await expect(reader.locator('pre')).toContainText('BirchWoodGod');
  await lookup.fill('scripts/patches/README.md');
  await expect(reader.locator('pre')).toContainText('696830ff80af227e84e7237c2ef26eb2301ed110');
  await openNotices.click();
  console.log('Offline notice viewer opened the Fiber license, credits and external compiler attribution');
}

/** Author through the installed editor. IPC only reopens saved source for checks. */
async function emptyArena(main: Page, reference: OpenProject, title: string) {
  await chooseTool(main, 'Map library');
  await main.getByRole('button', { name: 'Create a map', exact: true }).click();
  const dialog = main.getByRole('dialog', { name: 'New Multiplayer Map', exact: true });
  await dialog.getByLabel('New map name').fill(title);
  await dialog.getByLabel('New map runtime').selectOption('haloCustomEdition');
  await dialog.getByLabel('New map template').selectOption('emptyArena');
  await dialog.getByRole('button', { name: 'Create editable map', exact: true }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 180000 });
  await chooseTool(main, 'Level editor');
  await main.getByRole('group', { name: 'Geometry authoring mode' })
    .getByRole('button', { name: 'QuickForge', exact: true }).click();
  const panel = main.getByRole('region', { name: 'QuickForge build & playtest' });
  await expect(panel.locator('.forge-build-summary strong')).toHaveText(title);
  const active = main.locator('.map-tab.active[data-map-tab-id]');
  const id = await active.getAttribute('data-map-tab-id') ?? '';
  if (!id || id === reference.project.id) throw Error('Expected a new CE arena document.');
  const read = (): Promise<OpenProject> => main.evaluate(projectId =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id: projectId }), id);
  async function save() {
    await main.keyboard.press('Control+s');
    await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
    return (await read()).project;
  }
  await configureArenaTarget(main, reference);
  const library = main.getByRole('region', { name: 'Asset library panel', exact: true });
  if (await library.isVisible())
    await library.getByRole('button', { name: 'Close Asset library', exact: true }).click();
  const tree = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  const inspector = main.locator('.forge-inspector');
  const selected = inspector.getByLabel('Selected object name', { exact: true });
  async function select(name: string) {
    if (!await tree.isVisible()) await openDrawer(main, 'Build tools');
    const search = tree.getByRole('searchbox', { name: 'Search scene objects', exact: true });
    await search.fill(name);
    await tree.getByRole('button', { name, exact: true }).click();
    await search.clear();
    await tree.getByRole('button', { name: 'Selected properties', exact: true }).click();
    await inspector.getByRole('button', { name: 'Properties', exact: true }).click();
    await expect(selected).toHaveValue(name);
  }
  async function number(name: string, value: number) {
    const input = inspector.getByRole('spinbutton', { name, exact: true });
    if (Number(await input.inputValue()) === value) return;
    await input.fill(value.toFixed(4));
    await input.press('Enter');
    await expect(input).toHaveValue(String(value));
  }
  async function size(width: number, depth: number, height: number) {
    await number('Brush width', width);
    await number('Brush depth', depth);
    await number('Brush height', height);
  }
  async function position(x: number, y: number, z: number) {
    await number('Position X', x);
    await number('Position Y', y);
    await number('Position Z', z);
  }
  async function addBrush(name: string) {
    if (!await inspector.isVisible()) await openDrawer(main, 'Inspector');
    await inspector.getByRole('button', { name: 'Palette', exact: true }).click();
    await inspector.locator('.forge-brush-palette').getByRole('button', { name, exact: true }).click();
    await expect(selected).toHaveValue(name);
  }
  async function configureSurface() {
    await select('Arena shell');
    const world = inspector.locator('summary').filter({ hasText: 'Materials & world settings' });
    if (!await world.evaluate(el => (el.parentElement as HTMLDetailsElement).open)) await world.click();
    const template = (await read()).project.quickForge!;
    const shaders = inspector.getByLabel('Existing shader tag path', { exact: true });
    await expect(shaders).toHaveCount(template.materials.length);
    const index = template.materials.findIndex(m => m.id === 'surface');
    expect(index).toBeGreaterThanOrEqual(0);
    await shaders.nth(index).fill(surface);
    return { template, shaders, index };
  }
  async function configureRoom(x: number, z: number, height: number, startX: number) {
    await inspector.getByLabel('Existing sky tag path', { exact: true }).fill(sky);
    await size(40, 24, height);
    await position(x, 0, z);
    for (const [i, y] of starts.entries()) {
      await select('Player start ' + (i + 1));
      await position(startX, y, .1);
      await number('Rotation Z', 0);
    }
  }
  const review = main.locator('.bsp-intro');
  const solids = main.getByRole('region', { name: 'Native BSP Workshop', exact: true }).locator('.bsp-source-list');
  async function convert(hollow: QuickForgeDocument) {
    await inspector.locator('.forge-sculpt-panel').getByRole('button',{name:'Review cave conversion in BSP Workshop',exact:true}).click();
    await expect(review).toBeVisible();
    expect((await read()).project.quickForge).toEqual(hollow);
    await review.getByRole('button',{name:'Use current QuickForge geometry',exact:true}).click();
    try {
      await expect(solids).toContainText('rim 12', { timeout: 15000 });
    } catch (error) {
      const notes = await review.innerText({ timeout: 1000 }).catch(() => 'Workshop review closed');
      throw new Error('Could not convert cave sections. ' + notes, { cause: error });
    }
    const converted = (await save()).quickForge!;
    expect(converted.workshop!.brushes).toHaveLength(hollow.geometry.reduce((n,b)=>n+(b.kind==='caveTunnel'?b.steps:1),0));
    expect(converted.workshop!.brushes[0].id).toBe(hollow.geometry[0].id);
    expect(converted.workshop!.brushes.slice(1).every(b=>b.role==='solid')).toBe(true);
    expect(converted.spawns).toEqual(hollow.spawns);
    expect(converted.materials).toEqual(hollow.materials);
    return converted;
  }
  async function reopen() {
    await main.reload();
    await chooseTool(main, 'Map library');
    await main.locator('.map-card[data-project-id="' + id + '"]').click();
    await chooseTool(main, 'Level editor');
    await expect(active).toHaveAttribute('data-map-tab-id', id);
    await expect(panel.locator('.forge-build-summary strong')).toHaveText(title);
    await expect(panel.locator('.forge-build-actions').getByRole('button', { name: 'Play', exact: true }))
      .toBeEnabled({ timeout: 30000 });
  }
  return { inspector, selected, tree, select, save, read, number, size, position, addBrush, configureSurface,
    configureRoom, convert, review, solids, reopen };
}

/** Build a walk-through cave from QuickForge primitives, then reopen its editable Workshop source. */
export async function prepareCeCave(main: Page, reference: OpenProject): Promise<OpenProject> {
  const { inspector, save, read, number, size, position, addBrush, configureSurface, configureRoom,
    convert, solids, reopen } = await emptyArena(main, reference, 'Cave crossing');
  const { index } = await configureSurface();
  await configureRoom(0, 4, 8, -10);
  const material = inspector.getByRole('combobox', { name: 'Material', exact: true });
  const steps = [-1, 1].flatMap(sign => [
    { x: 7.5 * sign, height: .1 }, { x: 6.5 * sign, height: .2 },
  ]);
  for (const x of [-3, 3.1]) {
    await addBrush(cave);
    await material.selectOption('surface');
    await number('Cave radial subdivisions', 12);
    await size(12, 6, 1.6);
    await number('Rotation Z', -90);
    await position(x, 0, .82);
  }
  const summary=main.locator('.forge-build-summary');
  if(await summary.getAttribute('aria-expanded')!=='true')await summary.click();
  const details=main.locator('.forge-build-details');
  if(!await details.evaluate(el=>(el as HTMLDetailsElement).open))await details.locator(':scope > summary').click();
  const controls = inspector.locator('.forge-sculpt-panel');
  const snap = controls.getByRole('button', { name: /Align tunnel ends/ });
  await expect(details.getByRole('button', { name: /Align tunnel ends/ })).toContainText('0.100 units');
  await expect(snap).toContainText('0.100 units');
  await snap.click();
  await expect(details).toContainText('4 tunnel ends · 1 joined pair · 2 open ends');
  await expect(snap).toHaveCount(0);
  await main.keyboard.press('Control+z');
  await expect(snap).toContainText('0.100 units');
  await main.keyboard.press('Control+y');
  await expect(details).toContainText('4 tunnel ends · 1 joined pair · 2 open ends');
  if(await summary.getAttribute('aria-expanded')==='true')await summary.click();
  console.log('Snapped a 0.100 gap across the two cave rims, undid and redid the repair');
  const bare = (await save()).quickForge!;
  expect(bare.geometry).toHaveLength(3);
  const addSteps = controls.getByRole('button', { name: 'Add entrance steps', exact: true });
  await addSteps.click();
  const stepped = (await save()).quickForge!;
  expect(stepped.geometry).toHaveLength(7);
  await main.keyboard.press('Control+z');
  expect((await save()).quickForge).toEqual(bare);
  await main.keyboard.press('Control+y');
  const saved = await save();
  const source = saved.quickForge!;
  expect(source).toEqual(stepped);
  console.log('Added both entrance staircases in the Inspector, undid and redid the entire edit');
  expect(source).toMatchObject({ template: 'emptyArena', runtimeId: 'haloCustomEdition', gameMode: 'slayer', skyPath: sky });
  expect(source.materials[index]).toMatchObject({ id: 'surface', shaderPath: surface });
  expect(source.geometry).toMatchObject([
    { kind: 'room', position: [0, 0, 4], dimensions: [40, 24, 8] },
    ...steps.map(({ x, height }) => ({ kind: 'floor', position: [expect.closeTo(x,5), expect.closeTo(0,5), height / 2], dimensions: [1, 8, height] })),
    ...[-3,3].map(x=>({ kind: 'caveTunnel', position: [expect.closeTo(x,5),expect.closeTo(0,5),.82],
      dimensions: [12, 6, 1.6], steps: 12, rotation: [0, 0, expect.closeTo(-Math.PI / 2, 6)] })),
  ]);
  expect(source.spawns).toMatchObject(starts.map(y => ({ position: [-10, y, .1], facing: 0 })));
  expect(source.placements).toEqual([]);
  const converted = await convert(source);
  expect(converted.geometry).toEqual([]);
  const brushes = converted.workshop!.brushes;
  expect(brushes).toHaveLength(29);
  expect(brushes[0].role).toBe('space');
  expect(brushes.every(b => b.faces.every(f => f.materialId === 'surface'))).toBe(true);
  expect(brushes.slice(1, 5).map(b => b.id)).toEqual(source.geometry.slice(1, 5).map(b => b.id));
  // Workshop bakes the quarter turn into vertices. Verify both mouths meet the high steps.
  for (const [i, sign] of [-1, 1].entries()) {
    const slab = brushes[2 * i + 2];
    expect(Math.max(...slab.vertices.map(v=>slab.position[2]+v[2]))).toBeCloseTo(.2,5);
    const mouth = Math.min(...slab.vertices.map(v => sign * (slab.position[0] + v[0])));
    expect(mouth).toBeCloseTo(6, 5);
    expect(Math.min(...slab.vertices.map(v => slab.position[2] + v[2]))).toBeCloseTo(0, 5);
    for (const sector of brushes.slice(5+12*i,17+12*i)) {
      expect(Math.min(...sector.vertices.map(v=>sign*(sector.position[0]+v[0])))).toBeCloseTo(0,5);
      expect(sector.rotation).toEqual([0, 0, 0]);
      expect(Math.max(...sector.vertices.map(v => sign * (sector.position[0] + v[0])))).toBeCloseTo(mouth, 5);
    }
  }
  await reopen();
  await expect(solids).toContainText('rim 12');
  const reopened = await read();
  expect(reopened.project.quickForge).toEqual(converted);
  expect(reopened.project.activeBuildTarget).toBe(saved.activeBuildTarget);
  const reviewed = reference.project.buildTargets?.find(t => t.id === reference.project.activeBuildTarget);
  expect(reopened.project.buildTargets?.find(t => t.id === saved.activeBuildTarget)).toMatchObject({
    builder: 'invader-ce', hekFlavor: 'h1aEk', ceCompatibleTagset: true, tagsDirectory: reviewed!.tagsDirectory,
  });
  return reopened;
}

/** Author a sealed CE hill in the installed editor. */
export async function prepareCeTerrain(main: Page, reference: OpenProject): Promise<OpenProject> {
  const ground='levels/test/bloodgulch/shaders/blood ground';
  const grass=reference.inspection?.tags.find(t=>!t.external&&t.class.trim()==='senv'&&t.path.toLowerCase().replaceAll('\\','/')===ground);
  if(!grass)throw Error('The CE map is missing the Blood Gulch ground shader.');
  await checkNotices(main);
  const { inspector, selected, tree, select, save, read, number, size, position, addBrush, configureSurface,
    configureRoom, convert, review, solids, reopen } = await emptyArena(main, reference, 'Terrain ridge crossing');
  // Exercise the explicit, undoable conversion before using this same empty
  // room for the ridge. Do not silently reconstruct the recipe from JSON.
  const baseline=(await save()).quickForge!;
  expect(baseline.geometry.map(b=>b.kind)).toEqual(['room']);
  await addBrush(cave);
  const hollow=(await save()).quickForge!;
  expect(hollow.geometry.filter(b=>b.kind==='caveTunnel')).toHaveLength(1);
  const converted = await convert(hollow);
  await main.keyboard.press('Control+z');
  await expect(review).toBeVisible();
  expect((await save()).quickForge).toEqual(hollow);
  await main.keyboard.press('Control+y');
  await expect(solids).toContainText('rim 12');
  expect((await save()).quickForge).toEqual(converted);
  await main.keyboard.press('Control+z');
  await review.getByRole('button',{name:'Back to QuickForge',exact:true}).click();
  await expect(review).toHaveCount(0);
  await main.keyboard.press('Control+z');
  await expect(tree.getByRole('button',{name:cave,exact:true})).toHaveCount(0);
  expect((await save()).quickForge).toEqual(baseline);
  console.log('Cave review, 12 rim sectors, native validation, Undo/Redo and full source restoration passed');
  const { template, shaders, index } = await configureSurface();
  const known=template.materials.find(m=>m.id!=='surface'&&m.shaderPath?.toLowerCase().replaceAll('\\','/')===ground);
  let paintId=known?.id;
  if(!paintId){
    await inspector.getByRole('button',{name:'Add material',exact:true}).click();
    await expect(shaders).toHaveCount(template.materials.length+1);
    await inspector.getByLabel('Material name',{exact:true}).last().fill('Ridge grass');
    await shaders.last().fill(ground);
    paintId=(await save()).quickForge!.materials.find(m=>m.name==='Ridge grass')?.id;
  }
  if(!paintId)throw Error('Missing second material after Save.');
  await configureRoom(2, 2, 14, -5);
  async function tile(name: string, x: number, depth: number, yaw: number) {
    await addBrush('Sculptable terrain tile');
    await selected.fill(name);
    await selected.blur();
    await inspector.getByRole('combobox', { name: 'Material', exact: true }).selectOption('surface');
    await size(12, depth, 2);
    await number('Rotation Z', yaw);
    await position(x, 0, -1);
  }
  const sculpt = inspector.locator('.forge-sculpt-panel');
  async function raise(y: number, radius: number, strength: number) {
    await number('Terrain grid X', 8);
    await number('Terrain grid Y', y);
    await number('Terrain brush radius', radius);
    await number('Terrain sculpt strength', strength);
    await sculpt.getByRole('button', { name: /^raise$/i }).click();
  }
  await tile('West', -6, 12, 0);
  // An off-center bump distinguishes the two directions along the border.
  await raise(2, 1, .25);
  await tile('East', 8, 16, -90);
  await number('Terrain brush radius', 3);
  const blend = sculpt.getByRole('button', { name: /^Blend .* to West/ });
  await expect(blend).toContainText('0.250');
  await blend.click();
  const seam = main.getByText('1 terrain source seam', { exact: true });
  await expect(seam).toBeVisible();
  function tiles(doc: QuickForgeDocument, steps: number) {
    const pair = doc.geometry.filter(b => b.kind === 'terrain');
    expect(pair).toHaveLength(2);
    const [west, east] = pair;
    expect(west).toMatchObject({ name: 'West', steps, position: [-6, 0, -1], dimensions: [12, 12, 2], rotation: [0, 0, 0] });
    expect(east).toMatchObject({ name: 'East', steps, position: [8, 0, -1], dimensions: [12, 16, 2],
      rotation: [0, 0, expect.closeTo(-Math.PI / 2, 6)] });
    const stride = steps + 1;
    for (const tile of pair) expect(tile.heights).toHaveLength(stride * stride);
    // East's local -Y edge runs from north to south after the quarter turn.
    for (let k = 0; k <= steps; k++)
      expect(west.heights![k * stride + steps]).toBe(east.heights![steps - k]);
    return [west.heights!, east.heights!];
  }
  const blended = tiles((await save()).quickForge!, 8);
  expect(blended[0][2 * 9 + 8]).toBe(.25);
  expect(blended[1][2]).toBe(0);
  expect(blended[1][9 + 6]).toBeGreaterThan(0);
  await select('West');
  await raise(4, 3, .75);
  const ridge = tiles((await save()).quickForge!, 8);
  expect(ridge[0][4 * 9 + 8]).toBe(.75);
  expect(ridge[0][4 * 9 + 7]).toBeCloseTo(.6667, 4);
  expect(ridge[1][9 + 4]).toBeCloseTo(.6019, 4);
  await main.keyboard.press('Control+z');
  expect(tiles((await save()).quickForge!, 8)).toEqual(blended);
  await main.keyboard.press('Control+y');
  expect(tiles((await save()).quickForge!, 8)).toEqual(ridge);
  await select('West');
  await number('Terrain grid X',7);
  await number('Terrain grid Y',4);
  await number('Terrain brush radius',2);
  await sculpt.getByLabel('Paint material',{exact:true}).selectOption(paintId);
  await sculpt.getByRole('button',{name:'Paint terrain',exact:true}).click();
  const colors=(doc:QuickForgeDocument)=>doc.geometry.filter(b=>b.kind==='terrain')
    .map(b=>b.terrainMaterials?.filter(id=>id===paintId).length??0);
  expect(colors((await save()).quickForge!)).toEqual([9,3]);
  await main.keyboard.press('Control+z');
  expect(colors((await save()).quickForge!)).toEqual([0,0]);
  await main.keyboard.press('Control+y');
  expect(colors((await save()).quickForge!)).toEqual([9,3]);
  await select('West');
  await sculpt.getByRole('button', { name: 'Refine terrain to 16 × 16', exact: true }).click();
  await expect(seam).toBeVisible();
  const saved = await save();
  const doc = saved.quickForge!;
  const refined = tiles(doc, 16);
  expect(colors(doc)).toEqual([36,12]);
  for (const [i, grid] of ridge.entries())
    for (let y = 0; y <= 8; y++) for (let x = 0; x <= 8; x++)
      expect(refined[i][2 * y * 17 + 2 * x]).toBe(grid[y * 9 + x]);
  expect(doc).toMatchObject({ template: 'emptyArena', runtimeId: 'haloCustomEdition', gameMode: 'slayer', skyPath: sky });
  expect(doc.materials[index]).toMatchObject({ id: 'surface', shaderPath: surface });
  expect(doc.geometry).toHaveLength(3);
  expect(doc.geometry[0]).toMatchObject({ kind: 'room', position: [2, 0, 2], dimensions: [40, 24, 14] });
  expect(doc.spawns).toMatchObject(starts.map(y => ({ position: [-5, y, .1], facing: 0 })));
  expect(doc.placements).toEqual([]);
  const reviewed = reference.project.buildTargets?.find(t => t.id === reference.project.activeBuildTarget);
  expect(saved.buildTargets?.find(t => t.id === saved.activeBuildTarget)).toMatchObject({
    builder: 'invader-ce', hekFlavor: 'h1aEk', ceCompatibleTagset: true, tagsDirectory: reviewed!.tagsDirectory,
  });
  // Observe actual WebView draw calls after reopening. The two tiles contain
  // 1,120 triangles each. Each painted top cell moves two to its own range.
  await main.addInitScript(()=>{
    const proto=WebGL2RenderingContext.prototype;
    const draw=proto.drawArrays;
    const captures=new Set<number>();
    (window as any).__ridgeDraws=captures;
    proto.drawArrays=function(mode,first,count){
      const result=draw.call(this,mode,first,count);
      if(mode===this.TRIANGLES && this.canvas instanceof HTMLCanvasElement &&
          this.canvas.closest('.forge-viewport'))captures.add(count);
      return result;
    };
    (window as any).__endRidgeDraws=()=>{proto.drawArrays=draw;};
  });
  await reopen();
  await expect(seam).toBeVisible();
  const draws=()=>main.evaluate(()=>Array.from((window as any).__ridgeDraws as Set<number>));
  const expected=[36,12].flatMap(n=>[6*n,3*1120-6*n]);
  try{
    await expect.poll(draws,{timeout:20000}).toEqual(expect.arrayContaining(expected));
    console.log('Reopened terrain material ranges drawn',expected);
  }finally{
    await main.evaluate(()=>(window as any).__endRidgeDraws());
  }
  const reopened = await read();
  expect(reopened.project.quickForge).toEqual(doc);
  expect(reopened.project.activeBuildTarget).toBe(saved.activeBuildTarget);
  return reopened;
}
