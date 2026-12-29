import {exportHaloCeMission,exportHaloCeTransport,readNativeTransportSource,recoveredCampaignMission,composeRecoveredCampaignMission,haloSourceDeclarations,readRecoveredMissionSource} from './haloScript';
import {saveVolumeZones,zoneGroupKey,validateVolumeZones,pastePlacementOptions,saveVolumeItems,prepareSavedVolume,prepareForgePaste,applyForgePaste} from './forgeClipboard';
import {historyReducer,initialHistory} from './editor';
import {workshopRoomContents,applyWorkshopSet} from './forge';
import {boxBrush,saveVolumePrefab,tunnelDefaults,transformWorkshopSet} from './bspWorkshop';
import {setWaveSupply,waveSupplyOwners,removeLogicReferences} from './nativeLogic';
import {useMapSpawnZones,editWaveTimeline,transformWorkshopZones,nativeZoneAssignments} from './firefight';
import { describe, expect, it, assert } from 'vitest';
import {emptyCreatorStudio} from './creatorStudio';
import { exportProjectFirefight, importSurvivalRules, reviewWaveEvents, exportHaloCeFirefight, reviseSurvivalRules, updatePreparedSurvival, firefightSourceIssue, attachNativeFirefightRound, exportHaloCeFirefightRound, exportPlannedFirefightRound, nativeRoundBinding, nativeSoloFirefightRules } from './haloScript';
import type { Project } from './types';
import { encounterPreset,applyEncounter,wavePopulation,resizeFirefightWaves,defaultNativePlayerProfile, type FirefightConfig } from './firefight';
export function nativeRoundFixture():FirefightConfig {
  return {schemaVersion:1,title:'Native round',sourceSha256:null,seed:1,playerCount:1,teamLives:1,allowRevives:false,
    rounds:1,endless:false,preparationMs:1000,countdownMs:1000,intermissionMs:1000,spawnIntervalMs:500,
    spawnTimeoutMs:5000,stuckTimeoutMs:60000,maxSpawnAttempts:1,maxAlive:4,maxTotalPerWave:4,
    difficultyStepPercent:0,extraPlayerCountPercent:0,startingEquipment:[],replenishAmmoEachWave:false,supplyDropTags:[],nativePlayerProfile:defaultNativePlayerProfile(),
    enemies:[{id:'elite',name:'Elite',actorVariantPath:'characters/elite/elite',points:125}],
    spawnZones:[{id:'first',position:[94,-155,0.2],radius:1,enabled:true}],
    waves:[{id:'first',name:'First wave',boss:false,scoreMultiplierMilli:1000,groups:[{enemyId:'elite',count:2}]},
      {id:'second',name:'Second wave',boss:false,scoreMultiplierMilli:2000,groups:[{enemyId:'elite',count:3}]}]};
}
describe('opt-in native Firefight round source',()=>{
  it('refuses independent campaign population overrides on controller-owned wave plans',()=>{
    const rules=nativeRoundFixture();rules.sourceSha256='a'.repeat(64);
    const encounters=rules.waves.flatMap((wave,index)=>wave.groups.map(group=>({name:'wave_'+index,actorPath:'characters/elite/elite',
      position:[0,0,0] as [number,number,number],startActive:false,count:group.count,spacing:.75})));
    expect(()=>exportPlannedFirefightRound({kind:'appendEncounters',sourceRules:rules,
      encounters:encounters.map((entry,index)=>index===0?{...entry,difficulty:{normal:1,insane:2}}:entry)},'manual')).toThrow(/independent difficulty/);
  });
  it('owns exact encounters, waits for actual spawns and deaths, and provides bounded restart/score state',()=>{
    const out=exportHaloCeFirefightRound(nativeRoundFixture());
    expect(out.activation).toBe('(set gs_ff_start true)');
    expect(out.scenarioType).toBe('singleplayer');
    expect(out.content).toContain('(script continuous gs_firefight');
    expect(out.content).toContain('(sleep_until (or (= (ai_living_count gs_w01_g01) 2) (<= (unit_get_health gs_ff_player) 0)) 1 150)');
    expect(out.content).toContain('(set gs_ff_score (+ gs_ff_score 250))');
    expect(out.content).toContain('(set gs_ff_score (+ gs_ff_score 750))');
    expect(out.content).toContain('(ai_force_active gs_w01_g01 true)');
    expect(out.content).toContain('(ai_force_active gs_w02_g01 false)');
    expect(out.content).toContain('(set gs_ff_cleared (+ gs_ff_cleared 3))');
    expect(out.content).toContain('(set gs_ff_score 0)');
    expect(out.content).toContain('(set gs_ff_player (unit (list_get (players) 0)))');
    expect(out.content).toContain('(unit_get_health gs_ff_player)');
    expect(out.content.slice(out.content.indexOf('(script static void gs_wave_01'),out.content.indexOf('(script continuous gs_firefight'))).not.toContain('(players)');
    expect(out.content).toContain('(set gs_ff_state 5)');
    expect(out.content).not.toMatch(/unit_kill|ai_kill|damage_object|ai_erase_all|cheat/);
    expect(out.dependencies).toContain('starting_profile:gs_firefight_start');
    expect(out.dependencies).toContain('weapon:weapons/pistol/pistol');
    expect(out.generatedOnly).toBe(true);
  });
  it('captures encounter units before combat and cleans their corpses without deleting players or unrelated objects',()=>{
    const out=exportHaloCeFirefightRound(nativeRoundFixture());
    const source=out.content;
    expect(source).toContain('(global object_list gs_ff_units_w01_g01 (ai_actors gs_w01_g01))');
    const wave=source.slice(source.indexOf('(script static void gs_wave_01'),source.indexOf('(script static void gs_wave_02'));
    const placed=wave.indexOf('(ai_place gs_w01_g01)');
    const captured=wave.indexOf('(set gs_ff_units_w01_g01 (ai_actors gs_w01_g01))');
    const ready=wave.indexOf('(sleep_until (or (= (ai_living_count gs_w01_g01) 2) (<= (unit_get_health gs_ff_player) 0))');
    const combat=wave.indexOf('(sleep_until (or (= (ai_living_count gs_w01_g01) 0)');
    for(const index of [placed,captured,ready,combat])expect(index).toBeGreaterThanOrEqual(0);
    expect(placed).toBeLessThan(captured);expect(captured).toBeLessThan(ready);expect(ready).toBeLessThan(combat);
    const cleanup=source.slice(source.indexOf('(script static void gs_ff_clean_w01_g01'),source.indexOf('(script static void gs_ff_clean_w02_g01'));
    expect(cleanup.indexOf('(list_get gs_ff_units_w01_g01 1)')).toBeLessThan(cleanup.indexOf('(list_get gs_ff_units_w01_g01 0)'));
    expect(cleanup).toContain('(ai_erase gs_w01_g01)');
    expect(cleanup).not.toMatch(/players|gs_ff_player|object_destroy_all|containing|by_definition/);
    expect(source).toContain('(if (= gs_ff_state 3) (sleep 60))');
    expect(source.match(/\(gs_ff_clean_w01_g01\)/g)).toHaveLength(2);
    expect(out.warnings.some(w=>w.includes('corpses'))).toBe(true);
  });
  it('keeps the authored preparation, spawn timeout and wave deadline in the native controller',()=>{
    const rules={...nativeRoundFixture(),nativeHudMessages:true,preparationMs:2000,countdownMs:3000,
      spawnTimeoutMs:9000,stuckTimeoutMs:120000};
    const {content:source,hudMessages}=exportHaloCeFirefightRound(rules);
    expect(hudMessages).toContainEqual({name:'gs_ff_timed_out',text:'Wave timed out. Pause to restart.'});
    expect(source).toContain('(sleep_until (<= (unit_get_health gs_ff_player) 0) 1 150)');
    expect(source).toContain('(sleep_until (or (= (ai_living_count gs_w01_g01) 2) (<= (unit_get_health gs_ff_player) 0)) 1 270)');
    expect(source).toContain('(sleep_until (or (= (ai_living_count gs_w01_g01) 0) (<= (unit_get_health gs_ff_player) 0)) 1 3600)');
    expect(source).toContain('(if (= gs_ff_failure 4) (hud_set_help_text gs_ff_timed_out))');
  });
  it('exports custom HUD lines with automatic score and rejects malformed entries',()=>{
    const config={...nativeRoundFixture(),nativeHudMessages:true,hudReady:'  Ready up  '};
    config.waves[0].hudMessage='Hold the entrance';
    const lines=exportHaloCeFirefightRound(config).hudMessages!;
    expect(lines).toContainEqual({name:'gs_ff_ready',text:'Ready up'});
    expect(lines).toContainEqual({name:'gs_ff_wave_1',text:'Hold the entrance'});
    expect(lines.some(line=>line.name==='gs_ff_score_0')).toBe(true);
    expect(()=>exportHaloCeFirefightRound({...config,hudVictory:'bad=key'})).toThrow(/HUD messages/);
  });
  it('shows the final score only on a matching native victory, across rounds',()=>{
    const rules={...nativeRoundFixture(),nativeHudMessages:true,rounds:2};
    expect(exportHaloCeFirefightRound(rules).content).not.toContain('gs_ff_victory_score');
    const enabled={...rules,showVictoryScore:true,hudVictory:'All clear!'};
    const result=exportHaloCeFirefightRound(enabled);
    expect(result.content).toContain('(if (= gs_ff_state 4) (if (= gs_ff_score 2000) (hud_set_help_text gs_ff_victory_score) (hud_set_help_text gs_ff_victory)))');
    expect(result.hudMessages).toContainEqual({name:'gs_ff_victory_score',text:'All clear! Team score: 2000'});
    expect(()=>exportHaloCeFirefightRound({...enabled,hudVictory:'X'.repeat(100)})).toThrow(/Shorten/);
    expect(exportHaloCeFirefightRound({...enabled,nativeHudMessages:false}).content).not.toContain('gs_ff_victory_score');
  });
  it('refuses rules it cannot implement rather than silently dropping them',()=>{
    const config=nativeRoundFixture();
    for(const patch of [{playerCount:2},{teamLives:5},{allowRevives:true},{difficultyStepPercent:25},
      {extraPlayerCountPercent:50},{startingEquipment:['weapons/pistol']},{supplyDropTags:['weapons/pistol']},
      {replenishAmmoEachWave:true},{spawnTimeoutMs:0},{stuckTimeoutMs:NaN},{preparationMs:600000,countdownMs:600000},{endless:true}])
      expect(()=>exportHaloCeFirefightRound({...config,...patch})).toThrow();
  });
  it('refuses duplicate identities, invalid or overflowing native score',()=>{
    const config=nativeRoundFixture();
    expect(()=>exportHaloCeFirefightRound({...config,enemies:[...config.enemies,...config.enemies]})).toThrow(/Duplicate/);
    for(const points of [-1,NaN,100001])expect(()=>exportHaloCeFirefightRound({...config,enemies:[{...config.enemies[0],points}]})).toThrow(/points/);
    expect(()=>exportHaloCeFirefightRound({...config,rounds:32,waves:Array.from({length:32},()=>({...config.waves[0],groups:[{enemyId:'elite',count:4}],scoreMultiplierMilli:10000})),enemies:[{...config.enemies[0],points:100000}]})).toThrow(/long range/);
  });
});

describe('native round attachment to existing source document',()=>{
  const project=()=>({firefight:nativeRoundFixture(),quickForge:{gameMode:'firefight',runtimeId:'haloCustomEdition',logic:{schemaVersion:1,triggers:[],devices:[],rules:[],handwrittenSources:[{filename:'original.hsc',content:'; original manual source'}]}}}) as unknown as Project;
  it('keeps native map pickups attached to the chosen survival wave',()=>{
    for(const mode of ['firefight','zombie'] as const){
      const input=project(),doc=input.quickForge!;
      doc.gameMode=mode;
      doc.placements=Array.from({length:17},(_,i)=>({
        id:'p'+i,name:'Pickup '+i,tagId:null,tagClass:i?'weap' as const:'eqip' as const,
        tagPath:i?'weapons/pistol/pistol':'powerups/health',sourceProjectId:null,sourceSha256:null,
        position:[i,0,0] as [number,number,number],rotation:[0,0,0] as [number,number,number],
        team:0,respawnSeconds:0,locked:false,visible:true
      }));
      const assigned=setWaveSupply(input,doc.placements.map(p=>p.id),'first');
      assert.throws(()=>setWaveSupply(assigned,['p0','gone'],'second'),/unlocked/);
      assert.equal(waveSupplyOwners(assigned.quickForge!).get('p0')!.wave,1);
      assert.equal(doc.logic!.rules.length,0);
      assert.deepEqual(assigned.quickForge!.logic!.rules.map(r=>r.actions.length),[16,1]);
      assert.deepEqual(assigned.quickForge!.logic!.rules[0].event,{kind:'waveCleared',wave:1});
      const four=editWaveTimeline(assigned,{...assigned.firefight!,rounds:4,setCount:2});
      const later=setWaveSupply(four,['p0','p1'],'first',3);
      assert.equal(later.quickForge!.logic!.rules.length,3);
      assert.equal(waveSupplyOwners(later.quickForge!).get('p2')!.round,1);
      assert.throws(()=>setWaveSupply(later,'p1','first',5),/current native plan/);
      assert.throws(()=>editWaveTimeline(later,{...four.firefight!,rounds:2}),/round 3/);
      const changed=editWaveTimeline(later,{...later.firefight!,waves:[...later.firefight!.waves].reverse()});
      const reloaded=JSON.parse(JSON.stringify(attachNativeFirefightRound(changed))) as Project;
      const third=waveSupplyOwners(reloaded.quickForge!).get('p0')!;
      assert.equal(third.round,3);
      assert.equal(third.wave,2);
      assert.match(reloaded.quickForge!.logic!.handwrittenSources![1].content,/\(set gs_ff_round 3\)/);
      const restored=setWaveSupply(reloaded,['p0','p1'],'first',1);
      assert.equal(editWaveTimeline(restored,{...restored.firefight!,rounds:2}).firefight.rounds,2);
      const moved=setWaveSupply(assigned,'p0','second');
      const reversed=editWaveTimeline(moved,{...moved.firefight!,waves:[...moved.firefight!.waves].reverse()});
      const saved=JSON.parse(JSON.stringify(attachNativeFirefightRound(reversed))) as Project;
      const level=saved.quickForge!,owners=waveSupplyOwners(level);
      assert.equal(owners.get('p0')!.wave,1);
      assert.equal(owners.get('p1')!.wave,2);
      assert.match(level.logic!.handwrittenSources![1].content,/\(set gs_ff_state 3\)/);
      assert.equal(level.logic!.handwrittenSources![0].content,'; original manual source');
      assert.throws(()=>editWaveTimeline(saved,resizeFirefightWaves(saved.firefight!,1)),/reassign/);
      const cleared=setWaveSupply(saved,'p0','');
      assert.equal(cleared.quickForge!.logic!.rules.length,2);
      const remaining=removeLogicReferences(level,new Set(['p1','p16']))!;
      assert.deepEqual(remaining.rules.map(r=>r.actions.length),[14,1]);
      const manual=structuredClone(saved);
      manual.quickForge!.logic!.rules[0].id='original';
      assert.throws(()=>setWaveSupply(manual,['p0','p1'],'second'),/Logic/);
      assert.equal(waveSupplyOwners(manual.quickForge!).get('p0')!.wave,1);
      level.logic!.rules[0].actions.unshift({kind:'delay',seconds:2});
      assert.throws(()=>setWaveSupply(saved,'p1','second'),/Logic/);
      assert.throws(()=>setWaveSupply(saved,'p0','missing'),/unique wave/);
    }
  });
  it('reuses match outcomes across survival maps independently of the wave count',async()=>{
    const source=project(),target=project();
    source.id='won';target.id='won-again';
    for(const p of [source,target]){
      const doc=p.quickForge!;
      doc.geometry=[];doc.objectives=[];doc.spawns=[];
      doc.materials=[{id:'floor',name:'Floor',shaderPath:'metal',color:[1,1,1]}];
      doc.workshop={schemaVersion:1,brushes:[],portals:[]};
      doc.placements=['mach','weap'].map((type,i)=>({
        id:'item'+i,name:'Reward '+i,tagId:null,tagClass:type as 'mach'|'weap',
        tagPath:(i?'weapons/pistol':'devices/gate')+(p===target?'_local':''),
        sourceProjectId:null,sourceSha256:null,position:[i,0,0] as [number,number,number],
        rotation:[0,0,0] as [number,number,number],team:0,respawnSeconds:0,locked:false,visible:true
      }));
    }
    const doc=source.quickForge!;
    doc.workshop!.brushes.push(boxBrush('exit','space',[-4,-4,0],[4,4,4],'floor'));
    doc.logic!.devices.push({placementId:'item0',powered:true,initialPosition:0});
    doc.logic!.rules.push({id:'won',name:'Open exit',enabled:true,once:true,event:{kind:'survivalEnded',victory:true},
      actions:[{kind:'devicePosition',targetId:'item0',value:1},{kind:'releaseSupplies',targetId:'item1'}]},
      {id:'lost',name:'Power down',enabled:true,once:true,event:{kind:'survivalEnded',victory:false},
      actions:[{kind:'devicePower',targetId:'item0',value:0}]});
    const room=saveVolumePrefab(doc,'exit');
    room.items=saveVolumeItems(source,['item0','item1'],true);
    assert.equal(room.items.wiring!.rules.length,2);
    target.quickForge!.gameMode='zombie';
    target.firefight=resizeFirefightWaves(target.firefight!,1);
    const assets=new Map(pastePlacementOptions(target,room.items).map(row=>[row.key,row.alternatives[0][0]] as const));
    const options={tunnel:tunnelDefaults,prefabs:[room]};
    const placed=await prepareSavedVolume(target,room,[10,4,2],'floor',options,{assets,wire:true});
    const edited=editWaveTimeline({...target,quickForge:placed.document},resizeFirefightWaves(target.firefight,3));
    const rebuilt=attachNativeFirefightRound(edited);
    const logic=rebuilt.quickForge!.logic!;
    assert.deepEqual(logic.rules.map(r=>r.event),doc.logic!.rules.map(r=>r.event));
    assert.deepEqual(logic.rules[0].actions,[{kind:'devicePosition',targetId:placed.itemIds[0],value:1},{kind:'releaseSupplies',targetId:placed.itemIds[1]}]);
    const hsc=logic.handwrittenSources!.find(s=>s.filename==='gs_firefight.hsc')!.content;
    assert.match(hsc,/\(set gs_ff_state 4\)/);
    assert.match(hsc,/\(set gs_ff_state 5\)/);
    target.quickForge!.gameMode='campaign';
    assert.match(String(await prepareSavedVolume(target,room,[10,4,2],'floor',options,{assets,wire:true}).catch(String)),/Survival outcomes/);
  });
  it('schedules survival doors, transfers one gate independently and preserves authored controls',async()=>{
    const input=project(),doc=input.quickForge!;
    input.id='gates';input.firefight!.rounds=3;
    doc.geometry=[];doc.objectives=[];doc.spawns=[];
    doc.materials=[{id:'floor',name:'Floor',shaderPath:'metal',color:[1,1,1]}];
    doc.workshop={schemaVersion:1,brushes:[boxBrush('hall','space',[-4,-4,0],[4,4,4],'floor')],portals:[]};
    doc.placements=Array.from({length:17},(_,i)=>({
      id:'d'+i,name:'Gate '+i,tagId:null,tagClass:'mach' as const,
      tagPath:'devices/door',sourceProjectId:null,sourceSha256:null,
      position:[i,0,0] as [number,number,number],rotation:[0,0,0] as [number,number,number],
      team:0,respawnSeconds:0,locked:false,visible:true
    }));
    const scheduled=setWaveSupply(input,doc.placements.map(p=>p.id),'second',3,true);
    const level=scheduled.quickForge!;
    assert.deepEqual(level.logic!.rules.map(r=>r.actions.length),[16,1]);
    assert.equal(level.logic!.devices.length,17);
    assert.equal(doc.logic!.devices.length,0);
    assert.ok(level.logic!.devices.every(d=>d.powered&&d.initialPosition===0));
    const remaining=removeLogicReferences(level,new Set(['d0','d16']))!;
    assert.deepEqual(remaining.rules.map(r=>r.actions.length),[15]);
    const restored=JSON.parse(JSON.stringify(scheduled)) as Project;
    const gate=setWaveSupply(restored,'d1','first',1,true);
    assert.equal(waveSupplyOwners(gate.quickForge!,true).get('d1')?.wave,1);
    assert.equal(waveSupplyOwners(gate.quickForge!,true).get('d2')?.round,3);
    const room=saveVolumePrefab(level,'hall');
    room.items=saveVolumeItems(scheduled,['d0'],true);
    const target=project();
    target.id='target';
    target.quickForge={...doc,gameMode:'zombie',workshop:{schemaVersion:1,brushes:[],portals:[]},
      placements:[{...doc.placements[0],id:'local',tagPath:'devices/local_door'}]};
    const assets=new Map(pastePlacementOptions(target,room.items).map(row=>[row.key,row.alternatives[0][0]] as const));
    const drop=await prepareSavedVolume(target,room,[10,4,2],'floor',{tunnel:tunnelDefaults,prefabs:[room]},
      {assets,wire:true,waves:new Map([['3:2',{round:1,wave:1}]])});
    const owner=waveSupplyOwners(drop.document,true).get(drop.itemIds[0]);
    assert.ok(owner&&!owner.custom&&owner.wave===1&&owner.round===1);
    assert.deepEqual(drop.document.logic!.rules[0].actions,[{kind:'devicePosition',targetId:drop.itemIds[0],value:1}]);
    const removed=setWaveSupply({...target,quickForge:drop.document},drop.itemIds[0],'',1,true);
    assert.equal(removed.quickForge!.logic!.rules.length,0);
    assert.equal(removed.quickForge!.logic!.devices.length,1);
    doc.logic!.devices.push({placementId:'d0',powered:true,initialPosition:0,positionControlId:'button'});
    assert.throws(()=>setWaveSupply(input,['d1','d0'],'first',1,true),/Logic/);
    assert.equal(doc.logic!.rules.length,0);
    level.logic!.rules[0].actions.unshift({kind:'delay',seconds:2});
    assert.throws(()=>setWaveSupply(scheduled,'d0','first',1,true),/Logic/);
  });
  it('uses map positions in the exported encounter plan for fixed and automatic groups',()=>{
    const base=project();base.history=[];
    const local=base.firefight!.spawnZones;
    local[0].enabled=false;
    local.push({id:'gate',position:[9,4,1],enabled:true,radius:3,facingDegrees:90},
      {id:'ridge',position:[4,2,1],enabled:true,radius:2,facingDegrees:-90});
    const incoming=nativeRoundFixture();
    incoming.waves[0].groups[0].spawnZoneId='first';
    expect(()=>useMapSpawnZones(incoming,local,new Map())).toThrow(/destination/);
    expect(()=>useMapSpawnZones(incoming,local,new Map([['first','first']]))).toThrow(/destination/);
    const rules=useMapSpawnZones(incoming,local,new Map([['first','gate']]));
    expect(rules.waves[1].groups[0].spawnZoneId).toBeUndefined();
    expect(incoming.waves[0].groups[0].spawnZoneId).toBe('first');
    const changed=importSurvivalRules(base,rules,new Map());
    const prepared=attachNativeFirefightRound(changed.project);
    const plan=exportProjectFirefight(JSON.parse(JSON.stringify(prepared))).scenarioPlan!;
    expect(plan.encounters.map(e=>e.zone)).toEqual([
      {number:2,position:[9,4,1],radius:3,facingDegrees:90},
      {number:3,position:[4,2,1],radius:2,facingDegrees:-90}]);
  });
  it('matches imported waves explicitly and preserves linked actions through Undo',()=>{
    const base=project();base.history=[];
    base.quickForge!.logic!.rules.push(...[1,2].map(wave=>({id:'gate'+wave,name:'Gate '+wave,enabled:true,once:true,
      event:{kind:'waveCleared' as const,wave},actions:[{kind:'devicePosition' as const,targetId:'door'+wave,value:1 as const}]})));
    const ready=attachNativeFirefightRound(base);
    const next=structuredClone(base.firefight!);
    next.waves.reverse();next.waves[0].id='replacement';
    const matches=reviewWaveEvents(ready,next);
    expect(matches.map(row=>row.target.wave)).toEqual([2,0]);
    const targets=new Map(matches.map(row=>[row.key,row.target]));
    expect(()=>importSurvivalRules(ready,next,targets)).toThrow(/Gate 2/);
    targets.set('1:2',{round:1,wave:2});
    expect(()=>importSurvivalRules(ready,next,targets)).toThrow(/separate/);
    targets.set('1:2',{round:1,wave:1});
    const change=importSurvivalRules(ready,next,targets);
    expect(change.warning).toBeUndefined();
    const doc=change.project.quickForge!;
    expect(doc.logic!.rules.map(r=>r.event)).toEqual([2,1].map(wave=>({kind:'waveCleared',wave})));
    expect(doc.logic!.rules.map(r=>r.actions)).toEqual(ready.quickForge!.logic!.rules.map(r=>r.actions));
    const history=historyReducer(historyReducer(initialHistory,{type:'load',project:ready}),{type:'edit',project:change.project,description:'Import rules'});
    expect(historyReducer(history,{type:'undo'}).current).toEqual(ready);
    expect(JSON.parse(JSON.stringify(change.project)).quickForge.logic.rules).toEqual(doc.logic!.rules);
  });
  it('keeps edited survival rounds, wave events and script order together through invalid drafts and Undo',()=>{
    for(const gameMode of ['firefight','zombie'] as const){
      const input=project();input.history=[];input.quickForge!.gameMode=gameMode;
      const rules=input.firefight!;
      input.quickForge!.logic!.rules.push({id:'gate',name:'Gate',enabled:true,once:true,
        event:{kind:'waveCleared',wave:1},actions:[{kind:'devicePosition',targetId:'door',value:1}]});
      expect(reviseSurvivalRules(input,rules).project.quickForge).toBe(input.quickForge);
      const ready=attachNativeFirefightRound(input);
      const modules=(p:Project)=>p.quickForge!.logic!.handwrittenSources!;
      const source=(p:Project)=>modules(p).find(row=>row.filename==='gs_firefight.hsc')!;
      modules(ready).push({filename:'after.hsc',content:'; keep after the round'});
      const draft=reviseSurvivalRules(ready,{...rules,maxSpawnAttempts:2});
      expect(draft.warning).toMatch(/spawn attempt/);
      expect(source(draft.project)).toEqual(source(ready));
      const revised={...rules,countdownMs:3000,waves:[...rules.waves].reverse()};
      const updated=reviseSurvivalRules(draft.project,revised);
      expect(updated.warning).toBeUndefined();
      expect(firefightSourceIssue(source(updated.project).content,revised)).toBeNull();
      expect(modules(updated.project).at(-1)).toEqual(modules(ready).at(-1));
      expect(updated.project.quickForge!.logic!.rules.at(-1)?.event).toMatchObject({wave:2});
      const history=historyReducer({...initialHistory,current:ready},{type:'edit',project:updated.project,description:'Wave edit'});
      const undo=historyReducer(history,{type:'undo'});
      expect(undo.current).toEqual(ready);
      const reopened=JSON.parse(JSON.stringify(historyReducer(undo,{type:'redo'}).current));
      expect(firefightSourceIssue(source(reopened).content,revised)).toBeNull();
      source(reopened).content+='; personal note';
      const locked=reviseSurvivalRules(reopened,rules);
      expect(locked.warning).toMatch(/manual edits/);
      expect(source(locked.project).content).toContain('personal note');
    }
  });
  it('inserts and replaces saved waves without moving existing groups or losing clear actions',()=>{
    const source=nativeRoundFixture();
    source.spawnZones.push({...source.spawnZones[0],id:'west',position:[-7,3,1]});
    const preset=encounterPreset(source,'Ambush','',true);
    assert.deepEqual(preset.zones.map(z=>z.id),['first','west']);
    assert.equal(source.waves[0].groups[0].spawnZoneId,undefined);
    const input=project();
    input.firefight!.spawnZones.push({...source.spawnZones[1],id:'second-zone'});
    input.quickForge!.logic!.rules.push(...[1,2].map(wave=>({
      id:'gate'+wave,name:'Gate '+wave,enabled:true,once:true,
      event:{kind:'waveCleared' as const,wave},actions:[{kind:'devicePosition' as const,targetId:'door'+wave,value:1}]
    })));
    const ready=attachNativeFirefightRound({...input,history:[]});
    const config=ready.firefight!;
    const zones=new Map([['first','second-zone'],['west','first']]);
    const replace=applyEncounter(config,preset,config.enemies,new Map(),zones,{waveId:'first',replace:true});
    assert.deepEqual(nativeZoneAssignments(replace),[['second-zone'],['first'],['second-zone']]);
    assert.equal(replace.waves[1].id,'first');
    assert.equal(replace.waves[2].id,'second');
    const timeline=editWaveTimeline(ready,replace);
    assert.deepEqual(timeline.quickForge!.logic!.rules.map(r=>r.event),[2,3].map(wave=>({kind:'waveCleared' as const,wave})));
    const refreshed=updatePreparedSurvival({...ready,quickForge:timeline.quickForge},replace);
    assert.equal(refreshed.warning,undefined);
    const module=refreshed.project.quickForge!.logic!.handwrittenSources!.find(s=>s.filename==='gs_firefight.hsc')!;
    assert.equal(firefightSourceIssue(module.content,replace),null);
    const history=historyReducer(historyReducer(initialHistory,{type:'load',project:ready}),{type:'edit',project:refreshed.project,description:'Replace wave'});
    assert.deepEqual(historyReducer(history,{type:'undo'}).current,ready);
    const single=encounterPreset(source,'One','second',true);
    const full=resizeFirefightWaves(config,64);
    assert.throws(()=>applyEncounter(full,single,config.enemies,new Map(),zones,{waveId:'second',replace:false}),/64 waves/);
    assert.equal(applyEncounter(full,single,config.enemies,new Map(),zones,{waveId:'second',replace:true}).waves.length,64);
    const insert=applyEncounter(config,single,config.enemies,new Map(),zones,{waveId:'second',replace:false});
    assert.deepEqual(nativeZoneAssignments(insert),[['first'],['first'],['second-zone']]);
    assert.deepEqual(editWaveTimeline(ready,insert).quickForge!.logic!.rules.map(r=>r.event),[1,3].map(wave=>({kind:'waveCleared' as const,wave})));
    assert.throws(()=>applyEncounter(config,single,config.enemies,new Map(),zones,{waveId:'missing',replace:false}),/destination wave/);
    assert.throws(()=>applyEncounter(config,single,config.enemies,new Map(),new Map(),{waveId:'first',replace:true}),/destination for each/);
    assert.deepEqual(config.waves.map(w=>w.id),['first','second']);
  });
  it('retargets a saved Firefight room and its selected rewards to a shorter Zombie round',async()=>{
    const from=project(),target=project();
    from.id='source';target.id='destination';
    for(const p of [from,target]){
      const doc=p.quickForge!;
      doc.geometry=[];doc.objectives=[];doc.spawns=[];doc.placements=[];
      doc.workshop={schemaVersion:1,brushes:[],portals:[]};
      doc.materials=[{id:'floor',name:'Floor',shaderPath:'metal',color:[1,1,1]}];
    }
    from.firefight!.rounds=3;
    target.firefight!.waves=target.firefight!.waves.slice(0,1);
    target.quickForge!.gameMode='zombie';
    const src=from.quickForge!;
    src.workshop!.brushes.push(boxBrush('hall','space',[-4,-4,0],[4,4,4],'floor'));
    src.placements=['door','ammo','other'].map((id,i)=>({
      id,name:id,tagClass:i?'weap' as const:'mach' as const,tagPath:i?'weapons/pistol/pistol':'devices/door',
      tagId:null,sourceSha256:null,sourceProjectId:null,position:[i,0,0] as [number,number,number],
      rotation:[0,0,0] as [number,number,number],team:0,respawnSeconds:0,locked:false,visible:true
    }));
    src.logic!.devices.push({placementId:'door',powered:true,initialPosition:0});
    src.logic!.rules.push({id:'open',name:'Open after clear',once:true,enabled:true,
      event:{kind:'waveCleared',round:3,wave:2},actions:[{kind:'devicePosition',targetId:'door',value:1}]});
    const scheduled=setWaveSupply(from,['ammo','other'],'second',3);
    const original=JSON.stringify(scheduled);
    const room=saveVolumePrefab(scheduled.quickForge!,'hall');
    room.items=saveVolumeItems(scheduled,['door','ammo'],true);
    const options={tunnel:tunnelDefaults,prefabs:[room],prefabHeading:90};
    target.quickForge!.placements=src.placements.slice(0,2).map(p=>({...p,id:'local-'+p.id,name:'Local '+p.name,tagPath:p.tagPath+'_local'}));
    const assets=new Map(pastePlacementOptions(target,room.items).map(row=>[row.key,row.alternatives[0][0]] as const));
    const items={wire:true,assets};
    const refused=await prepareSavedVolume(target,room,[10,4,2],'floor',options,items).catch(String);
    assert.match(String(refused),/missing/);
    const waves=new Map([['3:2',{round:1,wave:1}]]);
    const invalid=new Map([['3:2',{round:0,wave:1}]]);
    assert.match(String(await prepareForgePaste(target,room.items,undefined,undefined,assets,true,undefined,invalid).catch(String)),/1 to 32/);
    const drop=await prepareSavedVolume(target,room,[10,4,2],'floor',options,{...items,waves});
    const placed=JSON.parse(JSON.stringify(drop.document)) as typeof src;
    assert.equal(placed.placements.length,4);
    const pickup=placed.placements.find(p=>p.name.startsWith('ammo'))!;
    assert.deepEqual(pickup.position,[10,5,2]);
    assert.equal(waveSupplyOwners(placed).get(pickup.id)?.wave,1);
    assert.ok(!waveSupplyOwners(placed).get(pickup.id)?.custom);
    assert.deepEqual(placed.logic!.rules.map(r=>r.event),Array(2).fill({kind:'waveCleared',wave:1}));
    const door=placed.placements.find(p=>p.tagClass==='mach'&&p.id!=='local-door')!;
    assert.deepEqual(placed.logic!.rules[0].actions,[{kind:'devicePosition',value:1,targetId:door.id}]);
    const revised=setWaveSupply({...target,quickForge:placed},pickup.id,'');
    assert.equal(attachNativeFirefightRound(revised).quickForge!.logic!.rules.length,1);
    assert.equal(JSON.stringify(scheduled),original);
    const paste=await prepareForgePaste(target,room.items,undefined,undefined,assets,true,undefined,waves);
    assert.throws(()=>applyForgePaste({...target,firefight:nativeRoundFixture()},paste),/plan changed/);
    const plain=await prepareForgePaste(target,room.items,undefined,undefined,assets,false);
    assert.equal(applyForgePaste(target,plain).project.quickForge!.logic!.rules.length,0);
    scheduled.firefight!.spawnZones[0].position=[1,0,.2];
    scheduled.firefight!.spawnZones[0].facingDegrees=135;
    const savedZones=saveVolumeZones(scheduled,['first']);
    const arena=JSON.parse(JSON.stringify({...room,zones:savedZones})) as typeof room;
    const routes=new Map([[zoneGroupKey('first',0),'first']]);
    const zones={plan:target.firefight!,routes};
    const combined=await prepareSavedVolume(target,arena,[10,4,2],'floor',options,{...items,waves,zones});
    assert.equal(combined.document.placements.length,4);
    assert.equal(combined.document.logic!.rules.length,2);
    const added=combined.survival!.spawnZones[1];
    assert.deepEqual(added.position,[10,5,2.2]);
    assert.equal(added.facingDegrees,-135);
    assert.equal(added.enabled,true);
    assert.notEqual(added.id,'first');
    assert.equal(combined.survival!.waves[0].groups[0].spawnZoneId,added.id);
    assert.equal(target.firefight!.spawnZones.length,1);
    const bare={...arena,items:undefined};
    const dormant=await prepareSavedVolume(target,bare,[10,4,2],'floor',options,{...items,zones:{...zones,routes:new Map()}});
    assert.equal(dormant.survival!.spawnZones[1].enabled,false);
    assert.equal(dormant.itemIds.length,0);
    const shapes=await prepareSavedVolume(target,bare,[10,4,2],'floor',options);
    assert.equal(shapes.survival,undefined);
    assert.deepEqual(combined.zoneIds,[added.id]);
    const ready=attachNativeFirefightRound({...target,history:[],quickForge:combined.document,firefight:combined.survival});
    const revision=transformWorkshopSet(ready.quickForge!.workshop!,{anchorId:combined.brushId,volumes:[],portals:[]},
      {kind:'move',offset:[4,2,0],degrees:0,percent:100});
    const adjusted=transformWorkshopZones(ready.firefight!,{ids:combined.zoneIds,waves:[]},revision,false);
    const candidate=applyWorkshopSet(ready.quickForge!,revision,combined.itemIds);
    const change=updatePreparedSurvival({...ready,quickForge:candidate},adjusted);
    assert.equal(change.warning,undefined);
    const generated=(p:Project)=>p.quickForge!.logic!.handwrittenSources!.find(s=>s.filename==='gs_firefight.hsc')!;
    assert.equal(firefightSourceIssue(generated(change.project).content,adjusted),null);
    assert.deepEqual(adjusted.spawnZones[1].position,[14,7,2.2]);
    assert.deepEqual(change.project.quickForge!.placements.find(p=>p.name.startsWith('ammo'))!.position,[14,7,2]);
    assert.deepEqual(adjusted.spawnZones[0],target.firefight!.spawnZones[0]);
    assert.deepEqual(change.project.quickForge!.logic!.rules,ready.quickForge!.logic!.rules);
    const moved=historyReducer(historyReducer(initialHistory,{type:'load',project:ready}),{type:'edit',project:change.project,description:'Reposition survival room'});
    const undo=historyReducer(moved,{type:'undo'});
    assert.deepEqual(undo.current,ready);
    assert.deepEqual(historyReducer(undo,{type:'redo'}).current,moved.current);
    const personal=structuredClone(ready);
    generated(personal).content+='; custom edits';
    const manual=updatePreparedSurvival(personal,adjusted);
    assert.match(manual.warning??'',/manual edits/);
    assert.equal(generated(manual.project).content,generated(personal).content);
    assert.equal(updatePreparedSurvival(target,adjusted).project.quickForge,target.quickForge);
    const outdated=updatePreparedSurvival({...ready,firefight:{...ready.firefight!,rounds:2}},adjusted);
    assert.match(outdated.warning??'',/Rules changed/);
    assert.equal(generated(outdated.project).content,generated(ready).content);
    assert.deepEqual(dormant.zoneIds,[dormant.survival!.spawnZones[1].id]);
    assert.deepEqual(shapes.zoneIds,[]);
    const stale={...target,firefight:structuredClone(target.firefight)};
    assert.match(String(await prepareSavedVolume(stale,bare,[10,4,2],'floor',options,{...items,zones}).catch(String)),/plan changed/);
    assert.throws(()=>validateVolumeZones([...savedZones,...savedZones]),/Invalid saved/);
    assert.throws(()=>validateVolumeZones([{...savedZones[0],radius:-1}]),/Invalid saved/);
  });
  it('moves and copies survival zones without diverting unrelated native groups',()=>{
    const hall=boxBrush('hall','space',[-4,-4,0],[4,4,4],'floor');
    const source={schemaVersion:1 as const,brushes:[hall],portals:[]};
    const selection={anchorId:'hall',volumes:[],portals:[]};
    const plan=transformWorkshopSet(source,selection,{kind:'move',offset:[10,4,2],degrees:90,percent:150});
    const config=nativeRoundFixture();
    config.spawnZones[0].position=[1,0,.2];
    config.spawnZones[0].facingDegrees=135;
    const {included:ids}=workshopRoomContents(source,selection,config.spawnZones.map(value=>({type:'zone' as const,value})));
    assert.deepEqual(ids,['first']);
    const moved=transformWorkshopZones(config,{ids,waves:[]},plan,false);
    assert.deepEqual(moved.spawnZones,[{...config.spawnZones[0],position:plan.point([1,0,.2]),radius:1.5,facingDegrees:-135}]);
    const dormant=transformWorkshopZones(config,{ids,waves:[]},plan,true);
    assert.equal(dormant.spawnZones[1].enabled,false);
    assert.deepEqual(dormant.waves,config.waves);
    const copy=transformWorkshopZones(config,{ids,waves:['first']},plan,true);
    const newZone=copy.spawnZones[1];
    assert.equal(newZone.enabled,true);
    assert.notEqual(newZone.id,'first');
    assert.deepEqual(nativeZoneAssignments(copy),[[newZone.id],['first']]);
    assert.deepEqual(nativeZoneAssignments(config),[['first'],['first']]);
    assert.deepEqual(config.spawnZones[0].position,[1,0,.2]);
    const reopened=JSON.parse(JSON.stringify(attachNativeFirefightRound({...project(),firefight:copy})));
    assert.deepEqual(reopened.firefight,copy);
    const base=project();
    const before={...base,history:[],firefight:config,quickForge:{...base.quickForge!,workshop:source}};
    const after={...before,firefight:moved,quickForge:{...before.quickForge,workshop:plan.source}};
    const history=historyReducer(historyReducer(initialHistory,{type:'load',project:before}),{type:'edit',project:after,description:'Move arena'});
    const undo=historyReducer(history,{type:'undo'});
    assert.deepEqual(undo.current,before);
    const redo=historyReducer(undo,{type:'redo'}).current;
    assert.deepEqual(redo?.firefight,moved);
    assert.deepEqual(redo?.quickForge?.workshop,plan.source);
    const mixed=nativeRoundFixture();
    mixed.spawnZones.push({...mixed.spawnZones[0],id:'outside',position:[35,0,0]});
    mixed.waves[0].groups.push({enemyId:'elite',count:1,spawnZoneId:'outside'});
    const split=transformWorkshopZones(mixed,{ids,waves:['first']},plan,true);
    assert.deepEqual(nativeZoneAssignments(split),[[split.spawnZones[2].id,'outside'],['outside']]);
    assert.throws(()=>transformWorkshopZones(config,{ids:['removed'],waves:[]},plan,true),/zones changed/);
    assert.throws(()=>transformWorkshopZones(config,{ids,waves:['removed']},plan,true),/no longer uses/);
  });
  it('binds the current rules and startup through existing handwritten modules, preserving unrelated source and input identity',()=>{
    const original=project(),next=attachNativeFirefightRound(original);
    expect(original.quickForge!.logic!.handwrittenSources).toHaveLength(1);
    expect(next.quickForge!.logic!.handwrittenSources![0]).toEqual(original.quickForge!.logic!.handwrittenSources![0]);
    const source=next.quickForge!.logic!.handwrittenSources![1].content;
    expect(JSON.parse(source.split('\r\n')[0].slice(nativeRoundBinding.length))).toEqual(original.firefight);
    expect(source).toContain('(script startup gs_ff_bootstrap');
    expect(source).toContain('(set gs_ff_start true)');
    expect(attachNativeFirefightRound(next)).toEqual(next);
  });
  it('refreshes only untouched generated controllers and refuses to overwrite manual edits',()=>{
    const bound=attachNativeFirefightRound(project());
    bound.firefight!.waves[0].groups[0].count=3;
    const refreshed=attachNativeFirefightRound(bound);
    expect(refreshed.quickForge!.logic!.handwrittenSources![1].content).toContain('(ai_living_count gs_w01_g01) 3');
    refreshed.quickForge!.logic!.handwrittenSources![1].content+='; manual edit';
    expect(()=>attachNativeFirefightRound(refreshed)).toThrow(/manual edits/);
    expect(refreshed.quickForge!.logic!.handwrittenSources![1].content).toContain('; manual edit');
  });
  it('refuses unsupported source modes and keeps non-ASCII configuration outside native script bytes',()=>{
    for(const patch of [{gameMode:'campaign'},{runtimeId:'openCe'},{native:{}}]) {
      const p=project();Object.assign(p.quickForge!,patch);
      expect(()=>attachNativeFirefightRound(p)).toThrow(/editable Firefight or Zombie Survival level/);
    }
    const p=project();p.firefight!.title='Sûrvival';
    const source=attachNativeFirefightRound(p).quickForge!.logic!.handwrittenSources![1].content;
    expect([...source].every(character=>character.charCodeAt(0)<128)).toBe(true);
  });
});

it('native solo preset keeps encounters/zones and leaves the prior authoring rules untouched',()=>{
  const original={...nativeRoundFixture(),playerCount:2,teamLives:5,maxSpawnAttempts:3,difficultyStepPercent:25};
  const next=nativeSoloFirefightRules(original);
  expect(next.waves).toEqual(original.waves);expect(next.spawnZones).toEqual(original.spawnZones);
  expect(original.playerCount).toBe(2);expect(next.playerCount).toBe(1);expect(next.teamLives).toBe(1);expect(next.maxSpawnAttempts).toBe(1);
  expect(()=>exportHaloCeFirefightRound(next)).not.toThrow();
});

it('equips an explicit standard scenario profile only after the native player is alive',()=>{
 const config=nativeRoundFixture();const source=exportHaloCeFirefightRound(config).content;
 expect(source).toContain('(if (!= gs_ff_state 5) (player_add_equipment gs_ff_player gs_firefight_start true))');
 expect(source.indexOf('(player_add_equipment')).toBeGreaterThan(source.indexOf('(set gs_ff_player (unit (list_get (players) 0)))'));
 for(const patch of [{health:0},{shields:4},{primaryLoaded:-1},{primaryReserved:32768},{fragmentationGrenades:5},{primaryWeapon:'../original'},{secondaryWeapon:config.nativePlayerProfile!.primaryWeapon}])
  expect(()=>exportHaloCeFirefightRound({...config,nativePlayerProfile:{...config.nativePlayerProfile!,...patch}})).toThrow();
});
it('retains old generated source for comparison but requires an explicit loadout for new native attachment',()=>{
 const config=nativeRoundFixture();delete config.nativePlayerProfile;
 expect(exportHaloCeFirefightRound(config).content).not.toContain('player_add_equipment');
 const p={firefight:config,quickForge:{gameMode:'firefight',runtimeId:'mccSteam'}} as Project;
 expect(()=>attachNativeFirefightRound(p)).toThrow(/Player loadout/);
 const fixed=nativeSoloFirefightRules(config);expect(fixed.nativePlayerProfile).toEqual(defaultNativePlayerProfile());
 expect(config.nativePlayerProfile).toBeUndefined();
});


describe('Forerunner native transport source',()=>{
 const options={faction:'unsc' as const,pilot:'pilot',pilotSeat:'P-driver',outbound:'field_route',inbound:'hub_route',hub:'extraction_return',field:'extraction_zone'};
 it('plays the included insertion sound once per outbound flight without delaying transfer',()=>{
  const insertionRadio={importId:'radio-1',soundPath:'sound/radio/drop',phase:'start' as const,gain:0.75,delayMs:0,caption:''};
  const script=exportHaloCeTransport({...options,insertionRadio});
  expect(readNativeTransportSource(script.content).insertionRadio).toEqual(insertionRadio);
  expect(script.dependencies).toContain('sound:sound/radio/drop');
  expect(script.content.split('(sound_impulse_start')).toHaveLength(2);
  expect(script.content).toContain('(ai_command_list pilot field_route)\n  (sound_impulse_start "sound\\radio\\drop" none 0.75)');
  for(const change of [{soundPath:'../bad'},{gain:2},{delayMs:10},{soundPath:'bad")'}])
    expect(()=>exportHaloCeTransport({...options,insertionRadio:{...insertionRadio,...change}})).toThrow();
 });
 it('uses actual landing and native boarding/settlement without inventing banking or boarding players',()=>{
  const script=exportHaloCeTransport(options);expect(readNativeTransportSource(script.content)).toEqual(options);
  expect(script.filename).toBe('gs_pelican_transport.hsc');
  expect(script.content).toContain('(volume_test_object extraction_zone extraction_pelican) (> (device_group_get extraction_pelican_landed) 0.5)');
  expect(script.content).toContain('(device_group_get extraction_pelican_called)');
  expect(script.content).toContain('(ai_command_list pilot field_route)');expect(script.content).toContain('(ai_command_list pilot hub_route)');
  expect(script.content).toContain('(script continuous forerunner_pelican_complete\n  (sleep -1)');
  expect(script.content.indexOf('(set gs_pelican_settled false)')).toBeLessThan(script.content.indexOf('(ai_command_list pilot field_route)'));
  const wait=script.content.indexOf(' gs_pelican_settled) 1)');expect(wait).toBeGreaterThan(script.content.indexOf('(ai_command_list pilot hub_route)'));
  expect(script.content.slice(wait)).toContain('(unit_set_enterable_by_player (unit extraction_pelican) true)');
  expect(script.content).not.toMatch(/player_add_equipment|object_teleport|vehicle_unload|ai_place/);
  expect(script.dependencies).toContain('device_group:extraction_pelican_landed');
 });
 it('runs a dedicated recall only after the empty return and retains the insertion default',()=>{
  const config={...options,returnAfterInsertion:true};
  const original=exportHaloCeTransport(config);
  expect(original.content.match(/\(ai_command_list pilot field_route\)/g)).toHaveLength(2);
  const authored={...config,recall:'recall_route'};
  const generated=exportHaloCeTransport(authored);
  expect(readNativeTransportSource(generated.content)).toEqual(authored);
  expect(generated.content.match(/\(ai_command_list pilot field_route\)/g)).toHaveLength(1);
  expect(generated.content.indexOf('(ai_command_list pilot recall_route)')).toBeGreaterThan(generated.content.indexOf('(ai_command_list pilot hub_route)'));
  expect(generated.dependencies).toContain('command_list:recall_route');
  expect(()=>exportHaloCeTransport({...options,recall:'recall_route'})).toThrow(/empty after insertion/);
  const clips=exportHaloCeTransport({...config,createPilot:true,holdParkedPilot:true,hoverFieldTransfer:true,
    occupancySeats:['P-driver','P-riderLF'],recordings:{outbound:{landing:'insert_clip'},recall:{landing:'recall_clip'}}});
  expect(clips.content).toContain('(recording_play_and_hover extraction_pelican recall_clip)');
  expect(clips.dependencies).toContain('cutscene_recording:recall_clip');
 });
 it('keeps pilot and crew seat checks vehicle-typed and upgrades only exact legacy generated source',()=>{
  for(const faction of ['unsc','covenant'] as const){
   const settings={...options,faction,crew:[{group:'aircrew',seat:'passenger',create:true}]};
   const source=exportHaloCeTransport(settings).content,craft='extraction_'+(faction==='unsc'?'pelican':'spirit');
   const checks=[...source.matchAll(/\(vehicle_test_seat_list ([^\n]+)/g)];
   expect(checks.length).toBeGreaterThan(2);for(const check of checks)expect(check[1]).toMatch(new RegExp('^'+craft+' '));
   expect(source).not.toContain('(vehicle_test_seat_list (unit ');
   const legacy=source.replaceAll('(vehicle_test_seat_list '+craft+' ','(vehicle_test_seat_list (unit '+craft+') ');
   expect(legacy).not.toBe(source);expect(readNativeTransportSource(legacy)).toEqual(settings);
   expect(exportHaloCeTransport(readNativeTransportSource(legacy)).content).toBe(source);
   expect(()=>readNativeTransportSource(legacy.replace('(set gs_'+(faction==='unsc'?'pelican':'spirit')+'_ready true)','(sleep 1)'))).toThrow('edited');
  }
 });
 it('authors empty return and real recall as separate phases without granting settlement',()=>{
  for(const faction of ['unsc','covenant'] as const){
   const role=faction==='unsc'?'pelican':'spirit',craft='extraction_'+role;
   const source=exportHaloCeTransport({...options,faction,returnAfterInsertion:true});
   expect(readNativeTransportSource(source.content).returnAfterInsertion).toBe(true);
   const flight=source.content.slice(source.content.indexOf('(script continuous gs_'+role+'_trip'));
   const commands=[...flight.matchAll(/\(ai_command_list pilot ([a-z_]+)\)/g)].map(row=>row[1]);
   expect(commands).toEqual(['field_route','hub_route','field_route','hub_route']);
   const firstReturn=flight.indexOf('(ai_command_list pilot hub_route)'),recall=flight.indexOf('(ai_command_list pilot field_route)',flight.indexOf('(ai_command_list pilot field_route)')+1),lastReturn=flight.lastIndexOf('(ai_command_list pilot hub_route)');
   expect(flight.slice(0,firstReturn)).toContain('(= (list_count (vehicle_riders (unit '+craft+'))) 1)');
   expect(flight.slice(firstReturn,recall)).toContain('(device_group_get '+craft+'_called)');
   expect(flight.slice(firstReturn,recall)).not.toContain('(unit_set_enterable_by_player (unit '+craft+') true)');
   expect(flight.slice(recall,lastReturn)).toContain('(device_group_get '+craft+'_boarded)');
   expect(flight.slice(recall,lastReturn)).toContain('(set gs_'+role+'_settled false)');
   expect(flight.slice(lastReturn)).toContain('gs_'+role+'_settled) 1)');
   expect(source.content).not.toMatch(/vehicle_unload|object_teleport|player_add_equipment|ai_erase|object_destroy/);
  }
  expect(()=>exportHaloCeTransport({...options,returnAfterInsertion:'yes'} as any)).toThrow('whether');
 });
 it('checks player occupancy in all reviewed seats without dropping crew or former-passenger gates',()=>{
  const settings={...options,faction:'covenant' as const,returnAfterInsertion:true,trackPlayerInsertion:true,createPilot:true,holdParkedPilot:true,
    occupancySeats:[options.pilotSeat,'CD-passengerL01','CD-passengerR01','gunseat'],
    crew:[{group:'aircrew',seat:'CD-passengerL01'}]};
  const source=exportHaloCeTransport(settings).content;
  expect(readNativeTransportSource(source).occupancySeats).toEqual(settings.occupancySeats);
  const occupiedChecks=[...source.matchAll(/\(begin \(set gs_spirit_occupancy_players \(players\)\)[^\n]+/g)];
  expect(occupiedChecks).toHaveLength(5);
  for(const [check] of occupiedChecks){
    expect(check).toContain('(and (> (list_count gs_spirit_occupancy_players) 0) (not (or');
    for(const seat of settings.occupancySeats)expect(check).toContain('(vehicle_test_seat_list extraction_spirit "'+seat+'" gs_spirit_occupancy_players)');
  }
  expect(source).not.toContain('(list_count (vehicle_riders');
  expect(source).toContain('(vehicle_test_seat_list extraction_spirit "CD-passengerL01" (ai_actors aircrew))');
  expect(source).toContain('(set gs_spirit_arrival_riders (vehicle_riders (unit extraction_spirit)))');
  expect(source).toContain('(volume_test_object extraction_zone gs_spirit_arrival_unit)');
  expect(source).toContain('(set gs_spirit_player_arrived true)');
  for(const occupancySeats of [[],['gunseat',options.pilotSeat],['CD-passengerL01',options.pilotSeat,'GunSeat','gunseat'],['CD-passengerL01',options.pilotSeat,'invalid"']]){
    expect(()=>exportHaloCeTransport({...settings,occupancySeats})).toThrow('every native aircraft seat');
  }
 });
 it('creates only an explicitly deferred pilot once without erasing existing actors',()=>{
  const original=exportHaloCeTransport(options);expect(original.content).not.toContain('(ai_place pilot)');
  const script=exportHaloCeTransport({...options,createPilot:true});expect(readNativeTransportSource(script.content).createPilot).toBe(true);expect(script.content).toContain('(if (= (ai_living_count pilot) 0) (ai_place pilot))');expect(script.content.indexOf('(ai_place pilot)')).toBeLessThan(script.content.indexOf('(vehicle_load_magic'));expect(script.content).not.toMatch(/ai_erase|object_destroy/);expect(()=>exportHaloCeTransport({...options,createPilot:'yes' as any})).toThrow('ownership');
 });
 it('uses optional aircraft-relative cameras only on occupied insertion and evacuation flights',()=>{
  const insertionCamera={marker:'tf_insertion',durationMs:3000},departureCamera={marker:'tf_departure',durationMs:4000};
  for(const faction of ['unsc','covenant'] as const){const craft='extraction_'+(faction==='unsc'?'pelican':'spirit'),source=exportHaloCeTransport({...options,faction,returnAfterInsertion:true,insertionCamera,departureCamera});expect(readNativeTransportSource(source.content)).toMatchObject({insertionCamera,departureCamera});expect(source.dependencies).toContain('cutscene_camera_point:tf_departure');expect(source.content.match(/camera_set_relative/g)).toHaveLength(2);expect(source.content).toContain('(camera_set_relative tf_insertion 0 (unit '+craft+'))');const start=source.content.indexOf('(camera_set_relative tf_insertion'),end=source.content.indexOf('(camera_set_relative tf_departure');expect(start).toBeGreaterThan(source.content.indexOf('(ai_command_list pilot field_route)'));expect(end).toBeGreaterThan(source.content.lastIndexOf('(ai_command_list pilot hub_route)'));expect(source.content.slice(start)).toContain('(sleep 90)');expect(source.content.slice(end)).toContain('(sleep 120)');expect(source.content.slice(end)).toContain('(camera_control false)\n  (player_enable_input true)\n  (cinematic_stop)');}
  for(const camera of [{marker:'bad marker',durationMs:1000},{marker:'tf',durationMs:0},{marker:'tf',durationMs:30001},{marker:'tf',durationMs:100.5},{marker:'tf',durationMs:100,private:true}])expect(()=>exportHaloCeTransport({...options,insertionCamera:camera} as any)).toThrow();
 });
 it('keeps factions distinct and rejects handwritten source regeneration and injected refs',()=>{
  const script=exportHaloCeTransport({...options,faction:'covenant',pilotSeat:'CD-driver',departureCue:'depart_cue',arrivalCue:'arrive_cue'});
  expect(script.content).toContain('forerunner_spirit_complete');expect(script.content).toContain('(depart_cue)');expect(script.content).toContain('(arrive_cue)');
  expect(script.content).not.toContain('extraction_pelican');
  expect(()=>readNativeTransportSource(script.content+'; Handwritten change\n')).toThrow('edited');
  expect(()=>readNativeTransportSource('(script startup old (sleep 1))')).toThrow('handwritten');
  for(const change of [{pilot:'pilot) (object_destroy all)'},{pilotSeat:'P-driver"'},{pilotSeat:'P-driver\\bad'},{outbound:options.inbound},{hub:options.field},{arrivalCue:'bad function'}])expect(()=>exportHaloCeTransport({...options,...change})).toThrow();
 });
});

describe('recovered campaign source preparation',()=>{
 it('has reversible source ownership and preserves bootstrap identity without requiring QuickForge initialization',async()=>{
  const studio={...emptyCreatorStudio(),missions:[{id:'one',title:'Arrival',objective:'Reach the pad',trigger:'triggerVolume' as const,triggerRef:'pad',encounterName:''}]};
  const manual=recoveredCampaignMission(studio,'manual',false),startup=recoveredCampaignMission(studio,'startup',false);
  expect(manual.content).not.toContain('gs_logic_ready');expect(startup.content).not.toContain('gs_logic_ready');expect(manual.content).toContain('(script startup gs_mission_bootstrap\n  (sleep -1)');expect(startup.content).toContain('(sleep_until (> (list_count (players)) 0) 1)\n  (wake gs_mission)');expect((await readRecoveredMissionSource(startup.content)).missions).toEqual(studio.missions);
  await expect(readRecoveredMissionSource(startup.content+'; handwritten change\n')).rejects.toThrow(/edited/);await expect(readRecoveredMissionSource('(script startup old (sleep 1))')).rejects.toThrow(/unchanged/);
 });
});


describe('reviewed recovered mission module composition',()=>{
 const original='; Creator-owned source license stays here.\r\n;* outer ;* (script startup fake (quit)) *; nested *;\r\n(global boolean old_done false)\r\n(script static void gs_complete_7 (set old_done true))\r\n(script dormant forerunner_extraction_complete (gs_complete_7))\r\n(script startup original_mission (print "(not a declaration); still a string") (ai_place guards))\r\n(script continuous unrelated (sleep 30))\r\n';
 const composition={filename:'original.hsc',sourceSha256:'a'.repeat(64),retiredStartups:['original_mission'],replaceExtractionCallback:true};
 const studio={...emptyCreatorStudio(),missions:[{id:'first',title:'Collect',objective:'Collect',trigger:'weaponOwned' as const,weaponPath:'technology/item',encounterName:''},{id:'last',title:'Return',objective:'Return',trigger:'forerunnerExtractionSettled' as const,triggerRef:'extraction_activate',encounterName:''}]};
 const hash=async(text:string)=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(n=>n.toString(16).padStart(2,'0')).join('');
 it('preserves unrelated original forms/comments and replaces only explicitly reviewed controller bodies',async()=>{
  const ownership={...composition,sourceSha256:await hash(original)},output=await composeRecoveredCampaignMission(studio,'startup',true,original,ownership),rows=haloSourceDeclarations(output.content);
  expect(output.filename).toBe('original.hsc');expect(output.content).toContain('; Creator-owned source license stays here.\r\n');expect(output.content).toContain('(script continuous unrelated (sleep 30))\r\n');expect(output.content).toContain('(script static void gs_complete_7 (set old_done true))\r\n');expect(output.content).toContain('(global boolean old_done false)\r\n');
  expect(output.content).toContain('(script startup original_mission\n  (sleep -1)\n)');expect(output.content).not.toContain('(ai_place guards)');expect(rows.filter(row=>row.name==='forerunner_extraction_complete')).toHaveLength(1);expect(rows.filter(row=>row.type==='startup').map(row=>row.name)).toEqual(['original_mission','gs_mission_bootstrap']);expect(rows.filter(row=>row.kind==='script').slice(0,4).map(row=>row.name)).toEqual(haloSourceDeclarations(original).filter(row=>row.kind==='script').map(row=>row.name));expect(rows.some(row=>row.name==='fake')).toBe(false);
  expect((await readRecoveredMissionSource(output.content)).composition).toMatchObject(ownership);expect(original).toContain('(ai_place guards)');
  const next=structuredClone(studio);next.missions[0].title='Updated';const revision=await composeRecoveredCampaignMission(next,'manual',true,output.content,{...composition,sourceSha256:await hash(output.content)});expect((await readRecoveredMissionSource(revision.content)).missions).toEqual(next.missions);expect(revision.content).toContain('(script continuous unrelated (sleep 30))');
 });
 it('refuses conflicting globals/functions, missing ownership and source ambiguity without producing a draft',async()=>{
  for(const [text,options] of [[original,{...composition,replaceExtractionCallback:false}],[original,{...composition,retiredStartups:['missing']}],[original,{...composition,filename:'../old.hsc'}],[original,{...composition,sourceSha256:'bad'}],[original+'(global boolean gs_extraction_armed false)',composition],[original+'(script dormant gs_mission (sleep 1))',composition],[original.replace('dormant forerunner','startup forerunner'),composition],[original+original,composition]] as const)await expect(composeRecoveredCampaignMission(studio,'startup',true,text,{...options,retiredStartups:[...options.retiredStartups],sourceSha256:options.sourceSha256==='bad'?'bad':await hash(text)})).rejects.toThrow();
  const output=await composeRecoveredCampaignMission(studio,'startup',true,original,{...composition,sourceSha256:await hash(original)});await expect(readRecoveredMissionSource(output.content+'; manual addition')).rejects.toThrow(/edited/);await expect(readRecoveredMissionSource(output.content.replace('(sleep -1)','(sleep 1)'))).rejects.toThrow(/edited|changed/);await expect(composeRecoveredCampaignMission(studio,'startup',true,output.content,{...composition,sourceSha256:await hash(output.content),retiredStartups:[]})).rejects.toThrow(/ownership/);
  await expect(composeRecoveredCampaignMission(studio,'startup',true,original,composition)).rejects.toThrow(/SHA256/);
 });
 it('bounds lexical structure and ignores comment/string decoys when discovering declarations',()=>{
  for(const text of ['(script startup broken (sleep 1)','(script startup broken "unterminated)',';* unclosed','outside (script dormant fine (sleep 1))','(script startup "quoted name" (sleep 1))','('.repeat(130)+')'.repeat(130),' '.repeat(256*1024+1)])expect(()=>haloSourceDeclarations(text)).toThrow();
  const rows=haloSourceDeclarations(original);expect(rows.map(row=>row.name)).toEqual(['old_done','gs_complete_7','forerunner_extraction_complete','original_mission','unrelated']);for(const row of rows)expect(original.slice(row.start,row.end)).toMatch(/^\((?:script|global)/);
 });
});


it('creates only the selected named collection weapon inside its eligible mission step without changing declaration slots',()=>{
 const make=(create=false)=>({...emptyCreatorStudio(),missions:[{id:'collect',title:'Collect',objective:'Acquire',trigger:'weaponOwned' as const,weaponPath:'weapons/technology',encounterName:'',conditionVolume:'optional_route',...(create?{createWeaponObject:'be_technology'}:{})}]});
 const before=exportHaloCeMission(make()),after=exportHaloCeMission(make(true));expect(before.content).not.toContain('(object_create ');expect(after.content).toContain('(object_create be_technology)');expect(after.dependencies).toContain('weapon_object:be_technology:weapons/technology');expect(after.content.indexOf('(object_create ')).toBeGreaterThan(after.content.indexOf('(if (volume_test_objects optional_route'));expect(after.content.indexOf('(object_create ')).toBeLessThan(after.content.indexOf('(unit_has_weapon '));expect(after.content).not.toMatch(/object_create_anew|object_destroy|player_add_equipment/);
 expect(haloSourceDeclarations(after.content).map(row=>[row.kind,row.type,row.name])).toEqual(haloSourceDeclarations(before.content).map(row=>[row.kind,row.type,row.name]));
 for(const value of ['', 'bad) (quit)', '../weapon', 'a'.repeat(32)])expect(()=>exportHaloCeMission({...make(),missions:[{...make().missions[0],createWeaponObject:value}]})).toThrow();expect(()=>exportHaloCeMission({...make(),missions:[{...make().missions[0],trigger:'manual',createWeaponObject:'be_technology'}]})).toThrow();
});

it('recovered radio legacy paths preserve exact original bodies and refuse handwritten changes',async()=>{
 const studio=emptyCreatorStudio();studio.missions=[{id:'brief',title:'Briefing',objective:'Advance',trigger:'manual',encounterName:'',soundCue:{importId:'radio',soundPath:'sound/voice',phase:'start',gain:1,delayMs:0,caption:''}}];
 const source=recoveredCampaignMission(studio,'manual',false),legacy=source.content.replaceAll('(sound_impulse_start "sound\\voice"','(sound_impulse_start "sound/voice"').replaceAll('(sound_impulse_time "sound\\voice"','(sound_impulse_time "sound/voice"');
 expect(legacy).not.toBe(source.content);expect((await readRecoveredMissionSource(legacy)).missions).toEqual(studio.missions);await expect(readRecoveredMissionSource(legacy+'; handwritten\n')).rejects.toThrow(/edited/);
});


it('seats dedicated permanent NPC crew without force-boarding players or confusing crew with empty return',()=>{
 const options={faction:'unsc' as const,pilot:'pilot',pilotSeat:'P-driver',outbound:'field_route',inbound:'hub_route',hub:'hub',field:'field',returnAfterInsertion:true,crew:[{group:'aircrew',seat:'P-riderLF',create:true}]};
 const output=exportHaloCeTransport(options);expect(readNativeTransportSource(output.content)).toEqual(options);expect(output.dependencies).toContain('ai_encounter:aircrew');expect(output.content).toContain('(if (= (ai_living_count aircrew) 0) (ai_place aircrew))');expect(output.content).toContain('(vehicle_load_magic (unit extraction_pelican) "P-riderLF" (ai_actors aircrew))');expect(output.content).toContain('(= (list_count (vehicle_riders (unit extraction_pelican))) 2)');expect(output.content).not.toContain('(= (list_count (vehicle_riders (unit extraction_pelican))) 1)');expect(output.content).toContain('(and (= (ai_living_count aircrew) 1) (vehicle_test_seat_list extraction_pelican "P-riderLF" (ai_actors aircrew)))');expect(output.content).not.toMatch(/ai_erase|object_destroy|vehicle_load_magic[^\n]*\(players\)/);
 expect(exportHaloCeTransport({...options,crew:[{...options.crew[0],create:false}]}).content).not.toContain('(ai_place aircrew)');
 for(const crew of [[{group:'pilot/source_squad',seat:'P-riderLF'}],[{group:'aircrew',seat:'p-driver'}],[{group:'aircrew',seat:'P-riderLF'},{group:'AIRCREW',seat:'P-riderRF'}],[{group:'a',seat:'P-riderLF'},{group:'b',seat:'p-riderlf'}],[{group:'bad) (quit)',seat:'P-riderLF'}],[{group:'aircrew',seat:'bad"'}],Array.from({length:9},(_,i)=>({group:'crew_'+i,seat:'seat_'+i}))])expect(()=>exportHaloCeTransport({...options,crew})).toThrow();
});


it('binds a shared arrival beat to a surviving passenger on the selected dropship',()=>{
 const options={faction:'covenant' as const,pilot:'pilot',pilotSeat:'c_dropship driver',outbound:'field_route',inbound:'hub_route',hub:'hub',field:'field',returnAfterInsertion:true,trackPlayerInsertion:true};
 const transport=exportHaloCeTransport(options);
 expect(readNativeTransportSource(transport.content)).toEqual(options);
 const capture='(set gs_spirit_arrival_riders (vehicle_riders (unit extraction_spirit)))';
 const confirmed='(set gs_spirit_player_arrived true)';
 expect(transport.content).toContain('(global boolean gs_spirit_player_arrived false)');
 expect(transport.content.indexOf(capture)).toBeLessThan(transport.content.indexOf(confirmed));
 expect(transport.content.lastIndexOf('(= (list_count (vehicle_riders (unit extraction_spirit))) 1)',transport.content.indexOf(confirmed))).toBeGreaterThan(transport.content.indexOf(capture));
 expect(transport.content).toContain('(volume_test_object field gs_spirit_arrival_unit)');
 expect(transport.content).toContain('(= gs_spirit_arrival_unit (unit (list_get gs_spirit_arrival_riders 31)))');
 expect(transport.content).toContain('(> (unit_get_health gs_spirit_arrival_unit) 0)');
 expect(()=>exportHaloCeTransport({...options,returnAfterInsertion:false})).toThrow(/empty-return/);
 const studio=emptyCreatorStudio();studio.missions=[{id:'arrive',title:'Arrive',objective:'Leave the Spirit',trigger:'triggerVolume',triggerRef:'field',encounterName:'',transportInsertion:'spirit'}];
 const mission=exportHaloCeMission(studio,{forerunner:true});
 expect(mission.dependencies).toContain('transport_arrival:spirit:field');
 expect(mission.content).toContain('(sleep_until gs_spirit_player_arrived 1)');
 expect(mission.content).not.toContain('(volume_test_objects field (players))');
 expect(()=>exportHaloCeMission(studio)).toThrow(/Forerunner/);
 expect(()=>exportHaloCeMission({...studio,missions:[{...studio.missions[0],squadNumber:1}]},{forerunner:true})).toThrow();
});

it('hands captured insertion troops to a shared escort without spawning duplicates or unloading players',()=>{
 const options={faction:'unsc' as const,pilot:'pilot',pilotSeat:'P-driver',outbound:'field_route',inbound:'hub_route',hub:'hub',field:'field',returnAfterInsertion:true,crew:[{group:'rescue',seat:'P-riderLF',create:true,releaseAtInsertion:true,holdUntilInsertion:true},{group:'gunner',seat:'P-riderRF',create:true}]};const output=exportHaloCeTransport(options);expect(readNativeTransportSource(output.content)).toEqual(options);
 const held=output.content.indexOf('(ai_braindead rescue true)'),resumed=output.content.indexOf('(ai_braindead rescue false)');
 expect(held).toBeGreaterThan(output.content.indexOf('(ai_place rescue)'));
 expect(held).toBeLessThan(output.content.indexOf('(vehicle_load_magic (unit extraction_pelican) "P-riderLF"'));
 expect(resumed).toBeGreaterThan(output.content.indexOf('(not (gs_pelican_troop_aboard))'));
 expect(resumed).toBeLessThan(output.content.indexOf('(set gs_pelican_insertion_complete true)'));
 expect(output.content.match(/ai_braindead /g)).toHaveLength(2);
 expect(()=>exportHaloCeTransport({...options,crew:[{...options.crew[0],create:false}]})).toThrow(/deferred crew/);
 expect(()=>exportHaloCeTransport({...options,crew:[{...options.crew[0],releaseAtInsertion:false}]})).toThrow(/Disembark/);
 expect(output.content).toContain('(global unit gs_pelican_troop_0 none)');expect(output.content).not.toContain('(global unit gs_pelican_troop_1 none)');expect(output.content).toContain('(unit_exit_vehicle gs_pelican_troop_unit)');expect(output.content).not.toContain('(vehicle_unload');expect(output.content).toContain('(set gs_pelican_troop_riders (vehicle_riders (unit extraction_pelican)))');expect(output.content).toContain('(list_get gs_pelican_troop_riders 31)');expect(output.content).toContain('(= (list_count (vehicle_riders (unit extraction_pelican))) 2)');expect(output.content.indexOf('(set gs_pelican_insertion_complete true)')).toBeGreaterThan(output.content.indexOf('(unit_exit_vehicle'));
 const studio=emptyCreatorStudio();studio.missions=[{id:'rescue',title:'Rescue',objective:'Escort landed troops',trigger:'escort',encounterName:'rescue',triggerRef:'rally',transportInsertion:'pelican',encounterTeam:'human',escortFailure:'continue'}];const source=exportHaloCeMission(studio,{forerunner:true});expect(source.content).toContain('(sleep_until gs_pelican_insertion_complete 1)');expect(source.content).not.toContain('(ai_place rescue)');expect(source.content).toContain('(< (ai_living_count rescue) 1)');expect(source.dependencies).toContain('transport_insertion:pelican:rescue');expect(()=>exportHaloCeMission(studio)).toThrow(/Forerunner/);expect(()=>exportHaloCeMission({...studio,missions:[{...studio.missions[0],squadNumber:1}]},{forerunner:true})).toThrow();
});

it('keeps independent wave quantities, finite sets and team commands through solo preparation',()=>{
  const plan=resizeFirefightWaves({...nativeRoundFixture(),rounds:4,setCount:2},4);
  plan.waves[3].groups[0].count=1;
  plan.waves[3].groups[0].faction='flood';
  expect(plan.waves[1].groups[0].count).toBe(3);
  expect(new Set(plan.waves.map(w=>w.id)).size).toBe(4);
  const solo=nativeSoloFirefightRules(plan);
  expect(solo.rounds).toBe(4);
  expect(solo.setCount).toBe(2);
  expect(exportHaloCeFirefightRound(solo).content).toContain('(ai_set_team gs_w04_g01 flood)');
  expect(resizeFirefightWaves(plan,2).waves).toEqual(plan.waves.slice(0,2));
});
it('matches per-group rounding, population caps and reserved reinforcements',()=>{
  const c={...nativeRoundFixture(),playerCount:2,difficultyStepPercent:25,extraPlayerCountPercent:50,maxTotalPerWave:5};
  const w={...c.waves[0],groups:[{enemyId:'elite',count:3},{enemyId:'elite',count:1}]};
  expect(wavePopulation(c,w,2)).toEqual({base:4,total:5,requested:8});
});

it('retains authored pacing during solo setup and compiles each wave timer in Halo ticks',()=>{
  const rules=nativeRoundFixture();
  rules.preparationMs=2200;rules.countdownMs=3700;rules.intermissionMs=4800;
  rules.waves[0].timeLimitMs=21000;rules.waves[0].breakAfterMs=4500;
  const solo=nativeSoloFirefightRules(rules);
  expect(solo).toMatchObject({preparationMs:2200,countdownMs:3700,intermissionMs:4800});
  const {content}=exportHaloCeFirefightRound(solo);
  expect(content).toContain('1 630)');
  expect(content).toContain('(sleep 135)');
  solo.waves[0].timeLimitMs=500;
  expect(()=>exportHaloCeFirefightRound(solo)).toThrow(/time limit/);
});

it('restocks the selected wave only after a clear and before new actors spawn',()=>{
  const config=nativeRoundFixture();
  config.waves[1].resetLoadout=true;
  const text=exportHaloCeFirefightRound(config).content;
  expect(exportHaloCeFirefight(config).content).toBe(text);
  const reset='(if (= gs_ff_state 3) (player_add_equipment gs_ff_player gs_firefight_start true))';
  expect(text.split(reset)).toHaveLength(2);
  const wave=text.slice(text.indexOf('(script static void gs_wave_02'));
  expect(wave.indexOf(reset)).toBeGreaterThan(wave.indexOf('(<= (unit_get_health gs_ff_player) 0)'));
  expect(wave.indexOf(reset)).toBeLessThan(wave.indexOf('(ai_place'));
  delete config.nativePlayerProfile;
  expect(()=>exportHaloCeFirefightRound(config)).toThrow(/Player loadout/);
});
describe('Reusable Firefight encounters',()=>{
  it('preserves destination settings and remaps enemy and spawn identities across projects',()=>{
    const source=nativeRoundFixture(),target=nativeRoundFixture();
    source.waves[0].groups[0].spawnZoneId='first';
    source.waves[1].boss=true;
    const preset=encounterPreset(source,'Raid');
    target.spawnZones[0].id='east';target.spawnZones[0].position=[1,2,3];
    target.enemies[0].points=1;
    const apply=()=>applyEncounter(target,preset,target.enemies,new Map(),new Map([['first','east']]),true);
    const result=apply();
    expect(result.spawnZones).toEqual(target.spawnZones);
    expect(result.waves).toHaveLength(4);
    expect(result.waves[2].groups[0]).toMatchObject({spawnZoneId:'east',enemyId:result.enemies[1].id});
    expect(result.enemies.map(e=>e.points)).toEqual([1,125]);
    expect(result.waves[3].boss).toBe(true);
    expect(new Set(result.waves.map(w=>w.id)).size).toBe(4);
    target.maxTotalPerWave=2;expect(apply).toThrow('Wave enemy limit');
    target.spawnZones[0].enabled=false;expect(apply).toThrow('Enable a spawn zone');
    expect(target.waves).toHaveLength(2);
  });
  it('requires explicit substitution for a different actor even if its ID matches',()=>{
    const target=nativeRoundFixture(),preset=encounterPreset(target,'Boss','second');
    target.enemies[0].actorVariantPath='characters/grunt/grunt';
    const apply=(choices:Map<string,string>)=>applyEncounter(target,preset,target.enemies,choices,new Map(),false);
    expect(()=>apply(new Map())).toThrow('replacement');
    const result=apply(new Map([['elite','characters/grunt/grunt']]));
    expect(result.waves.map(w=>w.name)).toEqual(['Second wave']);
    expect(result.enemies).toEqual(target.enemies);
  });
});
