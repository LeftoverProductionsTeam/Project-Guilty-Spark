import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import * as THREE from 'three';
import TransformControls from './HaloTransformControls';
import { passageRails } from '../bspAssembly';
import { moveWorkshopVertices, workshopPivot } from '../bspWorkshop';
import type { BspBrush, BspTool, WorkshopSelection } from '../bspWorkshop';
import { workshopPartSelection, workshopPickGeometry } from '../bspPicking';
import type { Vec3 } from '../types';

export function BspSourcePicker({
  brushes,
  tool,
  onSelect,
}: {
  brushes: BspBrush[];
  tool: BspTool;
  onSelect: (selection: WorkshopSelection) => void;
}) {
  const { camera, gl } = useThree(),
    surface = useMemo(() => workshopPickGeometry(brushes), [brushes]);
  useEffect(() => () => surface.geometry.dispose(), [surface]);
  return (
    <mesh
      geometry={surface.geometry}
      onClick={(event) => {
        if (event.button !== 0 || event.delta > 5) return;
        event.stopPropagation();
        const hit = surface.hits[event.faceIndex ?? -1];
        if (!hit) return;
        const rect = gl.domElement.getBoundingClientRect();
        onSelect(
          workshopPartSelection(
            hit.brush,
            hit.face,
            tool,
            { x: event.clientX, y: event.clientY },
            (position) => {
              const p = new THREE.Vector3(...position).project(camera);
              return {
                x: rect.left + ((p.x + 1) * rect.width) / 2,
                y: rect.top + ((1 - p.y) * rect.height) / 2,
              };
            },
          ),
        );
      }}
    >
      <meshBasicMaterial side={THREE.DoubleSide} colorWrite={false} depthWrite={false} />
    </mesh>
  );
}

/** Face/edge/vertex movement changes existing brush source. The normal native
 * validation and single transaction remain authoritative when the drag ends. */
export function BspPartGizmo({
  brush,
  vertices,
  snap,
  onChange,
  onDrag,
}: {
  brush: BspBrush;
  vertices: number[];
  snap: number;
  onChange: (brush: BspBrush) => void;
  onDrag: (dragging: boolean) => void;
}) {
  const target = useRef<THREE.Group>(null),
    moving = useRef(false);
  const signature = JSON.stringify([brush, vertices]);
  const pivot = useMemo(
    () => workshopPivot(brush, vertices),
    [signature],
  );
  const [preview, setPreview] = useState<BspBrush | null>(null);
  const surface = useMemo(() => (preview ? workshopPickGeometry([preview]) : null), [preview]);
  useEffect(() => () => surface?.geometry.dispose(), [surface]);
  useEffect(
    () => () => {
      if (moving.current) onDrag(false);
    },
    [],
  );
  const delta = (): Vec3 => target.current!.position.toArray().map((v, k) => v - pivot[k]) as Vec3;
  return (
    <>
      <group ref={target} position={pivot} />
      {surface && (
        <mesh geometry={surface.geometry} raycast={() => {}}>
          <meshBasicMaterial wireframe color="#a3ffe3" transparent opacity={0.8} depthWrite={false} />
        </mesh>
      )}
      <TransformControls
        object={target as React.RefObject<THREE.Object3D>}
        mode="translate"
        space="world"
        translationSnap={snap || null}
        onMouseDown={() => {
          moving.current = true;
          onDrag(true);
        }}
        onObjectChange={() => {
          if (moving.current && target.current) setPreview(moveWorkshopVertices(brush, vertices, delta()));
        }}
        onMouseUp={() => {
          if (!moving.current || !target.current) return;
          const movement = delta();
          moving.current = false;
          setPreview(null);
          // The source remains authoritative even when native validation refuses
          // this edit. Never leave a rejected drag's gizmo at its proposed point.
          target.current.position.fromArray(pivot);
          if (Math.hypot(...movement) > 1e-6) onChange(moveWorkshopVertices(brush, vertices, movement));
          onDrag(false);
        }}
      />
    </>
  );
}

type TunnelSize = { width: number; height: number };
const tunnelPickFaces = new Uint16Array([
  0,1,3, 0,3,2, 4,6,7, 4,7,5,
  0,4,5, 0,5,1, 2,3,7, 2,7,6,
  0,2,6, 0,6,4, 1,5,7, 1,7,3,
]);

export function TunnelDimensions({
  point, points, size, transform, selected, label, canResize, onSelect, onPick, onSize, onMove, onTransform, moving,
}: {
  point: Vec3;
  points: Vec3[];
  size: TunnelSize;
  transform: { length: number; yaw: number };
  selected: boolean;
  label: string;
  canResize: boolean;
  onSelect: () => void;
  onPick: () => void;
  onSize: (axis: keyof TunnelSize, size: number) => void;
  onMove?: () => void;
  onTransform?: (axis: 'length' | 'yaw', value: number) => void;
  moving?: boolean;
}) {
  // Pointer/keyboard samples change only this outline. One completed gesture
  // updates the shared draft and queues the native preview.
  const [dimension, setDimension] = useState<{ axis: keyof TunnelSize; value: number } | null>(null);
  const pendingDimension = useRef<typeof dimension>(null);
  const clearDimension = () => {
    pendingDimension.current = null;
    setDimension(null);
  };
  const finishDimension = () => {
    const pending = pendingDimension.current;
    if (!pending) return;
    clearDimension();
    onSize(pending.axis, pending.value);
  };
  const width = dimension?.axis === 'width' ? dimension.value : size.width;
  const height = dimension?.axis === 'height' ? dimension.value : size.height;
  const rails=useMemo(()=>passageRails(points,width),[points,width]);
  const segments = useMemo(() => points.slice(1).flatMap((end, index) => {
    const [x, y, z] = points[index];
    const dx = end[0] - x, dy = end[1] - y, dz = end[2] - z;
    const run = Math.hypot(dx, dy);
    if (run < 1e-6) return [];
    const half = width / 2;
    const edge = (side: number, height: number): Vec3[] => [
      [-run / 2 + side*rails[index].start, side, height - dz / 2], [run / 2 + side*rails[index].end, side, height + dz / 2],
    ];
    const corners = [edge(-half, 0), edge(half, 0), edge(-half, height), edge(half, height)];
    return [{
      position: [x + dx / 2, y + dy / 2, z + dz / 2] as Vec3,
      yaw: Math.atan2(dy, dx), corners,
      vertices: new Float32Array(corners.flat(2)),
    }];
  }), [points, width, height, rails]);
  return <>
    {!moving && segments.map(({position, yaw, corners, vertices}, index) => {
      return <group key={index} position={position} rotation={[0, 0, yaw]} name="authored tunnel segment" userData={{viewportDrawCategory:"debug"}}>
        <mesh onClick={event=>{
          if (event.button !== 0 || event.delta > 5 || event.altKey || event.ctrlKey || event.shiftKey) return;
          event.stopPropagation();
          onPick();
        }}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[vertices, 3]}/>
            <bufferAttribute attach="index" args={[tunnelPickFaces, 1]}/>
          </bufferGeometry>
          <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide}/>
        </mesh>
        {selected && corners.map((points, edgeIndex) => <Line userData={{viewportDrawCategory:"selection"}} key={edgeIndex} points={points}
          color="#82ded0" lineWidth={2} raycast={() => null}/>)}
        {selected && [0,1].map(end => <Line userData={{viewportDrawCategory:"selection"}} key={'rim-'+end} points={[0,1,3,2,0].map(i=>corners[i][end])}
          color="#82ded0" lineWidth={2} raycast={() => null}/>)}
      </group>;
    })}
    <Html position={point} center>
    <div className="bsp-viewport-dimensions" onPointerDown={event => event.stopPropagation()}>
      <button type="button" aria-expanded={selected} title={canResize ? 'Select the entire tunnel. Resize to rebuild the openings from the source BSPs.' : 'Show route points. Resizing a compiled tunnel requires its original connection project.'} onClick={onSelect}>{label}</button>
      {selected && onMove && <button type="button" aria-pressed={!!moving} onClick={onMove}>{moving ? "Edit points" : "Move passage"}</button>}
      {selected && canResize && !moving && <div className="bsp-viewport-dimension-fields">
        {(['width', 'height'] as const).map(axis => <label key={axis}>
          <span>{axis === 'width' ? 'Width' : 'Height'}</span>
          <input type="range" aria-label={'Tunnel ' + axis} min={axis === 'width' ? 0.8 : 1} max={16} step={0.1}
            value={axis === 'width' ? width : height} onChange={event => {
              const next = { axis, value: event.currentTarget.valueAsNumber };
              pendingDimension.current = next;
              setDimension(next);
            }}
            onPointerUp={finishDimension} onPointerCancel={clearDimension} onBlur={finishDimension}
            onKeyDown={event => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                clearDimension();
              }
            }}
            onKeyUp={event => {
              if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) finishDimension();
            }}/>
          <output>{(axis === 'width' ? width : height).toFixed(1)}</output>
        </label>)}
        {onTransform && (['length', 'yaw'] as const).map(axis => {
          const value = Number(transform[axis].toFixed(3));
          return <label key={axis}>
            <span>{axis === 'length' ? 'Length' : 'Yaw'}</span>
            <input key={value} type="number" aria-label={'Tunnel ' + axis}
              min={axis === 'length' ? 0.001 : undefined} step="any" defaultValue={value}
              onBlur={event => {
                const raw = event.currentTarget.valueAsNumber;
                event.currentTarget.value = String(value);
                if (Number.isFinite(raw) && raw !== value) onTransform(axis, raw);
              }}
              onKeyDown={event => {
                if (event.key === 'Escape') event.currentTarget.value = String(value);
                if (event.key === 'Enter' || event.key === 'Escape') {
                  event.stopPropagation();
                  event.currentTarget.blur();
                }
              }}/>
            <span>{axis === 'length' ? 'units' : '°'}</span>
          </label>;
        })}
      </div>}
    </div>
    </Html>
  </>;
}

/** Manipulate draft route points in the same snapped world-space controls as brush edits. */
export function BspRouteGizmo({ points, selected, onSelect, snap, enabled, gradeLimit, routeWidth=0, fixedEnds, donor=false, squareLabel="Drag BSP square", movingPath, onChange, onDrag, onPointPreview }: {
  points: Vec3[]; selected: number; onSelect?: (index: number) => void;
  snap: boolean; enabled: boolean; gradeLimit?: number; routeWidth?:number; fixedEnds?: boolean; donor?:boolean;
  squareLabel?: string;
  movingPath?: Vec3[];
  onPointPreview?: (point:Vec3|null)=>void;
  onChange: (index: number, point: Vec3) => void; onDrag: (dragging: boolean) => void;
}) {
  const [movingPoint, setMovingPoint] = useState<Vec3 | null>(null);
  const {camera,gl}=useThree();
  const planeDrag=useRef<{pointer:number;start:THREE.Vector3;origin:Vec3;point:Vec3}|null>(null);
  const group = useRef<THREE.Group>(null);
  const moving = useRef(false);
  const fixed = (i: number) => fixedEnds && (i < 2 || i >= points.length - 2);
  const index = fixedEnds ? Math.max(2, Math.min(selected, points.length - 3)) : Math.min(selected, points.length - 1);
  const pivot = fixed(index) ? undefined : points[index];
  const display = movingPath && pivot
    ? movingPath.map(point => movingPoint ? point.map((value, axis) => value + movingPoint[axis] - pivot[axis]) as Vec3 : point)
    : movingPoint ? points.map((point, i) => i === index ? movingPoint : point) : points;
  useEffect(() => () => { if (moving.current||planeDrag.current) { onDrag(false); onPointPreview?.(null); } }, []);
  function planeHit(event:PointerEvent<HTMLButtonElement>,z:number){
    const rect=gl.domElement.getBoundingClientRect();
    if(!rect.width||!rect.height)return null;
    const ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((event.clientX-rect.x)/rect.width*2-1,1-(event.clientY-rect.y)/rect.height*2),camera);
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),-z),new THREE.Vector3());
  }
  function finishPlaneDrag(event:PointerEvent<HTMLButtonElement>,commit:boolean){
    const drag=planeDrag.current;
    if(!drag||drag.pointer!==event.pointerId)return;
    event.stopPropagation();
    planeDrag.current=null;
    setMovingPoint(null);
    onPointPreview?.(null);
    onDrag(false);
    if(commit&&drag.point.some((value,axis)=>Math.abs(value-drag.origin[axis])>1e-6))onChange(index,drag.point);
  }
  const rails=passageRails(display,routeWidth);
  return <>
    {display.slice(1).map((end, i) => {
      const start = display[i];
      const rail=rails[i];
      const excessive = gradeLimit !== undefined && (rail.sharp||rail.folded||rail.run < 0.5 || Math.abs(end[2] - start[2]) > rail.inside * gradeLimit);
      return <Line key={i} points={[start,end]} color={excessive ? '#ff617a' : '#9cf8e2'}
        lineWidth={excessive ? 4 : 2} depthTest={false} renderOrder={1001} raycast={() => null} />;
    })}
    {!donor&&onSelect&&display.map((point, i) => <mesh userData={{viewportDrawCategory:"debug"}} key={i} position={point} renderOrder={1002}
      onClick={event => { if (enabled && !fixed(i) && event.button === 0 && event.delta <= 5) { event.stopPropagation(); onSelect(i); }}}>
      <sphereGeometry args={[i === index ? 0.24 : 0.18, 12, 8]} />
      <meshBasicMaterial color={fixed(i) ? '#778d92' : i === index ? '#fff098' : '#66ddc8'} depthTest={false} />
    </mesh>)}
    {donor&&pivot&&<Html position={movingPoint??pivot} center>
      <button type="button" aria-label={squareLabel} title="Drag on the ground plane" disabled={!enabled}
        style={{width:20,height:20,padding:0,border:'1px solid #fff098',borderRadius:2,background:'#fff09855',cursor:'move',touchAction:'none'}}
        onPointerDown={event=>{
          if(!enabled||event.button!==0)return;
          const start=planeHit(event,pivot[2]);
          if(!start)return;
          event.stopPropagation();event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          planeDrag.current={pointer:event.pointerId,start,origin:pivot,point:pivot};
          onDrag(true);
        }} onPointerMove={event=>{
          const drag=planeDrag.current;
          if(!drag||drag.pointer!==event.pointerId)return;
          event.stopPropagation();
          const hit=planeHit(event,drag.origin[2]);
          if(!hit)return;
          const step=(value:number)=>snap?Math.round(value*2)/2:value;
          drag.point=[drag.origin[0]+step(hit.x-drag.start.x),drag.origin[1]+step(hit.y-drag.start.y),drag.origin[2]];
          setMovingPoint(drag.point);onPointPreview?.(drag.point);
        }} onPointerUp={event=>finishPlaneDrag(event,true)} onPointerCancel={event=>finishPlaneDrag(event,false)}
        onLostPointerCapture={event=>finishPlaneDrag(event,false)} />
    </Html>}
    {pivot && <><group ref={group} position={pivot} />
    <TransformControls object={group as React.RefObject<THREE.Object3D>}
      enabled={enabled} mode='translate' space='world' translationSnap={snap ? 0.5 : null}
      onMouseDown={() => { if (enabled) { moving.current = true; onDrag(true); } }}
      onObjectChange={() => {
        if (!moving.current || !group.current) return;
        const point=group.current.position.toArray() as Vec3;
        setMovingPoint(point);
        onPointPreview?.(point);
      }}
      onMouseUp={() => {
        if (!moving.current || !group.current) return;
        const point = group.current.position.toArray() as Vec3;
        group.current.position.fromArray(pivot);
        moving.current = false;
        setMovingPoint(null);
        onPointPreview?.(null);
        onDrag(false);
        if (Math.hypot(...point.map((axis, i) => axis - pivot[i])) > 1e-6) onChange(index, point);
      }} /></>}
  </>;
}
