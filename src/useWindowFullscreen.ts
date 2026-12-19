import { useCallback, useEffect, useRef, useState } from 'react';
import { getCurrentWindow,currentMonitor } from '@tauri-apps/api/window';
import { native } from './api';
// Window state survives switching tools, which remounts the workspace controls.
let restoreMaximized = false;

/** Read actual window state; remembered layouts must not pretend a window is fullscreen. */
export function useWindowFullscreen() {
  const [fullscreen, setFullscreen] = useState(false),
    [error, setError] = useState('');
  const revision = useRef(0), busy = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    let frame=0;
    const read = async () => {
      if(busy.current)return;
      const request=++revision.current;
      try {
        const value = native ? await getCurrentWindow().isFullscreen() : !!document.fullscreenElement;
        if (alive.current&&request===revision.current) setFullscreen(!!value);
      } catch {
        /* F11 still reports actionable failures through the control. */
      }
    };
    void read();
    // Coalesce native resize bursts. Late replies from before a mode switch
    // must not flip the buttons back to the previous display state.
    const stop = native ? getCurrentWindow().onResized(() => {
      if(!alive.current||frame||busy.current)return;
      frame=requestAnimationFrame(()=>{frame=0;void read();});
    }) : null;
    document.addEventListener('fullscreenchange', read);
    return () => {
      alive.current = false;
      revision.current++;
      cancelAnimationFrame(frame);
      document.removeEventListener('fullscreenchange', read);
      void stop?.then((fn) => fn());
    };
  }, []);
  const change = useCallback(async (enabled?: boolean) => {
    if (busy.current) return;
    busy.current = true;
    revision.current++;
    try {
      const active = native ? await getCurrentWindow().isFullscreen() : !!document.fullscreenElement;
      const next = enabled ?? !active;
      if (native) {
        const current = getCurrentWindow();
        // Read the maximized window's monitor before unmaximizing: its saved
        // normal position can belong to a different display or DPI scale.
        const monitor=next?await currentMonitor():null;
        if (next && !active) {
          restoreMaximized = await current.isMaximized();
          if (restoreMaximized) await current.unmaximize();
        }
        try {
          if(next&&monitor)await current.setFullscreenOnMonitor(monitor.position);
          else await current.setFullscreen(next);
          if ((await current.isFullscreen()) !== next)
            throw new Error('The window did not enter the requested display mode.');
        } catch (reason) {
          if (next && restoreMaximized && !(await current.isFullscreen())) await current.maximize();
          throw reason;
        }
        if (!next && restoreMaximized) {
          await current.maximize();
          restoreMaximized = false;
        }
      } else if (next && !active) await document.documentElement.requestFullscreen();
      else if (!next && active) await document.exitFullscreen();
      if (alive.current) {
        setFullscreen(next);
        setError('');
      }
    } catch (reason) {
      if (alive.current) {
        const actual=native?await getCurrentWindow().isFullscreen().catch(()=>undefined):!!document.fullscreenElement;
        if(alive.current&&actual!==undefined)setFullscreen(actual);
        setError('Could not switch display mode. Try F11 again after moving the window to the desired monitor. '+String(reason));
      }
    } finally {
      busy.current = false;
    }
  }, []);
  return { fullscreen, change, error };
}
