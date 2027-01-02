import { expect, type Page } from '@playwright/test';

/** Caller opens the installed map's tag directory in a disposable Spark library. */
export async function checkGen3Placement(main: Page, file: string, game: string, swap=false, play=false) {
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
  const campaign = ['010_jungle','sc100','c100'].includes(basename);
  if (campaign) await expect(button('Play campaign')).toBeEnabled();
  if (game === 'haloreach' || basename === 'salvation') await expect(button('Play campaign')).toHaveCount(0);
  const oldX = Number.parseFloat(await x.inputValue());
  expect(Number.isFinite(oldX)).toBe(true);
  const newX = Number((oldX + 0.25).toFixed(6));
  // Commit rounds to the actual scenario float before formatting the input.
  const displayedX = String(Number(Math.fround(newX).toFixed(6)));
  await x.fill(String(newX));
  await x.blur();
  await expect(save).toBeEnabled();
  if (campaign) await expect(button('Save a copy & play')).toBeEnabled();
  await expect(x).toHaveValue(displayedX);
  await button('Undo').click();
  await expect(x).toHaveValue(String(oldX));
  await expect(button('Save a copy')).toBeDisabled();
  await button('Redo').click();
  await expect(x).toHaveValue(displayedX);

  const asset=dialog.getByRole('combobox',{name:'Asset from this map',exact:true});
  let replacement:{from:string;to:string;name:string}|undefined;
  const size=dialog.getByRole('spinbutton',{name:'Size ×',exact:true});
  let multiplier:number|undefined;
  if(swap){
    const initial=await size.inputValue();
    multiplier=Number(initial)===1.25?0.75:1.25;
    await size.fill(String(multiplier));
    await size.press('Enter');
    await button('Undo').click();
    await expect(size).toHaveValue(initial);
    await button('Redo').click();
    await expect(size).toHaveValue(String(multiplier));
    const from=await asset.inputValue();
    const options=await asset.locator('option').evaluateAll(nodes=>nodes.map(o=>({id:o.value,name:o.text})));
    const original=options.find(o=>o.id===from);
    const other=options.find(o=>o.name!==original?.name);
    if(!other||!original)throw Error('Expected two distinct local scenery references');
    replacement={from,to:other.id,name:other.name};
    await asset.selectOption(other.id);
    await button('Undo').click();
    await expect(asset).toHaveValue(from);
    await expect(x).toHaveValue(displayedX);
    await button('Redo').click();
    await expect(asset).toHaveValue(other.id);
  }
  const pickups: {kind:string; from:string; to:string; name:string; seconds?:number}[]=[];
  const timer=dialog.getByRole('spinbutton',{name:/^Multiplayer respawn/});
  if(swap && (basename==='salvation'||basename==='sc100')){
    const category=dialog.getByLabel('Placement type',{exact:true});
    for(const kind of (basename==='sc100'?['Vehicles','Equipment','Weapons']:['Equipment','Weapons'])){
      await category.selectOption(kind);
      const from=await asset.inputValue();
      const choices=await asset.locator('option').evaluateAll(nodes=>nodes.map(o=>({id:o.value,name:o.text})));
      const other=choices.find(o=>o.name!==choices.find(c=>c.id===from)?.name);
      if(!other)throw Error('No alternate placement for '+kind);
      await asset.selectOption(other.id);
      await button('Undo').click();
      await expect(asset).toHaveValue(from);
      await button('Redo').click();
      await expect(asset).toHaveValue(other.id);
      let seconds:number|undefined;
      if(kind==='Vehicles')await expect(timer).toHaveCount(0);
      else {
        const prior=await timer.inputValue();
        seconds=prior==='37'?42:37;
        await timer.fill(String(seconds));
        await timer.press('Enter');
        await button('Undo').click();
        await expect(timer).toHaveValue(prior);
        await button('Redo').click();
        await expect(timer).toHaveValue(String(seconds));
      }
      pickups.push({kind,from,to:other.id,name:other.name,seconds});
    }
    await category.selectOption('Scenery');
  }
  const grouped=swap&&basename==='salvation';
  if(grouped){
    await button('Move as group').click();
    await dialog.locator('.edition-list button').nth(1).click();
    const pivot=dialog.getByRole('spinbutton',{name:'Pivot size ×',exact:true});
    await expect(pivot).toHaveValue(String(multiplier));
    await dialog.getByLabel('Group multiplier',{exact:true}).fill('2');
    await button('Resize group').click();
    await expect(pivot).toHaveValue(String(multiplier!*2));
    await button('Undo').click();
    await expect(pivot).toHaveValue(String(multiplier));
    await button('Redo').click();
    multiplier=multiplier!*2;
    await expect(pivot).toHaveValue(String(multiplier));
    await button('End group · 2').click();
  }
  const destination = dialog.getByLabel('Save destination', { exact: true });
  await destination.selectOption('exports');
  await expect(destination).toHaveValue('exports');
  await (play ? button('Save a copy & play') : button('Save a copy · '+(1+pickups.length+Number(grouped)))).click();
  const status = dialog.getByRole('status').filter({ hasText: play ? /^Closed sc100 preview\..*Saved and reopened / : /^Saved and reopened / });
  const alert = dialog.getByRole('alert');
  await expect(status.or(alert)).toBeVisible({ timeout: play ? 140000 : timeout });
  if (await alert.count()) throw Error(await alert.innerText());
  const savedPath = (await status.innerText()).split('Saved and reopened ')[1];
  expect(savedPath).toMatch(/[\\/]exports[\\/]\w+-[0-9a-f-]{36}\.map$/i);
  expect(savedPath).not.toBe(originalPath);
  await expect(source).toHaveAttribute('title', savedPath);
  if (campaign) await expect(button('Play campaign')).toBeEnabled();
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
  if(replacement){
    await expect(size).toHaveValue(String(multiplier));
    await expect(asset).toHaveValue(replacement.to);
    await expect(asset.locator('option:checked')).toHaveText(replacement.name);
  }
  for(const change of pickups){
    await dialog.getByLabel('Placement type',{exact:true}).selectOption(change.kind);
    if(change.seconds!==undefined)await expect(timer).toHaveValue(String(change.seconds));
    await expect(asset).toHaveValue(change.to);
    await expect(asset.locator('option:checked')).toHaveText(change.name);
  }
  return { game, file, oldX, newX, persisted, savedPath, replacement, multiplier, pickups };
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

/** Rotate the first campaign start's three local overrides, then check the reopened selections. */
export async function checkH2Loadout(main: Page, file: string, game: string) {
  const dialog = main.getByRole('dialog', { name: 'Other game maps', exact: true });
  const button = (name: string) => dialog.getByRole('button', { name, exact: true });
  const source = dialog.locator('p[title]');
  const timeout = 90000;
  const fields = ['Character', 'Primary weapon', 'Secondary weapon'].map(name =>
    dialog.getByRole('combobox', { name, exact: true }));
  async function firstStart() {
    const kind = dialog.getByLabel('Placement type', { exact: true });
    await expect(kind).toBeEnabled({ timeout });
    await kind.selectOption('AI start');
    const first = dialog.locator('.edition-list button').first();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    await expect(fields[0]).toBeEnabled();
    return first.innerText();
  }
  const label = await firstStart();
  if (process.env.SPARK_QA_H2_ALTERNATE) {
    const starts = dialog.locator('.edition-list button');
    const second = starts.filter({hasText:/ · Start 2$/}).first();
    const name = (await second.innerText()).replace(/ · Start 2$/, '');
    await second.click();
    const squad = dialog.getByRole('button', {name:/^Select squad · /});
    const count = Number((await squad.innerText()).split(' · ').pop());
    expect(count).toBeGreaterThan(1);
    await squad.click();
    const pivot = dialog.getByLabel('Group pivot', {exact:true});
    await expect(pivot.locator('option:checked')).toContainText(name + ' · Start 2');
    await expect(pivot.locator('option')).toHaveCount(count);
    const members = await pivot.locator('option').allTextContents();
    for (let n = 1; n <= count; n++)
      expect(members.some(text => text.endsWith(' · ' + name + ' · Start ' + n))).toBe(true);
    const axis = dialog.getByRole('spinbutton', {name:'X',exact:true});
    const originalX = await axis.inputValue();
    await axis.fill(String(Number(originalX) + 1));
    await axis.press('Enter');
    await expect(button('Save a copy · ' + count)).toBeEnabled();
    await button('Undo').click();
    await expect(axis).toHaveValue(originalX);
    await expect(button('Save a copy')).toBeDisabled();
    await button('End group · ' + count).click();
    await dialog.getByLabel('Placement type', {exact:true}).selectOption('AI start');
    await starts.first().click();
    await expect(starts.first()).toHaveText(label);
  }
  const original = await source.getAttribute('title');
  expect(original?.split(/[\\/]/).pop()?.toLowerCase()).toBe(file + '.map');
  const selections = () => Promise.all(fields.map(async field => Number(await field.inputValue())));
  const before = await selections();
  const values: number[] = [];
  const paths: string[] = [];
  for (const [i, field] of fields.entries()) {
    const choices = await field.locator('option').evaluateAll(options =>
      options.map(o => ({ value: Number((o as HTMLOptionElement).value), path: (o as HTMLOptionElement).title })));
    const next = choices.find(c => c.path && c.value >= 0 && c.value !== before[i] &&
      (i !== 2 || c.value !== values[1]));
    if (!next) throw Error('No alternate campaign palette choice for ' + label + ' field ' + i);
    await field.selectOption(String(next.value));
    values.push(next.value);
    paths.push(next.path);
  }
  expect(await selections()).toEqual(values);
  for (let i = fields.length - 1; i >= 0; i--) {
    await button('Undo').click();
    expect(await selections()).toEqual([...values.slice(0, i), ...before.slice(i)]);
  }
  await expect(button('Save a copy')).toBeDisabled();
  for (const _field of fields) await button('Redo').click();
  expect(await selections()).toEqual(values);
  // Undo clears the category filter. Select the first two physical starts again.
  await firstStart();
  await button('Move as group').click();
  await dialog.locator('.edition-list button').nth(1).click();
  await expect(button('End group · 2')).toBeVisible();
  const x = dialog.getByRole('spinbutton', { name: 'X', exact: true });
  const oldX = await x.inputValue();
  const groupX = Math.fround(Number(oldX) + 0.5);
  const shown = String(Number(groupX.toFixed(6)));
  await x.fill(String(groupX));
  await x.press('Enter');
  await expect(button('Save a copy · 2')).toBeEnabled();
  await button('Undo').click();
  await expect(x).toHaveValue(oldX);
  await expect(button('Save a copy · 1')).toBeEnabled();
  expect(await selections()).toEqual(values);
  await button('Redo').click();
  await expect(x).toHaveValue(shown);
  const grouped=Boolean(process.env.SPARK_QA_H2_ALTERNATE);
  if(grouped){
    await button('Copy loadout to 1 other start').click();
    await button('Undo').click();
    await expect(x).toHaveValue(shown);
    await button('Redo').click();
    await expect(x).toHaveValue(shown);
  }
  await dialog.getByLabel('Save destination', { exact: true }).selectOption('exports');
  await button('Save a copy · 2').click();
  const status = dialog.getByRole('status').filter({ hasText: /^Saved and reopened / });
  await expect(status.or(dialog.getByRole('alert'))).toBeVisible({ timeout });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  const savedPath = (await status.innerText()).slice('Saved and reopened '.length);
  expect(savedPath).toMatch(/[\\/]exports[\\/]\w+-[0-9a-f-]{36}\.map$/i);
  expect(savedPath).not.toBe(original);
  await expect(button('Save a copy')).toBeDisabled();
  expect(await firstStart()).toBe(label);
  await expect(source).toHaveAttribute('title', savedPath);
  expect(await selections()).toEqual(values);
  for (const [i, field] of fields.entries()) await expect(field.locator('option:checked')).toHaveAttribute('title', paths[i]);
  await expect(x).toHaveValue(shown);
  return { game, file, label, before, values, paths, groupX, grouped, savedPath };
}
