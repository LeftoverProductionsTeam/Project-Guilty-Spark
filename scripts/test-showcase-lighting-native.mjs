import { assertQaOutputPath } from './native-qa-storage.mjs';
// Genuine Home character render, source/variant identity and saved-choice QA.
// Pixel samples describe the preview, not in-game lighting or human listening.
import fs from 'node:fs/promises';import path from 'node:path';import net from 'node:net';import crypto from 'node:crypto';import {spawn} from 'node:child_process';import {chromium,expect as assertion} from '@playwright/test';
const [application,destination]=process.argv.slice(2);if(!destination)throw Error('test-showcase-lighting-native <app> <fresh output>');
const list=(value,allowed)=>{const a=value?value.split(','):allowed;if(!a.length||a.some(v=>!allowed.includes(v))||new Set(a).size!==a.length)throw Error('Unsupported QA case');return a;};
const runtimes=list(process.env.SPARK_CHARACTER_QA_RUNTIMES,['mccSteam','haloCustomEdition','openCe','chupathingyCe']),characters=list(process.env.SPARK_CHARACTER_QA_CHARACTERS,['johnson','chief','cortana','monitor']);
const reducedMotion=process.env.SPARK_CHARACTER_QA_REDUCED_MOTION==='1';
const root=path.resolve(destination),expect=assertion.configure({timeout:180000}),hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');await fs.mkdir(await assertQaOutputPath(root));const exe=path.join(root,'GuiltySpark-showcase-QA.exe');await fs.copyFile(path.resolve(application),exe,fs.constants.COPYFILE_EXCL);
const report={complete:false,mockedIpc:false,applicationSha256:await hash(exe),cases:[],errors:[],gameplayAccepted:false};const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
const child=spawn(exe,[],{windowsHide:true,stdio:'ignore',env:{...process.env,GUILTY_SPARK_DATA_DIR:path.join(root,'library'),WEBVIEW2_USER_DATA_FOLDER:path.join(root,'webview'),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port}`}});let browser,page;
const call=(command,args={})=>page.evaluate(({command,args})=>window.__TAURI_INTERNALS__.invoke(command,args),{command,args});
async function capture(){return page.locator('.home-native-model .native-model-preview canvas').evaluate(canvas=>new Promise(resolve=>{
 const box=canvas.getBoundingClientRect();
 window.dispatchEvent(new PointerEvent('pointermove',{
  clientX:box.x+box.width/2,clientY:box.y+box.height/2,pointerType:'mouse',
 }));
 requestAnimationFrame(()=>{const gl=canvas.getContext('webgl2')??canvas.getContext('webgl'),width=gl.drawingBufferWidth,height=gl.drawingBufferHeight,pixels=new Uint8Array(width*height*4);gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);let opaque=0,total=0,nearBlack=0,clipped=0;const histogram=Array(256).fill(0);for(let at=0;at<pixels.length;at+=4)if(pixels[at+3]>200){const y=.2126*pixels[at]+.7152*pixels[at+1]+.0722*pixels[at+2];histogram[Math.floor(y)]++;opaque++;total+=y;if(y<16)nearBlack++;if(y>250)clipped++;}resolve({width,height,opaque,meanLuminance:opaque?total/opaque:null,nearBlackFraction:opaque?nearBlack/opaque:null,clippedFraction:opaque?clipped/opaque:null,histogram,environment:JSON.parse(canvas.dataset.gsEnvironment??'null'),animation:JSON.parse(canvas.dataset.gsAnimation??'null'),pose:JSON.parse(canvas.dataset.gsShowcasePose??'null')});});
}));}
try{
 await expect.poll(()=>fetch(`http://127.0.0.1:${port}/json/version`).then(r=>r.ok,()=>false)).toBe(true);browser=await chromium.connectOverCDP(`http://127.0.0.1:${port}`);await expect.poll(()=>{page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().includes('tauri.localhost'));return !!page;}).toBe(true);page.on('pageerror',e=>report.errors.push(String(e)));const cdp=await browser.contexts()[0].newCDPSession(page);await cdp.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});await cdp.send('Emulation.setFocusEmulationEnabled',{enabled:true});
 if(reducedMotion)await page.emulateMedia({reducedMotion:'reduce'});
 const boot=await call('bootstrap');await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});await page.reload();await page.evaluate(()=>{const key='guilty-spark:interface-v1';localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)||'{}'),schemaVersion:1,launchVoiceEnabled:false}));});
 for(const runtime of runtimes){const b=await call('bootstrap');await call('save_settings',{settings:{...b.settings,preferredHalo:runtime,onboardingCompleted:true,autoBuild:false}});await page.reload();
  for(const character of characters){await page.getByRole('combobox',{name:'Home model',exact:true}).selectOption('character:'+character);const model=page.locator('.home-native-model .native-model-preview');await expect(model).toHaveAttribute('data-model-ready','true');await expect(model).toHaveAttribute('data-model-lighting-ready','true');await expect(model).toHaveAttribute('data-model-material-gaps','0');await expect(model).toHaveAttribute('data-model-textures',/^[1-9]\d*$/);if(character==='johnson')await expect(model).toHaveAttribute('data-model-variant','sgt_johnson-100');
   await expect(model).toHaveAttribute('data-native-animation-count',/^[1-9]\d*$/);
   const pause=model.getByRole('button',{name:'Pause showcase animation',exact:true});
   const play=model.getByRole('button',{name:'Play showcase animation',exact:true});
   if(reducedMotion)await expect(play).toBeVisible();
   else if(await pause.isVisible())await pause.click();
   await page.mouse.move(0,0);await page.waitForTimeout(1500);
   let pixels;await expect.poll(async()=>{pixels=await capture();return pixels.opaque;}).toBeGreaterThan(100);
   if(reducedMotion&&character==='johnson'){
    expect(pixels.animation).toMatchObject({playing:false,time:0,source:'verified-skeletal-animation'});
    expect(pixels.animation.name).toMatch(/^stand(?: .+)? idle/i);
   }
   const metadata=await model.evaluate(e=>({...e.dataset})),{project}=await call('open_project',{id:metadata.modelSource});expect(await hash(project.source.originalPath)).toBe(metadata.modelSourceHash);expect(await hash(project.source.preservedPath)).toBe(metadata.modelSourceHash);const row={runtime,character,sourceVersion:project.source.cacheVersion,metadata,pixels,sourcePreserved:true};report.cases.push(row);await page.screenshot({path:path.join(root,runtime+'-'+character+'.png')});
   if(reducedMotion){
    await play.click();
    const canvas=model.locator('canvas');
    await expect.poll(()=>canvas.evaluate(node=>JSON.parse(node.dataset.gsAnimation??'{}').time)).toBeGreaterThan(0);
    row.playFromPausedPose=true;
   }
   await page.reload();await expect(page.getByRole('combobox',{name:'Home model',exact:true})).toHaveValue('character:'+character);if(metadata.modelVariant)await expect(page.locator('.home-native-model .native-model-preview')).toHaveAttribute('data-model-variant',metadata.modelVariant);row.savedChoiceRetained=true;console.log(JSON.stringify({runtime,character,version:row.sourceVersion,opaque:pixels.opaque,meanLuminance:pixels.meanLuminance,nearBlackFraction:pixels.nearBlackFraction,environment:pixels.environment}));await fs.writeFile(path.join(root,'showcase.json'),JSON.stringify(report,null,2));
  }
 }
 if(report.errors.length)throw Error(report.errors.join('\n'));report.complete=true;
}catch(e){report.error=String(e);process.exitCode=1;await page?.screenshot({path:path.join(root,'failure.png')}).catch(()=>{});}finally{await fs.writeFile(path.join(root,'showcase.json'),JSON.stringify(report,null,2));await browser?.close().catch(()=>{});child.kill();}
