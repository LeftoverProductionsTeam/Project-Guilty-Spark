import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { Vector3 } from 'three';
import type { Vec3 } from '../types';

type MarqueeSelection = (contains: (position: Vec3) => boolean, additive: boolean) => void;

/** Orbit and the transform gizmo retain their normal pointer-down handling.
 * Once an Alt gesture crosses the drag threshold, only the marquee consumes motion. */
export function useViewportMarquee(
  enabled: boolean, busy: () => boolean, select: MarqueeSelection,
  suppressClick: () => void,
) {
  const { gl, camera } = useThree();
  const callbacks = useRef({ busy, select, suppressClick });
  callbacks.current = { busy, select, suppressClick };
  useEffect(() => {
    if (!enabled) return;
    const canvas = gl.domElement;
    canvas.dataset.gsMarquee = 'ready';
    let drag: { id: number; x: number; y: number; box?: HTMLDivElement } | null = null;
    const cancel = () => { drag?.box?.remove(); drag = null; };
    const cancelWithEscape = (event: KeyboardEvent) => {
      if (!drag || event.key !== 'Escape') return;
      if (drag.box) {
        callbacks.current.suppressClick();
        event.preventDefault();
        event.stopPropagation();
      }
      cancel();
    };
    const begin = (event: PointerEvent) => {
      if (event.altKey && event.button === 0 && event.isPrimary) {
        cancel();
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    };
    const bounds = (event: PointerEvent, x: number, y: number) => {
      const rect = canvas.getBoundingClientRect();
      const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
      const endX = clamp(event.clientX, rect.left, rect.right), endY = clamp(event.clientY, rect.top, rect.bottom);
      return { rect, left: Math.min(x, endX), top: Math.min(y, endY), right: Math.max(x, endX), bottom: Math.max(y, endY) };
    };
    const move = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      if (callbacks.current.busy() || (event.buttons & 1) === 0) { cancel(); return; }
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!drag.box && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      if (!drag.box) {
        drag.box = document.createElement('div');
        drag.box.className = 'viewport-marquee';
        drag.box.setAttribute('aria-hidden', 'true');
        canvas.parentElement?.append(drag.box);
      }
      const box = bounds(event, drag.x, drag.y);
      Object.assign(drag.box.style, { left: box.left + 'px', top: box.top + 'px',
        width: (box.right - box.left) + 'px', height: (box.bottom - box.top) + 'px' });
    };
    const finish = (event: PointerEvent) => {
      if (!drag || drag.id !== event.pointerId) return;
      const rectangle = drag.box && bounds(event, drag.x, drag.y);
      cancel();
      if (!rectangle || callbacks.current.busy()) return;
      const { rect, left, top, right, bottom } = rectangle;
      const projected = new Vector3();
      const contains = (position: Vec3) => {
        projected.fromArray(position).project(camera);
        if (projected.z < -1 || projected.z > 1) return false;
        const x = rect.left + (projected.x + 1) * rect.width / 2;
        const y = rect.top + (1 - projected.y) * rect.height / 2;
        return x >= left && x <= right && y >= top && y <= bottom;
      };
      callbacks.current.select(contains, event.shiftKey || event.ctrlKey || event.metaKey);
      callbacks.current.suppressClick();
    };
    canvas.addEventListener('pointerdown', begin, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish, true);
    window.addEventListener('pointercancel', cancel, true);
    window.addEventListener('keydown', cancelWithEscape, true);
    window.addEventListener('blur', cancel);
    return () => {
      cancel();
      delete canvas.dataset.gsMarquee;
      canvas.removeEventListener('pointerdown', begin, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish, true);
      window.removeEventListener('pointercancel', cancel, true);
      window.removeEventListener('keydown', cancelWithEscape, true);
      window.removeEventListener('blur', cancel);
    };
  }, [camera, enabled, gl]);
}
