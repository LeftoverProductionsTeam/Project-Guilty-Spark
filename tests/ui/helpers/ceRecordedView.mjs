// Compare a private, stationary Forerunner CE capture with its imported camera.
// Never change the viewport camera from the driver. Read its actual pose back.
import fs from 'node:fs/promises';
import path from 'node:path';
import {unzipSync} from 'node:zlib';
import {expect} from '@playwright/test';
import {Quaternion,Vector3} from 'three';
import {chooseTool,openDrawer} from './navigation.ts';

// docs/COMPATIBILITY_MATRIX.md, 84d702c3, D3D11 frame 300. The compiled
// scenarios have fresh project IDs. Compare the same view and sampled rays,
// not the old cache bytes, window size or an exact GPU screenshot hash.
const padBaseline={
  red:{game:[193.506,64.459,38.251],editor:[254.997,98.13,49.677],absoluteError:[61.491,33.746,14.808]},
  blue:{game:[79.451,85.046,191.856],editor:[123.759,129.578,254.175],absoluteError:[44.309,44.532,62.319]},
};

export function comparePadLighting(colour,{shot,comparison}){
  const before=padBaseline[colour];
  const {samples,meanGame,meanEditor,absoluteError}=comparison;
  const rgb=v=>Array.isArray(v)&&v.length===3&&v.every(c=>Number.isFinite(c)&&c>=0&&c<=255);
  if(!before||samples!==3387||!rgb(meanGame)||!rgb(meanEditor)||!rgb(absoluteError)||
    !Array.isArray(shot.eye)||shot.eye.length!==3||
    !(Math.hypot(shot.eye[0]-98.6586,shot.eye[1]+149.6533,shot.eye[2]-4.62)<.002)||
    !(Math.abs(shot.fov-48.1103)<.002)||!(shot.forward[2]<-.98))
    throw Error('Cannot compare '+colour+' lighting: expected the stationary CE landing pad camera and 3,387 matching rays.');
  const luma=([r,g,b])=>.2126*r+.7152*g+.0722*b;
  const average=([r,g,b])=>(r+g+b)/3;
  const gameDrift=Math.max(...meanGame.map((value,i)=>Math.abs(value-before.game[i])));
  // Require a change larger than 8-bit rounding and any observed shift in
  // the game reference. A darker image alone must not pass the RGB check.
  const margin=1+gameDrift;
  const rgbGain=average(before.absoluteError)-average(absoluteError);
  const brightnessGain=Math.abs(luma(before.editor)-luma(before.game))-Math.abs(luma(meanEditor)-luma(meanGame));
  return {colour,baseline:'84d702c3',margin,rgbGain,brightnessGain,improved:rgbGain>margin&&brightnessGain>margin};
}

// Independent readback of the camera and map identity only. The installed
// application must process the untouched file through its own importer.
function stationaryView(bytes,sha,pad){
  expect(bytes.toString('ascii',0,4)).toBe('HREC');
  expect(bytes.readUInt32LE(4)).toBe(2);
  let mapHash,rate;
  const frames=[];
  for(let at=8;at<bytes.length;){
    const type=bytes[at],size=bytes.readUInt32LE(at+1),packed=bytes.readUInt32LE(at+5);
    at+=9;
    const raw=bytes.subarray(at,at+packed);
    expect(raw.length).toBe(packed);
    const block=type===82?raw:unzipSync(raw,{maxOutputLength:16*1024*1024});
    expect(block.length).toBe(size);
    at+=packed;
    for(let i=0;i<size;){
      const kind=block[i],n=block.readUInt32LE(i+1);
      const body=block.subarray(i+5,i+5+n);
      if(body.length!==n)throw Error('Short HREC record');
      i+=5+n;
      if(kind===1)rate=body.readUInt16LE(4);
      if(kind===16){
        expect(body[0]).toBe(1);
        expect(mapHash).toBeUndefined();
        mapHash=body.subarray(-32).toString('hex');
      }
      if(kind===20&&n===44)frames.push({tick:body.readUInt32LE(),values:Array.from({length:10},(_,j)=>body.readFloatLE(4+4*j))});
    }
  }
  console.log('Recorded operator camera', {mapHash,rate,frames:frames.length,first:frames[0],last:frames.at(-1)});
  if(pad){
    expect(pad.expectedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(mapHash).toBe(pad.expectedHash);
  }else{
    // Independent hashlib readback of the pinned CE609 cache and its 256 KiB pieces.
    expect(sha).toBe('81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c');
    expect(mapHash).toBe('6488eb878876d553d95a78e2408a3065aabdb29c6d6101ab8b81965870873519');
  }
  const settled=frames.filter(f=>f.tick>=3*rate);
  expect(settled.length).toBeGreaterThan(30);
  const first=settled[0],last=settled.at(-1);
  expect(last.tick-first.tick).toBeGreaterThan(3*rate);
  const variation=Math.max(...settled.flatMap(f=>f.values.map((v,i)=>Math.abs(v-first.values[i]))));
  console.log('Stationary camera maximum drift',variation);
  expect(variation).toBeLessThan(.002);
  return {tick:first.tick,end:last.tick,frames:settled.length,variation,eye:first.values.slice(0,3),
    forward:first.values.slice(3,6),up:first.values.slice(6,9),fov:first.values[9]*180/Math.PI};
}

export async function reviewRecordedFrame({page,roots,sha,bmp,projectId,restart,state,pad}){
  const files=[];
  for(const dir of roots){
    for(const name of await fs.readdir(dir,{recursive:true}))
      if(name.toLowerCase().endsWith('.hrec')&&!pad?.reviewed.has(path.join(dir,name)))files.push(path.join(dir,name));
  }
  console.log('Private recordings',files.map(file=>path.basename(file)));
  expect(files).toHaveLength(1);
  const shot=stationaryView(await fs.readFile(files[0]),sha,pad);
  pad?.reviewed.add(files[0]);
  const stage=page.getByTestId('director-stage'),view=stage.locator('.world-layout:visible');
  const canvas=view.locator('.viewport canvas:visible').first();
  await expect(canvas).toBeVisible({timeout:30000});
  await openDrawer(page,'Camera keys');
  const box=page.locator('.director-shots:visible');
  for(const title of ['Take files','Forerunner camera takes']){
    const summary=box.getByText(title,{exact:true});
    await expect(summary).toBeVisible({timeout:6000});
    if(!await summary.evaluate(s=>s.parentElement.open))await summary.click({timeout:6000});
  }
  await box.locator('input[type=file][accept^=".hrec"]').setInputFiles(files[0]);
  await expect(box.getByLabel('Recorded view')).toBeVisible({timeout:8000});
  const select=box.getByLabel('Recorded view');
  const option=select.locator('option').filter({hasText:'Operator camera'}).first();
  await select.selectOption(await option.getAttribute('value'));
  const start=box.getByRole('spinbutton',{name:'Start tick',exact:true});
  const end=box.getByRole('spinbutton',{name:'End tick',exact:true});
  await start.fill(String(shot.tick));
  await end.fill(String(shot.end));
  await box.getByRole('button',{name:'Append camera take',exact:true}).click();
  const keys=page.getByRole('list',{name:'Camera keyframes',exact:true});
  await keys.getByRole('button').first().click({timeout:8000});
  await expect.poll(()=>canvas.evaluate(el=>JSON.parse(el.dataset.gsDirector??'null')?.preview)).toBe(true);
  await expect.poll(()=>view.evaluate(el=>+el.dataset.sourceShaders>0 && +el.dataset.sourceLightmaps>0 &&
    el.dataset.materialLoading==='false'&&el.dataset.pendingMaterials==='0'&&el.dataset.reflectionLoading==='false'),{timeout:60000}).toBe(true);
  const current=await canvas.evaluate(el=>({director:JSON.parse(el.dataset.gsDirector),camera:JSON.parse(el.dataset.gsCamera)}));
  console.log('Imported take',current);
  const q=new Quaternion(...current.camera.quaternion);
  expect(new Vector3(...current.camera.position).distanceTo(new Vector3(...shot.eye))).toBeLessThan(.001);
  expect(new Vector3(0,0,-1).applyQuaternion(q).distanceTo(new Vector3(...shot.forward))).toBeLessThan(.001);
  expect(new Vector3(0,1,0).applyQuaternion(q).distanceTo(new Vector3(...shot.up))).toBeLessThan(.001);
  expect(current.director.fov).toBeCloseTo(shot.fov,2);
  let lighting;
  if(pad){
    await expect.poll(()=>canvas.evaluate(el=>JSON.parse(el.dataset.gsObjectLighting??'null')?.pending),
      {timeout:60000}).toBe(false);
    lighting=await canvas.evaluate((el,id)=>{
      const state=JSON.parse(el.dataset.gsObjectLighting);
      return {source:state.sourceSha256,reason:state.reason,probes:state.sceneryProbes,
        light:state.lights.find(value=>value.id===id)};
    },pad.objectId);
    console.log('Scenery lighting',lighting);
  }
  const editor=await canvas.screenshot({scale:'css'});
  const comparison=await compareView(page,bmp,editor,pad?.seamX===undefined?null:padProjection(shot,pad.seamX));
  console.log('Paired material sample',comparison);
  const resources=await view.evaluate(el=>Object.fromEntries(['sourceShaders','compatibleShaders','sourceLightmaps',
    'sourceDetails','sourceCubes','reflectionIssues','pendingMaterials'].map(k=>[k,el.dataset[k]])));
  if(pad){
    expect(shot.forward[2]).toBeLessThan(-.98);
    const opposite=pad.colour==='blue'?'red':'blue';
    if(pad.seamX!==undefined){
      expect(comparison.halves).toHaveLength(2);
      for(const [index,views] of comparison.halves.entries()){
        const expected=index?opposite:pad.colour;
        expect(views).toHaveLength(2);
        for(const side of views){
          expect(side.samples).toBeGreaterThan(100);
          expect(side[expected]).toBeGreaterThan(side.samples*.5);
          expect(side[expected]).toBeGreaterThan(side[index?pad.colour:opposite]*3);
        }
      }
    }else for(const side of comparison.pad){
      expect(side[pad.colour]).toBeGreaterThan(side.samples*.10);
      expect(side[pad.colour]).toBeGreaterThan(side[opposite]*3);
    }
    expect(lighting.source).toBe(sha);
    expect(lighting.light?.scenerySamples).toBeGreaterThan(0);
    return {sha,shot,comparison,resources,lighting};
  }
  const save=async()=>{
    await page.keyboard.press('Control+s');
    await expect.poll(async()=>(await state(page,projectId)).history?.head.dirty).toBe(false);
    const project=(await state(page,projectId)).project;
    expect(project.source.sha256).toBe(sha);
    return {keys:project.studio.shots,takes:project.studio.cameraTakes};
  };
  const saved=await save();
  expect(saved.takes).toHaveLength(1);
  expect(saved.keys[0].id).toBe(saved.takes[0].firstShotId);
  expect(saved.keys.at(-1).id).toBe(saved.takes[0].lastShotId);
  console.log('Saved camera keys',saved.keys.length,resources);
  page=await restart();
  await chooseTool(page,'Map library');
  await page.locator('.map-card[data-project-id="'+projectId+'"]').click();
  await chooseTool(page,'Machinima');
  await openDrawer(page,'Camera keys');
  const reopened=page.getByRole('list',{name:'Camera keyframes',exact:true}).getByRole('button');
  await expect(reopened).toHaveCount(saved.keys.length);
  const project=(await state(page,projectId)).project;
  expect(project.studio.shots).toEqual(saved.keys);
  expect(project.studio.cameraTakes).toEqual(saved.takes);
  await page.keyboard.press('Control+z');
  await expect(reopened).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(reopened).toHaveCount(saved.keys.length);
  expect(await save()).toEqual(saved);
  return {sha,shot,comparison,resources,savedKeys:saved.keys.length};
}

// For a ray R from E, its position on the pad is E + R * (4-E.z)/R.z.
// R.z is negative. The coefficients below give the sign of world X
// relative to the split, independent of the player's compass direction.
export function padProjection({eye,forward,up,fov},seamX){
  if(!(forward[2]<-.98 && eye[2]>4 && fov>0 && fov<90 && Number.isFinite(seamX)))
    throw Error('Expected a downward recorded view above the pad.');
  const right=new Vector3(...forward).cross(new Vector3(...up)).normalize().toArray();
  const coefficient=v=>(eye[2]-4)*v[0]+(seamX-eye[0])*v[2];
  const scale=Math.tan(fov*Math.PI/360)/240;
  return {centre:coefficient(forward),dx:scale*coefficient(right),dy:-scale*coefficient(up)};
}

// Match perspective rays by vertical FOV and aspect. Omit the lower weapon,
// HUD, crosshair and screen borders. Report the error without a parity claim.
async function compareView(page,frame,editor,projection){
  const game=await fs.readFile(frame);
  expect(game.toString('ascii',0,2)).toBe('BM');
  const width=game.readInt32LE(18),height=game.readInt32LE(22);
  expect([width,Math.abs(height),game.readUInt16LE(28)]).toEqual([640,480,32]);
  const offset=game.readUInt32LE(10);
  expect(game.length).toBe(offset+640*480*4);
  return page.evaluate(async([game,editor,projection])=>{
    const images=[];
    for(const [i,data] of [game,editor].entries()){
      const image=await createImageBitmap(new Blob([Uint8Array.from(atob(data),ch=>ch.charCodeAt(0))],{type:i?'image/png':'image/bmp'}));
      const canvas=document.createElement('canvas');
      canvas.width=image.width;canvas.height=image.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0);image.close();
      images.push(ctx.getImageData(0,0,canvas.width,canvas.height));
    }
    const totals=[0,0,0,0,0,0],errors=[0,0,0],a=[],b=[];
    const counters=()=>images.map(()=>({samples:0,red:0,blue:0}));
    const pad=counters(),halves=projection?[counters(),counters()]:undefined;
    for(let y=112;y<339;y+=4)for(let x=99;x<525;x+=4){
      // Keep the original matched-camera mask for the brightness comparison.
      // A split pad needs rays on both sides even when its seam is diagonal.
      if(projection){
        if(x>350&&y>204||x>435&&y>165||Math.abs(x-320)<38&&Math.abs(y-240)<44)continue;
      }else if(x>260&&y>189 || x>405&&y>154)continue;
      const colors=images.map(({data,width,height})=>{
        const u=Math.floor(width*.5+(x+.5-320)*height/480),v=Math.floor((y+.5)*height/480);
        if(u<1||u>=width-1||v<1||v>=height-1)return;
        const rgb=[0,0,0];
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)
          for(let c=0;c<3;c++)rgb[c]+=data[4*((v+dy)*width+u+dx)+c]/9;
        return rgb;
      });
      if(colors.some(rgb=>!rgb))continue;
      let region=x>=120&&x<260&&y>=160&&y<320?pad:null;
      if(projection){
        const d=projection.centre+(x+.5-320)*projection.dx+(y+.5-240)*projection.dy;
        // Skip a narrow strip along the join so filtering cannot mix sides.
        region=Math.abs(d)>.015?halves[d<0?0:1]:null;
      }
      if(region)colors.forEach(([red,green,blue],i)=>{
        region[i].samples++;
        if(red>Math.max(green,blue)+24)region[i].red++;
        if(blue>Math.max(green,red)+24)region[i].blue++;
      });
      colors.flat().forEach((x,i)=>totals[i]+=x);
      for(let i=0;i<3;i++)errors[i]+=Math.abs(colors[0][i]-colors[1][i]);
      for(const [i,[r,g,b0]] of colors.entries())(i?b:a).push(.2126*r+.7152*g+.0722*b0);
    }
    const n=a.length,avg=x=>x.reduce((s,v)=>s+v,0)/n;
    const x=avg(a),y=avg(b),sa=Math.sqrt(avg(a.map(v=>(v-x)**2))),sb=Math.sqrt(avg(b.map(v=>(v-y)**2)));
    const correlation=avg(a.map((v,i)=>(v-x)*(b[i]-y)))/(sa*sb);
    const rounded=v=>Math.round(v*1000)/1000;
    if(n<500||!Number.isFinite(correlation))throw Error('Insufficient common visible surface');
    return {pad,halves,sizes:images.map(i=>[i.width,i.height]),samples:n,meanGame:totals.slice(0,3).map(v=>rounded(v/n)),
      meanEditor:totals.slice(3).map(v=>rounded(v/n)),absoluteError:errors.map(v=>rounded(v/n)),lumaCorrelation:rounded(correlation)};
  },[game.toString('base64'),editor.toString('base64'),projection]);
}
