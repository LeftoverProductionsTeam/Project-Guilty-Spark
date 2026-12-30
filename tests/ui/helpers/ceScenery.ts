import { expect, type Page } from '@playwright/test';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { MapInspection, MeshData, OpenProject } from '../../../src/types';
import { chooseTool, revealPagedControl } from './navigation.ts';

const wedge = { name: 'static_wedge.obj', triangles: 8, scale: [1, 1, 1] };
const pad = { name: 'landing_pad.obj', triangles: 12, scale: [2, 2, 1] };
const glbPad = { ...pad, name: 'landing_pad.glb' };
const padMaterial = 'example_tutorial_metal_floor';
// A fixed local CE spectator faces +X. Frame the textured face using
// the exported OBJ corner data, without changing any source vertices.
export function signCameraPose(obj: Buffer) {
  const lines=obj.toString('utf8').split(/\r?\n/);
  const stream=(prefix:string)=>lines.filter(s=>s.startsWith(prefix)).map(s=>s.trim().split(/\s+/).slice(1).map(Number));
  const points=stream('v '), normals=stream('vn '), uv=stream('vt ');
  let best=0, normal:number[]=[];
  for(const line of lines.filter(s=>s.startsWith('f '))){
    const face=line.trim().split(/\s+/).slice(1).map(v=>v.split('/').map(s=>Number(s)-1));
    const [a,b,c]=face.map(([,i])=>uv[i]);
    if(!a||!b||!c)continue;
    const area=Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]));
    const n=normals[face[0][2]];
    if(area>best&&n&&Math.abs(n[2])<.1){best=area;normal=n;}
  }
  if(!(best>.01))throw Error('Cannot identify a textured vertical sign face');
  const vertices=points.filter((_,i)=>normals[i]?.reduce((dot,n,k)=>dot+n*normal[k],0)>.99);
  const yaw=Math.atan2(normal[1],-normal[0]);
  const axis=(k:number)=>vertices.map(p=>p[k]);
  const center=[0,1,2].map(k=>(Math.min(...axis(k))+Math.max(...axis(k)))/2);
  const height=Math.max(...axis(2))-Math.min(...axis(2));
  const round=(v:number)=>Number(v.toFixed(4));
  return {x:round(66+Math.max(.85,height*1.5)-center[0]*Math.cos(yaw)+center[1]*Math.sin(yaw)),
    y:round(-120-center[0]*Math.sin(yaw)-center[1]*Math.cos(yaw)),z:round(4.62-center[2]),yaw:round(yaw*180/Math.PI)};
}
type ExtraModel = { view?:ReturnType<typeof signCameraPose>; file: string; x: number; slot: string; importedNatively?: boolean; copiedFrom?: string; modelZip?: Buffer; modelObj?: Buffer };
const shader = 'scenery/rocks/boulder_doublewide/shaders/boulder_doublewide';
// A normalized filename would conflate these two authored material slots.
const signShader = 'scenery/spark_art/gs_ccc6e114425f0928768a4e69cc9e8f8d_art_6';
const secondPad = {material:padMaterial.replaceAll('_',' '), shader:'scenery/rocks/boulder/shaders/boulder'};
// Only the single-player recorded-view fixture needs a repeatable random spawn.
// Derive heading and position from the original CE inspection, never the edited scene.
export function padReference(objects: MapInspection['objects']) {
  const candidates = objects.filter(o => o.kind === 'Player spawn' &&
    Math.hypot(o.position[0]-98.6586, o.position[1]+149.6533) < .002);
  expect(candidates).toHaveLength(1);
  return candidates[0];
}
const seamX = 16.33;
export const padSeamX = 66 + pad.scale[0] * seamX;
const normalize = (path: string) => path.replaceAll('\\', '/').toLowerCase();
const display = (value: number) => Number(value.toPrecision(7)).toString();
const targetTriangles = 1024;
const switchPixels = 192;
const subdivisions = 32;
const originalTriangles = 4 * subdivisions ** 2 + 8 * subdivisions;

/** Split the existing pad shell at the camera. Share the cut positions,
 * restart the UVs on each half, and retain distinct normals at hard edges.
 * The two cut faces are omitted so there is only one closed collision hull. */
export function groupedPadObj(raw: string) {
  const lines = raw.trim().split(/\r?\n/);
  const vertices = lines.filter(line => line.startsWith('v '));
  const uv = lines.filter(line => line.startsWith('vt '));
  const faces = lines.filter(line => line.startsWith('f '));
  if (vertices.length !== 8 || uv.length !== 4 || faces.length !== 12)
    throw Error('Expected the original twelve-triangle landing pad.');
  const cut = [-.25,0].flatMap(z => [-29,29].map(y => 'v ' + seamX + ' ' + y + ' ' + z));
  const normals = ['0 0 -1','0 0 1','0 -1 0','1 0 0','0 1 0','-1 0 0'];
  const result = [...vertices, ...cut, ...uv, ...normals.map(n => 'vn ' + n)];
  for (const [side, indices] of [[1,9,10,4,5,11,12,8],[9,2,3,10,11,6,7,12]].entries()) {
    result.push('usemtl ' + (side ? secondPad.material : padMaterial));
    for (const [i,face] of faces.entries()) {
      const plane = Math.floor(i / 2);
      if (plane === (side ? 5 : 3)) continue;
      result.push(face.replace(/(\d+)\/(\d+)/g, (_,v,t) => [indices[Number(v)-1],t,plane+1].join('/')));
    }
  }
  return result.join('\n') + '\n';
}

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
  return [...Array.from(vertices.keys(), p=>'v '+p), ...uvs, ...normals, 'usemtl '+padMaterial, ...faces, ''].join('\n');
}

/** Encode the same closed pad as a single indexed glTF primitive without a renderer. */
export function highPolyPadGlb(): Uint8Array {
  const points: number[][] = [], normals: number[][] = [], uvs: number[][] = [];
  const vertices = new Map<string, number>(), indices: number[] = [];
  const positions: number[] = [], directions: number[] = [], coords: number[] = [];
  for (const line of highPolyPad().split('\n')) {
    const [kind, ...values] = line.split(' ');
    if (kind === 'v') points.push(values.map(Number));
    if (kind === 'vn') normals.push(values.map(Number));
    if (kind === 'vt') uvs.push(values.map(Number));
    if (kind !== 'f') continue;
    for (const tuple of values) {
      // glTF has one index per corner. Share identical tuples without welding hard edges.
      if (!vertices.has(tuple)) {
        vertices.set(tuple, vertices.size);
        const [p, t, n] = tuple.split('/').map(value => Number(value) - 1);
        const [x, y, z] = points[p], [i, j, k] = normals[n], [u, v] = uvs[t];
        positions.push(x * 3.048, z * 3.048, -y * 3.048);
        directions.push(i, k, -j);
        coords.push(u, 1 - v);
      }
      indices.push(vertices.get(tuple)!);
    }
  }
  if (indices.length !== originalTriangles * 3 || vertices.size > 65535) throw Error('Unexpected pad topology.');
  const bin = Buffer.alloc(vertices.size * 32 + indices.length * 2);
  const bufferViews: { buffer:number; byteOffset:number; byteLength:number; target:number }[] = [];
  let offset = 0;
  for (const stream of [positions, directions, coords, indices]) {
    const start = offset;
    for (const value of stream) {
      offset = stream === indices ? bin.writeUInt16LE(value, offset) : bin.writeFloatLE(value, offset);
    }
    bufferViews.push({ buffer:0, byteOffset:start, byteLength:offset-start, target:stream === indices ? 34963 : 34962 });
  }
  const bounds = [0, 1, 2].map(axis => positions.filter((_, i) => i % 3 === axis).map(Math.fround));
  const json = Buffer.from(JSON.stringify({
    asset:{version:'2.0'}, scene:0, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    materials:[{name:padMaterial}],
    meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2}, indices:3, material:0}]}],
    buffers:[{byteLength:bin.length}], bufferViews,
    accessors:[
      {bufferView:0, componentType:5126, count:vertices.size, type:'VEC3',
        min:bounds.map(axis => Math.min(...axis)), max:bounds.map(axis => Math.max(...axis))},
      {bufferView:1, componentType:5126, count:vertices.size, type:'VEC3'},
      {bufferView:2, componentType:5126, count:vertices.size, type:'VEC2'},
      {bufferView:3, componentType:5123, count:indices.length, type:'SCALAR'},
    ],
  }));
  const jsonSize = Math.ceil(json.length / 4) * 4;
  const glb = Buffer.alloc(28 + jsonSize + bin.length, 0x20);
  glb.write('glTF', 0);
  glb.writeUInt32LE(2, 4);
  glb.writeUInt32LE(glb.length, 8);
  glb.writeUInt32LE(jsonSize, 12);
  glb.write('JSON', 16);
  json.copy(glb, 20);
  glb.writeUInt32LE(bin.length, 20 + jsonSize);
  glb.write('BIN\0', 24 + jsonSize);
  bin.copy(glb, 28 + jsonSize);
  return glb;
}

async function fileHash(path: string) {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

async function savedScenery(main: Page, opened: OpenProject, sourceSha256: string, platform: boolean, revision: boolean, reduced = false, glbPath?: string, extra?: ExtraModel, lod = false, grouped = false) {
  const projectId = opened.project.id;
  const material = extra?.slot ?? padMaterial;
  const fixture = extra ? {...pad,name:normalize(extra.file).split('/').at(-1)!,scale:[1,1,1]} : glbPath ? glbPad : platform ? pad : wedge;
  const project = await main.evaluate(async id => {
    const opened: OpenProject = await (window as any).__TAURI_INTERNALS__.invoke('open_project', { id });
    return opened.project;
  }, projectId);
  const assets = project.assets.filter(a => glbPath || extra ? a.name === fixture.name : a.sha256 === sourceSha256);
  expect(assets).toHaveLength(1);
  const [original] = assets;
  const originalSha256 = original.sha256;
  const converted = glbPath ?? (extra?.copiedFrom ? undefined : extra?.file);
  if(extra?.copiedFrom){
    const obj=await readFile(original.path,'utf8');
    expect(createHash('sha256').update(obj).digest('hex')).toBe(originalSha256);
    expect(obj).toContain('# end-spark-dds\n# Halo 2 MCC map SHA-256 '+extra.copiedFrom+'\n');
    const encoded=obj.split('# end-spark-dds')[0].split('\n').slice(1).map(row=>row.slice(2)).join('');
    expect(createHash('sha256').update(Buffer.from(encoded,'base64').subarray(128)).digest('hex'))
      .toBe('ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312');
    expect(obj).toMatch(/^# Bitmap e2e000ca image 1 payload SHA-256 ccc6e114425f0928768a4e69cc9e8f8da5f1823188d8caf10b82b4288c0b0312$/m);
    expect(obj.match(/^#\|f /gm)).toHaveLength(24);
    let current='';
    const counts:Record<string,number>={};
    for(const line of obj.split('\n')){
      if(line.startsWith('#|usemtl '))current=line.slice(9);
      if(line.startsWith('#|f '))counts[current]=(counts[current]??0)+1;
    }
    expect(counts).toEqual({collision:12,collision_ice:12});
  }
  if (converted) {
    expect(await fileHash(converted)).toBe(sourceSha256);
    expect(originalSha256).not.toBe(sourceSha256);
    expect(original.path).toMatch(/\.obj$/i);
    const firstLine = (await readFile(original.path, 'utf8')).split('\n', 1)[0];
    expect(firstLine).toBe('# Spark static ' + fixture.name.split('.').at(-1) + ' source SHA-256 ' + sourceSha256);
  }
  expect(original).toMatchObject({ kind:'obj', name:fixture.name, triangles:extra?.copiedFrom ? 24 : grouped ? 20 : reduced ? originalTriangles : fixture.triangles,
    hasUvs:true, materials:grouped ? [material, secondPad.material] : [material] });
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
  const selectedShader=extra?.copiedFrom ? signShader : shader;
  expect(project.ceSceneryMaterials?.[asset.id]).toEqual({ [material]: selectedShader,
    ...(grouped ? {[secondPad.material]:secondPad.shader} : {}) });
  const pair = lod ? {nearAssetId:original.id, nearSha256:originalSha256, farSha256:asset.sha256, switchPixels} : undefined;
  if (pair) expect(project.ceSceneryLods).toEqual({[asset.id]:pair});
  const placements = project.scene.filter(o => o.assetId === asset.id);
  expect(placements).toHaveLength(1);
  const [object] = placements;
  expect(object).toMatchObject({ kind: 'Workshop mesh', visible: true, scale:fixture.scale });
  if(extra?.copiedFrom){
    expect(object.rotation[0]).toBeCloseTo(extra.view ? extra.view.yaw*Math.PI/180 : -1.365340,5);
    expect(object.rotation.slice(1)).toEqual([0,0]);
  }else expect(object.rotation).toEqual([0,0,0]);
  if (extra) [extra.x,extra.view?.y??-120,extra.view?.z??8].forEach((v,i)=>expect(object.position[i]).toBeCloseTo(v,4));
  if (platform) {
    expect(object.position).toEqual([66, -120, revision ? 5 : 4]);
    const starts = opened.inspection!.objects.filter(o => o.kind === 'Player spawn');
    expect(starts.length).toBeGreaterThan(1);
    const reference = process.env.SPARK_QA_SIGN_VIEW==='1'||process.env.SPARK_QA_SIGN_PAIR==='1' ? {position:[66,-120],rotation:[0,0,0]} :
      process.env.SPARK_LIFECYCLE_CE_SURFACE_VIEW === '1' ? padReference(starts) : null;
    const pairSource = process.env.SPARK_QA_SIGN_PAIR==='1' ? await readFile(opened.project.source!.preservedPath) : null;
    const shifted = project.scene.filter(o => o.kind === 'Player spawn');
    expect(shifted).toHaveLength(starts.length);
    for (const start of starts) {
      const saved = shifted.find(o => o.id === start.id);
      if (!saved) throw Error('Missing player start ' + start.id);
      const team = pairSource?.readUInt16LE(start.sourceOffset!+16);
      expect(saved.position.slice(0, 2)).toEqual(pairSource ? [66,team===1?-150:-120] : (reference ?? start).position.slice(0, 2));
      expect(saved.position[2]).toBeCloseTo(pairSource||process.env.SPARK_QA_SIGN_VIEW==='1'?7:start.position[2] + 6, 4);
      expect(saved.rotation).toEqual((reference ?? start).rotation);
    }
  }
  return { projectId, assetId: asset.id, objectId: object.id, assetSha256:asset.sha256, material, shader:selectedShader, triangles:asset.triangles, platform,
    ...(pair ? {lod:pair} : {}),
    reduction: reduced ? {originalAssetId:original.id,originalSha256,originalTriangles,targetTriangles,
      ...(glbPath ? {sourceSha256} : {})} : undefined,
    position: object.position, scale: object.scale };
}

/** Rebind through the shared shader, then prove the saved bitmap and resident viewport image agree. */
async function editPadBitmap(main: Page, opened: OpenProject, revision: boolean, shaderId: number, slot = padMaterial) {
  const path = revision ? 'weapons/flag/bitmaps/flags_blue' : 'weapons/flag/bitmaps/flag_red';
  const bitmap = opened.inspection!.tags.filter(tag => tag.class==='bitm' && normalize(tag.path)===path);
  expect(bitmap).toHaveLength(1);
  const edit = main.getByRole('button',{name:'Edit shared shader for '+slot, exact:true});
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

/** Both boards use the same placed asset. Only the first sets the shader and
 * detail pair, so the second must inherit them from the project. */
export async function editLodBoards(main: Page, opened: OpenProject, nearAssetId: string, farAssetId: string) {
  const positions = [[67.8, -120.68, 4.6], [71.4, -117.96, 4.6]];
  const objectIds: string[] = [];
  const read = () => main.evaluate(async id => {
    const saved: OpenProject = await (window as any).__TAURI_INTERNALS__.invoke('open_project', {id});
    return saved.project;
  }, opened.project.id);
  const initial = await read();
  const far = initial.assets.find(a => a.id === farAssetId);
  const near = initial.assets.find(a => a.id === nearAssetId);
  if (!far || !near) throw Error('Both sign models must be in this project before placement.');
  expect(far).toMatchObject({name:'far_sign.obj', kind:'obj', hasUvs:true, materials:[padMaterial]});
  expect(near).toMatchObject({name:'near_sign.obj', kind:'obj', hasUvs:true, materials:[padMaterial]});
  expect(near.triangles).toBeGreaterThan(far.triangles);
  expect(initial.scene.some(o => o.assetId === farAssetId || o.assetId === nearAssetId)).toBe(false);
  const shaders = opened.inspection!.tags.filter(t => !t.external && t.class === 'soso' && normalize(t.path) === shader);
  expect(shaders).toHaveLength(1);

  await chooseTool(main, 'Level editor');
  const library = main.locator('.viewport-asset-library:visible');
  const outliner = main.getByRole('complementary', {name:'World Outliner', exact:true});
  const details = main.locator('.world-inspector-selection');
  const group = details.getByRole('group', {name:'CE scenery materials', exact:true});
  const surface = group.getByRole('combobox', {name:'Halo shader for '+padMaterial, exact:true});
  const model = group.getByRole('combobox', {name:'Near model', exact:true});
  const pixels = group.getByRole('spinbutton', {name:'Switch size (pixels)', exact:true});
  for (const position of positions) {
    if (!await library.isVisible()) {
      const shelf = main.locator('.level-drawer-rail-bottom').getByRole('button', {name:'Asset Library', exact:true});
      await expect(shelf).toBeAttached({timeout:15000});
      if (await shelf.getAttribute('aria-expanded') === 'false') await shelf.click();
    }
    const search = library.getByRole('searchbox', {name:'Search loaded assets'});
    await search.fill(far.name);
    const add = library.getByRole('button', {name:'Add '+far.name+' at view', exact:true});
    await expect(add).toBeEnabled({timeout:30000});
    await add.click();
    await search.clear();
    const shortcut = main.getByRole('button', {name:'World Outliner', exact:true});
    await expect(shortcut).toBeAttached();
    if (await shortcut.getAttribute('aria-expanded') === 'false') await shortcut.click();
    await outliner.getByLabel('Search scene objects').fill(far.name);
    const rows = outliner.locator('.object-row[data-asset-id="' + farAssetId + '"]');
    await expect(rows).toHaveCount(objectIds.length + 1, {timeout:30000});
    const ids = await rows.evaluateAll(elements => elements.map(row => row.getAttribute('data-object-id')));
    const fresh = ids.filter(id => id && !objectIds.includes(id));
    expect(fresh).toHaveLength(1);
    const objectId = fresh[0];
    if (!objectId) throw Error('The new sign is missing its placement ID.');
    const name = outliner.locator('.object-row[data-object-id="' + objectId + '"] button.object-name');
    await name.click();
    await expect(name).toHaveAttribute('aria-pressed','true');
    await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
    await expect(group).toHaveAttribute('data-asset-id', farAssetId);
    if (!objectIds.length) {
      await revealPagedControl(surface);
      await expect(surface).toHaveValue('');
      await surface.selectOption(shader);
      await revealPagedControl(model);
      await expect(model).toHaveValue('');
      await model.selectOption(nearAssetId);
      await revealPagedControl(pixels);
      await pixels.fill('230');
      await pixels.press('Enter');
    }
    await expect(surface).toHaveValue(shader);
    await expect(model).toHaveValue(nearAssetId);
    await expect(pixels).toHaveValue('230');
    for (const [i, axis] of ['X','Y','Z'].entries()) {
      const field = details.getByRole('spinbutton', {name:'Position '+axis, exact:true});
      await revealPagedControl(field);
      await field.fill(String(position[i]));
      await field.press('Enter');
      await expect(field).toHaveValue(display(position[i]));
    }
    objectIds.push(objectId);
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', {timeout:30000});
  const artwork = await editPadBitmap(main, opened, false, shaders[0].id);
  const saved = await read();
  expect(saved.scene.filter(o => o.assetId === farAssetId)).toHaveLength(2);
  expect(saved.scene.some(o => o.assetId === nearAssetId)).toBe(false);
  for (const [i, id] of objectIds.entries()) {
    expect(saved.scene.find(o => o.id === id)).toMatchObject({
      assetId:farAssetId, kind:'Workshop mesh', visible:true,
      position:positions[i], rotation:[0,0,0], scale:[1,1,1],
    });
  }
  expect(saved.ceSceneryMaterials?.[farAssetId]).toEqual({[padMaterial]:shader});
  expect(saved.ceSceneryLods?.[farAssetId]).toEqual({
    nearAssetId, nearSha256:near.sha256, farSha256:far.sha256, switchPixels:230,
  });
  expect(saved.tagEdits).toContainEqual({tagId:artwork.tagId, fieldKey:artwork.fieldKey, value:artwork.value});
  return {objectIds, artwork};
}

/** The caller owns the reviewed CE target, reopening the project and the two Play sessions. */
export async function editCeScenery(main: Page, opened: OpenProject, revision = false, platform = false, artPad?: string, highPolyPath?: string, extra?: ExtraModel, lod = false, grouped = false) {
  if (grouped && (!platform || !artPad || highPolyPath || extra || lod))
    throw Error('The grouped pad requires a dedicated two-material landing_pad.obj.');
  if (highPolyPath && (!platform || artPad)) throw Error('The reduced pad requires platform mode without bitmap swaps.');
  const glbPath = highPolyPath && normalize(highPolyPath).split('/').at(-1) === glbPad.name ? highPolyPath : undefined;
  if (lod && (!glbPath || extra)) throw Error('The near model check requires the reduced GLB pad.');
  const material = extra?.slot ?? padMaterial;
  const name = extra ? normalize(extra.file).split('/').at(-1)! : (glbPath ? glbPad : platform ? pad : wedge).name;
  const fixture = extra?.file ?? highPolyPath ?? artPad ?? fileURLToPath(new URL('../../../crates/spark-core/tests/fixtures/' + name, import.meta.url));
  const sourceSha256 = extra?.copiedFrom ?? await fileHash(fixture);
  const shaders = opened.inspection?.tags.filter(tag => !tag.external && ['soso', 'senv'].includes(tag.class) &&
    normalize(tag.path).split('/').at(-1) === 'boulder_doublewide');
  if (shaders?.length !== 1 || normalize(shaders[0].path) !== shader || shaders[0].class !== 'soso') {
    throw Error('Expected the unique Blood Gulch boulder_doublewide model shader.');
  }
  const other = grouped ? opened.inspection!.tags.filter(tag => !tag.external && tag.class==='soso' && normalize(tag.path)===secondPad.shader) : [];
  if (grouped) expect(other).toHaveLength(1);
  const before = revision ? await savedScenery(main, opened, sourceSha256, platform, false, !!highPolyPath, glbPath, undefined, lod, grouped) : null;
  if (!revision) {
    await chooseTool(main, 'Level editor');
    const library = main.locator('.viewport-asset-library:visible');
    if (!await library.isVisible()) {
      const shelf = main.locator('.level-drawer-rail-bottom').getByRole('button', { name: 'Asset Library', exact: true });
      await expect(shelf).toBeAttached({ timeout: 15000 });
      if (await shelf.getAttribute('aria-expanded') === 'false') await shelf.click();
    }
    await expect(library.getByRole('button', { name: /^Import (?:OBJ )?model$/ })).toBeEnabled({ timeout: 30000 });
    if (extra?.copiedFrom) {
      const place=library.getByRole('button',{name:'Place copied model',exact:true});
      await place.click();
      await expect(place).toHaveCount(0,{timeout:30000});
    } else if (extra?.importedNatively) {
      const search = library.getByRole('searchbox', {name:'Search loaded assets'});
      await search.fill(name);
      const add = library.getByRole('button', {name:'Add '+name+' at view', exact:true});
      await expect(add).toBeEnabled({timeout:30000});
      await add.click();
      await search.clear();
    } else {
      // Supply the OS file-drop payload at the same boundary as App.onDragDropEvent.
      // World must claim the hit and invoke the real native import through App.importAsset.
      const claimed = await main.locator('[data-testid="viewport"]:visible').evaluate((viewport, file) => {
        const rect = viewport.getBoundingClientRect();
        return !window.dispatchEvent(new CustomEvent('guilty-spark-asset-file-drop', {
          cancelable: true, detail: { paths: [file], x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
        }));
      }, fixture);
      expect(claimed, 'The Level Editor must accept the model drop inside its viewport').toBe(true);
    }
  }

  const shortcut = main.getByRole('button', { name: 'World Outliner', exact: true });
  await expect(shortcut).toBeAttached();
  if (await shortcut.getAttribute('aria-expanded') === 'false') await shortcut.click();
  const outliner = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  const search = outliner.getByLabel('Search scene objects');
  await search.fill(name);
  const row = outliner.locator('.object-row[data-asset-id]').filter({ hasText: name });
  await expect(row).toHaveCount(1, { timeout: 30000 });
  if(extra?.modelZip&&!revision){
    const firstAsset=await row.getAttribute('data-asset-id');
    expect(firstAsset).toBeTruthy();
    await search.blur();
    await main.keyboard.press('Control+z');
    await expect(row).toHaveCount(0);
    const library=main.locator('.viewport-asset-library:visible');
    if(!await library.isVisible())await main.getByRole('button',{name:'Asset Library',exact:true}).first().click();
    const file={name:'sign.zip',mimeType:'application/zip',buffer:extra.modelZip};
    const picker=library.getByLabel('Choose a Spark model ZIP or OBJ',{exact:true});
    const options=library.getByRole('group',{name:'Place Spark model'});
    await expect(library.getByRole('button',{name:'Import Spark model',exact:true})).toBeEnabled();
    if(extra.modelObj){
      const obj={name:'renamed.obj',mimeType:'text/plain',buffer:extra.modelObj};
      await picker.setInputFiles({...obj,buffer:obj.buffer.subarray(0,-8)});
      await expect(library.getByRole('alert').filter({hasText:'changed or is incomplete'})).toBeVisible();
      await expect(options).toHaveCount(0);
      await expect(row).toHaveCount(0);
      await picker.setInputFiles(obj);
      await options.getByRole('button',{name:/^Saved position and rotation \(-13\.63, 29\.58, -3\.06\)/}).click();
      await expect(row).toHaveCount(1,{timeout:30000});
      await expect(row).toHaveAttribute('data-asset-id',firstAsset!);
      await main.keyboard.press('Control+z');
      await expect(row).toHaveCount(0);
    }
    await picker.setInputFiles(file);
    await options.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(options).toHaveCount(0);
    await expect(row).toHaveCount(0);
    await picker.setInputFiles(file);
    await options.getByRole('button',{name:'View center with saved rotation',exact:true}).click();
    await expect(row).toHaveCount(1,{timeout:30000});
    await expect(row).toHaveAttribute('data-asset-id',firstAsset!);
    await main.keyboard.press('Control+z');
    await expect(row).toHaveCount(0);
    await main.keyboard.press('Control+y');
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute('data-asset-id',firstAsset!);
  }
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
  if(extra?.copiedFrom&&!before){
    const display=main.getByLabel('Viewport display mode',{exact:true});
    const previous=await display.inputValue();
    await display.selectOption('collision');
    try{
      await expect(main.locator('.viewport-label').filter({hasText:'Gold outline · 24 collision triangles'})).toBeVisible({timeout:15000});
    }finally{await display.selectOption(previous);}
  }
  const choice = group.getByRole('combobox', { name: 'Halo shader for ' + material, exact: true });
  const field = (label: string) => details.getByRole('spinbutton', { name: label, exact: true });
  const near = group.getByRole('combobox', { name:'Near model', exact:true });
  const cutoff = group.getByRole('spinbutton', { name:'Switch size (pixels)', exact:true });
  if (lod && before) {
    await revealPagedControl(near);
    await expect(near).toHaveValue(before.lod!.nearAssetId);
    await expect(cutoff).toHaveValue(String(switchPixels));
  }
  if (!before) {
    await revealPagedControl(choice);
    const initialShader=extra?.copiedFrom?signShader:'';
    await expect(choice).toHaveValue(initialShader);
    await choice.selectOption(shader);
    await expect(choice).toHaveValue(shader);
    await choice.blur();
    await main.keyboard.press('Control+z');
    await expect(choice).toHaveValue(initialShader);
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
      if (lod) {
        await revealPagedControl(near);
        await expect(near).toHaveValue('');
        await expect(cutoff).toHaveCount(0);
        await near.selectOption(originalId);
        await expect(near).toHaveValue(originalId);
        await expect(cutoff).toHaveValue('128');
        await near.blur();
        await main.keyboard.press('Control+z');
        await expect(near).toHaveValue('');
        await expect(cutoff).toHaveCount(0);
        await checkCopy(assetId);
        await main.keyboard.press('Control+y');
        await expect(near).toHaveValue(originalId);
        await expect(cutoff).toHaveValue('128');
        await revealPagedControl(cutoff);
        await cutoff.fill(String(switchPixels));
        await cutoff.press('Enter');
        await expect(cutoff).not.toBeFocused();
        await expect(cutoff).toHaveValue(String(switchPixels));
        await main.keyboard.press('Control+z');
        await expect(cutoff).toHaveValue('128');
        await main.keyboard.press('Control+y');
        await expect(cutoff).toHaveValue(String(switchPixels));
        await expect(near).toHaveValue(originalId);
        await checkCopy(assetId);
      }
    }
    if (platform || extra) {
      for (const [label, value] of Object.entries(extra ? {
        'Position X': extra.x, 'Position Y': extra.view?.y??-120, 'Position Z': extra.view?.z??8,
        ...(extra.view?{'Rotation Yaw':extra.view.yaw}:{}),
      } : {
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
  if (grouped) {
    const right = group.getByRole('combobox',{name:'Halo shader for '+secondPad.material,exact:true});
    await revealPagedControl(right);
    if (!before) {
      await expect(right).toHaveValue('');
      await right.selectOption(secondPad.shader);
      await right.blur();
      await expect(right).toHaveValue(secondPad.shader);
      await main.keyboard.press('Control+z');
      await expect(right).toHaveValue('');
      await expect(choice).toHaveValue(shader);
      await main.keyboard.press('Control+y');
    }
    await expect(right).toHaveValue(secondPad.shader);
    await revealPagedControl(choice);
  }
  await expect(choice).toHaveValue(shader);
  if(extra?.copiedFrom){
    await group.getByRole('button',{name:'Preview copied texture',exact:true}).click();
    const clear=group.getByRole('button',{name:'Clear preview',exact:true});
    await expect(clear).toBeVisible();
    await clear.click();
    await expect(clear).toHaveCount(0);
    const useSaved=group.getByRole('button',{name:'Use saved texture in CE build',exact:true});
    await revealPagedControl(useSaved);
    const privateTextures=async()=> {
      const report=await main.getByTestId('viewport').locator('canvas[data-gs-original-mips]').first()
        .getAttribute('data-gs-original-mips');
      return (JSON.parse(report??'[]') as {shader:number;levels:number;generated:boolean}[])
        .filter(item=>item.shader<0).map(({levels,generated})=>({levels,generated}));
    };
    await useSaved.click();
    const defaultShader=signShader.slice(0,-2);
    await expect(choice).toHaveValue(defaultShader);
    await group.getByLabel('CE impact material').selectOption('_6');
    await expect(choice).toHaveValue(signShader);
    await expect.poll(privateTextures,{timeout:30000}).toEqual([{levels:7,generated:false}]);
    await main.keyboard.press('Control+z');
    await expect(choice).toHaveValue(defaultShader);
    await main.keyboard.press('Control+z');
    await expect(choice).toHaveValue(shader);
    await expect.poll(privateTextures).toEqual([]);
    await main.keyboard.press('Control+y');
    await expect(choice).toHaveValue(defaultShader);
    await main.keyboard.press('Control+y');
    await expect(choice).toHaveValue(signShader);
    await expect.poll(privateTextures,{timeout:30000}).toEqual([{levels:7,generated:false}]);
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
  const artwork = artPad ? await editPadBitmap(main, opened, revision, shaders[0].id) : null;
  const secondSurface = grouped ? {...secondPad, artwork:await editPadBitmap(main, opened, !revision, other[0].id, secondPad.material)} : undefined;
  const saved = await savedScenery(main, opened, sourceSha256, platform, !artPad && revision, !!highPolyPath, glbPath, extra, lod, grouped);
  expect(saved).toMatchObject({ objectId, assetId });
  if (lod && before) expect(saved.lod).toEqual(before.lod);
  if (highPolyPath && before) expect(saved.assetSha256).toBe(before.assetSha256);
  if (before && !platform) {
    expect(saved.position[0] - before.position[0]).toBeCloseTo(0.25, 3);
    expect(saved.position.slice(1)).toEqual(before.position.slice(1));
  }
  return {...saved,artwork,secondSurface};
}

/** Read the two sides by their compiled shader IDs, independent of part order.
 * Verify both UV values at each shared top corner and both hard-edge normals. */
function verifyPadGroups(mesh: MeshData, left: number, right: number) {
  const {positions,indices,uvs,normals} = mesh;
  if (!uvs || !normals) throw Error('Missing compiled pad UVs or normals.');
  expect(indices).toHaveLength(60);
  const cut = seamX * pad.scale[0];
  const groups = [left,right].map((id,side) => {
    const corners = (mesh.materialRanges ?? []).filter(r => r.shaderTagId === id)
      .flatMap(r => indices.slice(r.indexStart, r.indexStart+r.indexCount));
    expect(corners).toHaveLength(30);
    for (const i of corners) {
      const distance = (positions[3*i]-cut)*(side ? 1 : -1);
      expect(distance).toBeGreaterThanOrEqual(-.001);
    }
    return [-58,58].map(y => {
      const atCut = corners.filter(i => Math.abs(positions[3*i]-cut)<.001 &&
        Math.abs(positions[3*i+1]-y)<.001 && Math.abs(positions[3*i+2])<.001);
      const top = atCut.find(i => normals[3*i+2]>.999);
      if (top===undefined || !atCut.some(i => normals[3*i+1]*Math.sign(y)>.999))
        throw Error('The compiled platform lost a hard normal at y=' + y);
      return uvs[top*2];
    });
  });
  // padArtworkUv maps the whole face onto half a tile in a 16x16 grid.
  for (const i of [0,1]) expect(groups[0][i]-groups[1][i]).toBeCloseTo(1/32, 4);
  return groups;
}

export function verifyCompiledScenery(inspection: MapInspection, expected: Awaited<ReturnType<typeof editCeScenery>>, tagPath?: string) {
  expect(inspection.header).toMatchObject({ version: 609, scenarioType: 1 });
  const prefix = 'scenery/spark_' + expected.projectId.replaceAll('-', '').slice(0, 12).toLowerCase() + '/';
  const generated = inspection.tags.filter(t => t.class === 'scen' && !t.external && normalize(t.path).startsWith(prefix) && (!tagPath || normalize(t.path)===normalize(tagPath)));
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
  if(expected.shader.startsWith('scenery/spark_art/gs_')){
    const field=surface.fields.find(f=>f.key==='shader-base-bitmap');
    const local=inspection.tags.filter(t=>!t.external && t.class==='bitm' && normalize(t.path)===expected.shader);
    expect(local).toHaveLength(1);
    expect(field?.value).toBe(local[0].id);
  }
  if (expected.artwork) {
    const field = surface.fields.find(f=>f.key===expected.artwork!.fieldKey);
    const bitmap = inspection.tags.find(t=>t.id===field?.value && t.class==='bitm');
    expect(normalize(bitmap?.path??'')).toBe(expected.artwork.path);
  }
  // Preview decoding is capped. The harness checks the native model and collision receipt separately.
  const mesh = inspection.modelMeshes?.[scenery.id];
  let secondSurface;
  if (expected.secondSurface) {
    const other = expected.secondSurface;
    const target = inspection.tags.find(t => t.class==='soso' && !t.external && normalize(t.path)===other.shader);
    if (!target || !mesh) throw Error('Missing compiled two-material platform model or second shader.');
    const field = target.fields.find(f => f.key===other.artwork.fieldKey);
    const bitmap = inspection.tags.find(t => t.id===field?.value && t.class==='bitm');
    expect(normalize(bitmap?.path??'')).toBe(other.artwork.path);
    const seamU = verifyPadGroups(mesh, surface.id, target.id);
    secondSurface = { material:other.material, shader:other.shader, artwork:other.artwork.path, seamU };
  } else if (mesh) {
    // The compiled cache decoder selects super-high detail. The placement
    // and its collision remain bound to the reduced asset.
    const triangles = expected.lod ? expected.reduction!.originalTriangles : expected.triangles;
    expect(mesh.indices).toHaveLength(triangles * 3);
    expect(mesh.materialRanges?.filter(range => range.shaderTagId === surface.id)
      .reduce((total, range) => total + range.indexCount, 0)).toBe(triangles * 3);
  }
  return { tag, tagId: scenery.id, row: row.id, position: row.position, shader: expected.shader, artwork:expected.artwork?.path,
    platform: expected.platform, triangles: expected.triangles, reduction: expected.reduction,
    ...(expected.lod ? {lod:expected.lod} : {}), ...(secondSurface ? {secondSurface} : {}),
    previewTriangles: mesh ? mesh.indices.length / 3 : null };
}
