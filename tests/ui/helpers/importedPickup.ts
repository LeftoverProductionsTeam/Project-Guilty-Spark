import { expect, type Page } from '@playwright/test';
import { chooseTool, openDrawer, revealPagedControl } from './navigation.ts';

const shotgun = /^weapons[\\/]shotgun[\\/]shotgun$/i;

async function editPickup(main: Page, step: 'place' | 'revise') {
  const [before, after] = step === 'place' ? ['30', '45'] : ['45', '70'];
  const pickup = main.locator('.world-inspector-selection').getByRole('group', { name: 'Imported pickup', exact: true });
  const seconds = pickup.getByRole('spinbutton', { name: 'Pickup respawn (seconds)', exact: true });
  const checkbox = (name: string) => pickup.getByRole('checkbox', { name, exact: true });
  const floating = checkbox('Float above ground');
  const slayer = checkbox('Slayer / Team Slayer');
  const otherModes = ['Capture the Flag', 'Oddball', 'King of the Hill', 'Race'].map(checkbox);
  await revealPagedControl(seconds);
  await expect(seconds).toHaveValue(before);
  await expect(floating).not.toBeChecked();
  for (const mode of [slayer, ...otherModes]) await expect(mode).toBeChecked();
  await seconds.fill(after);
  await seconds.press('Enter');
  await seconds.blur();
  await expect(seconds).not.toBeFocused();
  await expect(seconds).toHaveValue(after);
  if (step === 'place') {
    await main.keyboard.press('Control+z');
    await expect(seconds).toHaveValue(before);
    await main.keyboard.press('Control+y');
  } else {
    await floating.check();
    for (const mode of otherModes) {
      await mode.uncheck();
      await mode.blur();
    }
    await expect(floating).toBeChecked();
    await expect(slayer).toBeChecked();
    await expect(slayer).toBeDisabled();
    for (const mode of otherModes) await expect(mode).not.toBeChecked();
  }
  await expect(seconds).toHaveValue(after);
  await main.keyboard.press('Control+s');
  await expect(main.locator('.runtime-dock-save')).toHaveText('Saved', { timeout: 30000 });
}

/** The caller has opened a writable CE Blood Gulch map. Leave Sidewinder unopened for indexed placement. */
export async function placeImportedPickup(main: Page, editedSourceId?:string) {
  if (editedSourceId) {
    const {dragEditedTag} = await import('./typedScenery.ts');
    await dragEditedTag(main,editedSourceId,'weap');
    await expect(main.locator('.viewport-object-actions strong').filter({hasText:/^shotgun$/i})).toBeVisible({timeout:90000});
    await editPickup(main,'place');
    return;
  }
  await chooseTool(main, 'Level editor');
  const library = main.locator('.viewport-asset-library:visible');
  if (!await library.isVisible()) await openDrawer(main, 'Asset Library');
  const indexed = library.getByRole('region', { name: 'Assets in other maps' });
  const location = indexed.getByLabel('Browse indexed maps by location');
  const ce = location.locator('option').filter({ hasText: /^Halo Custom Edition(?: · maps)?$/ });
  await ce.first().waitFor({ state: 'attached', timeout: 30000 });
  const registered = 'Halo Custom Edition · maps';
  await location.selectOption((await ce.allTextContents()).includes(registered) ? registered : 'Halo Custom Edition');
  await library.getByLabel('Asset library type').selectOption('weap');
  await library.getByLabel('Search loaded assets').fill('weapons/shotgun/shotgun');
  const hit = indexed.getByRole('button', { name: /^Load shotgun from sidewinder(?:\.map)? · Halo Custom Edition(?: · maps)?$/i });
  await expect(hit).toBeEnabled({ timeout: 90000 });
  await expect(hit).toHaveAttribute('title', /^weapons[\\/]shotgun[\\/]shotgun · weap · /i);
  await revealPagedControl(hit);
  const source = await hit.boundingBox();
  const view = await main.getByTestId('viewport').boundingBox();
  if (!source || !view) throw Error('The Sidewinder shotgun and Blood Gulch viewport must both be visible.');
  await main.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
  await main.mouse.down();
  try {
    await main.mouse.move(view.x + view.width / 2, view.y + view.height / 2, { steps: 12 });
  } finally {
    await main.mouse.up();
  }
  const placed = main.locator('.viewport-object-actions strong').filter({ hasText: /^shotgun$/i });
  try {
    await placed.or(library.getByRole('button', { name: /Retry placing/ })).first().waitFor({ timeout: 90000 });
    await expect(placed).toBeVisible();
  } catch (error) {
    console.error('Shotgun placement failed', await library.locator('.asset-placement-unavailable').allInnerTexts(),
      await main.locator('.toast').allInnerTexts());
    throw error;
  }
  await editPickup(main, 'place');
}

/** Reopen the same saved map before calling this step. Stock pickups have no import tag. */
export async function reviseImportedPickup(main: Page) {
  await chooseTool(main, 'Level editor');
  const outliner = main.getByRole('complementary', { name: 'World Outliner', exact: true });
  if (!await outliner.isVisible()) await main.getByRole('button', { name: 'World Outliner', exact: true }).click();
  await outliner.getByLabel('Search scene objects').fill('shotgun');
  const row = outliner.locator('.object-row[data-import-tag-path]').filter({ hasText: /shotgun/i });
  await expect(row).toHaveAttribute('data-import-tag-path', shotgun);
  await row.locator('button.object-name').click();
  await outliner.getByRole('button', { name: 'Selected properties', exact: true }).click();
  await editPickup(main, 'revise');
}
