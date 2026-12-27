import { describe, expect, it } from 'vitest';
import { applyPickupSettings, pickupStartPlan, placePowerup, POWERUP_EFFECTS, createPowerup, duplicatePowerup, pickupFileMatches, validatePowerups } from './powerups';
describe('custom native power-ups', () => {
  it('copies only chosen settings to the selected matching pickups without changing placements or modes',()=>{
    const source=createPowerup([0,0,0]);
    const peer=createPowerup([1,2,3]);
    peer.pickupModes=['king'];peer.facingDegrees=35;peer.levitate=false;
    peer.modelTag='custom/boost.gbxmodel';peer.pickupSound='custom/ring.sound';
    const other=createPowerup([3,3,3]);
    const health=placePowerup([],'health',[4,3,3]);
    const items=[source,peer,other,health];
    source.durationSeconds=4;source.respawnSeconds=9;
    const ids=new Set([peer.id,health.id,source.id]);
    const before=structuredClone(items);
    const timed=applyPickupSettings(items,source.id,['respawnSeconds','durationSeconds'],ids);
    expect(timed[1]).toEqual({...peer,durationSeconds:4,respawnSeconds:9});
    for(const i of [0,2,3])expect(timed[i]).toBe(items[i]);
    expect(items).toEqual(before);
    const reset=applyPickupSettings(timed,source.id,['modelTag','pickupSound'],ids);
    expect(reset[1]).toEqual({...timed[1],modelTag:null,pickupSound:null});
    expect(validatePowerups(reset)).toEqual([]);
    source.effect=peer.effect='overshield';
    expect(applyPickupSettings(items,source.id,['durationSeconds'],ids)[1]).toBe(peer);
    expect(()=>applyPickupSettings(items,'stale',['pickupSound'],ids)).toThrow(/Select a pickup/);
  });
  it('merges shared start modes, skips occupied slots and leaves the other team untouched',()=>{
    const source=createPowerup([0,0,0]);
    const used={...createPowerup([2,0,0]),pickupModes:['ctf']};
    const start=(team:number,x:number,...gameModes:string[])=>({team,position:[x,0,0] as [number,number,number],gameModes});
    const starts=[start(0,0,'allGames'),start(0,2,'ctf','race'),start(0,2,'teamSlayer','race'),start(1,3,'allGames')];
    const plan=pickupStartPlan(source,[source,used],starts,0);
    expect(plan).toEqual([{position:[2,0,0],pickupModes:['race','slayer']}]);
    expect(pickupStartPlan(source,[source,used],starts,null)[1].pickupModes).toEqual(['allGames']);
    expect(pickupStartPlan(source,[source,used,{...source,...plan[0]}],starts,0)).toEqual([]);
    source.pickupModes=['king'];
    expect(pickupStartPlan(source,[source,used],starts,null)).toEqual([{position:[3,0,0],pickupModes:['king']}]);
  });
  it('places every shelf effect and copies the exact selected pickup independently', () => {
    const items=POWERUP_EFFECTS.map(({value})=>placePowerup([],value,[1,2,3]));
    expect(items.map(item=>item.effect)).toEqual(POWERUP_EFFECTS.map(e=>e.value));
    const source=items[2];
    Object.assign(source,{name:items[0].name,pickupModes:['race'],modelTag:'pickups/kit.gbxmodel',
      pickupSound:'pickups/heal.sound',respawnSeconds:42,facingDegrees:90,levitate:false});
    const choice='copy:'+source.id;
    const copy=placePowerup(items,choice,[7,8,9]);
    expect(copy).toEqual({...source,name:source.name+' copy',position:[7,8,9],id:expect.any(String)});
    expect(validatePowerups([...items,copy])).toEqual([]);
    copy.pickupModes!.push('ctf');
    expect(source.pickupModes).toEqual(['race']);
    expect(source.position).toEqual([1,2,3]);
    expect(()=>placePowerup([],choice,[0,0,0])).toThrow(/no longer/);
    expect(()=>placePowerup([],'unknown',[0,0,0])).toThrow(/supported/);
  });
  it('keeps independent recipe positions and rejects duplicate identities and escaping tags', () => {
    const position: [number, number, number] = [1, 2, 3],
      a = createPowerup(position),
      b = createPowerup(position);
    a.position[0] = 10;
    expect(b.position).toEqual([1, 2, 3]);
    expect(position).toEqual([1, 2, 3]);
    expect(validatePowerups([a, b])).toEqual([]);
    expect(validatePowerups([a, a])).not.toEqual([]);
    expect(validatePowerups([{ ...a, modelTag: '../private.gbxmodel' }])).not.toEqual([]);
  });
  it('duplicates a positioned pickup with an independent transform and bounded name',()=>{
    const item={...createPowerup([2,4,6]),name:'星'.repeat(26),facingDegrees:45,pickupSound:'audio/pickup.sound'};
    const copy=duplicatePowerup(item,.5);
    expect(copy.id).not.toBe(item.id);
    expect(copy.position).toEqual([2.5,4,6]);
    expect(copy.facingDegrees).toBe(45);
    expect(copy.pickupSound).toBe(item.pickupSound);
    expect(validatePowerups([item,copy])).toEqual([]);
    copy.position[2]=4;
    expect(item.position).toEqual([2,4,6]);
  });
  it('keeps legacy all-games pickups and independent native mode filters',()=>{
    const item=createPowerup();
    expect(validatePowerups([item])).toEqual([]);
    for(const pickupModes of [[],['campaign'],['king','king'],['allGames','ctf'],['king','ctf','slayer','oddball','race']])
      expect(validatePowerups([{...item,pickupModes}])).not.toEqual([]);
    item.pickupModes=['ctf','oddball','king','race'];
    const copy=duplicatePowerup(item);
    copy.pickupModes?.pop();
    expect(item.pickupModes).toHaveLength(4);
    expect(validatePowerups([item,copy,{...createPowerup(),pickupModes:['allGames']}])).toEqual([]);
  });
  it('filters kit files before limiting results and keeps the complete tag path',()=>{
    const tags:[string,string][]=Array.from({length:108},(_,i)=>['snd!','audio/test'+i+'.sound']);
    tags.push(['mode','objects/example.model'],['mod2','objects/alternate.gbxmodel'],['snd!','../outside.sound'],
      ['lsnd','ambience.sound_looping'],['snd!','mismatch.model']);
    expect(pickupFileMatches(tags,'sound','').more).toBe(true);
    expect(pickupFileMatches(tags,'sound','',1)).toEqual({files:tags.slice(40,80).map(([,file])=>file),more:true});
    expect(pickupFileMatches(tags,'sound','',2)).toEqual({files:tags.slice(80,108).map(([,file])=>file),more:false});
    expect(pickupFileMatches(tags,'sound','AUDIO\\test107')).toEqual({files:['audio/test107.sound'],more:false});
    expect(pickupFileMatches(tags,'sound','outside').files).toEqual([]);
    expect(pickupFileMatches(tags,'model','').files).toEqual(['objects/example.model','objects/alternate.gbxmodel']);
  });
  it('checks the native byte limit and safe filenames for both typed and browsed tags',()=>{
    const item=createPowerup();
    const boundary='星'.repeat(78)+'.sound';
    expect(validatePowerups([{...item,pickupSound:boundary}])).toEqual([]);
    const rejected=['x'+boundary,'audio/.sound','COM1.sound','nul/test.sound','foo./test.sound','bad?/test.sound'];
    for(const pickupSound of rejected)expect(validatePowerups([{...item,pickupSound}])).not.toEqual([]);
    const tags:[string,string][] = rejected.map(file=>['snd!',file]);
    tags.push(['snd!',boundary],['mod2','wrong.model'],['mode','wrong.gbxmodel'],['mode','objects\\good.MODEL']);
    expect(pickupFileMatches(tags,'sound','').files).toEqual([boundary]);
    expect(pickupFileMatches(tags,'model','').files).toEqual(['objects/good.MODEL']);
  });
  it('accepts real model and sound dependencies while rejecting nonfinite timing and incomplete paths', () => {
    const p = createPowerup();
    expect(
      validatePowerups([
        {
          ...p,
          modelTag: 'powerups/over shield/over shield.gbxmodel',
          pickupSound: 'sound/sfx/pickup.sound',
        },
      ]),
    ).toEqual([]);
    for (const patch of [
      { durationSeconds: NaN },
      { respawnSeconds: 2.5 },
      { modelTag: 'powerups/' },
      { position: [Infinity, 0, 0] as [number, number, number] },
    ])
      expect(validatePowerups([{ ...p, ...patch }])).not.toEqual([]);
  });
});
