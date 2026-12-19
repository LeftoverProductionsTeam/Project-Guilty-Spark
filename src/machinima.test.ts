import type {ActorPoseCue} from './machinima';
import {describe,it,expect} from 'vitest';
import {DEFAULT_MACHINIMA,encodeCameraTake,parseCameraTake,sampleCamera,takeDuration,poseShot,validMachinimaSettings,shotListCsv,cameraMarkersInRange,actorPoseAt,mergePerformance,validActorPoseCues,actorAnimationAt,validActorAnimationCues,dialogueAt,validDialogueCues,validEffectCues,effectAt,takeSounds,playTakeSounds} from './machinima';
import {cropFrame} from './machinimaCapture';
import {emptyCreatorStudio,validateCreatorStudio} from './creatorStudio';
const a=poseShot({position:[0,0,1],lookAt:[0,1,1],fov:60,roll:170},'First'),b=poseShot({position:[10,0,1],lookAt:[10,1,1],fov:90,roll:-170},'Second');a.durationMs=1000;b.durationMs=1000;
describe('Director camera takes',()=>{
  it('hits endpoints, follows eased positions and takes the short roll arc',()=>{expect(takeDuration([a,b])).toBe(2000);expect(sampleCamera([a,b],0)?.pose.position).toEqual(a.cameraPosition);expect(sampleCamera([a,b],500)?.pose.position).toEqual([5,0,1]);expect(sampleCamera([a,b],500)?.pose.roll).toBe(180);expect(sampleCamera([a,b],2000)?.pose.position).toEqual(b.cameraPosition);expect(sampleCamera([],0)).toBeNull();});
  it('holds cut shots and distinguishes linear from smooth easing',()=>{expect(sampleCamera([{...a,easing:'cut'},b],999)?.pose.position).toEqual(a.cameraPosition);expect(sampleCamera([{...a,easing:'cut'},b],1000)?.pose.position).toEqual(b.cameraPosition);expect(sampleCamera([{...a,easing:'linear'},b],250)?.pose.position[0]).toBe(2.5);expect(sampleCamera([a,b],250)?.pose.position[0]).toBe(1.5625);});
  it('round trips bounded camera data with fresh identities and rejects invalid lens or coordinates',()=>{const parsed=parseCameraTake(encodeCameraTake([a,b],DEFAULT_MACHINIMA));expect(parsed.shots[0].cameraPosition).toEqual(a.cameraPosition);expect(parsed.shots[0].id).not.toBe(a.id);const bad=JSON.parse(encodeCameraTake([a],DEFAULT_MACHINIMA));bad.shots[0].cameraPosition[0]=1e9;expect(()=>parseCameraTake(JSON.stringify(bad))).toThrow(/Invalid shot/);bad.shots[0]=a;bad.settings.blur=2;expect(()=>parseCameraTake(JSON.stringify(bad))).toThrow(/settings/);expect(validMachinimaSettings({...DEFAULT_MACHINIMA,speed:NaN})).toBe(false);});
  it('keeps legacy studio documents valid and bounds new settings',()=>{const studio=emptyCreatorStudio();studio.shots=[a,b];expect(validateCreatorStudio(studio)).toEqual([]);studio.machinima={...DEFAULT_MACHINIMA,focusDistance:0};expect(validateCreatorStudio(studio)).toContain('Invalid Machinima lens or playback settings');});
  it('crops consistently for landscape and portrait capture without stretching',()=>{expect(cropFrame(1600,900,16/9)).toEqual({x:0,y:0,width:1600,height:900});const c=cropFrame(1600,900,9/16);expect(c.height).toBe(900);expect(c.width).toBe(506.25);expect(c.x).toBe(546.875);expect(shotListCsv([{...a,name:'One, "take"'}])).toContain('"One, ""take"""');});
});

it('preserves capture greenscreen preferences and imports older takes without it',()=>{
 const settings={...DEFAULT_MACHINIMA,greenScreen:true};expect(parseCameraTake(encodeCameraTake([a],settings)).settings.greenScreen).toBe(true);
 const legacy=JSON.parse(encodeCameraTake([a],DEFAULT_MACHINIMA));delete legacy.settings.greenScreen;expect(()=>parseCameraTake(JSON.stringify(legacy))).not.toThrow();
 expect(validMachinimaSettings({...settings,greenScreen:'yes'})).toBe(false);
});

it('round trips shot notes on fresh keys and exports them separately from subtitles', () => {
  const note = 'Hold for the "door" cue';
  const notes = new Map([[a.id, note]]);
  const json = encodeCameraTake([a, b], DEFAULT_MACHINIMA, notes);
  const imported = parseCameraTake(json);
  expect(imported.notes.get(imported.shots[0].id)).toBe(note);
  expect(imported.notes.has(a.id)).toBe(false);
  expect(imported.shots[0].subtitle).toBe('');
  expect(shotListCsv([a, b], notes)).toContain('"Hold for the ""door"" cue"');
  expect(shotListCsv([a], new Map([[a.id, '=1+1']]))).toContain(String.fromCharCode(34,39) + "=1+1" + String.fromCharCode(34));
  const invalid = JSON.parse(json);
  invalid.shots[0].note = 'é'.repeat(201);
  expect(() => parseCameraTake(JSON.stringify(invalid))).toThrow(/Invalid shot/);
});

it('exports markers in the selected range and reads them at take-relative times', () => {
  const markers = [{id:'prior',label:'Before range',atMs:250},{id:'cue',label:'Door cue',atMs:1350}];
  const selected = cameraMarkersInRange(markers, 1000, 1000);
  expect(selected.map(({label,atMs})=>({label,atMs}))).toEqual([{label:'Door cue',atMs:350}]);
  const encoded = encodeCameraTake([b], DEFAULT_MACHINIMA, undefined, selected);
  const opened = parseCameraTake(encoded);
  expect(opened.markers[0]).toMatchObject({label:'Door cue',atMs:350});
  expect(opened.markers[0].id).not.toBe('cue');
  expect(parseCameraTake(encodeCameraTake([b],DEFAULT_MACHINIMA)).markers).toEqual([]);
  const bad=JSON.parse(encoded);
  bad.markers[0].atMs=1001;
  expect(()=>parseCameraTake(JSON.stringify(bad))).toThrow(/Invalid timeline markers/);
});

it('holds the first actor pose and changes at the exact project time without interpolating', () => {
  const first: ActorPoseCue = {atMs:250,position:[1,2,3],yaw:0};
  const turn: ActorPoseCue = {atMs:1500,position:[1,2,3],yaw:1.2};
  expect(validActorPoseCues([first,turn])).toBe(true);
  expect(actorPoseAt([],0)).toBeNull();
  expect(actorPoseAt([first,turn],0)).toEqual(first);
  expect(actorPoseAt([first,turn],1499.9)).toEqual(first);
  expect(actorPoseAt([first,turn],1500)).toEqual(turn);
  expect(validActorPoseCues([turn,first])).toBe(false);
  expect(validActorPoseCues([first,first])).toBe(false);
  expect(validActorPoseCues([{...first,yaw:10}])).toBe(false);
});

it('starts each scheduled clip at zero and derives its elapsed time after a seek', () => {
  const first = {atMs:1000,assetId:'10000000-0000-4000-8000-000000000001'};
  const second = {atMs:3000,assetId:'20000000-0000-4000-8000-000000000002'};
  expect(validActorAnimationCues([first,second])).toBe(true);
  expect(validActorAnimationCues([{...first,assetId:'not-an-id'}])).toBe(false);
  expect(validActorAnimationCues([first,{...second,atMs:1000}])).toBe(false);
  expect(actorAnimationAt([first,second],999)).toBeNull();
  expect(actorAnimationAt([first,second],1250)).toEqual({assetId:first.assetId,time:0.25});
  expect(actorAnimationAt([first,second],3000)).toEqual({assetId:second.assetId,time:0});
  expect(actorAnimationAt([first,second],3600)).toEqual({assetId:second.assetId,time:0.6});
});

it('validates saved dialogue cues and switches captions at exact timeline boundaries', () => {
  const first = { id: 'hold', startMs: 750, endMs: 2250, text: 'Hold your position.' };
  const second = { id: 'go', startMs: 2250, endMs: 3000, text: 'Move up.' };
  const cues = [first, second];
  expect(validDialogueCues(cues)).toBe(true);
  expect(dialogueAt(cues, 749)).toBeUndefined();
  expect(dialogueAt(cues, 750)).toBe(first);
  expect(dialogueAt(cues, 2249)).toBe(first);
  expect(dialogueAt(cues, 2250)).toBe(second);
  expect(dialogueAt(cues, 3000)).toBeUndefined();
  expect(validDialogueCues([first, { ...second, startMs: 2249 }])).toBe(false);
  expect(validDialogueCues([first, { ...second, id: first.id }])).toBe(false);
  expect(validDialogueCues([{ ...first, text: 'é'.repeat(129) }])).toBe(false);
  expect(validateCreatorStudio({ ...emptyCreatorStudio(), dialogueCues: cues })).toEqual([]);
});

it('keeps timed sounds and effects tied to the selected camera range', () => {
  const soundEmitterId = '11111111-1111-4111-8111-111111111111';
  const effects = [{id:'flash',atMs:3000,durationMs:1000,kind:'flash' as const,soundEmitterId}];
  expect(validEffectCues(effects)).toBe(true);
  expect(validEffectCues([...effects,{...effects[0],id:'overlap',atMs:3500}])).toBe(false);
  expect(effectAt(effects, 3500)).toEqual({color:'#fff',opacity:0.5});
  expect(effectAt([{...effects[0],kind:'fadeOut'}],4500)).toEqual({color:'#000',opacity:1});
  const dialogue = [{id:'line',startMs:2000,endMs:2500,text:'Test',soundEmitterId}];
  const cues = takeSounds(dialogue,effects,2000,4000);
  const observed: string[] = [];
  const frame = playTakeSounds(cues,2000,id => observed.push(id));
  frame(2000,0);frame(2001,0);frame(2999,0);
  expect(observed).toHaveLength(1);
  frame(3022,0);frame(3960,0);
  expect(observed).toHaveLength(2);
  frame(2005,1);
  expect(observed).toHaveLength(3);
  expect(takeSounds(dialogue,effects,2500,3000)).toHaveLength(0);
  const resumed: number[] = [];
  let clock = 2700;
  const resume = playTakeSounds(cues, clock, () => resumed.push(clock));
  for (clock of [2699, 2700, 3000, 3900]) resume(clock, 0);
  for (clock of [2000, 3000]) resume(clock, 1);
  expect(resumed).toEqual([3000, 2000, 3000]);
  const afterLast = playTakeSounds(cues, 3700, () => resumed.push(clock));
  for (clock of [3700, 3990]) afterLast(clock, 0);
  clock = 2000;
  afterLast(clock, 1);
  expect(resumed).toEqual([3000, 2000, 3000, 2000]);
});

it('inserts a performance without overwriting blocking or silently trimming the end',()=>{
 const pose=(atMs:number)=>({atMs,position:[0,1,2] as [number,number,number],yaw:0});
 const prior=[pose(0),pose(500)];
 expect(mergePerformance(prior,[pose(100),pose(400)]).map(c=>c.atMs)).toEqual([0,100,400,500]);
 expect(()=>mergePerformance(prior,[pose(10),pose(550)])).toThrow('overlaps');
 expect(()=>mergePerformance(prior,Array.from({length:255},(_,i)=>pose(i+1)))).toThrow('256');
 expect(prior).toHaveLength(2);
});
