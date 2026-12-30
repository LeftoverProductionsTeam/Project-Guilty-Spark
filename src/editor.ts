import type { Project, Tag, TagField, TagReference, Vec3 } from './types';
import {DEFAULT_HISTORY_LIMIT,validHistoryLimit} from './historyPreferences';
import {mergeForge,portableForge} from './forgeSession';
import type {QuickForgeDocument,ForgeMaterial} from './forge';
import {sameJson} from './semanticJson';
import {withPreviewDefaults} from './forgeDefaultMaterials';
// Inspections replace the tag array when a map is reloaded. Keep one index per
// immutable snapshot, shared by the viewport, inspector and tag browser.
interface TagIndex {
  byId: ReadonlyMap<number,Tag>;
  byClass: ReadonlyMap<string,readonly Tag[]>;
}
const tagIndexes=new WeakMap<readonly Tag[],TagIndex>();
export function tagIndex(tags:readonly Tag[]):TagIndex {
  const existing=tagIndexes.get(tags);
  if(existing)return existing;
  const byId=new Map<number,Tag>(),byClass=new Map<string,Tag[]>();
  for(const item of tags){
    if(!byId.has(item.id))byId.set(item.id,item);
    const group=byClass.get(item.class);
    if(group)group.push(item);else byClass.set(item.class,[item]);
  }
  const index={byId,byClass};
  tagIndexes.set(tags,index);
  return index;
}
export function lookupTag(tags:readonly Tag[]|undefined,id:number|null|undefined){
  if(tags&&id!=null)return tagIndex(tags).byId.get(id);
}
// A numeric tag ID only identifies an entry within one preserved map.
export interface SourceTagIdentity {
  projectId: string;
  sha256: string;
  tagId: number;
  tagClass: string;
  path: string;
}
export function matchesSourceTag({project,inspection}: import('./types').OpenProject, expected: SourceTagIdentity) {
  if (!expected.sha256 || project.id !== expected.projectId || project.source?.sha256 !== expected.sha256 ||
      inspection?.sha256 !== expected.sha256) return false;
  const tag = lookupTag(inspection.tags,expected.tagId);
  return tag?.class === expected.tagClass && tag.path === expected.path;
}
// Native clips belong to a weapon and its original view mesh. A staged
// reference change never authorizes a different graph on that mesh.
export function firstPersonClipSource(tags: readonly Tag[], model?: Tag, preferred?: Tag) {
  if (!model || model.external || !['mode','mod2'].includes(model.class)) return;
  const {byId,byClass}=tagIndex(tags);
  let match: {weapon: Tag; graph: Tag} | undefined;
  let ambiguous=false;
  for (const weapon of byClass.get('weap') ?? []) {
    if (weapon.external || !weapon.references.some(r=>r.label==='First-person model' && r.targetId===model.id)) continue;
    const link=weapon.references.find(r=>r.label==='First-person animation graph');
    const graph=link && byId.get(link.targetId);
    if (!graph || graph.external || graph.class!=='antr') continue;
    if (weapon.id===preferred?.id) return {weapon,graph};
    if (match && match.graph.id!==graph.id) ambiguous=true;
    match ??= {weapon,graph};
  }
  return ambiguous ? undefined : match;
}

export interface HistoryState {
  current: Project | null;
  past: Project[];
  future: Project[];
  dirty: boolean;
  saved?: Project;
  limit:number;
}
export type HistoryAction =
  | { type: 'load'; project: Project }
  | { type: 'edit'; project: Project; description: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved'; project: Project }
  | { type: 'forge-remote';projectId:string;document:QuickForgeDocument }
  | { type: 'forge-defaults';projectId:string;materials:ForgeMaterial[] }
  | { type: 'builds'; project: Project }
  | { type: 'assets'; project: Project }
  | { type: 'history-limit'; limit:number };

// History snapshots share immutable branches. Skip those branches instead of
// serializing both maps on every pointer edit, save callback or peer update.
// Preserve ordered edit comparisons and order-independent native save checks.
function sameProjectJson(a:unknown,b:unknown,ordered=true):boolean {
  if(a===b)return true;
  if(Array.isArray(a)&&Array.isArray(b)) {
    if(a.length!==b.length)return false;
    for(let i=0;i<a.length;i++) {
      if(a[i]!==b[i]&&!sameProjectJson(a[i]??null,b[i]??null,ordered))return false;
    }
    return true;
  }
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&
      Object.getPrototypeOf(a)===Object.prototype&&Object.getPrototypeOf(b)===Object.prototype&&
      !('toJSON' in a)&&!('toJSON' in b)) {
    const left=a as Record<string,unknown>,right=b as Record<string,unknown>;
    const keys=Object.keys(left),other=Object.keys(right);
    if(keys.length===other.length&&keys.every((k,i)=>ordered?k===other[i]:Object.hasOwn(right,k)))
      return keys.every(k=>sameProjectJson(left[k],right[k],ordered));
  }
  // Different shapes may still serialize identically (optional fields).
  return ordered?JSON.stringify(a)===JSON.stringify(b):sameJson(a,b);
}

export const initialHistory: HistoryState = { current: null, past: [], future: [], dirty: false,limit:DEFAULT_HISTORY_LIMIT };
// Imports register immutable files outside Undo. A slower response can predate
// another completed import, including a different kind of asset.
function registeredAssets(current: Project, incoming: Project, refresh=false) {
  if (current.assets === incoming.assets || current.source?.sha256 !== incoming.source?.sha256)
    return incoming.assets;
  // Only a library response can refresh an existing ID and invalidate its mesh.
  const merged = new Map(current.assets.map(asset => [asset.id, asset]));
  for (const asset of incoming.assets) {
    if (refresh || !merged.has(asset.id)) merged.set(asset.id,asset);
  }
  return !refresh && merged.size===current.assets.length ? current.assets : [...merged.values()];
}

export function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  if(action.type==='history-limit')return validHistoryLimit(action.limit)?{...state,limit:action.limit,past:state.past.slice(-action.limit),future:state.future.slice(0,action.limit)}:state;
  if (action.type === 'load') return { current: action.project, saved: action.project, past: [], future: [], dirty: false,limit:state.limit };
  if (action.type === 'saved') {
    const saved=action.project;
    return state.current&&saved.id===state.current.id
      ?{...state,saved,dirty:!sameAuthoredSnapshot(state.current,saved)}:state;
  }
  if (!state.current) return state;
  if(action.type==='forge-defaults'){
    const current=state.current;
    if(current.id!==action.projectId||!current.quickForge)return state;
    const runtime=current.quickForge.runtimeId;
    const apply=(p:Project)=>{
      if(!p.quickForge||p.quickForge.runtimeId!==runtime)return p;
      const materials=withPreviewDefaults(p.quickForge.materials,action.materials);
      return sameJson(materials,p.quickForge.materials)?p:{...p,quickForge:{...p.quickForge,materials}};
    };
    const next=apply(current),past=state.past.map(apply),future=state.future.map(apply);
    if(next===current&&past.every((p,i)=>p===state.past[i])&&future.every((p,i)=>p===state.future[i]))return state;
    // Resource resolution is not a new authored operation. Update complete
    // snapshots together so a delayed response cannot consume undo or erase redo.
    return {...state,current:next,past,future,dirty:state.dirty||next!==current};
  }
  if(action.type==='forge-remote'){
    if(action.projectId!==state.current.id||!state.current.quickForge)return state;
    const before=portableForge(state.current.quickForge),incoming=portableForge(action.document);
    if(sameJson(before,incoming))return state;
    const update=(p:Project)=>{
      if(!p.quickForge)return p;
      // Source before a Workshop/native admission remains a complete older
      // schema. Retrofitting only a changed brush/field would invent missing
      // portal materials or native dependencies in that undo snapshot.
      // First local verification also changes the current admission boundary;
      // preserve older complete snapshots instead of merging a session into them.
      if(!!p.quickForge.workshop!==!!before.workshop||!sameJson(p.quickForge.native?.source,before.native?.source)||!sameJson(before.native?.source,incoming.native?.source))return p;
      // A bake recipe belongs to its admitted sky. Rebase unrelated peer
      // changes into older snapshots without inventing that recipe beside a
      // different sky (or erasing the older snapshot's coherent recipe).
      const recipeSkyChanged=p.quickForge.skyPath!==before.skyPath &&
        (p.quickForge.nativeLighting||before.nativeLighting||incoming.nativeLighting);
      const snapshotIncoming=recipeSkyChanged
        ? {...incoming,skyPath:before.skyPath,nativeLighting:before.nativeLighting}
        : incoming;
      return {...p,quickForge:mergeForge(before,snapshotIncoming,p.quickForge,true)};
    };
    const current={...state.current,quickForge:action.document,modifiedAt:new Date().toISOString()};
    const comparable=(p:Project)=>({...p,modifiedAt:'',history:[],builds:[]});
    const baseline=comparable(current);
    const differs=(p:Project)=>!sameProjectJson(comparable(p),baseline);
    // Apply only the incoming properties across undo snapshots. Undo can then
    // reverse our own edit without restoring stale values from the other editor.
    return {...state,current,past:state.past.map(update).filter(differs),future:state.future.map(update).filter(differs),dirty:true};
  }
  if (action.type === 'edit') {
    if(action.project.id!==state.current.id)return state;
    const content=(p:Project)=>({...p,modifiedAt:'',history:[]});
    const assets=registeredAssets(state.current,action.project);
    const next=assets===action.project.assets?action.project:{...action.project,assets};
    if(sameProjectJson(content(next),content(state.current)))return state;
    const p = {
      ...next,
      modifiedAt: new Date().toISOString(),
      history: [
        ...action.project.history,
        { id: crypto.randomUUID(), timestamp: new Date().toISOString(), description: action.description },
      ].slice(-2000),
    };
    return { ...state, current: p, past: [...state.past, state.current].slice(-state.limit), future: [], dirty: true };
  }
  if (action.type === 'undo' && state.past.length) {
    const current=state.past.at(-1)!;
    return {...state,current,past:state.past.slice(0,-1),future:[state.current,...state.future],
      dirty:!state.saved||!sameAuthoredSnapshot(current,state.saved)};
  }
  if (action.type === 'redo' && state.future.length) {
    const current=state.future[0];
    return {...state,current,past:[...state.past,state.current].slice(-state.limit),future:state.future.slice(1),
      dirty:!state.saved||!sameAuthoredSnapshot(current,state.saved)};
  }
  if ((action.type === 'builds'||action.type==='assets') && action.project.id === state.current.id) {
    if(action.type==='assets' && action.project.source?.sha256!==state.current.source?.sha256)return state;
    const assets=action.type==='assets'?registeredAssets(state.current,action.project,true):state.current.assets;
    const merge = (p: Project) => action.type==='assets'?({ ...p, assets }):({ ...p, builds: action.project.builds });
    return {
      ...state,
      current: merge(state.current),
      past: state.past.map(merge),
      future: state.future.map(merge),
    };
  }
  return state;
}
// Native tool receipts and resources update every snapshot outside Undo.
export function sameAuthoredSnapshot(a:Project,b:Project) {
  if(a===b)return true;
  if(a.id!==b.id||a.createdAt!==b.createdAt||a.modifiedAt!==b.modifiedAt)return false;
  const authored=(p:Project)=>({...p,assets:[],builds:[],source:p.source?{...p.source,resourceDirectory:null,resourceSha256:{},audioResources:null}:null});
  return sameProjectJson(authored(a),authored(b),false);
}

export function fieldValue(project: Project, tag: Tag, field: TagField): number {
  return project.tagEdits.find((e) => e.tagId === tag.id && e.fieldKey === field.key)?.value ?? field.value;
}
export function effectiveReferenceId(project: Project, tag: Tag, reference: TagReference): number {
  const field = tag.fields.find((f) => f.kind === 'reference' && f.offset === reference.offset);
  return field ? fieldValue(project, tag, field) : reference.targetId;
}
export function setTagValue(project: Project, tag: Tag, field: TagField, value: number): Project {
  if (!Number.isFinite(value) || value < field.min || value > field.max)
    throw new Error(`${field.label} must be between ${field.min} and ${field.max}`);
  if (['i8','u8','i16','u16','i32','u32','reference'].includes(field.kind) && !Number.isInteger(value))
    throw new Error(`${field.label} must be a whole number`);
  const edits = project.tagEdits.filter((e) => e.tagId !== tag.id || e.fieldKey !== field.key);
  if (value !== field.value) edits.push({ tagId: tag.id, fieldKey: field.key, value });
  return { ...project, tagEdits: edits };
}
export function replaceVector(vector: Vec3, index: number, value: number): Vec3 {
  const copy = [...vector] as Vec3;
  if (!Number.isFinite(value) || Math.abs(value) > 1e6)
    throw new Error('Transform must be finite and within one million units');
  copy[index] = value;
  return copy;
}
export const shortPath = (path: string) => path.split(/[\\/]/).at(-1) ?? path;
export const classNames: Record<string, string> = {
  weap: 'Weapon',
  proj: 'Projectile',
  'fog ': 'Fog', wind: 'Wind', rain: 'Weather particles', effe: 'Effect', part: 'Particle', pctl: 'Particle system', pphy: 'Particle physics',
  'jpt!': 'Damage effect',
  scnr: 'Scenario',
  sbsp: 'Structure BSP',
  bitm: 'Bitmap',
  DeLa: 'UI widget', Soul: 'UI widget collection', tagc: 'Tag collection',
  ustr: 'Unicode strings', 'str#': 'Strings', font: 'Font',
  hudg: 'HUD globals', wphi: 'Weapon HUD', unhi: 'Unit HUD', grhi: 'Grenade HUD',
  'hud#': 'HUD numbers', 'hmt ': 'HUD messages', vcky: 'Virtual keyboard',
  'snd!': 'Sound',
  bipd: 'Biped',
  vehi: 'Vehicle',
  scen: 'Scenery',
  antr: 'Animation graph',
  mod2: 'Model',
  senv: 'Environment shader',
  soso: 'Model shader',
  sgla: 'Glass shader',
  spla: 'Plasma shader',
  smet: 'Meter shader',
  swat: 'Water shader',
  schi: 'Chicago shader',
  scex: 'Extended Chicago shader',
  sotr: 'Transparent shader',
  matg: 'Globals',
  actv: 'Actor variant',
  coll: 'Collision model',
  phys: 'Physics',
  eqip: 'Equipment',
  jpt: 'Damage effect',
};
export const formatNumber = (n: number) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
export function thumbnail(mesh: { positions: number[]; indices: number[] }): string | null {
  if (!mesh.positions.length) return null;
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 320;
  const c = canvas.getContext('2d');
  if (!c) return null;
  const p = mesh.positions;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    minX = Math.min(minX, p[i]);
    maxX = Math.max(maxX, p[i]);
    minY = Math.min(minY, p[i + 1]);
    maxY = Math.max(maxY, p[i + 1]);
  }
  c.fillStyle = '#0e1921';
  c.fillRect(0, 0, 640, 320);
  c.strokeStyle = '#66cbb05c';
  c.lineWidth = 0.6;
  const s = Math.min(590 / (maxX - minX || 1), 275 / (maxY - minY || 1));
  const ox = (640 - (maxX - minX) * s) / 2,
    oy = (320 - (maxY - minY) * s) / 2;
  const step = Math.max(3, Math.ceil(mesh.indices.length / 18000 / 3) * 3);
  for (let i = 0; i < mesh.indices.length; i += step) {
    c.beginPath();
    for (let j = 0; j < 3; j++) {
      const v = mesh.indices[i + j] * 3;
      const x = (p[v] - minX) * s + ox,
        y = 320 - ((p[v + 1] - minY) * s + oy);
      if (j === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.stroke();
  }
  return canvas.toDataURL('image/png');
}
