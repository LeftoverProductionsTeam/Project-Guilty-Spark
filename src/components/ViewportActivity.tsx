import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { observeWindowFocus, observeWindowVisibility } from '../windowFocus';
import { useWorkspaceActivity } from './WorkspaceActivity';
/** Static editors draw on changes. Camera/gizmo gestures, source walking and
 * recording keep their full frame clock; retained inactive maps never draw. */
export default function ViewportActivity({ continuous = false }: { continuous?: boolean }) {
  const { setFrameloop, invalidate, gl, get } = useThree();
  const {active} = useWorkspaceActivity();
  useEffect(() => {
    const canvas = gl.domElement;
    let focused = !document.hidden, visible = !document.hidden;
    const pressed = new Set<number>();
    let settle: ReturnType<typeof setTimeout> | undefined;
    const switchLoop = (mode: 'always' | 'demand' | 'never') => {
      const state = get();
      if (state.frameloop === mode) return;
      // Fiber restarts the clock when the render mode changes. Keep scene time
      // continuous across a pointer release, while excluding time spent paused.
      const elapsed = state.clock.elapsedTime;
      setFrameloop(mode);
      state.clock.elapsedTime = elapsed;
    };
    const refresh = (focused: boolean) => {
      if (!active || !visible || document.hidden || gl.getContext().isContextLost()) {
        switchLoop('never');
        // R3F stops accepting invalidations in "never", but an already queued
        // demand frame survives. WebView2 can defer it until after minimization.
        // Retire that pending frame as well; resuming explicitly invalidates.
        get().internal.frames = 0;
        gl.domElement.dataset.gsEditorActivity = 'paused';
        clearTimeout(settle);
        return;
      }
      const interactive = focused && (pressed.size > 0 || document.pointerLockElement === canvas);
      gl.domElement.dataset.gsEditorActivity = continuous ? 'continuous' : interactive ? 'interactive' : focused ? 'idle' : 'background';
      switchLoop(continuous || interactive ? 'always' : 'demand');
      invalidate();
      clearTimeout(settle);
      // Final diagnostics/orbit damping settle after the gesture. This is one
      // frame, not a hidden perpetual render timer.
      if (!continuous && !interactive) settle = setTimeout(() => { if (active&&visible&&!document.hidden) invalidate(); }, 300);
    };
    const down = (event: PointerEvent) => { pressed.add(event.pointerId); refresh(focused); };
    const up = (event: PointerEvent) => { if (pressed.delete(event.pointerId)) refresh(focused); };
    const pointerLock = () => refresh(focused);
    // Restoring GPU storage does not invalidate a demand-rendered scene.
    // Resume only eligible views; inactive editors keep their paused state.
    const context = () => { pressed.clear(); refresh(focused); };
    canvas.addEventListener('webglcontextlost', context);
    canvas.addEventListener('webglcontextrestored', context);
    const focus = (value: boolean) => { focused = value; if (!value) pressed.clear(); refresh(value); };
    canvas.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    canvas.addEventListener('lostpointercapture', up);
    document.addEventListener('pointerlockchange', pointerLock);
    const stopFocus = observeWindowFocus(focus);
    const stopVisibility = observeWindowVisibility(value => {visible=value;if (!value) pressed.clear();refresh(focused);});
    return () => {
      clearTimeout(settle);
      stopFocus();
      stopVisibility();
      canvas.removeEventListener('webglcontextlost', context);
      canvas.removeEventListener('webglcontextrestored', context);
      canvas.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      canvas.removeEventListener('lostpointercapture', up);
      document.removeEventListener('pointerlockchange', pointerLock);
    };
  }, [active, continuous, setFrameloop, invalidate, gl, get]);
  return null;
}
