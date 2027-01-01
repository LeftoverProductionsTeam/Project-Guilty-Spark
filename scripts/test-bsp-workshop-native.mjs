import { assertQaOutputPath } from './native-qa-storage.mjs';
// Opt-in real desktop/native IPC/geometry acceptance. No synthetic mesh or game proof.
import { chromium, expect as assertion } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { PerspectiveCamera, Vector3 } from 'three';
const expect = assertion.configure({ timeout: 45000 }),
  a = process.argv.slice(2);
const fitted = process.env.SPARK_FITTED_PASSAGE === '1';
const visualPortal = fitted || process.env.SPARK_VISUAL_PORTAL_ACCEPTANCE === '1';
const corner = process.env.SPARK_WORKSHOP_CORNER === '1';
if (corner && (visualPortal || a.length !== 5))
  throw Error('The corner test needs the five-argument MCC Workshop run without the CE portal flags.');
if ((a.length !== 2 && a.length !== 5) || (visualPortal && a.length !== 5))
  throw Error(
    'test-bsp-workshop-native <built Spark exe> <fresh acceptance root> [H1A kit source-tags Invader]',
  );
const app = path.resolve(a[0]),
  root = path.resolve(a[1]);
await fs.mkdir(await assertQaOutputPath(root), { recursive: false });
const data = path.join(root, 'library');
await fs.mkdir(data);
const hash = async (p) =>
    crypto
      .createHash('sha256')
      .update(await fs.readFile(p))
      .digest('hex'),
  receipt = {
    schemaVersion: 1,
    appSha256: await hash(app),
    mockedIpc: false,
    actualNativeGeometry: true,
    gameplayVerified: false,
    complete: false,
  },
  errors = [];
const server = net.createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
await new Promise((r) => server.close(r));
const exe = path.join(root, 'GuiltySpark-workshop-qa.exe');
await fs.copyFile(app, exe, fs.constants.COPYFILE_EXCL);
const child = spawn(exe, [], {
  windowsHide: true,
  stdio: 'ignore',
  env: {
    ...process.env,
    GUILTY_SPARK_DATA_DIR: data,
    WEBVIEW2_USER_DATA_FOLDER: path.join(root, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  },
});
let browser, page, call;
try {
  await expect
    .poll(() =>
      fetch(`http://127.0.0.1:${port}/json/version`).then(
        (r) => r.ok,
        () => false,
      ),
    )
    .toBe(true);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  await expect
    .poll(() =>
      browser
        .contexts()
        .flatMap((c) => c.pages())
        .some((p) => p.url().includes('tauri.localhost')),
    )
    .toBe(true);
  page = browser
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().includes('tauri.localhost'));
  if (fitted) await page.setViewportSize({width:1280,height:800});
  page.on('pageerror', (e) => errors.push(String(e)));
  call = (command, args = {}) =>
    page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), { command, args });
  const boot = await call('bootstrap');
  await call('save_settings', {
    settings: {
      ...boot.settings,
      onboardingCompleted: true,
      autoBuild: false,
      ...(a.length === 5
        ? {
            hekDirectory: path.resolve(a[2]),
            hekTagsDirectory: path.resolve(a[3]),
            invaderDirectory: path.resolve(a[4]),
            hekFlavor: 'h1aEk',
          }
        : {}),
    },
  });
  const created = await call('create_quickforge_project', {
    title: 'BSP Workshop native UI',
    template: 'customBlank',
    target: visualPortal ? 'haloCustomEdition' : 'mccSteam',
  });
  receipt.projectId = created.project.id;
  if (visualPortal) {
    const id = crypto.randomUUID();
    await call('save_project',{project:{...created.project, activeBuildTarget:id, buildTargets:[{
      id, name:'Owned CE source tags', runtimeId:'haloCustomEdition', builder:'invader-ce',
      hekDirectory:path.resolve(a[2]), hekFlavor:'h1aEk', tagsDirectory:path.resolve(a[3]),
      invaderDirectory:path.resolve(a[4]), ceCompatibleTagset:true, openSauce:false,
    }]}});
  }
  await page.reload();
  await page
    .locator('.map-card')
    .filter({ has: page.getByRole('heading', { name: created.project.title, exact: true }) })
    .click();
  await page.getByRole('button', { name: 'BSP Workshop', exact: true }).click();
  await page.getByRole('button', { name: 'Two rooms + corridor + ramp', exact: true }).click();
  await expect(page.getByLabel('Native BSP Workshop')).toBeVisible();
  await expect(page.locator('.bsp-view')).toHaveCount(4);
  await expect(page.locator('.bsp-workshop footer')).toContainText('4 editable volumes');
  await expect
    .poll(() =>
      page
        .locator('.bsp-workshop canvas')
        .evaluate((c) => (c.getContext('webgl2') ?? c.getContext('webgl'))?.getContextAttributes().antialias),
    )
    .toBe(true);
  const save = async () => {
    await page.keyboard.press('Control+s');
    await expect(page.getByText('Saved', { exact: true }).last()).toBeVisible();
  };
  const state = async () => (await call('open_project', { id: created.project.id })).project.quickForge;
  await save();
  await expect.poll(async () => !!(await state()).workshop).toBe(true);
  const original = await state();
  const valid = await call('quickforge_validate', { document: original });
  expect(valid.valid).toBe(true);
  if (visualPortal) {
    expect(a.length).toBe(5);
    const workshop = page.getByLabel('Native BSP Workshop');
    const named = workshop.locator('.bsp-source-list');
    await named.getByRole('button', {name:/Corridor$/}).click();
    const faceSelect = workshop.getByRole('combobox', {name:'BSP source face'});
    if (fitted) {
      await workshop.getByRole('button',{name:'Delete volume',exact:true}).click();
      await expect(workshop.locator('footer')).toContainText('3 editable volumes');
      await named.getByRole('button',{name:/Room A$/}).click();
      await faceSelect.selectOption('face-3');
      await workshop.locator('.bsp-seam-tools > summary').click();
      await workshop.getByLabel('Join target volume').selectOption('room-b');
      await workshop.getByLabel('Join target face').selectOption('face-5');
      await workshop.getByLabel('Fit passage to shared wall area').check();
      await workshop.getByRole('button',{name:'Use Warthog opening · 6 × 4'}).click();
      // Exercise manual placement and repositioning independently of automatic end portals.
      await workshop.getByLabel('Fit visibility portals at both ends',{exact:true}).uncheck();
      await workshop.getByRole('button',{name:'Create connecting corridor'}).click();
      await expect(workshop.locator('footer')).toContainText('0 authored portals');
      await expect(workshop.locator('footer')).toContainText('4 editable volumes');
      await named.getByRole('button',{name:/Corridor 1$/}).click();
    }
    await faceSelect.selectOption(fitted?'end':'face-3');
    await workshop.getByRole('button', {name:'Fit passage portal'}).click();
    const along = workshop.getByRole('slider', {name:'Portal position along passage'});
    await along.press('ArrowRight');
    await workshop.getByRole('button', {name:'Place fitted portal'}).click();
    await expect(workshop.locator('footer')).toContainText('1 authored portals');
    await save();
    let authored = (await state()).workshop.portals[0];
    expect(authored.points).toHaveLength(4);
    if(fitted){
      const span = axis => Math.max(...authored.points.map(p=>p[axis]))-Math.min(...authored.points.map(p=>p[axis]));
      expect(span(1)).toBeCloseTo(6);
      expect(span(2)).toBeCloseTo(4);
    }
    expect(authored.points.every(point=>Math.abs(point[0]-(fitted?13.8775:13.86))<0.001)).toBe(true);
    await page.keyboard.press('Control+z');
    await expect(workshop.locator('footer')).toContainText('0 authored portals');
    await page.keyboard.press('Control+y');
    await expect(workshop.locator('footer')).toContainText('1 authored portals');
    // Reposition the existing cut, then use that same revision for the
    // original Save, reopen, CE compilation and portal readback checks.
    const summary = workshop.locator('summary').filter({hasText:'Doorway portal'});
    await workshop.getByRole('button',{name:'Edit fitted portals · 1',exact:true}).click();
    await workshop.getByRole('button',{name:'Move portal 1',exact:true}).click();
    await expect(along).toHaveValue('51');
    await along.press('ArrowLeft');
    await workshop.getByRole('button',{name:'Cancel portal',exact:true}).click();
    await workshop.getByRole('button',{name:'Move portal 1',exact:true}).click();
    await expect(along).toHaveValue('51');
    await along.press('ArrowRight');
    await workshop.getByRole('button',{name:'Apply portal position',exact:true}).click();
    await expect(workshop.getByRole('button',{name:'Move portal 1',exact:true})).toBeVisible();
    await save();
    const moved = (await state()).workshop.portals;
    expect(moved).toHaveLength(1);
    expect(moved[0]).toEqual({...authored, fit:{...authored.fit, fraction:0.52}, points:moved[0].points});
    expect(moved[0].points).toHaveLength(4);
    expect(moved[0].points.every(p=>Math.abs(p[0]-(fitted?13.755:13.72))<0.001)).toBe(true);
    await page.keyboard.press('Control+z');
    await save();
    await expect.poll(async () => (await state()).workshop.portals).toEqual([authored]);
    await page.keyboard.press('Control+y');
    await save();
    await expect.poll(async () => (await state()).workshop.portals).toEqual(moved);
    receipt.portalMove = {id:authored.id, before:authored.fit.fraction, after:moved[0].fit.fraction, undoRedo:true};
    authored = moved[0];
    await summary.click();
    const sources = workshop.locator('.bsp-source-fields details')
      .filter({has:page.locator('summary', {hasText:'Halo material paths & player starts'})});
    await sources.locator(':scope > summary').click();
    const shader = sources.getByRole('textbox',{name:'Shader path surface',exact:true});
    await shader.fill('levels/test/bloodgulch/shaders/cap_metal');
    await shader.press('Tab');
    await expect.poll(async()=>{await save();return (await state()).materials[0].shaderPath})
      .toBe('levels/test/bloodgulch/shaders/cap_metal');
    const sky = sources.getByLabel('Halo sky tag',{exact:true});
    await sky.fill('levels/test/bloodgulch/bloodgulch');
    await sky.press('Tab');
    if (fitted && process.env.SPARK_PASSAGE_WALK === '1') {
      // Keep every Slayer spawn on a straight, clear route through the doorway.
      expect(original.spawns).toHaveLength(4);
      for (const [i,start] of original.spawns.entries()) {
        const group = sources.getByRole('group',{name:start.name,exact:true});
        for (const [axis,value] of [['X',i%2 ? 24 : 4],['Y',i<2 ? -1.5 : 1.5]]) {
          const input = group.getByRole('spinbutton',{name:axis,exact:true});
          await input.fill(String(value));
          await input.press('Tab');
          await expect(input).toHaveValue(String(value));
        }
      }
      await save();
      receipt.walkStarts = (await state()).spawns;
      for (const [i,start] of receipt.walkStarts.entries()) {
        expect(start.position).toEqual([i%2 ? 24 : 4,i<2 ? -1.5 : 1.5,0.1]);
        expect(start.facing).toBeCloseTo(i%2 ? Math.PI : 0);
      }
    }
    await expect.poll(async()=>{await save();return (await state()).skyPath}).toBe('levels/test/bloodgulch/bloodgulch');
    await save();
    await page.reload();
    await page.locator('.map-card').filter({has:page.getByRole('heading',{name:created.project.title,exact:true})}).click();
    await expect(workshop).toBeVisible();
    expect((await state()).workshop.portals[0]).toEqual(authored);
    if (receipt.walkStarts) expect((await state()).spawns).toEqual(receipt.walkStarts);
    if (fitted) await fs.writeFile(path.join(root,'passage.json'), JSON.stringify(await state()), {flag:'wx'});
    if (process.env.SPARK_VISUAL_RECOVER_CE_SOURCE === '1') {
      const view = page.getByRole('region',{name:'Map viewer',exact:true});
      const buildPanel = view.locator('.forge-build-summary');
      if (await buildPanel.getAttribute('aria-expanded') !== 'true') await buildPanel.click();
      const engine = view.locator('.gs-build-targets');
      if (await engine.getAttribute('open') === null) await engine.locator(':scope > summary').click();
      const recovery = view.getByLabel('Stock CE source recovery',{exact:true});
      await recovery.locator(':scope > summary').click();
      await recovery.getByRole('button',{name:'Review known CE corrections'}).click();
      await recovery.getByRole('button',{name:'Create separate corrected CE tagset'}).click();
      await recovery.getByRole('button',{name:'Use corrected source for this CE target'}).click({timeout:120000});
      const tags = engine.getByRole('textbox',{name:'Editable Halo Tags folder',exact:true});
      await expect(tags).toHaveValue(/ce-source-recoveries/,{timeout:90000});
      // Changing the source folder invalidates the prior target review.
      await engine.getByRole('checkbox',{name:/I selected a CE base tagset/}).check();
      await save();
      await expect.poll(async()=> (await call('open_project',{id:created.project.id})).project.buildTargets[0].tagsDirectory)
        .toContain('ce-source-recoveries');
    }
    const build = page.getByRole('button',{name:'Build map',exact:true});
    await expect(build).toBeEnabled();
    await build.click();
    let compiled;
    await expect.poll(async()=> {
      compiled = await call('quickforge_build_report',{projectId:created.project.id});
      return compiled?.status;
    },{timeout:240000,intervals:[2000]}).toMatch(/^(validated|failed)$/);
    expect(compiled.status, compiled.blockers.join('\n')).toBe('validated');
    expect(compiled.current).toBe(true);
    const cache = await call('open_built_map',{projectId:created.project.id,buildId:compiled.build.id});
    expect(cache.inspection?.header.version).toBe(609);
    expect(cache.inspection?.mesh?.indices.length).toBeGreaterThan(0);
    await page.getByRole('button',{name:'Connect this build',exact:true}).click();
    await expect(page.getByLabel('BSP donor map',{exact:true})).toBeVisible();
    receipt.openedConstruction = true;
    receipt.nativeBuild = compiled;
    receipt.fittedPortal = authored;
    receipt.reopenPreservesTopology = true;
    receipt.pageErrors = errors;
    expect(errors).toEqual([]);
    receipt.complete = true;
    await fs.writeFile(path.join(root,'acceptance.json'),JSON.stringify(receipt,null,2));
    console.log('PASS new level, visual fitted portal, history, Save and reopen, native lightmap and CE cache readback',
      await hash(compiled.build.output),compiled.build.output);
    process.exitCode = 0;
  } else {
  await page.getByRole('button', { name: 'Maximize top', exact: true }).click();
  await expect(page.locator('.bsp-view')).toHaveCount(1);
  await page.getByRole('button', { name: 'Restore four views top', exact: true }).click();
  await expect(page.locator('.bsp-view')).toHaveCount(4);
  await page.locator('.bsp-source-list button').first().click();
  const position = page
    .locator('.bsp-source-fields fieldset')
    .filter({ has: page.locator('legend', { hasText: 'Position' }) })
    .first()
    .getByRole('spinbutton', { name: 'X', exact: true });
  // Scope exact first position field rather than similarly named rotation/scale controls.
  const x = page
    .locator('.bsp-source-fields .bsp-workshop-vector')
    .first()
    .getByRole('spinbutton', { name: 'X', exact: true });
  const axisBoxes=await page.locator('.bsp-source-fields .bsp-workshop-vector').first().getByRole('spinbutton').evaluateAll(inputs=>inputs.map(input=>{const r=input.getBoundingClientRect();return {x:r.x,y:r.y};}));
  expect(axisBoxes.length).toBe(3);expect(axisBoxes[1].x).toBeGreaterThan(axisBoxes[0].x);expect(axisBoxes[2].x).toBeGreaterThan(axisBoxes[1].x);expect(Math.max(...axisBoxes.map(p=>p.y))-Math.min(...axisBoxes.map(p=>p.y))).toBeLessThan(1);receipt.compactAxisRow=true;
  await x.fill('0.5');
  await x.press('Tab');
  await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
  await save();
  await expect.poll(async () => (await state()).workshop.brushes[0].position[0]).toBe(0.5);
  if (process.env.SPARK_QA_WAIT_RUNTIME_DEFAULTS === '1') {
    const beforeBinding=await call('read_workspace_history',{projectId:created.project.id});
    await expect.poll(async()=>{
      const status=await call('read_workspace_history',{projectId:created.project.id});
      const current=status.history?.snapshots.find(s=>s.key===status.history.head.current)?.project.quickForge;
      return current?.materials.find(m=>m.id==='surface')?.shaderPath??'';
    },{timeout:120000}).not.toBe('');
    await save();
    const bound=await state(),afterBinding=await call('read_workspace_history',{projectId:created.project.id});
    expect(bound.workshop.brushes[0].position[0]).toBe(0.5);
    expect(afterBinding.history.head.past.length).toBe(beforeBinding.history.head.past.length);
    receipt.runtimeMaterialResolutionPreservesAuthoredUndo={
      waitedForActualRuntimeResponse:true,
      shaderPath:bound.materials.find(m=>m.id==='surface').shaderPath,
      authoredTransformPreserved:true,
      noExtraUndoStep:true,
    };
  }
  await page.keyboard.press('Control+z');
  await expect(x).toHaveValue('0');
  await save();
  await expect.poll(async () => (await state()).workshop.brushes[0].position[0]).toBe(0);
  await page.keyboard.press('Control+y');
  await expect(x).toHaveValue('0.5');
  await page.keyboard.press('Control+z');
  await expect(x).toHaveValue('0');
  receipt.nativeTransformUndoRedo = true;
  if (process.env.SPARK_QA_FLOOR_SNAP === '1') {
    await page.locator('.bsp-source-list').getByRole('button', {name:/Ramp/}).click();
    const z = page.getByRole('group', {name:'Position', exact:true}).getByRole('spinbutton', {name:'Z', exact:true});
    const original = Number(await z.inputValue());
    const raised = original + 1;
    await z.fill(String(raised));
    await z.press('Tab');
    await expect(z).toHaveValue(String(raised));
    await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
    await page.getByRole('button', {name:'Snap to floor', exact:true}).click();
    await save();
    const rampZ = async () => (await state()).workshop.brushes.find(brush => brush.id === 'ramp').position[2];
    await expect.poll(rampZ).toBeLessThan(raised - .1);
    const landed = await rampZ();
    await page.keyboard.press('Control+z');
    await expect(z).toHaveValue(String(raised));
    await page.keyboard.press('Control+y');
    await expect.poll(async () => Number(await z.inputValue())).toBeCloseTo(landed, 5);
    await page.keyboard.press('Control+z');
    await expect(z).toHaveValue(String(raised));
    await page.keyboard.press('Control+z');
    await expect(z).toHaveValue(String(original));
    await page.locator('.bsp-source-list button').first().click();
    receipt.floorSnap = {original, raised, landed};
  }
  await page.getByLabel('Native BSP Workshop').getByRole('button', { name: 'Room', exact: true }).click();
  const top = page.getByLabel('top orthographic editing view'),
    box = await top.boundingBox();
  const world = (x, y) => ({
    x: box.x + ((x + 24) / 72) * box.width,
    y: box.y + ((18 - y) / 36) * box.height,
  });
  const lo = world(-10, -2),
    hi = world(-6, 2);
  await page.mouse.move(lo.x, lo.y);
  await page.mouse.down();
  await page.mouse.move(hi.x, hi.y, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator('.bsp-workshop footer')).toContainText('5 editable volumes');
  await save();
  await expect.poll(async () => (await state()).workshop.brushes.length).toBe(5);
  receipt.orthographicBrushDrawing = true;
  await page.keyboard.press('Control+z');
  await expect(page.locator('.bsp-workshop footer')).toContainText('4 editable volumes');
  await page.locator('.bsp-source-list button').first().click();
  await page.getByLabel('Native BSP Workshop').getByRole('button', { name: 'Clip', exact: true }).click();
  await page.getByRole('button', { name: 'Clip and cap brush', exact: true }).click();
  await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
  await save();
  await expect
    .poll(async () => (await state()).workshop.brushes[0].faces.some((f) => f.id.startsWith('cap-')))
    .toBe(true);
  receipt.clippedSourceRetained = true;
  await page.keyboard.press('Control+z');
  await save();
  await expect
    .poll(async () => (await state()).workshop.brushes[0].faces.some((f) => f.id.startsWith('cap-')))
    .toBe(false);
  // Invalid extrusion depth is rejected in the source controller, preserving the file.
  const before = await state(),
    bad = structuredClone(before);
  bad.workshop.brushes[0].faces[0].vertices.reverse();
  let refused = false;
  try {
    await call('quickforge_validate', { document: bad });
  } catch {
    refused = true;
  }
  expect(refused).toBe(true);
  expect((await state()).workshop).toEqual(before.workshop);
  receipt.invalidEditRefusedWithoutSourceMutation = true;
  // Use native evaluated source and real pointer raycasts, never injected React
  // selection/state. The Objects view must hand its selected source face to the
  // existing Workshop and a single Undo must retire the whole extrusion.
  async function setLocalTiling(source) {
    const workshop = page.getByLabel('Native BSP Workshop');
    const brush = source.brushes.at(-1);
    await expect(workshop).toHaveAttribute('data-selected-brush', brush.id);
    const tiling = workshop.getByRole('checkbox', {name:'World-sized texture tiling', exact:true});
    await expect(tiling).toBeChecked();
    await tiling.uncheck();
    await expect(tiling).not.toBeChecked();
    await save();
    const expected = structuredClone(source);
    // The native project format omits this flag when local tiling is used.
    delete expected.brushes.at(-1).worldUv;
    await expect.poll(async () => (await state()).workshop).toEqual(expected);
    return expected;
  }
  async function raiseOuterCorner(source) {
    const workshop = page.getByLabel('Native BSP Workshop');
    const brush = source.brushes.at(-1);
    await expect(workshop).toHaveAttribute('data-selected-brush', brush.id);
    // The example rooms use world coordinates. The extrusion end is the face away from the room.
    expect(brush.position).toEqual([0, 0, 0]);
    expect(brush.rotation).toEqual([0, 0, 0]);
    expect(brush.scale).toEqual([1, 1, 1]);
    const index = brush.faces.find(f => f.id === 'end').vertices.find(i => brush.vertices[i][2] === 5);
    expect(index).toBeDefined();
    const point = [...brush.vertices[index]];
    point[2] += 1;
    await workshop.getByRole('button', {name: 'Vertex', exact: true}).click();
    await workshop.getByLabel('BSP corner', {exact: true}).selectOption(String(index));
    await expect(workshop).toHaveAttribute('data-selected-vertices', String(index));
    await workshop.getByLabel('BSP grid spacing').selectOption('0.5');
    const fields = workshop.getByRole('group', {name: 'Move selected vertices by', exact: true});
    const z = fields.getByRole('spinbutton', {name: 'Z', exact: true});
    await z.fill('1');
    await z.press('Tab');
    await workshop.getByRole('button', {name: 'Move corner', exact: true}).click();
    await expect(workshop.locator('.bsp-source-fields')).toHaveAttribute('aria-busy', 'false');
    await save();
    await expect.poll(async () => (await state()).workshop.brushes.at(-1).vertices[index]).toEqual(point);
    const edited = await state();
    expect((await call('quickforge_validate', {document: edited})).valid).toBe(true);
    const changed = edited.workshop.brushes.at(-1);
    const roof = brush.faces.find(f => f.vertices.every(i => brush.vertices[i][2] === 5));
    const halves = changed.faces.filter(f => f.vertices.every(i => roof.vertices.includes(i)));
    expect(halves).toHaveLength(2);
    expect(new Set(halves.flatMap(f => f.vertices))).toEqual(new Set(roof.vertices));
    for (const f of halves) {
      expect(f.vertices).toHaveLength(3);
      expect(f).toEqual({...roof, id: f.id, vertices: f.vertices});
    }
    const expected = structuredClone(source);
    expected.brushes.at(-1).vertices[index] = point;
    const otherFaces = brush.faces.filter(f => f !== roof);
    expect(changed.faces).toHaveLength(otherFaces.length + halves.length);
    expect(changed.faces).toEqual(expect.arrayContaining(otherFaces));
    expected.brushes.at(-1).faces = changed.faces;
    expect(edited.workshop).toEqual(expected);
    await page.keyboard.press('Control+z');
    await save();
    await expect.poll(async () => (await state()).workshop).toEqual(source);
    await page.keyboard.press('Control+y');
    await save();
    await expect.poll(async () => (await state()).workshop).toEqual(expected);
    receipt.corner = {brushId: brush.id, index, point, halves, undoRedo: true, compiled: {}};
    return expected;
  }
  async function editClickedSurface() {
    const source = await state();
    const mesh = await call('quickforge_preview', {document: source});
    await page.getByRole('button', {name: 'Objects & gameplay', exact: true}).click();
    const canvas = page.locator('.forge-viewport canvas');
    await expect(canvas).toHaveAttribute('data-gs-camera', /position/);
    await expect(page.getByText('Current geometry validated', {exact: true})).toBeVisible();
    // Let the newly mounted camera's retained position and orbit target settle
    // before projecting native face centers into the actual viewport.
    await page.waitForTimeout(250);
    const box = await canvas.boundingBox();
    const pose = JSON.parse(await canvas.getAttribute('data-gs-camera'));
    const camera = new PerspectiveCamera(55, box.width / box.height, 0.03, 20000);
    camera.position.fromArray(pose.position);
    camera.quaternion.fromArray(pose.quaternion);
    camera.updateMatrixWorld();
    const surface = page.locator('.forge-source-actions[data-source-face]');
    const candidates = [];
    for (const part of mesh.parts) {
      if (corner && (part.brushId !== 'room-a' || part.faceId !== 'face-5')) continue;
      if (!source.workshop.brushes.some(b => b.id === part.brushId)) continue;
      for (let i = part.indexStart; i < part.indexStart + part.indexCount; i += 3) {
        const vertices = mesh.indices.slice(i, i + 3).map(v => new Vector3().fromArray(mesh.positions, v * 3));
        const center = vertices.reduce((p, v) => p.add(v), new Vector3()).multiplyScalar(1 / 3);
        const normal = vertices[1].clone().sub(vertices[0]).cross(vertices[2].clone().sub(vertices[0]));
        // Extend a wall. Lowering the entire room floor would detach the
        // example's solid ramp and correctly fail the connected-source gate.
        if (Math.abs(normal.clone().normalize().z) > 0.25) continue;
        if (normal.dot(camera.position.clone().sub(center)) <= 0) continue;
        center.project(camera);
        if (Math.abs(center.x) < 0.85 && Math.abs(center.y) < 0.8 && center.z < 1)
          candidates.push({x: box.x + (center.x + 1) * box.width / 2, y: box.y + (1 - center.y) * box.height / 2});
      }
    }
    expect(candidates.length).toBeGreaterThan(0);
    receipt.surfacePointerTrial = {pose, box, candidateCount: candidates.length, attempts: []};
    for (const point of candidates) {
      await page.mouse.click(point.x, point.y);
      await page.waitForTimeout(80);
      receipt.surfacePointerTrial.attempts.push({...point, selected: await surface.isVisible()});
      if (await surface.isVisible()) break;
    }
    await expect(surface).toBeVisible();
    const face = await surface.getAttribute('data-source-face');
    await page.screenshot({path: path.join(root, 'clicked-editable-surface.png')});
    await page.getByLabel('Edit selected source geometry').selectOption('face');
    const workshop = page.getByLabel('Native BSP Workshop');
    await expect(workshop).toHaveAttribute('data-selected-face', face);
    await expect(workshop).toHaveAttribute('data-geometry-tool', 'face');
    const brushId = await workshop.getAttribute('data-selected-brush');
    if (corner) expect([brushId, face]).toEqual(['room-a', 'face-5']);
    expect(source.workshop.brushes.find(b => b.id === brushId)?.faces.some(f => f.id === face)).toBe(true);
    await page.getByRole('button', {name: 'Extrude face', exact: true}).click();
    await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
    await save();
    await expect.poll(async () => (await state()).workshop.brushes.length).toBe(source.workshop.brushes.length + 1);
    const extruded = await state();
    receipt.clickedSurfaceEditing = {brushId, faceId: face, sourceBrushes: source.workshop.brushes.length,
      extrudedBrushes: extruded.workshop.brushes.length, source: extruded.workshop, nativeCompilationVerified: false};
    return source.workshop;
  }
  let beforeExtrusion;
  if (a.length === 5) {
    const details = page
      .locator('.bsp-source-fields details')
      .filter({ has: page.locator('summary', { hasText: 'Halo material paths & player starts' }) });
    await details.locator(':scope > summary').click();
    const shader = page.getByRole('textbox', { name: 'Shader path surface', exact: true });
    await shader.fill('levels/test/tutorial/shaders/example_tutorial_metal_floor');
    await shader.press('Tab');
    await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
    const sky = details.getByLabel('Halo sky tag',{exact:true});
    await sky.fill('levels/test/bloodgulch/bloodgulch');
    await sky.press('Tab');
    await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
    await details.locator(':scope > summary').click();
    const portals = page
      .locator('.bsp-source-fields details')
      .filter({ has: page.locator('summary', { hasText: 'Doorway portal' }) });
    await portals.locator(':scope > summary').click();
    await page.getByRole('button', { name: 'Add exact doorway portal', exact: true }).click();
    await expect(page.locator('.bsp-workshop footer')).toContainText('1 authored portals');
    const doorX = page.getByRole('spinbutton', { name: 'Doorway X', exact: true });
    await doorX.fill('20');
    await doorX.press('Tab');
    await page.getByRole('button', { name: 'Add exact doorway portal', exact: true }).click();
    await expect(page.locator('.bsp-workshop footer')).toContainText('2 authored portals');
    await save();
    beforeExtrusion = await editClickedSurface();
    const reshaped = corner ? await raiseOuterCorner(await setLocalTiling(receipt.clickedSurfaceEditing.source)) : undefined;
    const started = Date.now();
    await expect(page.getByRole('button', { name: 'Build map', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Build map', exact: true }).click();
    await expect
      .poll(async () => (await call('quickforge_build_report', { projectId: created.project.id }))?.status, {
        timeout: 180000,
        intervals: [1000],
      })
      .toBe('validated');
    const compiled = await call('quickforge_build_report', { projectId: created.project.id });
    receipt.nativeBuild = { durationMs: Date.now() - started, ...compiled };
    if (corner) expect(compiled.current).toBe(true);
    receipt.clickedSurfaceEditing.nativeOutputSha256 = await hash(compiled.build.output);
    const imported = await call('import_paths', { paths: [compiled.build.output] });
    const textureSource = imported.find((p) => p.inspection?.header.version === 13);
    expect(textureSource).toBeTruthy();
    const authored = await call('quickforge_preview', {document: await state()});
    const bounds = positions => [0, 1, 2].map(axis => {
      let lo = Infinity, hi = -Infinity;
      for (let i = axis; i < positions.length; i += 3) {lo = Math.min(lo, positions[i]); hi = Math.max(hi, positions[i]);}
      return [lo, hi];
    });
    const expectedBounds = bounds(authored.positions);
    const nativeBounds = {};
    for (const [name, mesh] of [['collision', textureSource.inspection.mesh], ['render', textureSource.inspection.renderMesh]]) {
      expect(mesh?.indices.length).toBeGreaterThan(0);
      nativeBounds[name] = bounds(mesh.positions);
      if (corner) {
        const vertex = mesh.indices.find(i => receipt.corner.point.every((v, k) =>
          Math.abs(mesh.positions[3 * i + k] - v) < 0.001));
        expect(vertex, name + ' must reference the raised outer corner').toBeDefined();
        receipt.corner.compiled[name] = Array.from(mesh.positions.slice(3 * vertex, 3 * vertex + 3));
      }
      for (let axis = 0; axis < 3; axis++) for (let end = 0; end < 2; end++)
        expect(nativeBounds[name][axis][end]).toBeCloseTo(expectedBounds[axis][end], 3);
    }
    receipt.clickedSurfaceEditing.nativeCompilationVerified = true;
    receipt.clickedSurfaceEditing.compiledBoundsReadback = {expectedBounds, ...nativeBounds};
    receipt.compiledTextureSource = textureSource.project.source.sha256;
    await page.reload();
    await page
      .locator('.map-card')
      .filter({ has: page.getByRole('heading', { name: created.project.title, exact: true }) })
      .click();
    if (corner) {
      await expect(page.getByLabel('Native BSP Workshop')).toBeVisible();
      expect((await state()).workshop).toEqual(reshaped);
      receipt.corner.reopened = true;
    }
    const sources = page
      .locator('.bsp-source-fields details')
      .filter({ has: page.locator('summary', { hasText: 'Halo material paths & player starts' }) });
    await sources.locator(':scope > summary').click();
    await page
      .getByRole('combobox', { name: 'Workshop texture source', exact: true })
      .selectOption(textureSource.project.id);
    await expect.poll(async () => Number(await page.getByLabel('Native BSP Workshop').getAttribute('data-textures')),
      {timeout: 60000}).toBeGreaterThan(0);
    receipt.compiledMaterialPreviews = Number(await page.getByLabel('Native BSP Workshop').getAttribute('data-textures'));
    receipt.exactCompiledTextureRendered = true;
    await sources.locator(':scope > summary').click();
  }
  else beforeExtrusion = await editClickedSurface();
  if (corner) {
    const tiled = structuredClone(receipt.clickedSurfaceEditing.source);
    delete tiled.brushes.at(-1).worldUv;
    for (const expected of [tiled, receipt.clickedSurfaceEditing.source]) {
      await page.keyboard.press('Control+z');
      await save();
      await expect.poll(async () => (await state()).workshop).toEqual(expected);
    }
    receipt.corner.tilingSurvivedReopenAndUndo = true;
  }
  await page.keyboard.press('Control+z');
  await save();
  await expect.poll(async () => (await state()).workshop).toEqual(beforeExtrusion);
  receipt.clickedSurfaceEditing.oneActionUndo = true;
  await page.screenshot({ path: path.join(root, 'workshop-four-views.png') });
  await page.reload();
  await page
    .locator('.map-card')
    .filter({ has: page.getByRole('heading', { name: created.project.title, exact: true }) })
    .click();
  await expect(page.getByLabel('Native BSP Workshop')).toBeVisible();
  const final = await state();
  expect(final.workshop.brushes).toEqual(before.workshop.brushes);
  expect(final.workshop.portals.length).toBe(a.length === 5 ? 2 : 0);
  receipt.reopenPreservesTopology = true;
  receipt.geometry = valid;
  receipt.pageErrors = errors;
  expect(errors).toEqual([]);
  receipt.complete = true;
  await fs.writeFile(path.join(root, 'acceptance.json'), JSON.stringify(receipt, null, 2));
  console.log(
    'PASS real Workshop four views, native geometry, history, clipping, corruption rejection and reopen',
  );
  }
} catch (e) {
  receipt.error = String(e);
  receipt.stack = e.stack;
  receipt.pageErrors = errors;
  await page?.screenshot({ path: path.join(root, 'failure.png') }).catch(() => {});
  await fs.writeFile(path.join(root, 'failure.json'), JSON.stringify(receipt, null, 2));
  throw e;
} finally {
  await browser?.close();
  child.kill();
}
