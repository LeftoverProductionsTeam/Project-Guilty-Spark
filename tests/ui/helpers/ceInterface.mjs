// Private installed desktop check using the original CE menu and its local banks.
import {expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {chooseTool} from './navigation.ts';

const hashes={
  'ui.map':'0d2c6f7944b1a9c84b86b92e6f41fe386f04d0c547ed77c14d2328b807cb814c',
  'bitmaps.map':'317658e0ebd4aa189bac68e994fe0b515928f44d17b62ba676d8850aa329dd3d',
  'sounds.map':'81658a8d9b127b2771558a35e664ec3f1a2b370f271fe957426d945001ceb5d2',
  'loc.map':'1321e17b5a86be84b1930b6eb2e7fdfe9285275d5d54cbe3d4a3635e2bf04041'
};
async function checkOriginals(map){
  for(const [name,sha] of Object.entries(hashes)){
    const digest=createHash('sha256');
    for await(const bytes of createReadStream(path.join(path.dirname(map),name)))digest.update(bytes);
    expect(digest.digest('hex'),name).toBe(sha);
  }
}
const settings=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('guilty-spark:interface-v1')));
const tab=(page,name)=>page.getByRole('tab',{name,exact:true}).click({timeout:12000});
const image=(page,selector)=>page.locator(selector).evaluate(el=>getComputedStyle(el).backgroundImage);
async function openStudio(page,id){
  const restored=page.locator('[data-map-tab-id="'+id+'"]');
  if(await restored.isVisible()) await restored.click();
  else {
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+id+'"]').click({timeout:15000});
  }
  await page.locator('[data-map-tab-id="'+id+'"]').waitFor({state:'attached',timeout:20000});
  await chooseTool(page,'Settings & tools');
  await tab(page,'Interface Studio');
}
async function framePixels(page){
  const thumb=page.getByAltText('Applied header artwork preview');
  if(!await thumb.isVisible())return null;
  return thumb.evaluate(el=>{
    if(!el.complete||!el.naturalWidth)return null;
    const canvas=document.createElement('canvas');
    const width=canvas.width=el.naturalWidth,height=canvas.height=el.naturalHeight;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(el,0,0);
    const data=ctx.getImageData(0,0,width,height).data;
    let visible=0;
    for(let i=3;i<data.length;i+=4)if(data[i])visible++;
    return {width,height,visible};
  });
}


// Observe the native HTML media events. Pass every Audio construction and
// play request through to WebView2, including the actual local WAV bytes.
async function verifyMenuEvents(page,preview,pcm){
  await page.evaluate(()=>{
    const constructor=window.Audio;
    const observed=[];
    window.Audio=new Proxy(constructor,{construct(target,args){
      const element=Reflect.construct(target,args);
      if(typeof args[0]==='string'&&args[0].startsWith('blob:')){
        const event={started:false,ended:false,volume:null,url:null,frames:null};
        observed.push(event);
        element.addEventListener('playing',()=>{
          event.started=true;
          event.volume=element.volume;
          event.url=element.currentSrc;
          event.frames=Math.round(element.duration*22050);
        },{once:true});
        element.addEventListener('ended',()=>{event.ended=true;},{once:true});
      }
      return element;
    }});
    window.readSparkCueEvents=(finish=false)=>{
      if(finish){window.Audio=constructor;delete window.readSparkCueEvents;}
      return observed;
    };
  });
  const events=()=>page.evaluate(()=>window.readSparkCueEvents());
  const played={started:true,ended:true,volume:.24,frames:pcm.frames,url:expect.stringMatching(/^blob:/)};
  const toggle=page.getByRole('checkbox',{name:'Enable optional menu sounds'});
  const leaveAndReturn=async()=>{
    await chooseTool(page,'Map library');
    await chooseTool(page,'Settings & tools');
    await tab(page,'Interface Studio');
    await tab(page,'Menu sounds');
  };
  try{
    // Let initial workspace actions finish before observing the saved cue.
    // Both assigned actions share one exact in-memory URL. Keep CSP intact.
    await expect(toggle).toBeChecked();
    await preview(page);
    await expect.poll(events,{timeout:12000}).toEqual([played]);
    const [cue]=await events();
    await chooseTool(page,'Map library');
    await expect.poll(events,{timeout:12000}).toEqual([cue,cue]);
    await chooseTool(page,'Settings & tools');
    await tab(page,'Interface Studio');
    await tab(page,'Menu sounds');
    await expect.poll(events,{timeout:12000}).toEqual([cue,cue,cue]);
    await toggle.uncheck();
    await expect.poll(async()=> (await settings(page)).uiAudioEnabled).toBe(false);
    const before=await events();
    await leaveAndReturn();
    await expect(toggle).not.toBeChecked();
    expect(await events()).toEqual(before);
    await toggle.check();
    await chooseTool(page,'Map library');
    await expect.poll(events,{timeout:12000}).toEqual([...before,cue]);
    return {enabled:true,mutedNavigation:0,restored:true};
  }finally{
    await page.evaluate(()=>window.readSparkCueEvents(true));
  }
}

// Measure the real WebView backing beneath each text run. Glass and the
// window tint make the theme's declared background alone insufficient.
async function paletteReadability(choice){
  const copy=choice.locator('.interface-theme-copy');
  await expect(copy).toBeVisible();
  // Ensure the selected card is clear of sticky headers before sampling its text.
  await copy.evaluate(async el=>{
    await document.fonts.ready;
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  });
  const png=await copy.screenshot({animations:'disabled',scale:'css'});
  return copy.evaluate(async(el,bytes)=>{
    const image=await createImageBitmap(new Blob([new Uint8Array(bytes)],{type:'image/png'}));
    const canvas=document.createElement('canvas');
    canvas.width=image.width;canvas.height=image.height;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0);image.close();
    const light=(r,g,b)=>[r,g,b].reduce((sum,c,i)=>{
      const v=c/255;
      return sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    },0);
    const box=el.getBoundingClientRect();
    return ['strong','small'].map(selector=>{
      const text=el.querySelector(selector),rect=text.getBoundingClientRect();
      const y=Math.max(0,Math.round(rect.top-box.top));
      const pixels=ctx.getImageData(0,y,canvas.width,Math.min(canvas.height-y,Math.round(rect.height))).data;
      const levels=[];
      for(let i=0;i<pixels.length;i+=4)levels.push(light(pixels[i],pixels[i+1],pixels[i+2]));
      levels.sort((a,b)=>a-b);
      const bg=levels[Math.floor(levels.length/2)];
      const ink=light(...getComputedStyle(text).color.match(/[\d.]+/g).map(Number));
      return {selector,contrast:(ink+.05)/(bg+.05),rendered:(levels.at(-1)+.05)/(bg+.05),
        clipped:text.scrollWidth>text.clientWidth+1||text.scrollHeight>text.clientHeight+1};
    });
  },Array.from(png));
}

async function verifySoundInspector(page,external=false){
  const file=path.resolve(external?'Runtimes/Halo Custom Edition/maps/bloodgulch.map':'D:/Project Forerunner/Latest/maps/a10.map');
  const target=external?'sound/dialog/multiplayer1/game_over':'sound/sinomatixx_foley/x10_foley1';
  const sha=external?'81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c':'f7461e5b6eaf0314c4f03a1c6e43752b06ae3e4782b70b240a8c15e5f634b3ce';
  const original=async()=>{
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(file))hash.update(chunk);
    expect(hash.digest('hex')).toBe(sha);
  };
  await original();
  // Keep the campaign inspection in the editor instead of serializing the map over CDP.
  const {project,source,tag}=await page.evaluate(async ({file,target})=>{
    const [{project,inspection}]=await window.__TAURI_INTERNALS__.invoke('import_paths',{paths:[file]});
    return {project:{id:project.id},source:inspection.sha256,
      tag:inspection.tags.find(t=>t.class==='snd!'&&t.path.replaceAll('\\','/')===target)};
  },{file,target});
  expect(source).toBe(sha);
  expect(tag).toBeTruthy();
  await page.reload();
  await chooseTool(page,'Map library');
  await page.locator('.map-card[data-project-id="'+project.id+'"]').click({timeout:15000});
  await chooseTool(page,'Tag editor');
  await page.getByRole('textbox',{name:'Search tags',exact:true}).fill(tag.path);
  await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('snd!');
  await page.locator('.tag-row').filter({has:page.getByText(target.split('/').at(-1),{exact:true})}).click({timeout:15000});
  await page.locator('#tag-context-Sound').click();
  const panel=page.locator('#tag-panel-Sound');
  const player=panel.locator('.sound-preview-strip').first().locator('.sound-audition');
  await expect(panel.getByLabel('Sound sample',{exact:true}).locator('option')).toHaveCount(external?1:34,{timeout:20000});
  // Observe the actual Web Audio source, leaving decoding, timing and output unchanged.
  const observer=await page.evaluateHandle(()=>{
    const original=AudioBufferSourceNode.prototype.start,events=[];
    AudioBufferSourceNode.prototype.start=function(...args){
      const b=this.buffer;
      const result=original.apply(this,args);
      if(b){
        const middle=b.getChannelData(0),end=b.getChannelData(1);
        const event={duration:b.duration,channels:b.numberOfChannels,
          middle:middle.subarray(Math.floor(b.length*.4),Math.floor(b.length*.6)).some(x=>Math.abs(x)>.0001),
          tail:end.subarray(Math.floor(b.length*.8)).some(x=>Math.abs(x)>.0001),ended:false};
        events.push(event);
        this.addEventListener('ended',()=>event.ended=true,{once:true});
      }
      return result;
    };
    return {events,stop:()=>{AudioBufferSourceNode.prototype.start=original;}};
  });
  try{
    const play=async(name,seconds)=>{
      await panel.getByRole('button',{name,exact:true}).click({timeout:15000});
      await expect.poll(async()=>player.evaluate(el=>el.querySelector('[role=alert]')?.textContent||el.dataset.auditionState),
        {timeout:30000,intervals:[50,100,200]}).toBe('playing');
      const event=await observer.evaluate(o=>o.events.at(-1));
      expect(event.channels).toBe(2);
      expect(Math.abs(event.duration-seconds)).toBeLessThan(.01);
      return event;
    };
    if(external){
      const report=await page.evaluate(({projectId,tagId})=>window.__TAURI_INTERNALS__.invoke('inspect_sound',{projectId,tagId}),{projectId:project.id,tagId:tag.id});
      const [sample]=report.permutations;
      expect(sample).toMatchObject({available:true,embedded:false,format:'Ogg Vorbis',sha256:'07423ffcd07473d3ab6808bced255f98ef0906decad9c81ddbfbc7494a5b0069'});
      const event=await play('Play sample',sample.durationSeconds);
      expect(event.middle).toBe(true);
      await expect.poll(()=>observer.evaluate(o=>o.events.at(-1)?.ended)).toBe(true);
      await expect(player).toHaveAttribute('data-audition-state','idle');
      await original();
      return {sha,sample:sample.sha256,seconds:event.duration};
    }
    const linked=await play('Play linked sound',(7793708-44)/(44100*4));
    expect(linked.middle&&linked.tail).toBe(true);
    await panel.getByRole('button',{name:'Stop sound preview'}).click();
    await expect(player).toHaveAttribute('data-audition-state','idle');
    await panel.getByLabel('Preview this segment only').check();
    const segment=await play('Play sample',65520/72*64/44100);
    await expect(player).toHaveAttribute('data-audition-state','idle',{timeout:5000});
    await expect.poll(()=>observer.evaluate(o=>o.events.at(-1)?.ended)).toBe(true);
    await original();
    return {sha,segments:34,linked,segmentSeconds:segment.duration};
  }finally{
    await observer.evaluate(o=>o.stop());
    await observer.dispose();
  }
}

export async function verifyCeInterface(page,map,invoke,restart){
  const sourceSha=hashes['ui.map'],bitmapTagId=3798204656,tagId=3802661170;
  await checkOriginals(map);
  const boot=await invoke(page,'bootstrap');
  await invoke(page,'save_settings',{settings:{...boot.settings,autoBuild:false,onboardingCompleted:true,resourceDirectory:path.dirname(map)}});
  const [{project,inspection}]=await invoke(page,'import_paths',{paths:[map]});
  expect(inspection.sha256).toBe(sourceSha);
  expect(inspection.header.version).toBe(609);
  expect(inspection.tags.find(t=>t.id===bitmapTagId)?.path).toMatch(/hud_counter_numbers$/i);
  expect(inspection.tags.find(t=>t.id===tagId)?.path).toMatch(/ui[\\/]cursor$/i);
  for(const key of ['bitmaps.map','sounds.map','loc.map'])expect(project.source.resourceSha256[key]).toBe(hashes[key]);
  const projectId=project.id;
  await page.reload();
  await openStudio(page,projectId);
  await page.keyboard.press('Control+s');
  await expect.poll(async()=> (await invoke(page,'bootstrap')).entries.some(entry=>entry.id===projectId && !entry.sessionOnly)).toBe(true);
  await tab(page,'Appearance');
  const palettes={},readability={};
  for(const theme of ['halo-ce','unsc','covenant','dark-glow','forerunner']){
    const choice=page.locator('.interface-theme-option.interface-theme-'+theme);
    await choice.focus();
    await page.keyboard.press('Enter');
    await expect(choice).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('html')).toHaveAttribute('data-gs-theme',theme);
    palettes[theme]=await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
    expect(palettes[theme]).toBeTruthy();
    await page.mouse.move(1,1);
    readability[theme]=await paletteReadability(choice);
    console.log('Theme text',theme,JSON.stringify(readability[theme]));
  }
  expect(new Set(Object.values(palettes)).size).toBe(5);
  for(const [theme,samples] of Object.entries(readability))for(const row of samples){
    expect(row.clipped,theme+' '+row.selector).toBe(false);
    expect(row.contrast,theme+' '+row.selector).toBeGreaterThanOrEqual(4.5);
    expect(row.rendered,theme+' '+row.selector).toBeGreaterThan(2);
  }
  await tab(page,'Header art');
  await page.getByLabel('Search local Halo bitmaps').fill('hud_counter_numbers');
  await page.getByLabel('Select owned bitmap tag').selectOption(String(bitmapTagId));
  await page.getByLabel('Sprite sequence',{exact:true}).selectOption('0',{timeout:15000});
  const previous=await image(page,'main.main-content');
  const frames=[];
  for(const [frame,visible] of [[0,61],[1,29],[7,38]]){
    await page.getByLabel('Sprite frame',{exact:true}).selectOption(String(frame));
    await page.getByRole('button',{name:'Use as background',exact:true}).click();
    await expect.poll(()=>framePixels(page),{timeout:15000}).toEqual({width:18,height:12,visible});
    const header=await image(page,'#gs-window-header');
    expect(header).toContain('blob:');
    expect(await image(page,'main.main-content')).toBe(header);
    frames.push({frame,visible});
  }
  const checkBorder=async page=>{
    const art=page.getByAltText('Cropped border',{exact:true});
    const layer=page.getByRole('group',{name:'Border layer',exact:true});
    const crop=layer.getByText('Crop border image',{exact:true});
    if(!await layer.locator('details').evaluate(el=>el.open))await crop.click();
    await expect(art).toBeVisible({timeout:15000});
    await expect.poll(()=>art.evaluate(img=>[img.naturalWidth,img.naturalHeight])).toEqual([9,12]);
    await expect.poll(()=>page.locator('#gs-window-header').evaluate(el=>{
      const style=getComputedStyle(el,'::before');
      return [style.borderImageSource.includes('blob:'),style.borderImageSlice,style.borderImageWidth,style.opacity];
    })).toEqual([true,'26%','8px','0.7']);
    await crop.click();
  };
  await page.getByLabel('Sprite frame',{exact:true}).selectOption('1');
  await page.getByRole('button',{name:'Use as border',exact:true}).click();
  const border=page.getByRole('group',{name:'Border layer',exact:true});
  await border.getByText('Crop border image',{exact:true}).click();
  const left=border.getByLabel('Crop left',{exact:true});
  for(let n=0;n<5;n++)await left.press('PageUp');
  await expect(left).toHaveValue('50');
  await border.getByLabel('Corner slice',{exact:true}).press('ArrowRight');
  await checkBorder(page);
  await page.getByLabel('Sprite frame',{exact:true}).selectOption('7');
  const layout=page.getByRole('group',{name:'Artwork layout',exact:true});
  const label=await page.evaluate(()=>window.__TAURI_INTERNALS__.metadata.currentWindow.label);
  const original=await invoke(page,'plugin:window|inner_size',{label});
  let compact;
  try{
    await invoke(page,'plugin:window|set_size',{label,value:{Logical:{width:800,height:600}}});
    await expect.poll(async()=>{
      const size=await invoke(page,'plugin:window|inner_size',{label});
      const scale=await invoke(page,'plugin:window|scale_factor',{label});
      return Math.max(Math.abs(size.width/scale-800),Math.abs(size.height/scale-600));
    }).toBeLessThan(3);
    await layout.scrollIntoViewIfNeeded();
    compact=await layout.evaluate(el=>{
      const controls=[...el.querySelectorAll('select,button,input,img')];
      const {left,right}=el.getBoundingClientRect();
      return {width:innerWidth,height:innerHeight,overflow:el.scrollWidth-el.clientWidth,
        clipped:controls.filter(c=>{
          const box=c.getBoundingClientRect();
          return box.left<Math.max(left,0)-1||box.right>Math.min(right,innerWidth)+1||!box.width;
        }).map(c=>c.outerHTML.slice(0,100))};
    });
    expect(compact.clipped).toEqual([]);
    expect(compact.overflow).toBeLessThanOrEqual(1);
    const anchor=layout.locator('.art-anchor');
    const box=await anchor.boundingBox();
    await anchor.click({position:{x:box.width*.25,y:box.height*.75}});
    const point=(await settings(page)).headerFrame;
    expect(Math.abs(point.x-25)).toBeLessThanOrEqual(2);
    expect(Math.abs(point.y-75)).toBeLessThanOrEqual(2);
    await expect(page.locator('#gs-window-header')).toHaveCSS('background-position','50% 50%, '+point.x+'% '+point.y+'%');
    const reset=layout.getByRole('button',{name:'Reset layout'});
    await reset.focus();
    await page.keyboard.press('Tab');
    await expect(layout.getByRole('slider',{name:/Horizontal/})).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(layout.getByRole('slider',{name:/Vertical/})).toBeFocused();
    await page.keyboard.press('End');
    await expect.poll(async()=>(await settings(page)).headerFrame.y).toBe(100);
    await reset.press('Enter');
    await expect.poll(async()=>(await settings(page)).headerFrame).toEqual({fit:'cover',x:50,y:50});
    compact.point=point;
  }finally{
    await invoke(page,'plugin:window|set_size',{label,value:{Physical:original}});
  }
  await layout.getByLabel('Image fit').selectOption('contain');
  await layout.getByRole('slider',{name:/Horizontal/}).press('End');
  await layout.getByLabel('Edit artwork on').selectOption('workspaceFrame');
  await layout.getByLabel('Image fit').selectOption('tile');
  await layout.getByRole('slider',{name:/Vertical/}).press('Home');
  const placement={
    headerFrame:{fit:'contain',x:100,y:50},
    workspaceFrame:{fit:'tile',x:50,y:0}
  };
  const checkPlacement=async page=>{
    await expect.poll(()=>settings(page)).toMatchObject(placement);
    await expect(page.locator('#gs-window-header')).toHaveCSS('background-size','100% 100%, contain');
    await expect(page.locator('#gs-window-header')).toHaveCSS('background-position','50% 50%, 100% 50%');
  };
  await checkPlacement(page);
  await expect(page.locator('main.main-content')).toHaveCSS('background-repeat','no-repeat, repeat');
  await expect(page.locator('main.main-content')).toHaveCSS('background-position','50% 50%, 50% 0%');
  await page.getByRole('button',{name:'Restore workspace background',exact:true}).click();
  await expect.poll(()=>image(page,'main.main-content')).toBe(previous);
  await tab(page,'Menu sounds');
  const menu=page.locator('.interface-sound-workshop');
  await menu.getByRole('searchbox').fill('ui/cursor');
  await menu.getByLabel('Map sound',{exact:true}).selectOption(String(tagId));
  await expect(menu.getByLabel('Sound sample',{exact:true})).toHaveValue('0:0',{timeout:15000});
  const sample=menu.getByRole('button',{name:'Play sample',exact:true});
  const player=menu.locator('.sound-audition');
  // The real click lasts less than 120 ms. Subscribe before clicking to catch playback.
  await player.evaluate(el=>{
    el.playedForTest=new Promise(resolve=>{
      const watcher=new MutationObserver(()=>{
        if(el.dataset.auditionState==='playing'){watcher.disconnect();resolve(true);}
      });
      watcher.observe(el,{attributes:true,attributeFilter:['data-audition-state']});
      setTimeout(()=>{watcher.disconnect();resolve(false);},15000);
    });
  });
  await sample.click();
  expect(await player.evaluate(el=>el.playedForTest)).toBe(true);
  await menu.getByRole('button',{name:'Confirm',exact:true}).click();
  await expect(menu.getByText(/^Confirm \/ save sound assigned\./)).toBeVisible();
  await menu.getByRole('button',{name:'Navigate',exact:true}).click();
  const enabled=menu.getByRole('checkbox',{name:'Enable optional menu sounds'});
  await expect(enabled).not.toBeChecked();
  await enabled.check();
  const volume=menu.getByRole('slider',{name:'UI sound volume',exact:true});
  await volume.press('Home');
  await menu.getByRole('button',{name:'Confirm / save sound preview',exact:true}).click();
  await expect(menu.getByText(/Raise UI sound volume/)).toBeVisible();
  for(let i=0;i<24;i++)await volume.press('ArrowRight');
  await expect(volume).toHaveValue('24');
  const preview=async p=>{
    await p.getByRole('button',{name:'Confirm / save sound preview',exact:true}).click();
    await expect(p.getByText('Playing confirm / save sound.',{exact:true})).toBeVisible({timeout:10000});
  };
  await preview(page);
  const sound=await invoke(page,'preview_sound',{projectId,tagId,pitchRange:0,permutation:0});
  expect(sound.sourceSha256).toBe(sourceSha);
  expect(sound.sourceSampleSha256).toBe('d83cd3bb5a5474e659d52a5a7d76cfa7ad643dc5bdce77c6230ffff250ed2e94');
  expect(createHash('sha256').update(Buffer.from(sound.bytes)).digest('hex')).toBe(sound.sha256);
  const pcm=await page.evaluate(async bytes=>{
    const context=new OfflineAudioContext(2,2560,22050);
    const decoded=await context.decodeAudioData(Uint8Array.from(bytes).buffer);
    const source=context.createBufferSource();
    source.buffer=decoded;source.connect(context.destination);source.start(0);
    const audio=await context.startRendering();
    return {frames:decoded.length,channels:decoded.numberOfChannels,
      rms:[0,1].map(c=>Math.sqrt(audio.getChannelData(c).reduce((s,n)=>s+n*n,0)/audio.length))};
  },sound.bytes);
  expect(pcm.channels).toBe(2);
  expect(pcm.frames).toBe(2560);
  for(const channel of pcm.rms)expect(channel).toBeGreaterThan(0);
  let saved=await settings(page);
  const expected={projectId,sourceHash:sourceSha,sampleSha256:sound.sourceSampleSha256,tagId,pitchRange:0,permutation:0};
  expect(saved).toMatchObject({theme:'forerunner',bitmapBackground:false,
    bitmap:{projectId,sourceSha256:sourceSha,resourceSha256:hashes['bitmaps.map'],bitmapTagId,sprite:{sequence:0,frame:7}},
    uiVolume:.24,uiAudioEnabled:true,cues:{confirm:expected,select:expected}});
  expect(Object.keys(saved.cues.confirm).sort()).toEqual([...Object.keys(expected),'label'].sort());
  let themeTransfer=false,recipient=false,transferFile;
  await tab(page,'Appearance');
  const share=page.getByText('Share or import a theme',{exact:true});
  if(await share.count()){
    await share.click();
    const {readExportPayload}=await import('../../../scripts/native-qa-export.mjs');
    const text=await readExportPayload(page,page.getByRole('button',{name:'Export theme',exact:true}),'Guilty-Spark.theme.json');
    const file=transferFile={name:'Guilty-Spark.theme.json',mimeType:'application/json',buffer:Buffer.from(text)};
    {
      expect(text).not.toContain(projectId);
      expect(JSON.parse(text)).toMatchObject({bitmap:{bitmapTagId},cues:{confirm:{sampleSha256:sound.sourceSampleSha256}}});
      await page.getByRole('button',{name:'Restore defaults',exact:true}).click();
      await expect.poll(()=>settings(page)).toMatchObject({bitmap:null,uiAudioEnabled:false});
      await page.getByLabel('Import theme',{exact:true}).setInputFiles(file);
      await page.getByRole('button',{name:'Apply theme',exact:true}).click();
      await expect.poll(()=>settings(page)).toMatchObject({bitmap:saved.bitmap,cues:{confirm:expected,select:expected},uiAudioEnabled:false});
      await tab(page,'Menu sounds');
      await enabled.check();
      const level=page.getByLabel('UI sound volume',{exact:true});
      await level.press('Home');
      for(let i=0;i<24;i++)await level.press('ArrowRight');
      await expect.poll(()=>settings(page)).toMatchObject({uiAudioEnabled:true,uiVolume:.24});
      saved=await settings(page);
      themeTransfer=true;
    }
  }
  page=await restart();
  const reopened=await invoke(page,'bootstrap');
  expect(reopened.entries.map(entry=>entry.id)).toContain(projectId);
  await page.reload();
  await openStudio(page,projectId);
  await tab(page,'Header art');
  await expect.poll(()=>framePixels(page),{timeout:15000}).toEqual({width:18,height:12,visible:38});
  await checkPlacement(page);
  await checkBorder(page);
  await expect(page.getByLabel('Sprite frame',{exact:true})).toHaveValue('7');
  await expect(page.locator('html')).toHaveAttribute('data-gs-theme','forerunner');
  await tab(page,'Menu sounds');
  expect(await settings(page)).toMatchObject({bitmap:saved.bitmap,cues:saved.cues,uiAudioEnabled:true,uiVolume:.24});
  const events=await verifyMenuEvents(page,preview,pcm);
  if(transferFile){
    page=await restart('theme-recipient');
    const fresh=await invoke(page,'bootstrap');
    expect(fresh.entries).toHaveLength(0);
    await invoke(page,'save_settings',{settings:{...fresh.settings,autoBuild:false,onboardingCompleted:true,resourceDirectory:path.dirname(map)}});
    await page.reload();
    await chooseTool(page,'Settings & tools');
    await tab(page,'Interface Studio');
    const apply=async()=>{
      await tab(page,'Appearance');
      await page.getByText('Share or import a theme',{exact:true}).click();
      await page.getByLabel('Import theme',{exact:true}).setInputFiles(transferFile);
      await page.getByRole('button',{name:'Apply theme',exact:true}).click();
    };
    await apply();
    await expect(page.getByText(/Open the matching map/)).toBeVisible();
    expect((await settings(page))?.bitmap??null).toBeNull();
    const [{project:local}]=await invoke(page,'import_paths',{paths:[map]});
    expect(local.id).not.toBe(projectId);
    await page.reload();
    await openStudio(page,local.id);
    await apply();
    await expect.poll(()=>settings(page)).toMatchObject({bitmap:{...saved.bitmap,projectId:local.id},
      cues:{confirm:{...expected,projectId:local.id},select:{...expected,projectId:local.id}},uiAudioEnabled:false});
    await tab(page,'Header art');
    await expect.poll(()=>framePixels(page),{timeout:15000}).toEqual({width:18,height:12,visible:38});
    await checkPlacement(page);
    await checkBorder(page);
    await tab(page,'Menu sounds');
    await page.getByRole('checkbox',{name:'Enable optional menu sounds'}).check();
    await preview(page);
    recipient=true;
  }
  await checkOriginals(map);
  const linked=process.env.SPARK_CHECK_LINKED_INSPECTOR==='1'?await verifySoundInspector(await restart()):undefined;
  const vorbis=process.env.SPARK_CHECK_EXTERNAL_VORBIS==='1'?await verifySoundInspector(await restart(),true):undefined;
  if(vorbis)await checkOriginals(map);
  return {compact,vorbis,sourceSha,palettes,readability,frames,themeTransfer,recipient,linked,sample:sound.sourceSampleSha256,pcm,events,restarted:true};
}
