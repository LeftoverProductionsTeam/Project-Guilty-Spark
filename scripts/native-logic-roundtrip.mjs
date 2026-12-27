// Shared real UI authoring steps from the accepted C63 workflow. The existing
// CLI and owned lifecycle runner use the same implementation.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {PerspectiveCamera,Vector3} from 'three';
import {openDrawer,chooseTool,createMultiplayerMap,revealPagedControl} from '../tests/ui/helpers/navigation.ts';
export async function nativeLogicRoundTrip({page,root,kit,tags,invader,cache,call,receipt,expect,resume=false,run,verifyEditedAsset=false,reviewControl,goldenTitle}){
 const hash=async p=>crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
 const visualSequence = process.env.SPARK_LOGIC_SEQUENCE === '1';
 const boot=await call('bootstrap');await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,preferredHalo:'mccSteam',hekDirectory:kit,hekTagsDirectory:tags,invaderDirectory:invader,hekFlavor:'h1aEk'}});
 let [source]=resume||visualSequence?[null]:await call('import_paths',{paths:[cache]});
 let created;
 if(goldenTitle){
   if(resume||visualSequence)throw Error('Golden Map must start from the new-map dialog');
   const before=new Set((await call('bootstrap')).entries.map(entry=>entry.id));
   await createMultiplayerMap(page,goldenTitle,'mccSteam');
   const entry=(await call('bootstrap')).entries.find(row=>!before.has(row.id)&&row.title===goldenTitle);
   expect(entry,'The created Golden Map must have its own project identity').toBeTruthy();
   created=await call('open_project',{id:entry.id});
   expect(created.project.quickForge.native??null).toBeNull();
   receipt.createdThroughNewMapDialog=true;
 }else created=resume?await call('open_project',{id:receipt.projectId}):await call('create_quickforge_project',{title:'C63 native Logic benchmark',template:'customBlank',target:'mccSteam'});receipt.projectId=created.project.id;
 const closeDrawers=async()=>{for(const label of ['Inspector','Build tools','Asset library']){const panel=page.getByRole('region',{name:`${label} panel`,exact:true});if(await panel.isVisible())await panel.getByRole('button',{name:`Close ${label}`,exact:true}).click();}};
 const open=async()=>{await page.reload();await page.locator('.map-card').filter({has:page.locator('h3',{hasText:created.project.title})}).click();await closeDrawers();};
 const state=async()=>(await call('open_project',{id:created.project.id})).project.quickForge;
 const save=async()=>{
   await page.keyboard.press('Control+s');
   // Undo and Save can be requested in the same frame. Let their real UI
   // callbacks run before checking acknowledgment; another map's Saved label
   // or the previous toast does not prove this document's new save completed.
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   await expect(page.locator('.runtime-dock').getByText('Saved',{exact:true})).toBeVisible();
   await expect.poll(async()=>(await call('read_workspace_history',{projectId:created.project.id})).history?.head.dirty).toBe(false);
 };
 const field=async(label,value)=>{const scale=label.startsWith('Scale ');const input=scale?page.getByRole('group',{name:'Scale',exact:true}).getByRole('spinbutton',{name:label.slice(6),exact:true}):page.getByRole('spinbutton',{name:label,exact:true});await input.fill(String(value));await input.press('Tab');if(scale)await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();};
 const dragTo=async(button,point,marker=false)=>{
   await button.scrollIntoViewIfNeeded();await expect(button).toBeInViewport();
   const canvas=page.locator('.forge-viewport canvas');await expect(canvas).toHaveAttribute('data-gs-camera-pose',/position/);
   const rect=await canvas.boundingBox(),pose=JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));
   const camera=new PerspectiveCamera(55,rect.width/rect.height,0.03,20000);camera.position.fromArray(pose.position);camera.quaternion.fromArray(pose.quaternion);camera.zoom=pose.zoom;camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
   const projected=new Vector3(...point).project(camera),drop={x:rect.x+(projected.x+1)*rect.width/2,y:rect.y+(1-projected.y)*rect.height/2};
   const from=await button.boundingBox();await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(drop.x,drop.y,{steps:12});
   if(marker)await expect(page.locator('.forge-viewport .viewport-asset-drop-target')).toBeVisible();
   await page.mouse.up();return{from,drop,pose};
 };
 if(visualSequence){
   const fixture=JSON.parse(await fs.readFile(new URL('../docs/fixtures/source-only-native-door.json',import.meta.url),'utf8')).quickForge;
   fixture.name=created.project.title;
   for(const placement of fixture.placements){
     delete placement.tagId;delete placement.sourceProjectId;delete placement.sourceSha256;
   }
   fixture.logic.devices=[];fixture.logic.rules=[];
   await call('save_project',{project:{...created.project,quickForge:fixture}});
   const openTrigger=async()=>{
     await open();
     const objects=page.getByRole('button',{name:'Objects & gameplay',exact:true});
     if(!(await objects.getAttribute('class'))?.includes('selected'))await objects.click();
     await openDrawer(page,'Build tools');
     await page.locator('.forge-tree-select').filter({hasText:'Trigger 1'}).click();
     await openDrawer(page,'Inspector');
     await page.getByRole('button',{name:'Properties',exact:true}).click();
   };
   await openTrigger();
   await page.getByRole('button',{name:'Add sequence',exact:true}).click();
   const sequence=page.getByRole('region',{name:'Logic connection New sequence',exact:true});
   await sequence.getByLabel('Sequence step 1',{exact:true}).selectOption('devicePosition:1');
   await sequence.getByRole('button',{name:'Add step',exact:true}).click();
   const seconds=sequence.getByRole('spinbutton',{name:'Logic delay seconds',exact:true});
   await seconds.fill('4');await seconds.press('Tab');
   await sequence.getByRole('button',{name:'Add step',exact:true}).click();
   await sequence.getByLabel('Sequence step 3',{exact:true}).selectOption('devicePosition:0');
   await sequence.getByRole('button',{name:'Move step 3 up',exact:true}).click();
   await sequence.getByRole('button',{name:'Move step 2 down',exact:true}).click();
   await save();
   const [rule]=(await state()).logic.rules;
   expect(rule.actions.map(step=>[step.kind,step.value??step.seconds])).toEqual([['devicePosition',1],['delay',4],['devicePosition',0]]);
   expect(rule.event.triggerId).toBe(fixture.logic.triggers[0].id);
   receipt.sequence=rule;
   const sourceDetails=page.locator('.forge-logic-content details').filter({has:page.locator('summary',{hasText:'Native HaloScript'})});
   await sourceDetails.locator(':scope > summary').click();
   const hsc=page.getByRole('textbox',{name:'Native logic HaloScript',exact:true});
   await expect(hsc).toHaveValue(/\(sleep 120\)/);
   receipt.generatedHsc=await hsc.inputValue();
   const edit=sourceDetails.getByRole('checkbox',{name:'Edit real HaloScript',exact:true});
   await edit.check();await hsc.fill(receipt.generatedHsc+'; reviewed by creator\n');
   await expect(hsc).toHaveValue(/reviewed by creator/);
   await edit.uncheck();await expect(hsc).toHaveValue(receipt.generatedHsc);
   receipt.manualSourceAndRegenerate=true;
   await page.screenshot({path:path.join(root,'logic-inspector.png')});
   await save();
   await openTrigger();
   expect((await state()).logic.rules).toEqual([rule]);
   await expect(sequence.getByLabel('Sequence step 3',{exact:true})).toHaveValue('devicePosition:0');
   receipt.saveReopenPreservesLogic=true;
 }else if(!resume){
 expect(source.inspection.header.version).toBe(13);
 expect(source.inspection.tags.some(t=>t.class==='mach'&&t.path.replaceAll('\\','/').endsWith('door small/door small'))).toBe(true);
 await open();await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();await page.getByRole('button',{name:'Two rooms + corridor + ramp',exact:true}).click();

 await page.locator('.bsp-source-list button').filter({hasText:'Corridor'}).click();await field('Scale Y',0.3375);await field('Scale Z',0.35);
 const details=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})});await details.locator(':scope > summary').click();
 const shader=page.getByRole('textbox',{name:'Shader path surface',exact:true});const shaderPath=goldenTitle
   ? source.inspection.tags.find(tag=>tag.class==='senv'&&tag.path.replaceAll('\\','/').endsWith('/b40_metal plate floor ext'))?.path.replaceAll('\\','/')
   : 'levels/test/tutorial/shaders/example_tutorial_metal_floor';
 expect(shaderPath,'Use a shader from the selected Golden Map texture source').toBeTruthy();
 await shader.fill(shaderPath);await shader.press('Tab');
 const sky=details.getByRole('textbox').last();await sky.fill('levels/test/bloodgulch/bloodgulch');await sky.press('Tab');
 await page.getByRole('combobox',{name:'Workshop texture source',exact:true}).selectOption(source.project.id);
 await expect.poll(async()=>Number(await page.getByLabel('Native BSP Workshop').getAttribute('data-textures')),{timeout:60000}).toBeGreaterThan(0);
 receipt.authoredMaterialTextures=Number(await page.getByLabel('Native BSP Workshop').getAttribute('data-textures'));
 await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();await save();
 await page.getByRole('button',{name:'Objects & gameplay',exact:true}).click();await openDrawer(page,'Build tools');
 for(let i=0;i<4;i++){await openDrawer(page,'Build tools');await page.locator('.forge-tree-select').filter({hasText:new RegExp(`^Player ${i+1}$`)}).click();await openDrawer(page,'Inspector');await page.getByRole('button',{name:'Properties',exact:true}).click();await field('Position X',4+i);await field('Position Y',0);}
 await save();
 if(typeof reviewControl==='function'){
   // Equivalent source geometry, starts, SDK, compiler and launcher. A
   // compiler-valid control never asserts game loading or human gameplay.
   await closeDrawers();await page.getByRole('button',{name:'Build map',exact:true}).click();
   await expect.poll(async()=>{const result=await call('quickforge_build_report',{projectId:created.project.id});return result?.current&&result?.status;},{timeout:900000,intervals:[1000,2500]}).toBe('validated');
   receipt.controlBuild=await call('quickforge_build_report',{projectId:created.project.id});
   receipt.controlSource=await state();receipt.controlTrial=await reviewControl(created.project.id);
 }
 await expect(page.getByLabel('Active Halo runtime',{exact:true})).toHaveCount(1);await expect(page.locator('.runtime-dock select')).toHaveCount(0);
 await chooseTool(page,'Map library');await page.locator('.map-card').filter({has:page.locator('h3',{hasText:source.project.title})}).click();
 if(verifyEditedAsset){
   if(typeof run!=='function')throw Error('Edited-asset acceptance requires the owning tracked tool runner');
   const door=source.inspection.tags.find(t=>t.class==='mach'&&t.path.replaceAll('\\','/').endsWith('door small/door small'));
   await chooseTool(page,'Tag editor');await page.getByRole('textbox',{name:'Search tags',exact:true}).fill(door.path);await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('mach');await page.locator('.tag-row').click();
   const radius=page.getByRole('spinbutton',{name:'Bounding radius',exact:true}),prior=await radius.inputValue();
   await radius.fill('0.75');await radius.press('Tab');await save();
   await page.keyboard.press('Control+z');await save();await expect(radius).toHaveValue(prior);
   await page.keyboard.press('Control+y');await save();await expect(radius).toHaveValue('0.75');
   expect((await call('open_project',{id:source.project.id})).project.tagEdits.find(e=>e.tagId===door.id&&e.fieldKey==='bounding-radius')?.value).toBe(.75);
   receipt.sourcePropertyEdit={tagId:door.id,original:Number(prior),requested:.75,undoRedoSave:true};
 }
 await chooseTool(page,'Map library');await page.locator(`.map-card[data-project-id="${created.project.id}"]`).click();await chooseTool(page,'Level editor');
 await openDrawer(page,'Asset library');const assets=page.getByRole('region',{name:'Asset library panel',exact:true});
 await assets.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill('door small');
 await assets.getByRole('combobox',{name:'Asset library map',exact:true}).selectOption(source.project.id);
 await assets.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('doors');
 const paletteDoor=assets.getByRole('button',{name:'Add door small at view',exact:true});
 // The example's origin is inside the ramp. Use a genuine pointer drag to an
 // observed clear floor point instead of treating a refused origin click as a placement.
 receipt.nativeAssetPointerDrop=await dragTo(paletteDoor,[6,2,0.05]);
 if(verifyEditedAsset){
   const guidance=/Save a validated map copy .*to use this edited donor|This source has tag changes that are not in its native map yet/i;
   const blocked=assets.locator('.asset-placement-unavailable');
   await expect(blocked.or(page.getByText(guidance)).first()).toBeVisible();
   if(await blocked.isVisible()){
     const summary=blocked.locator('summary');
     if(await summary.isVisible())await summary.click();
     await expect(blocked).toContainText(guidance);
     await expect(paletteDoor).toBeDisabled();
     receipt.blockedAssetGuidanceShown=true;
   }
   expect((await state()).placements).toHaveLength(0);
   const bindings=(await call('open_project',{id:created.project.id})).project.nativeAssetImports??[];
   expect(bindings.filter(binding=>binding.tagClass==='mach')).toEqual([]);
   if(!goldenTitle){
     const imports=await fs.readdir(path.join(root,'library/asset-imports')).catch(error=>{if(error.code==='ENOENT')return[];throw error;});expect(imports).toEqual([]);
   }
   receipt.draftImportRefusedWithoutPlacement=true;
   await chooseTool(page,'Map library');await page.locator(`.map-card[data-project-id="${source.project.id}"]`).click();await chooseTool(page,'Tag editor');
   await page.getByRole('tab',{name:'Properties',exact:true}).click();
   const smart=page.locator('.smart-edit:visible').first();if(!await smart.evaluate(element=>element.open))await smart.locator('summary').first().click();
   await smart.getByRole('button',{name:'Review save plan',exact:true}).click();await expect(smart.locator('.smart-edit-plan>strong')).toHaveText('Direct map copy');
   await smart.getByRole('button',{name:'Save validated map copy',exact:true}).click();await expect(smart.locator('.smart-edit-result>strong')).toHaveText('Validated copy ready');
   const beforeIds=new Set((await call('bootstrap')).entries.map(p=>p.id));
   await smart.getByRole('button',{name:/Open edited copy in a new tab|Add edited copy to map library/}).click();
   let copy;await expect.poll(async()=>{copy=(await call('bootstrap')).entries.find(p=>!beforeIds.has(p.id));return!!copy;}).toBe(true);
   source=await call('open_project',{id:copy.id});expect(source.project.tagEdits).toEqual([]);
   const copiedDoor=source.inspection.tags.find(t=>t.class==='mach'&&t.path.replaceAll('\\','/').endsWith('door small/door small'));
   expect(copiedDoor.fields.find(f=>f.key==='bounding-radius').value).toBeCloseTo(.75,6);
   receipt.sourcePropertyNativeCopy={sha256:source.project.source.sha256,originalUnchanged:await hash(cache)===receipt.sourceCacheSha256};
   await chooseTool(page,'Map library');await page.locator(`.map-card[data-project-id="${source.project.id}"]`).click();await chooseTool(page,'Level editor');
   await chooseTool(page,'Map library');await page.locator(`.map-card[data-project-id="${created.project.id}"]`).click();await chooseTool(page,'Level editor');
   await openDrawer(page,'Asset library');await assets.getByRole('combobox',{name:'Asset library map',exact:true}).selectOption(source.project.id);await assets.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('doors');
   const doorPreview=assets.getByRole('img',{name:'Actual textured Halo model: door small',exact:true});
   await paletteDoor.scrollIntoViewIfNeeded();
   receipt.validatedNativeAssetPointerDrop=await dragTo(goldenTitle?doorPreview:paletteDoor,[6,2,0.05],receipt.blockedAssetGuidanceShown);
 }
 await expect.poll(async()=>{
   if(goldenTitle){const failure=(await call('bootstrap')).logs.findLast(log=>log.projectId===created.project.id&&log.phase==='asset-import-failed');if(failure)throw Error(failure.message);}
   return (await state()).placements.length;
 },{timeout:180000}).toBe(1);await save();await expect(page.getByRole('textbox',{name:'Selected object name',exact:true})).toHaveValue('door small');
 if(goldenTitle){
   const position=(await state()).placements[0].position;
   expect(position.slice(0,2),'The picture drop should place on the pointed floor, not at the viewport centre').toEqual([6,2]);
   expect(position[2]).toBeCloseTo(0,1);
   receipt.thumbnailDropPosition=position;
 }
 if(verifyEditedAsset){
   const current=(await call('open_project',{id:created.project.id})).project,binding=current.nativeAssetImports.find(b=>b.sourceProjectId===source.project.id&&b.tagClass==='mach');
   expect(binding).toBeTruthy();const nativeTags=path.join(root,'library/asset-imports',created.project.id,binding.id,'tags');
   const readableTags=process.platform==='win32'?path.toNamespacedPath(nativeTags):nativeTags;
   const value=Number((await run(path.join(invader,'invader-edit.exe'),['-t',readableTags,'-G','bounding_radius',binding.nativePath+'.device_machine'],{windowsHide:true,timeout:30000})).stdout.trim());
   receipt.importedPropertyReadback={value,expected:.75,sourceSha256:source.project.source.sha256,receiptSha256:binding.receiptSha256};
   expect(value,'Dragging the edited asset must not silently use the original property').toBeCloseTo(.75,6);
   if(goldenTitle){
     const sounds=['open','close','done'].map(action=>`b30_door_${action}.sound`);
     const read=await run(path.join(invader,'invader-dependency.exe'),['-t',readableTags,'-r',binding.nativePath+'.device_machine'],{windowsHide:true,timeout:30000});
     const dependencies=read.stdout.split(/\r?\n/).filter(Boolean);
     expect(dependencies.some(line=>line.endsWith(' [BROKEN]'))).toBe(false);
     expect(dependencies.filter(line=>sounds.some(sound=>line.endsWith(sound)))).toHaveLength(sounds.length);
     receipt.nativeDoorSoundDependencies=sounds;
   }
 }
 await page.getByRole('button',{name:'Properties',exact:true}).click();
 for(const [axis,value] of [['X',14],['Y',0],['Z',0]])await field(`Position ${axis}`,value);
 await field('Rotation Z',0);
 await page.getByRole('textbox',{name:'Selected object name',exact:true}).fill('Corridor door');await page.getByRole('textbox',{name:'Selected object name',exact:true}).press('Tab');
 await expect(page.locator('.forge-viewport canvas')).toBeVisible();await save();
 let d=await state();expect(d.placements).toHaveLength(1);expect(d.placements[0].tagClass).toBe('mach');receipt.placedDoor=d.placements[0];
 await openDrawer(page,'Asset library');
 const triggerTool=assets.getByRole('button',{name:'Trigger volume',exact:true});
 if(goldenTitle){
   // The selected door supplies the exact position even when a narrow viewport
   // clips the corridor. Exercise the ordinary selection-based placement.
   await triggerTool.click();
   await openDrawer(page,'Inspector');
   receipt.triggerAtSelectedDoor=true;
 }else receipt.triggerPointerDrop=await dragTo(triggerTool,[11,0,0.05]);
 await expect(page.getByRole('spinbutton',{name:'Trigger width',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Cover both sides',exact:true}).click();
 await page.getByRole('button',{name:'Enter → Open',exact:true}).click();await save();
 d=await state();expect(d.logic.rules).toHaveLength(1);expect(d.logic.triggers).toHaveLength(1);expect(d.logic.devices[0].placementId).toBe(d.placements[0].id);
 const volumeId=d.logic.triggers[0].id;expect(d.logic.triggers[0].position).toEqual([14,0,1.5]);expect(d.logic.triggers[0].dimensions).toEqual([6,3,3]);expect(d.logic.rules[0].once).toBe(false);
 await page.keyboard.press('Control+z');await save();expect((await state()).logic.rules).toHaveLength(0);
 await page.keyboard.press('Control+y');await save();expect((await state()).logic.rules).toHaveLength(1);receipt.oneActionConnectionUndoRedo=true;
 const sourceDetails=page.locator('.forge-logic-content details').filter({has:page.locator('summary',{hasText:'Native HaloScript'})});await sourceDetails.locator(':scope > summary').click();
 const hsc=page.getByRole('textbox',{name:'Native logic HaloScript',exact:true});await expect(hsc).toHaveValue(/volume_test_objects/);receipt.generatedHsc=await hsc.inputValue();
 await page.screenshot({path:path.join(root,'logic-inspector.png')});await save();const saved=d=await state();
 await open();const objects=page.getByRole('button',{name:'Objects & gameplay',exact:true});if(!(await objects.getAttribute('class'))?.includes('selected'))await objects.click();await openDrawer(page,'Build tools');await page.locator('.forge-tree-select').filter({hasText:'Trigger 1'}).click();await openDrawer(page,'Inspector');await page.getByRole('button',{name:'Properties',exact:true}).click();
 expect((await state()).logic).toEqual(saved.logic);receipt.saveReopenPreservesLogic=true;
 await field('Trigger width',8);await save();expect((await state()).logic.triggers.find(t=>t.id===volumeId).dimensions[0]).toBe(8);
 await page.keyboard.press('Control+z');await save();expect((await state()).logic.triggers.find(t=>t.id===volumeId).dimensions[0]).toBe(6);receipt.triggerTransformUndo=true;
 }else{await open();const d=await state();expect(d.placements).toEqual([receipt.placedDoor]);expect(d.logic.rules).toHaveLength(1);expect(d.logic.triggers).toHaveLength(1);expect(d.logic.devices[0].placementId).toBe(receipt.placedDoor.id);}
 // Build is in the shared bottom strip; an unpinned right drawer can cover it.
 for(const label of ['Inspector','Build tools']) {const panel=page.getByRole('region',{name:`${label} panel`,exact:true});if(await panel.isVisible())await panel.getByRole('button',{name:`Close ${label}`,exact:true}).click();}
 if(goldenTitle){
   await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();
   await page.locator('.bsp-source-list button').filter({hasText:'Room A'}).click();
   const materials=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})});
   if(!await materials.evaluate(el=>el.open))await materials.locator(':scope > summary').click();
   await page.getByLabel('Workshop texture source',{exact:true}).selectOption(source.project.id);
   await page.getByRole('button',{name:'Include shader & dependencies',exact:true}).click();
   await expect(materials).toContainText('Shader included',{timeout:90000});
   await save();
   const project=(await call('open_project',{id:created.project.id})).project;
   const imported=project.nativeAssetImports.find(b=>b.tagClass==='senv'&&b.sourceProjectId===source.project.id);
   expect(imported.fileCount).toBeGreaterThan(1);
   expect(imported.nativePath).not.toMatch(/[0-9]$/);
   expect(Buffer.byteLength(imported.nativePath.split(/[\\/]/).at(-1))).toBeLessThanOrEqual(31);
   const applied=async()=>(await state()).materials.some(m=>m.shaderPath===imported.nativePath);
   expect(await applied()).toBe(true);
   await page.keyboard.press('Control+z');await save();expect(await applied()).toBe(false);
   await page.keyboard.press('Control+y');await save();expect(await applied()).toBe(true);
   receipt.importedShader=imported;
   await page.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
 }
 const authored=await state();receipt.nativeMaterialPaths=authored.materials.map(m=>({id:m.id,shaderPath:m.shaderPath}));receipt.nativeSkyPath=authored.skyPath;
 await page.getByRole('button',{name:'Build map',exact:true}).click();
 const began=performance.now(),phases=[];let lastPhase='';
 await expect.poll(async()=>{const b=await call('bootstrap'),log=b.logs.findLast(l=>l.projectId===created.project.id);if(log?.phase!==lastPhase){lastPhase=log?.phase??'';phases.push({phase:lastPhase,elapsedMs:performance.now()-began,message:log?.message});console.log('NATIVE_PHASE',JSON.stringify(phases.at(-1)));}const failed=b.logs.find(l=>l.projectId===created.project.id&&l.phase==='failed');if(failed)throw Error(failed.message);const result=await call('quickforge_build_report',{projectId:created.project.id});return result?.current&&result?.status;},{timeout:900000,intervals:[1000,2500]}).toBe('validated');
 receipt.nativeBuildMs=performance.now()-began;receipt.nativePhases=phases;
 receipt.nativeBuild=await call('quickforge_build_report',{projectId:created.project.id});
 // Follow the real Open built map workflow so its verified matching editable
 // tagset stays bound; importing only the cache path cannot reconstruct MCC resources.
 const built=await call('open_built_map',{projectId:created.project.id,buildId:receipt.nativeBuild.build.id});expect(built.inspection.scripts).toHaveLength(2);expect(built.inspection.tags.some(t=>t.class==='mach')).toBe(true);
 if(receipt.importedShader){
   const shader=built.inspection.tags.find(t=>t.class==='senv'&&t.path.replaceAll('\\','/').toLowerCase()===receipt.importedShader.nativePath.toLowerCase());
   expect(shader).toBeTruthy();
   expect(built.inspection.renderMesh.materialRanges.some(range=>range.shaderTagId===shader.id)).toBe(true);
 }
 receipt.nativeOutputSha256=await hash(receipt.nativeBuild.build.output);receipt.nativeScriptNames=built.inspection.scripts.map(s=>s.name);
 if(verifyEditedAsset){
   const target=(await call('open_project',{id:created.project.id})).project,binding=target.nativeAssetImports.find(b=>b.sourceProjectId===source.project.id&&b.tagClass==='mach');
   const directory=path.toNamespacedPath(path.join(root,'independent-native-tags')),tool=name=>path.join(invader,name+'.exe'),output=receipt.nativeBuild.build.output;
   const scenario=built.inspection.tags.find(t=>t.class==='scnr').path+'.scenario',machine=binding.nativePath+'.device_machine';
   expect((await run(tool('invader-info'),['-T','crc32_mismatched',output],{windowsHide:true,timeout:30000})).stdout.trim()).toBe('0');
   for(const tag of [scenario,machine])await run(tool('invader-extract'),['-s',tag,'-t',directory,output],{windowsHide:true,timeout:30000});
   const read=async(tag,field)=> (await run(tool('invader-edit'),['-t',directory,'-G',field,tag],{windowsHide:true,timeout:30000})).stdout.trim();
   const radius=Number(await read(machine,'bounding_radius'));expect(radius).toBeCloseTo(.75,6);
   const triggerDimensions=(await read(scenario,'trigger_volumes[0].ending_corner_offset')).split(',').map(Number);expect(triggerDimensions).toEqual([6,3,3]);
   const automatic=await read(scenario,'machines[0].machine_flags.does_not_operate_automatically');expect(automatic).toBe('1');
   const names=await Promise.all([0,1].map(index=>read(scenario,`scripts[${index}].name`)));expect(names).toEqual(expect.arrayContaining(receipt.nativeScriptNames));
   receipt.independentNativeReadback={boundingRadius:radius,triggerDimensions,scriptNames:names,deviceManualControl:true,crcMismatch:0,standardMachineTag:true,standardScenarioTag:true};
 }
 receipt.originalCacheUnchanged=(await hash(cache))===receipt.sourceCacheSha256;expect(receipt.originalCacheUnchanged).toBe(true);
 if(goldenTitle){
   const project=(await call('open_project',{id:created.project.id})).project;
   const snapshot=path.join(root,'golden-map-project.json');
   await fs.writeFile(snapshot,JSON.stringify(project,null,2),{flag:'wx'});
   receipt.goldenMap={name:goldenTitle,projectSha256:await hash(snapshot),cacheSha256:receipt.nativeOutputSha256};
 }
}

// Genuine imported-cache World authoring, separate from QuickForge's source
// writer and from game loading. All inputs/outputs belong to the caller's job.
export async function nativeWorldMachineRoundTrip({page,root,cache,compiled,donorProjectId,call,receipt,expect,run,invader}){
 const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
 const original=await hash(compiled),donor=donorProjectId?await call('open_project',{id:donorProjectId}):(await call('import_paths',{paths:[cache]}))[0],[target]=await call('import_paths',{paths:[compiled]});
 expect(donor.project.tagEdits).toEqual([]);expect(donor.project.source.sha256).toBe(donor.inspection.sha256);
 expect(donor.project.id).not.toBe(target.project.id);const id=target.project.id,base=target.project.scene.length;
 Object.assign(receipt,{stage:'native inputs imported',projectId:id,donorProjectId:donor.project.id});
 // Setup imports are native calls; reload bootstrap before exercising visible controls.
 await page.reload();
 const project=async()=>{
  // World edits are owned by the current durable Undo head until explicit Save;
  // open_project deliberately reads the independently saved descriptor.
  const view=(await call('read_workspace_history',{projectId:id})).history;
  return view?.snapshots.find(snapshot=>snapshot.key===view.head.current)?.project??(await call('open_project',{id})).project;
 };
 const save=async()=>{await page.keyboard.press('Control+s');await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await expect.poll(async()=>(await call('read_workspace_history',{projectId:id})).history.head.dirty).toBe(false);};
 // The asset catalog intentionally includes open maps; open the donor through the UI first.
 await chooseTool(page,'Map library');await page.locator(`.map-card[data-project-id="${donor.project.id}"]`).click();await expect(page.locator('.busy-indicator')).toBeHidden({timeout:90000});await chooseTool(page,'Level editor');
 await chooseTool(page,'Map library');await page.locator(`.map-card[data-project-id="${id}"]`).click();await expect(page.locator('.busy-indicator')).toBeHidden({timeout:90000});await chooseTool(page,'Level editor');
 receipt.stage='donor and target opened in the editor';
 await page.getByRole('combobox',{name:'View from player start',exact:true}).selectOption('');
 await openDrawer(page,'Asset library');const assets=page.getByRole('region',{name:'Asset library panel',exact:true});
 await assets.getByRole('combobox',{name:'Asset library map',exact:true}).selectOption(donor.project.id);await assets.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('doors');
 const button=assets.getByRole('button',{name:/^Add .*door.* at view$/i}).first();await expect(button).toBeVisible();await button.scrollIntoViewIfNeeded();
 const canvas=page.locator('.world-layout:visible .viewport canvas:visible');await expect(canvas).toHaveAttribute('data-gs-camera-pose',/position/);
 const rect=await canvas.boundingBox(),pose=JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));const camera=new PerspectiveCamera(55,rect.width/rect.height,.03,20000);camera.position.fromArray(pose.position);camera.quaternion.fromArray(pose.quaternion);camera.zoom=pose.zoom;camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
 const point=new Vector3(6,2,.05).project(camera),to={x:rect.x+(point.x+1)*rect.width/2,y:rect.y+(1-point.y)*rect.height/2},from=await button.boundingBox();
 expect(point.z).toBeGreaterThan(-1);expect(point.z).toBeLessThan(1);expect(to.x).toBeGreaterThan(rect.x);expect(to.x).toBeLessThan(rect.x+rect.width);expect(to.y).toBeGreaterThan(rect.y);expect(to.y).toBeLessThan(rect.y+rect.height);receipt.pointerDrop={from,to,pose};
 await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:12});await page.mouse.up();
 await expect.poll(async()=>(await project()).scene.length,{timeout:180000}).toBe(base+1);receipt.stage='native door pointer drop';
 await openDrawer(page,'Inspector');const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
 for(let index=0;index<3;index++){const field=inspector.getByRole('spinbutton',{name:`position ${index}`,exact:true});await field.fill(String([8,2,.05][index]));await field.press('Tab');}
 for(let index=0;index<3;index++){const field=inspector.getByRole('spinbutton',{name:`rotation ${index}`,exact:true});await field.fill(String([35,10,-5][index]));await field.press('Tab');}
 await inspector.getByText('Transform',{exact:true}).click();await save();await page.keyboard.press('Control+c');await page.keyboard.press('Control+v');
 await expect.poll(async()=>(await project()).scene.length).toBe(base+2);await save();
 await page.keyboard.press('Control+z');await save();expect((await project()).scene).toHaveLength(base+1);
 await page.keyboard.press('Control+y');await save();expect((await project()).scene).toHaveLength(base+2);
 receipt.stage='copied placement Undo/Redo and Save';
 const authored=await project(),placements=authored.scene.filter(object=>object.sourceModel);expect(placements).toHaveLength(2);expect(new Set(placements.map(object=>object.id)).size).toBe(2);expect(authored.nativeAssetImports).toHaveLength(1);
 await chooseTool(page,'Map library');await page.locator(`.map-card[data-project-id="${id}"]`).click();await chooseTool(page,'Build & playtest');
 receipt.stage='native conversion readiness';
 const buildButton=page.getByRole('button',{name:'Convert map to MCC',exact:true});await expect(buildButton).toBeEnabled({timeout:90000});await buildButton.click();
 let built;await expect.poll(async()=>{const p=await project();built=p.builds.find(value=>value.status==='validated'&&value.output);const boot=await call('bootstrap');const failed=boot.logs.findLast(log=>log.projectId===id&&log.phase==='failed');if(failed)throw Error(failed.message);return!!built;},{timeout:900000,intervals:[1000,2500]}).toBe(true);
 const [opened]=await call('import_paths',{paths:[built.output]}),binding=authored.nativeAssetImports[0],tag=opened.inspection.tags.find(value=>value.class==='mach'&&value.path.split(String.fromCharCode(92)).join('/').toLowerCase()===binding.nativePath.toLowerCase());expect(tag).toBeTruthy();
 const placed=opened.inspection.objects.filter(object=>object.kind==='Machine'&&object.tagId===tag.id);expect(placed).toHaveLength(2);
 for(const wanted of placements)expect(placed.some(object=>object.position.every((value,index)=>Math.abs(value-wanted.position[index])<.0001)&&object.rotation.every((value,index)=>Math.abs(value-wanted.rotation[index])<.0001))).toBe(true);
 Object.assign(receipt,{stage:'native cache machine placements verified',nativeBuild:{id:built.id,target:built.target,status:built.status,projectFingerprint:built.projectFingerprint},nativeMachineCount:placed.length,outputSha256:await hash(built.output),authoredPlacements:placements.map(({id,position,rotation})=>({id,position,rotation}))});
 // The preceding QuickForge readback has the same scenario path. Use a fresh
 // owned directory so Invader cannot retain that earlier scenario unchanged.
 const directory=path.toNamespacedPath(path.join(root,'independent-native-tags','world-rebuilt')),scenario=opened.inspection.tags.find(value=>value.class==='scnr').path+'.scenario';
 await fs.mkdir(directory);
 const extracted=await run(path.join(invader,'invader-extract.exe'),['-s',scenario,'-t',directory,built.output],{windowsHide:true,timeout:30000});
 expect(extracted.stdout+'\n'+extracted.stderr).not.toMatch(/Failed to extract|ERROR:/i);
 const read=async field=>(await run(path.join(invader,'invader-edit.exe'),['-t',directory,'-G',field,scenario],{windowsHide:true,timeout:30000})).stdout.trim();
 const count=Number((await run(path.join(invader,'invader-edit.exe'),['-t',directory,'-C','machines',scenario],{windowsHide:true,timeout:30000})).stdout.trim());
 expect(count).toBe(opened.inspection.objects.filter(object=>object.kind==='Machine').length);expect(count).toBeGreaterThanOrEqual(2);
 const groups=[];for(let index=count-2;index<count;index++)groups.push({power:await read(`machines[${index}].power_group`),position:await read(`machines[${index}].position_group`)});
 // Invader HEK Index is uint16_t; NULL_INDEX is0xFFFF. Its CLI reads
 // the same unassigned -1 bit pattern back as unsigned65535.
 Object.assign(receipt,{independentScenarioMachineCount:count,groups});
 expect(groups).toEqual([{power:'65535',position:'65535'},{power:'65535',position:'65535'}]);expect(await hash(compiled)).toBe(original);
 Object.assign(receipt,{stage:'native compilation and independent readback passed',projectId:id,sourceSha256:original,donorSha256:donor.project.source.sha256,outputSha256:await hash(built.output),authoredPlacements:placements.map(({id,position,rotation})=>({id,position,rotation})),nativeBuild:{id:built.id,target:built.target,status:built.status,projectFingerprint:built.projectFingerprint},nativeMachineCount:placed.length,groups,realPointerDrop:true,copyPaste:true,oneActionUndoRedoSave:true,dependencyBindings:authored.nativeAssetImports.length,sourceUnchanged:true,gameplayVerified:false});
}


// Two distinct, real CE donors through the existing QuickForge and imported-map
// World writers. Setup IPC only opens owned fixtures; all authored edits/drop,
// history and builds below use visible controls and the actual native backend.
export async function nativeCrossRuntimeAssetRoundTrip({page,root,kit,tags,invader,cache,donors,call,receipt,expect,run,retain,reviewControl}) {
 const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
 const tool=name=>path.join(invader,name+'.exe'), normalize=value=>value.replaceAll('\\','/').toLowerCase();
 const originalFiles=[...new Set([cache,...donors,...donors.flatMap(file=>['bitmaps.map','sounds.map','loc.map'].map(name=>path.join(path.dirname(file),name)))])];
 const originalInputs=await Promise.all(originalFiles.map(async file=>({file,sha256:await hash(file)})));
 const boot=await call('bootstrap');await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,preferredHalo:'mccSteam',hekDirectory:kit,hekTagsDirectory:tags,invaderDirectory:invader,hekFlavor:'h1aEk'}});

 if(process.env.SPARK_QA_RUNTIME_ROOT){
  const runtimeRoot=await fs.realpath(process.env.SPARK_QA_RUNTIME_ROOT);receipt.runtimeDirectories=[];
  for(const [runtimeId,folder,executable]of [['haloCustomEdition','Halo Custom Edition','haloce.exe'],['openCe','OpenCE','halo.exe'],['chupathingyCe','Chupathingy','halo.exe']]){
   const gameRoot=path.join(runtimeRoot,folder),registration={id:crypto.randomUUID(),runtimeId,root:gameRoot,executable:path.join(gameRoot,executable),dataRoot:gameRoot,version:null,networkVersion:null};
   const inspected=await call('inspect_runtime_registration',{registration});expect(inspected.validation,'Moved '+folder+' installation must validate').toBe('pass');
   const reports=await call('register_runtime',{registration}),report=reports.find(item=>item.id===runtimeId);expect(report.installation.validation).toBe('pass');
   expect(normalize(report.installation.root)).toBe(normalize(inspected.root));
   receipt.runtimeDirectories.push({registration,inspection:inspected,registered:true});
  }
 }
 const [material]=await call('import_paths',{paths:[cache]});expect(material.inspection.header.version).toBe(13);
 const sources=[];for(const [index,donor]of donors.entries()){
  // Memory-first Spark deliberately borrows source maps. Only the negative
  // corruption fixture needs its own byte-identical map; banks remain borrowed
  // read-only and are resolved by the source edition, never the hosting choice.
  let input=donor;if(index===0){input=path.join(root,'donor-inputs','bloodgulch.map');await fs.copyFile(donor,input,fs.constants.COPYFILE_EXCL);expect(await hash(input)).toBe(await hash(donor));}
  const [opened]=await call('import_paths',{paths:[input]});expect(opened.inspection.header.version).toBe(609);
  const resourceDirectory=path.dirname(donor),resourceSha256=Object.fromEntries(['bitmaps.map','sounds.map','loc.map'].map(name=>[name,originalInputs.find(value=>value.file===path.join(resourceDirectory,name)).sha256]));
  // Fixture setup chooses the real owned CE resource set explicitly. A copied
  // map has no adjacent banks; selecting MCC must never supply fake CE banks.
  // Generic project updates intentionally cannot change protected source pins.
  // Use the existing verified resource-connection operation, as the setup UI does.
  const connected=await call('connect_halo_textures',{projectId:opened.project.id,mode:'path',path:resourceDirectory});
  expect(connected.project.source.resourceSha256).toEqual(resourceSha256);sources.push(connected);
 }
 await createMultiplayerMap(page,'Original multiplayer authoring','mccSteam');
 const createdEntry=(await call('bootstrap')).entries.find(row=>row.title==='Original multiplayer authoring');if(!createdEntry)throw Error('File/New did not create a native document');
 const created=await call('open_project',{id:createdEntry.id});receipt.fileNew={actualUserGestures:true,template:created.project.quickForge.template,runtimeId:created.project.quickForge.runtimeId};
 await page.reload();
 const open=async id=>{
  await chooseTool(page,'Map library');await expect(page.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','library');
  await page.locator(`.map-card[data-project-id="${id}"]`).click();
  await expect(page.locator(`.map-tab[data-map-tab-id="${id}"] [role="tab"]`)).toHaveAttribute('aria-selected','true',{timeout:90000});
  await expect(page.locator('.busy-indicator')).toBeHidden({timeout:90000});
  if(await page.locator('.gs-workspace-shell').getAttribute('data-workspace')!=='level')await chooseTool(page,'Level editor');
  await expect(page.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','level');
 };
 const project=async id=>{const view=(await call('read_workspace_history',{projectId:id})).history;return view?.snapshots.find(value=>value.key===view.head.current)?.project??(await call('open_project',{id})).project;};
 const save=async id=>{await page.getByLabel('File menu',{exact:true}).click();await page.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Save',exact:true}).click();await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));await expect.poll(async()=>(await call('read_workspace_history',{projectId:id})).history?.head.dirty).toBe(false);};
 const closeDrawers=async()=>{for(const name of ['Inspector','Build tools','Asset library','Object tags']){const panel=page.getByRole('region',{name:`${name} panel`,exact:true});if(await panel.isVisible())await panel.getByRole('button',{name:`Close ${name}`,exact:true}).click();}};
 const field=async(input,value)=>{await input.fill(String(value));await input.press('Tab');};
 // Imported donor documents are memory-first too. Explicitly save them before
 // the later full-process restart and File/native-export check; never require
 // an unsaved donor to be silently persisted by the production library.
 for(const source of [material,...sources]){await open(source.project.id);await save(source.project.id);}
 await open(created.project.id);await page.getByRole('button',{name:'BSP Workshop',exact:true}).click();await page.getByRole('button',{name:'Two rooms + corridor + ramp',exact:true}).click();
 await expect(page.locator('.bsp-source-list button')).toHaveCount(4);await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
 await page.locator('.bsp-shape-toolbar summary').click();const stair=page.getByRole('button',{name:'Place BSP stairs',exact:true});await expect(stair).toBeEnabled();const stairBox=await stair.boundingBox();
 const stairTarget=await page.getByLabel('top orthographic editing view',{exact:true}).evaluate(svg=>{const matrix=svg.getScreenCTM();const point=new DOMPoint(-3,0).matrixTransform(matrix);return{x:point.x,y:point.y};});
 await page.mouse.move(stairBox.x+stairBox.width/2,stairBox.y+stairBox.height/2);await page.mouse.down();await page.mouse.move(stairTarget.x,stairTarget.y,{steps:16});await expect(page.getByText('Drop shape into a BSP view',{exact:true})).toBeVisible();await page.mouse.up();
 await expect(page.getByLabel('Volume name',{exact:true})).toHaveValue(/Stairs.*step 1/);await expect(page.locator('.bsp-source-list button')).toHaveCount(12);await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();
 receipt.nativeShapeDrop={shape:'stairs',treads:8,worldUv:true,realPointerDrop:true,compiledWithFirstPair:false};
 const details=page.locator('.bsp-source-fields details').filter({has:page.locator('summary',{hasText:'Halo material paths & player starts'})});await details.locator('summary').click();
 await field(page.getByRole('textbox',{name:'Shader path surface',exact:true}),'levels/test/tutorial/shaders/example_tutorial_metal_floor');
 await field(details.getByRole('textbox').last(),'levels/test/bloodgulch/bloodgulch');
 await page.getByRole('combobox',{name:'Workshop texture source',exact:true}).selectOption(material.project.id);
 await expect.poll(async()=>Number(await page.getByLabel('Native BSP Workshop').getAttribute('data-textures')),{timeout:90000}).toBeGreaterThan(0);
 await expect(page.locator('.bsp-source-fields[aria-busy="false"]')).toBeVisible();await save(created.project.id);
 await page.getByRole('button',{name:'Objects & gameplay',exact:true}).click();
 receipt.pairs=[];receipt.originalInputs=originalInputs;receipt.sourceProjectIds=sources.map(value=>value.project.id);
 let target=created;
 for(const [index,spec] of [
  {source:sources[0],class:'scen',category:'scen',path:'scenery/rocks/boulder/boulder',name:'boulder'},
  {source:sources[1],class:'vehi',category:'vehi',path:'vehicles/warthog/mp_warthog',name:'mp_warthog'},
 ].entries()){
  const id=target.project.id,quick=!!target.project.quickForge;
  const tag=spec.source.inspection.tags.find(tag=>tag.class===spec.class&&normalize(tag.path)===spec.path);expect(tag).toBeTruthy();
  const record={sourceProjectId:spec.source.project.id,targetProjectId:id,sourceVersion:609,targetVersion:13,assetClass:spec.class,sourceTagPath:tag.path,sourceSha256:spec.source.project.source.sha256,stage:'source and target opened',gameplayVerified:false};receipt.pairs.push(record);
  console.log('CROSS_RUNTIME_PAIR',JSON.stringify(record));
  const resourceReview=await call('review_bitmap_resource_candidates',{projectId:spec.source.project.id});
  const resource=resourceReview.candidates.find(value=>value.sha256===spec.source.project.source.resourceSha256['bitmaps.map']);
  record.nativeResourceCoverage=resource?.coverage;record.resourceAdmissionErrors=resourceReview.candidates.filter(value=>value.error).map(value=>value.error);
  expect(resource?.coverage,'The actual CE source bank must prove its native ranges, including volumes').toBeTruthy();
  expect(resource.coverage.missingOrMismatchedImages).toBe(0);expect(resource.coverage.unsupportedImages).toBe(0);
  if(index===0)expect(resource.coverage.volumeImages).toBeGreaterThan(0);
  console.log('CROSS_NATIVE_RESOURCES',JSON.stringify({pair:index+1,coverage:record.nativeResourceCoverage}));
  await open(id);await closeDrawers();
  await page.evaluate(()=>{window.__crossInput=[];for(const type of ['pointerdown','pointerup','click','keydown','keyup'])window.addEventListener(type,event=>{const target=event.target;if(!(target instanceof Element))return;const row={type,detail:event.detail,key:event.key,ctrl:event.ctrlKey,alt:event.altKey,shift:event.shiftKey,x:event.clientX,y:event.clientY,target:target.closest('button,input')?.getAttribute('aria-label')??target.className,at:performance.now()};window.__crossInput.push(row);if(window.__crossInput.length>100)window.__crossInput.shift();},true);});
  const trace=async stage=>{const value=await project(id);const data={stage,history:value.history.at(-1),placements:(quick?value.quickForge.placements:value.scene.filter(object=>object.sourceModel)).map(({id,position})=>({id,position})),inputs:await page.evaluate(()=>window.__crossInput.splice(0))};(record.inputSteps??=[]).push(data);console.log('CROSS_INPUT',JSON.stringify(data));};
  if(!quick)await page.getByRole('combobox',{name:'View from player start',exact:true}).selectOption('');
  await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});
  const selector=library.getByRole('combobox',{name:'Asset library map',exact:true});
  if(index===1){
    const inventory=await call('discover_asset_sources');
    record.registeredSourceInventory={maps:inventory.maps.length,versions:[...new Set(inventory.maps.map(value=>value.cacheVersion))].sort(),locations:[...new Set(inventory.maps.map(value=>value.location))].sort(),notices:inventory.notices};
    expect(record.registeredSourceInventory.versions).toEqual(expect.arrayContaining([5,609,13]));
    const donorId=crypto.createHash('sha256').update(path.toNamespacedPath(await fs.realpath(donors[1])).toLowerCase()).digest('hex');
    const candidate=inventory.maps.find(value=>value.id===donorId&&value.cacheVersion===609);expect(candidate).toBeTruthy();
    await expect(selector.locator(`option[value="discovered:${candidate.id}"]`)).toHaveCount(1);await selector.selectOption('discovered:'+candidate.id);await expect(selector).toHaveValue(spec.source.project.id,{timeout:90000});record.autoLoadedDiscoveredRuntimeSource=true;
  }else await selector.selectOption(spec.source.project.id);
  await library.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption(spec.category);
  await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill(spec.path.replaceAll('/','\\'));
  const button=library.getByRole('button',{name:`Add ${spec.name} at view`,exact:true}),article=button.locator('..');await expect(button).toBeEnabled({timeout:90000});
  await expect(article.getByAltText('Actual textured Halo model: '+spec.name)).toBeVisible({timeout:120000});
  record.preview={realNativeModel:true,dragOrigin:'actual-thumbnail-image',origin:await article.locator('small').last().innerText(),imageBytes:(await article.locator('img').getAttribute('src')).length};
  await page.screenshot({path:path.join(root,`cross-runtime-${index+1}-preview.png`)});
  const canvas=page.locator(quick?'.forge-viewport canvas':'.world-layout:visible .viewport canvas:visible');await expect(canvas).toHaveAttribute('data-gs-camera-pose',/position/);
  const rect=await canvas.boundingBox(),pose=JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));
  const camera=new PerspectiveCamera(55,rect.width/rect.height,.03,20000);camera.position.fromArray(pose.position);camera.quaternion.fromArray(pose.quaternion);camera.zoom=pose.zoom;camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
  const requested=index===0?[6,2,.05]:[26,2,.05],projected=new Vector3(...requested).project(camera),to={x:rect.x+(projected.x+1)*rect.width/2,y:rect.y+(1-projected.y)*rect.height/2},from=await article.getByAltText('Actual textured Halo model: '+spec.name).boundingBox();
  expect(projected.z).toBeGreaterThan(-1);expect(projected.z).toBeLessThan(1);expect(to.x).toBeGreaterThan(rect.x);expect(to.x).toBeLessThan(rect.x+rect.width);expect(to.y).toBeGreaterThan(rect.y);expect(to.y).toBeLessThan(rect.y+rect.height);
  const placements=value=>quick?value.quickForge.placements:value.scene.filter(object=>object.sourceModel),baseline=placements(await project(id)).length;
  const drag=async()=>{await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:16});};
  await drag();await expect(page.locator('.viewport-asset-drop-hint:visible')).toBeVisible();await page.keyboard.press('Escape');await page.mouse.up();
  expect(placements(await project(id))).toHaveLength(baseline);
  await drag();await page.mouse.move(rect.x+rect.width/2,10,{steps:6});await page.mouse.up();expect(placements(await project(id))).toHaveLength(baseline);
  await trace('after Escape and outside release');record.escapeAndOutsideDropCancelled=true;
  if(index===0){
    // Corrupt one byte only in Spark's disposable preserved donor copy. The
    // user's original cache and resource banks are never opened for writing.
    const originalPath=spec.source.project.source.preservedPath;
    const owned=originalPath.startsWith(String.fromCharCode(92,92,63,92))?originalPath.slice(4):originalPath,relative=path.relative(root,owned);
    if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('Corruption fixture escaped its owned QA library');
    const handle=await fs.open(owned,'r+'),byte=Buffer.alloc(1);await handle.read(byte,0,1,2048);
    try{
      await handle.write(Buffer.from([byte[0]^1]),0,1,2048);await handle.sync();
      await drag();await page.mouse.up();
      await expect(page.getByText(/Preserved source.*changed|Original source.*changed|Source checksum.*changed|Source changed|Inspection is not the preserved source cache/i)).toBeVisible({timeout:45000});
      // A renderer warning can arrive before the independent import promise.
      // Keep the bad bytes in place until that UI transaction has settled;
      // restoring early would turn the negative test into a valid import.
      await expect(button).toBeEnabled({timeout:45000});
      expect(placements(await project(id))).toHaveLength(baseline);
      expect((await project(id)).nativeAssetImports??[]).toEqual([]);
      record.corruptedOwnedDonorRejectedWithoutPlacement=true;
    }finally{await handle.write(byte,0,1,2048);await handle.sync();await handle.close();}
    expect(await hash(owned)).toBe(spec.source.project.source.sha256);
    await expect(button).toBeEnabled();
  }
  await drag();await page.screenshot({path:path.join(root,`cross-runtime-${index+1}-drag.png`)});const dropStarted=Date.now();await page.mouse.up();
  await expect.poll(async()=>{const current=await project(id);if(placements(current).length===baseline){const log=(await call('bootstrap')).logs.findLast(value=>value.projectId===id&&value.phase==='asset-import-failed'&&Date.parse(value.timestamp)>=dropStarted);if(log)throw Error('Native asset preparation rejected the valid donor: '+log.message);}return placements(current).length;},{timeout:180000}).toBe(baseline+1);record.stage='native import and pointer placement';
  const afterDrop=await project(id),placed=placements(afterDrop).at(-1),binding=afterDrop.nativeAssetImports.find(binding=>binding.sourceProjectId===spec.source.project.id&&binding.tagId===tag.id);
  expect(binding).toBeTruthy();expect(binding.fileCount).toBeGreaterThan(4);
  expect(placed.position[0]).toBeCloseTo(requested[0],0);expect(placed.position[1]).toBeCloseTo(requested[1],0);expect(placed.position[2]).toBeGreaterThanOrEqual(-.01);
  record.pointer={from,to,pose,requested,actual:placed.position};record.binding=binding;await expect(button).toBeEnabled();await trace('valid drop admitted');
  await openDrawer(page,'Inspector');const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
  if(quick)await inspector.getByRole('button',{name:'Properties',exact:true}).click();
  for(let axis=0;axis<3;axis++){await field(inspector.getByRole('spinbutton',{name:quick?`Position ${['X','Y','Z'][axis]}`:`position ${axis}`,exact:true}),(index===0?[-5,0,.05]:[25,-2,.05])[axis]);await trace('Inspector axis '+axis);}
  await page.locator('.runtime-dock-heading .runtime-dock-save').click();await save(id);
  const historyStep=async stage=>{const history=(await call('read_workspace_history',{projectId:id})).history;const current=history.snapshots.find(value=>value.key===history.head.current).project;const step={stage,revision:history.revision,head:history.head,placements:placements(current).map(({id,position})=>({id,position}))};(record.historySteps??=[]).push(step);console.log('CROSS_HISTORY',JSON.stringify(step));};
  await expect.poll(async()=>placements(await project(id)).at(-1).position).toEqual(index===0?[-5,0,.05]:[25,-2,.05]);
  await trace('before copy');expect(placements(await project(id))).toHaveLength(baseline+1);await historyStep('transformed and saved before copy');await page.keyboard.press('Control+c');await page.keyboard.press('Control+v');
  await expect.poll(async()=>placements(await project(id)).length,{timeout:180000}).toBe(baseline+2);await save(id);await historyStep('pasted and saved');
  await page.keyboard.press('Control+z');await save(id);await historyStep('immediate Undo and Save');
  await expect.poll(async()=>placements(await project(id)).length).toBe(baseline+1);
  await page.keyboard.press('Control+y');await save(id);
  await expect.poll(async()=>placements(await project(id)).length).toBe(baseline+2);await historyStep('Redo and Save');
  await openDrawer(page,'Inspector');
  if(quick)await inspector.getByRole('button',{name:'Properties',exact:true}).click();
  for(let axis=0;axis<3;axis++)await field(inspector.getByRole('spinbutton',{name:quick?`Position ${['X','Y','Z'][axis]}`:`position ${axis}`,exact:true}),(index===0?[5,-3,.05]:[32,2,.05])[axis]);
  await page.locator('.runtime-dock-heading .runtime-dock-save').click();await save(id);
  record.copyPasteUndoRedoSaved=true;record.authoredPlacements=placements(await project(id)).slice(-2);expect(new Set(record.authoredPlacements.map(value=>value.id)).size).toBe(2);
  await page.screenshot({path:path.join(root,`cross-runtime-${index+1}-placed.png`)});
  const importRoot=path.join(root,'library/asset-imports',id,binding.id),manifest=JSON.parse(await fs.readFile(path.join(importRoot,'import.json'),'utf8'));
  record.nativeDependencyClasses=[...new Set(manifest.files.map(value=>path.extname(value.path)))].sort();record.nativeDependencyFiles=manifest.files.length;
  expect(record.nativeDependencyClasses).toEqual(expect.arrayContaining(['.gbxmodel','.shader_model','.bitmap','.model_collision_geometry']));
  if(spec.class==='vehi')expect(record.nativeDependencyClasses).toEqual(expect.arrayContaining(['.physics','.model_animations','.sound']));
  record.stage='visible edit/history saved; building native MCC output';await closeDrawers();
  if(!quick)await chooseTool(page,'Build & playtest');
  const build=page.getByRole('button',{name:quick?'Build map':'Convert map to MCC',exact:true});await expect(build).toBeEnabled({timeout:90000});await build.click();
  const began=performance.now();let result;
  await expect.poll(async()=>{const current=await project(id);result=quick?(await call('quickforge_build_report',{projectId:id}))?.build:current.builds.findLast(value=>value.status==='validated'&&value.output);const log=(await call('bootstrap')).logs.findLast(value=>value.projectId===id);if(log?.phase==='failed')throw Error(log.message);return result?.status;},{timeout:900000,intervals:[1000,2500]}).toBe('validated');
  record.buildMs=Math.round(performance.now()-began);record.build={id:result.id,status:result.status,target:result.target};record.outputSha256=await hash(result.output);
  const output=await call('open_built_map',{projectId:id,buildId:result.id});expect(output.inspection.header.version).toBe(13);
  const nativeTag=output.inspection.tags.find(value=>value.class===spec.class&&normalize(value.path)===normalize(binding.nativePath));expect(nativeTag).toBeTruthy();
  const objects=output.inspection.objects.filter(value=>value.tagId===nativeTag.id);expect(objects).toHaveLength(2);
  for(const wanted of record.authoredPlacements)expect(objects.some(value=>value.position.every((n,axis)=>Math.abs(n-wanted.position[axis])<.0001))).toBe(true);
  const directory=path.toNamespacedPath(path.join(root,'independent-native-tags',`cross-${index+1}`));await fs.mkdir(directory);
  const scenario=output.inspection.tags.find(value=>value.class==='scnr').path+'.scenario',nativePath=binding.nativePath+(spec.class==='scen'?'.scenery':'.vehicle');
  for(const name of [scenario,nativePath]){const extracted=await run(tool('invader-extract'),['-s',name,...(name===nativePath?['-r']:[]),'-t',directory,result.output],{windowsHide:true,timeout:90000});expect(extracted.stdout+'\n'+extracted.stderr).not.toMatch(/Failed to extract|ERROR:/i);}
  const read=async(tag,field)=>(await run(tool('invader-edit'),['-t',directory,'-G',field,tag],{windowsHide:true,timeout:30000})).stdout.trim();
  const palette=spec.class==='scen'?'scenery_palette':'vehicle_palette',block=spec.class==='scen'?'scenery':'vehicles';
  const count=Number((await run(tool('invader-edit'),['-t',directory,'-C',block,scenario],{windowsHide:true,timeout:30000})).stdout.trim());expect(count).toBeGreaterThanOrEqual(2);
  const roots=(await run(tool('invader-edit'),['-t',directory,'-C',palette,scenario],{windowsHide:true,timeout:30000})).stdout.trim();expect(Number(roots)).toBeGreaterThanOrEqual(1);
  const palettePaths=[];for(let n=0;n<Number(roots);n++)palettePaths.push(await read(scenario,`${palette}[${n}].name`));
  // Standard scenarios may have multiple palette entries for one tag. Follow
  // every matching entry; do not mistake a valid second index for a lost copy.
  const nativeIndices=new Set(palettePaths.flatMap((value,index)=>normalize(value)===normalize(nativePath)?[index]:[]));expect(nativeIndices.size).toBeGreaterThan(0);
  const nativePositions=[];for(let n=0;n<count;n++)if(nativeIndices.has(Number(await read(scenario,`${block}[${n}].type`)))){const position=(await read(scenario,`${block}[${n}].position`)).split(/[,\s]+/).map(Number);expect(position).toHaveLength(3);expect(position.every(Number.isFinite)).toBe(true);nativePositions.push(position);}
  expect(nativePositions).toHaveLength(2);for(const wanted of record.authoredPlacements)expect(nativePositions.some(position=>position.every((value,axis)=>Math.abs(value-wanted.position[axis])<.0001))).toBe(true);
  const dependencies=await run(tool('invader-dependency'),['-t',directory,'-r',nativePath],{windowsHide:true,timeout:30000});expect(dependencies.stdout+'\n'+dependencies.stderr).not.toMatch(/ERROR:|Failed to/i);
  const dependencyPaths=dependencies.stdout.trim().split(/\r?\n/).filter(Boolean);expect(dependencyPaths.length).toBeGreaterThan(3);
  const radius=Number(await read(nativePath,'bounding_radius'));expect(radius).toBeGreaterThan(0);
  const crc=Number((await run(tool('invader-info'),['-T','crc32_mismatched',result.output],{windowsHide:true,timeout:30000})).stdout.trim());expect(crc).toBe(0);
  // Retain one independently verified authored cache, never an SDK,
  // extracted library, user map or executable. Parent exports them explicitly.
  // The owner requests one independently checked native output. Keep the
  // first only within the existing256MiB fixture budget; the second cache is
  // reproducible and its full dependency/position/hash receipt is sufficient.
  // Source-game controls reuse this fixture; do not retain another copy.
  if(index===0&&!reviewControl){const retained=path.join(root,'native-output','cross-runtime-1.map');await fs.copyFile(result.output,retained,fs.constants.COPYFILE_EXCL);expect(await hash(retained)).toBe(record.outputSha256);await retain(retained,'Owner-requested first independently extracted CE-to-MCC native asset output');record.retainedOutput='native-output/cross-runtime-1.map';record.outputBytes=(await fs.stat(retained)).size;}
  record.independentNativeReadback={scenario,nativePath,placementCount:count,paletteEntries:Number(roots),palettePaths,nativePositions,dependencyPaths,boundingRadius:radius,crcMismatch:crc};record.stage='MCC native compile and independent readback passed';
  const saved=await project(id);record.savedProject=saved;record.savedHistory=(await call('read_workspace_history',{projectId:id})).history;
  if(index===0){const steps=saved.quickForge.workshop.brushes.filter(brush=>/^Stairs.*step \d+$/.test(brush.name));expect(steps).toHaveLength(8);expect(steps.every(brush=>brush.role==='solid'&&brush.worldUv)).toBe(true);receipt.nativeShapeDrop.compiledWithFirstPair=true;receipt.nativeShapeDrop.persistedTreads=steps.length;}
  console.log('CROSS_RUNTIME_PASS',JSON.stringify({pair:index+1,assetClass:spec.class,files:binding.fileCount,outputSha256:record.outputSha256,buildMs:record.buildMs}));
  if(index===0&&reviewControl){await open(id);await reviewControl(id,record);}
  if(index===0){target=output;await open(spec.source.project.id);await open(target.project.id);}
 }
 for(const input of originalInputs)expect(await hash(input.file)).toBe(input.sha256);
 receipt.originalInputsUnchanged=true;receipt.realPointerDrops=true;receipt.mockedIpc=false;receipt.gameplayVerified=false;
}


// Existing Asset library / World authoring route, now exercised before the
// connected CE build. No placement or history is injected through backend calls.
export async function nativeConnectedSceneryRoundTrip({page,call,root,receipt,expect}){
 const id=receipt.projectId,project=async()=>{const view=(await call('read_workspace_history',{projectId:id})).history;return view?.snapshots.find(value=>value.key===view.head.current)?.project??(await call('open_project',{id})).project;};
 const initial=await project(),normalize=value=>value.replaceAll('\\','/').toLowerCase();
 const placements=value=>value.scene.filter(object=>object.sourceModel),baseline=initial.scene.length;
 const trace=stage=>console.log('CONNECTED_SCENERY',JSON.stringify({stage,sourceSha256:initial.source.sha256}));
 const save=async(owner=id)=>{await page.getByLabel('File menu',{exact:true}).click();await page.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Save',exact:true}).click();await expect.poll(async()=>(await call('read_workspace_history',{projectId:owner})).history.head.dirty).toBe(false);};
 for(const label of ['Construction','Objects','Inspector','Object tags']){const panel=page.getByRole('region',{name:label+' panel',exact:true});if(await panel.isVisible())await panel.getByRole('button',{name:'Close '+label,exact:true}).click();}
 await chooseTool(page,'Level editor');await page.getByRole('combobox',{name:'View from player start',exact:true}).selectOption('');
 await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});
 const selector=library.getByRole('combobox',{name:'Asset library map',exact:true}),inventory=await call('discover_asset_sources');
 const sourceId=crypto.createHash('sha256').update(path.toNamespacedPath(await fs.realpath(process.env.SPARK_QA_MEGAWORLD_BASE)).toLowerCase()).digest('hex');
 const candidate=inventory.maps.find(row=>row.id===sourceId&&row.cacheVersion===609);expect(candidate).toBeTruthy();
 await expect(selector.locator('option[value="discovered:'+candidate.id+'"]')).toHaveCount(1);
 await selector.selectOption('discovered:'+candidate.id);
 await expect(selector).toHaveValue(/^[0-9a-f-]{36}$/i,{timeout:90000});const selectedId=await selector.inputValue();
 expect(selectedId,'A raw runtime asset source must not resolve to the edited destination').not.toBe(id);
 const source=await call('open_project',{id:selectedId});expect(source.project.source.sha256).toBe(initial.source.sha256);
 expect(source.project.bspAssembly).toBeFalsy();expect(source.project.tagEdits).toEqual([]);expect(source.project.scene).toEqual(source.inspection.objects);
 expect((await project()).scene).toEqual(initial.scene);expect((await project()).bspAssembly).toEqual(initial.bspAssembly);
 const sourceTag='scenery/rocks/boulder_granite_small/boulder_granite_small';
 const tag=source.inspection.tags.find(tag=>tag.class==='scen'&&normalize(tag.path)===sourceTag);
 if(!tag)throw Error('The reviewed Timberland source must contain '+sourceTag+'.scenery');
 const name=tag.path.split(/[\\/]/).at(-1);trace('raw runtime source selected independently of destination');
 await library.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('scen');
 await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill(tag.path);
 const button=library.getByRole('button',{name:'Add '+name+' at view',exact:true}),image=button.locator('..').getByAltText('Actual textured Halo model: '+name);
 await expect(button).toBeEnabled({timeout:90000});await expect(image).toBeVisible({timeout:120000});trace('actual textured native thumbnail ready');
 const canvas=page.locator('.world-layout:visible .viewport canvas:visible');await expect(canvas).toHaveAttribute('data-gs-camera-pose',/position/);
 const rect=await canvas.boundingBox(),pose=JSON.parse(await canvas.getAttribute('data-gs-camera-pose')),camera=new PerspectiveCamera(55,rect.width/rect.height,.03,20000);
 camera.position.fromArray(pose.position);camera.quaternion.fromArray(pose.quaternion);camera.zoom=pose.zoom;camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
 const start=initial.scene.find(object=>object.kind==='Player spawn');expect(start).toBeTruthy();
 const point=new Vector3(...start.position).project(camera),to={x:rect.x+(point.x+1)*rect.width/2,y:rect.y+(1-point.y)*rect.height/2},from=await image.boundingBox();
 expect(point.z).toBeGreaterThan(-1);expect(point.z).toBeLessThan(1);expect(to.x).toBeGreaterThan(rect.x);expect(to.x).toBeLessThan(rect.x+rect.width);expect(to.y).toBeGreaterThan(rect.y);expect(to.y).toBeLessThan(rect.y+rect.height);
 await page.mouse.move(from.x+from.width/2,from.y+from.height/2);await page.mouse.down();await page.mouse.move(to.x,to.y,{steps:16});await expect(page.locator('.viewport-asset-drop-hint:visible')).toBeVisible();await page.mouse.up();
 await expect.poll(async()=>{const p=await project(),failed=(await call('bootstrap')).logs.findLast(row=>row.projectId===id&&row.phase==='asset-import-failed');if(failed)throw Error(failed.message);return placements(p).length;},{timeout:180000}).toBe(1);
 const dropped=await project();expect(dropped.scene).toHaveLength(baseline+1);expect(dropped.nativeAssetImports).toHaveLength(1);trace('native dependency import and real pointer placement');
 await page.screenshot({path:path.join(root,'megaworld-imported-scenery.png')});
 await library.getByRole('button',{name:'Close Asset library',exact:true}).click();await openDrawer(page,'Inspector');const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
 const position=[start.position[0]+2,start.position[1],start.position[2]+.25].map(value=>Number(value.toFixed(6)));
 for(let axis=0;axis<3;axis++){const field=inspector.getByRole('spinbutton',{name:'Position '+['X','Y','Z'][axis],exact:true});await revealPagedControl(field);await field.fill(String(position[axis]));await field.press('Tab');}
 const degrees=[17,-11,7];for(let axis=0;axis<3;axis++){const field=inspector.getByRole('spinbutton',{name:'Rotation '+['Yaw','Pitch','Roll'][axis],exact:true});await revealPagedControl(field);await field.fill(String(degrees[axis]));await field.press('Tab');}
 await page.locator('.runtime-dock-heading .runtime-dock-save').click();await save();await expect.poll(async()=>placements(await project())[0].position).toEqual(position);
 const rotation=placements(await project())[0].rotation;rotation.forEach((value,axis)=>expect(value).toBeCloseTo(degrees[axis]*Math.PI/180,5));
 await page.keyboard.press('Control+c');await page.keyboard.press('Control+v');await expect.poll(async()=>placements(await project()).length).toBe(2);
 await page.keyboard.press('Control+z');await expect.poll(async()=>placements(await project()).length).toBe(1);
 await page.keyboard.press('Control+y');await expect.poll(async()=>placements(await project()).length).toBe(2);await save();
 const saved=await project();expect(saved.nativeAssetImports).toHaveLength(1);expect(new Set(placements(saved).map(object=>object.id)).size).toBe(2);trace('two authored copies saved after transform and Undo/Redo');
 receipt.importedScenery={actualThumbnailDrag:true,sourceProjectId:source.project.id,sourceSha256:source.inspection.sha256,tagPath:tag.path,
  binding:saved.nativeAssetImports[0],placements:placements(saved),originalCount:baseline,copyPasteOneActionUndoRedo:true,immediateSave:true,compiledReadback:false,gameplayAccepted:false};
 if(process.env.SPARK_QA_MEGAWORLD_SOURCE_TAGS==='1'){
  const before=(await call('read_workspace_history',{projectId:id})).history;
  const editSource=inspector.getByRole('button',{name:'Edit model source tags',exact:true,includeHidden:true});await revealPagedControl(editSource);await editSource.click();
  const tags=page.getByRole('tabpanel',{name:'Shared tag',exact:true});await expect(tags).toBeVisible();
  receipt.importedScenery.sourceTagHandoff={actualInspectorAction:true,sourceProjectId:source.project.id,destinationProjectId:id,opened:false};
  await tags.screenshot({path:path.join(root,'megaworld-source-tags-before.png')});
  const open=tags.getByRole('button',{name:'Open source map in Tag editor',exact:true,includeHidden:true});await expect(open).toBeEnabled();await revealPagedControl(open);await open.click();
  await expect(page.locator('.gs-workspace-shell')).toHaveAttribute('data-workspace','tags');
  await expect(page.locator('.map-tab[data-map-tab-id="'+source.project.id+'"] [role="tab"]')).toHaveAttribute('aria-selected','true');
  const pane=page.locator('.tag-detail:visible');await expect(pane).toContainText(tag.path);
  receipt.importedScenery.sourceTagHandoff.opened=true;

  const radius=page.getByRole('spinbutton',{name:'Bounding radius',exact:true}),original=Number(await radius.inputValue());
  await radius.fill('0.75');await radius.press('Tab');await save(source.project.id);
  await page.keyboard.press('Control+z');await expect(radius).toHaveValue(String(original));await save(source.project.id);
  await page.keyboard.press('Control+y');await expect(radius).toHaveValue('0.75');await save(source.project.id);
  const sourceSaved=(await call('open_project',{id:source.project.id})).project;
  expect(sourceSaved.tagEdits.find(edit=>edit.tagId===tag.id&&edit.fieldKey==='bounding-radius')?.value).toBe(.75);
  await pane.locator('.tag-properties-pane').screenshot({path:path.join(root,'megaworld-source-tags-after.png')});
  receipt.importedScenery.sourcePropertyEdit={tagId:tag.id,original,expected:.75,sourceProjectId:source.project.id,actualField:true,undoRedo:true,explicitSourceSave:true,sourceSha256:sourceSaved.source.sha256,savedHistory:((view)=>({head:view.head,revision:view.revision}))((await call('read_workspace_history',{projectId:source.project.id})).history)};
  const compatibility=await call('compatibility',{id});receipt.importedScenery.staleBindingPreflight={ready:compatibility.ready,blockers:compatibility.blockers};
  expect(compatibility.ready,'An edited origin cannot silently build its earlier extracted closure').toBe(false);
  expect(compatibility.blockers.join('\n')).toMatch(/import.*source.*tag changes/i);
  expect((await project()).scene).toEqual(saved.scene);expect((await call('read_workspace_history',{projectId:id})).history.head).toEqual(before.head);
  await page.locator('.map-tab[data-map-tab-id="'+id+'"] [role="tab"]').click();await chooseTool(page,'Level editor');
  expect((await call('read_workspace_history',{projectId:id})).history.head).toEqual(before.head);
  receipt.importedScenery.sourceTagHandoff={...receipt.importedScenery.sourceTagHandoff,opened:true,destinationHistoryPreserved:true,returnedToDestination:true};
  await chooseTool(page,'Build & playtest');const blocked=page.getByRole('button',{name:'Build for Chupathingy',exact:true,includeHidden:true});await revealPagedControl(blocked);await expect(blocked).toBeDisabled();await expect(page.locator('.build-page .report-line.blocked')).toContainText(/Imported asset source has tag changes/);
  const priorBuilds=(await project()).builds;await expect(call('start_build',{id})).rejects.toThrow(/Imported asset source has tag changes/);expect((await project()).builds).toEqual(priorBuilds);receipt.importedScenery.staleBindingPreflight.actualBuildControlsBlocked=true;receipt.importedScenery.staleBindingPreflight.previousBuildHistoryPreserved=true;
  await chooseTool(page,'Level editor');
  const remaining=page.getByRole('tabpanel',{name:'Shared tag',exact:true});if(await remaining.isVisible())await page.getByRole('button',{name:'Close Inspector',exact:true}).click();
 }
 if(await inspector.isVisible())await inspector.getByRole('button',{name:'Close Inspector',exact:true}).click();
}


// Continue the same real creator journey after the owning source's process
// restart. A validated native copy is explicit; no old binding is retargeted.
export async function nativeFinishConnectedSourceTagImport({page,call,root,receipt,expect,restart}){
 const imported=receipt.importedScenery,change=imported.sourcePropertyEdit,id=receipt.projectId;
 if(!change)return;
 const project=async()=>{const view=(await call('read_workspace_history',{projectId:id})).history;return view?.snapshots.find(value=>value.key===view.head.current)?.project??(await call('open_project',{id})).project;};
 const normalize=value=>value.replaceAll('\\','/').toLowerCase();
 const savedSource=(await call('open_project',{id:change.sourceProjectId})).project;
 expect(savedSource.tagEdits.find(edit=>edit.tagId===change.tagId&&edit.fieldKey==='bounding-radius')?.value).toBe(change.expected);
 const history=(await call('read_workspace_history',{projectId:change.sourceProjectId})).history;
 expect(history.head).toEqual(change.savedHistory.head);expect(history.revision).toBe(change.savedHistory.revision);
 await chooseTool(page,'Map library');await page.locator('.map-card[data-project-id="'+change.sourceProjectId+'"]').click();await chooseTool(page,'Tag editor');
 await page.getByRole('textbox',{name:'Search tags',exact:true}).fill(imported.tagPath);await page.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('scen');await page.locator('.tag-row:visible').click();
 await expect(page.getByRole('spinbutton',{name:'Bounding radius',exact:true})).toHaveValue(String(change.expected));
 await page.locator('.tag-detail:visible .tag-properties-pane').screenshot({path:path.join(root,'megaworld-source-tags-restarted.png')});change.fullProcessRestart=true;change.sourceUndoHeadPreserved=true;
 await page.getByRole('tab',{name:'Native Output',exact:true}).click();
 const output=page.getByRole('button',{name:'Save edited map copy…',exact:true,includeHidden:true});await revealPagedControl(output);await output.click();
 const smart=page.locator('.smart-edit:visible');await expect(smart).toHaveAttribute('open','');
 await smart.getByRole('combobox',{name:'Smart edit runtime',exact:true}).selectOption('chupathingyCe');
 await smart.getByRole('button',{name:'Review save plan',exact:true}).click();await expect(smart.locator('.smart-edit-plan>strong')).toHaveText('Direct map copy');
 await smart.getByRole('button',{name:'Save validated map copy',exact:true}).click();await expect(smart.locator('.smart-edit-result>strong')).toHaveText('Validated copy ready');
 const beforeIds=new Set((await call('bootstrap')).entries.map(project=>project.id));
 await smart.getByRole('button',{name:/Open edited copy in a new tab|Add edited copy to map library/}).click();
 let entry;await expect.poll(async()=>{entry=(await call('bootstrap')).entries.find(project=>!beforeIds.has(project.id));return !!entry;}).toBe(true);
 const copy=await call('open_project',{id:entry.id}),tag=copy.inspection.tags.find(value=>value.class==='scen'&&normalize(value.path)===normalize(imported.tagPath));
 expect(copy.project.id).not.toBe(change.sourceProjectId);expect(copy.project.source.sha256).not.toBe(imported.sourceSha256);expect(copy.project.tagEdits).toEqual([]);expect(tag.fields.find(field=>field.key==='bounding-radius').value).toBeCloseTo(change.expected,6);
 expect(copy.project.source.resourceDirectory).toEqual(savedSource.source.resourceDirectory);expect(copy.project.source.resourceSha256).toEqual(savedSource.source.resourceSha256);expect(copy.project.source.audioResources).toEqual(savedSource.source.audioResources);
 console.log('SOURCE_TAG_NATIVE',JSON.stringify({stage:'validated CE copy retains exact original resource pins',sourceSha256:copy.project.source.sha256}));
 const copyBuild=(await call('open_project',{id:change.sourceProjectId})).project.builds.findLast(build=>build.target==='ce-direct'&&build.status==='validated'&&build.sha256===copy.project.source.sha256);expect(copyBuild).toBeTruthy();
 const beforeBytes=await fs.readFile(savedSource.source.preservedPath),afterBytes=await fs.readFile(copy.project.source.preservedPath);expect(afterBytes.length).toBe(beforeBytes.length);expect(afterBytes.readUInt32LE(4)).toBe(609);
 const originalTag=(await call('open_project',{id:change.sourceProjectId})).inspection.tags.find(value=>value.id===change.tagId),offset=originalTag.fields.find(field=>field.key==='bounding-radius').offset,differences=[];
 for(let at=0;at<beforeBytes.length;at++)if(beforeBytes[at]!==afterBytes[at]){expect((at>=offset&&at<offset+4)||(at>=0x64&&at<0x68),'Unexpected independent CE copy byte at '+at).toBe(true);differences.push(at);}
 expect(differences.some(at=>at>=offset&&at<offset+4)).toBe(true);expect(afterBytes.readFloatLE(offset)).toBeCloseTo(change.expected,6);
 const proof=JSON.parse(await fs.readFile(path.join(root,'library/jobs',copyBuild.id,'smart-edit-receipt.json'),'utf8'));expect(proof.cacheVersion).toBe(609);expect(proof.compilerRan).toBe(false);expect(proof.extractedTags).toBe(false);expect(proof.allOtherBytesPreserved).toBe(true);expect(proof.cells).toHaveLength(1);expect(proof.cells[0].offset).toBe(offset);
 imported.nativeCopyByteAudit={independentWholeFileComparison:true,sourceSha256:imported.sourceSha256,outputSha256:copy.project.source.sha256,sourceAndOutputBytes:beforeBytes.length,cacheVersion:609,fieldOffset:offset,changedOffsets:differences,nativeChecks:proof.nativeChecks,buildId:copyBuild.id};
 const priorPlacements=structuredClone(imported.placements),originalBinding=structuredClone(imported.binding);
 // A normal restart does not opt into restoring every previous tab. Return via
 // the actual saved-project picker, which also works when tabs are condensed.
 const title=(await project()).title;await page.getByLabel('File menu',{exact:true}).click();
 const browse=page.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Open saved project…',exact:true,includeHidden:true});await revealPagedControl(browse);await browse.click();
 const work=page.getByRole('dialog',{name:'Open work',exact:true});await work.getByLabel('Search open work',{exact:true}).fill(title);
 await work.getByRole('button',{name:'Open saved project '+title,exact:true}).click();await chooseTool(page,'Level editor');
 await expect(page.locator('.map-tab[data-map-tab-id="'+id+'"] [role="tab"]')).toHaveAttribute('aria-selected','true');
 const save=async()=>{await page.getByLabel('File menu',{exact:true}).click();await page.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Save',exact:true}).click();await expect.poll(async()=>(await call('read_workspace_history',{projectId:id})).history.head.dirty).toBe(false);};
 for(let index=0;index<priorPlacements.length;index++){
  const prior=priorPlacements[index],current=await project(),rowIndex=current.scene.filter(object=>object.name===prior.name).findIndex(object=>object.id===prior.id);
  expect(rowIndex).toBeGreaterThanOrEqual(0);await openDrawer(page,'Objects');const objects=page.getByRole('region',{name:'Objects panel',exact:true});
  await objects.getByRole('textbox',{name:'Search scene objects',exact:true}).fill(prior.name);
  const row=objects.getByRole('button',{name:prior.name,exact:true,includeHidden:true}).nth(rowIndex);await revealPagedControl(row);await row.click();await expect(page.locator('.viewport-object-actions strong')).toHaveText(prior.name);if(await objects.isVisible())await objects.getByRole('button',{name:'Close Objects',exact:true}).click();
  const tags=page.getByRole('tabpanel',{name:'Shared tag',exact:true});if(await tags.isVisible())await page.getByRole('button',{name:'Close Inspector',exact:true}).click();
  await openDrawer(page,'Asset library');const library=page.getByRole('region',{name:'Asset library panel',exact:true});
  await library.getByRole('combobox',{name:'Asset library map',exact:true}).selectOption(copy.project.id);await library.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption('scen');await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill(tag.path);
  const replace=library.getByRole('button',{name:'Replace selected with '+tag.path.replaceAll('\\','/').split('/').at(-1),exact:true,includeHidden:true});await revealPagedControl(replace);await expect(replace).toBeEnabled();await replace.click();
  await expect.poll(async()=>(await project()).scene.find(object=>object.id===prior.id).sourceModel.projectId,{timeout:180000}).toBe(copy.project.id);
  await library.getByRole('button',{name:'Close Asset library',exact:true}).click();await page.locator('.runtime-dock-heading .runtime-dock-save').click();
  await page.keyboard.press('Control+z');await expect.poll(async()=>(await project()).scene.find(object=>object.id===prior.id).sourceModel.projectId).toBe(prior.sourceModel.projectId);
  await page.keyboard.press('Control+y');await expect.poll(async()=>(await project()).scene.find(object=>object.id===prior.id).sourceModel.projectId).toBe(copy.project.id);await save();
  const result=(await project()).scene.find(object=>object.id===prior.id);for(const field of ['id','position','rotation','scale','visible'])expect(result[field]).toEqual(prior[field]);
  console.log('SOURCE_TAG_NATIVE',JSON.stringify({stage:'replacement saved after one-action Undo/Redo',index,sourceProjectId:result.sourceModel.projectId}));
  if(index+1<priorPlacements.length){const still=await call('compatibility',{id});expect(still.ready,'The remaining old placement is still a stale import').toBe(false);}
 }
 const updated=await project(),currentBinding=updated.nativeAssetImports.find(binding=>binding.sourceProjectId===copy.project.id&&binding.tagId===tag.id);
 expect(currentBinding).toBeTruthy();expect(currentBinding.sourceSha256).toBe(copy.project.source.sha256);expect(updated.scene).toHaveLength(imported.originalCount+priorPlacements.length);
 expect(updated.nativeAssetImports).toContainEqual(originalBinding);expect(updated.nativeAssetImports).toHaveLength(2);
 const compatibility=await call('compatibility',{id});expect(compatibility.ready,compatibility.blockers.join('\n')).toBe(true);
 imported.originalImport={sourceProjectId:imported.sourceProjectId,sourceSha256:imported.sourceSha256,binding:originalBinding};
 imported.sourceProjectId=copy.project.id;imported.sourceSha256=copy.project.source.sha256;imported.binding=currentBinding;imported.bindings=updated.nativeAssetImports;imported.placements=updated.scene.filter(object=>object.sourceModel);
 imported.sourcePropertyNativeCopy={sourceProjectId:copy.project.id,sourceSha256:copy.project.source.sha256,tagId:tag.id,value:tag.fields.find(field=>field.key==='bounding-radius').value};
 imported.explicitReimport={bothPlacementsUpdated:true,oneActionUndoRedo:true,originalIdsAndTransformsPreserved:true,oldUnusedReceiptRetained:true,ready:true};
 await openDrawer(page,'Inspector');const inspected=page.getByRole('region',{name:'Inspector panel',exact:true});await inspected.screenshot({path:path.join(root,'megaworld-source-tags-updated-import.png')});await inspected.getByRole('button',{name:'Close Inspector',exact:true}).click();
 const targetHistory=(await call('read_workspace_history',{projectId:id})).history;
 page=await restart();
 const reopened=await call('open_project',{id}),after=(await call('read_workspace_history',{projectId:id})).history;
 expect(reopened.project.scene).toEqual(updated.scene);expect(reopened.project.nativeAssetImports).toEqual(updated.nativeAssetImports);expect(after.head).toEqual(targetHistory.head);expect(after.revision).toBe(targetHistory.revision);
 const original=(await call('open_project',{id:change.sourceProjectId})).project;expect(original.tagEdits).toEqual(savedSource.tagEdits);
 expect((await call('read_workspace_history',{projectId:change.sourceProjectId})).history.head).toEqual(change.savedHistory.head);
 imported.explicitReimport.fullProcessRestart=true;
}

// Installed CE609 joined preview, with Construction closed. Use the same
// Three.js projection as the placement helpers (three.js authors, CONTRIBUTORS.md).
export async function verifyJoinedMaterialOwners({page,world,call,expect,paint=false}){
 const {shaderDebugColor}=await import('../src/renderView.ts');
 const {BufferGeometry,DoubleSide,Float32BufferAttribute,Mesh,MeshBasicMaterial,Raycaster,Vector2}=await import('three');
 const shaderId=3939436889,plan=world.bspAssembly;
 const base={projectId:world.id,sha256:'69d539409004bde866e3fb510d43fa9e155fb8dd0525fe6e2ffe1efe3664e0ea',path:'levels/test/timberland/shaders/timberland_ground'};
 const donor={projectId:plan.donorProjectId,sha256:'ac8580a914f96249fa10fd95ee10065a4513fd6147f1d1e2d768adae59407b4a',path:'levels/test/sidewinder/shaders/sidewinder ice'};
 expect(base.projectId).not.toBe(donor.projectId);
 const {viewport}=await call('preview_bsp_assembly',{projectId:world.id,includeGeometry:true,draft:plan});
 expect(viewport).toMatchObject({projectId:world.id,sourceSha256:base.sha256,donorSha256:donor.sha256});
 const joined=page.getByTestId('assembly-source-status');
 const triangles=viewport.surfaces.reduce((n,s)=>n+s.mesh.indices.length/3,0);
 await expect(joined).toHaveAttribute('data-joined-triangles',String(triangles),{timeout:45000});
 await expect(joined).toHaveAttribute('data-source-sha',donor.sha256);
 expect(await joined.getAttribute('data-preview-id')).not.toBe(donor.projectId);
 const canvas=page.getByTestId('viewport').locator('canvas:visible');
 const mode=page.getByRole('combobox',{name:'Viewport display mode',exact:true});
 const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
 const normalize=path=>path.replaceAll('\\','/').toLowerCase();
 await openDrawer(page,'Inspector');
 await mode.selectOption('materials');
 await page.getByRole('button',{name:'Frame both regions (F)',exact:true}).click();
 await expect(canvas).toHaveAttribute('data-gs-camera-pose',/target/);
 const material=new MeshBasicMaterial({side:DoubleSide});
 const meshes=viewport.surfaces.map(({mesh})=>new Mesh(new BufferGeometry()
   .setAttribute('position',new Float32BufferAttribute(mesh.positions,3)).setIndex(mesh.indices),material));
 async function hit(source,id=shaderId){
  const {mesh}=viewport.surfaces.find(s=>s.source===source);
  const color=shaderDebugColor(id).slice(1).match(/../g).map(hex=>parseInt(hex,16));
  // Reproject after opening the Inspector, since the dock can resize the canvas.
  await page.waitForTimeout(500);
  const box=await canvas.boundingBox(),pose=JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));
  expect(pose.type).toBe('PerspectiveCamera');
  const camera=new PerspectiveCamera(pose.fov,box.width/box.height,.03,20000);
  camera.position.fromArray(pose.position);camera.quaternion.fromArray(pose.quaternion);
  camera.zoom=pose.zoom;camera.updateMatrixWorld(true);camera.updateProjectionMatrix();
  const points=[];
  for(const r of mesh.materialRanges.filter(r=>r.shaderTagId===id)){
   for(let i=r.indexStart;i<r.indexStart+r.indexCount;i+=3){
    const [a,b,c]=[0,1,2].map(j=>new Vector3().fromArray(mesh.positions,3*mesh.indices[i+j]).project(camera));
    const center=a.clone().add(b).add(c).divideScalar(3);
    if(Math.abs(center.x)>.94||Math.abs(center.y)>.85||Math.abs(center.z)>=1)continue;
    const area=Math.abs((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y));
    const span=Math.max(a.distanceTo(b),b.distanceTo(c),c.distanceTo(a));
    if(area>0)points.push({x:Math.floor((center.x+1)*box.width/2),y:Math.floor((1-center.y)*box.height/2),triangle:i/3,margin:area/span});
   }
  }
  // Prefer broad interiors and discard candidates hidden behind scenery or panels.
  const png=(await canvas.screenshot({scale:'css'})).toString('base64');
  const visible=await canvas.evaluate(async(canvas,{png,color,points})=>{
   const image=await createImageBitmap(new Blob([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],{type:'image/png'}));
   const ctx=new OffscreenCanvas(image.width,image.height).getContext('2d',{willReadFrequently:true});
   ctx.drawImage(image,0,0);image.close();
   const rect=canvas.getBoundingClientRect();
   return points.filter(({x,y})=>ctx.getImageData(x-1,y-1,3,3).data.every((v,i)=>i%4===3||Math.abs(v-color[i%4])<=5)
     && document.elementFromPoint(rect.left+x,rect.top+y)===canvas);
  },{png,color,points:points.sort((a,b)=>b.margin-a.margin)});
  // A palette swatch can repeat. Require the clicked ray's nearest BSP face
  // to belong to the intended source and match the projected triangle.
  const ray=new Raycaster(),target=meshes[viewport.surfaces.findIndex(s=>s.source===source)];
  const p=visible.slice(0,32).find(({x,y,triangle})=>{
   ray.setFromCamera(new Vector2(2*x/box.width-1,1-2*y/box.height),camera);
   const first=ray.intersectObjects(meshes,false)[0];
   return first?.object===target&&first.faceIndex===triangle;
  });
  if(!p && paint)return null;
  expect(p,'No visible interior for '+[base,donor][source].path).toBeTruthy();
  console.log('Clicking unobstructed shader',id,'region',source,p);
  await canvas.click({position:{x:p.x,y:p.y},timeout:5000});
  return p;
 }
 try{
  if(paint){
    // Choose a different floor from the imported region. No hand-written
    // recipe edits or same-material preview can satisfy this check.
    const before=plan.terrainSeam.donorShaderPath;
    const {inspection}=await call('open_project',{id:donor.projectId});
    expect(inspection.sha256).toBe(donor.sha256);
    const tags=new Map(inspection.tags.map(tag=>[tag.id,tag]));
    const scores=new Map(),mesh=viewport.surfaces.find(row=>row.source===1).mesh;
    for(const range of mesh.materialRanges){
      const t=tags.get(range.shaderTagId);
      if(t?.class!=='senv'||t.path===before||t.shaderPreview?.alphaTest||t.shaderPreview?.alphaBlended||/clip/i.test(t.path))continue;
      for(let i=range.indexStart;i<range.indexStart+range.indexCount;i+=3){
        const [a,b,c]=[0,1,2].map(j=>new Vector3().fromArray(mesh.positions,3*mesh.indices[i+j]));
        const n=b.sub(a).cross(c.sub(a));
        if(Math.abs(n.z)>.55*n.length())scores.set(t,(scores.get(t)??0)+Math.abs(n.z));
      }
    }
    const candidates=[...scores].sort((a,b)=>b[1]-a[1]).map(([t])=>t);
    console.log('Existing and alternative floor materials',before,candidates.slice(0,6).map(t=>t.path));
    for(const tag of candidates.slice(0,8)){
      const point=await hit(1,tag.id);if(!point)continue;
      const source=page.getByTestId('assembly-material-source');
      await expect(source).toHaveAttribute('data-shader-id',String(tag.id));
      await expect(source).toHaveAttribute('data-source-project',donor.projectId);
      const button=inspector.locator('.assembly-paint');
      await expect(button).toHaveAttribute('title',tag.path);
      await expect(button).toBeEnabled();
      await button.click();
      const apply=await nativeConnectionControl(page,'button','Apply connection');
      const error=page.locator('.bsp-assembly .bsp-error:visible');
      await expect.poll(async()=>await error.count()||await apply.isEnabled(),{timeout:45000}).toBeTruthy();
      if(await error.count())throw Error('Crossing preview refused: '+await error.innerText());
      await apply.click();
      const save=async()=>{
        const history=async()=>(await call('read_workspace_history',{projectId:world.id})).history.head.dirty;
        await expect.poll(history).toBe(true);
        await page.keyboard.press('Control+s');
        await expect.poll(history).toBe(false);
        return (await call('open_project',{id:world.id})).project.bspAssembly;
      };
      const changed=await save();
      expect(changed).toEqual({...plan,terrainSeam:{...plan.terrainSeam,donorShaderPath:tag.path}});
      await page.keyboard.press('Control+z');expect(await save()).toEqual(plan);
      await page.keyboard.press('Control+y');expect(await save()).toEqual(changed);
      return {before,after:tag.path,projectId:donor.projectId,shaderId:tag.id,hit:point,undoRedo:true};
    }
    throw Error('No different floor was visible in the imported region');
  }
  base.hit=await hit(0);
  const tag=inspector.locator('.viewport-tags[data-tag-id]');
  await expect(inspector.getByRole('tab',{name:'Shared tag',exact:true})).toHaveAttribute('aria-selected','true');
  await expect(tag).toHaveAttribute('data-history-project',base.projectId);
  await expect(tag).toHaveAttribute('data-tag-id',String(shaderId));
  expect(normalize(await tag.locator('.viewport-tag-heading strong').getAttribute('title'))).toBe(base.path);
  donor.hit=await hit(1);
  const preview=page.getByTestId('assembly-material-source');
  await expect(preview).toBeVisible();
  await expect(preview).toHaveAttribute('data-source-project',donor.projectId);
  await expect(preview).toHaveAttribute('data-source-sha',donor.sha256);
  await expect(preview).toHaveAttribute('data-shader-id',String(shaderId));
  expect(normalize(await preview.getAttribute('data-shader-path'))).toBe(donor.path);
  await expect(joined).toHaveAttribute('data-ready','true',{timeout:60000});
  const shaders=Number(await joined.getAttribute('data-shaders')),lightmaps=Number(await joined.getAttribute('data-lightmaps'));
  expect(shaders).toBeGreaterThan(0);
  expect(lightmaps).toBeGreaterThan(0);
  return {shaderId,base,donor,triangles,shaders,lightmaps};
 }finally{
  meshes.forEach(m=>m.geometry.dispose());
  material.dispose();
  await page.getByRole('button',{name:'Back to Textured',exact:true}).click();
  await expect(mode).toHaveValue('render');
 }
}

// The landing repair is one destination edit, regardless of the number of starts.
async function correctLandingSpawns({page,call,world,plan,expect}){
 const edited=[];
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const preview=async()=>{
  await openDrawer(page,'Construction');
  const assembly=panel.locator('.bsp-assembly');
  if(await assembly.getAttribute('open')===null)await assembly.locator(':scope > summary').click();
  const action=await nativeConnectionControl(page,'button','Preview joined seam & clearance');
  await action.click();
  await expect(action).toBeEnabled({timeout:60000});
  await expect(assembly).toContainText('Road preview checked from side to side',{timeout:45000});
  return assembly;
 };
 const {terrainStartIssues:issues=[]}=await call('preview_bsp_assembly',{projectId:world.id,includeGeometry:true,draft:plan});
 console.log('Landing review',issues);
 expect(issues.length).toBeGreaterThan(0);
 const expectedScene=structuredClone(world.scene);
 for(const issue of issues){
  const id='spawn-'+issue.index;
  const source=world.scene.find(p=>p.id===id);
  expect(issue.imported).toBe(false);
  expect(source.kind).toBe('Player spawn');
  expect(edited.some(s=>s.id===id)).toBe(false);
  issue.position.forEach((x,i)=>expect(source.position[i]).toBeCloseTo(x,4));
  const rise=issue.floorHeight-source.position[2];
  expect(rise).toBeGreaterThanOrEqual(.05);
  expect(rise).toBeLessThanOrEqual(.7);
  const height=(Math.ceil(issue.floorHeight*100)+2)/100;
  expect(Math.abs(height)).toBeLessThanOrEqual(2048);
  const expected=[source.position[0],source.position[1],height];
  expectedScene.find(p=>p.id===id).position=[...expected];
  edited.push({id,index:issue.index,expected,before:source.position[2],floor:issue.floorHeight});
 }
 const label=edited.length===1?'Lift spawn onto landing':'Lift spawns onto landing';
 const covered=async()=>{
  const assembly=await preview();
  for(const start of edited)await expect(assembly.getByRole('listitem').filter({hasText:'Destination spawn '+(start.index+1)+' '})).toHaveCount(1);
  return nativeConnectionControl(page,'button',label);
 };
 const check=async scene=>{
  const {project}=await call('open_project',{id:world.id});
  expect(project.bspAssembly).toEqual(plan);
  // Native scene coordinates round-trip through f32. Allow only the lifted Z to round.
  if(scene===expectedScene)for(const {id,expected} of edited){
   const start=project.scene.find(p=>p.id===id);
   expect(start.position[2]).toBeCloseTo(expected[2],4);
   expectedScene.find(p=>p.id===id).position[2]=start.position[2];
  }
  expect(project.scene).toEqual(scene);
 };
 const dirty=async()=>(await call('read_workspace_history',{projectId:world.id})).history.head.dirty;
 const save=async scene=>{
  await expect.poll(dirty).toBe(true);
  await page.keyboard.press('Control+s');await expect.poll(dirty).toBe(false);
  await check(scene);
 };
 const focusWorkspace=async()=>{
  await panel.getByRole('button',{name:'Close Construction',exact:true}).click();
  await page.locator('.runtime-dock-heading .runtime-dock-save').click();
 };
 await expect.poll(dirty).toBe(false);
 await (await covered()).click();
 await expect(panel.getByRole('button',{name:label,exact:true})).toHaveCount(0);
 await focusWorkspace();await save(expectedScene);
 await page.keyboard.press('Control+z');await save(world.scene);
 await expect(await covered()).toBeEnabled();
 await focusWorkspace();await page.keyboard.press('Control+y');await save(expectedScene);
 await page.reload();
 await page.getByRole('button',{name:'Close new map',exact:true}).click();
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:world.title,exact:true})}).click();
 await chooseTool(page,'Level editor');
 await expect(page.getByTestId('assembly-source-status')).toHaveAttribute('data-joined-triangles',/^[1-9]\d*$/,{timeout:45000});
 await check(expectedScene);
 const checked=await preview();
 await expect(checked.getByText(/The landing covers/)).toHaveCount(0);
 await expect(checked.getByRole('button',{name:'Select spawn',exact:true})).toHaveCount(0);
 await expect(checked.getByRole('button',{name:/^Lift spawns? onto landing$/})).toHaveCount(0);
 await focusWorkspace();
 console.log('Landing starts saved and checked',edited);
 return edited;
}

// Verify the native result, including the generated road faces. Finding the
// stock texture elsewhere on the same map is insufficient.
export async function verifyPaintedCrossing({page,call,world,root,receipt,paint,run,invader,expect}){
 const project=async()=>(await call('open_project',{id:world.id})).project;
 const plan=(await project()).bspAssembly;
 expect(plan.terrainSeam.donorShaderPath).toBe(paint.after);
 expect(plan.terrainSeam.baseShaderPath).toBe(receipt.plan.terrainSeam.baseShaderPath);
 expect(receipt.reviewedCeRecovery.sourceTagsUnchanged).toBe(true);
 console.log('Saved material',paint.after);
 const starts=await correctLandingSpawns({page,call,world,plan,expect});
 const old=new Set((await project()).builds.map(b=>b.id));
 await chooseTool(page,'Build & playtest');
 const build=page.getByRole('button',{name:'Build for Chupathingy',exact:true});
 try{await expect(build).toBeEnabled({timeout:30000});}
 catch(e){console.log('CE terrain setup', (await page.locator('body').innerText()).slice(0,1400));throw e;}
 await build.click();
 let result;
 await expect.poll(async()=>{
  result=(await project()).builds.findLast(b=>!old.has(b.id));
  if(['cancelled','failed'].includes(result?.status))throw Error(result.message);
  const log=(await call('bootstrap')).logs.findLast(row=>row.projectId===world.id);
  if(log?.phase==='failed')throw Error(log.message);
  return result?.status;
 },{timeout:480000,intervals:[2500,5000]}).toBe('validated');
 const {inspection}=await call('open_built_map',{projectId:world.id,buildId:result.id});
 expect(inspection.header.version).toBe(609);
 expect(inspection.mesh.parts).toHaveLength(1);
 const cache=result.output,sha256=crypto.createHash('sha256').update(await fs.readFile(cache)).digest('hex');
 expect(sha256).toBe(result.sha256);
 expect(inspection.sha256).toBe(sha256);
 const proof=JSON.parse(await fs.readFile(path.join(path.dirname(cache),'..','megaworld-receipt.json'),'utf8'));
 expect(proof.originalHashesVerified).toBe(true);
 expect(proof.routes.cacheSha256).toBe(sha256);
 expect(proof.routes.walkSamples).toHaveLength(1);
 const walkSamples=proof.routes.walkSamples[0];
 expect(walkSamples).toBeGreaterThan(0);
 expect(proof.routes.collisionTriangles).toBeGreaterThan(0);
 const tags=path.join(root,'independent-native-tags');
 const tool=async(name,args)=>{
  const {stdout,stderr}=await run(path.join(invader,'invader-'+name+'.exe'),args,{windowsHide:true,timeout:90000,maxBuffer:8*1024**2});
  expect(stdout+'\n'+stderr).not.toMatch(/Failed to extract|ERROR:/i);
  return stdout.trim();
 };
 const read=(dir,tag,field)=>tool('edit',['-t',dir,'-G',field,tag]);
 const normalize=s=>s.trim().replaceAll('\\','/').toLowerCase();
 expect(await tool('info',['-T','crc32_mismatched',cache])).toBe('0');
 const bsp=inspection.tags.find(t=>t.class==='sbsp').path+'.scenario_structure_bsp';
 await tool('extract',['-s',bsp,'-t',tags,cache]);
 const scenario=inspection.tags.find(t=>t.class==='scnr').path+'.scenario';
 await tool('extract',['-s',scenario,'-t',tags,cache]);
 for(const start of starts){
  const actual=inspection.objects.find(o=>o.id===start.id);
  expect(actual?.kind).toBe('Player spawn');
  const values=(await read(tags,scenario,'player_starting_locations['+start.index+'].position')).split(',').map(Number);
  expect(values).toHaveLength(3);
  start.expected.forEach((v,i)=>{
   expect(actual.position[i]).toBeCloseTo(v,3);
   expect(values[i]).toBeCloseTo(v,3);
  });
 }
 const assembly=JSON.parse(await fs.readFile(path.join(path.dirname(cache),'..','bsp-assembly.json'),'utf8'));
 expect(assembly.baseSourceSha256).toBe(world.source.sha256);
 expect(assembly.donorSourceSha256).toBe(plan.donorSource.sha256);
 console.log('Compiled crossing',JSON.stringify({sha256,starts,walkSamples,collisionTriangles:proof.routes.collisionTriangles,buildMs:proof.durationMs}));
 const slots=(await read(tags,bsp,'collision_materials[*].shader')).split(/\r?\n/).map(normalize);
 const surfaces=(await read(tags,bsp,'collision_bsp[0].surfaces[*].material')).split(/\r?\n/).map(Number);
 const materials=[];
 for(const [side,source] of [plan.terrainSeam.baseShaderPath,plan.terrainSeam.donorShaderPath].entries()){
  const namespace='gsbsp_'+result.id.slice(0,8)+'_'+side;
  const alias=namespace+'/materials/',name='gster'+side+world.source.sha256.slice(0,8)+'x';
  const visible=inspection.tags.find(t=>t.class==='senv'&&normalize(t.path)===alias+name);
  expect(visible,'Missing crossing shader '+alias+name).toBeTruthy();
  const faces=inspection.renderMesh.materialRanges.filter(r=>r.shaderTagId===visible.id)
    .reduce((count,r)=>count+r.indexCount/3,0);
  expect(faces).toBeGreaterThan(0);
  // condition_collision_layer reuses the first slot with an identical
  // region, path, class and flags. Its name may come from the original map.
  const generated=assembly.materials.find(m=>m.name===name&&!m.collisionOnly&&m.source===side);
  expect(generated?.shaderClass).toBe('senv');
  expect(normalize(generated.shaderPath)).toBe(normalize(source));
  const equivalent=m=>m.source===side&&m.shaderClass===generated.shaderClass&&
    m.shaderPath===generated.shaderPath&&m.flags===generated.flags;
  const canonical=assembly.materials.find(equivalent);
  const collisionName=(canonical.collisionOnly?'':'p')+canonical.name;
  const physical=assembly.materials.find(m=>m.collisionOnly&&m.name===collisionName&&equivalent(m));
  expect(physical,'Missing canonical collision material '+collisionName).toBeTruthy();
  const slot=slots.indexOf(alias+physical.name+'.shader_environment');
  if(slot<0)console.log('Expected collision',alias+physical.name,'available',slots.filter(s=>s.startsWith(alias)).slice(0,6));
  expect(slot,'Missing native collision material '+collisionName).toBeGreaterThanOrEqual(0);
  const collision=surfaces.filter(i=>i===slot).length;
  expect(collision).toBeGreaterThan(0);
  const input=side===0?receipt.reviewedCeRecovery.tagsDirectory:path.join(root,'assembly-donor-tags');
  const bitmap=normalize(await read(input,source+'.shader_environment','base_map'));
  expect(bitmap).toMatch(/\.bitmap$/);
  // Base tags may keep their original paths. Donor tags must be isolated.
  const expected=side===0?[bitmap,namespace+'/'+bitmap]:[namespace+'/'+bitmap];
  for(const shader of [visible.path+'.shader_environment',slots[slot]]){
   await tool('extract',['-s',shader,'-t',tags,cache]);
   expect(expected).toContain(normalize(await read(tags,shader,'base_map')));
  }
  materials.push({source,bitmap,faces,collision,renderTag:visible.path,collisionTag:slots[slot]});
  console.log('Verified crossing side',materials.at(-1));
 }
 expect((await project()).bspAssembly).toEqual(plan);
 return {sha256,materials,starts,walkSamples,routePoints:plan.tunnelPoints,collisionTriangles:proof.routes.collisionTriangles,
   visibility:proof.visibility,buildMs:proof.durationMs,gameplayVerified:false};
}

export async function nativeConnectionControl(page,role,name){
 const panel=page.getByRole('region',{name:'Construction panel',exact:true});
 const node=panel.getByRole(role,{name,exact:true,includeHidden:true});await revealPagedControl(node);return node;
}

export async function nativeMegaWorldCreation({page,call,receipt,expect,baseFile,donorFile,root,run,invader}){
 if(process.env.SPARK_QA_MEGAWORLD_ONLY==='1'){
  const boot=await call('bootstrap');await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,hekDirectory:process.env.SPARK_LOGIC_KIT,hekTagsDirectory:process.env.SPARK_LOGIC_TAGS,hekFlavor:'h1aEk'}});
  const gameRoot=path.join(process.env.SPARK_QA_RUNTIME_ROOT,'Halo Custom Edition');await call('register_runtime',{registration:{id:crypto.randomUUID(),runtimeId:'haloCustomEdition',root:gameRoot,executable:path.join(gameRoot,'haloce.exe'),dataRoot:gameRoot,version:null,networkVersion:null}});
 }

 const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
 const originals=await Promise.all([baseFile,donorFile].map(async file=>({file,sha256:await hash(file)})));
 const boot=await call('bootstrap'),before=[];for(const entry of boot.entries.filter(row=>originals.some(input=>input.sha256===row.sha256)))before.push({id:entry.id,project:JSON.stringify((await call('open_project',{id:entry.id})).project)});
 await page.getByLabel('File menu',{exact:true}).click();await page.getByRole('menuitem',{name:'New',exact:true}).click();await page.getByRole('menuitem',{name:'MegaWorld',exact:true}).click();
 // Desktop File > New opens an independent creation window.
 const origin=page, windows=()=>origin.context().browser().contexts().flatMap(c=>c.pages());
 const created=()=>windows().find(p=>p.url().includes('tauri.localhost') && new URL(p.url()).searchParams.get('create')==='megaworld');
 await expect.poll(()=>!!created()).toBe(true);
 page=created();
 const dialog=page.getByRole('dialog',{name:'New MegaWorld',exact:true}),sources=[];
 const inventory=await call('discover_asset_sources');
 for(const [index,file]of [baseFile,donorFile].entries()){
  const stem=path.basename(file).replace(/\.map$/i,'').toLowerCase();
  const candidate=inventory.maps.find(row=>row.name.toLowerCase().replace(/\.map$/i,'')===stem&&row.cacheVersion===609);
  if(!candidate)throw Error('Selected source is not in the connected runtime inventory: '+path.basename(file));
  await dialog.getByLabel('Discovered asset source',{exact:true}).selectOption(candidate.id);await dialog.getByRole('button',{name:'Add source map',exact:true}).click();
  const select=dialog.getByLabel(index===0?'First region':'Second region',{exact:true});
  let id;await expect.poll(async()=>{id=await select.locator('option').evaluateAll((rows,stem)=>rows.find(row=>row.textContent.toLowerCase().includes(stem))?.value,stem);return !!id;}).toBe(true);await select.selectOption(id);
  const source=await call('open_project',{id});expect(source.project.source.sha256).toBe(originals[index].sha256);sources.push(source);
 }

 if(process.env.SPARK_QA_MEGAWORLD_COMPILE==='1'){
  const tag=sources[1].inspection.tags.find(tag=>tag.class==='sbsp');if(!tag)throw Error('The donor has no native BSP tag');
  const folder=path.join(root,'assembly-donor-tags'),tool=path.join(invader,'invader-extract.exe');
  const extracted=await run(tool,['-m',path.dirname(donorFile),'-s',tag.path+'.scenario_structure_bsp','-r','-t',folder,donorFile],{windowsHide:true,timeout:180000,maxBuffer:8*1024**2});
  expect(extracted.stdout+'\n'+extracted.stderr).not.toMatch(/Failed to extract|ERROR:/i);
  const files=[];const walk=async parent=>{for(const entry of await fs.readdir(parent,{withFileTypes:true})){const file=path.join(parent,entry.name),info=await fs.lstat(file);if(info.isSymbolicLink())throw Error('Linked extracted dependency refused');if(info.isDirectory())await walk(file);else if(info.isFile())files.push({path:path.relative(folder,file),bytes:info.size});else throw Error('Unsupported extracted dependency type');}};await walk(folder);
  const bytes=files.reduce((n,row)=>n+row.bytes,0);if(!files.length||files.length>4096||bytes>256*1024**2)throw Error('Selected donor extraction exceeded the bounded dependency-only fixture');
  const boot=await call('bootstrap');await call('save_settings',{settings:{...boot.settings,hekTagsDirectory:folder}});
  receipt.donorPreparation={tag:tag.path,files:files.length,bytes,toolSha256:await hash(tool),recursiveNativeExtraction:true,entireSdkCopied:false};
 }
 if(process.env.SPARK_LIFECYCLE_JOINED_MATERIALS==='1')await dialog.getByLabel('Starting crossing',{exact:true}).selectOption('terrain');
 await dialog.getByLabel('MegaWorld name',{exact:true}).fill('Timberland–Sidewinder authored connection');
 await dialog.getByRole('button',{name:'Create MegaWorld',exact:true}).click();await expect(dialog).toBeHidden({timeout:180000});
 const entry=(await call('bootstrap')).entries.find(row=>row.title==='Timberland–Sidewinder authored connection');if(!entry)throw Error('New world was not admitted');
 let world=(await call('open_project',{id:entry.id})).project;
 if(process.env.SPARK_QA_MEGAWORLD_COMPILE==='1'){const boot=await call('bootstrap');await call('save_settings',{settings:{...boot.settings,hekTagsDirectory:process.env.SPARK_LOGIC_TAGS,invaderDirectory:invader}});}
 if(process.env.SPARK_QA_MEGAWORLD_TARGET==='chupathingyCe'){
  const scenario=sources[0].inspection.tags.find(tag=>tag.class==='scnr');if(!scenario)throw Error('The CE base has no native scenario');
  // Reuse Source Guardian's complete, source-pinned scenario recovery and its
  // native short-path lease; no second extraction or ignored per-tag failures.
  const recovered=await call('extract_selected_tag_tree',{projectId:sources[0].project.id,tagId:scenario.id}),folder=recovered.tagRoot;
  expect(recovered.sourceSha256).toBe(originals[0].sha256);expect(recovered.sourceVersion).toBe(609);
  let files=0,bytes=0;const inventory=async dir=>{for(const item of await fs.readdir(dir,{withFileTypes:true})){const file=path.join(dir,item.name),info=await fs.lstat(file);if(info.isSymbolicLink())throw Error('CE source contains a link');if(info.isDirectory())await inventory(file);else if(info.isFile()){files++;bytes+=info.size;if(files>4096||bytes>512*1024**2)throw Error('CE source exceeds the reviewed selected-map budget');}}};await inventory(folder);
  await openDrawer(page,'Project setup');const panel=page.getByRole('region',{name:'Project setup panel',exact:true}),mapTools=panel.locator('.gs-map-tools'),targets=panel.locator('.gs-build-targets');
  if(await mapTools.getAttribute('open')===null){const summary=mapTools.locator(':scope > summary');await revealPagedControl(summary);await summary.click();}
  const summaries=targets.locator(':scope > summary');await revealPagedControl(summaries);if(await targets.getAttribute('open')===null)await summaries.click();
  const use=async(role,name)=>{const field=targets.getByRole(role,{name,exact:typeof name==='string',includeHidden:true});await revealPagedControl(field);return field;};
  await (await use('combobox','New engine target runtime')).selectOption('chupathingyCe');await (await use('button','Add runtime target')).click();
  await (await use('combobox','Authoring kit generation')).selectOption('h1aEk');
  for(const [name,value]of [[/Map Builder folder/,process.env.SPARK_LOGIC_KIT],[/Editable Halo Tags folder/,folder],[/Invader folder/,invader]]){const field=await use('textbox',name);await field.fill(value);await field.press('Tab');}
  await (await use('checkbox',/I selected a CE base tagset/)).check();await (await use('button','Use this target')).click();
  await page.getByLabel('File menu',{exact:true}).click();await page.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Save',exact:true}).click();
  await expect.poll(async()=>{const p=(await call('open_project',{id:world.id})).project;return p.buildTargets.find(t=>t.id===p.activeBuildTarget)?.runtimeId;}).toBe('chupathingyCe');
  const saveCe=async()=>{await page.getByLabel('File menu',{exact:true}).click();await page.getByRole('menu',{name:'File commands',exact:true}).getByRole('menuitem',{name:'Save',exact:true}).click();await expect.poll(async()=>(await call('read_workspace_history',{projectId:world.id})).history.head.dirty).toBe(false);};
  const {reviewNativeCeSource}=await import('./native-live-rebuild.mjs');
  receipt.reviewedCeRecovery=await reviewNativeCeSource({page,targets,use:async(_scope,role,name)=>use(role,name),current:async()=>(await call('open_project',{id:world.id})).project,save:saveCe,hash,expect,sourceRoot:folder});
  receipt.nativeBuildTarget={runtime:'chupathingyCe',format:'gbx-custom',cacheVersion:609,sourceTagFiles:files,sourceTagBytes:bytes,originalMapHash:originals[0].sha256,configuredThroughUi:true,gameLoaded:false};
  await page.screenshot({path:path.join(root,'megaworld-chupathingy-target.png')});await page.getByRole('button',{name:'Close Project setup',exact:true}).click();
  world=(await call('open_project',{id:world.id})).project;
 }


 expect(world.id).not.toBe(sources[0].project.id);expect(world.id).not.toBe(sources[1].project.id);expect(world.source.sha256).toBe(originals[0].sha256);expect(world.bspAssembly.donorSource.sha256).toBe(originals[1].sha256);
 for(const row of before)expect(JSON.stringify((await call('open_project',{id:row.id})).project)).toBe(row.project);
 if(process.env.SPARK_QA_MEGAWORLD_TERRAIN==='1'){
  await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
  const panel=page.getByRole('region',{name:'Construction panel',exact:true}).locator('.bsp-assembly');if(await panel.getAttribute('open')===null){const summary=panel.locator(':scope>summary');await revealPagedControl(summary);await summary.click();}
  await (await nativeConnectionControl(page,'button','Plan adjacent terrain')).click();
  await expect((await nativeConnectionControl(page,'spinbutton','Terrain shoulder width'))).toHaveValue('8',{timeout:180000});
  await (await nativeConnectionControl(page,'checkbox','Include donor scenery')).check();
  if(process.env.SPARK_QA_MEGAWORLD_THREE_ROUTES==='1'){await (await nativeConnectionControl(page,'button','Make three-route seam')).click();}
  if(process.env.SPARK_QA_MEGAWORLD_FLAT==='1'){await (await nativeConnectionControl(page,'button','Start with flat connector')).click();await expect(await nativeConnectionControl(page,'spinbutton','Terrain bank height')).toHaveValue('0');}
  await (await nativeConnectionControl(page,'button','Apply connection')).click();
  await page.keyboard.press('Control+s');await expect.poll(async()=>(await call('read_workspace_history',{projectId:world.id})).history.head.dirty).toBe(false);
  world=(await call('open_project',{id:world.id})).project;
  expect(world.bspAssembly.terrainSeam).toBeTruthy();if(process.env.SPARK_QA_MEGAWORLD_FLAT==='1')expect(world.bspAssembly.terrainSeam.bankHeight).toBe(0);expect(world.bspAssembly.tunnelPoints).toHaveLength(2);expect(world.bspAssembly.tunnelWidth).toBe(6);
  expect(Math.hypot(...world.bspAssembly.tunnelPoints[1].map((v,i)=>v-world.bspAssembly.tunnelPoints[0][i]))).toBeLessThan(40);
  receipt.terrainSeam={actualControls:true,proposal:world.bspAssembly,sourceProfiles:true,nativeCompilation:false,gameplayAccepted:false};
 }
 if(process.env.SPARK_QA_MEGAWORLD_ROUTES==='1'){
  await chooseTool(page,'Level editor');await openDrawer(page,'Construction');
  const assembly=page.locator('.bsp-assembly');if(await assembly.getAttribute('open')===null)await assembly.locator(':scope>summary').click();
  expect(world.bspAssembly.tunnelShaderPath).toMatch(/metal.*plate.*floor/i);
  await (await nativeConnectionControl(page,'checkbox','Open-sky road')).check();
  await (await nativeConnectionControl(page,'button','Add infantry tunnel')).click();await expect(page.getByLabel('Connection route',{exact:true})).toHaveValue('infantry');
  await (await nativeConnectionControl(page,'button','Apply connection')).click();
 }
 await page.keyboard.press('Control+s');await expect.poll(async()=>(await call('read_workspace_history',{projectId:world.id})).history?.head.dirty).toBe(false);
 world=(await call('open_project',{id:world.id})).project;
 if(process.env.SPARK_QA_MEGAWORLD_ROUTES==='1'){
  expect(world.bspAssembly.openRoad).toBe(true);expect(world.bspAssembly.tunnelWidth).toBe(4);expect(world.bspAssembly.infantryTunnel.points).toHaveLength(4);
  receipt.dualRoutes={actualControls:true,openSky:true,primaryWidth:world.bspAssembly.tunnelWidth,infantryWidth:world.bspAssembly.infantryTunnel.width,primaryMaterial:world.bspAssembly.tunnelShaderPath,infantryMaterial:world.bspAssembly.infantryTunnel.shaderPath,gameplayAccepted:false};
 }
 receipt.projectId=world.id;receipt.sourceHash=world.source.sha256;receipt.donorHash=world.bspAssembly.donorSource.sha256;receipt.plan=world.bspAssembly;receipt.sourceObjectCount=world.scene.length;receipt.fileNewActualGestures=true;receipt.nativeCompilation=false;receipt.gameplayAccepted=false;
 for(const input of originals)expect(await hash(input.file)).toBe(input.sha256);receipt.originals=originals;receipt.originalSourceProjectsUnchanged=true;
 if(process.env.SPARK_QA_ATLAS_LAYOUT==='1')await nativeAtlasLayout({page,call,receipt,expect,root});
 await page.reload();
 await page.getByRole('button',{name:'Close new map',exact:true}).click();
 await page.locator('.map-card').filter({has:page.getByRole('heading',{name:world.title,exact:true})}).click();await chooseTool(page,'Level editor');await openDrawer(page,'Construction');await expect(page.locator('.bsp-assembly')).toHaveAttribute('open','');receipt.sameProcessReopen=true;
 return page;
}

async function nativeAtlasLayout({page,call,receipt,expect,root}){
 const {originalMultiplayerMaps,overlappingRegions}=await import('../src/megaworldLayout.ts');
 const before=(await call('open_project',{id:receipt.projectId})).project,folder=path.join(process.env.SPARK_QA_RUNTIME_ROOT,'Halo Custom Edition','maps');
 const hashes=[];for(const name of originalMultiplayerMaps){const file=path.join(folder,name+'.map'),sha256=crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');hashes.push({name,sha256});}
 const atlas=page.locator('.megaworld-atlas');if(await atlas.getAttribute('open')===null)await atlas.locator(':scope>summary').click();
 const started=performance.now();await atlas.getByRole('button',{name:'Scan installed maps',exact:true}).click();
 const runtime=atlas.getByLabel('Atlas runtime',{exact:true});await expect.poll(async()=>await runtime.locator('option').count(),{timeout:180000}).toBeGreaterThan(1);
 const ce=await runtime.locator('option').evaluateAll(rows=>rows.find(row=>/Custom.?Edition/i.test(row.textContent))?.value);expect(ce,'Actual connected CE source label').toBeTruthy();await runtime.selectOption(ce);
 await atlas.getByRole('button',{name:'Add originals to layout',exact:true}).click();const layout=atlas.getByLabel('Saved region layout',{exact:true});
 await expect(layout.getByLabel('Planned Atlas region',{exact:true}).locator('option')).toHaveCount(19);const scanMs=Math.round(performance.now()-started);
 const x=layout.getByLabel('Atlas region X',{exact:true});await x.fill('125');await x.press('Tab');await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await call('open_project',{id:before.id})).project.megaworldLayout?.regions[0].translation[0]).toBe(125);
 await page.keyboard.press('Control+z');await page.keyboard.press('Control+s');await expect(x).toHaveValue('0');
 await expect.poll(async()=>(await call('open_project',{id:before.id})).project.megaworldLayout.regions[0].translation[0]).toBe(0);
 await page.keyboard.press('Control+y');await page.keyboard.press('Control+s');await expect(x).toHaveValue('125');
 const yaw=layout.getByLabel('Atlas region Yaw',{exact:true});await yaw.fill('37');await yaw.press('Tab');await layout.getByRole('button',{name:'Hex cluster draft',exact:true}).click();
 await expect(layout).toContainText('0 overlapping bounds');const xBox=await x.boundingBox(),yBox=await layout.getByLabel('Atlas region Y',{exact:true}).boundingBox();expect(Math.abs(xBox.y-yBox.y)).toBeLessThan(2);expect(yBox.x).toBeGreaterThan(xBox.x+xBox.width-2);await page.keyboard.press('Control+s');
 await expect.poll(async()=>(await call('read_workspace_history',{projectId:before.id})).history?.head.dirty).toBe(false);
 const saved=(await call('open_project',{id:before.id})).project;expect(saved.megaworldLayout.regions).toHaveLength(19);expect(overlappingRegions(saved.megaworldLayout.regions)).toEqual([]);
 for(const source of hashes){const region=saved.megaworldLayout.regions.find(r=>r.mapName===source.name);expect(region.cacheSha256).toBe(source.sha256);expect(region.regionId).toBe(source.sha256+':0');expect(crypto.createHash('sha256').update(await fs.readFile(path.join(folder,source.name+'.map'))).digest('hex')).toBe(source.sha256);}
 expect(saved.source).toEqual(before.source);expect(saved.bspAssembly).toEqual(before.bspAssembly);expect(saved.scene).toEqual(before.scene);
 receipt.atlasLayout={actualControls:true,originalRegions:19,sourceHashes:hashes,scanAndAdmissionMs:scanMs,hexClusterDraft:true,compactFieldsShareRow:true,expected:saved.megaworldLayout,undoRedoImmediateSave:true,sourceMapsUnchanged:true,nativeConnectionNotChanged:true,nativeCompilation:false,gameplayAccepted:false};
 await page.screenshot({path:path.join(root,'megaworld-atlas-layout.png')});
}

export async function nativeThreeMapAssetReuse({page,root,tags,invader,cache,call,record,expect,run,scratch,reopen}) {
  const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const tool=name=>path.join(invader,'invader-'+name+'.exe');
  const normalize=value=>value.replaceAll('\\','/').toLowerCase();
  const maps=path.dirname(cache);
  const specs=[
    {map:'timberland.map',kind:'scen',path:'levels/test/timberland/scenery/mp_boulder_granite_medium/mp_boulder_granite_medium',extension:'scenery',position:[102.3,-164.1,0.03]},
    {map:'sidewinder.map',kind:'vehi',path:'vehicles/ghost/ghost_mp',extension:'vehicle',position:[107.1,-163.3,0.15]},
    {map:'deathisland.map',kind:'weap',path:'weapons/pistol/pistol',extension:'weapon',position:[103.5,-162.2,0.12]},
  ];
  const originals=[cache,...specs.map(spec=>path.join(maps,spec.map)),...['bitmaps.map','sounds.map','loc.map'].map(file=>path.join(maps,file))];
  const before=await Promise.all(originals.map(hash));
  const boot=await call('bootstrap');
  await call('save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,preferredHalo:'chupathingyCe',invaderDirectory:invader}});
  const opened=await call('import_paths',{paths:originals.slice(0,4)});
  expect(opened).toHaveLength(4);
  const [destination,...donors]=opened;
  const project=destination.project,id=project.id,target=crypto.randomUUID();
  expect(destination.inspection.header.version).toBe(609);
  expect(new Set(opened.map(value=>value.inspection.sha256)).size).toBe(4);
  project.activeBuildTarget=null;
  project.buildTargets=[{id:target,name:'Reviewed CE asset reuse',runtimeId:'chupathingyCe',builder:'invader-ce',hekDirectory:null,hekFlavor:null,tagsDirectory:tags,invaderDirectory:invader,ceCompatibleTagset:true,openSauce:false}];
  await call('save_project',{project});
  const open=async projectId=>{
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
    await expect(page.locator('.map-tab[data-map-tab-id="'+projectId+'"] [role=tab]')).toHaveAttribute('aria-selected','true');
  };
  const current=async()=>{
    const history=(await call('read_workspace_history',{projectId:id})).history;
    return history?.snapshots.find(value=>value.key===history.head.current)?.project??(await call('open_project',{id})).project;
  };
  const save=async projectId=>{
    await page.keyboard.press('Control+s');
    await expect.poll(async()=>(await call('read_workspace_history',{projectId})).history?.head.dirty).toBe(false);
  };
  record.stage='choose reviewed CE build target';
  await page.reload();
  for(const source of donors){
    await call('connect_halo_textures',{projectId:source.project.id,mode:'path',path:maps});
    await open(source.project.id);await save(source.project.id);
  }
  async function placeFromLibrary(spec, source, tag) {
    await openDrawer(page,'Asset library');
    const library=page.getByRole('region',{name:'Asset library panel',exact:true});
    await library.getByRole('combobox',{name:'Asset library map',exact:true}).selectOption(source.project.id);
    await library.getByRole('combobox',{name:'Asset library type',exact:true}).selectOption(spec.kind);
    await library.getByRole('searchbox',{name:'Search loaded assets',exact:true}).fill(tag.path);
    const name=spec.path.split('/').at(-1);
    const add=library.getByRole('button',{name:'Add '+name+' at view',exact:true});
    await expect(add).toBeEnabled({timeout:90000});
    const texturedPreview=await add.locator('..').getByAltText('Actual textured Halo model: '+name).isVisible();
    await add.click();
    await expect(page.locator('.viewport-object-actions strong')).toHaveText(name,{timeout:120000});
    return texturedPreview;
  }

  // Copy from an intermediate map and close the original donor before pasting.
  const pistolSpec=specs.at(-1),pistolDonor=donors.at(-1),intermediate=donors[0];
  const pistolTag=pistolDonor.inspection.tags.find(row=>row.class===pistolSpec.kind&&normalize(row.path)===pistolSpec.path);
  expect(pistolTag).toBeTruthy();
  record.stage='copy the imported pistol and close its original donor tab';
  await open(intermediate.project.id);
  await chooseTool(page,'Level editor');
  const pistolPreview=await placeFromLibrary(pistolSpec,pistolDonor,pistolTag);
  await page.getByRole('button',{name:'Close Asset library',exact:true}).click();
  await page.keyboard.press('Control+c');
  await save(intermediate.project.id);
  await expect.poll(async()=>(await call('open_project',{id:intermediate.project.id})).project.nativeAssetImports.length).toBe(1);
  await open(pistolDonor.project.id);
  await page.getByRole('button',{name:'Close map '+pistolDonor.project.title,exact:true}).click();
  await expect(page.locator('.map-tab[data-map-tab-id="'+pistolDonor.project.id+'"]')).toHaveCount(0);


  await open(id);
  await chooseTool(page,'Build & playtest');
  const inputs=page.locator('.build-conversion'),targets=inputs.locator('.gs-build-targets');
  await expect(inputs).toBeVisible();
  if(await targets.getAttribute('open')===null)await targets.locator(':scope > summary').click();
  await targets.getByRole('button',{name:'Use this target',exact:true}).click();
  await save(id);
  await expect.poll(async()=>(await current()).activeBuildTarget).toBe(target);
  await chooseTool(page,'Level editor');
  await openDrawer(page,'Asset library');
  const library=page.getByRole('region',{name:'Asset library panel',exact:true});
  const models=()=>current().then(value=>value.scene.filter(object=>object.sourceModel));
  record.stage='place the three checked donors';
  record.imports=[];
  for(const [index,spec] of specs.entries()){
    const source=donors[index],tag=source.inspection.tags.find(row=>row.class===spec.kind&&normalize(row.path)===spec.path);
    expect(tag,'Native donor '+spec.map+' '+spec.path).toBeTruthy();
    const viaClipboard=spec===pistolSpec;
    const model=await call('preview_owned_object_model',{projectId:source.project.id,tagId:tag.id,sourceSha256:source.inspection.sha256});
    expect(model.mesh.indices.length).toBeGreaterThan(0);
    expect(model.mesh.materialRanges.length).toBeGreaterThan(0);
    const started=Date.now();
    let texturedPreview=pistolPreview;
    if(viaClipboard){
      await library.getByRole('button',{name:'Close Asset library',exact:true}).click();
      await expect(page.locator('.map-tab[data-map-tab-id="'+source.project.id+'"]')).toHaveCount(0);
      await page.keyboard.press('Control+v');
    }else{
      texturedPreview=await placeFromLibrary(spec,source,tag);
    }
    await expect.poll(async()=>{
      const currentCount=(await models()).length;
      if(currentCount===index){
        const failed=(await call('bootstrap')).logs.findLast(row=>row.projectId===id&&row.phase==='asset-import-failed'&&Date.parse(row.timestamp)>=started);
        if(failed)throw Error(failed.message);
      }
      return currentCount;
    },{timeout:120000}).toBe(index+1);
    const placed=(await models()).at(-1);
    const binding=(await current()).nativeAssetImports.find(row=>row.sourceProjectId===source.project.id&&row.tagId===tag.id);
    expect(binding.sourceSha256).toBe(source.inspection.sha256);
    expect(binding.fileCount).toBeGreaterThan(3);
    if(viaClipboard){
      expect(placed.sourceModel.projectId).toBe(pistolDonor.project.id);
      const intermediateMap=await call('open_project',{id:intermediate.project.id});
      const copied=intermediateMap.project.scene.find(object=>object.sourceModel?.projectId===source.project.id);
      expect(placed.id).not.toBe(copied.id);
      expect(placed.position[0]).toBeCloseTo(copied.position[0]+1,4);
      expect(placed.rotation).toEqual(copied.rotation);
      await page.keyboard.press('Control+z');
      await expect.poll(async()=>(await models()).length).toBe(index);
      await expect.poll(async()=>(await current()).nativeAssetImports.length).toBe(index);
      await page.keyboard.press('Control+y');
      await expect.poll(async()=>(await models()).at(-1)?.id).toBe(placed.id);
      await expect.poll(async()=>(await current()).nativeAssetImports.at(-1)?.id).toBe(binding.id);
      record.closedDonorClipboard=true;
    }
    const manifest=JSON.parse(await fs.readFile(path.join(root,'library','asset-imports',id,binding.id,'import.json'),'utf8'));
    const extensions=[...new Set(manifest.files.map(file=>path.extname(file.path)))].sort();
    expect(extensions).toEqual(expect.arrayContaining(['.gbxmodel','.bitmap']));
    expect(extensions.some(extension=>extension.startsWith('.shader_'))).toBe(true);
    if(spec.kind!=='weap')expect(extensions).toContain('.model_collision_geometry');
    if(spec.kind!=='scen')expect(extensions).toEqual(expect.arrayContaining(['.model_animations','.sound']));
    // Use separate ground-level positions near the Blood Gulch base so the shared build is usable in game.
    await openDrawer(page,'Inspector');
    const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
    for(const [axis,value] of spec.position.entries()){
      const field=inspector.getByRole('spinbutton',{name:new RegExp('^position (?:'+axis+'|'+'XYZ'[axis]+')$','i')});
      await revealPagedControl(field);
      await field.fill(String(value));
      await field.press('Tab');
      await expect.poll(async()=>(await models()).find(object=>object.id===placed.id)?.position[axis]).toBeCloseTo(value,5);
    }
    record.imports.push({map:spec.map,tag:tag.path,class:spec.kind,extension:spec.extension,binding,placementId:placed.id,dependencyFiles:manifest.files.length,extensions,texturedPreview,sourceTriangles:model.mesh.indices.length/3});
  }

  record.stage='edit and reopen the same project';
  await openDrawer(page,'Inspector');
  const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
  const position=inspector.getByRole('spinbutton',{name:/^position (?:0|X)$/i});
  await revealPagedControl(position);
  const last=record.imports.at(-1).placementId;
  const x=async()=>(await models()).find(object=>object.id===last)?.position[0];
  const priorX=await x(),editedX=Math.round((priorX+1.25)*10000)/10000;
  await position.fill(String(editedX));await position.press('Tab');
  await expect.poll(x).toBeCloseTo(editedX,5);
  await page.locator('.runtime-dock-heading .runtime-dock-save').click();
  await page.keyboard.press('Control+z');await expect.poll(x).toBeCloseTo(priorX,5);
  await page.keyboard.press('Control+y');await expect.poll(x).toBeCloseTo(editedX,5);
  const saved=await models();
  await save(id);
  page=await reopen();
  await open(id);
  expect((await models()).map(({id,position,sourceModel})=>({id,position,sourceModel}))).toEqual(saved.map(({id,position,sourceModel})=>({id,position,sourceModel})));
  expect((await current()).nativeAssetImports).toHaveLength(3);
  record.undoRedoSaveReopen=true;

  record.stage='compile the one destination project';
  await chooseTool(page,'Build & playtest');
  await page.getByRole('button',{name:'Build for Chupathingy',exact:true}).click();
  let build;
  await expect.poll(async()=>{
    build=(await call('project_build_history',{id})).builds[0];
    if(['failed','blocked','cancelled'].includes(build?.status))throw Error(build.message);
    const log=(await call('bootstrap')).logs.findLast(value=>value.projectId===id);
    if(['failed','blocked'].includes(log?.phase))throw Error(log.message);
    return build?.status;
  },{timeout:300000,intervals:[1000,2500]}).toBe('validated');
  expect(build.target).toBe('gbx-custom');
  const built=await call('open_built_map',{projectId:id,buildId:build.id});
  expect(built.inspection.sha256).toBe(await hash(build.output));
  record.compiledSha256=built.inspection.sha256;
  record.stage='read compiled models, collision, animation and audio';
  const recovered=await scratch('asset-readback');
  for(const entry of record.imports){
    const candidate=built.inspection.tags.find(tag=>tag.class===entry.class&&normalize(tag.path)===normalize(entry.binding.nativePath));
    expect(candidate,'Compiled native asset '+entry.tag).toBeTruthy();
    const nativePath=entry.binding.nativePath+'.'+entry.extension;
    const extracted=await run(tool('extract'),['-r','-s',nativePath,'-t',recovered,build.output],{windowsHide:true,timeout:60000});
    expect(extracted.stdout+'\n'+extracted.stderr).not.toMatch(/Failed to extract|ERROR:/i);
    const checked=await run(tool('dependency'),['-r','-t',recovered,nativePath],{windowsHide:true,timeout:30000});
    const dependencies=checked.stdout.trim().split(/\r?\n/).filter(Boolean);
    expect(dependencies.length).toBeGreaterThan(3);
    expect(checked.stdout+'\n'+checked.stderr).not.toMatch(/\[BROKEN\]|ERROR:|Failed to/i);
    const candidateArgs={projectId:built.project.id,tagId:candidate.id,sourceSha256:built.inspection.sha256};
    const model=await call('preview_owned_object_model',candidateArgs);
    expect(model.mesh.indices.length).toBeGreaterThan(0);
    expect(model.mesh.materialRanges.length).toBeGreaterThan(0);
    entry.compiledTriangles=model.mesh.indices.length/3;
    entry.compiledMaterialRanges=model.mesh.materialRanges.length;
    const collision=await call('preview_owned_object_collision',candidateArgs);
    expect(collision.indices.length).toBeGreaterThan(0);
    entry.collisionTriangles=collision.indices.length/3;
    if(entry.class!=='weap'){
      const placement=saved.find(object=>object.id===entry.placementId);
      const compiled=built.inspection.objects.find(object=>object.tagId===candidate.id);
      expect(compiled).toBeTruthy();
      compiled.position.forEach((value,axis)=>expect(value).toBeCloseTo(placement.position[axis],4));
    }
    if(entry.class!=='scen'){
      const graph=await run(tool('edit'),['-t',recovered,'-G','animation_graph',nativePath],{windowsHide:true,timeout:15000});
      const animation=built.inspection.tags.find(tag=>tag.class==='antr'&&normalize(tag.path)+'.model_animations'===normalize(graph.stdout.trim()));
      expect(animation,'Compiled animation graph for '+entry.tag).toBeTruthy();
      const checked=await run(tool('edit'),['-t',recovered,'-C','animations',normalize(animation.path)+'.model_animations'],{windowsHide:true,timeout:15000});
      entry.animationClips=Number(checked.stdout.trim());
      expect(entry.animationClips).toBeGreaterThan(0);
    }
    entry.compiledTagId=candidate.id;
    entry.compiledDependencies=dependencies.length;
  }
  const vehicle=record.imports.find(entry=>entry.class==='vehi');
  const audioPath='gs_assets_'+vehicle.binding.id.replaceAll('-','')+'/sound/sfx/vehicles/ghost_in';
  const sound=built.inspection.tags.find(tag=>tag.class==='snd!'&&normalize(tag.path)===audioPath);
  expect(sound,'The compiled Ghost sound dependency').toBeTruthy();
  const audio=await call('inspect_sound',{projectId:built.project.id,tagId:sound.id});
  const sample=audio.permutations.find(value=>value.available&&value.chainStart!==false);
  expect(sample).toBeTruthy();
  const payload=await call('preview_sound',{projectId:built.project.id,tagId:sound.id,pitchRange:sample.pitchRange,permutation:sample.permutation});
  expect(payload.sourceSha256).toBe(built.inspection.sha256);
  expect(crypto.createHash('sha256').update(Buffer.from(payload.bytes)).digest('hex')).toBe(payload.sha256);
  const decoded=await page.evaluate(async bytes=>{
    const context=new OfflineAudioContext(1,48000,48000);
    const sample=await context.decodeAudioData(Uint8Array.from(bytes).buffer);
    return {frames:sample.length,hasSignal:sample.getChannelData(0).some(value=>Math.abs(value)>0.00001)};
  },payload.bytes);
  expect(decoded.hasSignal).toBe(true);
  const crc=await run(tool('info'),['-T','crc32_mismatched',build.output],{windowsHide:true,timeout:15000});
  expect(crc.stdout.trim()).toBe('0');
  expect(await Promise.all(originals.map(hash))).toEqual(before);
  Object.assign(record,{stage:'native build verified',projectId:id,positions:saved.map(({id,position})=>({id,position})),originalsUnchanged:true,audio:{tag:sound.path,sha256:payload.sha256,...decoded}});
  return {projectId:id,build,cache};
}
