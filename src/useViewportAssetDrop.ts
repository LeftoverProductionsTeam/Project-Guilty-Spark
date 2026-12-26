import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import type { IndexedAsset } from './viewportAssets';
import type { Asset, Project, Vec3 } from './types';
import { isAssetDrop } from './modelImport';
import { useWorkspaceActivity } from './components/WorkspaceActivity';

/** An in-memory, single-use request. Never replay it from a retained tab or saved session. */
export function workshopPlacement(project: Project, asset: Asset, active: () => Project | null, finish: (problem?: string) => void) {
  const projectId = project.id, source = project.source?.sha256;
  const { id, sha256 } = asset;
  let pending = true;
  const cancel = (problem?: string) => {
    if (!pending) return;
    pending = false;
    finish(problem);
  };
  return {
    projectId, assetId: id, cancel,
    place(viewId: string, hit: Vec3, drop: (key: string, point: Vec3) => void) {
      if (!pending || viewId !== projectId) return;
      const current = active();
      if (!current || current.id !== projectId || current.source?.sha256 !== source ||
          !current.assets.some(a => a.kind === 'obj' && a.id === id && a.sha256 === sha256)) {
        cancel('Placement cancelled because the map or model changed.');
        return;
      }
      if (hit.some(n => !Number.isFinite(n) || Math.abs(n) > 1e6)) {
        cancel('Choose a view inside the editing world and try again.');
        return;
      }
      cancel();
      drop(projectId + ':obj:' + id, hit);
    },
  };
}

export const WorkshopPlacement = createContext<ReturnType<typeof workshopPlacement> | null>(null);

/** Pointer-driven drags also work when WebView2's native file drop owns HTML5 DnD. */
export function useViewportAssetDrop(
  projectId: string,
  viewport: MutableRefObject<HTMLElement | null>,
  point: MutableRefObject<((x: number, y: number) => Vec3 | null) | null>,
  drop: (key: string, point: Vec3, indexed?: IndexedAsset) => void,
  files?: (paths: string[], point: Vec3) => void,
) {
  const [dragging, setDragging] = useState(false),
    [target, setTarget] = useState<{ key:string; x: number; y: number } | null>(null),
    callback = useRef(drop);
  callback.current = drop;
  const request = useContext(WorkshopPlacement);
  const { active } = useWorkspaceActivity();
  useEffect(() => {
    if (!active || !request || request.projectId !== projectId) return;
    // A cold editor mounts its Canvas after the workspace. Wait for the same
    // raycast used by the shelf button, with cancellation/timeout owned by App.
    let frame: number;
    const place = () => {
      const element = viewport.current;
      const rect = element?.isConnected && element.getBoundingClientRect();
      if (!rect || !rect.width || !rect.height || !point.current) {
        frame = requestAnimationFrame(place);
        return;
      }
      const hit = point.current(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (hit) request.place(projectId, hit, callback.current);
      else request.cancel('Aim the Level Editor at a surface and try placing the model again.');
    };
    frame = requestAnimationFrame(place);
    return () => cancelAnimationFrame(frame);
  }, [active, request, projectId, viewport, point]);
  const fileCallback = useRef(files);
  fileCallback.current = files;
  const pending = useRef<{ id: number; key: string; indexed?: IndexedAsset; x: number; y: number; moved: boolean } | null>(null),
    suppressClick = useRef(false);
  useEffect(() => {
    const begin=(event:Event)=>{const d=(event as CustomEvent).detail;if(d?.projectId===projectId&&typeof d.key==='string'&&d.key.length<512&&[d.pointer,d.x,d.y].every(Number.isFinite)){suppressClick.current=false;pending.current={id:d.pointer,key:d.key,x:d.x,y:d.y,moved:false};}};
    window.addEventListener('guilty-spark-asset-drag-start',begin);
    const clear = () => {
      pending.current = null;
      setDragging(false);
      setTarget(null);
    };
    const cancel = () => {
      if (pending.current) suppressClick.current = true;
      clear();
    };
    const hitViewport = (event: PointerEvent) => {
      const element = viewport.current;
      const rect = element?.getBoundingClientRect();
      if (!rect || !element?.contains(document.elementFromPoint(event.clientX, event.clientY))) return null;
      return rect;
    };
    const moved = (current: { x: number; y: number }, event: PointerEvent) =>
      Math.hypot(event.clientX - current.x, event.clientY - current.y) > 6;
    const move = (event: PointerEvent) => {
      const current = pending.current;
      if (!current || current.id !== event.pointerId) return;
      current.moved ||= moved(current, event);
      if (!current.moved) return;
      setDragging(true);
      const rect = hitViewport(event);
      setTarget(rect ? { key: current.key, x: event.clientX - rect.left, y: event.clientY - rect.top } : null);
      event.preventDefault();
    };
    const up = (event: PointerEvent) => {
      const current = pending.current;
      if (!current || current.id !== event.pointerId) return;
      if (current.moved || moved(current, event)) {
        // Recompute the surface at the release point, even if the last pointer
        // move happened before WebView rendered the current camera position.
        suppressClick.current = true;
        const hit = hitViewport(event) && point.current?.(event.clientX, event.clientY);
        if (hit) {
          // The search field may still have focus when the drag starts on a thumbnail.
          // Move focus to the destination so editor shortcuts apply after the drop.
          viewport.current?.focus({preventScroll:true});
          callback.current(current.key, hit, current.indexed);
        }
      }
      clear();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pending.current) {
        event.preventDefault();
        event.stopImmediatePropagation();
        cancel();
      }
    };
    const fileDrop = (event: Event) => {
      if (event.defaultPrevented || !fileCallback.current) return;
      const detail = (event as CustomEvent).detail;
      if (
        !detail ||
        !Array.isArray(detail.paths) ||
        !detail.paths.length ||
        detail.paths.length > 16 ||
        !detail.paths.every(isAssetDrop) ||
        !Number.isFinite(detail.x) ||
        !Number.isFinite(detail.y) ||
        !viewport.current?.contains(document.elementFromPoint(detail.x, detail.y))
      )
        return;
      const hit = point.current?.(detail.x, detail.y);
      if (hit) {
        event.preventDefault();
        fileCallback.current(detail.paths, hit);
      }
    };
    // Observe releases before renderer controls consume their bubble events.
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key, true);
    window.addEventListener('guilty-spark-asset-file-drop', fileDrop);
    return () => {
      cancel();
      window.removeEventListener('guilty-spark-asset-drag-start',begin);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('guilty-spark-asset-file-drop', fileDrop);
    };
  }, [projectId, viewport, point]);
  const acceptClick = (event?: {detail: number}) => {
    const suppressed = suppressClick.current && event?.detail !== 0;
    suppressClick.current = false;
    return !suppressed;
  };
  return {
    acceptClick,
    dragging,
    target,
    begin: (item: {key: string; indexed?: IndexedAsset}, event: ReactPointerEvent) => {
      if (event.button === 0) {
        suppressClick.current = false;
        pending.current = {
          id: event.pointerId,
          key: item.key,
          indexed: item.indexed,
          x: event.clientX,
          y: event.clientY,
          moved: false,
        };
      }
    },
    activate: (item: {key: string}, event?: {detail: number}, at?: Vec3) => {
      if (!acceptClick(event)) return;
      if (at) {callback.current(item.key, at); return;}
      const rect = viewport.current?.getBoundingClientRect();
      if (!rect) return;
      const hit = point.current?.(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (hit) callback.current(item.key, hit);
    },
  };
}
