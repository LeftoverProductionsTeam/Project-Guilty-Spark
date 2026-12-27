import { expect, type Page } from '@playwright/test';
import { chooseTool } from './navigation.ts';

/** Start on a writable CE multiplayer project with a reviewed Forerunner profile.
 * Return the saved design ID selected for Play. The caller owns launching and cleanup. */
export async function authorCustomMatch(main: Page, verifyLoadout = false, verifySeats = false): Promise<{ gameTypeId: string; preview: string }> {
  const active = main.locator('.map-tab.active[data-map-tab-id]');
  const projectId = await active.getAttribute('data-map-tab-id');
  if (!projectId) throw Error('Open the CE multiplayer map before authoring Private50.');
  const workshop = main.locator('.creator-studio:visible .gs-multiplayer-workbench');
  const designs = workshop.locator('details.gs-gametype');
  const private50 = designs.filter({ has: main.locator('summary strong').filter({ hasText: /^Private50$/ }) });
  async function openWorkshop() {
    await chooseTool(main, 'Creator Studio');
    await main.getByRole('tab', { name: 'Halo server', exact: true }).click();
    await expect(workshop.getByRole('heading', { name: 'Custom Game Type Workshop' })).toBeVisible();
  }
  await openWorkshop();
  const runtime = workshop.getByLabel('Multiplayer target runtime', { exact: true });
  if (await runtime.inputValue() !== 'haloCustomEdition') await runtime.selectOption('haloCustomEdition');
  await expect(private50).toHaveCount(0);
  const before = await designs.count();
  await workshop.getByRole('button', { name: 'New game type', exact: true }).click();
  await expect(designs).toHaveCount(before + 1);
  const added = designs.nth(before);
  await added.locator(':scope > summary').click();
  await added.getByLabel('Name', { exact: true }).fill('Private50');
  const mode = private50.getByRole('combobox', { name: 'Base mode', exact: true });
  const score = private50.getByRole('spinbutton', { name: 'Score goal', exact: true });
  const choice = (name: string) => private50.getByRole('combobox', { name, exact: true });
  const equipment = choice('Equipment intent');
  const primary = choice('Primary weapon');
  const secondary = choice('Secondary weapon');
  const seats = choice('Enemy vehicle entry');
  const speed = choice('Carrier speed');
  const options = private50.locator('.gs-match-options > summary');
  await mode.selectOption('oddball');
  await expect(score).toHaveValue('25');
  await score.fill('50');
  await score.press('Enter');
  await main.keyboard.press('Control+z');
  await expect(score).toHaveValue('25');
  await expect(mode).toHaveValue('oddball');
  await main.keyboard.press('Control+y');
  await expect(score).toHaveValue('50');
  if (verifyLoadout) {
    await equipment.selectOption('custom');
    await expect(primary).toHaveValue('assault_rifle');
    await expect(secondary).toHaveValue('pistol');
    await primary.selectOption('shotgun');
    // Switch away from the preset first so the pistol requires an actual edit.
    await secondary.selectOption('none');
    await expect(secondary).toHaveValue('none');
    await secondary.selectOption('pistol');
    await options.click();
    if (verifySeats) {
      await expect(seats).toHaveValue('');
      await seats.selectOption('true');
    }
    await expect(speed).toHaveValue('');
    await speed.selectOption('fast');
    await expect(speed).toHaveValue('fast');
    await main.keyboard.press('Control+z');
    await expect(speed).toHaveValue('');
    await expect(primary).toHaveValue('shotgun');
    await expect(secondary).toHaveValue('pistol');
    await main.keyboard.press('Control+y');
    await expect(speed).toHaveValue('fast');
  }
  await main.keyboard.press('Control+s');
  await expect(main.getByRole('button', { name: 'Saved', exact: true }).first()).toBeVisible({ timeout: 30000 });

  await main.reload();
  await chooseTool(main, 'Map library');
  await main.locator('.map-card[data-project-id="' + projectId + '"]').click();
  await expect(active).toHaveAttribute('data-map-tab-id', projectId, { timeout: 30000 });
  await openWorkshop();
  await expect(private50).toHaveCount(1);
  await private50.locator(':scope > summary').click();
  await expect(mode).toHaveValue('oddball');
  await expect(score).toHaveValue('50');
  await expect(private50.getByLabel('Teams', { exact: true })).not.toBeChecked();
  if (verifyLoadout) {
    await expect(equipment).toHaveValue('custom');
    await expect(primary).toHaveValue('shotgun');
    await expect(secondary).toHaveValue('pistol');
    await options.click();
    if (verifySeats) await expect(seats).toHaveValue('true');
    await expect(speed).toHaveValue('fast');
  }
  await private50.getByText('Optional export for a separate host', { exact: true }).click();
  await private50.getByText('Copy rules or set up a Blood Gulch match', { exact: true }).click();
  await expect(private50.getByLabel('Forerunner rules preview')).toBeVisible();
  const preview = await private50.getByLabel('Forerunner rules preview').inputValue();
  await expect(private50.getByLabel('Forerunner rules preview')).toHaveValue(/^base = "oddball"\nname = "Private50"\nscore_limit = 50\n/);
  if (verifySeats) expect(preview).toContain('[vehicles]\nenemy_vehicle_entry = true\n');
  if (verifyLoadout) {
    expect(preview).toContain('[items]\nloadout = "custom"\nprimary_weapon = "shotgun"\nsecondary_weapon = "pistol"\n');
    expect(preview).toContain('[oddball]\nspeed_with_ball = "fast"\n');
  }

  await chooseTool(main, 'Level editor');
  const toolbar = main.locator('.viewport-toolbar:visible');
  const variant = toolbar.getByLabel('Private match game type', { exact: true });
  await expect(variant).toBeEnabled({ timeout: 30000 });
  await variant.selectOption({ label: 'Private50 · oddball · 50' });
  await expect(variant).toHaveValue(/.+/);
  await expect(toolbar.getByRole('button', { name: 'Play', exact: true })).toHaveAttribute('title', /Private50/);
  return { gameTypeId: await variant.inputValue(), preview };
}
