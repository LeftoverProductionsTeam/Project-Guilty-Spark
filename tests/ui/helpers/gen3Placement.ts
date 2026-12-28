import { expect, type Page } from '@playwright/test';

/** Caller opens the installed map's tag directory in a disposable Spark library. */
export async function checkGen3Placement(main: Page, file: string, game: string) {
  const dialog = main.getByRole('dialog', { name: 'Other game maps', exact: true });
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const source = dialog.locator('p[title]');
  const x = dialog.getByRole('spinbutton', { name: 'X', exact: true });
  const save = button('Save a copy · 1');
  const timeout = 90000;

  async function firstScenery() {
    await button('Edit placements').click({ timeout });
    await dialog.getByLabel('Placement type', { exact: true }).selectOption('Scenery', { timeout });
    await expect(dialog.locator('.edition-list button').first()).toHaveAttribute('aria-pressed', 'true');
    await expect(x).toBeEnabled();
  }

  await firstScenery();
  const originalPath = await source.getAttribute('title');
  const basename = file.split(/[\\/]/).pop()!.replace(/\.map$/i, '');
  expect(originalPath?.split(/[\\/]/).pop()?.toLowerCase()).toBe(basename.toLowerCase() + '.map');
  const oldX = Number.parseFloat(await x.inputValue());
  expect(Number.isFinite(oldX)).toBe(true);
  const newX = Number((oldX + 0.25).toFixed(6));
  // Commit rounds to the actual scenario float before formatting the input.
  const displayedX = String(Number(Math.fround(newX).toFixed(6)));
  await x.fill(String(newX));
  await x.blur();
  await expect(save).toBeEnabled();
  await expect(x).toHaveValue(displayedX);
  await button('Undo').click();
  await expect(x).toHaveValue(String(oldX));
  await expect(button('Save a copy')).toBeDisabled();
  await button('Redo').click();
  await expect(x).toHaveValue(displayedX);

  const destination = dialog.getByLabel('Save destination', { exact: true });
  await destination.selectOption('exports');
  await expect(destination).toHaveValue('exports');
  await save.click();
  const status = dialog.getByRole('status').filter({ hasText: /^Saved and reopened / });
  await expect(status.or(dialog.getByRole('alert'))).toBeVisible({ timeout });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  const savedPath = (await status.innerText()).slice('Saved and reopened '.length);
  expect(savedPath).toMatch(/[\\/]exports[\\/]\w+-[0-9a-f-]{36}\.map$/i);
  expect(savedPath).not.toBe(originalPath);
  await expect(source).toHaveAttribute('title', savedPath);
  await expect(button('Save a copy')).toBeDisabled();
  // Allow float32 rounding and the inspector's six decimal places on the first read.
  const persisted = await x.inputValue();
  expect(Math.abs(Number.parseFloat(persisted) - newX)).toBeLessThanOrEqual(1e-6 + Math.abs(newX) * 2 ** -23);
  await button('Browse tags').click();
  await firstScenery();
  await expect(source).toHaveAttribute('title', savedPath);
  // The save reply serializes f32 directly. Opening the catalog again
  // goes through serde_json::Value (f64). Both must round-trip to the
  // exact committed coordinate at the editor's six-decimal precision.
  await expect(x).toHaveValue(displayedX);
  expect(String(Number(Math.fround(Number(persisted)).toFixed(6)))).toBe(displayedX);
  return { game, file, oldX, newX, persisted, savedPath };
}

/** Exercise the crate category independently of the previously verified scenery X edit. */
export async function checkMccCrate(main: Page, file: string, game: string) {
  const isH2 = game === 'halo2';
  const dialog = main.getByRole('dialog', { name: 'Other game maps', exact: true });
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const source = dialog.locator('p[title]');
  const timeout = 90000;
  const fields = ['X', 'Y', 'Z', 'Yaw °', 'Pitch °', 'Roll °'].map(name =>
    dialog.getByRole('spinbutton', { name, exact: true }));
  async function firstCrate() {
    if (!isH2) await button('Edit placements').click({ timeout });
    const kind = dialog.getByLabel('Placement type', { exact: true });
    await expect(kind).toBeEnabled({ timeout });
    await expect(kind.locator('option', { hasText: isH2 ? /^Crate$/ : /^Crates$/ }), file + ' must contain local crates').toHaveCount(1);
    await kind.selectOption(isH2 ? 'Crate' : 'Crates');
    const first = dialog.locator('.edition-list button').first();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(fields[5]).toBeEnabled();
    return first.innerText();
  }
  const label = await firstCrate();
  const original = await source.getAttribute('title');
  expect(original?.split(/[\\/]/).pop()?.toLowerCase()).toBe(file + '.map');
  const before = await Promise.all(fields.map(async f => Number(await f.inputValue())));
  expect(before.every(Number.isFinite)).toBe(true);
  const values = before.map((value, i) => Math.fround(i < 3
    ? value + [0.25, -0.125, 0.0625][i]
    : (value + (value > 0 ? -1 : 1) * [7, 4, 2][i - 3]) * Math.PI / 180));
  const display = values.map((v, i) => String(Number((i < 3 ? v : v * 180 / Math.PI).toFixed(6))));
  for (const [i, field] of fields.entries()) {
    await field.fill(String(i < 3 ? values[i] : values[i] * 180 / Math.PI));
    await field.press('Enter');
    await expect(field).toHaveValue(display[i]);
  }
  await button('Undo').click();
  await expect(fields[5]).toHaveValue(String(before[5]));
  await expect(fields[4]).toHaveValue(display[4]);
  await button('Redo').click();
  await expect(fields[5]).toHaveValue(display[5]);
  await dialog.getByLabel('Save destination', { exact: true }).selectOption('exports');
  await button('Save a copy · 1').click();
  const status = dialog.getByRole('status').filter({ hasText: /^Saved and reopened / });
  await expect(status.or(dialog.getByRole('alert'))).toBeVisible({ timeout });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  const savedPath = (await status.innerText()).slice('Saved and reopened '.length);
  expect(savedPath).toMatch(/[\\/]exports[\\/]\w+-[0-9a-f-]{36}\.map$/i);
  expect(savedPath).not.toBe(original);
  await expect(button('Save a copy')).toBeDisabled();
  if (!isH2) await button('Browse tags').click();
  expect(await firstCrate()).toBe(label);
  await expect(source).toHaveAttribute('title', savedPath);
  for (const [i, field] of fields.entries()) await expect(field).toHaveValue(display[i]);
  return { game, file, label, before, display, values, savedPath };
}
