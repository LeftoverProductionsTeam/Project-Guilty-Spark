import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { createVisualPipeline } from '../visualPipeline';
import { renderFeatures } from '../renderFeatures';
import type { RenderFeatures } from '../renderFeatures';
export default function SceneEffects({
  settings,
  transparentBackground = false,
  materialRevision,
}: {
  settings?: RenderFeatures | null;
  transparentBackground?: boolean;
  materialRevision?: object;
}) {
  const profile = renderFeatures(settings),
    { gl, scene, camera, size, viewport } = useThree();
  const pipeline = useMemo(
    () =>
      profile.enabled
        ? createVisualPipeline(gl, scene, camera, profile.bloom, false, transparentBackground)
        : null,
    [gl, scene, camera, profile.enabled, profile.bloom, transparentBackground],
  );
  useEffect(() => () => pipeline?.dispose(), [pipeline]);
  useEffect(() => {
    pipeline?.resize(size.width, size.height, viewport.dpr, profile.quality);
  }, [pipeline, size.width, size.height, viewport.dpr, profile.quality]);
  const signature=JSON.stringify(profile);
  useLayoutEffect(()=>{
    scene.userData.gsRenderFeatures=profile;
    scene.userData.gsLinearOutput=!!pipeline;
    gl.domElement.dataset.gsRenderFeatures=signature;
    pipeline?.update(profile);
  },[scene,gl,pipeline,signature]);
  useEffect(
    () => () => {
      delete scene.userData.gsRenderFeatures;
      delete scene.userData.gsLinearOutput;
      delete gl.domElement.dataset.gsRenderFeatures;
    },
    [scene, gl],
  );
  // There is no previous framebuffer to preserve on entry. Draw the actual
  // scene immediately, then prepare streamed materials in the background.
  const firstFrame = useRef(true);
  const drawn = useRef<object | undefined>(undefined);
  useLayoutEffect(()=>{ firstFrame.current=true; },[gl,scene]);
  const prepared = useShaderPreparation(pipeline ? undefined : materialRevision, true);
  useFrame(() => {
    if (!firstFrame.current && drawn.current!==materialRevision && !prepared()) return;
    firstFrame.current=false;
    if (pipeline) {
      pipeline.composer.render();
    } else gl.render(scene, camera);
    drawn.current=materialRevision;
  }, 1);
  return null;
}

// Call from the frame loop after the scene has mounted. Drivers without
// parallel linking keep the normal synchronous path and shader diagnostics.
export function useShaderPreparation(materialRevision?: object, streaming=false) {
  const {gl,scene,camera,invalidate}=useThree();
  const preparation = useRef<{ revision: object; frameReady: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => () => {
    clearTimeout(timer.current);
    preparation.current = null;
  }, [gl, scene, camera, streaming ? !!materialRevision : materialRevision]);
  return () => {
    if (materialRevision && !gl.xr.isPresenting && !gl.getContext().isContextLost() &&
      gl.extensions.has('KHR_parallel_shader_compile')) {
      // A stream of arrivals must not restart the wait on every frame.
      // Once the pending batch is ready, let one frame through even if
      // later slots arrived while it was linking.
      const current=preparation.current;
      if(streaming && current && !current.frameReady){
        current.revision=materialRevision;
        return false;
      }
      if (current?.revision!==materialRevision) {
        const batch = { revision: materialRevision, frameReady: false };
        preparation.current = batch;
        const ready = () => {
          if (preparation.current !== batch || batch.frameReady) return;
          clearTimeout(timer.current);
          batch.frameReady = true;
          invalidate();
        };
        try {
          // Keep the previous framebuffer until the driver has linked this
          // material revision. Rendering sooner forces shader-log readback.
          timer.current = setTimeout(ready, 2500);
          void gl.compileAsync(scene, camera).then(ready, ready);
        } catch {
          ready();
        }
      }
      return preparation.current?.frameReady;
    }
    return true;
  };
}
