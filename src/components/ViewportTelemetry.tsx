import {addAfterEffect,useFrame,useThree} from '@react-three/fiber';
import {useEffect,useRef} from 'react';
import {Box3,Vector3} from 'three';
import type {Object3D,BufferGeometry,Camera,WebGLRenderer} from 'three';
type GizmoControl=Object3D&{enabled:boolean;worldPosition?:Vector3;camera?:Camera;object?:Object3D;space:string;mode:string;axis?:string|null;dragging?:boolean;getHelper?:()=>Object3D;_gizmo?:{picker?:Record<string,Object3D>};gizmo?:{picker?:Record<string,Object3D>}};
export const viewportDrawLabels = { terrain:'Terrain', scenery:'Scenery', objects:'Other objects',
  selection:'Selection overlays', debug:'Debug geometry', sky:'Sky', decals:'Decals',
  shadows:'Shadows', passes:'Offscreen and effects', other:'Other scene draws' } as const;
type DrawCategory = keyof typeof viewportDrawLabels;
export type ViewportDrawCounts = Record<DrawCategory, number>;

function worldDrawCategory(object: Object3D): DrawCategory {
  for (let part: Object3D | null = object; part; part = part.parent) {
    const data = part.userData;
    if (data.haloShadowReceiver) return 'shadows';
    if (data.mapDecal) return 'decals';
    if ('isTransformControlsRoot' in part || 'isTransformControlsGizmo' in part) return 'selection';
    const category = data.viewportDrawCategory as DrawCategory | undefined;
    if (category) return category;
  }
  return 'other';
}

/** Read-only canvas diagnostics used to verify actual camera/render behavior. */
export default function ViewportTelemetry(){
  const {gl,camera,controls,scene,invalidate}=useThree();const previous=useRef('');
  const box=useRef(new Box3()),point=useRef(new Vector3()),vertex=useRef(new Vector3());
  const nextSceneSample=useRef(0);
  const sample=useRef({seconds:0,frames:0,gizmo:'',decals:''});
  const rendered=useRef<{fps:number;frameMs:number}|null>(null);
  const drawSample = useRef<{ counts: ViewportDrawCounts; restore: () => void } | null>(null);
  const nextDrawSample = useRef(0);
  const lastDrawSample = useRef<{ counts: ViewportDrawCounts; sampledAt: number } | null>(null);
  // Opening the meter can occur after a demand-rendered scene has settled.
  // Request one fresh sample without keeping the renderer running while idle.
  useEffect(()=>{
    const canvas=gl.domElement;
    const request=()=>{
      if(canvas.dataset.gsDrawProfiling!=='true')return;
      nextDrawSample.current=0;
      invalidate();
    };
    canvas.addEventListener('spark-profile-frame',request);
    request();
    return ()=>canvas.removeEventListener('spark-profile-frame',request);
  },[gl,invalidate]);
  // Only instrument a sampled frame while the performance panel is open.
  // Measure before Three resets its counters for another render in the same frame.
  useFrame(() => {
    const now = performance.now();
    if (gl.domElement.dataset.gsDrawProfiling !== 'true' || now < nextDrawSample.current || drawSample.current) return;
    nextDrawSample.current = now + 500;
    const counts = Object.fromEntries(Object.keys(viewportDrawLabels).map(key => [key, 0])) as ViewportDrawCounts;
    const draw = gl.renderBufferDirect;
    const render = gl.render;
    let sceneTarget = gl.getRenderTarget();
    const measureRender: WebGLRenderer['render'] = (...args) => {
      const previousTarget = sceneTarget;
      sceneTarget = gl.getRenderTarget();
      try { render.apply(gl, args); } finally { sceneTarget = previousTarget; }
    };
    const measure: WebGLRenderer['renderBufferDirect'] = (...args) => {
      const before = gl.info.render.calls;
      draw.apply(gl, args);
      const calls = gl.info.render.calls - before;
      if (!calls) return;
      const [drawCamera, drawScene, , , object] = args;
      const category = !drawScene || drawScene.userData.viewportShadowPass ? 'shadows'
        : drawScene === scene && drawCamera === camera && gl.getRenderTarget() === sceneTarget ? worldDrawCategory(object) : 'passes';
      counts[category] += calls;
    };
    gl.renderBufferDirect = measure;
    gl.render = measureRender;
    drawSample.current = { counts, restore: () => {
      if (gl.renderBufferDirect === measure) gl.renderBufferDirect = draw;
      if (gl.render === measureRender) gl.render = render;
    } };
  }, -1000);
  useEffect(() => () => drawSample.current?.restore(), [gl]);
  useEffect(()=>addAfterEffect(()=>{
    const timing=rendered.current;if(!timing)return;rendered.current=null;
    const draws = drawSample.current;
    if (draws) {
      draws.restore();
      drawSample.current = null;
      // Material preparation can skip a frame without submitting any draws.
      if (Object.values(draws.counts).some(count => count > 0))
        lastDrawSample.current = { counts: draws.counts, sampledAt: Date.now() };
      else nextDrawSample.current = 0; // Sample the next real draw, even on an idle viewport.
    }
    if (gl.domElement.dataset.gsDrawProfiling !== 'true') lastDrawSample.current = null;
    // GPU counters before gl.render describe the previous frame and can omit
    // the final resource upload when a demand-rendered viewport goes idle.
    gl.domElement.dataset.gsPerformance=JSON.stringify({...timing,drawCalls:gl.info.render.calls,triangles:gl.info.render.triangles,geometries:gl.info.memory.geometries,textures:gl.info.memory.textures,sampledAt:Date.now(),drawBreakdown:lastDrawSample.current});
    // Picker triangles and decal counts are diagnostics. Always capture
    // the final demand frame, but avoid a scene walk per moving frame.
    const now=performance.now();
    if(gl.domElement.dataset.gsEditorActivity!=='interactive'||now>=nextSceneSample.current){
      sampleRenderedScene();
      nextSceneSample.current=now+100;
    }
  }),[gl,camera,scene]);
  function sampleRenderedScene(){
    const stats=sample.current;
    let decalState:{source:number;rendered:number;omitted:number}|undefined;
    let active:GizmoControl|undefined;
    scene.traverse(object=>{const root=object as Object3D&{isTransformControlsRoot?:boolean;isTransformControls?:boolean;controls?:GizmoControl};
      if(object.userData.mapDecalLayer)decalState={source:object.userData.sourceDecals,rendered:object.userData.renderedDecals,omitted:object.userData.omittedDecals};
      const candidate=root.isTransformControls?root as GizmoControl:root.isTransformControlsRoot?root.controls:undefined;
      if(candidate?.enabled&&candidate.object)active=candidate;});
    const decals=decalState?JSON.stringify(decalState):'';
    if(decals!==stats.decals){if(decals)gl.domElement.dataset.gsDecals=decals;else delete gl.domElement.dataset.gsDecals;stats.decals=decals;}
    if(active){
      const helper=(active._gizmo??active.gizmo)?.picker?.[active.mode]??active.getHelper?.()??active,handles:Record<string,number[]>={},rotationHandles:Record<string,number[][]>={},pickerOrigins:Record<string,number[]>={};
      helper.updateWorldMatrix(true,true);
      helper.traverse(object=>{
        if(!['X','Y','Z'].includes(object.name)||handles[object.name])return;
        box.current.setFromObject(object);if(box.current.isEmpty())return;
        pickerOrigins[object.name]=object.matrixWorld.elements.slice(12,15);
        const p=box.current.getCenter(point.current).project(camera);handles[object.name]=[p.x,p.y];
        if(active?.mode==='rotate'){
          const geometry=(object as Object3D&{geometry?:BufferGeometry}).geometry,positions=geometry?.getAttribute('position'),indices=geometry?.getIndex();
          if(positions){const samples:number[][]=[],triangles=Math.floor((indices?.count??positions.count)/3);for(let i=0;i<triangles;i+=Math.max(1,Math.floor(triangles/12))){
            point.current.set(0,0,0);for(let corner=0;corner<3;corner++){const index=indices?indices.getX(i*3+corner):i*3+corner;point.current.add(vertex.current.fromBufferAttribute(positions,index));}
            const position=point.current.multiplyScalar(1/3).applyMatrix4(object.matrixWorld).project(camera);if(position.z>=-1&&position.z<=1)samples.push([position.x,position.y]);
          }rotationHandles[object.name]=samples;}
        }
      });
      const origin=active.object!.getWorldPosition(point.current).project(camera);
      const value=JSON.stringify({controlWorldPosition:active.worldPosition?.toArray(),objectWorldOrigin:active.object!.matrixWorld.elements.slice(12,15),pickerOrigins,viewportCamera:camera.uuid,controlCamera:active.camera?.uuid,space:active.space,mode:active.mode,axis:active.axis,dragging:active.dragging,objectPosition:active.object!.position.toArray(),objectRotation:active.object!.rotation.toArray().slice(0,3),rotationHandles,origin:[origin.x,origin.y],handles});
      if(value!==stats.gizmo){gl.domElement.dataset.gsGizmo=value;stats.gizmo=value;}
    }else if(stats.gizmo){delete gl.domElement.dataset.gsGizmo;stats.gizmo='';}
  }
  useFrame((_,delta)=>{
    const stats=sample.current;stats.seconds+=delta;stats.frames++;
    rendered.current={fps:stats.seconds>0?stats.frames/stats.seconds:0,frameMs:stats.seconds*1000/stats.frames};
    const target=(controls as unknown as {target?:Vector3}|null)?.target;
    const state=JSON.stringify({position:camera.position.toArray().map(v=>+v.toFixed(5)),
      quaternion:camera.quaternion.toArray().map(v=>+v.toFixed(5)),target:target?.toArray().map(v=>+v.toFixed(5)),
      textures:gl.info.memory.textures});
    if(state!==previous.current){gl.domElement.dataset.gsCamera=state;previous.current=state;}
    // Demand rendering can stop here. The after-effect samples the actual
    // rendered picker matrices, including a mode that became visible this frame.
    stats.seconds=0;stats.frames=0;
  });return null;
}
