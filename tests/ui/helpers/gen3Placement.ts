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
