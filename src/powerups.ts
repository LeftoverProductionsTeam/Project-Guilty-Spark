import type { ForgeSpawn } from './forge';
import { CLASSIC_GAME_MODES, validSpawnForMode } from './haloGametypeScenario';
import type { Vec3 } from './types';
export type PowerupEffect =
  'camouflage' | 'overshield' | 'health' | 'fragGrenade' | 'plasmaGrenade' | 'doubleSpeed';
export interface CustomPowerup {
  id: string;
  name: string;
  effect: PowerupEffect;
  durationSeconds: number;
  respawnSeconds: number;
  position: Vec3;
  facingDegrees: number;
  levitate: boolean;
  pickupModes?: string[];
  modelTag: string | null;
  pickupSound: string | null;
}
export const POWERUP_EFFECTS: { value: PowerupEffect; label: string }[] = [
  { value: 'camouflage', label: 'Active camouflage' },
  { value: 'overshield', label: 'Overshield' },
  { value: 'health', label: 'Health pickup' },
  { value: 'fragGrenade', label: 'Frag grenade pickup' },
  { value: 'plasmaGrenade', label: 'Plasma grenade pickup' },
  { value: 'doubleSpeed', label: 'Native double speed · experimental' },
];
export function createPowerup(position: Vec3 = [0, 0, 0]): CustomPowerup {
  return {
    id: crypto.randomUUID(),
    name: 'Custom camouflage',
    effect: 'camouflage',
    durationSeconds: 60,
    respawnSeconds: 90,
    position: [...position],
    facingDegrees: 0,
    levitate: true,
    modelTag: null,
    pickupSound: null,
  };
}
export function timedPowerup(effect:PowerupEffect){
  return effect==='camouflage'||effect==='doubleSpeed';
}

export type PickupSetting = 'durationSeconds'|'respawnSeconds'|'modelTag'|'pickupSound';
export function applyPickupSettings(items:CustomPowerup[],sourceId:string,fields:readonly PickupSetting[],targets:ReadonlySet<string>){
  const source=items.find(p=>p.id===sourceId);
  if(!source)throw Error('Select a pickup on the current map.');
  return items.map(item=>{
    if(item===source||item.effect!==source.effect||!targets.has(item.id))return item;
    const next={...item};
    if(fields.includes('durationSeconds')&&timedPowerup(source.effect))next.durationSeconds=source.durationSeconds;
    if(fields.includes('respawnSeconds'))next.respawnSeconds=source.respawnSeconds;
    if(fields.includes('modelTag'))next.modelTag=source.modelTag;
    if(fields.includes('pickupSound'))next.pickupSound=source.pickupSound;
    return fields.some(key=>next[key]!==item[key])?next:item;
  });
}
export function duplicatePowerup(item:CustomPowerup,offset=0):CustomPowerup {
  const copy=structuredClone(item);
  copy.id=crypto.randomUUID();
  copy.position[0]+=offset;
  const name=Array.from(item.name);
  while(new TextEncoder().encode(name.join('')).length>75)name.pop();
  copy.name=name.join('')+' copy';
  return copy;
}
export function placePowerup(items: readonly CustomPowerup[], choice: string, point: Vec3): CustomPowerup {
  if (choice.startsWith('copy:')) {
    const source = items.find(item => item.id === choice.slice(5));
    if (!source) throw Error('That pickup is no longer on this map. Choose another power-up.');
    const copy = duplicatePowerup(source);
    copy.position = [...point];
    return copy;
  }
  const effect = POWERUP_EFFECTS.find(row => row.value === choice);
  if (!effect) throw Error('Choose a supported power-up effect.');
  const next = createPowerup(point);
  next.effect = effect.value;
  next.name = effect.label.split(' · ')[0] + ' ' + (items.length + 1);
  return next;
}
// One native item can serve several modes at a shared player start.
// Keep existing recipes intact, including items active in only some modes.
export function pickupStartPlan(source: CustomPowerup, items: readonly CustomPowerup[],
  starts: readonly Pick<ForgeSpawn, 'position'|'team'|'gameModes'>[], team: number|null) {
  const matches = (a: Vec3,b: Vec3) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]) < 0.01;
  const allowed = (item: CustomPowerup,mode: typeof CLASSIC_GAME_MODES[number]) =>
    validSpawnForMode({gameModes:item.pickupModes??['allGames']},mode);
  const groups: {position:Vec3; pickupModes:string[]}[]=[];
  for(const start of starts){
    if(team!==null && start.team!==team)continue;
    const modes=CLASSIC_GAME_MODES.filter(mode=>allowed(source,mode)&&validSpawnForMode(start,mode)
      &&!items.some(item=>matches(start.position,item.position)&&allowed(item,mode)));
    if(!modes.length)continue;
    const group=groups.find(row=>matches(start.position,row.position));
    if(group)group.pickupModes=Array.from(new Set([...group.pickupModes,...modes]));
    else groups.push({position:[...start.position],pickupModes:modes});
  }
  for(const group of groups)if(group.pickupModes.length===CLASSIC_GAME_MODES.length)group.pickupModes=['allGames'];
  return groups;
}
const encoder = new TextEncoder();
export const PICKUP_PAGE_SIZE = 40;
function validPickupPath(path: string, extension: string) {
  if (!path.toLowerCase().endsWith(extension) || encoder.encode(path).length > 240 ||
      /[:<>"|?*\x00-\x1f\x7f-\x9f]/.test(path)) return false;
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1].length > extension.length && parts.every(part =>
    part && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part));
}
export function pickupFileMatches(tags:readonly [string,string][],kind:'model'|'sound',query:string,page=0){
  const needle=query.trim().toLowerCase().replaceAll('\\','/');
  const files:string[]=[];
  let skip=page*PICKUP_PAGE_SIZE;
  for(const [id,file] of tags){
    if(kind==='model'?id!=='mod2'&&id!=='mode':id!=='snd!')continue;
    const path=file.replaceAll('\\','/');
    const ext=id==='mod2'?'.gbxmodel':id==='mode'?'.model':'.sound';
    if(!path.toLowerCase().includes(needle)||!validPickupPath(path,ext))continue;
    if(skip>0){skip--;continue;}
    if(files.length===PICKUP_PAGE_SIZE)return {files,more:true};
    files.push(path);
  }
  return {files,more:false};
}

export function validatePowerups(items: CustomPowerup[]): string[] {
  const errors: string[] = [],
    ids = new Set<string>();
  if (!Array.isArray(items) || items.length > 64) return ['At most 64 custom power-up pickups per map.'];
  for (const p of items) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.id) || ids.has(p.id))
      errors.push('Invalid or duplicate power-up identity.');
    ids.add(p.id);
    const modes=p.pickupModes;
    if (modes!==undefined && (!Array.isArray(modes) || !modes.length || modes.length>4 ||
      new Set(modes).size!==modes.length || modes.some(m=>m==='allGames'?modes.length!==1:!CLASSIC_GAME_MODES.some(mode=>mode===m))))
      errors.push('Choose one to four different pickup modes or all games.');

    if (
      !p.name.trim() ||
      new TextEncoder().encode(p.name).length > 80 ||
      /[\x00-\x1f\x7f]/.test(p.name) ||
      !POWERUP_EFFECTS.some((e) => e.value === p.effect) ||
      typeof p.levitate !== 'boolean'
    )
      errors.push('Choose a power-up name and a supported native effect.');
    if (
      !Number.isFinite(p.durationSeconds) ||
      p.durationSeconds < 1 ||
      p.durationSeconds > 600 ||
      !Number.isInteger(p.respawnSeconds) ||
      p.respawnSeconds < 1 ||
      p.respawnSeconds > 3600
    )
      errors.push('Duration must be 1–600 seconds; respawn must be 1–3600 whole seconds.');
    if (
      p.position.length !== 3 ||
      p.position.some((n) => !Number.isFinite(n) || Math.abs(n) > 4096) ||
      !Number.isFinite(p.facingDegrees) ||
      Math.abs(p.facingDegrees) > 360
    )
      errors.push('Use finite map coordinates and facing from -360 to 360 degrees.');
    for (const [tag, extensions] of [
      [p.modelTag, ['.gbxmodel', '.model']],
      [p.pickupSound, ['.sound']],
    ] as const) {
      if (tag !== null && (typeof tag !== 'string' || !extensions.some(ext => validPickupPath(tag, ext))))
        errors.push('Use a valid relative ' + extensions.join('/') + ' tag path of at most 240 UTF-8 bytes without parent folders.');
    }
  }
  return [...new Set(errors)];
}
