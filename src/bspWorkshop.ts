/** Versioned editable source; derived boolean meshes are never saved as brushes. */
import {backAndForthOrders,campaignEncounterStarts,campaignPatrolPoints,plotCampaignPoint,type NativeEncounterAppend} from './nativeOperations';
import { createBrush, forgePlayerStart, workshopStartCount } from './forge';
import { auditCaveExtensions } from './caveSeamRepair';
import type { QuickForgeDocument, ForgeBrush, BrushKind } from './forge';
import type { Vec3, NativeAssetImport } from './types';
import { add, sub, dot, cross, worldVertex, worldFaceNormal, workshopPortalSection, sameWorkshopSection, rotateVertex, composeWorkshopYaw } from './workshopSection';
export { add, sub, dot, cross, worldVertex, worldFaceNormal, workshopPortalSection } from './workshopSection';
export interface BspFace {
  id: string;
  vertices: number[];
  materialId: string;
  uvScale: [number, number];
  uvOffset: [number, number];
  uvRotation: number;
}
export interface BspBrush {
  id: string;
  name: string;
  role: 'space' | 'solid' | 'cut';
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  /** Omitted on older projects, whose authored local UVs remain unchanged. */
  worldUv?: boolean;
  vertices: Vec3[];
  faces: BspFace[];
}
export interface BspPortal {
  fit?: {brushId:string;faceId:string;fraction:number};
  id: string;
  points: Vec3[];
  materialId: string;
}
export interface BspWorkshopSource {
  schemaVersion: 1;
  brushes: BspBrush[];
  portals: BspPortal[];
}
/** Resolve evaluated triangle provenance against the current editable source.
 * An imported native triangle does not become brush source by being selected. */
export function workshopSurfaceSelection(
  source: BspWorkshopSource | undefined,
  pick: { brushId: string; faceId?: string } | null,
) {
  const brush = source?.brushes.find((b) => b.id === pick?.brushId);
  const face = brush?.faces.find((f) => f.id === pick?.faceId);
  return brush && face ? { brushId: brush.id, faceId: face.id, vertices: [...face.vertices] } : null;
}
export type BspView = 'perspective' | 'top' | 'front' | 'side';
export type BspTool =
  | 'select'
  | 'drawSpace'
  | 'drawPassage'
  | 'drawRamp'
  | 'drawSolid'
  | 'move'
  | 'rotate'
  | 'scale'
  | 'vertex'
  | 'edge'
  | 'face'
  | 'clip'
  | 'material'
  | 'measure';
export interface WorkshopSelection {
  brushId: string;
  faceId?: string;
  vertices?: number[];
}
export type WorkshopShape = 'room' | 'corridor' | 'solid' | 'ramp';
export function nextWorkshopName(brushes: readonly BspBrush[], label: string): string {
  const names = new Set(brushes.map((b) => b.name.toLocaleLowerCase()));
  for (let number = 1; number <= brushes.length + 1; number++) {
    const name = `${label} ${number}`;
    if (!names.has(name.toLocaleLowerCase())) return name;
  }
  throw Error('Choose a different volume name');
}
export function renameWorkshopBrush(brush: BspBrush, name: string): BspBrush {
  const clean = name.trim();
  if (!clean || /[\u0000-\u001f\u007f]/.test(clean) || new TextEncoder().encode(clean).length > 100)
    throw Error('Use a volume name of 1–100 UTF-8 bytes without control characters.');
  return { ...brush, name: clean };
}
/** The same convex source builders used by the example; no special demo objects. */
export function drawWorkshopShape(
  source: BspWorkshopSource,
  shape: WorkshopShape,
  lo: Vec3,
  hi: Vec3,
  material: string,
  id: string,
): BspBrush {
  const brush =
    shape === 'ramp'
      ? rampBrush(id, lo, hi, material)
      : boxBrush(id, shape === 'solid' ? 'solid' : 'space', lo, hi, material);
  return {
    ...brush,
    worldUv: true,
    name: nextWorkshopName(
      source.brushes,
      { room: 'Room', corridor: 'Corridor', solid: 'Solid', ramp: 'Ramp' }[shape],
    ),
  };
}
// A corner drag can bend several flat walls at once. Walk each affected
// outline from a boundary edge and keep the outward supporting polygons.
// Never take a hull of the whole brush — that could erase an authored edge
// or move the material boundary between two different walls.
function foldedSurface(points: Vec3[], boundary: number[]): number[][] | undefined {
  const pending = [boundary], parts: number[][] = [];
  while (pending.length) {
    const ring = pending.pop()!;
    const origin = points[ring[0]], axis = sub(points[ring[1]], origin);
    let plane: Vec3 | undefined;
    for (let i = 2; i < ring.length; i++) {
      const ray = sub(points[ring[i]], origin);
      if (plane && dot(plane, ray) <= 1e-5) continue;
      const normal = cross(axis, ray), length = Math.hypot(...normal);
      if (length > 1e-7) plane = normal.map(v => v / length) as Vec3;
    }
    if (!plane) return;
    const n = plane;
    const distance = (p: Vec3) => dot(n, sub(p, origin));
    if (points.some(p => distance(p) > 1e-5)) return;
    const polygon = ring.filter(i => Math.abs(distance(points[i])) <= 1e-5);
    if (polygon.length < 3) return;
    parts.push(polygon);
    if (polygon.length === ring.length) continue;
    // Each skipped arc closes against the same diagonal in reverse order.
    let first = 0;
    for (let i = 1; i <= ring.length; i++) {
      if (i < ring.length && Math.abs(distance(points[ring[i]])) > 1e-5) continue;
      if (i - first > 1) pending.push([...ring.slice(first, i), ring[i % ring.length]]);
      first = i;
    }
  }
  return parts;
}

// A later stroke can cross the original plane. Reconsider only the pieces
// from that wall, and only while they still share their surface settings.
// Separately painted pieces, cuts and authored seams stay independent.
function foldBoundary(faces: BspFace[]): number[] | undefined {
  const edges = new Map<string, [number, number]>();
  const corners = new Set<number>();
  for (const {vertices} of faces) vertices.forEach((a, i) => {
    const b = vertices[(i + 1) % vertices.length];
    corners.add(a);
    if (!edges.delete(b + ':' + a)) edges.set(a + ':' + b, [a, b]);
  });
  const next = new Map(edges.values());
  if (next.size !== edges.size || next.size !== corners.size) return;
  const first = faces[0].vertices[0], ring = [first];
  while (ring.length < next.size) {
    const to = next.get(ring[ring.length - 1]);
    if (to === undefined || to === first) return;
    ring.push(to);
  }
  return next.get(ring[ring.length - 1]) === first ? ring : undefined;
}

function reshapeSurfaces(brush: BspBrush, points: Vec3[], selected: Set<number>): BspFace[] {
  const ids = new Set(brush.faces.map(f => f.id));
  const result: BspFace[] = [];
  for (let i = 0; i < brush.faces.length; i++) {
    const face = brush.faces[i], siblings = [face];
    if (selected.size <= 2) {
      for (let j = i + 1; j < brush.faces.length; j++) {
        const part = brush.faces[j];
        if (part.id !== face.id + '-fold-' + (j - i) || part.materialId !== face.materialId ||
            part.uvRotation !== face.uvRotation || part.uvScale.some((v,k) => v !== face.uvScale[k]) ||
            part.uvOffset.some((v,k) => v !== face.uvOffset[k])) break;
        siblings.push(part);
      }
    }
    const joined = siblings.length > 1 ? foldBoundary(siblings) : undefined;
    const outline = joined ?? face.vertices;
    if (outline.length < 4 || !outline.some(k => selected.has(k)) || outline.every(k => selected.has(k))) {
      result.push(face);
      continue;
    }
    const parts = foldedSurface(points, outline);
    // The existing native validation step handles concavity or collapsed
    // edges. A preview must never silently discard a corner.
    if (!parts || (parts.length === 1 && !joined)) {
      result.push(face);
      continue;
    }
    if (joined) i += siblings.length - 1;
    let suffix = 0;
    for (const [part, vertices] of parts.entries()) {
      let id = joined || part === 0 ? siblings[part]?.id : undefined;
      if (!id) {
        do { id = face.id.slice(0, 90) + '-fold-' + (++suffix); } while (ids.has(id));
        ids.add(id);
      }
      result.push({...face, id, vertices});
    }
  }
  return result;
}

// Keep the active handle on the part the creator just moved, even if the
// original face ID now belongs to the opposite side of the diagonal.
export function workshopPartFace(brush: BspBrush, vertices: readonly number[], preferred?: string) {
  const candidates = brush.faces.filter(f => {
    if (vertices.length !== 2) return vertices.every(i => f.vertices.includes(i));
    const ring = f.vertices, i = ring.indexOf(vertices[0]);
    return i >= 0 && (ring[(i + 1) % ring.length] === vertices[1] ||
      ring[(i + ring.length - 1) % ring.length] === vertices[1]);
  });
  return (candidates.find(f => f.id === preferred) ?? candidates[0])?.id;
}

/** Move a face/edge/vertex along world axes without changing the other vertices. */
export function moveWorkshopVertices(brush: BspBrush, vertices: readonly number[], delta: Vec3): BspBrush {
  if (
    !delta.every(Number.isFinite) ||
    !vertices.length ||
    vertices.some((i) => !Number.isInteger(i) || !brush.vertices[i])
  )
    throw Error('Select valid source vertices and a finite movement.');
  const selected = new Set(vertices);
  const points = brush.vertices.map((v, i) =>
    selected.has(i) ? localVertex(brush, add(worldVertex(brush, v), delta)) : v,
  );
  return {...brush, vertices: points, faces: reshapeSurfaces(brush, points, selected)};
}
export const viewAxes: Record<Exclude<BspView, 'perspective'>, [number, number, number]> = {
  top: [0, 1, 2],
  front: [0, 2, 1],
  side: [1, 2, 0],
};
export function snapNumber(v: number, grid: number) {
  return grid > 0 ? Math.round(v / grid) * grid : v;
}
export function faceNormal(brush: BspBrush, face: BspFace): Vec3 {
  const [a, b, c] = face.vertices.map((i) => brush.vertices[i]);
  const n = cross(sub(b, a), sub(c, a));
  const length = Math.hypot(...n);
  if (length < 1e-6) throw Error('Face is degenerate');
  return n.map((v) => v / length) as Vec3;
}
export function workshopFaceLabel(brush: BspBrush, face: BspFace) {
  const normal = worldFaceNormal(brush, face);
  const axis = [0, 1, 2].reduce((best, i) => (Math.abs(normal[i]) > Math.abs(normal[best]) ? i : best), 0);
  return `${normal[axis] < 0 ? '−' : '+'}${'XYZ'[axis]} ${axis === 2 ? (normal[axis] < 0 ? 'floor' : 'ceiling') : 'wall'} · ${face.id}`;
}
export type PassageShape='rectangle'|'arch'|'gallery';
// The shelf and automatic connections share one outline, normalized to
// half-width and floor-to-crown height. The first edge is always the floor.
function passageOutline(shape:PassageShape='rectangle'):number[][] {
  if(shape==='gallery')return [[-1,0],[1,0],[1,2.5/4],[1.6/3,1],[-1.6/3,1],[-1,2.5/4]];
  if(shape==='rectangle')return [[-1,0],[1,0],[1,1],[-1,1]];
  const profile=[[-1,0],[1,0]];
  for(let i=0;i<=8;i++){
    const angle=Math.PI*i/8;
    profile.push([i===4?0:Math.cos(angle),(1.5+2*Math.sin(angle))/3.5]);
  }
  return profile;
}

function horizontalSpan(x:number[],z:number[],level:number,tolerance=0) {
  const hits:number[]=[];
  for(let i=0;i<x.length;i++){
    const j=(i+1)%x.length;
    if(Math.abs(z[i]-level)<=tolerance)hits.push(x[i]);
    if((z[i]-level)*(z[j]-level)<0)
      hits.push(x[i]+(x[j]-x[i])*(level-z[i])/(z[j]-z[i]));
  }
  return [Math.min(...hits),Math.max(...hits)];
}

// Each convex profile narrows monotonically above its floor. The slice at
// headroom therefore bounds the full upright rectangle below it.
export function passageClearance(shape:PassageShape, opening:{width:number;height:number}, headroom:number, requested:number) {
  const {width,height}=opening;
  if(![width,height,headroom,requested].every(n=>Number.isFinite(n)&&n>=0.01))return null;
  const profile=passageOutline(shape);
  const outline=profile.map(([side,level])=>[width*side/2,height*level]);
  const [left,right]=headroom>height?[0,0]:horizontalSpan(profile.map(p=>p[0]),profile.map(p=>p[1]),headroom/height);
  const fraction=(right-left)/2;
  const usable=width*fraction;
  const required=fraction>0?Math.ceil(requested/fraction*1e6)/1e6:Infinity;
  return {outline,usable,widenTo:usable<requested&&Number.isFinite(required)?required:null};
}

// For each outline vertex, the center must put it inside the wall's
// horizontal span. Convexity then keeps every edge inside too.
function wallLimits(corners: Vec3[], across: Vec3, profile: number[][], height: number) {
  const x = corners.map(p => dot(p, across)), z = corners.map(p => p[2]);
  const floor = Math.min(...z), top = Math.max(...z);
  const limits=profile.map(([side,level])=>{
    const [left,right]=horizontalSpan(x,z,Math.min(top,floor+level*height),1e-7);
    return {left,right,side};
  });
  return {limits,floor,top};
}

/** Bridge matching, opposed convex source faces. Overlap into both rooms cuts
 * real openings through the existing boolean builder; Tool still builds physics. */
export function joinWorkshopFaces(
  from: BspBrush,
  fromFace: string,
  to: BspBrush,
  toFace: string,
  id: string,
  name: string,
  overlap = 0.125,
  opening?: {width:number; height:number; ramp?:boolean; diagonal?:boolean; shape?:PassageShape},
): BspBrush {
  const a = from.faces.find((f) => f.id === fromFace),
    b = to.faces.find((f) => f.id === toFace);
  if (from.id === to.id || from.role !== 'space' || to.role !== 'space' || !a || !b)
    throw Error('Choose faces on two different playable room / passage volumes.');
  if (!(overlap >= 0.01 && overlap <= 1)) throw Error('Use an overlap from 0.01 to 1 unit.');
  if (!opening && (a.vertices.length!==b.vertices.length||a.vertices.length>64))
    throw Error('Choose two matching end shapes with at most 64 corners, or fit a smaller passage.');
  const n = worldFaceNormal(from, a),
    otherNormal = worldFaceNormal(to, b);
  if (dot(n, otherNormal) > -0.99999) throw Error('Choose parallel faces that face toward each other.');
  let points = a.vertices.map((i) => worldVertex(from, from.vertices[i]));
  let other = b.vertices.map((i) => worldVertex(to, to.vertices[i])).reverse();
  const center = (ring: Vec3[]): Vec3 =>
    ring.reduce((v, p) => add(v, p.map((x) => x / ring.length) as Vec3), [0, 0, 0] as Vec3);
  const firstCenter = center(points),
    secondCenter = center(other),
    separation = dot(sub(secondCenter, firstCenter), n);
  if (separation < 0.01 || separation > 512)
    throw Error('The chosen faces must face across a gap of 0.01–512 units.');
  if (opening) {
    const {width, height} = opening;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0)
      throw Error('Enter a positive passage width and height.');
    if (Math.abs(n[2]) > 1e-6 || Math.hypot(...add(n, otherNormal)) > 1e-6)
      throw Error('Choose two parallel upright walls to fit a passage.');
    const across = cross([0, 0, 1], n);
    const profile=passageOutline(opening.shape);
    const bounds = (corners: Vec3[]) => wallLimits(corners, across, profile, height);
    // A left constraint and a right constraint bound the maximum half-width.
    // Solve them together so an arch can fit a wall with a narrow crown.
    const fit=(limits:ReturnType<typeof bounds>['limits'])=>{
      let half=Infinity;
      for(const a of limits)for(const b of limits){
        if(b.side>a.side)half=Math.min(half,(b.right-a.left)/(b.side-a.side));
      }
      const left=Math.max(...limits.map(p=>p.left-p.side*half));
      const right=Math.min(...limits.map(p=>p.right-p.side*half));
      return {mid:(left+right)/2,width:right+1e-6<left?0:2*half};
    };
    const start=bounds(points),finish=bounds(other);
    const headroom = Math.min(start.top-start.floor,finish.top-finish.floor);
    // Measure clearance across the travel direction. An oblique wall cut
    // must be wider, and both overlap caps follow the same centerline.
    const diagonal=opening.diagonal;
    const first=fit(diagonal?start.limits:[...start.limits,...finish.limits]);
    const last=diagonal?fit(finish.limits):first;
    const startMid=first.mid,endMid=last.mid;
    const drift=(endMid-startMid)/separation;
    const stretch=Math.hypot(1,drift);
    const available=Math.min(first.width,last.width)/stretch;
    if(available<=0)throw Error(diagonal?'Lower the opening to fit both wall shapes.':'No shared opening. Use a diagonal passage or move the rooms sideways.');
    if (width > available+1e-6 || height > headroom+1e-6)
      throw Error(`Opening fits up to ${Math.floor((available+1e-6)*100)/100} wide × ${Math.floor((headroom+1e-6)*100)/100} high. Reduce the size, widen the walls or try a diagonal passage.`);
    if (!opening.ramp&&Math.abs(start.floor-finish.floor)>1e-5)
      throw Error('Align the two floor heights or use a ramp between the rooms.');

    const grade=(finish.floor-start.floor)/separation;
    const openingAt = (origin: Vec3,floor:number,mid:number): Vec3[] =>
      profile.map(([side,level]) => {
        const offset = mid + side*width*stretch/2 - dot(origin,across);
        return [origin[0]+offset*across[0],origin[1]+offset*across[1],floor+level*height];
      });
    points = openingAt(firstCenter,start.floor-grade*overlap,startMid-drift*overlap);
    other = openingAt(secondCenter,finish.floor+grade*overlap,endMid+drift*overlap);
  }
  const count=points.length;
  let ring: Vec3[] | null = opening ? other : null;
  for (let shift = 0; !ring && shift < count; shift++) {
    const candidate = other.map((_, i) => other[(i + shift) % count]);
    if (
      points.every((p, i) => Math.hypot(...sub(sub(p, firstCenter), sub(candidate[i], secondCenter))) < 1e-4)
    ) {
      ring = candidate;
      break;
    }
  }
  if (!ring)
    throw Error(
      'The selected faces need matching width and height. Draw a narrower Corridor when you want smaller openings.',
    );
  return loftPassage(from, a, id, name,
    points.map((p) => sub(p, n.map((v) => v * overlap) as Vec3)),
    ring.map((p) => sub(p, otherNormal.map((v) => v * overlap) as Vec3)));
}

function loftPassage(from:BspBrush, a:BspFace, id:string, name:string, points:Vec3[], ring:Vec3[]):BspBrush {
  const count = points.length;
  const result: BspBrush = {
    ...structuredClone(from),
    id,
    name,
    worldUv: true,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    vertices: [...points, ...ring],
    faces: [
      { ...structuredClone(a), id: 'base', vertices: points.map((_,i)=>count-1-i) },
      { ...structuredClone(a), id: 'end', vertices: points.map((_,i)=>count+i) },
      ...points.map((_, i) => ({
        ...structuredClone(a),
        id: `side-${i}`,
        vertices: [i, (i + 1) % count, ((i + 1) % count) + count, i + count],
      })),
    ],
  };
  if (result.vertices.some((p) => p.some((v) => !Number.isFinite(v) || Math.abs(v) > 1500)))
    throw Error('The connecting source would exceed Halo Workshop bounds.');
  return result;
}
/** Intersect the outward wall rays and join the legs on one vertical miter plane. */
export function connectWorkshopBend(
  doc:QuickForgeDocument, from:BspBrush, fromFace:string, to:BspBrush, toFace:string,
  id:string, name:string, overlap=0.125,
  opening:{width:number; height:number; shape?:PassageShape; ramp?:boolean; returnDepth?:number}, createPortals=true,
) {
  const w=doc.workshop;
  if(!w)throw Error('Open an editable BSP Workshop source.');
  if(w.brushes.length>62)throw Error('A bend needs two free volumes. Workshop supports 64 volumes.');
  if(!/^[a-zA-Z0-9_-]{1,98}$/.test(id) || w.brushes.some(b=>b.id===id || b.id===id+'-2'))
    throw Error('Choose a new volume ID for the bend.');
  if(!name.trim() || new TextEncoder().encode(name+' 2').length>100 || /[\u0000-\u001f\u007f]/.test(name))
    throw Error('Use a bend name of 1–98 UTF-8 bytes without control characters.');
  if(createPortals && w.portals.length>30)throw Error('Two free portal slots are needed. Remove unused portals or turn off automatic portals.');
  if(createPortals && doc.materials.length>=64 && !doc.materials.some(m=>m.name==='+exactportal'))
    throw Error('Free a material slot for +exactportal or turn off automatic portals.');
  if(!(overlap>=0.01 && overlap<=1))throw Error('Use an overlap from 0.01 to 1 unit.');
  const {width,height,shape}=opening;
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<0.01||height<0.01)
    throw Error('Enter a positive passage width and height of at least 0.01 units.');
  if(from.id===to.id || ![from,to].every(b=>b.role==='space' && w.brushes.some(v=>v.id===b.id)))
    throw Error('Choose walls on two different playable room / passage volumes.');
  const profile=passageOutline(shape);
  const up:Vec3=[0,0,1];
  const wall=(room:BspBrush, faceId:string)=>{
    const face=room.faces.find(f=>f.id===faceId);
    if(!face)throw Error('Select a wall on each room.');
    const normal=worldFaceNormal(room,face);
    if(Math.abs(normal[2])>1e-6)throw Error('Choose upright walls for a bend.');
    const across=cross(up,normal);
    const center=workshopPivot(room,face.vertices);
    const {limits,floor,top}=wallLimits(face.vertices.map(i=>worldVertex(room,room.vertices[i])),across,profile,height);
    const mid=dot(center,across);
    if(height>top-floor+1e-6 || limits.some(({left,right,side})=>{
      const x=mid+side*width/2;
      return x<left-1e-6 || x>right+1e-6;
    }))throw Error('The centered opening does not fit both walls. Reduce the width or height.');
    return {center,face,normal,across,floor};
  };
  const start=wall(from,fromFace), finish=wall(to,toFace);
  const rise=finish.floor-start.floor,sloped=Math.abs(rise)>1e-5;
  if(sloped&&!opening.ramp)throw Error('Align the two floor heights or choose Slope to the other floor.');
  const incoming=start.normal, outgoing=sub([0,0,0],finish.normal);
  const depth=opening.returnDepth, returning=depth!==undefined;
  const delta=sub(finish.center,start.center);
  const along=dot(delta,incoming),side=dot(delta,start.across),spanAcross=Math.abs(side);
  if(returning){
    if(Math.hypot(...sub(start.normal,finish.normal))>1e-6)throw Error('Choose two walls facing the same direction for a return passage.');
    if(!Number.isFinite(depth)||depth<=0)throw Error('Enter a positive return depth.');
    if(spanAcross-width<0.1||spanAcross>512)throw Error('Space the door centers at least 0.1 units farther apart than the passage width and within 512 units.');
    if(w.brushes.length+(sloped?5:3)>64)throw Error(sloped?'A sloped return needs five free volumes.':'A return needs three free volumes.');
    if(w.brushes.some(b=>b.id===id+'-5'))throw Error('Choose a new volume ID for the bend.');
  }
  const middle=returning?start.across.map(v=>v*Math.sign(side)) as Vec3:outgoing;
  const turn=cross(incoming,middle)[2], cosine=dot(incoming,middle);
  if(Math.abs(turn)<1e-6)throw Error('For parallel walls, use a straight or diagonal passage.');
  const legLengths:[number,number]=returning?[depth+Math.max(0,along),depth+Math.max(0,-along)]:[cross(delta,outgoing)[2]/turn,cross(incoming,delta)[2]/turn];
  if(legLengths.some(l=>l<=0))throw Error('The outward wall directions must meet ahead of both rooms.');
  if(legLengths.some(l=>l>512))throw Error('Keep each leg of the bend within 512 units.');
  const corner:Vec3=[start.center[0]+legLengths[0]*incoming[0],start.center[1]+legLengths[0]*incoming[1],start.floor];
  // This vector projects to one unit across either passage. The inside
  // corner consumes half the width times tan(half the turn angle).
  const miter=cross(up,add(incoming,middle)).map(v=>v/(1+cosine)) as Vec3;
  const setback=width/2*Math.abs(turn)/(1+cosine);
  if(legLengths.some(l=>l-setback<0.1))
    throw Error('The inside corner is too short. Move the rooms apart or narrow the bend.');
  // A sloped floor cannot meet another slope along a level diagonal seam.
  // End both ramps perpendicular to travel and keep the entire turn level.
  const landing=sloped?setback+Math.min(overlap,(Math.min(...legLengths)-setback)/2):0;
  const runs=legLengths.map(l=>l-landing);
  const grade=sloped?rise/(runs[0]+runs[1]):0;
  if(sloped){
    if(w.brushes.length>60)throw Error('A sloped bend needs four free volumes for two ramps and a level turn.');
    if(w.brushes.some(b=>b.id===id+'-3'||b.id===id+'-4'))throw Error('Choose a new volume ID for the bend.');
    corner[2]=start.floor+grade*runs[0];
  }
  const section=(center:Vec3,across:Vec3,floor=corner[2]):Vec3[]=>profile.map(([side,level])=>[
    center[0]+side*width/2*across[0],center[1]+side*width/2*across[1],floor+level*height,
  ]);
  // A ramp extended into a room pierces its level floor. Terminate
  // exactly on the wall so the native union has a single sill.
  const embed=sloped?0:overlap;
  const cap=(end:typeof start)=>sub(end.center,end.normal.map(v=>v*embed) as Vec3);
  const joint=section(corner,miter);
  const farCorner=returning?add(corner,middle.map(v=>v*spanAcross) as Vec3):corner;
  const farJoint=returning?section(farCorner,cross(up,add(middle,outgoing))):joint;
  const exitAcross=cross(up,outgoing);
  const entry=section(cap(start),start.across,start.floor);
  const exit=section(cap(finish),exitAcross,sloped?finish.floor:start.floor);
  const before=sloped?section(sub(corner,incoming.map(v=>v*landing) as Vec3),start.across):joint;
  const after=sloped?section(add(farCorner,outgoing.map(v=>v*landing) as Vec3),exitAcross):farJoint;
  const ends:[BspBrush,BspBrush]=[
    loftPassage(from,start.face,id,name,entry,before),
    loftPassage(to,finish.face,id+'-2',name+' 2',structuredClone(after),exit),
  ];
  const brushes=[ends[0]];
  if(sloped)brushes.push(loftPassage(from,start.face,id+'-3',name+' 3',structuredClone(before),joint));
  if(returning)brushes.push(loftPassage(from,start.face,id+'-5',name+' 5',structuredClone(joint),structuredClone(farJoint)));
  if(sloped)brushes.push(loftPassage(to,finish.face,id+'-4',name+' 4',structuredClone(farJoint),after));
  brushes.push(ends[1]);
  let document:QuickForgeDocument={...doc,workshop:{...w,brushes:[...w.brushes,...brushes]}};
  if(createPortals)ends.forEach((brush,i)=>{
    const faceId=i===0?'base':'end';
    // Portal fractions measure to the farthest vertex, but the cut must
    // stay inside the shortest edge to span the entire profile.
    const span=embed+runs[i]+(sloped?0:setback);
    const clear=runs[i]-(sloped?0:setback);
    const fraction=Math.max(0.05,(embed+clear/8)/span);
    if(fraction*span>=overlap+clear-1e-5)
      throw Error('Move the rooms apart or turn off automatic portals for this short bend.');
    document=addWorkshopPortal(document,workshopPortalSection(brush,faceId,fraction),{brushId:brush.id,faceId,fraction});
  });
  return {document,brushes,portals:document.workshop!.portals.slice(w.portals.length),corner,legLengths,
    grade,landing,angleDegrees:returning?180:Math.atan2(Math.abs(turn),cosine)*180/Math.PI,length:legLengths[0]+legLengths[1]+(returning?spanAcross:0)};
}

/** Keep both portal cuts inside the clear span, outside the overlap with each room. */
export function connectWorkshopRooms(doc: QuickForgeDocument, corridor: BspBrush, portals: boolean, overlap = 0.125): QuickForgeDocument {
  const w = doc.workshop;
  if (!w) throw Error('Open an editable BSP Workshop source.');
  let next: QuickForgeDocument = {...doc, workshop: {...w, brushes: [...w.brushes, corridor]}};
  if (!portals) return next;
  if (w.portals.length > 30) throw Error('Two free portal slots are needed. Remove unused portals or turn off automatic portals.');
  const base = corridor.faces.find(f => f.id === 'base');
  const end = corridor.faces.find(f => f.id === 'end');
  if (!base || !end) throw Error('Choose a corridor with two open ends.');
  const span = dot(sub(corridor.vertices[end.vertices[0]], corridor.vertices[base.vertices[0]]), worldFaceNormal(corridor, end));
  const gap = span - 2 * overlap;
  if (gap < 0.1) throw Error('Move the rooms farther apart or turn off automatic portals for this short gap.');
  const inset = (overlap + gap / 8) / span;
  for (const face of [base, end]) {
    next = addWorkshopPortal(next, workshopPortalSection(corridor, face.id, inset), {brushId:corridor.id,faceId:face.id,fraction:inset});
  }
  return next;
}

/** Recover a fit only when the entire existing polygon matches a volume section. */
export function matchPortalFit(brush:BspBrush, points:Vec3[]):BspPortal['fit'] {
  if(brush.role!=='space'||points.length<3)return;
  for(const face of brush.faces){
    const normal=worldFaceNormal(brush,face);
    const start=worldVertex(brush,brush.vertices[face.vertices[0]]);
    const depth=Math.min(...brush.vertices.map(v=>dot(sub(worldVertex(brush,v),start),normal)));
    if(depth>=-1e-6)continue;
    const fraction=dot(sub(points[0],start),normal)/depth;
    if(fraction<0.05-1e-7||fraction>0.95+1e-7)continue;
    const fit={brushId:brush.id,faceId:face.id,fraction:Math.max(.05,Math.min(.95,fraction))};
    try{
      const ring=workshopPortalSection(brush,face.id,fit.fraction);
      if(sameWorkshopSection(points,ring))return fit;
    }catch{continue;}
  }
}

export function updateWorkshopVolume(source:BspWorkshopSource, brush:BspBrush):BspWorkshopSource {
  if (brush.faces.length > 128) throw Error('This edit needs more than 128 faces. Split the volume before moving this corner.');
  const original = source.brushes.find(b => b.id === brush.id);
  const portals=source.portals.map(p=>{
    if(p.fit?.brushId!==brush.id)return p;
    const {faceId, fraction} = p.fit;
    const before = original?.faces.find(f => f.id === faceId);
    const after = brush.faces.find(f => f.id === faceId);
    if (before && (!after || before.vertices.length !== after.vertices.length ||
        before.vertices.some((v, i) => v !== after.vertices[i])))
      throw Error('This corner would split the wall that guides a portal. Move the whole face or remove the fitted portal first.');
    return {...p,points:workshopPortalSection(brush,faceId,fraction)};
  });
  return {...source,brushes:source.brushes.map(b=>b.id===brush.id?brush:b),portals};
}

export function duplicateWorkshopVolume(source:BspWorkshopSource, originalId:string, copy:BspBrush):BspWorkshopSource {
  const linked=source.portals.filter(p=>p.fit?.brushId===originalId);
  if(linked.length+source.portals.length>32)throw Error('This copy would exceed 32 portals. Remove unused portals first.');
  const copies=linked.map(p=>{
    const fit={...p.fit!,brushId:copy.id};
    return {...p,id:crypto.randomUUID(),fit,points:workshopPortalSection(copy,fit.faceId,fit.fraction)};
  });
  return {...source,brushes:[...source.brushes,copy],portals:[...source.portals,...copies]};
}

export type WorkshopPortalDraft = NonNullable<BspPortal['fit']> & {moving?: BspPortal};

/** A preview has no new identity, material or history entry. Reuse the
 * existing attachment on a move, even after a simultaneous brush transform. */
export function previewWorkshopPortal(source: BspWorkshopSource, draft: WorkshopPortalDraft) {
  const {moving, brushId, faceId, fraction} = draft;
  const brush = source.brushes.find(b => b.id === brushId);
  if (!brush) throw Error('The passage is gone. Cancel and select another passage.');
  if (moving) {
    const saved = source.portals.find(p => p.id === moving.id);
    if (!saved?.fit || !moving.fit || saved.materialId !== moving.materialId ||
        saved.fit.brushId !== brushId || saved.fit.faceId !== faceId ||
        saved.fit.fraction !== moving.fit.fraction)
      throw Error('This portal changed. Cancel and reopen it to review its current position.');
  }
  return {fit: {brushId, faceId, fraction}, points: workshopPortalSection(brush, faceId, fraction)};
}

export function applyWorkshopPortal(doc: QuickForgeDocument, draft: WorkshopPortalDraft): QuickForgeDocument {
  if (!doc.workshop) throw Error('Open a Workshop passage first.');
  const preview = previewWorkshopPortal(doc.workshop, draft);
  if (!draft.moving) return addWorkshopPortal(doc, preview.points, preview.fit);
  const id = draft.moving.id;
  return {...doc, workshop: {...doc.workshop, portals: doc.workshop.portals.map(p =>
    p.id === id ? {...p, ...preview} : p)}};
}

export function addWorkshopPortal(doc: QuickForgeDocument, points: Vec3[], fit?:BspPortal['fit']): QuickForgeDocument {
  if (!doc.workshop) throw Error('Open an editable BSP Workshop source.');
  const portalMaterial = doc.materials.find(material => material.name === '+exactportal');
  const material = portalMaterial ?? {
    id: crypto.randomUUID(), name: '+exactportal', shaderPath: null, color: [0,1,1] as Vec3,
  };
  return {...doc, materials: portalMaterial ? doc.materials : [...doc.materials, material],
    workshop: {...doc.workshop, portals: [...doc.workshop.portals, {
      id: crypto.randomUUID(), materialId: material.id, points, ...(fit?{fit}:{}),
    }]},
  };
}

/** World-space selection center shared by perspective and orthographic handles. */
export function workshopPivot(brush: BspBrush, vertices?: readonly number[]): Vec3 {
  const indices = vertices?.length ? [...new Set(vertices)] : brush.vertices.map((_, index) => index);
  if (!indices.length || indices.some(index => !Number.isInteger(index) || !brush.vertices[index]))
    throw Error('The selected BSP vertices no longer exist. Select the volume again.');
  return indices.reduce((center, index) => {
    const point = worldVertex(brush, brush.vertices[index]);
    return center.map((value, axis) => value + point[axis] / indices.length) as Vec3;
  }, [0, 0, 0] as Vec3);
}
export function localVertex(b: BspBrush, v: Vec3): Vec3 {
  const p = v.map((x, k) => x - b.position[k]);
  for (let axis = 2; axis >= 0; axis--) {
    const i = (axis + 1) % 3,
      j = (axis + 2) % 3,
      s = Math.sin(-b.rotation[axis]),
      c = Math.cos(-b.rotation[axis]),
      a = p[i],
      z = p[j];
    p[i] = a * c - z * s;
    p[j] = a * s + z * c;
  }
  return p.map((x, k) => x / b.scale[k]) as Vec3;
}
function face(id: string, vertices: number[], materialId: string): BspFace {
  return { id, vertices, materialId, uvScale: [1, 1], uvOffset: [0, 0], uvRotation: 0 };
}
export function boxBrush(
  id: string,
  role: BspBrush['role'],
  lo: Vec3,
  hi: Vec3,
  materialId: string,
): BspBrush {
  if ([...lo, ...hi].some((v) => !Number.isFinite(v)) || lo.some((v, k) => hi[k] - v < 0.01))
    throw Error('Brush needs positive width, depth and height');
  const [x, y, z] = lo,
    [X, Y, Z] = hi;
  return {
    id,
    name: role === 'space' ? 'Room / passage' : 'Solid brush',
    role,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    vertices: [
      [x, y, z],
      [X, y, z],
      [X, Y, z],
      [x, Y, z],
      [x, y, Z],
      [X, y, Z],
      [X, Y, Z],
      [x, Y, Z],
    ],
    faces: [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ].map((v, i) => face(`face-${i}`, v, materialId)),
  };
}
export function rampBrush(id: string, lo: Vec3, hi: Vec3, material: string): BspBrush {
  const b = boxBrush(id, 'solid', lo, hi, material),
    [x, y, z] = lo,
    [X, Y, Z] = hi;
  b.name = 'Ramp';
  b.vertices = [
    [x, y, z],
    [X, y, z],
    [X, Y, z],
    [x, Y, z],
    [X, Y, Z],
    [x, Y, Z],
  ];
  b.faces = [
    [0, 3, 2, 1],
    [3, 5, 4, 2],
    [0, 1, 4, 5],
    [0, 5, 3],
    [1, 2, 4],
  ].map((v, i) => face(`face-${i}`, v, material));
  return b;
}
export function extrudeFace(b: BspBrush, faceId: string, depth: number, id: string): BspBrush {
  if (!Number.isFinite(depth) || depth < 0.01 || depth > 512)
    throw Error('Extrusion depth must be 0.01–512 units');
  const f = b.faces.find((f) => f.id === faceId);
  if (!f) throw Error('Select a face to extrude');
  if(f.vertices.length>64)throw Error('Split this face before extruding. The new volume can have up to 128 corners.');
  const normal = worldFaceNormal(b,f),
    delta = localVertex(b,add(b.position,normal.map(value=>value*depth) as Vec3)),
    base = f.vertices.map((i) => [...b.vertices[i]] as Vec3),
    count = base.length;
  return {
    ...structuredClone(b),
    id,
    name: new TextEncoder().encode(b.name).length<=90 ? `${b.name} extrusion` : "Extrusion",
    vertices: [...base, ...base.map(v=>add(v,delta))],
    faces: [
      { ...structuredClone(f), id: 'base', vertices: base.map((_, i) => i).reverse() },
      { ...structuredClone(f), id: 'end', vertices: base.map((_, i) => i + count) },
      ...base.map((_, i) => ({
        ...structuredClone(f),
        id: `side-${i}`,
        vertices: [i, (i + 1) % count, ((i + 1) % count) + count, i + count],
      })),
    ],
  };
}
function clipPolygon(polygon:Vec3[],distance:(p:Vec3)=>number,cap?:Vec3[]){
  const out:Vec3[]=[];
  for(let i=0;i<polygon.length;i++){
    const a=polygon[i],b=polygon[(i+1)%polygon.length],da=distance(a),db=distance(b);
    if(da<=1e-8)out.push(a);
    if((da>1e-8)!==(db>1e-8)){
      const p=add(a,sub(b,a).map(x=>x*da/(da-db)) as Vec3);
      out.push(p);
      cap?.push(p);
    }
  }
  return out;
}

/** Convex half-space clip. Retained faces keep stable IDs/UVs; the new cap is explicit. */
export function clipBrush(b: BspBrush, normal: Vec3, distance: number, capId: string): BspBrush {
  const l = Math.hypot(...normal);
  if (!Number.isFinite(l) || l < 1e-6 || !Number.isFinite(distance))
    throw Error('Clip plane needs a nonzero normal and finite distance');
  const n = normal.map((v) => v / l) as Vec3,
    d = distance / l;
  const offsets=b.vertices.map(p=>dot(p,n)-d);
  if(Math.min(...offsets)>=-1e-8||Math.max(...offsets)<=1e-8)
    throw Error('Draw the cut through the volume, away from its outer edges.');
  const vertices: Vec3[] = [],
    faces: BspFace[] = [],
    cap: Vec3[] = [];
  const index = (p: Vec3) => {
    let i = vertices.findIndex((v) => Math.hypot(...sub(p, v)) < 1e-7);
    if (i < 0) {
      i = vertices.length;
      vertices.push([...p]);
    }
    return i;
  };
  for (const f of b.faces) {
    const out=clipPolygon(f.vertices.map(i=>b.vertices[i]),p=>dot(p,n)-d,cap);
    const ids = out.map(index).filter((v, i, a) => v !== a[(i + 1) % a.length]);
    if (ids.length >= 3) faces.push({ ...structuredClone(f), vertices: ids });
  }
  const ids = [...new Set(cap.map(index))];
  if (ids.length < 3 || faces.length < 3) throw Error('Clip does not cut a nonempty convex volume');
  const center = ids
    .reduce((p, i) => add(p, vertices[i]), [0, 0, 0] as Vec3)
    .map((v) => v / ids.length) as Vec3;
  let u = sub(vertices[ids[0]], center);
  u = u.map((v) => v / Math.hypot(...u)) as Vec3;
  const v = cross(n, u);
  ids.sort((a, b) => {
    const x = sub(vertices[a], center),
      y = sub(vertices[b], center);
    return Math.atan2(dot(x, v), dot(x, u)) - Math.atan2(dot(y, v), dot(y, u));
  });
  faces.push({ ...structuredClone(b.faces[0]), id: capId, vertices: ids });
  return { ...structuredClone(b), vertices, faces };
}
export type WorkshopCut = {normal:Vec3;distance:number};
export type CutResult = 'both'|'negative'|'positive';

// Pull a world-space plane back through the brush's transform. The normal is
// a covector, so each component is the signed distance along a transformed basis.
export function workshopCutLine(b:BspBrush,view:Exclude<BspView,'perspective'>,start:Vec3,end:Vec3):WorkshopCut {
  const [x,y]=viewAxes[view],delta=sub(end,start),length=Math.hypot(delta[x],delta[y]);
  if(!Number.isFinite(length)||length<1e-6)throw Error('Drag a longer line across the selected volume.');
  const world:Vec3=[0,0,0];
  world[x]=-delta[y]/length;
  world[y]=delta[x]/length;
  const normal=([0,1,2] as const).map(axis=>{
    const unit:Vec3=[0,0,0];unit[axis]=1;
    return dot(world,sub(worldVertex(b,unit),b.position));
  }) as Vec3;
  return {normal,distance:dot(world,sub(start,b.position))};
}

export function cutWorkshopVolume(source:BspWorkshopSource,id:string,plane:WorkshopCut,
  keep:CutResult,materialId:string):BspWorkshopSource {
  const brush=source.brushes.find(b=>b.id===id);
  if(!brush)throw Error('Select a volume before cutting.');
  if(keep==='both'&&source.brushes.length>=64)throw Error('Splitting needs one free volume. Keep one side or remove a volume.');
  const parts:BspBrush[]=[];
  for(const sign of [-1,1]){
    if((sign===1&&keep==='negative')||(sign===-1&&keep==='positive'))continue;
    const n=plane.normal.map(v=>-sign*v) as Vec3;
    const part=clipBrush(brush,n,-sign*plane.distance,'cap-'+crypto.randomUUID());
    part.faces.at(-1)!.materialId=materialId;
    if(parts.length){
      part.id=crypto.randomUUID();
      part.name=nextWorkshopName(source.brushes,'Split');
    }
    parts.push(part);
  }
  const portals=source.portals.some(p=>p.fit?.brushId===id)?source.portals.map(p=>{
    if(p.fit?.brushId!==id)return p;
    for(const part of parts){
      const fit=matchPortalFit(part,p.points);
      if(fit)return {...p,fit};
    }
    throw Error('This cut crosses or removes a fitted portal. Remove that portal before cutting.');
  }):source.portals;
  return {...source,portals,brushes:source.brushes.flatMap(b=>b===brush?parts:[b])};
}

export function workshopExample(doc: QuickForgeDocument, seedStarts = true): QuickForgeDocument {
  const d = structuredClone(doc),
    material = d.materials.find((m) => !m.name.startsWith('+'))?.id;
  if (!material) throw Error('Add a Halo surface material first');
  if (d.native)
    throw Error(
      'Create a separate source project for Workshop geometry. The admitted native collaboration revision remains unchanged',
    );
  d.geometry = [];
  // Geometry replacement retains authored gameplay. Validation reports content
  // outside the new space so the user can move it rather than lose it.
  d.workshop = {
    schemaVersion: 1,
    brushes: [
      { ...boxBrush('room-a', 'space', [-8, -6, 0], [8, 6, 5], material), name: 'Room A', worldUv: true },
      { ...boxBrush('corridor', 'space', [7, -2, 0], [21, 2, 3], material), name: 'Corridor', worldUv: true },
      { ...boxBrush('room-b', 'space', [20, -6, 0], [36, 6, 5], material), name: 'Room B', worldUv: true },
      { ...rampBrush('ramp', [-3, -3, -0.5], [3, 1, 1.5], material), worldUv: true },
    ],
    portals: [],
  };
  if (seedStarts && !d.spawns.length) {
    // Alternate rooms so the two teams start on opposite sides of the passage.
    const points: Vec3[] = [[-5,-4,0],[32,-4,0],[-5,4,0],[32,4,0]];
    d.spawns = points.slice(0,workshopStartCount(d.gameMode)).map((point,i) =>
      forgePlayerStart(d.gameMode,i,point,i%2 ? Math.PI : 0));
  }
  return d;
}
/** Rebuild the original hollow shell as touching convex solid sectors. */
function caveShellSectors(brush: ForgeBrush): BspBrush[] {
  const {steps, dimensions:[width, length, height]} = brush;
  if (!Number.isInteger(steps) || steps < 8 || steps > 64)
    throw Error(brush.name + ': use between 8 and 64 rim sides before converting');
  return Array.from({length:steps}, (_, index) => {
    const ring = (i: number, ratio: number, y: number): Vec3 => {
      const angle = (i % steps) * Math.PI * 2 / steps;
      return [width * ratio * Math.cos(angle) / 2, y, height * ratio * Math.sin(angle) / 2];
    };
    const rim = (y: number) => [
      ring(index, 1, y), ring(index + 1, 1, y),
      ring(index + 1, .75, y), ring(index, .75, y),
    ];
    const sector = boxBrush(index === 0 ? brush.id : brush.id.slice(0, 88) + '-sector-' + (index + 1),
      'solid', [0, 0, 0], [1, 1, 1], brush.materialId);
    return {
      ...sector,
      faces: sector.faces.map(surface => ({...surface, vertices: [...surface.vertices].reverse()})),
      name: brush.name.slice(0, 85) + ' · rim ' + (index + 1),
      position: [...brush.position] as Vec3,
      rotation: [...brush.rotation] as Vec3,
      worldUv: true,
      vertices: [...rim(-length / 2), ...rim(length / 2)],
    };
  });
}

/** The same primitive-to-convex source conversion used by QuickForge and Workshop. */
function primitiveWorkshopBrushes(b: ForgeBrush): BspBrush[] {
    if (b.locked || !b.visible)
      throw Error(
        `${b.name}: show and unlock the source brush before converting, or retain this project and create a separate Workshop level`,
      );
    if (b.kind === 'caveTunnel') return caveShellSectors(b);
    let mesh: BspBrush;
    if (['room', 'box', 'wall', 'floor', 'platform'].includes(b.kind))
      mesh = boxBrush(
        b.id,
        b.kind === 'room' ? 'space' : 'solid',
        b.dimensions.map((v) => -v / 2) as Vec3,
        b.dimensions.map((v) => v / 2) as Vec3,
        b.materialId,
      );
    else if (b.kind === 'ramp')
      mesh = rampBrush(
        b.id,
        b.dimensions.map((v) => -v / 2) as Vec3,
        b.dimensions.map((v) => v / 2) as Vec3,
        b.materialId,
      );
    else if (b.kind === 'stairs') {
      if (!Number.isInteger(b.steps) || b.steps < 1 || b.steps > 32) throw Error('Stairs need between 1 and 32 steps');
      return Array.from({length:b.steps},(_,index)=>{
        const lo:Vec3=[-b.dimensions[0]/2,-b.dimensions[1]/2+index*b.dimensions[1]/b.steps,-b.dimensions[2]/2];
        const hi:Vec3=[b.dimensions[0]/2,lo[1]+b.dimensions[1]/b.steps,lo[2]+(index+1)*b.dimensions[2]/b.steps];
        return {...boxBrush(b.id+'-step-'+(index+1),'solid',lo,hi,b.materialId),name:b.name+' step '+(index+1),position:[...b.position] as Vec3,rotation:[...b.rotation] as Vec3,worldUv:true};
      });
    }
    else
      throw Error(
        `${b.name}: ${b.kind} conversion is not implemented. Keep this project in QuickForge and create a separate Workshop level`,
      );
    return [{ ...mesh, name: b.name, position: [...b.position] as Vec3, rotation: [...b.rotation] as Vec3 }];
}
export type WorkshopPrimitive = 'room' | 'box' | 'wall' | 'floor' | 'ramp' | 'stairs' | 'sphere' | 'sphereCut' | 'boxCut' | 'archedTunnel' | 'cavern';

const sphereRadius = 3;
function sphereBrush(id: string, position: Vec3, material: string, role: 'space' | 'cut', flatFloor = false): BspBrush {
  const sides = 12;
  const floor = flatFloor ? sphereRadius * Math.SQRT1_2 : 0;
  const vertices: Vec3[] = flatFloor ? [] : [[0, 0, -sphereRadius]];
  for (const latitude of [-Math.PI/4, 0, Math.PI/4]) {
    const ring = sphereRadius*Math.cos(latitude);
    for (let i=0; i<sides; i++) {
      const angle=2*Math.PI*i/sides;
      vertices.push([ring*Math.cos(angle),ring*Math.sin(angle),flatFloor && latitude < 0 ? 0 : sphereRadius*Math.sin(latitude)+floor]);
    }
  }
  const top=vertices.length;
  vertices.push([0,0,sphereRadius+floor]);
  const faces: BspFace[] = [];
  const addFace=(indices:number[])=>faces.push(face('face-'+faces.length,indices,material));
  const firstRing = flatFloor ? 0 : 1;
  if (flatFloor) addFace(Array.from({ length: sides }, (_, i) => sides - i - 1));
  for (let i=0;i<sides;i++) {
    const next=(i+1)%sides;
    if (!flatFloor) addFace([0,1+next,1+i]);
    for (const ring of [firstRing,firstRing+sides]) {
      addFace([ring+i,ring+next,ring+sides+next,ring+sides+i]);
    }
    addFace([top,firstRing+2*sides+i,firstRing+2*sides+next]);
  }
  return {id,name:flatFloor?'Cavern':role==='cut'?'Sphere cut':'Sphere cave',role,position:[...position],rotation:[0,0,0],scale:[1,1,1],
    worldUv:true,vertices,faces};
}
function archedTunnelBrush(id:string, position:Vec3, material:string,shape:'arch'|'gallery'='arch'):BspBrush {
  const halfLength=4;
  const profile=passageOutline(shape).map(([x,z])=>[x*(shape==='arch'?2:3),z*(shape==='arch'?3.5:4)]);
  const count = profile.length;
  const vertices:Vec3[] = [-halfLength, halfLength].flatMap(y =>
    profile.map(([x, z]):Vec3 => [x, y, z]));
  const rim = profile.map((_, index) => index);
  const faces = [
    face('entrance', rim, material),
    face('exit', rim.map(index => count + index).reverse(), material),
    ...rim.map(index => {
      const next = (index + 1) % count;
      return face('wall-' + index, [next, index, count + index, count + next], material);
    }),
  ];
  return {id,name:'Arched tunnel',role:'space',position:[...position],rotation:[0,0,0],scale:[1,1,1],
    worldUv:true,vertices,faces};
}

export const sectionNames = {
  ceiling:'Ceiling', platform:'Platform', bridge:'Land bridge', cliff:'Cliff', terrain:'Terrain slab',
  corridor:'Corridor', doorway:'Doorway', gallery:'Forerunner hall', bend:'Curved tunnel',
} as const;
export const tunnelDefaults={width:4,height:3.5,length:8,bend:60,heading:0};
export type TunnelOptions=typeof tunnelDefaults;
export class SavedSurfaceError extends Error {
  readonly ids:string[];
  readonly canRetry:boolean;
  constructor(message:string,ids:string[],canRetry=true){
    super(message);
    this.ids=ids;
    this.canRetry=canRetry;
  }
}

export type VolumePrefab={
  zones?:import('./firefight').SpawnZone[];
  items?:import('./forgeClipboard').ForgeClipboard;
  id:string;
  brush:BspBrush;
  materials:QuickForgeDocument['materials'];
  shaderSources?:NativeAssetImport[];
  companions?:BspBrush[];
  portals?:BspPortal[];
  label?:string;
};
export type PassageMaterials=Partial<Record<'floor'|'walls'|'ceiling',string>>;

/** Space brushes have outward normals. Preserve named special surfaces and portal cuts. */
export function finishWorkshopSpaces(source:BspWorkshopSource,materials:QuickForgeDocument['materials'],
  ids:readonly string[],finish?:PassageMaterials):BspWorkshopSource {
  if(!finish||!Object.values(finish).some(Boolean))return source;
  const selected=new Set(ids);
  const special=new Set(materials.filter(m=>m.name.startsWith('+')).map(m=>m.id));
  for(const id of Object.values(finish))if(id&&(special.has(id)||!materials.some(m=>m.id===id)))
    throw Error('A passage material is unavailable. Choose another material or keep the existing surface.');
  let changed=false;
  const brushes=source.brushes.map(brush=>{
    if(!selected.delete(brush.id)||brush.role!=='space')return brush;
    let painted=false;
    const faces=brush.faces.map(face=>{
      if(special.has(face.materialId))return face;
      const z=worldFaceNormal(brush,face)[2];
      const materialId=z < -1e-6?finish.floor:z > 1e-6?finish.ceiling:finish.walls;
      if(!materialId||materialId===face.materialId)return face;
      painted=changed=true;
      return {...face,materialId};
    });
    return painted?{...brush,faces}:brush;
  });
  if(selected.size)throw Error('The selected rooms changed. Select them again.');
  return changed?{...source,brushes}:source;
}

export interface ConstructionOptions { passageMaterials?:PassageMaterials; tunnel:TunnelOptions; prefabs:VolumePrefab[]; prefabHeading?:number; replacements?:{prefabId:string;materials:ReadonlyMap<string,string>} }

export const workshopShaderKey=(path:string)=>path.replaceAll('\\','/').toLowerCase();

export function checkVolumeReplacements(doc:QuickForgeDocument,prefab:VolumePrefab,choices:ReadonlyMap<string,string>){
  for(const [from,to] of choices){
    const original=prefab.materials.find(m=>m.id===from);
    const target=doc.materials.find(m=>m.id===to);
    if(!original||!target)throw Error('A material changed. Choose replacements again or reset to saved materials.');
    if(original.name.startsWith('+')||target.name.startsWith('+')||prefab.portals?.some(p=>p.materialId===from))
      throw Error('Portal and special surfaces keep their saved materials.');
  }
}

export function saveVolumePrefab(doc:QuickForgeDocument,id:string,additionalIds:string[]=[],portalIds:string[]=[],imports:NativeAssetImport[]=[]):VolumePrefab {
  const source=doc.workshop,brush=source?.brushes.find(b=>b.id===id);
  if(!source||!brush)throw Error('Select a Workshop volume first.');
  const companions=source.brushes.filter(b=>b!==brush&&additionalIds.includes(b.id));
  const portals=source.portals.filter(p=>portalIds.includes(p.id));
  if(companions.length!==additionalIds.length||portals.length!==portalIds.length)
    throw Error('The selection changed. Choose the volumes and portals again.');
  const used=new Set([...companions,brush].flatMap(b=>b.faces.map(f=>f.materialId)));
  for(const p of portals)used.add(p.materialId);
  const materials=doc.materials.filter(m=>used.has(m.id));
  if(materials.length!==used.size)throw Error('Repair missing materials before saving this volume.');
  const shaderSources=imports.filter(b=>b.tagClass==='senv'&&materials.some(m=>m.shaderPath&&workshopShaderKey(m.shaderPath)===workshopShaderKey(b.nativePath)));
  return structuredClone({id:crypto.randomUUID(),brush,materials,...(shaderSources.length?{shaderSources}:{}),...(companions.length?{companions}:{}),...(portals.length?{portals}:{})});
}

// One convex brush per chord. Interior joints overlap along each chord
// so the native union never has to merge two coincident triangulated caps.
export const tunnelJoinOverlap=0.05;
export function tunnelRings(options:TunnelOptions,curved:boolean){
  const {width,height,length,heading}=options,bend=curved?options.bend:0;
  if(![width,height,length,heading,bend].every(Number.isFinite)||width<1||height<1||length<1||
    width>100||height>100||length>500||Math.abs(heading)>360||Math.abs(bend)>180)
    throw Error('Use width and height 1–100, length 1–500, heading ±360° and bend ±180°.');
  const segments=Math.max(1,Math.ceil(Math.abs(bend)/22.5)),angle=bend*Math.PI/180;
  if(angle&&length/Math.abs(angle)<=width/2+0.25)throw Error('Inside bend is too tight. Increase length or reduce width or bend.');
  const start=heading*Math.PI/180;
  const rings=Array.from({length:segments+1},(_,i)=>{
    const yaw=start+angle*i/segments;
    const x=angle?length/angle*(Math.cos(yaw)-Math.cos(start+angle/2)):-Math.sin(start)*length*(i/segments-.5);
    const y=angle?length/angle*(Math.sin(yaw)-Math.sin(start+angle/2)):Math.cos(start)*length*(i/segments-.5);
    return {yaw,x,y};
  });
  return rings;
}

function passageParts(point:Vec3,material:string,options:TunnelOptions,curved:boolean){
  const {width,height}=options;
  const rings=tunnelRings(options,curved);
  return rings.slice(1).map((end,i)=>{
    const a=rings[i],brush=archedTunnelBrush(crypto.randomUUID(),point,material);
    const yaw=(a.yaw+end.yaw)/2;
    brush.vertices=brush.vertices.map(([x,y,z])=>{
      const ring=y<0?a:end;
      const overlap=y<0?(i===0?0:-tunnelJoinOverlap):(end===rings.at(-1)?0:tunnelJoinOverlap);
      return [ring.x+x*width/4*Math.cos(ring.yaw)-overlap*Math.sin(yaw),
        ring.y+x*width/4*Math.sin(ring.yaw)+overlap*Math.cos(yaw),z*height/3.5];
    });
    if(curved&&options.bend)brush.name='Curved tunnel';
    return brush;
  });
}

// Carry references with the brush in the same undoable Workshop edit. The
// native Workshop validator checks shader paths before accepting the edit.
function applyPrefabMaterials(doc:QuickForgeDocument,prefab:VolumePrefab,surfaces:{materialId:string}[],choices?:ReadonlyMap<string,string>) {
  const materials=doc.materials.slice();
  const sources=new Map(prefab.materials.map(m=>[m.id,m]));
  if(sources.size!==prefab.materials.length||sources.size>64)
    throw Error('This saved volume has invalid materials. Save it again from the original map.');
  if(choices)checkVolumeReplacements(doc,prefab,choices);
  const bindings=new Map<string,string>(choices);
  const normalize=workshopShaderKey;
  for(const face of surfaces){
    const source=sources.get(face.materialId);
    if(!source)throw Error('This volume is missing a face material. Save it again from the original map.');
    let id=bindings.get(source.id);
    if(!id){
      const path=source.shaderPath;
      const match=materials.find(m=>source.name.startsWith('+')?m.name===source.name:path?m.shaderPath&&normalize(m.shaderPath)===normalize(path):
        m.name===source.name&&!m.shaderPath&&m.color.every((v,i)=>source.color[i]===v));
      if(match)id=match.id;
      else {
        if(materials.length>=64){
          const replaceable=(m:QuickForgeDocument['materials'][number])=>!m.name.startsWith('+')&&!prefab.portals?.some(p=>p.materialId===m.id);
          const candidate=replaceable(source)?source:prefab.materials.find(m=>replaceable(m)&&
            !choices?.has(m.id)&&materials.slice(doc.materials.length).some(added=>added.id===bindings.get(m.id)));
          if(candidate)throw new SavedSurfaceError('All 64 material slots are in use. Reuse a surface for '+candidate.name+'.',[candidate.id],false);
          throw Error('This volume needs another material. Free a material slot in this map first (64 maximum).');
        }
        if(!Array.isArray(source.color)||source.color.length!==3||source.color.some(v=>!Number.isFinite(v)||v<0||v>1))
          throw Error('Invalid saved material color. Save the volume again from the original map.');
        const names=new Set(materials.map(m=>m.name.toLowerCase()));
        let name=source.name;
        for(let n=2;names.has(name.toLowerCase());n++){
          const suffix='_'+n;
          name=source.name.slice(0,31-suffix.length)+suffix;
        }
        id=crypto.randomUUID();
        materials.push({id,name,shaderPath:path,color:[...source.color]});
      }
      bindings.set(source.id,id);
    }
    face.materialId=id;
  }
  return materials.length===doc.materials.length?doc.materials:materials;
}

/** Move an existing collection through the same world transform as a library
 * drop. Only the individual brushes and portals persist, never a second mesh.
 * A wall join turns the whole set around the selected wall's floor midpoint. */
export type WorkshopSetEdit =
  | {kind:'move'; offset:Vec3; degrees:number; percent:number}
  | {kind:'join'; wallId:string; targetId:string; targetWallId:string; headroom?:number; copyToOriginal?:boolean};
export type WorkshopSetSelection = {anchorId:string; volumes:string[]; portals:string[]};

export function baseOfBrush(brush:BspBrush):Vec3 {
  const pivot=workshopPivot(brush);
  pivot[2]=Math.min(...brush.vertices.map(v=>worldVertex(brush,v)[2]));
  return pivot;
}

export function workshopPlacement(origin:Vec3, destination:Vec3, angle:number, scale:number) {
  const point=(p:Vec3):Vec3=>{
    const relative=sub(p,origin);
    if(scale!==1)for(let k=0;k<3;k++)relative[k]*=scale;
    return add(destination,rotateVertex(relative,[0,0,angle],[2]));
  };
  const volume=(b:BspBrush):BspBrush=>({...b,position:point(b.position),
    rotation:[b.rotation[0],b.rotation[1],composeWorkshopYaw(b.rotation[2],angle)],
    scale:scale===1?b.scale:b.scale.map(x=>x*scale) as Vec3});
  return {point,volume};
}

function workshopWall(brush:BspBrush, face:BspFace) {
  if(brush.role!=='space')throw Error('Choose a playable room or passage.');
  const normal=worldFaceNormal(brush,face);
  if(Math.abs(normal[2])>1e-6)throw Error('Choose an upright wall.');
  const corners=face.vertices.map(i=>worldVertex(brush,brush.vertices[i]));
  const floor=Math.min(...corners.map(v=>v[2]));
  const rim=corners.filter(v=>Math.abs(v[2]-floor)<1e-6);
  if(rim.length<2)throw Error('Choose a wall with a flat bottom edge.');
  const side=cross([0,0,1],normal);
  rim.sort((p,q)=>dot(sub(p,q),side));
  const left=rim[0], right=rim[rim.length-1];
  if(Math.hypot(...sub(right,left))<0.01)throw Error('Choose a wall with a flat bottom edge.');
  const center:Vec3=[(left[0]+right[0])/2,(left[1]+right[1])/2,floor];
  return {normal,center};
}

export function workshopWalls(brush:BspBrush) {
  return brush.faces.filter(face=>{
    try { workshopWall(brush,face); return true; }
    catch { return false; }
  });
}

// Bound a centered upright opening across the full overlap, using the two
// convex room hulls. A face's limiting corner lies at one of the two ends,
// at the floor or at head height. No sampling grid or render mesh is needed.
function joinedWallWidth(rooms:BspBrush[],start:Vec3,end:Vec3,height:number) {
  if(!Number.isFinite(height)||height<=0)throw Error('Enter a positive height to check the opening.');
  const travel=sub(end,start);
  const side=cross([0,0,1],travel);
  const length=Math.hypot(...side);
  let half=Infinity;
  for(const room of rooms)for(const face of room.faces){
    const n=worldFaceNormal(room,face);
    const p=worldVertex(room,room.vertices[face.vertices[0]]);
    const margin=dot(sub(p,start),n)-Math.max(0,dot(n,travel))-Math.max(0,n[2]*height);
    if(margin< -1e-6)return 0;
    const across=Math.abs(dot(n,side))/length;
    if(across>1e-7)half=Math.min(half,Math.max(0,margin)/across);
  }
  return Number.isFinite(half)?2*half:0;
}

export function transformWorkshopSet(source:BspWorkshopSource, selection:WorkshopSetSelection, edit:WorkshopSetEdit) {
  const {anchorId,volumes,portals}=selection;
  const moving=new Set([anchorId,...volumes]),picked=new Set(portals);
  const anchor=source.brushes.find(b=>b.id===anchorId);
  if(!anchor||moving.size!==volumes.length+1||picked.size!==portals.length||
      source.brushes.filter(b=>moving.has(b.id)).length!==moving.size||
      source.portals.filter(p=>picked.has(p.id)).length!==picked.size)
    throw Error('The set changed. Clear the selection and choose its pieces again.');
  let origin:Vec3, destination:Vec3, angle:number, scale=1;
  let joint: {center:Vec3;target:BspBrush}|undefined;
  const overlap=0.125; // Same overlap as joinWorkshopFaces, without a passage brush.
  if(edit.kind==='join'){
    const target=source.brushes.find(b=>b.id===edit.targetId);
    const a=anchor.faces.find(f=>f.id===edit.wallId), b=target?.faces.find(f=>f.id===edit.targetWallId);
    if(!target||(moving.has(target.id)&&!edit.copyToOriginal)||!a||!b)throw Error('Choose a wall on a room outside the moving set.');
    const from=workshopWall(anchor,a), to=workshopWall(target,b);
    const back:Vec3=[-to.normal[0],-to.normal[1],0];
    angle=Math.atan2(cross(from.normal,back)[2],dot(from.normal,back));
    origin=from.center;
    destination=add(to.center,[back[0]*overlap,back[1]*overlap,0]);
    joint={center:to.center,target};
  }else{
    if(edit.offset.length!==3||![...edit.offset,edit.degrees,edit.percent].every(Number.isFinite)||
       edit.percent<=0||Math.abs(edit.degrees)>360)
      throw Error('Use numbers for all five values, a positive size and a turn of up to 360°.');
    origin=baseOfBrush(anchor);
    destination=add(origin,edit.offset);
    angle=(edit.degrees%360)*Math.PI/180;
    scale=edit.percent/100;
  }
  if(scale===1 && Math.abs(angle)<1e-9 && Math.hypot(...sub(destination,origin))<1e-8)
    throw Error(edit.kind==='join'?'These walls are already aligned.':'Change a distance, turn or size to move this set.');
  const placement=workshopPlacement(origin,destination,angle,scale);
  const inBounds=(point:Vec3)=>point.every(n=>Number.isFinite(n)&&Math.abs(n)<=1500);
  const moved=new Map<string,BspBrush>();
  const brushes=source.brushes.map(b=>{
    if(!moving.has(b.id))return b;
    const next=placement.volume(b);
    if(next.scale.some(n=>!Number.isFinite(n)||n<0.01||n>100))
      throw Error('Choose a different size. '+b.name+' would exceed the Workshop scale range.');
    if(!inBounds(next.position)||!inBounds(next.rotation)||next.vertices.some(v=>!inBounds(worldVertex(next,v))))
      throw Error(b.name+' would be outside the Workshop. Move closer or use a smaller size.');
    moved.set(next.id,next);
    return next;
  });
  let portalCount=0;
  const nextPortals=source.portals.map(p=>{
    const attached=p.fit&&moved.get(p.fit.brushId);
    if(!attached&&!picked.has(p.id))return p;
    if(p.fit&&!attached)throw Error('Include the room attached to the selected portal or uncheck that portal.');
    const points=attached&&p.fit?workshopPortalSection(attached,p.fit.faceId,p.fit.fraction):p.points.map(placement.point);
    if(!points.every(inBounds))throw Error('A portal would be outside the Workshop. Move closer or use a smaller size.');
    portalCount++;
    return {...p,points};
  });
  const result={...source,brushes,portals:nextPortals};
  let openingWidth:number|undefined;
  if(joint&&edit.kind==='join'){
    // Check each chosen room at the same interior point. Other volumes must
    // not hide a bad join. Full geometry validation still runs on Apply.
    const middle:Vec3=[(joint.center[0]+destination[0])/2,(joint.center[1]+destination[1])/2,joint.center[2]+overlap/2];
    const rooms=[moved.get(anchorId)!,joint.target];
    for(const room of rooms){
      if(!pointInsideWorkshop({...result,brushes:[room]},middle))
        throw Error('These walls do not share an opening above their floor. Choose deeper rooms or different walls.');
    }
    if(!pointInsideWorkshop(result,middle)||(edit.copyToOriginal&&!pointInsideWorkshop(source,middle)))throw Error('A solid blocks the middle of this join. Move it or cut a doorway.');
    if(edit.headroom!==undefined)openingWidth=joinedWallWidth(rooms,joint.center,destination,edit.headroom);
  }
  return {source:result,copyOnly:edit.kind==='join'&&moving.has(edit.targetId),portalCount,turn:angle*180/Math.PI,offset:sub(destination,origin),openingWidth,
    basis:source,point:placement.point,radians:angle,scale};
}

export function placeLibrarySection(doc:QuickForgeDocument,key:string,point:Vec3,material:string,options:ConstructionOptions){
  if(!doc.workshop||doc.native||!point.every(Number.isFinite)||!doc.materials.some(m=>m.id===material))
    throw Error('Choose a Workshop surface and a valid material.');
  let brushes:BspBrush[];
  let materials=doc.materials,portals=doc.workshop.portals;
  if(key==='bend'||key==='archedTunnel')brushes=passageParts(point,material,options.tunnel,key==='bend');
  else if(key.startsWith('prefab:')){
    const prefab=options.prefabs.find(p=>'prefab:'+p.id===key);
    if(!prefab)throw Error('This saved volume is no longer available.');
    const angle=(options.prefabHeading??0)*Math.PI/180;
    if(!Number.isFinite(angle))throw Error('Enter a rotation in degrees.');
    if(!Array.isArray(prefab.companions??[])||!Array.isArray(prefab.portals??[]))
      throw Error('Save this shape again from the original map.');
    if((prefab.companions?.length??0)+1+doc.workshop.brushes.length>64)
      throw Error('This set would exceed 64 volumes. Remove unused volumes first.');
    if((prefab.portals?.length??0)+portals.length>32)
      throw Error('This set would exceed 32 portals. Remove unused portals first.');
    brushes=structuredClone([prefab.brush,...prefab.companions??[]]);
    const placement=workshopPlacement(baseOfBrush(brushes[0]),point,angle,1);
    const placedById=new Map<string,BspBrush>();
    brushes=brushes.map(brush=>{
      const copy={...placement.volume(brush),id:crypto.randomUUID()};
      placedById.set(brush.id,copy);
      return copy;
    });
    const copies=structuredClone(prefab.portals??[]);
    for(const portal of copies){
      portal.id=crypto.randomUUID();
      const owner=portal.fit&&placedById.get(portal.fit.brushId);
      if(owner&&portal.fit){
        portal.fit.brushId=owner.id;
        portal.points=workshopPortalSection(owner,portal.fit.faceId,portal.fit.fraction);
      }else{
        // A fixed door or a cut saved without its room travels as an outline.
        delete portal.fit;
        portal.points=portal.points.map(placement.point);
      }
    }
    if(copies.length)portals=[...portals,...copies];
    materials=applyPrefabMaterials(doc,prefab,[...brushes.flatMap(b=>b.faces),...copies],
      options.replacements?.prefabId===prefab.id?options.replacements.materials:undefined);
  }else if(Object.hasOwn(sectionNames,key)){
    const id=crypto.randomUUID();
    let brush:BspBrush;
    switch(key){
      case 'ceiling': brush=boxBrush(id,'solid',[-4,-4,3.75],[4,4,4],material);break;
      case 'platform': brush=boxBrush(id,'solid',[-3,-3,0],[3,3,.75],material);break;
      case 'bridge': brush=boxBrush(id,'solid',[-2,-6,-.6],[2,6,0],material);break;
      case 'terrain': brush=boxBrush(id,'solid',[-5,-5,-1],[5,5,0],material);break;
      case 'cliff':
        brush=boxBrush(id,'solid',[-4,-2,0],[4,2,5],material);
        for(const v of brush.vertices)if(v[2]>0){v[0]*=.8;v[1]*=.6;}
        break;
      case 'doorway': brush=boxBrush(id,'cut',[-1,-1,-.05],[1,1,2.6],material);break;
      case 'gallery':
        brush=archedTunnelBrush(id,point,material,'gallery');
        brush.scale=[1,1.5,1];
        break;
      default:brush=boxBrush(id,'space',[-2,-5,0],[2,5,3.5],material);
    }
    brushes=[{...brush,position:[...point],worldUv:true,name:sectionNames[key as keyof typeof sectionNames]}];
  }else return placeWorkshopPrimitive(doc,key as WorkshopPrimitive,point,material);
  if(doc.workshop.brushes.length+brushes.length>64)throw Error('Workshop allows 64 volumes. Reduce the bend or remove unused volumes.');
  const all=[...doc.workshop.brushes];
  for(const b of brushes){b.name=nextWorkshopName(all,b.name.slice(0,30));all.push(b);}
  const source={...doc.workshop,brushes:all,portals};
  const workshop=['corridor','gallery','bend','archedTunnel'].includes(key)
    ?finishWorkshopSpaces(source,materials,brushes.map(b=>b.id),options.passageMaterials):source;
  return {document:{...doc,materials,workshop},brushId:brushes[0].id};
}

export function placeWorkshopPrimitive(doc:QuickForgeDocument,kind:WorkshopPrimitive,point:Vec3,materialId:string) {
  if(!doc.workshop||doc.native)throw Error('Open editable Workshop source before placing geometry.');
  if(!['room','box','wall','floor','ramp','stairs','sphere','sphereCut','boxCut','archedTunnel','cavern'].includes(kind)||!point.every(Number.isFinite))throw Error('Unsupported Workshop shape or position');
  if(!doc.materials.some(material=>material.id===materialId))throw Error('Select a source material first');
  let brushes: BspBrush[];
  if (kind==='archedTunnel') {
    const tunnel = archedTunnelBrush(crypto.randomUUID(), point, materialId);
    tunnel.name = nextWorkshopName(doc.workshop.brushes, tunnel.name);
    brushes = [tunnel];
  } else if (kind==='sphere' || kind==='sphereCut' || kind==='cavern') {
    const cave=sphereBrush(crypto.randomUUID(),point,materialId,kind==='sphereCut'?'cut':'space',kind==='cavern');
    cave.name=nextWorkshopName(doc.workshop.brushes,cave.name);
    brushes=[cave];
  } else if (kind==='boxCut') {
    const halfSize = [2, 1.5, 1.5];
    const lo = point.map((value, axis) => value - halfSize[axis]) as Vec3;
    const hi = point.map((value, axis) => value + halfSize[axis]) as Vec3;
    const cut = boxBrush(crypto.randomUUID(), 'cut', lo, hi, materialId);
    brushes = [{...cut, name: nextWorkshopName(doc.workshop.brushes, 'Box cut'), worldUv: true}];
  } else {
    const primitive=createBrush(kind as BrushKind,point,materialId);
    primitive.name=nextWorkshopName(doc.workshop.brushes,primitive.name);
    if(kind==='stairs')primitive.steps=8;
    brushes=primitiveWorkshopBrushes(primitive).map(brush=>({...brush,worldUv:true}));
  }
  if(doc.workshop.brushes.length+brushes.length>64)throw Error('Workshop supports at most 64 source volumes.');
  return {document:{...doc,workshop:{...doc.workshop,brushes:[...doc.workshop.brushes,...brushes]}},brushId:brushes[0].id};
}

export function workshopFromPrimitives(doc: QuickForgeDocument): QuickForgeDocument {
  if (doc.native) throw Error('Keep admitted shared native source separate; use a new Workshop project');
  if (doc.workshop) throw Error('This level already has Workshop geometry. Edit its volumes directly.');
  const terrain = doc.geometry.find(b => b.kind === 'terrain' || b.terrainMaterials?.length);
  if (terrain)
    throw Error(`${terrain.name}: terrain and painted cells cannot be converted. Keep this source and create a separate Workshop level.`);
  const count = doc.geometry.reduce((sum, b) =>
    sum + (b.kind === 'caveTunnel' || b.kind === 'stairs' ? b.steps : 1), 0);
  if (count > 64)
    throw Error(`This layout needs ${count} volumes. Workshop supports at most 64 source volumes. Reduce cave subdivisions or stair steps.`);
  // QuickForge rotates Z, Y, X. Bake its order into local vertices so the
  // Workshop X, Y, Z convention does not change compound-rotated source.
  const converted = doc.geometry.map(source => primitiveWorkshopBrushes(source).map(brush => ({
    ...brush,
    vertices: brush.vertices.map(vertex => rotateVertex([...vertex], brush.rotation, [2, 1, 0])),
    rotation: [0, 0, 0] as Vec3,
    worldUv: true,
  })));
  const brushes = converted.flat();
  const rooms = brushes.filter(brush => brush.role === 'space');
  if (!rooms.length)
    throw Error('Add a room shell in QuickForge first. Each cave must fit entirely inside one room.');
  for (const [index, source] of doc.geometry.entries()) {
    if (source.kind !== 'caveTunnel') continue;
    const corners = converted[index].flatMap(sector => sector.vertices.map(vertex => worldVertex(sector, vertex)));
    const enclosed = rooms.some(room => corners.every(corner => {
      const local = localVertex(room, corner);
      return room.faces.every(face =>
        dot(sub(local, room.vertices[face.vertices[0]]), faceNormal(room, face)) <= 1e-6,
      );
    }));
    if (!enclosed)
      throw Error(source.name + ': put the whole cave shell inside one room before converting. This preserves both rims.');
  }
  // Once the shell is split into volumes, the source preflight can no longer inspect its mouths.
  if (doc.geometry.some(b => b.kind === 'caveTunnel')) {
    const issue = auditCaveExtensions(doc).issues.find(i => i.severity === 'error');
    if (issue) throw Error(`${issue.code}: ${issue.message}`);
  }
  return { ...structuredClone(doc), geometry: [], workshop: { schemaVersion: 1, brushes, portals: [] } };
}

export type PassageEnds={from:string;wall:string;to:string;end:string};
export function passageEndsAvailable(brushes:readonly BspBrush[], ends:PassageEnds){
  const has=(id:string,face:string)=>brushes.some(b=>b.id===id&&b.role==='space'&&b.faces.some(f=>f.id===face));
  return ends.from!==ends.to&&has(ends.from,ends.wall)&&has(ends.to,ends.end);
}

/** Profile lofts start with the floor edge. Follow each shared edge, trimming
 * the embedded caps at the actual room walls (also for diagonal ramps). */
export function reviewWorkshopPassage(source:BspWorkshopSource,segments:BspBrush[],
  width:number,height:number,overlap=0.125){
  if(!segments.length)throw Error('Choose a connecting passage first.');
  const bottom=(b:BspBrush,offset:number)=>add(b.vertices[offset],b.vertices[offset+1]).map(x=>x/2) as Vec3;
  const route=segments.map(b=>bottom(b,0));
  const last=segments[segments.length-1];
  route.push(bottom(last,last.vertices.length/2));
  const trim=(b:BspBrush,end:string,a:Vec3,next:Vec3):Vec3=>{
    const n=worldFaceNormal(b,b.faces.find(f=>f.id===end)!);
    const delta=sub(next,a),depth=-dot(n,delta);
    if(!(depth>overlap))throw Error('The passage does not reach beyond the room overlap.');
    return add(a,delta.map(x=>x*overlap/depth) as Vec3);
  };
  const end=route.length-1;
  // Sloped turns meet each room exactly. Straight ramps and level
  // bends still extend into the rooms and need their overlap trimmed.
  if(segments.length<4 || route[0][2]===route[end][2]){
    const start=trim(segments[0],'base',route[0],route[1]);
    route[end]=trim(last,'end',route[end],route[end-1]);
    route[0]=start;
  }
  // Diagonal ramps rise normal to the room wall. Probe along the floor
  // edges, expanding the wall span to preserve width across the travel axis.
  const edge=segments.length===1?sub(last.vertices[1],last.vertices[0]):undefined;
  return {route,conflicts:probeWorkshopRoute({...source,brushes:[...source.brushes,...segments]},route,false,width,height,.05,edge)};
}

/** Use the same floor line as the passage preview. Commit the join and
 * squad edit together, without replacing an existing route or tactics. */
export function patrolWorkshopPassage(joined:QuickForgeDocument, segments:BspBrush[],
  name:string, reverse:boolean, width:number, height:number):QuickForgeDocument {
  const source=joined.workshop, entries=joined.campaignEncounters;
  const squad=entries?.find(e=>e.name===name);
  if(!source||joined.gameMode!=='campaign'||joined.native||!entries||!squad)
    throw Error('Choose a squad in this Workshop campaign.');
  const previous=campaignPatrolPoints(squad);
  const state='moving_loop_back_and_forth';
  if(previous.length&&(squad.behavior?.initialState!==state||squad.behavior.returnState!==state))
    throw Error('Choose a squad without a route or one that patrols back and forth.');
  const rooms={...source,brushes:source.brushes.filter(b=>!segments.some(s=>s.id===b.id))};
  const {route,conflicts}=reviewWorkshopPassage(rooms,segments,width,height);
  if(conflicts.length)throw Error('Passage patrol: '+conflicts[0].reason+'. Adjust the passage or create it without a patrol.');
  if(reverse)route.reverse();
  const last=previous.at(-1);
  const shared=last&&Math.hypot(...sub(last.position,route[0]))<1e-5;
  if(shared)route.shift();
  if(previous.length+route.length>32)throw Error('This route would exceed 32 points. Shorten it or choose another squad.');
  let edited=squad;
  for(const p of route)edited=plotCampaignPoint(edited,'patrol',p);
  // Only the approach is new outside the checked passage. A diagonal
  // ramp's floor rises along the wall normal, not the travel direction.
  if(last&&!shared){
    const first=campaignPatrolPoints(edited)[previous.length];
    const [hit]=reviewWorkshopPatrol(source,[last.position,first.position],false,width,height,.05);
    if(hit)throw Error('Patrol: '+hit.reason+'. Check the approach or reverse the route.');
  }
  return {...joined,campaignEncounters:entries.map(e=>e===squad?
    {...edited,behavior:backAndForthOrders(edited)}:e)};
}

/** Test all direct approaches with the same hulls as the waypoint legs.
 * These are clearance diagnostics, not a prediction of AI pathfinding. */
export function reviewSquadPatrol(source:BspWorkshopSource,squad:NativeEncounterAppend,
  width:number,height:number,drop:number){
  const starts=campaignEncounterStarts(squad).map(p=>p.position);
  const points=campaignPatrolPoints(squad).map(p=>p.position);
  if(!points.length)throw Error('Add a patrol point first.');
  const loop=points.length>1&&(squad.behavior?.initialState==='moving_loop'||squad.behavior?.returnState==='moving_loop');
  return probeWorkshopRoute(source,points,loop,width,height,drop,undefined,starts);
}

export type PatrolConflict={brushId?:string;startIndex?:number;from:number;to:number;part:string;reason:string;distance:number};

/** Clip each probe against the authored half-spaces once per brush. Walk
 * the ordered boundaries with the same space / solid / cut precedence as
 * pointInsideWorkshop. A narrow wall can lie between any two fixed samples. */
export function reviewWorkshopPatrol(source:BspWorkshopSource,points:readonly Vec3[],loop:boolean,
  width:number,height:number,drop:number):PatrolConflict[]{
  return probeWorkshopRoute(source,points,loop,width,height,drop);
}

// Sweep the upright passage cross-section between probes. Keep the original
// brushes intact and use the same convex clipping as the Workshop cut tool.
function routeObstacles(source:BspWorkshopSource){
  const solids=source.brushes.filter(b=>b.role==='solid').map(b=>({
    ...b,vertices:b.vertices.map(v=>worldVertex(b,v)),
  }));
  const planes=(b:BspBrush)=>b.faces.map(f=>{
    const n=worldFaceNormal(b,f);
    return {n,d:dot(n,worldVertex(b,b.vertices[f.vertices[0]]))+(b.role==='cut'?1e-5:0)};
  });
  const cuts=source.brushes.filter(b=>b.role==='cut').map(planes);
  const rooms=source.brushes.filter(b=>b.role==='space').map(planes);
  const supports=source.brushes.filter(b=>b.role==='solid').map(planes);
  function intersect(poly:Vec3[],hull:ReturnType<typeof planes>){
    for(const {n,d} of hull){
      poly=clipPolygon(poly,p=>dot(n,p)-d);
      if(poly.length<3)break;
    }
    return poly;
  }
  const scale=(v:Vec3,s:number)=>v.map(x=>x*s) as Vec3;
  function clip(b:BspBrush,n:Vec3,d:number){
    let lo=Infinity,hi=-Infinity;
    for(const p of b.vertices){
      const x=dot(n,p)-d;
      lo=Math.min(lo,x);hi=Math.max(hi,x);
    }
    if(lo>=-1e-8)return;
    return hi<=1e-8?b:clipBrush(b,n,d,'route');
  }
  return (a:Vec3,delta:Vec3,left:Vec3,across:Vec3,width:number,height:number,drop:number,pivot?:Vec3)=>{
    // A turn sweeps a disk. Clip with its bounding square first, then
    // test the actual remaining faces so empty square corners stay clear.
    function touchesTurn(poly:Vec3[]){
      if(!pivot)return true;
      let positive=false,negative=false;
      for(let i=0;i<poly.length;i++){
        const p=poly[i],q=poly[(i+1)%poly.length];
        const x=p[0]-pivot[0],y=p[1]-pivot[1],dx=q[0]-p[0],dy=q[1]-p[1];
        const length2=dx*dx+dy*dy;
        const t=length2?Math.max(0,Math.min(1,-(x*dx+y*dy)/length2)):0;
        if(Math.hypot(x+t*dx,y+t*dy)<width/2-1e-8)return true;
        const side=x*dy-y*dx;
        if(side>1e-10)positive=true;
        if(side< -1e-10)negative=true;
      }
      // The center lies inside a non-degenerate convex projection.
      return positive!==negative;
    }
    // The floor rises along travel, but stays level across a diagonal ramp.
    const forward:Vec3=[across[1],-across[0],0];
    const depth=dot(forward,delta);
    const up=sub([0,0,1],scale(forward,delta[2]/depth));
    const limits:[Vec3,number,number][]=[
      [left,-width/2,width/2],[forward,0,depth],[up,0,height],
    ];
    let first:{t:number;reason:string;brushId?:string}|undefined;
    // At the allowed drop, any open air under the footprint is a gap.
    // Subtract all supporting solids, restoring holes cut through them.
    const low=add(a,[0,0,-drop]);
    const side=scale(across,width/2);
    const l=sub(low,side),r=add(low,side);
    const footprint=[l,r,add(r,delta),add(l,delta)];
    function gap(poly:Vec3[],index:number){
      if(poly.length<3)return;
      const t=Math.max(0,Math.min(...poly.map(p=>dot(forward,sub(p,a))/depth)));
      if(first && t>=first.t)return;
      for(let i=index;i<supports.length;i++){
        const hull=supports[i];
        if(hull.some(({n,d})=>poly.every(p=>dot(n,p)>d)))continue;
        for(const {n,d} of hull){
          if(poly.some(p=>dot(n,p)>d+1e-8))gap(clipPolygon(poly,p=>d-dot(n,p)),i+1);
          poly=clipPolygon(poly,p=>dot(n,p)-d);
          if(poly.length<3)break;
        }
        return;
      }
      const area=poly.reduce((s,p,i)=>s+cross(sub(p,low),sub(poly[(i+1)%poly.length],low))[2],0);
      if(Math.abs(area)>1e-10&&touchesTurn(poly))first={t,reason:'Open space below the route'};
    }
    for(const room of rooms){
      const below=intersect(footprint,room);
      if(below.length<3)continue;
      gap(below,0);
      for(const cut of cuts)gap(intersect(below,cut),supports.length);
    }
    // Find the first part left after subtracting a union of convex volumes.
    // Cuts remove obstacles. Rooms remove the supported part of the sweep.
    function inspect(b:BspBrush,index:number,volumes:typeof rooms,reason:string,brushId?:string){
      const t=Math.max(0,Math.min(...b.vertices.map(p=>dot(forward,sub(p,a))/depth)));
      if(first && t>=first.t)return;
      for(let i=index;i<volumes.length;i++){
        const planes=volumes[i];
        if(planes.some(({n,d})=>b.vertices.every(p=>dot(n,p)>=d)))continue;
        let inside:BspBrush|undefined=b;
        for(const {n,d} of planes){
          if(!inside)break;
          const outside=clip(inside,scale(n,-1),-d);
          if(outside)inspect(outside,i+1,volumes,reason,brushId);
          inside=clip(inside,n,d);
        }
        return;
      }
      if(!pivot||b.faces.some(f=>touchesTurn(f.vertices.map(i=>b.vertices[i]))))
        first={t,reason,brushId};
    }
    for(const solid of solids){
      let part:BspBrush|undefined=solid;
      for(const [n,lo,hi] of limits){
        const origin=dot(n,a);
        part=clip(part,n,origin+hi-1e-5);
        if(!part)break;
        part=clip(part,scale(n,-1),-origin-lo-1e-5);
        if(!part)break;
      }
      if(part)inspect(part,0,cuts,'Blocked by '+solid.name,solid.id);
    }
    // A recess between sample lines can interrupt the route even when
    // there is no solid brush. Check the whole upright, sheared prism.
    const sweep=boxBrush('route','space',[0,0,0],[1,1,1],'route');
    sweep.vertices=sweep.vertices.map(([x,y,z])=>
      add(add(add(a,scale(delta,x)),scale(side,2*y-1)),[0,0,z*height]));
    if(!rooms.some(room=>room.every(({n,d})=>sweep.vertices.every(p=>dot(p,n)<=d+1e-8))))
      inspect(sweep,0,rooms,'Outside the room or passage');
    return first;
  };
}

function probeWorkshopRoute(source:BspWorkshopSource,points:readonly Vec3[],loop:boolean,
  width:number,height:number,drop:number,edge?:Vec3,starts:Vec3[]=[]):PatrolConflict[]{
  if(points.length<(starts.length?1:2)||points.length>32||points.some(p=>p.length!==3||!p.every(Number.isFinite))||
      ![width,height,drop].every(n=>Number.isFinite(n)&&n>0&&n<=1500))
    throw Error('Use 2–32 points and positive check dimensions up to 1500 world units.');
  const hulls=source.brushes.map(b=>({b,planes:b.faces.map(f=>({
    normal:faceNormal(b,f),origin:b.vertices[f.vertices[0]]
  }))}));
  function probe(a:Vec3,b:Vec3,below:boolean){
    const events:{t:number;brush:BspBrush;enter:boolean}[]=[];
    for(const {b:brush,planes} of hulls){
      const start=localVertex(brush,a),end=localVertex(brush,b);
      const tolerance=brush.role==='solid'?-1e-5:1e-5;
      let lo=0,hi=1;
      for(const {normal,origin} of planes){
        const x=dot(sub(start,origin),normal)-tolerance,y=dot(sub(end,origin),normal)-tolerance;
        if(x>0&&y>0){hi=-1;break;}
        if(x>0)lo=Math.max(lo,x/(x-y));
        else if(y>0)hi=Math.min(hi,x/(x-y));
        if(hi<=lo)break;
      }
      if(hi>lo)events.push({t:lo,brush,enter:true},{t:hi,brush,enter:false});
    }
    events.sort((x,y)=>x.t-y.t);
    const inside={space:new Set<BspBrush>(),solid:new Set<BspBrush>(),cut:new Set<BspBrush>()};
    let t=0;
    for(let i=0;i<=events.length;i++){
      const event=events[i],next=event?.t??1;
      if(next-t>1e-9){
        const solid=inside.solid.size>0&&!inside.cut.size;
        const open=inside.space.size>0&&!solid;
        if(open===below){
          const blocker=inside.space.size&&solid?[...inside.solid][0]:undefined;
          return {t,brushId:blocker?.id,reason:below?'Open space below the route':
            blocker?'Blocked by '+blocker.name:'Outside the room or passage'};
        }
      }
      if(event){
        if(event.enter)inside[event.brush.role].add(event.brush);
        else inside[event.brush.role].delete(event.brush);
      }
      t=next;
    }
  }
  const obstruction=routeObstacles(source);
  const results:PatrolConflict[]=[];
  for(let leg=0;leg<starts.length+points.length-(loop?0:1);leg++){
    const approach=leg<starts.length;
    const i=approach?leg:leg-starts.length,j=approach?0:(i+1)%points.length;
    const a=approach?starts[i]:points[i],b=points[j],delta=sub(b,a);
    const indices=approach?{startIndex:i,from:i,to:j}:{from:i,to:j};
    const length=Math.hypot(...delta),flat=Math.hypot(delta[0],delta[1]);
    const stationary=approach&&length<1e-6;
    if(flat<1e-6&&!stationary){
      results.push({...indices,part:'Center',reason:length<1e-6?'Repeated waypoint':'Vertical leg',distance:0});
      continue;
    }
    let first:PatrolConflict|undefined;
    const left:Vec3=stationary?[0,1,0]:[-delta[1]/flat,delta[0]/flat,0];
    const span=edge?dot(left,edge):1;
    if(Math.abs(span)<1e-8)throw Error('Choose a passage with an open floor edge.');
    const across=edge??left;
    for(const side of [0,1,-1]){
      for(const z of [Math.min(.05,height),height/2,height,-drop]){
        const offset:Vec3=[across[0]/span*width*side/2,across[1]/span*width*side/2,z];
        const hit=probe(add(a,offset),add(b,offset),z<0);
        if(hit&&(!first||hit.t*length<first.distance))first={
          ...indices,brushId:hit.brushId,part:(side===0?'Center':side>0?'Left':'Right')+(z<0?' floor':' at +'+z),
          reason:hit.reason,distance:hit.t*length};
      }
    }
    if(!stationary){
      const hit=obstruction(a,delta,left,[across[0]/span,across[1]/span,0],width,height,drop);
      if(hit&&(!first||hit.t*length+1e-5<first.distance))
        first={...indices,brushId:hit.brushId,part:hit.reason==='Open space below the route'?'Floor gap':'Passage clearance',reason:hit.reason,distance:hit.t*length};
    }
    // Adjacent rectangular sweeps miss the outside of a bend. Test the
    // pivot at level joints only: a horizontal disk would cut a rising floor.
    const next=points[j+1]??(loop?points[0]:undefined);
    if(!first && (stationary || (next && Math.abs(delta[2])<1e-6 && Math.abs(next[2]-b[2])<1e-6 &&
        dot(delta,sub(next,b))<flat*Math.hypot(next[0]-b[0],next[1]-b[1])*(1-1e-9)))){
      const hit=obstruction(add(b,[-width/2,0,0]),[width,0,0],[0,1,0],[0,1,0],width,height,drop,b);
      if(hit)first={...indices,brushId:hit.brushId,part:stationary?'Start clearance':'Turning clearance',
        reason:hit.reason,distance:length};
    }
    if(first)results.push(first);
  }
  return results;
}

/** Convex source containment for placement. Native Halo collision remains authoritative. */
export function pointInsideWorkshop(source: BspWorkshopSource, point: Vec3): boolean {
  if (!point.every(Number.isFinite)) return false;
  const inside = (brush: BspBrush, inclusive: boolean) => {
    const local = localVertex(brush, point);
    return (
      local.every(Number.isFinite) &&
      brush.faces.every((face) => {
        const distance = dot(sub(local, brush.vertices[face.vertices[0]]), faceNormal(brush, face));
        return inclusive ? distance <= 1e-5 : distance < -1e-5;
      })
    );
  };
  return (
    source.brushes.some((b) => b.role === 'space' && inside(b, true)) &&
    (!source.brushes.some((b) => b.role === 'solid' && inside(b, false)) ||
      source.brushes.some((b) => b.role === 'cut' && inside(b, true)))
  );
}
