import { expect } from '@playwright/test';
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
  await drawer.waitFor({state:'visible'});
  // Wait for the slide before Playwright scrolls the selected row into view.
  await drawer.evaluate(el=>Promise.allSettled(el.getAnimations().filter(a=>a instanceof CSSAnimation && a.animationName==='gs-slide-workspaces').map(a=>a.finished)).then(()=>undefined));
  await command.click();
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

export async function checkWorkspaceTitles(page: Page, widths: number[]) {
  const names = ['Start here','Map library','Level editor','Live Lab','Tag editor','Asset workshop',
    'Compare variants','Firefight rules','AI & scenario','Creator Studio','Machinima','Build & playtest',
    'Online','Features & workflows','Community maps','Learning center','Community Thanks',
    'Preservation record','Settings & tools','Interface Studio'];
  const header=page.locator('#gs-window-header');
  const title=header.locator('h1.gs-workspace-window-title');
  for(const name of names){
    if(name==='Interface Studio')await page.getByRole('tab',{name,exact:true}).click();
    else await chooseTool(page,name);
    await expect(title).toHaveText(name==='Level editor'?'Level Editor':name);
    await expect(page.locator('main h1:visible')).toHaveCount(0);
    for(const width of widths){
      await page.setViewportSize({width,height:840});
      await expect.poll(()=>title.evaluate(element=>{
        const bar=element.closest('header')!,box=element.getBoundingClientRect(),header=bar.getBoundingClientRect();
        const overlap=Array.from(bar.querySelectorAll('.map-tab, .gs-map-switcher, #gs-header-workspace-tools, .gs-level-editor-return, .gs-window-actions, .gs-open-work, .gs-studio-menu')).filter(control=>{
          const rect=control.getBoundingClientRect();
          return rect.width>0&&rect.left<box.right&&rect.right>box.left;
        }).map(control=>control.id||control.className);
        return {centered:Math.abs((box.left+box.right)-(header.left+header.right))<1,
          visible:box.height>0&&box.width>0&&element.scrollWidth<=element.clientWidth,overlap};
      }),{message:name+' at '+width}).toEqual({centered:true,visible:true,overlap:[]});
    }
  }
  return names;
}

/** Simulate only headset and controller poses, leaving the real editor and storage intact. */
export function installControllerFixture(){
  const w=window as any;
  // Use Three's renderer observation hook. Only the XR device and its poses are synthetic.
  const observed=w.__THREE_DEVTOOLS__=new EventTarget();
  observed.addEventListener('observe',(event:any)=>{
    const xr=event.detail.xr;
    if(!xr)return;
    xr.setSession=async(session:EventTarget)=>{
      xr.isPresenting=true;
      session.addEventListener('end',()=>{xr.isPresenting=false;});
      const controller=xr.getController(0);
      const panel=controller.parent.children.find((node:any)=>node.children.some((item:any)=>item.userData.command==='save'));
      const activeButtons=()=>panel.children.filter((item:any)=>item.visible&&item.userData.command);
      w.__vrPosition=()=>controller.parent.position.toArray();
      w.__vrButtons=()=>activeButtons().map((item:any)=>item.userData.command);
      w.__vrChoices=(command:string)=>activeButtons().filter((item:any)=>item.userData.command===command).map((item:any)=>item.userData.choice);
      w.__pointAtRidge=(x=.1)=>{
        const rig=controller.parent;
        rig.parent.updateMatrixWorld(true);
        controller.matrix.copy(rig.matrixWorld).invert().multiply(rig.matrixWorld.clone().makeTranslation(x,.1,4));
        rig.updateMatrixWorld(true);controller.dispatchEvent({type:'select'});
      };
      w.__pressVR=(name:string,key?:string)=>{
        const target=panel.children.find((item:any)=>item.visible&&item.userData.command===name&&(!key||item.userData.choice===key));
        if(!target)throw Error('Unavailable control '+name+' in '+w.__vrButtons());
        controller.position.copy(target.position).add(panel.position);controller.position.z+=.3;
        controller.quaternion.identity();controller.updateMatrix();
        controller.parent.updateMatrixWorld(true);
        controller.dispatchEvent({type:'select'});
      };
    };
  });
  const xr=Object.assign(new EventTarget(),{isSessionSupported:async()=>true,
    requestSession:async()=>Object.assign(new EventTarget(),{async end(this:EventTarget){this.dispatchEvent(new Event('end'));}})});
  Object.defineProperty(navigator,'xr',{value:xr,configurable:true});
}
