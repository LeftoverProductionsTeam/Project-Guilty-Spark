import { test, expect } from '@playwright/test';
import { chooseTool } from './helpers/navigation';

test('every feature has a searchable compact guide with preserved scope and working entry navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await chooseTool(page, 'Learning center');
  const search = page.getByRole('searchbox', { name: 'Find a demo or workflow' });
  await expect(search).toBeVisible();
  const category = page.getByRole('combobox', { name: 'Workflow category' });
  await category.selectOption('BSP Workshop');
  await page.getByRole('button', { name: 'Build rooms and tunnels', exact: true }).click();
  const guide = page.locator('.learning-guide');
  await expect(guide).toContainText('Volume name');
  await expect(guide).toContainText('Two rooms + corridor + ramp');
  await expect(guide.getByText('You’ll need:', { exact: true })).toBeVisible();
  await guide.getByRole('button', { name: 'Create or open source map', exact: true }).click();
  await expect(page.locator('.library-page')).toBeVisible();
  await chooseTool(page, 'Learning center');
  await expect(guide).toHaveAttribute('data-workflow', 'bsp-workshop');
  await expect(category).toHaveValue('BSP Workshop');
  await page.getByRole('button', { name: 'Make a door open automatically', exact: true }).click();
  await expect(guide).toContainText('Cover both sides');
  await guide.getByText('Supported scope & remaining checks', { exact: true }).click();
  await expect(guide).toContainText('H1A Standalone');
  await expect(guide).toContainText('Other doors, retail MCC cache loading');
  await category.selectOption('All');
  await search.fill('Invader reconcile');
  await expect(page.getByRole('navigation', { name: 'Task guides' }).getByRole('button')).toHaveCount(1);
  await expect(guide).toHaveAttribute('data-workflow', 'native-external-roundtrip');
  await search.fill('');
  const list = page.getByRole('navigation', { name: 'Task guides' });
  const count = await page.evaluate(
    async () => (await import('/src/featureCatalog.ts')).SPARK_FEATURES.length,
  );
  await page.getByRole('button',{name:'Show all guides',exact:true}).click();
  await expect(list.getByRole('button')).toHaveCount(count);
  const titles = await list.getByRole('button').allTextContents();
  expect(new Set(titles).size).toBe(count);
  const last = list.getByRole('button').last();
  await last.click();
  await expect(guide.getByRole('heading', { name: titles.at(-1), exact: true })).toBeVisible();
  expect(await list.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('task search explains missing maps and opens the exact guide',async({page})=>{
  await page.goto('/');
  await expect(page.locator('#gs-window-header')).toBeVisible();
  await page.keyboard.press('Control+k');
  const field=page.getByRole('textbox',{name:'Search workspaces'});
  await field.fill('how do I make a tunnel');
  await expect(page.locator('.gs-finder-item.active')).toContainText('Create or open an editable level first');
  await field.press('Enter');
  await expect(page.locator('.learning-guide')).toHaveAttribute('data-workflow','bsp-workshop');
  await page.keyboard.press('Control+k');
  await field.fill('visual scripting');
  await field.press('Enter');
  await expect(page.locator('.learning-guide')).toHaveAttribute('data-workflow','visual-logic');
});

test('task search starts a level, opens the map library or recovers from no matches',async({page})=>{
  await page.setViewportSize({width:1024,height:720});
  await page.goto('/');
  await expect(page.locator('#gs-window-header')).toBeVisible();
  const search=async(query:string)=>{
    await page.keyboard.press('Control+k');
    await page.getByRole('textbox',{name:'Search workspaces'}).fill(query);
    return page.locator('.gs-finder-row').filter({has:page.locator('.gs-finder-item.active')});
  };
  const room=await search('Where do I find Volume name?');
  await expect(room).toContainText('Build rooms and tunnels');
  await room.getByRole('button',{name:'New level'}).click();
  const wizard=page.getByRole('dialog',{name:'New BSP Workshop level'});
  await expect(wizard.getByRole('combobox',{name:'New map template'})).toHaveValue('customBlank');
  await wizard.getByRole('button',{name:'Close new map'}).click();
  const assets=await search('Where is my asset library?');
  await assets.getByRole('button',{name:'Map library'}).click();
  await expect(page.getByRole('dialog',{name:'Find tools & workspaces'})).toHaveCount(0);
  await search('no-such-workflow');
  await page.getByRole('button',{name:'Browse features',exact:true}).click();
  await expect(page.getByRole('searchbox',{name:'Find a Spark feature'})).toBeVisible();
});

test('task search reaches later results without clipping at compact widths',async({page})=>{
  await page.setViewportSize({width:480,height:560});
  await page.goto('/');
  await expect(page.locator('#gs-window-header')).toBeVisible();
  await page.keyboard.press('Control+k');
  const dialog=page.getByRole('dialog',{name:'Find tools & workspaces'});
  await dialog.getByLabel('Search in',{exact:true}).selectOption('tasks');
  const rows=dialog.locator('.gs-finder-item');
  await expect(rows).toHaveCount(24);
  await dialog.getByRole('button',{name:/Show more/}).click();
  await expect(rows).toHaveCount(48);
  expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  expect(await dialog.locator('.gs-finder-results').evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await dialog.getByLabel('Search in',{exact:true}).selectOption('workspaces');
  await expect(dialog.getByRole('button',{name:'Level editor',exact:true})).toBeVisible();
});
