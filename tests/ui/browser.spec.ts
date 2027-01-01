import {chooseTool,openDrawer,openStudioMenu,revealPagedControl} from './helpers/navigation';
import { test, expect } from '@playwright/test';
test('Storage keeps source cleanup separate from saved preview memory limits',async({page})=>{
 await page.setViewportSize({width:1280,height:720});await page.goto('/');await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Storage & Cache',exact:true}).click();
 const panel=page.getByRole('region',{name:'Storage and cache settings'});await expect(panel).toBeVisible();await expect(panel.getByText('Open the desktop app to inspect local files and configure disk budgets.')).toBeVisible();await expect(panel.getByRole('button',{name:'Inspect storage',exact:true})).toBeDisabled();
 await panel.locator('summary').filter({hasText:'Preview memory & graphics'}).click();await panel.getByLabel('Reusable preview cache').fill('32');await panel.getByLabel('Textures per viewport').fill('128');await panel.getByLabel('Warm map renderers').fill('1');await revealPagedControl(panel.getByRole('button',{name:'Save preview limits',exact:true,includeHidden:true}));await panel.getByRole('button',{name:'Save preview limits',exact:true}).click();
 expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('spark.previewBudgets.v1')!))).toEqual({decodedMiB:32,textureMiB:128,warmEditors:1,inspectionMiB:256});await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Storage & Cache',exact:true}).click();await panel.locator('summary').filter({hasText:'Preview memory & graphics'}).click();await expect(panel.getByLabel('Reusable preview cache')).toHaveValue('32');expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
});

test('Interface Studio transfers a theme to a fresh library and remembers it',async({page,browser})=>{
  const open=async(p:typeof page)=>{
    await p.goto('/');
    await chooseTool(p,'Settings & tools');
    await p.getByRole('tab',{name:'Interface Studio',exact:true}).click();
    await p.getByText('Share or import a theme',{exact:true}).click();
  };
  await open(page);
  await page.locator('.interface-theme-unsc').click();
  const ready=page.waitForEvent('download');
  await page.getByRole('button',{name:'Export theme'}).click();
  const file=await ready;
  const recipient=await browser.newPage({baseURL:page.url(),viewport:{width:1280,height:720}});
  try{
    await open(recipient);
    const button=recipient.locator('.interface-theme-unsc');
    await expect(button).toHaveAttribute('aria-pressed','false');
    await recipient.getByLabel('Import theme',{exact:true}).setInputFiles(await file.path());
    await recipient.getByRole('button',{name:'Apply theme'}).click();
    await expect(button).toHaveAttribute('aria-pressed','true');
    await recipient.reload();
    await open(recipient);
    await expect(button).toHaveAttribute('aria-pressed','true');
    expect(await recipient.locator('.interface-studio').evaluate(e=>e.scrollWidth-e.clientWidth)).toBe(0);
  }finally{await recipient.close();await file.delete();}
});

test('Interface Studio keeps compact categories, keyboard navigation and saved place',async({page})=>{
  await page.setViewportSize({width:1280,height:720});await page.goto('/');
  await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  const categories=page.getByRole('tablist',{name:'Interface categories'});
  await expect(categories.getByRole('tab')).toHaveCount(4);
  await expect(page.locator('.interface-theme-option')).toHaveCount(5);
  const bounds=await page.locator('.interface-studio').evaluate(e=>({scroll:e.scrollHeight-e.clientHeight,extra:e.scrollWidth-e.clientWidth}));
  expect(bounds.scroll).toBeLessThanOrEqual(2);expect(bounds.extra).toBe(0);
  await categories.getByRole('tab',{name:'Appearance',exact:true}).focus();await page.keyboard.press('ArrowRight');
  await expect(categories.getByRole('tab',{name:'Window',exact:true})).toBeFocused();
  await expect(page.getByLabel('Whole window transparency',{exact:true})).toBeVisible();
  await categories.getByRole('tab',{name:'Menu sounds',exact:true}).click();
  await expect(page.getByLabel('UI sound volume',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:/sound preview$/})).toHaveCount(3);
  expect(await page.locator('.interface-studio').evaluate(e=>e.scrollHeight-e.clientHeight)).toBeLessThanOrEqual(2);
  await page.reload();await chooseTool(page,'Settings & tools');await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await expect(categories.getByRole('tab',{name:'Menu sounds',exact:true})).toHaveAttribute('aria-selected','true');
  await categories.getByRole('tab',{name:'Header art',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Header & workspace image',exact:true})).toBeVisible();
  await page.setViewportSize({width:800,height:600});
  for(const name of ['Appearance','Window','Menu sounds','Header art'])await expect(categories.getByRole('tab',{name,exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
});
test('runtime dock shows primary actions and keeps secondary actions one click away',async({page})=>{
  for(const size of [{width:1500,height:950},{width:1280,height:768},{width:1024,height:640}]){
    await page.setViewportSize(size);await page.goto('/');
    const dock=page.getByRole('contentinfo',{name:'Runtime & Tools Dock'});
    await expect(page.getByLabel('Active Halo runtime',{exact:true})).toHaveCount(1);
    await expect(dock.getByRole('combobox')).toHaveCount(0);
    for(const name of ['Play Halo','Edit level','Edit tags','Build','Find games','More actions'])await expect(dock.getByRole('button',{name:new RegExp(`^${name}`)})).toBeVisible();
    const bounds=await dock.evaluate(element=>{const r=element.getBoundingClientRect();return {bottom:r.bottom,extra:element.scrollWidth-element.clientWidth,clipped:[...element.querySelectorAll('.runtime-dock-actions>button')].some(button=>button.getBoundingClientRect().right>r.right)};});
    expect(bounds.bottom).toBeLessThanOrEqual(size.height);expect(bounds.extra).toBe(0);expect(bounds.clipped).toBe(false);
    await dock.getByRole('button',{name:'More actions',exact:true}).click();
    for(const name of ['Test Scene','Publish','Host','Legacy tools'])await expect(dock.getByRole('button',{name:new RegExp('^'+name)})).toBeVisible();
  }
});

test('linked Halo sound segments decode in link order without an inserted gap', async ({page}) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const {createEmitter, decodeSoundChain} = await import('/src/spatialAudio.ts');
    const sourceSha256 = 'a'.repeat(64), context = new OfflineAudioContext(1, 882, 44100),
      hash = async (data: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)),
        b => b.toString(16).padStart(2, '0')).join('');
    async function wave(value: number) {
      const bytes = new Uint8Array(44 + 882), view = new DataView(bytes.buffer),
        text = (at: number, s: string) => [...s].forEach((c,i) => view.setUint8(at+i,c.charCodeAt(0)));
      text(0,'RIFF');view.setUint32(4,bytes.length-8,true);text(8,'WAVE');text(12,'fmt ');
      view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
      view.setUint32(24,44100,true);view.setUint32(28,88200,true);view.setUint16(32,2,true);
      view.setUint16(34,16,true);text(36,'data');view.setUint32(40,882,true);
      for(let i=0;i<441;i++) view.setInt16(44+i*2,value,true);
      return {name:'Synthetic segment',mime:'audio/wav' as const,bytes:[...bytes],sha256:await hash(bytes),
        sourceSha256,sourceSampleSha256:await hash(bytes.slice(44))};
    }
    const clips = [await wave(-3276),await wave(6553)], calls: number[] = [],
      emitter = createEmitter(9,'Synthetic linked sample'),
      permutations = [0,2].map((permutation,i) => ({pitchRange:0,permutation,name:'segment',format:'PCM',
        channels:1,sampleRate:44100,byteLength:882,embedded:true,available:true,
        sha256:clips[i].sourceSampleSha256,durationSeconds:.01,reason:null,
        nextPermutation:i === 0 ? 2 : null,chainStart:i===0})),
      report = {tagId:9,tagPath:'synthetic',sourceSha256,permutations,warnings:[]};
    const combined = await decodeSoundChain(context,emitter,report,sourceSha256,async index => {
      calls.push(index);return clips[index===0?0:1];
    });
    const samples = combined.getChannelData(0);
    let rejectedAfterStop = false;
    try { await decodeSoundChain(context,emitter,report,sourceSha256,async () => clips[0],() => true); }
    catch { rejectedAfterStop = true; }
    return {calls,length:combined.length,first:samples[440],second:samples[441],rejectedAfterStop};
  });
  expect(result.calls).toEqual([0,2]);expect(result.length).toBe(882);
  expect(result.first).toBeCloseTo(-.1,3);expect(result.second).toBeCloseTo(.2,3);
  expect(result.rejectedAfterStop).toBe(true);
});

test('spatial sound rehearsal renders the correct ear, falloff and solo bus in Web Audio',async({page})=>{
  await page.goto('/');
  const result=await page.evaluate(async()=>{
    const {SpatialSoundMixer,createEmitter,emptySoundScene}=await import('/src/spatialAudio.ts');
    async function render(position:[number,number,number],reverse=false,soloOther=false){
      const context=new OfflineAudioContext(2,48000,48000),buffer=context.createBuffer(1,48000,48000),samples=buffer.getChannelData(0);for(let i=0;i<samples.length;i++)samples[i]=Math.sin(i*2*Math.PI*700/48000)*.1;
      const scene=emptySoundScene(),emitter=createEmitter(1,'Synthetic audio test',position);emitter.loop=false;scene.master=1;scene.emitters=[emitter];if(soloOther)scene.buses.music.solo=true;
      const mixer=new SpatialSoundMixer(context,async()=>buffer);mixer.configure(scene);mixer.setListener({position:[0,0,0],forward:reverse?[-1,0,0]:[1,0,0],up:[0,0,1]});await mixer.play(emitter);const rendered=await context.startRendering();const energy=[0,1].map(channel=>{const data=rendered.getChannelData(channel);let sum=0;for(let i=9600;i<data.length;i++)sum+=data[i]*data[i];return sum/(data.length-9600);});mixer.dispose();return energy;
    }
    return {right:await render([0,-2,0]),left:await render([0,2,0]),reverse:await render([0,-2,0],true),far:await render([0,-10,0]),solo:await render([0,-2,0],false,true)};
  });
  expect(result.right[1]).toBeGreaterThan(result.right[0]*1.2);expect(result.left[0]).toBeGreaterThan(result.left[1]*1.2);expect(result.reverse[0]).toBeGreaterThan(result.reverse[1]*1.2);
  const near=result.right[0]+result.right[1],far=result.far[0]+result.far[1];expect(far/near).toBeGreaterThan(.03);expect(far/near).toBeLessThan(.05);expect(result.solo[0]+result.solo[1]).toBeLessThan(1e-8);
});
test('sidebar keeps every workspace visible in tall and short windows', async ({ page }) => {
  for (const size of [{width:1280,height:944},{width:1280,height:768},{width:1024,height:640}]) {
    await page.setViewportSize(size);await page.goto('/');
    const sidebar=page.locator('.sidebar');
    await expect(page.getByRole('button',{name:'Toggle workspace navigation',exact:true})).toBeVisible();
    if(!await sidebar.isVisible())await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();await expect(sidebar.getByRole('navigation',{name:'Workspaces'})).toBeVisible();
    const overflow=await sidebar.evaluate(element=>{
      const box=element.getBoundingClientRect();
      return {extra:element.scrollHeight-element.clientHeight,clipped:[...element.querySelectorAll('.nav-item')].filter(item=>{const r=item.getBoundingClientRect();return r.top<box.top-1||r.bottom>box.bottom+1;}).map(item=>item.textContent)};
    });
    expect(overflow,`${size.width}x${size.height}`).toEqual({extra:0,clipped:[]});
    const rows=await sidebar.locator('.nav-item').evaluateAll(items=>['Map library','Start here','Tag editor'].map(name=>{const element=items.find(item=>item.getAttribute('aria-label')===name)!;return element.getBoundingClientRect().height;}));
    expect(new Set(rows).size).toBe(1);
    await expect(sidebar.getByRole('button',{name:'Community Thanks',exact:true})).toBeVisible();
    await expect(sidebar.getByRole('button',{name:'Settings & tools',exact:true})).toBeVisible();
  }
});
test('workspace search keeps focus bounded and navigates with the keyboard', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#gs-window-header')).toBeVisible();
  const launcher=page.getByRole('button',{name:/Find tools/});
  await openStudioMenu(page);
  await launcher.click();
  const search=page.getByRole('textbox',{name:'Search workspaces'});
  await expect(search).toBeFocused();
  await search.fill('zzzz-no-workspace');
  await search.press('ArrowUp');await search.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByText('No matching Spark tools.',{exact:false})).toBeVisible();
  await search.fill('QuickForge');await search.press('Enter');
  await page.getByRole('button',{name:'Create a new Halo level',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Make a place to play.'})).toBeVisible();
  await revealPagedControl(page.getByRole('button',{name:'Create editable map',exact:true,includeHidden:true}));await expect(page.getByRole('button',{name:'Create editable map',exact:true})).toBeDisabled();
  await expect(page.locator('#gs-window-header')).toBeVisible();await openStudioMenu(page);await launcher.click();await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Studio options',{exact:true})).toBeFocused();
});
test('browser preview states native boundaries and navigates workspaces', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#gs-window-header')).toBeVisible();
  await expect(page.locator('#gs-window-header').getByRole('button', { name: 'HOME', exact: true })).toHaveCount(0);
  await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  const home=page.locator('.gs-nav-home');await expect(home).toContainText('Home & first setup');await expect(home.getByRole('button',{name:'Map library',exact:true})).toBeVisible();await expect(home.getByRole('button',{name:'Start here',exact:true})).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start here', exact: true })).toBeVisible();
  await chooseTool(page,"Map library");
  await expect(page.getByRole('heading', { name: 'Map library' })).toBeVisible();
  await chooseTool(page,"Tag editor");
  await expect(page.getByRole('heading', { name: 'Choose a world to work on' })).toBeVisible();
  await chooseTool(page,"Settings & tools");
  await expect(page.getByRole('heading', { name: 'Games & tools', exact: true })).toBeVisible();
  await expect(page.getByText('The desktop app checks installed tools and map sources.', { exact: false })).toBeVisible();
  for(const name of ['Map library','Tag editor','Settings & tools']){
    await chooseTool(page,name);await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
    const menu=page.locator('.gs-navigation-drawer'),selected=menu.locator('[aria-current="page"]');
    await expect(menu.getByLabel('Current workspace',{exact:true})).toHaveText(name);
    await expect(selected).toHaveCount(1);await expect(selected).toHaveAccessibleName(name);
    await expect(selected.locator('.gs-workspace-current-mark')).toBeVisible();
    expect(await selected.evaluate(element=>getComputedStyle(element,'::before').display)).toBe('none');
    await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  }
  await chooseTool(page,'Map library');
  await page.getByRole('button', { name: 'Import map or archive', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('desktop application');
});
test('preservation and runtime workspaces disclose unavailable evidence without fake controls', async ({
  page,
}) => {
  await page.goto('/');
  await chooseTool(page,"Compare variants");
  await expect(page.getByRole('heading', { name: 'Import two map variants' })).toBeVisible();
  await chooseTool(page,"Online");
  await expect(
    page.getByText('Open the desktop app to check Halo installations, browse live games or host.'),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recheck runtimes', exact: true })).toBeDisabled();
  await chooseTool(page,"Level editor");
  await page.getByRole('button',{name:'Connect to a running Halo game',exact:true}).click();
  await page.getByRole('combobox',{name:'Editing target',exact:true}).selectOption('live');
  await openDrawer(page,'Game connection');
  // MCC live-write consent is available only after deliberately choosing MCC.
  await openStudioMenu(page);await page.getByRole('combobox',{name:'Active Halo runtime',exact:true}).selectOption('mccSteam');await page.keyboard.press('Escape');
  await expect(
    page.getByRole('heading', { name: 'Live Halo 1 objects · MCC' }),
  ).toBeVisible();
  const connect=page.getByRole('button', { name: 'Connect current Halo 1 session',exact:true });
  await expect(connect).toBeDisabled();
  await page.getByRole('checkbox',{name:'I launched MCC using Anti-Cheat Disabled in Steam'}).check();
  await expect(connect).toBeDisabled();
  await expect(page.getByRole('button', { name: /Spawn|Dispatch/ })).toHaveCount(0);
  await chooseTool(page,"Build & playtest");
  await expect(page.getByRole('heading', { name: 'Choose a world to work on' })).toBeVisible();
});
test('help modal traps focus and restores it after Escape', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#gs-window-header')).toBeVisible();
  const help = page.getByRole('button', { name: 'Help & shortcuts' });
  await openStudioMenu(page);
  await help.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Back to the workbench' }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close help' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByLabel('Studio options',{exact:true})).toBeFocused();
});

test('Dark Glow saves custom colors and keeps text white on dark surfaces',async({page})=>{
  await page.goto('/');
  await chooseTool(page,"Settings & tools");
  await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await revealPagedControl(page.locator('.interface-theme-dark-glow'));await page.locator('.interface-theme-dark-glow').click();
  await expect(page.locator('html')).toHaveAttribute('data-gs-theme','dark-glow');
  const choose=async(label:string,color:string)=>{const control=page.getByLabel(label,{exact:true});await revealPagedControl(control);return control.evaluate((element,value)=>{
    const input=element as HTMLInputElement;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
  },color);};
  const card = page.locator('.analysis-card').first();
  const darkSurface = await card.evaluate(element => getComputedStyle(element).backgroundColor);
  expect(darkSurface).toMatch(/^(?:rgb\(|color\(srgb )/);
  await choose('Primary glow color','#ff5d9c');await choose('Secondary glow color','#83ffcd');
  const strength=page.getByRole('slider',{name:'Glow strength',exact:true,includeHidden:true});await revealPagedControl(strength);await strength.focus();await strength.press('End');
  await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--gs-glow-primary').trim())).toBe('#ff5d9c');
  await expect(card).toHaveCSS('background-color',darkSurface);
  await expect(page.getByRole('heading',{name:'Interface Studio',includeHidden:true})).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(page.getByRole('button',{name:'Restore defaults',exact:true,includeHidden:true})).toHaveCSS('color','rgb(255, 255, 255)');
  await choose('Primary glow color','#ffffff');
  await expect(page.getByRole('button',{name:'Restore defaults',exact:true,includeHidden:true})).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(card).toHaveCSS('background-color',darkSurface);
  await choose('Primary glow color','#ff5d9c');await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-gs-theme','dark-glow');
  await chooseTool(page,"Settings & tools");
  await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await expect(page.getByLabel('Primary glow color',{exact:true})).toHaveValue('#ff5d9c');
  await expect(page.getByLabel('Secondary glow color',{exact:true})).toHaveValue('#83ffcd');
  await expect(page.getByRole('slider',{name:'Glow strength',exact:true,includeHidden:true})).toHaveValue('100');
  await revealPagedControl(strength);await strength.focus();await strength.press('Home');
  await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--gs-glow-percent').trim())).toBe('0%');
});


test('the application Monitor portrait and glowing menu are available before any Halo is connected',async({page})=>{
 await page.goto('/');const image=page.locator('[data-spark-emblem="app-monitor"]');await expect(image).toBeVisible();
 expect(await image.evaluate((node:HTMLImageElement)=>node.complete&&node.naturalWidth===256&&node.naturalHeight===256)).toBe(true);
 await expect(page.locator('.gs-spark-eye')).toBeVisible();await expect(page.getByLabel('Loading Guilty Spark model',{exact:true})).toHaveCount(0);
 await expect(page.locator('.gs-spark-capture,.gs-spark-emblem canvas')).toHaveCount(0);await chooseTool(page,'Features & workflows');await expect(image).toBeVisible();await expect(page.locator('.gs-spark-capture,.gs-spark-emblem canvas')).toHaveCount(0);
 const idle=await page.locator('.gs-spark-emblem').evaluate(node=>getComputedStyle(node).filter);await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).hover();
 await expect.poll(()=>page.locator('.gs-spark-emblem').evaluate(node=>getComputedStyle(node).filter)).not.toBe(idle);
 const favicon=page.locator('link[rel=icon]');await expect(favicon).toHaveAttribute('type','image/png');
});

test('Workspace glass follows user settings across menus and window sizes',async({page})=>{
  await page.goto('/');
  await chooseTool(page,'Settings & tools');
  await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await page.getByRole('tab',{name:'Window',exact:true}).click();
  const slider=page.getByLabel('Panel opacity',{exact:true});
  await expect(slider).toHaveValue('72');
  const palette=()=>page.locator('.application').evaluate(el=>getComputedStyle(el).backgroundImage);
  const glass=await palette();
  await slider.press('End');
  await expect(slider).toHaveValue('100');
  await expect(page.getByLabel('Frosted glass',{exact:true})).toBeChecked();
  expect(await palette()).toBe(glass);
  await slider.press('ArrowLeft');
  await expect(slider).toHaveValue('99');
  expect(await palette()).toBe(glass);
  await slider.press('Home');
  await expect(slider).toHaveValue('42');
  await page.reload();
  await expect(page.locator('html')).toHaveCSS('--gs-panel-opacity','42%');
  const main=page.locator('.application > .main-content');
  const inset=await main.evaluate(el=>getComputedStyle(el).paddingLeft);
  await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  const nav=page.locator('.gs-navigation-drawer');
  await expect(main).toHaveCSS('padding-left',inset);
  const heading=nav.locator('.gs-nav-heading');
  const name=await heading.locator('strong').boundingBox(),action=await heading.locator('button').first().boundingBox();
  expect(action!.x-name!.x-name!.width).toBeLessThanOrEqual(6);
  await expect(nav).toHaveCSS('backdrop-filter',/blur/);
  await expect(nav.locator('.gs-nav-home>.sidebar-label')).toBeVisible();
  for(const width of [850,1024,1280,1920,2560,3440]){
    await page.setViewportSize({width,height:800});
    await expect.poll(()=>nav.locator('.gs-nav-groups').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(1);
    expect(await nav.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    expect((await nav.boundingBox())!.width).toBeLessThanOrEqual(228);
  }
  await page.getByRole('button',{name:'Toggle workspace navigation',exact:true}).click();
  await chooseTool(page,'Settings & tools');
  await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await page.getByRole('button',{name:'Use solid panels'}).click();
  const preview=page.locator('.gs-panel-sample-menu');
  await expect(preview).toHaveCSS('backdrop-filter','none');
  await expect(page.getByLabel('Whole window transparency')).toHaveValue('0');
  await page.getByRole('button',{name:'Reset glass'}).click();
  await expect(preview).toHaveCSS('backdrop-filter',/blur/);
  await page.getByLabel('File menu',{exact:true}).click();
  const menu=page.getByRole('menu',{name:'File commands',exact:true});
  await expect(menu).toHaveCSS('backdrop-filter',/blur/);
  const session=await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});
  await expect(menu).toHaveCSS('backdrop-filter','none');
});

test('workspace artwork lasts across reload and can be removed without changing the map',async({page})=>{
  await page.goto('/');
  async function settings(){
    await chooseTool(page,'Settings & tools');
    await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
    await page.getByRole('tablist',{name:'Interface categories'}).getByRole('tab',{name:'Window',exact:true}).click();
  }
  await settings();
  const artwork=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
  await expect(page.getByRole('button',{name:'Choose image',exact:true})).toBeEnabled();
  await page.locator('#gs-wallpaper-file').setInputFiles({name:'sky.png',mimeType:'image/png',buffer:Buffer.from(artwork,'base64')});
  await expect(page.locator('html')).toHaveAttribute('data-gs-wallpaper','true');
  await page.getByLabel('Background dimming',{exact:true}).fill('61');
  await page.reload();
  await settings();
  await expect(page.getByLabel('Background dimming',{exact:true})).toHaveValue('61');
  await expect(page.getByRole('img',{name:'Workspace background preview'})).toHaveCSS('background-image',/blob:/);
  await page.getByRole('button',{name:'Remove image',exact:true}).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-gs-wallpaper','true');
});

test('Glass slider updates only the changing preference and keeps search blur local',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  await chooseTool(page,'Settings & tools');
  await page.getByRole('tab',{name:'Interface Studio',exact:true}).click();
  await page.getByRole('tab',{name:'Window',exact:true}).click();
  const slider=page.getByLabel('Panel opacity',{exact:true});
  await slider.focus();
  await page.evaluate(()=>{
    const w=window as any;
    w.changed=[];
    w.observer=new MutationObserver(rows=>w.changed.push(...rows.map(r=>r.attributeName)));
    w.observer.observe(document.documentElement,{attributes:true,attributeFilter:['style','data-gs-theme','data-gs-panels','data-gs-frosted','data-gs-reduced-motion','data-gs-workspace-transitions','data-gs-shield-loading']});
  });
  for(let i=0;i<12;i++)await slider.press('ArrowRight');
  await expect(page.locator('html')).toHaveCSS('--gs-panel-opacity','84%');
  const writes=await page.evaluate(()=>{const w=window as any;w.observer.disconnect();return w.changed as string[];});
  await slider.press('End');
  await expect(page.locator('html')).toHaveCSS('--gs-panel-opacity','100%');
  const sample=page.locator('.gs-panel-sample-menu');
  const opaque=await sample.evaluate(el=>getComputedStyle(el).backdropFilter);
  await slider.press('Home');
  await expect(page.locator('html')).toHaveCSS('--gs-panel-opacity','42%');
  await page.keyboard.press('Control+k');
  const shade=page.locator('.gs-finder-backdrop'),panel=page.locator('.gs-finder-dialog');
  await expect(panel).toBeVisible();
  console.log('GLASS',JSON.stringify({writes:writes.length,opaque,shade:await shade.evaluate(el=>getComputedStyle(el).backdropFilter),panel:await panel.evaluate(el=>getComputedStyle(el).backdropFilter)}));
  expect(writes.filter(name=>name!=='style')).toEqual([]);
  expect(opaque).toBe('none');
  await expect(shade).toHaveCSS('backdrop-filter','none');
  await expect(panel).toHaveCSS('backdrop-filter',/blur/);
});
