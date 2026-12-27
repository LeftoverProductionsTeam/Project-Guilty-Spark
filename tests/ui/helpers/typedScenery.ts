import { expect, type Page } from '@playwright/test';
import type { OpenProject, Tag } from '../../../src/types';
import { chooseTool, openDrawer, revealPagedControl } from './navigation.ts';

export async function exportEditedScenery(main: Page, donorId: string) {
  const after = 1.325;
  const {sourceId, previous} = await exportEditedTag(main, donorId, 'scen', [['Bounding radius', after]]);
  return {sourceId, before:previous[0], after};
}

export async function exportEditedShotgun(main: Page, donorId: string) {
  const after = {readyTime:0.625, autoaimRange:8.25};
  const {sourceId, previous} = await exportEditedTag(main, donorId, 'weap', [
    ['Ready time', after.readyTime], ['Autoaim range', after.autoaimRange],
  ]);
  return {sourceId, before:{readyTime:previous[0], autoaimRange:previous[1]}, after};
}

/** Edit the donor, open its validated cache as another document and extract
 * the same tag from that copy through the File command. */
async function exportEditedTag(main: Page, donorId: string, kind: 'scen' | 'weap', fields: [string, number][]) {
  await chooseTool(main, 'Tag editor');
  const select = main.getByLabel('Select Halo map', { exact:true });
  await expect(select).toHaveValue(donorId,{timeout:30000});
  const findTag = async () => {
    const query = kind === 'weap' ? 'weapons/shotgun/shotgun' : 'snowrocksmall';
    await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(query);
    await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption(kind);
    if (kind === 'weap') {
      await main.locator('#tag-class-weap').getByTitle(/^weapons[\\/]shotgun[\\/]shotgun$/i).click();
    } else {
      await main.locator('.tag-row').filter({has:main.locator('strong',{hasText:/^snowrocksmall$/i})}).click();
    }
    await main.getByRole('tab',{name:'Properties',exact:true}).click();
  };
  const input = (name:string) => main.getByRole('spinbutton',{name,exact:true});
  const checkValues = async (undoLast = false) => {
    for (const [i, [label, value]] of fields.entries()) {
      await expect(input(label)).toHaveValue(undoLast && i === fields.length - 1 ? before[i] : String(value));
    }
  };
  const before: string[] = [];
  await findTag();
  for (const [label, value] of fields) {
    const field = input(label);
    await revealPagedControl(field);
    const original = await field.inputValue();
    expect(Number(original)).not.toBe(value);
    before.push(original);
    await field.fill(String(value));
    await field.blur();
    await expect(field).toHaveValue(String(value));
  }
  await main.keyboard.press('Control+z');
  await checkValues(true);
  await main.keyboard.press('Control+y');
  await checkValues();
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
  await findTag();
  await checkValues();
  await main.getByLabel('File menu',{exact:true}).click();
  await main.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Export tag + dependencies…',exact:true}).click();
  return {sourceId,previous:before.map(Number)};
}

export async function dragEditedTag(main: Page, sourceId:string, kind:'scen'|'weap') {
  const label=kind==='scen'?'snowrocksmall':'shotgun';
  await chooseTool(main,'Level editor');
  const library=main.locator('.viewport-asset-library:visible');
  if(!await library.isVisible())await openDrawer(main,'Asset Library');
  await library.getByLabel('Asset library map',{exact:true}).selectOption(sourceId);
  await library.getByLabel('Asset library type').selectOption(kind);
  const search=library.getByLabel('Search loaded assets');
  await search.fill(label);
  await search.blur();
  const card=library.getByRole('button',{name:new RegExp('^Add '+label+' at view$','i')});
  await expect(card).toBeEnabled({timeout:30000});
  const hit=card.locator('..').locator('.asset-preview-drag');
  await revealPagedControl(hit);
  const source=await hit.boundingBox(),view=await main.getByTestId('viewport').boundingBox();
  if(!source||!view)throw Error('Missing edited '+label+' preview or viewport.');
  await main.mouse.move(source.x+source.width/2,source.y+source.height/2);
  await main.mouse.down();
  try{await main.mouse.move(view.x+view.width/2,view.y+view.height/2,{steps:12});}
  finally{await main.mouse.up();}
}

export async function dragEditedScenery(main: Page, sourceId:string) {
  await dragEditedTag(main,sourceId,'scen');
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

/** Inspect the played cache alongside its source map through the installed tag browser. */
export async function browseCompiledTags(main: Page, original: OpenProject, built: OpenProject) {
  const map = main.getByRole('combobox', { name: 'Select Halo map', exact: true });
  const search = main.getByRole('textbox', { name: 'Search tags', exact: true });
  const group = main.getByRole('combobox', { name: 'Filter tag class', exact: true });
  const detail = main.locator('.tag-detail-heading:visible');
  const tags = built.inspection!.tags;
  const byId = new Map(tags.map(tag => [tag.id,tag]));
  function scenario(doc: OpenProject) {
    const tag = doc.inspection!.tags.find(tag => tag.class === 'scnr');
    if (!tag) throw Error('Missing scenario in ' + doc.project.id);
    return tag;
  }
  const first=scenario(original), second=scenario(built);
  expect(second.path).not.toBe(first.path);
  async function selected(tag: Tag) {
    await expect(detail.locator(':scope > code')).toHaveText(tag.path);
    await expect(detail.locator('.tag-badges')).toContainText('ID ' + tag.id.toString(16).toUpperCase());
    await expect(main.locator('.tag-row[aria-pressed=true]:visible')).toHaveAttribute('title',tag.path);
  }
  async function choose(tag: Tag) {
    await search.fill(tag.path);
    await group.selectOption(tag.class);
    await main.locator('.tag-list').getByTitle(tag.path,{ exact:true }).click();
    await selected(tag);
  }
  await chooseTool(main,'Map library');
  await main.locator('.map-card[data-project-id="' + original.project.id + '"]').click();
  await chooseTool(main,'Tag editor');
  await expect(map).toHaveValue(original.project.id);
  await choose(first);
  await map.selectOption(built.project.id);
  await expect(map).toHaveValue(built.project.id,{timeout:30000});
  await choose(second);
  const owner = tags.find(t => t.class==='weap' && t.references.some(r =>
    byId.get(r.targetId)?.class === r.class && r.class === 'mod2'));
  if (!owner) throw Error('No weapon model reference in the played cache.');
  const ref = owner.references.findIndex(r => r.class==='mod2' && byId.get(r.targetId)?.class===r.class);
  const target = byId.get(owner.references[ref].targetId)!;
  await choose(owner);
  await main.getByRole('tab',{name:'Dependencies',exact:true}).click();
  const jump=main.locator('#tag-panel-Dependencies .reference-list > button').nth(ref);
  await expect(jump.locator('strong')).toHaveText(target.path);
  await jump.click();
  await expect(search).toHaveValue('');
  await expect(group).toHaveValue('all');
  await selected(target);
  await map.selectOption(original.project.id);
  await expect(map).toHaveValue(original.project.id,{timeout:30000});
  await selected(first);
  return {scenarios:[first.path,second.path],owner:owner.path,reference:owner.references[ref].label,
    model:target.path,modelId:target.id,returned:true};
}
