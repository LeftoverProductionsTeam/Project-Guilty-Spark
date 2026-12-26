import { expect, type Page } from '@playwright/test';
import { chooseTool, openDrawer, revealPagedControl } from './navigation.ts';

/** Change a real scenery tag, open the corrected cache as another document
 * and extract it with the File command. Return the exact edited source ID. */
export async function exportEditedScenery(main: Page, donorId: string) {
  await chooseTool(main, 'Tag editor');
  const select = main.getByLabel('Select Halo map', { exact:true });
  await expect(select).toHaveValue(donorId,{timeout:30000});
  const findTag = async () => {
    await main.getByRole('textbox',{name:'Search tags',exact:true}).fill('snowrocksmall');
    await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('scen');
    await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^snowrocksmall$/i})}).click();
    await main.getByRole('tab',{name:'Properties',exact:true}).click();
    return main.getByRole('spinbutton',{name:'Bounding radius',exact:true});
  };
  const input=await findTag();
  await revealPagedControl(input);
  const before=await input.inputValue();
  expect(Number(before)).not.toBe(1.325);
  await input.fill('1.325');
  await input.blur();
  await expect(input).toHaveValue('1.325');
  await main.keyboard.press('Control+z');
  await expect(input).toHaveValue(before);
  await main.keyboard.press('Control+y');
  await expect(input).toHaveValue('1.325');
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved',{timeout:30000});
  const smart=main.locator('.smart-edit:visible').first();
  const summary=smart.locator('summary').first();
  if(!await smart.getByLabel('Smart edit runtime').isVisible())await summary.click();
  await smart.getByLabel('Smart edit runtime').selectOption('haloCustomEdition');
  await smart.getByRole('button',{name:'Review save plan',exact:true}).click();
  await expect(smart.locator('.smart-edit-plan>strong')).toHaveText('Direct map copy',{timeout:30000});
  await smart.getByRole('button',{name:'Save validated map copy',exact:true}).click();
  await expect(smart.locator('.smart-edit-result>strong')).toHaveText('Validated copy ready',{timeout:60000});
  await smart.getByRole('button',{name:'Open edited copy in a new tab',exact:true}).click();
  await expect.poll(async()=>{const current=await select.inputValue().catch(()=>'');return !!current&&current!==donorId;},{timeout:45000}).toBe(true);
  const sourceId=await select.inputValue();
  await expect(await findTag()).toHaveValue('1.325');
  await main.getByLabel('File menu',{exact:true}).click();
  await main.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Export tag + dependencies…',exact:true}).click();
  return {sourceId,before:Number(before),after:1.325};
}

export async function dragEditedScenery(main: Page, sourceId:string) {
  await chooseTool(main,'Level editor');
  const library=main.locator('.viewport-asset-library:visible');
  if(!await library.isVisible())await openDrawer(main,'Asset Library');
  await library.getByLabel('Asset library map',{exact:true}).selectOption(sourceId);
  await library.getByLabel('Asset library type').selectOption('scen');
  const search=library.getByLabel('Search loaded assets');
  await search.fill('snowrocksmall');
  await search.blur();
  const card=library.getByRole('button',{name:/^Add snowrocksmall at view$/i});
  await expect(card).toBeEnabled({timeout:30000});
  const hit=card.locator('..').locator('.asset-preview-drag');
  await revealPagedControl(hit);
  const source=await hit.boundingBox(),view=await main.getByTestId('viewport').boundingBox();
  if(!source||!view)throw Error('Missing edited snowrocksmall preview or viewport.');
  await main.mouse.move(source.x+source.width/2,source.y+source.height/2);
  await main.mouse.down();
  try{await main.mouse.move(view.x+view.width/2,view.y+view.height/2,{steps:12});}
  finally{await main.mouse.up();}
  const toolbar=main.getByRole('button',{name:'World Outliner',exact:true});
  await expect(toolbar).toBeAttached();
  if(await toolbar.getAttribute('aria-expanded')==='false')await toolbar.click();
  const outliner=main.getByRole('complementary',{name:'World Outliner',exact:true});
  await outliner.getByLabel('Search scene objects').fill('snowrocksmall');
  const row=outliner.locator('.object-row[data-import-tag-path]').filter({hasText:/snowrocksmall/i});
  await expect(row).toHaveCount(1,{timeout:90000});
  await row.locator('button.object-name').click();
  await outliner.getByRole('button',{name:'Selected properties',exact:true}).click();
  const detail=main.locator('.world-inspector-selection');
  for (const [i,axis] of ['X','Y','Z'].entries()){
    const field=detail.getByRole('spinbutton',{name:'Position '+axis,exact:true});
    const value=String([66,-120,4][i]);
    await revealPagedControl(field);
    await field.fill(value);
    await field.press('Enter');
    await expect(field).toHaveValue(value);
  }
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved',{timeout:30000});
}
