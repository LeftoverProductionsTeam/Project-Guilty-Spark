// Exercise both camera workspaces. Input comes from the displayed controls.
// Read the rendered poses and compare to the saved project and queued range.
export async function verifyCameraRange({main,id,keys,press,openDrawer,invoke,state,pages,expect}){
  const {Vector3,Quaternion}=await import('three');
  // Read the rendered orientation independently of the saved Director mode.
  // World up projected into the image gives a zero-roll reference.
  const view=async(canvas,point,roll)=>{
    await expect.poll(async()=>{
      const camera=await canvas.evaluate(e=>JSON.parse(e.dataset.gsCamera));
      const q=new Quaternion(...camera.quaternion).normalize();
      const forward=new Vector3(0,0,-1).applyQuaternion(q);
      const objective=new Vector3(...point).sub(new Vector3(...camera.position)).normalize();
      const up=new Vector3(0,0,1).projectOnPlane(forward).normalize();
      const actualUp=new Vector3(0,1,0).applyQuaternion(q);
      const tilt=Math.atan2(new Vector3().crossVectors(up,actualUp).dot(forward)*-1,up.dot(actualUp))*180/Math.PI;
      return forward.angleTo(objective)<.002&&Math.abs(tilt-roll)<.1;
    },{message:'Rendered camera aim and roll'}).toBe(true);
  };
  const read=async()=> (await state(main,id)).project.studio;
  const lens=main.getByRole('region',{name:'Lens & composition panel',exact:true});
  const frame=main.locator('.director-stage:visible canvas[data-gs-director]').first();
  const sample=canvas=>canvas.evaluate(e=>JSON.parse(e.dataset.gsDirector));
  const field=async(panel,label,value)=>{
    const input=panel.getByLabel(label,{exact:true});
    await input.fill(String(value));await input.press('Tab');
    await expect(input).toHaveValue(String(value));
  };
  await openDrawer(main,'Lens & composition');
  for(const [label,cls] of [['Rule of thirds','thirds'],['90% safe frame','safe'],['Center cross','cross']]){
    const check=lens.getByLabel(label,{exact:true});
    await check.uncheck();
    const guide=main.locator('.director-stage:visible .director-'+cls);
    await expect(guide).toHaveCount(0);await check.check();await expect(guide).toBeVisible();
  }
  await field(lens,'Camera key name','Approach');
  await field(lens,'Camera FOV',70);
  await field(lens,'Camera roll (degrees)',-4);
  await openDrawer(main,'Camera keys');
  await press('Capture camera key');
  await openDrawer(main,'Lens & composition');
  await field(lens,'Camera key name','Turn');
  await field(lens,'Camera FOV',40);
  await field(lens,'Camera roll (degrees)',8);
  const x=Math.round((await read()).shots[0].cameraPosition[0])+2;
  await field(lens,'Camera X',x);
  await main.keyboard.press('Control+s');
  await expect.poll(async()=>(await state(main,id)).history.head.dirty).toBe(false);
  const project=(await invoke(main,'open_project',{id})).project,studio=project.studio;
  expect(studio.machinima).toMatchObject({thirds:true,safeFrame:true,center:true});
  expect(studio.shots).toMatchObject([
    {name:'Approach',fov:70,roll:-4,easing:'smooth',durationMs:3000},
    {name:'Turn',fov:40,roll:8,easing:'smooth',durationMs:3000}
  ]);
  expect(studio.shots[1].cameraPosition[0]).toBe(x);
  const timeline=main.getByLabel('Camera timeline',{exact:true});
  await timeline.press('Home');
  const rect=await timeline.boundingBox();
  await main.mouse.click(rect.x+rect.width*.13,rect.y+rect.height/2);
  await expect.poll(async()=>{const v=await sample(frame);return v.preview&&v.time>400&&v.time<1200;}).toBe(true);
  const v=await sample(frame),t=v.time/3000,u=t*t*(3-2*t),a=studio.shots[0].cameraPosition[0];
  expect(v.fov).toBeCloseTo(70-30*u,3);expect(v.position[0]).toBeCloseTo(a+(x-a)*u,3);
  await timeline.press('End');
  await expect.poll(async()=>(await sample(frame)).fov).toBeCloseTo(40,3);
  await view(frame,studio.shots[1].lookAt,8);
  console.log('CAMERA_KEYS',v,await sample(frame));
  await openDrawer(main,'Camera keys');
  const takes=keys.locator('.director-named-takes');
  if(!await takes.evaluate(e=>e.open))await takes.locator('summary').click();
  await press(/^Queue range in Recording Director/);
  const director=()=>pages().find(p=>p.url().includes('?director='));
  await expect.poll(()=>!!director(),{timeout:25000}).toBe(true);
  const win=director(),panel=win.locator('.gs-director-cameras:visible');
  const canvas=win.locator('canvas[data-gs-director]:visible').first();
  const session=()=>invoke(main,'director_session',{projectId:id});
  const saved=await session();
  // Saved CameraShot vectors use f32. Director keeps f64 and allocates
  // fresh key ids. Require identical components at the project's precision.
  const key=({name,durationMs,cameraPosition,lookAt,fov,roll,easing})=>
    ({name,durationMs,cameraPosition:cameraPosition.map(Math.fround),lookAt:lookAt.map(Math.fround),fov,roll,easing});
  expect(saved.composition.shots.map(key)).toEqual(studio.shots.map(key));
  await expect(canvas).toBeVisible({timeout:30000});
  // The label wraps the select, so its full text also contains option names.
  const select=name=>panel.locator('label').filter({hasText:new RegExp('^\\s*'+name)}).locator('select');
  const choose=select('Camera');
  console.log('CAMERA_QUEUED',saved.composition.shots.map(s=>s.name));
  await choose.selectOption({label:'Turn'});
  await expect.poll(async()=>(await sample(canvas)).fov).toBeCloseTo(40,3);
  await view(canvas,studio.shots[1].lookAt,8);
  // Read the queued native composition as well as the rendered view.
  const transition=win.getByLabel('Camera transition',{exact:true});
  for(const easing of ['linear','smooth']){
    await transition.selectOption(easing);
    await expect.poll(async()=>(await session()).composition.shots[1].easing).toBe(easing);
    await expect(transition).toHaveValue(easing);
  }
  const scrub=win.getByLabel('Director timeline',{exact:true});
  await scrub.press('End');
  await expect.poll(async()=>(await session()).composition.playheadMs).toBe(6000);
  await scrub.press('Home');
  await expect.poll(async()=>(await session()).composition.playheadMs).toBe(0);
  const movement=select('Movement');
  const targets=select('Target');
  const object=project.scene.find(o=>Math.hypot(o.position[0]-x,o.position[1]-studio.shots[1].cameraPosition[1])>3);
  expect(object).toBeDefined();
  const target=object.id;
  await targets.selectOption(target);
  await expect.poll(async()=>(await session()).composition.target,{timeout:12000}).toBe(target);
  await expect(targets).toHaveValue(target);
  console.log('CAMERA_CONTROLS',target,'linear → smooth, 6000 → 0 ms');
  for(const mode of ['lookAt','follow','orbit']){
    await movement.selectOption(mode);
    await expect.poll(async()=>(await sample(canvas)).mode).toBe(mode);
    await view(canvas,object.position,8);
    console.log('CAMERA_TRACK',mode,object.name);
  }
  const start=await sample(canvas);
  await expect.poll(async()=>Math.hypot(...(await sample(canvas)).position.map((p,i)=>p-start.position[i]))).toBeGreaterThan(.01);
  const end=await sample(canvas);
  expect(end.position[2]).toBeCloseTo(start.position[2],4);
  await view(canvas,object.position,8);
  const radius=p=>Math.hypot(p[0]-object.position[0],p[1]-object.position[1]);
  expect(radius(end.position)).toBeCloseTo(radius(start.position),3);
  await choose.selectOption({label:'Approach'});
  await expect.poll(async()=>(await sample(canvas)).fov).toBeCloseTo(70,3);
  await view(canvas,studio.shots[0].lookAt,-4);
  const dock=win.getByRole('button',{name:'Dock back',exact:true});
  await dock.click();await expect.poll(()=>win.isClosed()).toBe(true);
  const docked=await session();
  expect(docked.id).toBe(saved.id);
  expect(docked.composition.shots).toEqual(saved.composition.shots);
  return {keys:studio.shots.length,time:v.time,fov:v.fov,x:v.position[0],target,orbit:[start.position,end.position],docked:true};
}
