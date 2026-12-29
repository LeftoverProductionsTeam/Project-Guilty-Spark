import {expect} from '@playwright/test';

// One Invader query for both the editor build and the independently staged mission ZIP.
const loadoutFields=['name','primary_weapon','primary_rounds_loaded','primary_rounds_reserved',
  'secondary_weapon','secondary_rounds_loaded','secondary_rounds_reserved',
  'starting_health_modifier','starting_shield_modifier','starting_fragmentation_grenade_count','starting_plasma_grenade_count'];
export const campaignProfileArgs=['-C','player_starting_profile',...loadoutFields.flatMap(key=>['-G','player_starting_profile[0].'+key])];
export function checkCampaignProfile(lines,expected){
  const [count,name,primary,loaded,reserve,secondary,secondLoaded,secondReserve,health,shields,frag,plasma]=lines;
  expect(count).toBe('1');
  const weapon=value=>value.replaceAll('\\','/').replace(/\.weapon$/i,'')||null;
  const number=value=>{
    expect(value.trim()).not.toBe('');
    expect(Number.isFinite(Number(value))).toBe(true);
    return Number(value);
  };
  const actual={name,primaryWeapon:weapon(primary),primaryLoaded:number(loaded),primaryReserved:number(reserve),
    secondaryWeapon:weapon(secondary),secondaryLoaded:number(secondLoaded),secondaryReserved:number(secondReserve),
    health:number(health),shields:number(shields),fragmentationGrenades:number(frag),plasmaGrenades:number(plasma)};
  expect(actual).toMatchObject({...expected,name:'gs_campaign_start',health:expect.closeTo(expected.health,5),shields:expect.closeTo(expected.shields,5)});
  return actual;
}


// Observe the installed exporter's actual Blob and filename. Cancel only
// the browser save step so the proof never writes to the user's Downloads.
// No app state, file contents or command responses are supplied by this probe.
export async function readExportPayload(page,button,filename,binary=false){
  await expect(button).toBeEnabled({timeout:20000});
  const probe=await page.evaluateHandle(()=>{
    const original=URL.createObjectURL;
    const blobs=new Map();
    let output;
    URL.createObjectURL=function(file){
      const url=original.call(URL,file);
      if(file instanceof Blob)blobs.set(url,file);
      return url;
    };
    const capture=event=>{
      const a=event.target;
      if(!(a instanceof HTMLAnchorElement)||!a.download||!a.href.startsWith('blob:'))return;
      event.preventDefault();
      output={filename:a.download,blob:blobs.get(a.href)};
    };
    document.addEventListener('click',capture,true);
    return {
      ready:()=>!!output,
      read:async bytes=>({filename:output?.filename,data:bytes?
        Array.from(new Uint8Array(await output.blob.arrayBuffer())):await output.blob.text()}),
      stop:()=>{
        document.removeEventListener('click',capture,true);
        URL.createObjectURL=original;
        blobs.clear();
      },
    };
  });
  try{
    await button.click({timeout:15000});
    await expect.poll(()=>probe.evaluate(handle=>handle.ready()),{timeout:30000}).toBe(true);
    const result=await probe.evaluate((handle,bytes)=>handle.read(bytes),binary);
    expect(result.filename).toBe(filename);
    expect(result.data?.length).toBeGreaterThan(100);
    return binary?Buffer.from(result.data):result.data;
  }finally{
    await probe.evaluate(handle=>handle.stop());
    await probe.dispose();
  }
}
