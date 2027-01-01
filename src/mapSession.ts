/** Per-map UI state, separate from authored edits and build fingerprints. */
import { useCallback, useSyncExternalStore } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { MapInspection, Project, RuntimeId } from './types';
const cache = new Map<string, Record<string, unknown>>(),
  unpersisted = new Map<string, Record<string, unknown>>(),
  listeners = new Map<string, Map<string, Set<() => void>>>();
export const VR_PLAYTEST_CONTROLS = [
  {argument:'vrManualReload',key:'vr.playtest.trackedReload',label:'Test physical reload'},
  {argument:'vrTwoHands',key:'vr.playtest.twoHands',label:'Test two-handed grips'},
  {argument:'vrWorldGrip',key:'vr.playtest.worldGrip',label:'Test world grips'},
] as const;
const prefix = 'guilty-spark-map-session-v1:';
let viewWindow:string|null=null;
/** Camera/selection/scroll are window-local. The last shared snapshot is still
 * written for an explicit handoff/new window, never used to reset a live peer. */
export function configureMapViewWindow(label:string|null){viewWindow=label&&/^[\w-]{1,60}$/.test(label)?label:null;}
const transientViewKeys=['world.ai-start','world.cutscene-camera','world.cutscene-flag','world.trigger-volume','world.device-placement','world.command-list','world.compiled-bsp-switch','world.bsp-structure-witness','scenario.tool'];
const transientKey=(key:string)=>transientViewKeys.includes(key);
const viewKey=(key:string)=>/^(hud:|bitmap\.hud\.|camera\.|preview\.camera\.|scroll\.|viewport\.tags\.|bitmap\.(image|face)\.|tags\.(selection|focus|query|filter|classes|limit|contexts|context-selection|preview\.animation)$|world\.(selection|marqueeSelection|surface-selection|view|playerView|fly|ortho|bsp|mode|start|ai-start|cutscene-camera|cutscene-flag|trigger-volume|device-placement|command-list|forge-sidecar|compiled-bsp-switch|bsp-structure-witness)$|forge\.(selection|sourceSurface|tab|bspWorkshop|zone|cameraMode|mode)$|smart-edit\.open$|build\.(inputsOpen|resourcesOpen|reportOpen|historyOpen)$|bsp\.(view\.|selection$|tool$|maximized$|edgeTarget$|edgePicks$|pickingLanding$)|sourceScripts\.transport$|creator-(studio-pane|mission-expanded|black-echo-options)$|scenario\.(query|selection|tool)$)/.test(key);
// Browsing/category choices are independent UI state even without an active map.
// Appearance, input preferences, shared source and collaboration stay shared.
const windowUiKey=(key:string)=>/^(scroll\.|library\.|learning\.|community\.|interface\.section$|tools\.(advanced|dashboard|enginePackage|downloadOpen|connectRuntime)$|workspace\.layoutName$|hosting\.runtime$|director\.docked$)/.test(key);
function scoped(id:string,key:string){return viewWindow&&!id.includes(':window:')&&(windowUiKey(key)||id!=='global'&&viewKey(key))?`${id}:window:${viewWindow}`:id;}
// Re-read the storage string on every write for peer-window changes, but do not
// repeatedly decode an unchanged portrait/camera/layout record. Bound the extra
// serialized snapshots independently of the existing per-map view cache.
const storedRecords=new Map<string,{text:string|null;value:Record<string,unknown>}>();
function rememberStored(id:string,text:string|null,value:Record<string,unknown>) {
  storedRecords.delete(id);storedRecords.set(id,{text,value});
  if(storedRecords.size>8)storedRecords.delete(storedRecords.keys().next().value!);
  return value;
}

/** Subscribe only to the remembered values this view actually reads. */
export function subscribeMapSession(ids:readonly string[], key:string, listener:()=>void) {
  const unique=[...new Set(ids.map(id=>scoped(id,key)))];
  for(const id of unique) {
    let keys=listeners.get(id);
    if(!keys)listeners.set(id,keys=new Map());
    let callbacks=keys.get(key);
    if(!callbacks)keys.set(key,callbacks=new Set());
    callbacks.add(listener);
  }
  return()=>{
    for(const id of unique) {
      const keys=listeners.get(id),callbacks=keys?.get(key);
      callbacks?.delete(listener);
      if(!callbacks?.size)keys?.delete(key);
      if(!keys?.size)listeners.delete(id);
    }
  };
}
function publish(id:string, before:Record<string,unknown>, after:Record<string,unknown>) {
  cache.set(id,after);
  const pending=new Set<()=>void>();
  for(const [key,callbacks] of listeners.get(id)??[]) {
    if(Object.hasOwn(before,key)===Object.hasOwn(after,key)&&Object.is(before[key],after[key]))continue;
    for(const callback of callbacks)pending.add(callback);
  }
  for(const callback of pending)callback();
}
function stored(id: string): Record<string, unknown> | undefined {
  try {
    const text = localStorage.getItem(prefix + id);
    if (text && text.length > 262144) return;
    const known=storedRecords.get(id);
    if(known&&known.text===text)return rememberStored(id,text,known.value);
    const value = text ? JSON.parse(text) : {};
    return rememberStored(id,text,value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  } catch {
    return;
  }
}
function merged(old: Record<string, unknown>, next: Record<string, unknown>) {
  const value = { ...old };
  for (const [key, item] of Object.entries(next)) {
    // Keep stable references for unchanged layout/camera objects in peer updates.
    if (!Object.is(old[key],item) && JSON.stringify(old[key]) !== JSON.stringify(item))
      Object.defineProperty(value, key, {
        value: item,
        enumerable: true,
        writable: true,
        configurable: true,
      });
  }
  return value;
}
if (typeof window !== 'undefined')
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === null) {
      cache.clear();
      unpersisted.clear();
      storedRecords.clear();
      const pending=new Set([...listeners.values()].flatMap(keys=>[...keys.values()].flatMap(callbacks=>[...callbacks])));
      for(const callback of pending)callback();
    } else if (event.key.startsWith(prefix)) {
      const id = event.key.slice(prefix.length),
        latest = stored(id);
      if (latest === undefined) return;
      const before=cache.get(id)??{};
      if (event.newValue === null && !Object.keys(latest).length) publish(id,before,{});
      else publish(id,before,merged(merged(before, latest), unpersisted.get(id) ?? {}));
    } else return;
  });
function record(id: string) {
  let value = cache.get(id);
  if (!value) {
    value = {...stored(id)};
    cache.set(id, value!);
  }
  return value!;
}
export function readMapSession<T>(id: string, key: string, fallback: T): T {
  const local=scoped(id,key),value = record(local);
  if(local!==id&&!Object.hasOwn(value,key)&&Object.hasOwn(record(id),key))value[key]=record(id)[key];
  return Object.hasOwn(value, key) ? (value[key] as T) : fallback;
}
/** One stable subscription for source maps in a multi-map asset viewport. */
export function useMapSessionValues(ids: readonly string[], key: string, fallback: string): string {
  return useSyncExternalStore(
    listener => subscribeMapSession(ids,key,listener),
    () => JSON.stringify(ids.map(id => [id, readMapSession(id, key, fallback)])),
    () => '',
  );
}
export function writeMapSession<T>(id: string, key: string, value: T) {
  if (!id || id.length > 128 || !/^[\w.:-]{1,80}$/.test(key)) return;
  const local=scoped(id,key);
  if(local!==id){if(!transientKey(key))writeRecord(id,key,value);writeRecord(local,key,value);return;}
  writeRecord(id,key,value);
}
function writeRecord<T>(id:string,key:string,value:T){
  // Another native WebView may have saved a different key since this cache loaded.
  const before=record(id);
  const old = merged(merged(before, stored(id) ?? {}), unpersisted.get(id) ?? {});
  // Native coordinate handles are transient and window-owned; never restore an
  // unreviewed source proposal after restart or hand it to another window.
  if(transientKey(key)){
    unpersisted.set(id,{...unpersisted.get(id),[key]:value});publish(id,before,{...old,[key]:value});return;
  }
  const persistable={...old,[key]:value};for(const temporaryKey of transientViewKeys)delete persistable[temporaryKey];
  let text: string;
  try {
    if (JSON.stringify(old[key]) === JSON.stringify(value)) {
      // A peer can have changed another key before its storage event arrives.
      // Even a no-op local request must publish that acknowledged preference.
      publish(id,before,old);
      return;
    }
    text = JSON.stringify(persistable);
    if (text.length > 262144) return;
  } catch {
    return;
  }
  const next={...old,[key]:value};
  try {
    localStorage.setItem(prefix + id, text);
    rememberStored(id,text,persistable);
    const temporary=unpersisted.get(id);
    unpersisted.delete(id);
    if(temporary){const drafts=Object.fromEntries(transientViewKeys.filter(key=>Object.hasOwn(temporary,key)).map(key=>[key,temporary[key]]));if(Object.keys(drafts).length)unpersisted.set(id,drafts);}
  } catch {
    unpersisted.set(id, { ...unpersisted.get(id), [key]: value });
  }
  publish(id,before,next);
}
// Only an explicit Play with choice should outlive a change of build target.
type HostingProject = Pick<Project,'id'|'quickForge'|'activeBuildTarget'|'buildTargets'>;
export function hostingRuntime(project:HostingProject|null|undefined, preferred:RuntimeId, choice:RuntimeId|null) {
  return choice ?? project?.quickForge?.runtimeId ??
    project?.buildTargets?.find(t=>t.id===project.activeBuildTarget)?.runtimeId ?? preferred;
}

export function useHostingRuntime(project:HostingProject|null|undefined, preferred:RuntimeId) {
  const [choice,setChoice]=useMapState<RuntimeId|null>(project?.id??'global','hosting.runtime',null);
  return [hostingRuntime(project,preferred,choice),setChoice,choice!==null] as const;
}

export function useMapState<T>(
  id: string,
  key: string,
  initial: T | (() => T),
  listen = true,
): [T, Dispatch<SetStateAction<T>>] {
  const get = () => {
    const local=scoped(id,key),r = record(local);
    if(local!==id&&!Object.hasOwn(r,key)&&Object.hasOwn(record(id),key))r[key]=record(id)[key];
    let valid = Object.hasOwn(r, key);
    if (valid && typeof initial !== 'function') {
      const v = r[key];
      valid =
        initial === null
          ? v === null || typeof v === 'number' || typeof v === 'string'
          : Array.isArray(initial)
            ? Array.isArray(v)
            : typeof v === typeof initial;
      if (typeof v === 'number' && !Number.isFinite(v)) valid = false;
    }
    if (!valid) r[key] = typeof initial === 'function' ? (initial as () => T)() : initial;
    return r[key] as T;
  };
  const value = useSyncExternalStore(
    useCallback((callback:()=>void) => listen ? subscribeMapSession([id],key,callback) : () => {},[id,key,listen]),
    get,
    get,
  );
  const set: Dispatch<SetStateAction<T>> = (next) =>
    writeMapSession(id, key, typeof next === 'function' ? (next as (value: T) => T)(get()) : next);
  return [value, set];
}

/** Navigation hint only; the desktop verifies actual native source/build ownership. */
export interface CompiledSourceHint { sourceProjectId:string;buildId:string;outputSha256:string }
export const COMPILED_SOURCE_KEY='native.compiledSource';
const nativeId=(value:unknown):value is string=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
export function compiledSourceSessionId(project:Project|null) {
  const sha=project?.source?.sha256;
  return sha&&/^[0-9a-f]{64}$/i.test(sha)?'compiled-output:'+sha.toLowerCase():'global';
}
export function compiledSourceHint(value:unknown,project:Project|null):CompiledSourceHint|null {
  if(!value||typeof value!=='object'||!project?.source)return null;
  const hint=value as Partial<CompiledSourceHint>;
  return nativeId(hint.sourceProjectId)&&nativeId(hint.buildId)&&hint.sourceProjectId!==project.id&&
    typeof hint.outputSha256==='string'&&/^[0-9a-f]{64}$/i.test(hint.outputSha256)&&
    hint.outputSha256.toLowerCase()===project.source.sha256.toLowerCase()
    ?{sourceProjectId:hint.sourceProjectId,buildId:hint.buildId,outputSha256:hint.outputSha256.toLowerCase()}:null;
}
/** Called only after open_built_map succeeded; never copies authored state or receipts. */
export function rememberCompiledSource(sourceProjectId:string,buildId:string,output:Project) {
  if(![13,609].includes(output.source?.cacheVersion??0))return;
  const hint=compiledSourceHint({sourceProjectId,buildId,outputSha256:output.source?.sha256},output);
  if(hint)writeMapSession(compiledSourceSessionId(output),COMPILED_SOURCE_KEY,hint);
}

/** Carry view preferences across a new immutable cache revision, never game handles. */
export function copyMapViewSession(
  from: string,
  to: string,
  before: MapInspection | null,
  after: MapInspection | null,
) {
  if (from === to) return;
  // A peer may have updated the shared handoff since this window last moved.
  const prior = { ...record(from) };
  const local = scoped(from, 'camera.world.PerspectiveCamera');
  if (local !== from) {
    for (const [key, value] of Object.entries(record(local))) {
      if (scoped(from, key) === local) prior[key] = value;
    }
  }
  const safe =
    /^(?:camera\.(?:world|forge|bsp|machinima)\.(?:PerspectiveCamera|OrthographicCamera)$|scroll\.|workspace$|tags\.(?:query|filter|limit|advanced)$|world\.(?:query|mode|snap|grid|view|ortho|fly|playerView)$|tools\.open$|hosting\.(?:runtime|tab)$|servers\.(?:provider|filter)$)/;
  for (const [key, value] of Object.entries(prior)) if (safe.test(key)) writeMapSession(to, key, value);
  for (const key of ['tags.selection', 'tags.focus']) {
    const old = before?.tags.find((tag) => tag.id === prior[key]);
    const matches = old
      ? (after?.tags.filter(
          (tag) =>
            tag.class === old.class &&
            tag.path.replaceAll('\\', '/').toLowerCase() === old.path.replaceAll('\\', '/').toLowerCase(),
        ) ?? [])
      : [];
    writeMapSession(to, key, matches.length === 1 ? matches[0].id : null);
  }
  writeMapSession(to, 'level.target', 'source');
}
