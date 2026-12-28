// Opt-in phase of the existing native lifecycle runner. Actual Blender and
// Halo tools operate only on a small, private creator-owned source fixture.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {chooseTool} from '../tests/ui/helpers/navigation.ts';

// Independent read of the pinned Demo cache. Positions (little-endian f32)
// followed by de-stripified indices (u32), using each GBX part's +100 offset.
// These are geometry fingerprints, not hashes of a project or of a screenshot.
const demoScenery=[
  {tag:3782737924,name:'boulder_doublewide',nodes:1,vertices:56,triangles:98,
    geometry:'c774259d690a7837e67abfe6a7d25198775dbd250336b0fd6324225868f11c4c'},
  {tag:3784376349,name:'tree_leafy',nodes:4,vertices:460,triangles:426,
    geometry:'206d0a2ffb606c283a157dd3e320ddede0f4b4d8ea1024e90c29712a228c48e5'}
];

// The vehicle tag in this particular Demo cache points at the native Warthog
// model. Require visible surfaces on separate parts, not just its hull.
const demoVehicle={tag:3785097256,name:'The Undead Demolisher',nodes:18,vertices:3690,triangles:2798,
  geometry:'04e3cf8d1949c03607549b038810e260a3e239acbd2f8d330ff5dc1df8eab140'};

// Only click pixels that change when this particular placement disappears
// and return to their previous color on Undo. Reject unrelated animation,
// hidden objects, gizmos and the labels painted over the viewport.
async function changedSurface(page,frames){
  return page.evaluate(async encoded=>{
    const images=[];
    for(const data of encoded){
      const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      const {width,height}=bitmap;
      const ctx=new OffscreenCanvas(width,height).getContext('2d');
      ctx.drawImage(bitmap,0,0);
      bitmap.close();
      images.push(ctx.getImageData(0,0,width,height));
    }
    const [{width,height}]=images;
    if(!images.every(i=>i.width===width&&i.height===height))throw Error('Viewport resized while checking scenery');
    const [a,b,c]=images.map(i=>i.data);
    const difference=(u,v,i)=>Math.abs(u[i]-v[i])+Math.abs(u[i+1]-v[i+1])+Math.abs(u[i+2]-v[i+2]);
    const points=[];
    for(let y=36;y<height-36;y+=3)for(let x=36;x<width-36;x+=3){
      const i=4*(y*width+x);
      if(difference(a,c,i)<15&&difference(a,b,i)>60&&difference(b,c,i)>60)
        points.push({x,y,distance:(x-width/2)**2+(y-height/2)**2});
    }
    // Keep the closest sample for picking and spread the rest across the
    // silhouette so outer branches and wheels can contribute evidence.
    points.sort((a,b)=>a.distance-b.distance);
    if(points.length<=3000)return points;
    return Array.from({length:3000},(_,i)=>points[Math.floor(i*points.length/3000)]);
  },frames.map(img=>img.toString('base64')));
}

// Real Windows file drop into the isolated app. Do not open the imported
// project or navigate to the editor from the driver, even on failure.
export async function verifyCeDrop({page,map,invoke,appSha,drop}){
  const {expect}=await import('@playwright/test');
  const sourceSha=await hash(map);
  expect(sourceSha).toBe('81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c');
  const boot=await invoke(page,'bootstrap');
  expect(boot.entries).toHaveLength(0);
  await invoke(page,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
  await chooseTool(page,'Map library');
  const world=page.locator('.world-layout:visible');
  await expect(world).toHaveCount(0);
  await page.bringToFront();
  await drop();
  const canvas=world.locator('.viewport canvas:visible').first();
  await expect(canvas).toBeVisible({timeout:60000});
  const mode=page.getByRole('combobox',{name:'Viewport display mode',exact:true});
  await expect(mode).toHaveValue('render');
  const {entries}=await invoke(page,'bootstrap');
  expect(entries).toHaveLength(1);
  let snapshot;
  await expect.poll(async()=>{
    snapshot=await world.evaluate(el=>({...el.dataset}));
    return snapshot.materialLoading==='false'&&snapshot.pendingMaterials==='0'&&snapshot.reflectionLoading==='false'
      && Number(snapshot.sourceShaders)>0 && Number(snapshot.sourceLightmaps)===15 && Number(snapshot.skyTriangles)>0;
  },{timeout:90000}).toBe(true);
  const appearance=await invoke(page,'inspect_source_appearance',{projectId:entries[0].id});
  expect(appearance.sourceSha256).toBe(sourceSha);
  expect(appearance.skyTagId).toBe(3782541313);
  expect(appearance.skyMesh.indices.length).toBe(Number(snapshot.skyTriangles)*3);
  // Independent CE609 readback of sky model 3782606850, five GBX parts.
  const skyHash=crypto.createHash('sha256').update(Float32Array.from(appearance.skyMesh.positions))
    .update(Uint32Array.from(appearance.skyMesh.indices)).digest('hex');
  expect(skyHash).toBe('83796728457b1773055f7d614003e5186eb403ce54f2957cdbb681d26297493b');
  console.log('CE automatic appearance',snapshot.sourceShaders,snapshot.sourceLightmaps,appearance.skyPath,snapshot.skyTriangles);
  const scene=await canvas.evaluate(el=>JSON.parse(el.dataset.gsEnvironment));
  for(const key of ['ambientColor','ambientIntensity','sunColor','sunIntensity'])
    expect(scene[key]).toEqual(appearance.environment[key]);
  // The pre-fix footer on ebed13e2 can't find the canvas after portaling.
  // Only that exact baseline may use the canvas's built-in diagnostic directly.
  const baseline=appSha==='03d8c51f0a35b5d4fc3198e9a518fcd61a190d53b46155648627cffe7e2dd8a1';
  const panel=page.locator('details.viewport-performance:visible');
  if(baseline)await canvas.evaluate(el=>{
    el.dataset.gsDrawProfiling='true';
    el.dispatchEvent(new Event('spark-profile-frame'));
  });
  else {
    const expand=page.getByRole('button',{name:'Show bottom tools',exact:true});
    if(await expand.isVisible())await expand.click();
    await panel.locator('summary').click({timeout:5000});
    await expect(canvas).toHaveAttribute('data-gs-draw-profiling','true');
  }
  let counts;
  try {
    await expect.poll(async()=>{
      counts=await canvas.evaluate(el=>JSON.parse(el.dataset.gsPerformance??'null')?.drawBreakdown?.counts);
      return counts?.sky>0&&counts?.terrain>0&&counts?.scenery>0;
    },{timeout:10000}).toBe(true);
    if(!baseline)await expect(panel.locator('.viewport-draw-breakdown')).toBeInViewport();
  } finally {
    console.log('CE submitted draws',counts);
    if(baseline)await canvas.evaluate(el=>{delete el.dataset.gsDrawProfiling});
    else await panel.locator('summary').click();
  }
  await expect(canvas).not.toHaveAttribute('data-gs-draw-profiling','true');
  const frame=async()=>{
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))));
    return canvas.screenshot({scale:'css'});
  };
  const textured=await frame();
  const pose=()=>canvas.getAttribute('data-gs-camera-pose');
  const camera=await pose();
  expect(camera).toBeTruthy();
  await mode.selectOption('smooth');
  const smooth=await frame();
  expect(await pose()).toBe(camera);
  await mode.selectOption('render');
  const restored=await frame();
  expect(await pose()).toBe(camera);
  const visible=await changedSurface(page,[textured,smooth,restored]);
  expect(visible.length).toBeGreaterThan(500);
  return {sourceSha,sky:appearance.skyPath,skyTriangles:Number(snapshot.skyTriangles),
    shaders:Number(snapshot.sourceShaders),lightmaps:Number(snapshot.sourceLightmaps),draws:counts,meterVerified:!baseline,restoredSamples:visible.length};
}

export async function verifyDemoScenery({page,map,invoke,state,restart,bindPose=false,appSha}){
  const {expect}=await import('@playwright/test');
  const {openDrawer}=await import('../tests/ui/helpers/navigation.ts');
  const {BufferGeometry,Float32BufferAttribute,Mesh,MeshBasicMaterial,DoubleSide,PerspectiveCamera,Raycaster,Vector3}=await import('three');
  // Only the recorded ebed13e2 baseline gets manual zoom. Future candidates
  // must fit the entire model using the normal Outliner action alone.
  const baseline=appSha==='03d8c51f0a35b5d4fc3198e9a518fcd61a190d53b46155648627cffe7e2dd8a1';
  const sourceSha=await hash(map);
  expect(sourceSha).toBe('b38f35508188872b2535888193de80f766d92d3b8d53a8ada7be4fc9808a996d');
  const boot=await invoke(page,'bootstrap');
  await invoke(page,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false}});
  const [{project,inspection}]=await invoke(page,'import_paths',{paths:[map]});
  expect(inspection.sha256).toBe(sourceSha);
  const open=async()=>{
    await chooseTool(page,'Map library');
    await page.locator('.map-card[data-project-id="'+project.id+'"]').click();
    await chooseTool(page,'Level editor');
    await openDrawer(page,'Objects');
    await expect(page.locator('.world-layout[data-material-loading="false"][data-pending-materials="0"]:visible')).toBeVisible({timeout:60000});
  };
  const picks=[];
  await page.reload();
  await open();
  const row=id=>page.locator('.object-row[data-object-id="'+id+'"]');
  const canvas=page.locator('.world-layout:visible .viewport canvas:visible').first();
  const pose=async()=>JSON.parse(await canvas.getAttribute('data-gs-camera-pose')??'{}');
  const frame=async()=>{
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))));
    return canvas.screenshot({scale:'css',timeout:10000});
  };
  const search=page.getByLabel('Search scene objects',{exact:true});
  for(const expected of bindPose?[demoScenery[1],demoVehicle]:demoScenery){
    const vehicle=expected===demoVehicle;
    const {tag,name,nodes,vertices,triangles}=expected;
    const asset=inspection.tags.find(t=>t.id===tag);
    expect(asset.class).toBe(vehicle?'vehi':'scen');
    expect(asset.path.replaceAll('\\','/').split('/').at(-1)).toBe(name);
    const mesh=inspection.modelMeshes[tag];
    const placements=project.scene.filter(o=>o.visible&&o.kind===(vehicle?'Vehicle':'Scenery')&&o.tagId===tag&&!o.sourceModel&&!o.assetId);
    console.log('Demo scenery',name,placements.length,mesh?.source,mesh?.positions.length,mesh?.indices.length,mesh?.rig?.nodes.length);
    expect(placements.length).toBeGreaterThan(0);
    expect(mesh.positions.length).toBe(3*vertices);
    expect(mesh.indices.length).toBe(3*triangles);
    expect(mesh.rig?.nodes.length).toBe(nodes);
    const geometry=crypto.createHash('sha256').update(Float32Array.from(mesh.positions)).update(Uint32Array.from(mesh.indices)).digest('hex');
    expect(geometry).toBe(expected.geometry);
    const buffer=new BufferGeometry();
    buffer.setAttribute('position',new Float32BufferAttribute(mesh.positions,3));
    buffer.setIndex(mesh.indices);
    const model=new Mesh(buffer,new MeshBasicMaterial({side:DoubleSide}));
    const ray=new Raycaster();
    for(const object of placements){
      await search.fill(object.name);
      const item=row(object.id),button=item.locator('.object-name'),eye=item.locator('button.visibility');
      await button.dblclick({timeout:8000});
      await expect(button).toHaveAttribute('aria-pressed','true');
      if(baseline)await expect.poll(async()=>{const {target}=await pose();return target&&Math.hypot(target[0]-object.position[0],target[1]-object.position[1],target[2]-object.position[2]-.3)<.01;},{timeout:7000}).toBe(true);
      await page.getByRole('button',{name:'Deselect object',exact:true}).click({timeout:8000});
      await expect(button).toHaveAttribute('aria-pressed','false');
      // Older editors frame the base of a nine-unit tree as if it were a
      // boulder. Zoom out via the viewport so the crown is in the image.
      let steps=0;
      if(baseline&&bindPose&&!vehicle){
        const distance=async()=>{const p=await pose();return Math.hypot(...p.target.map((v,i)=>p.position[i]-v));};
        await canvas.hover();
        while(await distance()<12&&steps<12){
          const before=await distance();
          for(let i=0;i<6;i++)await page.mouse.wheel(0,100);
          await expect.poll(distance,{timeout:3000}).toBeGreaterThan(before+.01);
          steps++;
        }
        console.log('Demo plant view',steps,await distance());
      }
      const shown=await frame(),view=await pose();
      await eye.click();
      await expect(eye).toHaveAttribute('aria-label',/^Show /);
      const hidden=await frame();
      await page.keyboard.press('Control+z');
      await expect(eye).toHaveAttribute('aria-label',/^Hide /);
      const restored=await frame();
      const pixels=await changedSurface(page,[shown,hidden,restored]);
      const rect=await canvas.boundingBox();
      const camera=new PerspectiveCamera(view.fov,rect.width/rect.height,.01,10000);
      camera.position.fromArray(view.position);camera.quaternion.fromArray(view.quaternion);
      camera.zoom=view.zoom;camera.updateProjectionMatrix();camera.updateMatrixWorld();
      model.position.fromArray(object.position);model.scale.fromArray(object.scale);
      model.rotation.set(object.rotation[2],object.rotation[1],object.rotation[0],'ZYX');
      model.updateMatrixWorld();
      let extent=0;
      const projected=new Vector3();
      for(const vertex of mesh.indices){
        projected.fromArray(mesh.positions,3*vertex).applyMatrix4(model.matrixWorld).project(camera);
        extent=Math.max(extent,Math.abs(projected.x),Math.abs(projected.y));
        if(!baseline&&Math.abs(projected.z)>=1)throw Error('Clipped depth for '+object.id);
      }
      if(!baseline){
        expect(extent,'Clipped placement '+object.id).toBeLessThan(.98);
        expect(extent,'Placement too small '+object.id).toBeGreaterThan(.25);
      }
      let point;
      const surfaces=new Map();
      for(const sample of pixels){
        const {x,y}=sample;
        ray.setFromCamera({x:2*x/rect.width-1,y:1-2*y/rect.height},camera);
        const hit=ray.intersectObject(model,false)[0];
        if(!hit)continue;
        point??=sample;
        if(!bindPose)break;
        // Credit only a frontmost triangle with all three corners
        // predominantly bound to one node in the static source mesh.
        const {a,b,c}=hit.face;
        const bone=mesh.rig.indices[2*a];
        if(![a,b,c].every(i=>mesh.rig.indices[2*i]===bone&&mesh.rig.weights[2*i]>.5))continue;
        const key=mesh.rig.nodes[bone].name;
        surfaces.set(key,(surfaces.get(key)??0)+1);
      }
      const visibleNodes=Object.fromEntries([...surfaces].filter(([,n])=>n>=5));
      console.log('Demo projected surface',object.id,pixels.length,point,visibleNodes);
      if(!point)continue;
      if(bindPose){
        const names=Object.keys(visibleNodes);
        if(names.length<2)continue;
        if(vehicle&&(!names.includes('frame hull')||!names.some(n=>n.endsWith(' tire'))))continue;
      }
      await canvas.click({position:{x:point.x,y:point.y},timeout:5000});
      await expect(button).toHaveAttribute('aria-pressed','true',{timeout:5000});
      await eye.click();
      await expect(eye).toHaveAttribute('aria-label',/^Show /);
      await page.keyboard.press('Control+z');
      await expect(eye).toHaveAttribute('aria-label',/^Hide /);
      await page.keyboard.press('Control+y');
      await expect(eye).toHaveAttribute('aria-label',/^Show /);
      picks.push({...expected,id:object.id,x:point.x,y:point.y,changedSamples:pixels.length,visibleNodes,extent,manualZoom:steps>0});
      break;
    }
    buffer.dispose();model.material.dispose();
    expect(picks.at(-1)?.tag).toBe(tag);
  }
  await page.keyboard.press('Control+s');
  await expect.poll(async()=>(await state(page,project.id)).history.head.dirty).toBe(false);
  page=await restart();
  await open();
  const reopened=await state(page,project.id);
  for(const {id,tag} of picks){
    const object=reopened.project.scene.find(o=>o.id===id);
    expect(object).toMatchObject({tagId:tag,visible:false});
    await page.getByLabel('Search scene objects',{exact:true}).fill(object.name);
    await expect(row(id).locator('button.visibility')).toHaveAttribute('aria-label',/^Show /);
  }
  return {sourceSha,picks,restarted:true};
}

// Use a real Halo CE model. Gizmo telemetry supplies pointer targets only.
// Confirm the changes independently through saved project readback.
export async function verifyForgeAxes({page,map,invoke,invaderDirectory,restart}){
  const {expect}=await import('@playwright/test');
  const {openDrawer}=await import('../tests/ui/helpers/navigation.ts');
  const title='Vehicle axis check',sourceSha=await hash(map);
  const boot=await invoke(page,'bootstrap');
  await invoke(page,'save_settings',{settings:{...boot.settings,invaderDirectory,autoBuild:false,onboardingCompleted:true}});
  const [donor]=await invoke(page,'import_paths',{paths:[map]});
  expect(donor.inspection.sha256).toBe(sourceSha);
  await page.reload();
  await chooseTool(page,'Map library');
  await page.locator('.map-card[data-project-id="'+donor.project.id+'"]').click();
  await chooseTool(page,'Map library');
  await page.getByRole('button',{name:'Create a map',exact:true}).click();
  const wizard=page.locator('.new-map-modal');
  await wizard.getByLabel('New map name').fill(title);
  await wizard.getByLabel('New map runtime').selectOption('haloCustomEdition');
  await wizard.getByLabel('New map template').selectOption('smallIndoorArena');
  await wizard.getByRole('button',{name:'Create editable map'}).click();
  await wizard.waitFor({state:'hidden'});
  await chooseTool(page,'Level editor');
  const shelf=page.locator('.viewport-asset-library:visible');
  if(!await shelf.isVisible())await openDrawer(page,'Asset Library');
  const canvas=page.locator('.forge-viewport canvas:visible').first();
  await expect(canvas).toBeVisible();
  const source=shelf.getByLabel('Asset library map',{exact:true});
  await source.selectOption(donor.project.id,{timeout:15000});
  const search=shelf.getByLabel('Search loaded assets');
  await search.fill('mp_warthog');
  const card=shelf.locator('.asset-preview-drag[title*="mp_warthog"]').first();
  await expect(card).toBeVisible({timeout:15000});
  await expect(card).not.toHaveAttribute('aria-disabled','true');
  await card.scrollIntoViewIfNeeded();
  const from=await card.boundingBox(),to=await canvas.boundingBox();
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await page.mouse.down();
  try{await page.mouse.move(to.x+to.width*.55,to.y+to.height*.58,{steps:18});}
  finally{await page.mouse.up();}
  const panel=page.locator('.forge-inspector:visible');
  const name=panel.getByLabel('Selected object name',{exact:true});
  const yaw=panel.getByLabel('Rotation Z',{exact:true});
  try{
    await expect(name).toHaveValue('mp_warthog',{timeout:45000});
  }catch(error){
    console.log('FORGE_DROP',await card.getAttribute('title'),(await page.locator('[role="alert"],[role="dialog"],.forge-inspector,.toast').allInnerTexts()).join(' ').slice(-700));
    throw error;
  }
  const height=panel.getByLabel('Position Z',{exact:true});
  await height.fill('1');await height.press('Tab');await expect(height).toHaveValue('1');
  await yaw.fill('45');await yaw.press('Tab');await expect(yaw).toHaveValue('45');
  await yaw.blur();
  const telemetry=()=>canvas.evaluate(node=>node.dataset.gsGizmo?JSON.parse(node.dataset.gsGizmo):null);
  const mode=async(type,space)=>{
    await expect.poll(async()=>{const g=await telemetry();return g&&[g.mode,g.space,Math.round(180*g.objectRotation[2]/Math.PI)];}).toEqual([type,space,45]);
  };
  await page.keyboard.press('e');await mode('rotate','local');
  await page.keyboard.press('w');await mode('translate','world');
  const save=async()=>{
    await page.keyboard.press('Control+s');
    await expect(page.locator('.runtime-dock-save')).toHaveText('Saved',{timeout:25000});
    const entry=(await invoke(page,'bootstrap')).entries.find(row=>row.title===title);
    if(!entry)throw Error('Forge document was not saved');
    return (await invoke(page,'open_project',{id:entry.id})).project;
  };
  const base=await save();
  const vehicle=base.quickForge.placements.find(item=>item.name==='mp_warthog');
  expect(vehicle).toMatchObject({sourceProjectId:donor.project.id,sourceSha256:sourceSha,tagClass:'vehi'});
  expect(vehicle.rotation[2]).toBeCloseTo(Math.PI/4,5);
  const projectPoint=(r,v)=>[r.x+(v[0]+1)*r.width/2,r.y+(1-v[1])*r.height/2];
  const frames=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  await expect(page.locator('.forge-model-evidence')).toHaveAttribute('data-placement-models','1',{timeout:25000});
  await page.keyboard.press('f');
  await expect.poll(async()=>Math.hypot(...(await telemetry()).origin)).toBeLessThan(.01);
  const origin=(await telemetry()).origin;
  await page.keyboard.press('Escape');
  await expect.poll(telemetry).toBe(null);
  await frames();
  // The model pivot may lie in open air under the chassis. Frame the
  // selection before clearing it and aim at the body in canvas coordinates.
  const box=await canvas.boundingBox(),[cx,cy]=projectPoint(box,origin);
  {
    const x=cx,y=cy-box.height*.017;
    expect(await canvas.evaluate((e,[x,y])=>document.elementFromPoint(x,y)===e,[x,y])).toBe(true);
    await page.mouse.click(x,y);
    await expect.poll(telemetry).not.toBeNull();
    const picked=await telemetry();
    console.log('FORGE_PICK',vehicle.position,picked?.objectPosition);
    expect(picked.objectPosition).toEqual(vehicle.position);
  }
  await mode('translate','world');
  if(!await panel.isVisible())await openDrawer(page,'Inspector');
  const properties=panel.getByRole('button',{name:'Properties',exact:true});
  if(await properties.isVisible())await properties.click();
  await expect(name).toHaveValue('mp_warthog');await frames();
  const start=vehicle.position,positions=[];
  for(const [index,axis] of ['X','Y','Z'].entries()){
    // Revealing the Inspector can change the camera aspect and picker
    // projection. Sample again after layout, then aim along the visible shaft.
    let drag;
    for(const factor of [1,1.34,.76,1.55,1.1]){
      const g=await telemetry(),rect=await canvas.boundingBox(),center=projectPoint(rect,g.origin);
      const tip=projectPoint(rect,g.handles[axis]);
      const dx=tip[0]-center[0],dy=tip[1]-center[1],length=Math.hypot(dx,dy);
      expect(length).toBeGreaterThan(3);
      const x=center[0]+dx*factor,y=center[1]+dy*factor;
      const hit=await canvas.evaluate((e,[x,y])=>{const el=document.elementFromPoint(x,y);return el===e?'canvas':el?.outerHTML.slice(0,90);},[x,y]);
      if(hit!=='canvas')throw Error('Handle covered by '+hit);
      await page.mouse.move(x,y);
      try{
        await expect.poll(async()=>(await telemetry())?.axis,{timeout:650,intervals:[75,120,200]}).toBe(axis);
        drag={g,x,y,dx,dy,length};break;
      }catch{
        const t=await telemetry();
        console.log('FORGE_HANDLE',axis,rect,center,[x,y],t?.origin,t?.handles[axis],t?.axis);
      }
    }
    if(!drag)throw Error('Could not pick the '+axis+' handle');
    const {g,x,y,dx,dy,length}=drag;
    await page.mouse.down();
    try{await page.mouse.move(x+dx*33/length,y+dy*33/length,{steps:12});}
    finally{await page.mouse.up();}
    await expect.poll(async()=>Math.abs((await telemetry()).objectPosition[index]-g.objectPosition[index])).toBeGreaterThan(.001);
    const saved=await save(),next=saved.quickForge.placements.find(v=>v.id===vehicle.id);
    vehicle.rotation.forEach((v,i)=>expect(next.rotation[i]).toBeCloseTo(v,6));
    const previous=positions.at(-1)??start;
    expect(Math.abs(next.position[index]-previous[index])).toBeGreaterThan(.001);
    for(let i=0;i<3;i++)if(i!==index)expect(next.position[i]).toBe(previous[i]);
    positions.push(next.position);
    console.log('FORGE_AXIS',axis,JSON.stringify(next.position));
  }
  const read=async()=> (await invoke(page,'open_project',{id:base.id})).project.quickForge.placements.find(v=>v.id===vehicle.id);
  await page.keyboard.press('Control+z');await save();expect((await read()).position).toEqual(positions[1]);
  await page.keyboard.press('Control+y');await save();expect((await read()).position).toEqual(positions[2]);
  page=await restart();
  await chooseTool(page,'Map library');
  await page.locator('.map-card[data-project-id="'+base.id+'"]').click();
  await chooseTool(page,'Level editor');
  await expect(page.locator('.forge-viewport canvas:visible').first()).toBeVisible();
  const reopened=await read();
  vehicle.rotation.forEach((v,i)=>expect(reopened.rotation[i]).toBeCloseTo(v,6));
  expect(reopened).toEqual({...vehicle,rotation:reopened.rotation,position:positions[2]});
  expect(await hash(map)).toBe(sourceSha);
  return {sourceSha,tag:vehicle.tagPath,start,positions,rotation:vehicle.rotation,reselected:true,restarted:true,undoRedo:true};
}

const hash=async file=>crypto.createHash('sha256').update(await fs.readFile(file)).digest('hex');

/** Requires the installed Level editor on CE Blood Gulch, default perspective
 * camera and Textured display. Leaves the same map in Textured with Shared tag
 * open on the returned shader ID. Keep the camera fixed to sample this surface. No map edits, camera moves or native invokes. */
export async function verifyMaterialLens({page,opened,step}){
  const {expect}=await import('@playwright/test');
  const {shaderDebugColor}=await import('../src/renderView.ts');
  const viewport=page.getByTestId('viewport'),canvas=viewport.locator('canvas');
  const mode=page.getByRole('combobox',{name:'Viewport display mode',exact:true});
  const world=page.locator('.world-layout:visible').filter({has:viewport});
  const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
  const details=inspector.getByRole('region',{name:'Terrain surface',exact:true});
  const material=details.getByRole('region',{name:'Shared material',exact:true});
  const deselect=page.getByRole('group',{name:'BSP surface actions',exact:true})
    .getByRole('button',{name:'Deselect surface',exact:true});
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>
    requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))));
  await expect(mode).toHaveValue('render');
  await expect(canvas).toHaveAttribute('data-gs-camera-pose',/target/);
  await expect(world).toHaveAttribute('data-source-shaders',/^[1-9]\d*$/,{timeout:60000});
  await expect(world).toHaveAttribute('data-loading-map','false',{timeout:60000});
  const loaded=new Set((await world.getAttribute('data-source-shader-ids')).split(',').map(Number));
  const pose=async()=>JSON.parse(await canvas.getAttribute('data-gs-camera-pose'));
  const camera=await pose();
  expect(camera.type).toBe('PerspectiveCamera');
  // Store rays in viewport-height units from center. The Inspector and toolbar
  // can both resize the canvas between the Details click and the shader click.
  let ray;
  async function point(){
    const box=await canvas.boundingBox();
    return {x:box.width/2+ray.x*box.height,y:ray.y*box.height};
  }
  const distance=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])));
  async function sample(){
    await settle();
    const png=(await canvas.screenshot({scale:'css'})).toString('base64');
    const current=await pose();
    for(const key of ['position','quaternion'])expect(distance(current[key],camera[key])).toBeLessThan(.0001);
    expect(current.fov).toBe(camera.fov);
    expect(current.zoom).toBe(camera.zoom);
    return page.evaluate(async({png,ray})=>{
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(png),c=>c.charCodeAt(0))],{type:'image/png'}));
      const {width:w,height:h}=bitmap,ctx=new OffscreenCanvas(w,h).getContext('2d');
      ctx.drawImage(bitmap,0,0);
      bitmap.close();
      const data=ctx.getImageData(0,0,w,h).data;
      const rgb=(x,y)=>{
        const i=4*(Math.floor(y)*w+Math.floor(x));
        return [data[i],data[i+1],data[i+2]];
      };
      const patch=[],grid=[];
      const x=w/2+ray.x*h,y=ray.y*h;
      if(x<5||x>w-5||y<5||y>h-5)throw Error('Surface left the viewport');
      for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++)patch.push(rgb(x+i,y+j));
      for(let j=0;j<21;j++)for(let i=0;i<31;i++)grid.push(rgb(w*(.14+.024*i),h*(.2+.031*j)));
      return {patch,grid};
    },{png,ray});
  }

  // Independent ground truth from the normal BSP triangle picker. Clear the
  // selection and gizmo before sampling, and avoid partial hits on edges.
  let shaderId,expected,before,lens;
  for(const [x,y] of [[.46,.72],[.36,.64],[.61,.68],[.54,.76],[.44,.57],[.63,.54],[.28,.75],[.72,.76]]){
    const box=await canvas.boundingBox();
    ray={x:(x-.5)*box.width/box.height,y};
    await canvas.click({position:await point()});
    await settle();
    if(!await deselect.isVisible())continue;
    const id=await material.isVisible()?await material.getAttribute('data-shader-tag'):null;
    await deselect.click();
    await expect(deselect).toBeHidden();
    if(id===null||!loaded.has(Number(id)))continue;
    const shader=opened.inspection.tags.find(tag=>tag.id===Number(id)&&tag.class==='senv');
    if(!shader)continue;
    const color=shaderDebugColor(shader.id).slice(1).match(/../g).map(hex=>parseInt(hex,16));
    const textured=await sample();
    if(textured.patch.filter(rgb=>distance(rgb,color)>20).length<65)continue;
    await mode.selectOption('materials');
    const colors=await sample();
    if(colors.patch.filter(rgb=>distance(rgb,color)<=5).length>=73 && distance(colors.patch[40],color)<=5){
      shaderId=shader.id;expected=color;before=textured;lens=colors;
      break;
    }
    await mode.selectOption('render');
    await settle();
  }
  expect(shaderId,'No loaded terrain shader matched its Material Lens palette on a 9×9 interior patch').toBeDefined();
  await canvas.click({position:await point()});
  await expect(inspector.getByRole('tab',{name:'Shared tag',exact:true})).toHaveAttribute('aria-selected','true');
  const tag=inspector.locator('.viewport-tags[data-tag-id]');
  await expect(tag).toHaveAttribute('data-history-project',opened.project.id);
  await expect(tag).toHaveAttribute('data-tag-id',String(shaderId));
  await page.getByRole('button',{name:'Back to Textured',exact:true}).click();
  await expect(mode).toHaveValue('render');
  const restored=await sample();
  expect(restored.patch.filter(rgb=>distance(rgb,expected)>20).length).toBeGreaterThanOrEqual(65);
  const mean=patch=>[0,1,2].map(i=>Math.round(patch.reduce((n,p)=>n+p[i],0)/patch.length));
  expect(distance(mean(before.patch),mean(restored.patch))).toBeLessThan(32);
  step('Matched terrain Details, Material Lens pixels and Shared tag, then restored Textured',
    {shaderId,projectId:opened.project.id,expected,before:mean(before.patch),lens:mean(lens.patch),after:mean(restored.patch)});

  const frames={render:restored.grid},changes={};
  for(const name of ['smooth','solid','wireframe','collision']){
    await mode.selectOption(name);
    await expect(mode).toHaveValue(name);
    const {grid}=await sample();
    expect(new Set(grid.map(rgb=>rgb.join(','))).size,name+' viewport appears empty').toBeGreaterThan(8);
    changes[name]={};
    for(const [other,prior] of Object.entries(frames)){
      const count=grid.filter((rgb,i)=>distance(rgb,prior[i])>4).length;
      expect(count,name+' appears identical to '+other).toBeGreaterThan(5);
      changes[name][other]=count;
    }
    frames[name]=grid;
  }
  await mode.selectOption('render');
  await expect(mode).toHaveValue('render');
  expect(distance(mean((await sample()).patch),mean(before.patch))).toBeLessThan(32);
  step('Compared Smooth, Flat, Wireframe and Collision viewport pixels and returned to Textured',{changes});
  return {shaderId,inspect:async()=>mean((await sample()).patch),before:mean(before.patch),swatch:mean(lens.patch),changes};
}

/** Follows verifyMaterialLens on the same unedited map. Clears all temporary
 * images via Shared tag and leaves its tested base Bitmap available for editing. */
export async function verifyMaterialBatch({page,opened,step,shaderId,inspect}){
  const {expect}=await import('@playwright/test');
  const {resolveBspMesh,shaderLegend}=await import('../src/renderView.ts');
  const {matchLocalShaderTextures}=await import('../src/shaderTextureMatching.ts');
  const {inspection,project}=opened;
  const ids=shaderLegend(resolveBspMesh(inspection,'render',-1)).map(entry=>entry.tagId);
  const tags=new Map(inspection.tags.map(t=>[t.id,t]));
  const viewport=page.getByTestId('viewport');
  const inspector=page.getByRole('region',{name:'Inspector panel',exact:true});
  async function showPreviews(){
    await inspector.getByRole('tab',{name:'Scene',exact:true}).click();
    const summary=inspector.locator('summary').filter({hasText:/^Material previews/});
    await expect(summary).toBeVisible();
    if(!await summary.evaluate(el=>el.parentElement.open))await summary.click();
    await expect(picker).toBeVisible();
  }
  const picker=inspector.getByRole('combobox',{name:'Preview material',exact:true});
  const previews=async()=>JSON.parse(await viewport.getAttribute('data-viewport-local-textures'));
  expect(await previews()).toEqual({});
  await showPreviews();
  const visibleIds=await picker.locator('option').evaluateAll(options=>options.map(o=>Number(o.value)));
  const pair=[];
  // A unique bitmap may legitimately serve several shaders. Choose two with
  // one owner each so clearing either must preserve the other preview.
  for(const id of new Set([shaderId,...visibleIds])){
    const shader=tags.get(id);
    if(!visibleIds.includes(id)||shader?.class!=='senv')continue;
    const bitmap=tags.get(shader.fields.find(f=>f.key==='shader-base-bitmap')?.value);
    if(bitmap?.class!=='bitm')continue;
    const name=bitmap.path.replaceAll('\\','/').split('/').at(-1)+'.dds';
    const {assignments}=matchLocalShaderTextures(inspection,ids,[{name,size:130}]);
    if(assignments.length!==1||assignments[0].shaderTagId!==id||assignments[0].method!=='bitmap-dependency')continue;
    pair.push({id,name});
    if(pair.length===2)break;
  }
  expect(pair,'Need two independent CE environment shader bitmap names').toHaveLength(2);
  // Original one-pixel ARGB4444 fixtures, using the installed artwork check's DDS layout.
  function image(name,pixel){
    const buffer=Buffer.alloc(130);
    buffer.write('DDS ');
    for(const [offset,value] of [[4,124],[12,1],[16,1],[20,2],[76,32],[80,0x41],[88,16],
      [92,0x0f00],[96,0x00f0],[100,0x000f],[104,0xf000]])buffer.writeUInt32LE(value,offset);
    buffer.writeUInt16LE(pixel,128);
    return {name,mimeType:'image/vnd-ms.dds',buffer};
  }
  const inputs=[image(pair[0].name,0xff00),image('spark_unrelated_qa_image.dds',0xf0f0),image(pair[1].name,0xf00f)];
  const {assignments}=matchLocalShaderTextures(inspection,ids,inputs.map(f=>({name:f.name,size:f.buffer.length})));
  const files=Object.fromEntries(pair.map(({id,name})=>[id,name]));
  expect(Object.fromEntries(assignments.map(a=>[a.shaderTagId,inputs[a.fileIndex].name]))).toEqual(files);
  const upload=inspector.getByLabel('Choose local textures to auto match shader paths',{exact:true});
  // Exercise duplicate-name rejection without relying on an arbitrary delay.
  await upload.setInputFiles([inputs[0],image(pair[0].name,0xff0f),inputs[2]]);
  await expect.poll(previews,{timeout:15000}).toEqual({[pair[1].id]:pair[1].name});
  const before=await inspect();
  await upload.setInputFiles(inputs);
  await expect.poll(previews,{timeout:15000}).toEqual(files);
  const painted=await inspect();
  if(pair[0].id===shaderId)expect(Math.max(...before.map((n,i)=>Math.abs(n-painted[i]))),'Matched DDS must change the picked surface').toBeGreaterThan(10);
  const remaining={...files};
  for(const {id,name} of [pair[1],pair[0]]){
    if(id===pair[0].id)await showPreviews();
    await picker.selectOption(String(id));
    await inspector.getByRole('button',{name:'Review in Shared tag',exact:true}).click();
    await expect(inspector.getByRole('tab',{name:'Shared tag',exact:true})).toHaveAttribute('aria-selected','true');
    const tag=inspector.locator('.viewport-tags[data-tag-id]');
    await expect(tag).toHaveAttribute('data-history-project',project.id);
    await expect(tag).toHaveAttribute('data-tag-id',String(id));
    const slot=tag.getByRole('region',{name:'Bitmap',exact:true});
    const drop=slot.locator('.material-image-drop').filter({has:page.getByLabel('Preview a local bitmap',{exact:true})});
    await expect(drop).toBeVisible();
    await expect(drop).toContainText(name);
    await drop.getByRole('button',{name:'Clear preview',exact:true}).click();
    delete remaining[id];
    await expect.poll(previews).toEqual(remaining);
    await expect(drop).toHaveText(/Choose or drop image/);
    await expect(slot.getByRole('combobox',{name:'Bitmap',exact:true})).toBeVisible();
  }
  step('Matched two local DDS previews, excluded an unrelated file and cleared each through Shared tag',{files});
  const cleared=await inspect();
  return {shaderId:pair[0].id,files,before,painted,cleared};
}

export async function nativeGeometryRoundTrip({main,root,invoke,expect,report,step,invaderDirectory,run}){
  // The owning lifecycle runner registers every DCC/extraction child with the
  // same live budget and interruption lease as the actual application.
  if(typeof run!=='function')throw Error('Native geometry acceptance requires its owning QA process runner');
  const handoffOnly=process.env.SPARK_GEOMETRY_HANDOFF_ONLY==='1';
  const blender=path.resolve(process.env.SPARK_GEOMETRY_BLENDER??''),tags=path.resolve(process.env.SPARK_GEOMETRY_TAGS??''),kit=path.resolve(process.env.SPARK_GEOMETRY_KIT??'');
  for(const file of (handoffOnly?[blender]:[blender,path.join(tags,'globals/globals.globals'),path.join(kit,'tool.exe'),path.join(invaderDirectory,'invader-edit.exe')]))if(!(await fs.stat(file)).isFile())throw Error('Missing selected DCC/native input: '+file);
  const fixtureFile=path.resolve('docs/fixtures/source-only-native-door.json');
  const fixtureHash=await hash(fixtureFile),fixture=JSON.parse(await fs.readFile(fixtureFile,'utf8'));
  if(!handoffOnly){
  const boot=await invoke(main,'bootstrap');
  await invoke(main,'save_settings',{settings:{...boot.settings,onboardingCompleted:true,autoBuild:false,hekDirectory:kit,hekTagsDirectory:tags,hekFlavor:'h1aEk',invaderDirectory:path.resolve(invaderDirectory)}});
  }
  const created=await invoke(main,'create_quickforge_project',{title:'C70 genuine Blender round trip',template:'smallIndoorArena',target:'mccSteam'});
  const project={...created.project,quickForge:structuredClone(fixture.quickForge)};
  // Reuse the accepted room geometry, not its foreign library's door binding.
  // This gate proves DCC scenery; the separate two-way door acceptance remains.
  project.quickForge.placements=[];project.quickForge.logic=null;
  project.quickForge.name=project.title;
  project.quickForge.materials.push({id:'dcc-model',name:'default',shaderPath:'levels/a10/shaders/obj-door small',color:[.3,.3,.3]});
  await invoke(main,'save_project',{project});
  const original=path.join(root,'creator-cube.obj');
  const vertices=[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]],quads=[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]];
  let obj='# Creator-owned closed cube; no Halo content bundled\n'+vertices.map(v=>'v '+v.join(' ')).join('\n')+'\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\n';
  for(const [a,b,c,d]of quads)obj+=`f ${a+1}/1 ${b+1}/2 ${c+1}/3\nf ${a+1}/1 ${c+1}/3 ${d+1}/4\n`;
  await fs.writeFile(original,obj,{flag:'wx'});const originalHash=await hash(original);
  const imported=await invoke(main,'import_asset',{id:project.id,path:original});
  const originalAsset=imported.asset,assetHash=await hash(originalAsset.path);
  await main.reload();await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${project.id}"]`).click();await chooseTool(main,'Asset workshop');
  await expect(main.locator('.workshop-page')).toBeVisible();
  const handoff=main.getByRole('region',{name:'External geometry handoff',exact:true});
  await handoff.getByRole('button',{name:'Prepare Blender edit',exact:true}).click();
  await expect(handoff.getByLabel('Blender OBJ working file',{exact:true})).toBeVisible({timeout:20000});
  const working=await handoff.getByLabel('Blender OBJ working file',{exact:true}).inputValue();
  const baseline=working.replace(/working\.obj$/,'baseline.obj'),baselineHash=await hash(baseline);
  const script=path.join(root,'blender-edit.py');
  await fs.writeFile(script,`import bpy,sys,json\nfrom pathlib import Path\np=Path(sys.argv[sys.argv.index('--')+1])\nbpy.ops.object.select_all(action='SELECT')\nbpy.ops.object.delete(use_global=False)\nbpy.ops.wm.obj_import(filepath=str(p),forward_axis='Y',up_axis='Z')\nobjects=[o for o in bpy.context.scene.objects if o.type=='MESH']\nassert len(objects)==1\nmesh=objects[0].data\nbefore=[list(v.co) for v in mesh.vertices]\nfor vertex in mesh.vertices: vertex.co.x*=1.5\nmesh.update()\nbpy.ops.wm.obj_export(filepath=str(p),check_existing=False,forward_axis='Y',up_axis='Z',export_selected_objects=True,export_uv=True,export_normals=True,export_materials=False,export_triangulated_mesh=True)\nprint('SPARK_DCC_EDIT='+json.dumps({'version':bpy.app.version_string,'vertices':len(mesh.vertices),'triangles':sum(len(f.vertices)-2 for f in mesh.polygons),'maxXBefore':max(v[0] for v in before),'maxXAfter':max(v.co.x for v in mesh.vertices)}))\n`,{flag:'wx'});
  const toolHash=await hash(blender),edited=await run(blender,['--background','--factory-startup','--disable-autoexec','--python',script,'--',working],{windowsHide:true,timeout:90000,maxBuffer:1024*1024});
  await fs.writeFile(path.join(root,'blender-process.json'),JSON.stringify({executable:blender,sha256:toolHash,scriptSha256:await hash(script),exitCode:0,...edited},null,2));
  await expect(handoff.getByRole('status')).toContainText('External geometry save detected',{timeout:20000});
  const reviewedHash=await hash(working);expect(reviewedHash).not.toBe(baselineHash);
  const before=(await invoke(main,'open_project',{id:project.id})).project;
  await handoff.getByRole('button',{name:'Apply reviewed geometry',exact:true}).click();
  await expect.poll(async()=>(await invoke(main,'open_project',{id:project.id})).project.assets.length).toBe(2);
  await main.keyboard.press('Control+s');
  await expect.poll(async()=>(await invoke(main,'open_project',{id:project.id})).project.scene.some(object=>object.assetId&&object.assetId!==originalAsset.id)).toBe(true);
  const adopted=(await invoke(main,'open_project',{id:project.id})).project,newAsset=adopted.assets.find(a=>a.id!==originalAsset.id);
  expect(newAsset.sha256).toBe(reviewedHash);
  expect(newAsset.id).not.toBe(originalAsset.id);
  expect(adopted.scene).toEqual(before.scene.map(object=>object.assetId===originalAsset.id?{...object,assetId:newAsset.id}:object));
  const secondSave=await run(blender,['--background','--factory-startup','--disable-autoexec','--python',script,'--',working],{windowsHide:true,timeout:90000,maxBuffer:1024*1024});
  expect(secondSave.stdout).toContain('SPARK_DCC_EDIT=');
  expect(await hash(working)).not.toBe(reviewedHash);
  expect(await hash(newAsset.path)).toBe(reviewedHash);
  await main.keyboard.press('Control+z');await main.keyboard.press('Control+s');
  await expect.poll(async()=>(await invoke(main,'open_project',{id:project.id})).project.scene).toEqual(before.scene);
  await main.keyboard.press('Control+y');await main.keyboard.press('Control+s');
  await expect.poll(async()=>(await invoke(main,'open_project',{id:project.id})).project.scene.filter(o=>o.assetId===newAsset.id).length).toBe(1);
  await main.reload();await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${project.id}"]`).click();await chooseTool(main,'Asset workshop');
  await expect(main.locator('.asset-list>button')).toHaveCount(2);
  expect(await hash(original)).toBe(originalHash);expect(await hash(originalAsset.path)).toBe(assetHash);expect(await hash(baseline)).toBe(baselineHash);
  step('Windows Spark and Blender preserve the reviewed source across another Blender save, and Undo/Redo and Save/reopen preserve the placement');
  if(handoffOnly){
    report.geometryRoundTrip={projectId:project.id,blenderSha256:toolHash,baselineSha256:baselineHash,editedSha256:reviewedHash,originalAssetSha256:assetHash,stableAfterBlenderResave:true,undoVerified:true,nativeCompile:false,gameplayAccepted:false};
    return;
  }
  // Keep an explicitly placed original as a compiler fidelity control.
  const compilationProject=(await invoke(main,'open_project',{id:project.id})).project;
  compilationProject.scene.push({...before.scene.find(object=>object.assetId===originalAsset.id),id:crypto.randomUUID(),position:[2,0,0]});
  await invoke(main,'save_project',{project:compilationProject});
  const jobId=await invoke(main,'quickforge_build',{projectId:project.id});
  let build;await expect.poll(async()=>{
    const p=(await invoke(main,'open_project',{id:project.id})).project;build=p.builds.find(b=>b.id===jobId);
    const receipt=await invoke(main,'quickforge_build_report',{projectId:project.id});
    if(receipt?.jobId===jobId&&['blocked','failed'].includes(receipt.status))throw Error('Native DCC build rejected: '+receipt.blockers.join('; '));
    if(build&&build.status!=='validated')throw Error('Native DCC build failed: '+build.message);
    return !!build;
  },{timeout:180000}).toBe(true);
  const job=path.join(root,'library/jobs',jobId),modelSources=JSON.parse(await fs.readFile(path.join(job,'workspace/custom-model-sources.json'),'utf8'));
  const tool=name=>path.join(path.resolve(invaderDirectory),name+'.exe');
  const crc=await run(tool('invader-info'),['-T','crc32_mismatched',build.output],{windowsHide:true,timeout:30000});expect(crc.stdout.trim()).toBe('0');
  const independent=path.join(root,'independent-model-tags');await fs.mkdir(independent,{recursive:true});
  const native=[];
  for(const model of modelSources){
    await run(tool('invader-extract'),['-r','-s',model.tag+'.scenery','-t',independent,build.output],{windowsHide:true,timeout:30000});
    const result=await run(tool('invader-edit'),['-t',independent,'-C','geometries',model.tag+'.gbxmodel'],{windowsHide:true,timeout:30000});expect(Number(result.stdout.trim())).toBeGreaterThan(0);
    const collision=await run(tool('invader-edit'),['-t',independent,'-C','nodes',model.tag+'.model_collision_geometry'],{windowsHide:true,timeout:30000});expect(Number(collision.stdout.trim())).toBeGreaterThan(0);
    native.push({tag:model.tag,sourceSha256:model.sourceSha256,bounds:model.bounds,triangles:model.triangles,renderGeometries:Number(result.stdout.trim()),collisionNodes:Number(collision.stdout.trim())});
  }
  const reopened=await invoke(main,'open_built_map',{projectId:project.id,buildId:jobId});
  expect(reopened.inspection.objects.filter(o=>o.kind==='Scenery').length).toBeGreaterThanOrEqual(2);
  if(process.env.SPARK_GEOMETRY_FIDELITY==='1'){
    const fidelity=JSON.parse(await fs.readFile(path.join(job,'output/custom-model-verification.json'),'utf8'));
    expect(fidelity).toHaveLength(2);
    for(const model of fidelity){expect(model.fidelity.windingPreserved).toBe(true);expect(model.fidelity.maxUvError).toBeLessThanOrEqual(.00005);expect(model.fidelity.minimumNormalDot).toBeGreaterThanOrEqual(.999);}
    await main.reload();await chooseTool(main,'Map library');await main.locator(`.map-card[data-project-id="${reopened.project.id}"]`).click();await chooseTool(main,'Tag editor');
    const target=reopened.inspection.tags.find(tag=>tag.class==='scen'&&tag.path.replaceAll('\\','/')===modelSources.find(model=>model.sourceSha256===reviewedHash).tag);
    await main.getByRole('textbox',{name:'Search tags',exact:true}).fill(target.path);await main.getByRole('combobox',{name:'Filter tag class',exact:true}).selectOption('scen');await main.locator('.tag-row').click();
    const preview=main.getByRole('region',{name:'Actual model preview',exact:true}).locator('.native-model-preview');
    await expect(preview).toHaveAttribute('data-model-ready','true',{timeout:90000});
    await expect(preview).toHaveAttribute('data-model-first-frame','true',{timeout:90000});
    await expect(preview).toHaveAttribute('data-model-material-gaps','0');
    expect(Number(await preview.getAttribute('data-model-textures'))).toBeGreaterThan(0);
    expect(Number(await preview.getAttribute('data-model-reflections'))).toBeGreaterThan(0);
    await expect(preview).toHaveAttribute('data-model-triangles','12');
    await main.screenshot({path:path.join(root,'compiled-asset-preview.png')});
    report.assetFidelity={nativeReadback:fidelity,preview:await preview.evaluate(element=>({...element.dataset})),exactEngineAppearanceClaimed:false};
    step('Compiled imported asset renders in the actual Tag Inspector with source textures/reflection cube and zero material gaps; strict native fidelity is recorded');
  }
  expect(await hash(fixtureFile)).toBe(fixtureHash);expect(await hash(originalAsset.path)).toBe(assetHash);expect(await hash(baseline)).toBe(baselineHash);
  report.geometryRoundTrip={projectId:project.id,buildId:jobId,blenderSha256:toolHash,baselineSha256:baselineHash,editedSha256:reviewedHash,originalAssetSha256:assetHash,modelSources:native,output:build.output,outputSha256:build.sha256,crcMismatch:0,sourceProjectUnchanged:true,gameplayAccepted:false};
  step('DCC revised geometry compiles through actual H1A model/collision/scenery and map tools; independent Invader/native cache readback passes');
}
