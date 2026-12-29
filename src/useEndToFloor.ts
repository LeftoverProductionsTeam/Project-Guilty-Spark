import { useCallback, useEffect, useRef, useState } from 'react';
import { Box3, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { call } from './api';
import { isEditingText } from './editorFlight';
import { beginProjectMutation } from './projectMutation';
import { collisionBounds, floorSnapDelta } from './floorSnap';
import type { CollisionMesh, FloorSurface } from './floorSnap';
import type { MeshData, Project, SceneObject } from './types';
import { useWorkspaceActivity } from './components/WorkspaceActivity';
export interface DropBody {
  id: string;
  name: string;
  matrix: Matrix4;
  preview?: CollisionMesh;
  collision?: CollisionMesh;
  source?: { projectId: string; sourceSha256: string; tagId: number };
  imported?: {
    projectId: string;
    assetId: string;
    sourceSha256: string;
    scale: [number, number, number];
    rotation: [number, number, number];
  };
}
const cache = new Map<string, Promise<MeshData | null>>();
/** Shared read-only collision, keyed to the exact preserved map, not a hosting runtime. */
export function loadOwnedCollision(source: NonNullable<DropBody['source']>) {
  const key = `${source.projectId}:${source.sourceSha256}:${source.tagId}`;
  let request = cache.get(key);
  if (!request) {
    if (cache.size >= 96) cache.delete(cache.keys().next().value!);
    request = call<MeshData | null>('preview_owned_object_collision', source);
    cache.set(key, request);
    const pending = request;
    request.catch(() => { if (cache.get(key) === pending) cache.delete(key); });
  }
  return request;
}
export function importedDropBody(project:Pick<Project,'assets'|'id'>,object:SceneObject,mesh:MeshData):DropBody{
  const asset=project.assets.find(row=>row.id===object.assetId);
  if(!asset)throw Error('Reopen the model in the Asset Library before snapping it.');
  const [yaw,pitch,roll]=object.rotation;
  const matrix=new Matrix4().compose(new Vector3(...object.position),
    new Quaternion().setFromEuler(new Euler(roll,pitch,yaw,'ZYX')),new Vector3(...object.scale));
  let preview:CollisionMesh=mesh;
  if(mesh.linkedCollisionBounds){
    const [lo,hi]=mesh.linkedCollisionBounds;
    const positions:number[]=[];
    for(const x of [lo[0],hi[0]])for(const y of [lo[1],hi[1]])for(const z of [lo[2],hi[2]])positions.push(x,y,z);
    preview={positions,indices:[]};
  }
  return {id:object.id,name:object.name,matrix,preview,imported:{projectId:project.id,
    assetId:asset.id,sourceSha256:asset.sha256,scale:object.scale,rotation:object.rotation}};
}
export async function collider(body: DropBody) {
  if (body.collision) return body.collision;
  // Editable OBJ bytes can change outside Spark; recheck them on every action.
  if (body.imported) return call<CollisionMesh>('preview_imported_collision', body.imported);
  if (!body.source) return null;
  return loadOwnedCollision(body.source);
}
// The selected group already applies the live transform. Load model-local geometry
// once per source revision, never once per gizmo movement or viewport frame.
export function useSelectionCollision(enabled:boolean,project:Project,object?:SceneObject){
  const selected=enabled&&object?.visible?object:undefined;
  const asset=selected?.assetId?project.assets.find(row=>row.id===selected.assetId&&row.kind==='obj'):undefined;
  const linked=selected?.sourceModel;
  const projectId=linked?.projectId??project.id;
  const hash=asset?.sha256??linked?.sourceSha256??project.source?.sha256;
  const tagId=linked?.tagId??selected?.tagId;
  const assetId=asset?.id;
  const key=hash&&(assetId||tagId!=null)?JSON.stringify([projectId,hash,assetId,tagId]):null;
  const [result,setResult]=useState<{key:string;mesh?:CollisionMesh;label:string}|null>(null);
  useEffect(()=>{
    if(!key||!hash){setResult(null);return;}
    let active=true;
    setResult(null);
    const request=assetId
      ?call<CollisionMesh>('preview_imported_collision',{projectId,assetId,sourceSha256:hash,scale:[1,1,1],rotation:[0,0,0]})
      :loadOwnedCollision({projectId,sourceSha256:hash,tagId:tagId!});
    request.then(mesh=>{
      if(active)setResult(mesh?.indices.length?{key,mesh,label:'Gold outline · '+mesh.indices.length/3+' collision triangles'}
        :{key,label:'No readable collision for this object'});
    }).catch(error=>{if(active)setResult({key,label:'Collision unavailable · '+String(error)});});
    return ()=>{active=false;};
  },[key,hash,projectId,assetId,tagId]);
  return !key?null:result?.key===key?result:{label:'Loading object collision…',mesh:undefined};
}

export default function useEndToFloor(config: {
  enabled: boolean;
  revision: readonly unknown[];
  projectId?: string;
  selectionKey: string;
  readGeometry: () => {
    selected: DropBody[];
    others: DropBody[];
    terrain?: CollisionMesh | null;
  };
  onAction?: (action: (() => void) | null) => void;
  /** Structural brush seams need exact contact; placed objects keep a small clearance. */
  clearance?: number;
  onDrop: (delta: number) => void | boolean | Promise<void | boolean>;
  onError: (message: string) => void;
}) {
  const activity = useWorkspaceActivity();
  const latest = useRef(config);
  const busy = useRef(false);
  const mounted = useRef(false);
  const mountRevision = useRef(0);
  latest.current = { ...config, enabled: config.enabled && activity.active };

  const snap = useCallback(() => {
    const request = latest.current;
    if (!mounted.current || !request.enabled || !request.selectionKey || busy.current ||
      document.querySelector('[role="dialog"]'))
      return false;
    busy.current = true;
    const mount = mountRevision.current;
    const release = request.projectId ? beginProjectMutation(request.projectId) : undefined;
    let failure: Error | undefined;
    void (async () => {
      const { selected, others, terrain } = request.readGeometry();
      if (!selected.length) return;
      const bounds = await Promise.all(
        selected.map(async body => collisionBounds((await collider(body)) ?? body.preview, body.matrix)),
      );
      const footprint = bounds.reduce((box, item) => box.union(item), new Box3());
      const nearby = others.filter(body => {
        const candidate = collisionBounds(body.preview ?? body.collision, body.matrix);
        return candidate.min.x <= footprint.max.x && candidate.max.x >= footprint.min.x &&
          candidate.min.y <= footprint.max.y && candidate.max.y >= footprint.min.y &&
          candidate.min.z <= footprint.max.z;
      });
      if (nearby.length > 24)
        throw Error('Too many overlapping collision objects. Narrow the selection before snapping.');
      const surfaces: FloorSurface[] = terrain ? [{ mesh: terrain, matrix: new Matrix4() }] : [];
      for (const body of nearby) {
        const mesh = await collider(body);
        if (mesh) surfaces.push({ mesh, matrix: body.matrix });
      }

      if (!mounted.current || mountRevision.current !== mount) return;
      const current = latest.current;
      if (!current.enabled || current.selectionKey !== request.selectionKey ||
        current.revision.some((value, index) => value !== request.revision[index]))
        throw Error('The selection or geometry changed. Try snapping again.');
      const delta = floorSnapDelta(bounds, surfaces, request.clearance);
      if (delta === null) throw Error('No supporting collision surface was found below the selection.');
      if (Math.abs(delta) > 0.0002 && await current.onDrop(delta) === false)
        failure = Error('The floor adjustment was rejected. Review the current placement before saving again.');
    })().catch(error => {
      failure = Error(`Floor snap: ${error instanceof Error ? error.message : String(error)}`);
      if (mounted.current && mountRevision.current === mount) latest.current.onError(failure.message);
    }).finally(() => {
      release?.(failure);
      busy.current = false;
    });
    return true;
  }, []);

  useEffect(() => {
    mounted.current = true;
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'End' || event.repeat || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || isEditingText(event.target))
        return;
      if (snap()) event.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => {
      mounted.current = false;
      mountRevision.current++;
      window.removeEventListener('keydown', key);
    };
  }, [snap]);

  useEffect(() => {
    const onAction = config.onAction;
    if (!onAction) return;
    // The Inspector can render before the 3D view has accepted a selection.
    // Do not expose an enabled button that would silently ignore the click.
    onAction(config.enabled && activity.active && config.selectionKey ? snap : null);
    return () => onAction(null);
  }, [config.onAction, config.enabled, config.selectionKey, activity.active, snap]);

  return snap;
}
