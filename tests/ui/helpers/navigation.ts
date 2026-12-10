import type { Page, Locator } from '@playwright/test';
export async function openStudioMenu(page: Page) {
  const menu=page.locator('.gs-studio-menu');
  if(await menu.getAttribute('open')===null)await menu.getByLabel('Studio options',{exact:true}).click();
  return menu;
}
export async function openViewMenu(page: Page) {
  const menu=page.locator('.gs-view-menu');
  if(await menu.getAttribute('open')===null)await menu.getByLabel('View and window options',{exact:true}).click();
  return menu;
}
export async function openDrawer(page: Page, name: string) {
  const panel=page.getByRole('region',{name:`${name} panel`,exact:true});
  if(await panel.isVisible())return;
  const overflow=page.locator('.gs-panel-overflow');
  if(await overflow.isVisible()) {
    if(await overflow.getAttribute('open')===null) await overflow.locator('summary').click();
    await overflow.getByRole('menu',{name:'Workspace drawers',exact:true}).waitFor({state:'visible'});
    const command=overflow.getByRole('menuitemcheckbox',{name,exact:true,includeHidden:true});await revealPagedControl(command);await command.click();
  } else await page.getByRole('button',{name:`Toggle ${name}`,exact:true}).click();
}
export async function chooseTool(page: Page, name: string) {
  await page.getByRole('button', { name: 'Toggle workspace navigation', exact: true }).waitFor({state:'visible'});
  const drawer = page.locator('.gs-navigation-drawer');
  if (!(await drawer.isVisible()))
    await page.getByRole('button', { name: 'Toggle workspace navigation', exact: true }).click();
  const command=drawer.getByRole('button', { name, exact: true, includeHidden:true });
  await revealPagedControl(command);await command.click();
}

/** Use the library’s in-window creator for tests that continue editing that same view. */
export async function createMultiplayerMap(page:Page,title:string,runtime='mccSteam'){
 await chooseTool(page,'Map library');
 await page.getByRole('button',{name:'Create a map',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'New Multiplayer Map',exact:true});
 await dialog.getByLabel('New map name',{exact:true}).fill(title);
 await dialog.getByLabel('New map runtime',{exact:true}).selectOption(runtime);
 await dialog.getByLabel('New map template',{exact:true}).selectOption('customBlank');
 await dialog.getByRole('button',{name:'Create editable map',exact:true}).click();
 await dialog.waitFor({state:'hidden',timeout:180000});
}

/** Drop a drawer by its title, with the requested panel origin relative to the layer. */
export async function dragWorkspaceDrawer(page: Page, drawer: Locator, position: { x: number; y: number }) {
  const panel = await drawer.boundingBox();
  const grip = await drawer.locator('.gs-panel-drag').boundingBox();
  const layer = await drawer.evaluate(node => node.parentElement!.getBoundingClientRect().toJSON());
  if (!panel || !grip) throw Error('The workspace drawer must be visible to drag it');
  const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(layer.x + position.x + x - panel.x, layer.y + position.y + y - panel.y, { steps: 10 });
  await page.mouse.up();
}

/** Reach controls through the same scroll containers as the desktop. */
export async function revealPagedControl(target:Locator){
 await target.waitFor({state:'visible',timeout:10000});
 await target.scrollIntoViewIfNeeded();
}

/** Existing full mission workflows explicitly expand the rows they are about to edit. */
export async function openMissionBeats(page:Page){
 await page.locator('.creator-studio').waitFor({state:'visible'});
 await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 const rows=page.locator('.studio-mission-record');
 for(let i=0;i<await rows.count();i++){
  const row=rows.nth(i);
  if(await row.getAttribute('open')===null){const summary=row.locator(':scope > summary');await revealPagedControl(summary);await summary.click();}
 }
}
