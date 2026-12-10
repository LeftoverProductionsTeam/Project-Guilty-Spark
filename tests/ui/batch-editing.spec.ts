import { test, expect } from '@playwright/test';
import { chooseTool } from './helpers/navigation';

test('batch review builds only the compatible maps explicitly reviewed', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('guilty-spark-first-run-seen-v1', 'yes');
    const w = window as typeof window & Record<string, any>;
    const map = (id: string, title: string) => ({
      id, title, engine: 'MCC', version: 13, sha256: 'a'.repeat(64),
      modifiedAt: '2026-11-24', creator: 'Test fixture', tagCount: 1, objectCount: 0,
      status: 'imported', projectPath: 'fixture', scenarioType: 0,
    });
    const entries = [map('a', 'Alpha'), map('b', 'Bravo'), map('c', 'Charlie')];
    const digest = 'b'.repeat(64);
    w.isTauri = true;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    w.batchCalls = [];
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      invoke: async (command: string, args: { ids?: string[]; reviewSha256?: string; sharedOnly?: boolean; offset?: number; query?: string }) => {
        if (command === 'bootstrap') return {
          entries, managed: null, settings: { preferredHalo: 'mccSteam', onboardingCompleted: true },
          installation: { libraries: [], diagnostics: [], halo1Installed: false },
          dataDirectory: 'Fixture', inboxDirectory: 'Fixture', diagnostics: [], logs: [],
        };
        if (command === 'import_map_sources') return { entries: [entries[0], entries[1], {...map('xbox','Legacy Xbox'),engine:'Halo Xbox',version:5}], failures: [] };
        if (command === 'search_batch_fields') {
          const { ids = [], sharedOnly, offset = 0, query = '' } = args;
          w.batchCalls.push({ command, ids, sharedOnly, offset, query });
          const matchingProjectIds = ids.filter(id => id !== 'a');
          const field = { class: 'weap', path: 'weapons/pistol', field: 'velocity', label: 'Velocity', kind: 'f32', unit: 'wu/s', matchingProjectIds };
          const matches = (sharedOnly && matchingProjectIds.length !== ids.length) || (query && query.toLowerCase() !== 'pistol') ? [] :
            ids.includes('a') || query ? [field] : [field, ...Array.from({ length: 60 }, (_, i) => ({ ...field, field: 'field-' + (i + 1), label: 'Field ' + (i + 1) }))];
          return {
            fields: matches.slice(offset, offset + 60),
            unreadableMaps: ids.includes('a') ? [{ projectId: 'a', problem: 'Save this map and review again' }] : [],
            totalMatches: matches.length,
          };
        }
        if (command === 'preview_numeric_batch') {
          w.batchCalls.push({ command, ids: args.ids });
          const edit = { before: 10, after: 25, kind: 'f32', unit: 'wu/s', sourceSha256: 'a'.repeat(64), cacheVersion: 13 };
          return {
            rows: args.ids?.map((projectId) => projectId === 'a'
              ? { projectId, edit: null, problem: 'Save this map and review again' }
              : { projectId, edit, problem: null }),
            reviewSha256: args.ids?.includes('a') ? null : digest,
            recoverable: false,
          };
        }
        if (command === 'build_numeric_batch') {
          w.batchCalls.push({ command, ids: args.ids, reviewSha256: args.reviewSha256 });
          return { batchId: 'fixture', published: true, recoverable: false, problem: null, rows: [] };
        }
        if (command === 'plugin:window|scale_factor') return devicePixelRatio;
        if (command === 'plugin:window|inner_size') return { width: innerWidth, height: innerHeight };
        if (command === 'plugin:event|listen') return 1;
        if (['runtime_report', 'discover_halo_connections', 'list_runtime_registrations', 'workspace_layout_names'].includes(command)) return [];
        return null;
      },
    };
  });
  await page.setViewportSize({ width: 780, height: 840 });
  await page.goto('/');
  await chooseTool(page, 'Map library');
  const menu = page.getByRole('button', { name: 'Multi Map Batch Editing', exact: true });
  const batch = page.getByRole('region', { name: 'Multi Map Batch Editing', exact: true });
  const cards = page.locator('.map-card');
  await expect(cards).toHaveCount(3);
  expect((await cards.first().boundingBox())!.width).toBeLessThan(190);
  expect((await cards.first().boundingBox())!.height).toBeLessThan(145);
  await expect(batch).toBeHidden();
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
  await expect(batch.getByText('Add at least two Custom Edition or MCC maps.')).toBeVisible();
  const target = batch.getByText('Drop maps from your library or File Explorer', { exact: true });
  await cards.filter({ hasText: 'Bravo' }).dragTo(target);
  await cards.filter({ hasText: 'Charlie' }).dragTo(target);
  await expect(batch.getByText('Maps · 2 selected', { exact: true })).toBeVisible();
  const fields = batch.getByRole('listbox', { name: 'Editable tag field', exact: true });
  await expect(fields.locator('optgroup')).toHaveAttribute('label', 'weapons/pistol (weap)');
  await expect(batch.getByText('1–60 of 61 fields')).toBeVisible();
  await batch.getByRole('button', { name: 'Next fields' }).click();
  await expect(fields.getByRole('option')).toHaveText('Field 60 · wu/s');
  await batch.getByRole('button', { name: 'Previous fields' }).click();
  await expect(fields.getByRole('option').first()).toHaveText('Velocity · wu/s');
  const query = batch.getByRole('searchbox', { name: 'Tag or field' });
  await query.fill('made up');
  await expect(batch.getByText('No shared editable numeric fields match.')).toBeVisible();
  await query.fill('pistol');
  await expect(fields.getByRole('option')).toHaveText('Velocity · wu/s');
  await batch.getByRole('button', { name: 'Close batch editing' }).click();
  await expect(menu).toBeFocused();
  await menu.click();
  await expect(batch.getByText('Maps · 2 selected', { exact: true })).toBeVisible();
  await query.clear();

  await batch.getByRole('button', { name: 'Select saved solo maps' }).click();
  await expect(batch.getByRole('status').filter({ hasText: 'Alpha · Save this map' })).toBeVisible();
  await expect(fields).toHaveCount(0);
  await batch.getByRole('checkbox', { name: 'Include fields missing from some maps' }).check();
  await fields.selectOption({ label: 'Velocity · wu/s · 2/3 maps' });
  await batch.getByRole('spinbutton', { name: 'New value' }).fill('25');
  await batch.getByRole('button', { name: 'Review every map' }).click();
  const review = batch.getByRole('list', { name: 'Per-map review' });
  await expect(review).toContainText('Alpha · Save this map and review again');
  await expect(batch.getByRole('button', { name: 'Build and verify batch' })).toBeDisabled();

  await batch.getByRole('button', { name: 'Review 2 compatible maps' }).click();
  await expect(batch.getByRole('checkbox', { name: /Alpha/ })).not.toBeChecked();
  await expect(review.getByRole('listitem')).toHaveCount(2);
  await expect(review).toContainText('Bravo');
  await expect(review).toContainText('Charlie');
  await expect(review).not.toContainText('Alpha');
  await batch.getByRole('button', { name: 'Build and verify batch' }).click();
  await expect(batch.getByRole('button', { name: 'Open batch output' })).toBeVisible();
  const calls = await page.evaluate(() => (window as typeof window & Record<string, any>).batchCalls);
  expect(calls).toEqual(expect.arrayContaining([
    { command: 'search_batch_fields', ids: ['b', 'c'], sharedOnly: true, offset: 60, query: '' },
    { command: 'search_batch_fields', ids: ['a', 'b', 'c'], sharedOnly: true, offset: 0, query: '' },
    { command: 'search_batch_fields', ids: ['a', 'b', 'c'], sharedOnly: false, offset: 0, query: '' },
  ]));
  expect(calls.filter((call: { command: string }) => call.command !== 'search_batch_fields')).toEqual([
    { command: 'preview_numeric_batch', ids: ['a', 'b', 'c'] },
    { command: 'preview_numeric_batch', ids: ['b', 'c'] },
    { command: 'build_numeric_batch', ids: ['b', 'c'], reviewSha256: 'b'.repeat(64) },
  ]);
  await batch.getByRole('button', { name: 'Clear selection' }).click();
  await target.scrollIntoViewIfNeeded();
  const bounds = (await target.boundingBox())!;
  const consumed = await page.evaluate(({ x, y }) => !window.dispatchEvent(new CustomEvent('guilty-spark-map-source-drop', {
    cancelable: true, detail: { paths: ['alpha.map', 'bravo.map', 'legacy.map'], x, y },
  })), { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
  expect(consumed).toBe(true);
  await expect(batch.getByRole('status').filter({ hasText: '1 opened for inspection' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Legacy Xbox', includeHidden: true })).toHaveCount(1);
  await expect(batch.getByRole('checkbox', { name: 'Alpha MCC' })).toBeChecked();
  await expect(batch.getByRole('checkbox', { name: 'Bravo MCC' })).toBeChecked();
  await expect(batch.getByRole('checkbox', { name: /Legacy Xbox/ })).toHaveCount(0);
});
