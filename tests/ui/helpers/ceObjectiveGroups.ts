import { expect, type Page } from '@playwright/test';
import type { OpenProject } from '../../../src/types';
import { chooseTool, openDrawer } from './navigation.ts';

/** Start on the configured empty Arena. Only saved-project readback and native validation use IPC. */
export async function verifyCeObjectiveGroups(main: Page, configured: OpenProject['project']): Promise<OpenProject> {
  const inspector = main.locator('.forge-inspector');
  const status = main.locator('.runtime-dock-save');
  const read = (): Promise<OpenProject> => main.evaluate(id =>
    (window as any).__TAURI_INTERNALS__.invoke('open_project', { id }), configured.id);
  const palette = inspector.getByRole('button', { name: 'Palette', exact: true });
  async function save(count: number, mode='king') {
    await expect(status).toHaveText('Unsaved changes', { timeout: 12000 });
    await main.keyboard.press('Control+s');
    await expect(status).toHaveText('Saved', { timeout: 30000 });
    const doc = (await read()).project.quickForge!;
    expect(doc.gameMode).toBe(mode);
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
    if(hill){
      // Recreate a legacy boundary marker using the position field. A single
      // repair must be undoable, and the other three corners must not move.
      const z=inspector.getByLabel('Position Z',{exact:true});
      await z.fill('0');
      await z.press('Tab');
      const repair=main.getByRole('button',{name:'Fix floor markers (1)',exact:true});
      await expect(repair).toBeEnabled({timeout:15000});
      await repair.click();
      await expect(repair).toHaveCount(0);
      await main.keyboard.press('Control+z');
      await expect(repair).toBeEnabled({timeout:15000});
      await main.keyboard.press('Control+y');
      await expect(repair).toHaveCount(0);
      await main.keyboard.press('Control+s');
      await expect(status).toHaveText('Saved',{timeout:30000});
      expect((await read()).project.quickForge).toEqual(original);
    }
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
    await inspector.getByRole('button',{name:'Properties',exact:true}).click();
    const center=inspector.getByLabel('Group center Y',{exact:true});
    await expect(center).toHaveValue(hill?'0':'1');
    await center.fill(hill?'4':'-5');
    await center.press('Tab');
    const field=inspector.getByLabel(hill?'Hill width':'Exit facing (degrees)',{exact:true});
    await field.fill(hill?'4':'90');
    await field.press('Tab');
    await main.evaluate(()=> (document.activeElement as HTMLElement)?.blur());
    const edited=await save(pasted.objectives.length);
    expect(edited.objectives.slice(0,original.objectives.length)).toEqual(original.objectives);
    const moved=edited.objectives.slice(original.objectives.length);
    for(const [i,m] of moved.entries()){
      expect(m.position[1]).toBeCloseTo(copies[i].position[1]+(hill?4:-6),5);
      expect(m.position[2]).toEqual(copies[i].position[2]);
      expect(m.facing).toBeCloseTo(m.kind==='teleportTo'?Math.PI/2:copies[i].facing,5);
      expect(m.team).toBe(1);
    }
    if(hill)expect(moved.every(m=>Math.abs(m.position[0]-5.5)===2)).toBe(true);
    for(let i=0;i<3;i++)await main.keyboard.press('Control+z');
    expect(await save(original.objectives.length)).toEqual(original);
    for(let i=0;i<3;i++)await main.keyboard.press('Control+y');
    expect(await save(edited.objectives.length)).toEqual(edited);
    previous = edited;
  }
  // Compile all four objective families in this same map. Race and Oddball here are data checks.
  const base=previous.objectives.length;
  await palette.click();
  await inspector.getByRole('button',{name:/Add Race loop/}).click();
  const loop=await save(base+4);
  expect(loop.objectives.slice(0,base)).toEqual(previous.objectives);
  const checkpoints=loop.objectives.slice(base);
  expect(checkpoints.map(o=>o.sequence)).toEqual([0,1,2,3]);
  expect(checkpoints.every(o=>o.kind==='raceCheckpoint'&&o.position[2]>0)).toBe(true);
  const jump=inspector.getByLabel('Select checkpoint',{exact:true});
  await jump.selectOption(checkpoints[1].id);
  await inspector.getByRole('button',{name:'Start lap here',exact:true}).click();
  await inspector.getByRole('button',{name:'Reverse course',exact:true}).click();
  const reversed=await save(base+4);
  expect(reversed.objectives.slice(base).map(o=>o.sequence)).toEqual([1,0,3,2]);
  await main.keyboard.press('Control+z');
  const rotated=await save(base+4);
  expect(rotated.objectives.slice(base).map(o=>o.sequence)).toEqual([3,0,1,2]);
  await main.keyboard.press('Control+y');
  expect(await save(base+4)).toEqual(reversed);
  await jump.selectOption(checkpoints[2].id);
  const x=inspector.getByLabel('Position X',{exact:true});
  await x.fill('6');
  await x.press('Tab');
  await inspector.getByRole('button',{name:'Aim along course',exact:true}).click();
  const aimed=await save(base+4);
  expect(aimed.objectives[base+2].position[0]).toBe(6);
  const route=aimed.objectives.slice(base).sort((a,b)=>a.sequence-b.sequence);
  for(const [i,o] of route.entries()){
    const [nx,ny]=route[(i+1)%route.length].position;
    expect(o.facing).toBeCloseTo(Math.atan2(ny-o.position[1],nx-o.position[0]),5);
  }
  await inspector.getByRole('button',{name:'Select whole course',exact:true}).click();
  await expect(inspector.locator('.selection-details-header strong')).toHaveText('4 objects selected');
  for(const offset of [-3,3]){
    await palette.click();
    await inspector.getByRole('button',{name:'Oddball',exact:true}).click();
    await x.fill(String(offset));
    await x.press('Tab');
  }
  const order=inspector.getByLabel('Position in order',{exact:true});
  await order.fill('0');
  await order.press('Tab');
  previous=await save(base+6);
  expect(previous.objectives.slice(0,base+4)).toEqual(aimed.objectives);
  const balls=previous.objectives.slice(-2);
  expect(balls.map(o=>[o.kind,o.team,o.position[0]])).toEqual([['oddball',1,-3],['oddball',0,3]]);
  await inspector.getByLabel('Select ball start',{exact:true}).selectOption(balls[0].id);
  await expect(x).toHaveValue('-3');
  await inspector.getByRole('button',{name:'Select all ball starts',exact:true}).click();
  await expect(inspector.locator('.selection-details-header strong')).toHaveText('2 objects selected');
  // Leave the saved default different from the requested private game.
  await main.evaluate(()=> (document.activeElement as HTMLElement)?.blur());
  await main.keyboard.press('Escape');
  // Escape can dismiss the Inspector drawer as it clears the selection.
  await openDrawer(main,'Inspector');
  await expect(inspector.locator('.selection-details-header strong')).toHaveText('Map properties');
  await inspector.getByRole('button',{name:'Properties',exact:true}).click();
  await inspector.getByLabel('QuickForge game mode').selectOption('slayer');
  const beforeSwitch=previous;
  previous=await save(base+6,'slayer');
  expect(previous.objectives).toEqual(beforeSwitch.objectives);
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
