import type { Project, Vec3 } from './types';
import type { NativeVolumeGeometry } from './nativeOperations';
export const NATIVE_BSP_SWITCH_PREVIEW = 'world.compiled-bsp-switch';
export const BSP_REVIEW_POINT = 'bsp.view.reviewPoint';
export interface BspReviewPoint {
  sourceSha256: string;
  draftSignature?: string;
  editPoint?: boolean;
  bspIndex: number;
  position: Vec3;
}
export interface NativeBspSwitchPreview {
  cacheSha256: string;
  triggerIndex: number;
  triggerName: string;
  sourceBsp: number;
  destinationBsp: number;
  geometry: NativeVolumeGeometry;
}
export interface SeamEdge {sourceSha256:string;bspIndex:number;vertices:[Vec3,Vec3];point:Vec3;}
export interface SeamSection {id:string;name:string;points:Vec3[];width:number;height:number;shaderPath:string;openRoad?:boolean;archSegments?:number;edges:[SeamEdge,SeamEdge];}
export interface BspAssembly {
  schemaVersion: 1;
  atlasOrigin?: import('./megaworldLayout').LayoutRegion;
  atlasFromRegionId?: string;
  donorProjectId: string;
  donorTitle: string;
  donorSource: NonNullable<Project['source']>;
  donorTagsDirectory: string;
  donorBspIndex: number;
  baseBspIndex?: number;
  includeDonorScenery?: boolean;
  separateNativeBsps?: boolean;
  preserveDonorBsp?: boolean;
  rebuildNativeConnector?: boolean;
  restoreDonorSkyPortals?: boolean;
  outdoorSkySplit?: number;
  tunnelBakeFill?: boolean;
  directionalDonorLanding?: boolean;
  fitPassageFloor?: boolean;
  translation: Vec3;
  yawDegrees: number;
  tunnelPoints: Vec3[];
  tunnelWidth: number;
  tunnelHeight: number;
  tunnelShaderPath: string;
  openRoad?: boolean;
  terrainSeam?: {shoulderWidth:number;bankHeight:number;baseShaderPath:string;donorShaderPath:string;bearingDegrees?:number;gradeRoad?:boolean};
  infantryTunnel?: {points:Vec3[];width:number;height:number;shaderPath:string};
  highGround?: {points:Vec3[];width:number;height:number;shaderPath:string};
  sections?:SeamSection[];
  archSegments?:number;
  nativeSeals?: (Vec3[] | { vertices: [Vec3, Vec3, Vec3]; lift: number })[];
  visibilityZones?: import('./visibilityZones').VisibilityZone[];
}
export interface BspOption {
  index: number;
  name: string;
  triangles: number;
}
interface ScenarioPlacementBudget {
  existing: number;
  donor: number;
  limit: number;
}
interface AssemblySourceIssue {
  triangle: number;
  material: string;
  center: Vec3;
  vertices: [Vec3, Vec3, Vec3];
  reason: string;
  overlapsTriangle?: number;
  overlappingVertices?: [Vec3, Vec3, Vec3];
}

interface AssemblySourcePreflight {
  blockedFaces: number;
  overlapCheckIncomplete?: boolean;
  lightingRisks: number;
  examples: AssemblySourceIssue[];
  lightingExamples: AssemblySourceIssue[];
  facingRisks?: number;
  facingExamples?: AssemblySourceIssue[];
}

interface TerrainStartIssue {
  index: number;
  imported: boolean;
  position: Vec3;
  floorHeight: number;
}

// Only the destination's original starts have editable transforms. Imported
// starts are still owned by the other map and must move with its landing.
export function liftCoveredStarts(project: Project, issues: TerrainStartIssue[]) {
  if (!project.bspAssembly?.terrainSeam || !issues.length) return null;
  const heights = new Map<string, number>();
  for (const issue of issues) {
    if (issue.imported || !Number.isSafeInteger(issue.index) || issue.index < 0) return null;
    const id = 'spawn-' + issue.index;
    const start = project.scene.find(p => p.id === id);
    if (!start || start.kind !== 'Player spawn' || start.tagId != null ||
        start.sourceOffset == null || start.rotationOffset == null || heights.has(id) ||
        !start.position.every((v, i) => Math.abs(v - issue.position[i]) < 0.0001)) return null;
    // Use the same standing range as RouteChecker::terrain_above_start.
    const rise = issue.floorHeight - start.position[2];
    if (!(rise >= 0.05 && rise <= 0.7)) return null;
    const z = (Math.ceil(issue.floorHeight * 100) + 2) / 100;
    if (Math.abs(z) > 2048) return null;
    heights.set(id, z);
  }
  const scene = project.scene.map(p => {
    const z = heights.get(p.id);
    return z == null ? p : { ...p, position: [p.position[0], p.position[1], z] as Vec3 };
  });
  return { ...project, scene };
}

interface TerrainSceneryIssue {
  id: string;
  name: string;
  imported: boolean;
  position: Vec3;
  floorHeight: number | null;
}

export interface AssemblyReport {
  inputTriangles: number;
  outputTriangles: number;
  connectorTriangles?: number;
  generatedUvFaces: number;
  walkSamples: number;
  portalCount: number;
  donorScenery?: number;
  nativeGameplayBudget?: {
    playerStarts: ScenarioPlacementBudget;
    netgameEquipment: ScenarioPlacementBudget;
    netgameFlags: ScenarioPlacementBudget;
    vehicles?: ScenarioPlacementBudget;
    mcc13Vehicles?: ScenarioPlacementBudget;
    mcc13RegionalFlags?: ScenarioPlacementBudget;
    mcc13RegionalStarts?: ScenarioPlacementBudget;
    mcc13RegionalEquipment?: ScenarioPlacementBudget;
  };
  nativeGameplayBudgetError?: string;
  intactSwitches?: string[];
  otherNativeBspIssue?: string;
  nativePartitions?: { selected: number; overlapSamples: number; maxFloorDelta: number };
  routeClearance?: {label:string;width:number;clearHeight:number;walkSamples:number;lateralSamples?:number}[];
  warnings: string[];
  sourcePreflight?: AssemblySourcePreflight;
  terrainStartIssues?: TerrainStartIssue[];
  terrainSceneryIssues?: TerrainSceneryIssue[];
  viewport?: {projectId:string;sourceSha256:string;donorSha256:string;assembly:BspAssembly;retainsBase?:boolean;retainsDonor?:boolean;replacementSlot?:number;sourcePreflight?:AssemblySourcePreflight;terrainStartIssues?:TerrainStartIssue[]|null;terrainSceneryIssues?:TerrainSceneryIssue[]|null;surfaces:{source:number;mesh:import('./types').MeshData}[]};
}
/** Semantic identity across IPC object-key ordering and old omitted options. */
export function assemblySignature(plan: BspAssembly | null): string {
  const ordered = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(ordered);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, item]) => [key, ordered(item)]),
      );
    return value;
  };
  // Rust stores passage sizes as f32. Canonicalize only those declared fields;
  // f64 world coordinates and source identities must retain full precision.
  const route=(value:BspAssembly['infantryTunnel'])=>value?{...value,width:Math.fround(value.width),height:Math.fround(value.height)}:undefined;
  return JSON.stringify(
    ordered(plan ? { ...plan, baseBspIndex: plan.baseBspIndex || undefined, sections:plan.sections?.length?plan.sections.map(section=>({...route(section),openRoad:section.openRoad??false})):undefined, archSegments:plan.archSegments??undefined, tunnelWidth:Math.fround(plan.tunnelWidth), tunnelHeight:Math.fround(plan.tunnelHeight), nativeSeals: plan.nativeSeals?.length ? plan.nativeSeals : undefined, visibilityZones: plan.visibilityZones?.length ? plan.visibilityZones : undefined, includeDonorScenery: plan.includeDonorScenery ?? false, separateNativeBsps: plan.separateNativeBsps || undefined, preserveDonorBsp: plan.preserveDonorBsp || undefined, restoreDonorSkyPortals: plan.restoreDonorSkyPortals || undefined, outdoorSkySplit: plan.outdoorSkySplit ?? undefined, tunnelBakeFill: plan.tunnelBakeFill || undefined, directionalDonorLanding: plan.directionalDonorLanding || undefined, fitPassageFloor: plan.fitPassageFloor || undefined, openRoad: plan.openRoad || undefined, infantryTunnel: route(plan.infantryTunnel), terrainSeam:plan.terrainSeam??undefined, highGround:route(plan.highGround) } : null),
  );
}
export function nativeSealVertices(text: string): Vec3[] {
  const rows = text.trim().split(/\r?\n/);
  const points = rows.map(row => row.trim().split(/[ ,\t]+/).filter(Boolean).map(Number));
  if (points.length < 3 || points.length > 4 || points.some(point =>
    point.length !== 3 || point.some(n => !Number.isFinite(n) || Math.abs(n) > 2048)
  )) {
    throw new Error('Enter three or four boundary vertices as X Y Z, one per line.');
  }
  return points as Vec3[];
}
function moveMouth(points:Vec3[],before:Vec3,after:Vec3,angle:number):Vec3[] {
  const last=points.at(-1)!,relative=last.map((v,i)=>v-before[i]),c=Math.cos(angle),s=Math.sin(angle);
  const end:Vec3=[after[0]+c*relative[0]-s*relative[1],after[1]+s*relative[0]+c*relative[1],after[2]+relative[2]];
  return points.map((point,index)=>index===points.length-1?end:point);
}
/** Move each donor mouth with the same source transform, preserving authored bends. */
export function transformAssembly(plan:BspAssembly,translation:Vec3,yawDegrees:number):BspAssembly {
  const angle=(yawDegrees-plan.yawDegrees)*Math.PI/180;
  return {...plan,translation,yawDegrees,tunnelPoints:moveMouth(plan.tunnelPoints,plan.translation,translation,angle),
    ...(plan.infantryTunnel?{infantryTunnel:{...plan.infantryTunnel,points:moveMouth(plan.infantryTunnel.points,plan.translation,translation,angle)}}:{}),
    ...(plan.highGround?{highGround:{...plan.highGround,points:moveMouth(plan.highGround.points,plan.translation,translation,angle)}}:{}),...(plan.sections?.length?{sections:plan.sections.map(section=>({...section,points:moveMouth(section.points,plan.translation,translation,angle)}))}:{})};
}

export function moveDonorToLandingDistance(plan: BspAssembly, distance: number): BspAssembly {
  const base = plan.tunnelPoints[0];
  const donor = plan.tunnelPoints.at(-1);
  if (!base || !donor || !Number.isFinite(distance) || distance <= 0) return plan;
  const dx = donor[0] - base[0], dy = donor[1] - base[1];
  const current = Math.hypot(dx, dy);
  if (current <= Number.EPSILON || Math.abs(current - distance) <= 1e-6) return plan;
  const scale = (distance - current) / current;
  return transformAssembly(plan, [
    plan.translation[0] + dx * scale,
    plan.translation[1] + dy * scale,
    plan.translation[2],
  ], plan.yawDegrees);
}

/** A reviewable second route, not a claim of native or vehicle clearance. */
export function addInfantryTunnel(plan:BspAssembly,offset=plan.terrainSeam?Math.max(8,plan.tunnelWidth/2+plan.terrainSeam.shoulderWidth+2):8):BspAssembly {
  if(plan.infantryTunnel)return plan;
  const a=plan.tunnelPoints[0],b=plan.tunnelPoints.at(-1)!,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(!Number.isFinite(length)||length<8||!Number.isFinite(offset)||Math.abs(offset)<3||Math.abs(offset)>64)throw Error('Use a connection at least 8 world units long and a tunnel offset from 3 to 64 units.');
  const bend=(t:number):Vec3=>[a[0]+dx*t-dy/length*offset,a[1]+dy*t+dx/length*offset,a[2]+(b[2]-a[2])*t];
  const points:Vec3[]=[[...a],bend(.25),bend(.75),[...b]];
  if(points.flat().some(value=>!Number.isFinite(value)||Math.abs(value)>2048))throw Error('The infantry route exceeds the supported world bounds.');
  return {...plan,infantryTunnel:{points,width:2,height:1.6,shaderPath:plan.tunnelShaderPath}};
}
/** Turn the donor around its entrance without moving the authored tunnel route. */
export function rotateAssemblyAtEntrance(plan: BspAssembly, yawDegrees: number): BspAssembly {
  const mouth = plan.tunnelPoints.at(-1)!;
  const relative = mouth.map((v, i) => v - plan.translation[i]) as Vec3;
  const angle = ((yawDegrees - plan.yawDegrees) * Math.PI) / 180;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const translation: Vec3 = [
    mouth[0] - c * relative[0] + s * relative[1],
    mouth[1] - s * relative[0] - c * relative[1],
    plan.translation[2],
  ];
  return { ...plan, translation, yawDegrees, ...(plan.infantryTunnel?{infantryTunnel:{...plan.infantryTunnel,points:moveMouth(plan.infantryTunnel.points,plan.translation,translation,angle)}}:{}), ...(plan.highGround?{highGround:{...plan.highGround,points:moveMouth(plan.highGround.points,plan.translation,translation,angle)}}:{}),...(plan.sections?.length?{sections:plan.sections.map(section=>({...section,points:moveMouth(section.points,plan.translation,translation,angle)}))}:{}) };
}

/** Reviewable ramp/ridge draft. Native source-floor and compiled checks remain mandatory. */
export function addHighGroundRoute(plan:BspAssembly,offset=-12):BspAssembly {
  if(plan.highGround)return plan;
  const a=plan.tunnelPoints[0],b=plan.tunnelPoints.at(-1)!,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(!Number.isFinite(length)||length<16||!Number.isFinite(offset)||Math.abs(offset)<4||Math.abs(offset)>64)
    throw Error('Use a connection at least 16 world units long and a ridge offset from 4 to 64 units.');
  const slopeRoom=.30-Math.abs(b[2]-a[2])/length;
  if(slopeRoom<=0)throw Error('The lower route is too steep for an added ridge ramp. Choose gentler source floors first.');
  const rise=Math.min(6,length*.2*slopeRoom);
  const at=(t:number,z:number):Vec3=>[a[0]+dx*t-dy/length*offset,a[1]+dy*t+dx/length*offset,a[2]+(b[2]-a[2])*t+z];
  const points:Vec3[]=[[...a],at(.2,0),at(.4,rise),at(.6,rise),at(.8,0),[...b]];
  if(points.flat().some(n=>!Number.isFinite(n)||Math.abs(n)>2048))throw Error('The ridge exceeds the supported world bounds.');
  return {...plan,highGround:{points,width:4,height:8,shaderPath:plan.terrainSeam?.baseShaderPath??plan.tunnelShaderPath}};
}
/** Shape a supported ledge in the terrain bank, using the existing native
 * ridge, collision and material projection. Clearance still runs on Apply. */
export function addCliffPath(plan:BspAssembly,side:'left'|'right'):BspAssembly {
  if(!plan.terrainSeam||plan.separateNativeBsps||plan.highGround)
    throw Error('Choose a terrain seam without an existing ridge first.');
  const offset=plan.tunnelWidth/2+5;
  const ridge=addHighGroundRoute(plan,side==='left'?offset:-offset);
  const filled=fillTerrainToRidge(ridge);
  const seam=filled.terrainSeam!;
  const [start,,crest]=filled.highGround!.points;
  const end=plan.tunnelPoints[1];
  const rise=crest[2]-(start[2]+.4*(end[2]-start[2]));
  // Keep the shoulder beneath the new ledge. The ridge solid supplies its
  // walkable top and exposed cliff face, even on an initially flat seam.
  return {...filled,terrainSeam:{...seam,bankHeight:Math.min(seam.bankHeight,rise)}};
}

/** A level deck with graded approaches, using the existing native ridge route. */
export function addFlatLandBridge(plan:BspAssembly):BspAssembly {
  if(plan.separateNativeBsps)throw Error('Use a joined BSP draft to author a land bridge.');
  const landings=plan.highGround?.points??plan.tunnelPoints;
  const start=landings[0],end=landings.at(-1)!;
  const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy);
  if(!Number.isFinite(length)||length<16)throw Error('Pick supported bridge landings at least 16 world units apart.');

  const width=Math.max(6,plan.highGround?.width??0);
  const offset=-Math.max(12,(plan.tunnelWidth+width)/2+1);
  const at=(t:number):Vec3=>[start[0]+dx*t-dy/length*offset,start[1]+dy*t+dx/length*offset,0];
  const approach=at(.2),deckStart=at(.4),deckEnd=at(.6),departure=at(.8);
  const distance=(a:Vec3,b:Vec3)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
  const startRun=distance(approach,deckStart);
  const endRun=distance(deckEnd,departure);
  const high=Math.max(start[2],end[2]);
  const deckHeight=Math.min(high+3,start[2]+startRun*.25,end[2]+endRun*.25);
  if(!Number.isFinite(deckHeight)||deckHeight<high+.5)throw Error('Choose closer landing elevations or leave more room for the approach ramps.');
  approach[2]=start[2];
  departure[2]=end[2];
  deckStart[2]=deckEnd[2]=deckHeight;
  const points:Vec3[]=[[...start],approach,deckStart,deckEnd,departure,[...end]];
  if(points.flat().some(value=>!Number.isFinite(value)||Math.abs(value)>2048))throw Error('The land bridge exceeds the supported world bounds.');
  const bridge={...plan,highGround:{
    points,width,height:Math.max(8,plan.highGround?.height??0),
    shaderPath:plan.highGround?.shaderPath??plan.terrainSeam?.baseShaderPath??plan.tunnelShaderPath,
  }};
  const joined=bridge.terrainSeam?fillTerrainToRidge(bridge):bridge;
  return addInfantryTunnel(joined);
}

/** Size the real terrain ribbon to meet the ridge deck without changing either source BSP. */
export function fillTerrainToRidge(plan:BspAssembly):BspAssembly {
  if(!plan.terrainSeam||!plan.highGround)throw Error('Plan adjacent terrain and a high-ground route first.');
  const [start,end]=plan.tunnelPoints;
  const dx=end[0]-start[0],dy=end[1]-start[1],length=Math.hypot(dx,dy);
  if(!Number.isFinite(length)||length<4)throw Error('Choose two separated road endpoints first.');
  const ridgeReach=Math.max(...plan.highGround.points.map(([x,y])=>Math.abs(((y-start[1])*dx-(x-start[0])*dy)/length)));
  const shoulderWidth=Math.ceil((ridgeReach+plan.highGround.width/2+1-plan.tunnelWidth/2)*2)/2;
  if(!Number.isFinite(shoulderWidth)||shoulderWidth>24)throw Error('The ridge is beyond the terrain fill limit. Move it closer or connect that section separately.');
  if(shoulderWidth<=plan.terrainSeam.shoulderWidth)return plan;
  return {...plan,terrainSeam:{...plan.terrainSeam,shoulderWidth}};
}

/** One source edit; never certifies Warthog physics or sniper visibility. */
export function makeThreeRouteSeam(plan:BspAssembly):BspAssembly {
  const next=addHighGroundRoute(addInfantryTunnel(plan));
  return {...next,tunnelWidth:Math.max(6,next.tunnelWidth),tunnelHeight:Math.max(4,next.tunnelHeight)};
}
export type AssemblyRouteKey = 'primary' | 'infantry' | 'highGround' | `section:${string}`;

export function assemblyVehicleGrade(plan: BspAssembly | null): boolean {
  return !!plan && assemblyGradeLimit(plan,'primary')===0.25;
}

export function assemblyGradeLimit(plan:BspAssembly|null,route:AssemblyRouteKey){
  const size=plan&&assemblyRouteSize(plan,route);
  return route==='highGround'||(size&&(('road' in size&&size.road)||(size.width>=6&&size.height>=4)))?0.25:0.35;
}

/** Project the native tunnel_sides miter onto each segment's local X axis.
 * Opposite turns cancel. A same-side turn consumes the inside rail. */
export function passageRails(points:Vec3[],width:number){
  const legs=points.slice(1).map(([x,y],i)=>{
    const dx=x-points[i][0],dy=y-points[i][1],run=Math.hypot(dx,dy);
    return {run,x:run?dx/run:0,y:run?dy/run:0};
  });
  const turns=points.map((_,i)=>{
    const a=legs[i-1],b=legs[i];
    if(!a||!b)return 0;
    const denominator=1+a.x*b.x+a.y*b.y;
    return denominator<0.125?null:(a.x*b.y-a.y*b.x)/denominator;
  });
  return legs.map(({run},i)=>{
    const start=turns[i]??0,end=-(turns[i+1]??0);
    const inside=run-Math.abs(end-start)*width/2;
    const sharp=turns[i]===null||turns[i+1]===null;
    return {start,end,run,inside,sharp,folded:inside<=0.002};
  });
}

/** Keep each bend as close to its authored height as possible while reserving
 * enough remaining horizontal distance to reach the fixed far landing. */
export function reviewRouteGrade(points:Vec3[],limit:number,fixedEnds=false,width=0){
  if(points.length<2)return null;
  const rails=passageRails(points,width);
  const short=rails.findIndex(leg=>leg.run<0.5);
  if(short>=0)return {issue:'Segment '+(short+1)+' is too short. Move its ends at least 0.5 units apart.',points:null};
  const sharp=rails.findIndex(leg=>leg.sharp);
  if(sharp>=0)return {issue:'Bend '+(sharp+1)+' turns too sharply. Spread the turn over more points.',points:null};
  const fold=rails.findIndex(leg=>leg.folded);
  if(fold>=0)return {issue:'Segment '+(fold+1)+' folds inside the bend. Move the points apart or reduce the width.',points:null};
  const run=[0,...rails.map(leg=>leg.inside)];
  const steep=run.findIndex((d,i)=>i>0&&Math.abs(points[i][2]-points[i-1][2])>limit*d);
  if(steep<0)return null;
  const issue='Segment '+steep+(rails[steep-1].inside<rails[steep-1].run-0.001?' inside edge':'')+' exceeds the '+Math.round(limit*100)+'% '+(limit===0.25?'vehicle':'walking')+' grade.';
  const first=fixedEnds?1:0,last=points.length-1-first;
  const blocked={issue:issue+' Move the landings farther apart or extend the path.',points:null};
  if(last<=first||steep<=first||steep>last)return fixedEnds
    ?{issue:issue+' The entrance is fixed. Adjust the original connection.',points:null}:blocked;
  const remaining=new Array<number>(last+1);
  remaining[last]=0;
  for(let i=last-1;i>=first;i--)remaining[i]=remaining[i+1]+run[i+1];
  const end=points[last][2];
  // Leave headroom for native single precision at distant map coordinates.
  const required=Math.abs(end-points[first][2])/remaining[first];
  if(required>limit)return blocked;
  const grade=Math.max(required,limit-0.0005);
  const next=points.slice();
  for(let i=first+1;i<last;i++){
    const [x,y,z]=points[i],prev=next[i-1][2];
    const low=Math.max(prev-grade*run[i],end-grade*remaining[i]);
    const high=Math.min(prev+grade*run[i],end+grade*remaining[i]);
    next[i]=[x,y,Math.fround(Math.max(low,Math.min(z,high)))];
  }
  for(let i=first+1;i<=last;i++){
    if(Math.abs(next[i][2]-next[i-1][2])>limit*run[i])return blocked;
  }
  return {issue,points:next};
}

/** Lengthen a steep straight crossing while keeping level, aligned entrances.
 * Reserve room for both rail miters on each incline (native tunnel_sides). */
export function switchbackRamp(points:Vec3[],width:number,limit:number,side:-1|1):Vec3[]|null{
  if(points.length!==2||!Number.isFinite(width)||width<=0||!(limit===0.25||limit===0.35))return null;
  const [a,b]=points,dx=b[0]-a[0],dy=b[1]-a[1],distance=Math.hypot(dx,dy),rise=Math.abs(b[2]-a[2]);
  if(!Number.isFinite(distance+rise)||rise<=distance*limit)return null;
  const landing=Math.max(width/2+0.51,distance/8);
  const advance=(distance-4*landing)/2;
  if(advance<0.51)return null;
  const incline=rise/(2*(limit-0.001))+width;
  if(4*landing+2*incline>999.99)return null;
  const offset=side*Math.sqrt(incline*incline-advance*advance);
  const mid=(a[2]+b[2])/2;
  const at=(run:number,lateral:number,z:number):Vec3=>[
    Math.fround(a[0]+(dx*run-dy*lateral)/distance),
    Math.fround(a[1]+(dy*run+dx*lateral)/distance),Math.fround(z)];
  const route=[a,at(landing,0,a[2]),at(distance/2-landing,offset,mid),
    at(distance/2+landing,offset,mid),at(distance-landing,0,b[2]),b];
  if(route.some(point=>point.some(value=>!Number.isFinite(value)||Math.abs(value)>2048))||
     reviewRouteGrade(route,limit,false,width))return null;
  return route;
}

export function assemblyRouteIssuePoint(error: string): Vec3 | null {
  const xyz = String.raw`(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?![\deE]|\.\d)`;
  const step = new RegExp('Ramp between \\('+xyz+'\\) and \\('+xyz+'\\)','i').exec(error);
  const match = step ?? new RegExp('(?:\\bnear|Shared passage has no floor in this BSP at)\\s*\\(?\\s*'+xyz,'i').exec(error);
  if (!match) return null;
  const values = match.slice(1).map(Number);
  if (!values.every(value => Number.isFinite(value) && Math.abs(value) <= 2048)) return null;
  return step ? values.slice(0,3).map((v,i)=>(v+values[i+3])/2) as Vec3 : values as Vec3;
}

/** Split the nearest centerline segment, never the lateral collision sample. */
export function routeRepairBend(points:Vec3[], issue:Vec3, width:number, fixedEnds:boolean) {
  // Retain the two native switch approaches from Add bend, replacing its
  // default midpoint with the projected failure location below.
  if(fixedEnds&&points.length===2){
    const anchored=addRetainedConnectorBend(points);
    if(!anchored)return null;
    points=anchored.filter((_,i)=>i!==2);
  }
  if(points.length<2||points.length>=16||!issue.every(Number.isFinite))return null;
  let distance=Infinity, index=-1;
  let bend:Vec3|undefined;
  for(let i=1;i<points.length;i++){
    const a=points[i-1], b=points[i];
    const delta=b.map((v,k)=>v-a[k]);
    const length2=delta.reduce((sum,v)=>sum+v*v,0);
    if(!length2)continue;
    const t=Math.max(0,Math.min(1,delta.reduce((sum,v,k)=>sum+v*(issue[k]-a[k]),0)/length2));
    const projected=a.map((v,k)=>Math.fround(v+t*delta[k])) as Vec3;
    const gap=Math.hypot(...projected.map((v,k)=>v-issue[k]));
    if(gap<distance){distance=gap;index=i;bend=projected;}
  }
  if(!bend||distance>Math.max(0.5,width/2+0.01))return null;
  if(fixedEnds&&retainedConnectorAnchor(points.length+1,index))return null;
  for(const end of [points[index-1],points[index]]){
    const run=Math.hypot(end[0]-bend[0],end[1]-bend[1]);
    if(run<0.5||Math.abs(end[2]-bend[2])>0.35*run)return null;
  }
  return {index,bend,points:[...points.slice(0,index),bend,...points.slice(index)]};
}

export function closestEditableRoutePoint(points:Vec3[], issue:Vec3, fixedEnds:boolean) {
  let best=-1, distance=Infinity;
  points.forEach(([x,y,z],i)=>{
    if(fixedEnds && retainedConnectorAnchor(points.length,i))return;
    const d=Math.hypot(x-issue[0],y-issue[1],z-issue[2]);
    if(d<distance){best=i;distance=d;}
  });
  return best;
}

export function assemblyRoutePoints(plan: BspAssembly, route: AssemblyRouteKey): Vec3[] | undefined {
  if (route === 'primary') return plan.tunnelPoints;
  if (route === 'infantry') return plan.infantryTunnel?.points;
  if (route === 'highGround') return plan.highGround?.points;
  return plan.sections?.find(section => `section:${section.id}` === route)?.points;
}

export function assemblyRouteHandles(plan: BspAssembly) {
  const routes: { key: AssemblyRouteKey; label: string }[] = [
    { key: 'primary', label: plan.openRoad ? 'Land bridge' : 'Tunnel' },
    { key: 'infantry', label: 'Infantry tunnel' },
    { key: 'highGround', label: 'High-ground route' },
    ...(plan.sections ?? []).map(section => ({key: `section:${section.id}` as const, label: section.name})),
  ];
  return routes.flatMap(({key, label}) => {
    const points = assemblyRoutePoints(plan, key);
    const size = assemblyRouteSize(plan, key);
    if (!points || points.length < 2 || !size) return [];
    const segment = Math.floor((points.length - 2) / 2);
    const pivot = points[segment].map((value, axis) => (value + points[segment + 1][axis]) / 2) as Vec3;
    const point: Vec3 = [pivot[0], pivot[1], pivot[2] + size.height];
    return [{key, label, point, pivot, points, size, transform: assemblyRouteTransform(points),
      canResize: !(plan.rebuildNativeConnector && key === 'primary') && !('road' in size && size.road)}];
  });
}

// Same vertex order and centerline split as append_passage_shell. Planar
// panels can use this subdivision too, keeping neighboring caps aligned.
const passagePickFaces=new Uint16Array([
  8,0,3, 8,3,9, 8,9,2, 8,2,1,
  10,7,4, 10,11,7, 10,6,11, 10,5,6,
  0,8,10, 0,10,4, 8,1,5, 8,5,10,
  1,2,6, 1,6,5,
  2,9,11, 2,11,6, 9,3,7, 9,7,11,
  3,0,4, 3,4,7,
]);

export function passagePickSegment(rail:ReturnType<typeof passageRails>[number],rise:number,width:number,height:number){
  const half=width/2;
  const edge=(side:number,z:number):[Vec3,Vec3]=>[
    [-rail.run/2+side*rail.start,side,z-rise/2],[rail.run/2+side*rail.end,side,z+rise/2],
  ];
  const [a,b]=edge(-half,0),[c,d]=edge(half,0),[e,f]=edge(-half,height),[g,h]=edge(half,height);
  const corners=[[a,b],[c,d],[e,f],[g,h]];
  const vertices=new Float32Array([a,c,d,b,e,g,h,f,...edge(0,0),...edge(0,height)].flat());
  return {corners,vertices,faces:passagePickFaces};
}

/** Match a picked surface to a retained tunnel's body. End landings and
 * nearby parallel corridors must remain independently selectable. */
export function assemblyTunnelContainsPoint(plan: BspAssembly, point: Vec3): boolean {
  if (plan.openRoad) return false;
  const route = plan.tunnelPoints;
  const margin = 0.05,half=plan.tunnelWidth/2;
  if(!(half>0))return false;
  const rails=passageRails(route,plan.tunnelWidth);
  return route.slice(1).some((end, index) => {
    const [x, y, z] = route[index];
    const dx = end[0] - x, dy = end[1] - y;
    const run = Math.hypot(dx, dy);
    if (run < margin) return false;
    const along = ((point[0] - x) * dx + (point[1] - y) * dy) / run;
    const lateral = ((point[1] - y) * dx - (point[0] - x) * dy) / run;
    const rail=rails[index];
    if(rail.sharp||rail.folded||Math.abs(lateral)>half+margin)return false;
    const side=Math.max(-half,Math.min(half,lateral));
    const from=rail.start*side,to=run+rail.end*side;
    if(along<from+(index===0?margin:-margin)||along>to-(index===route.length-2?margin:-margin))return false;
    // Each half is split from the start center to the far corner.
    const diagonal=Math.abs(side)/half*run+rail.end*side;
    const edgeRun=run+(rail.end-rail.start)*Math.sign(side)*half;
    const t=along<=diagonal?(along-from)/edgeRun:(along-rail.end*side)/run;
    const aboveFloor=point[2]-(z+(end[2]-z)*t);
    return aboveFloor>=-margin&&aboveFloor<=plan.tunnelHeight+margin;
  });
}

/** Only redraw cuts automatically for the connection already applied to this map. */
export function isAppliedAssemblyRoute(plan: BspAssembly, applied: BspAssembly | null | undefined): boolean {
  return !!applied && applied.donorProjectId === plan.donorProjectId &&
    applied.donorSource.sha256 === plan.donorSource.sha256 &&
    (applied.baseBspIndex ?? 0) === (plan.baseBspIndex ?? 0) && applied.donorBspIndex === plan.donorBspIndex &&
    !!applied.rebuildNativeConnector === !!plan.rebuildNativeConnector;
}

/** An inherited cut may be recut in place without replacing another pending connection. */
export function canAutoRecutAssemblyRoute(plan: BspAssembly, applied: BspAssembly | null | undefined,
  inherited: readonly BspAssembly[] = []): boolean {
  if (applied) return isAppliedAssemblyRoute(plan, applied);
  if (!plan.rebuildNativeConnector || !plan.separateNativeBsps || !plan.preserveDonorBsp) return false;
  return inherited.filter(prior => prior.preserveDonorBsp &&
    (prior.baseBspIndex ?? 0) === (plan.baseBspIndex ?? 0) && prior.donorBspIndex === plan.donorBspIndex &&
    prior.donorSource.sha256 === plan.donorSource.sha256 && prior.yawDegrees === plan.yawDegrees &&
    prior.translation.every((axis, index) => axis === plan.translation[index])).length === 1;
}

export function assemblyRouteSize(plan: BspAssembly, route: AssemblyRouteKey) {
  if (route === 'primary') return { width: plan.tunnelWidth, height: plan.tunnelHeight, road: !!plan.openRoad };
  if (route === 'infantry') return plan.infantryTunnel;
  if (route === 'highGround') return plan.highGround;
  const section = plan.sections?.find(value => route === 'section:' + value.id);
  return section && { width: section.width, height: section.height, road: !!section.openRoad };
}

/** Resize the authored route; never mutate an already-cut preview mesh. */
export function resizeAssemblyRoute(plan: BspAssembly, route: AssemblyRouteKey, axis: 'width' | 'height', size: number): BspAssembly {
  const current = assemblyRouteSize(plan, route);
  if (!current || !Number.isFinite(size) || (route === 'primary' && plan.rebuildNativeConnector)) return plan;
  const road = 'road' in current && current.road;
  const nativeRoad = road && route === 'primary' && plan.separateNativeBsps;
  const min = axis === 'width' ? (road ? (nativeRoad ? 6 : 3) : 0.8) : (road ? (nativeRoad ? 4 : 3) : 1);
  const value = Math.max(min, Math.min(16, size));
  if (current[axis] === value) return plan;
  if (route === 'primary') return { ...plan, [axis === 'width' ? 'tunnelWidth' : 'tunnelHeight']: value };
  if (route === 'infantry' && plan.infantryTunnel) return { ...plan, infantryTunnel: { ...plan.infantryTunnel, [axis]: value } };
  if (route === 'highGround' && plan.highGround) return { ...plan, highGround: { ...plan.highGround, [axis]: value } };
  return { ...plan, sections: plan.sections?.map(section => route === 'section:' + section.id ? { ...section, [axis]: value } : section) };
}

/** Move an unanchored passage as one draft. Anchored routes keep their checked portals. */
export function canTranslateAssemblyRoute(plan: BspAssembly, route: AssemblyRouteKey): boolean {
  if (route === 'primary' && (plan.rebuildNativeConnector || plan.terrainSeam)) return false;
  const section = plan.sections?.find(value => route === 'section:' + value.id);
  return !section?.edges?.length && !!assemblyRoutePoints(plan, route);
}

export function translateAssemblyRoute(plan: BspAssembly, route: AssemblyRouteKey, delta: Vec3): BspAssembly {
  const points = assemblyRoutePoints(plan, route);
  if (!points || !canTranslateAssemblyRoute(plan, route) || delta.every(axis => axis === 0)) return plan;
  return editAssemblyRoutePoints(plan, route,
    points.map(point => point.map((axis, index) => axis + delta[index]) as Vec3));
}

export function assemblyRouteTransform(points: Vec3[]) {
  let length = 0;
  let yaw = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    const run = Math.hypot(dx, dy);
    if (length === 0 && run > 0) yaw = Math.atan2(dy, dx) * 180 / Math.PI;
    length += run;
  }
  return { length, yaw };
}

/** Rotate or scale a free route around the same pivot used by its move gizmo. */
export function transformAssemblyRoute(
  plan: BspAssembly, route: AssemblyRouteKey, axis: 'yaw' | 'length', value: number,
): BspAssembly {
  const points = assemblyRoutePoints(plan, route);
  if (!points || points.length < 2 || !canTranslateAssemblyRoute(plan, route) || !Number.isFinite(value)) return plan;
  const { length, yaw } = assemblyRouteTransform(points);
  if (length <= 1e-6 || (axis === 'length' && value <= 0)) return plan;
  const degrees = axis === 'yaw' ? (value - yaw) % 360 : 0;
  const scale = axis === 'length' ? value / length : 1;
  if (Math.abs(degrees) < 1e-8 && Math.abs(scale - 1) < 1e-8) return plan;
  const segment = Math.floor((points.length - 2) / 2);
  const [x, y, z] = points[segment].map((coordinate, i) => (coordinate + points[segment + 1][i]) / 2);
  const angle = degrees * Math.PI / 180;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  return editAssemblyRoutePoints(plan, route, points.map(([px, py, pz]) => [
    x + scale * ((px - x) * cosine - (py - y) * sine),
    y + scale * ((px - x) * sine + (py - y) * cosine),
    z + scale * (pz - z),
  ]));
}

export function retainedConnectorAnchor(count: number, index: number): boolean {
  return index < 2 || index >= count - 2;
}

/** Add an editable interior point without rotating either retained switch. */
export function addRetainedConnectorBend(points: Vec3[]): Vec3[] | null {
  if (points.length < 2 || points.length >= 16) return null;
  const between = (a: Vec3, b: Vec3, rate: number): Vec3 =>
    a.map((value, i) => value + (b[i] - value) * rate) as Vec3;
  const run = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (points.length === 2) {
    const [a, b] = points, length = run(a, b);
    if (length < 2) return null;
    const shoulder = Math.min(4 / length, 0.25);
    return [a, between(a,b,shoulder), between(a,b,0.5), between(a,b,1-shoulder), b];
  }
  if (points.length === 3) {
    const [a, bend, b] = points;
    if (run(a,bend) < 1 || run(bend,b) < 1) return null;
    return [a, between(a,bend,0.5), bend, between(bend,b,0.5), b];
  }
  const index = points.length - 2;
  if (run(points[index-1], points[index]) < 1) return null;
  return [...points.slice(0,index), between(points[index-1], points[index],0.5), ...points.slice(index)];
}

export function editAssemblyRoutePoints(plan: BspAssembly, route: AssemblyRouteKey, points: Vec3[]): BspAssembly {
  if (points.length < 2 || points.length > 16 || !assemblyRoutePoints(plan, route)
      || points.some(point => point.some(axis => !Number.isFinite(axis) || Math.abs(axis) > 2048))) return plan;
  if (route === 'primary') return {...plan, tunnelPoints: points};
  if (route === 'infantry' && plan.infantryTunnel) return {...plan, infantryTunnel: {...plan.infantryTunnel, points}};
  if (route === 'highGround' && plan.highGround) return {...plan, highGround: {...plan.highGround, points}};
  return {...plan, sections: plan.sections?.map(section => `section:${section.id}` === route ? {...section, points} : section)};
}

export function assemblyRoutes(plan:BspAssembly){
  return [{id:'primary',label:'Primary connection',points:plan.tunnelPoints,width:plan.tunnelWidth,height:plan.tunnelHeight},
    ...(plan.infantryTunnel?[{id:'infantry',label:'Infantry tunnel',...plan.infantryTunnel}]:[]),
    ...(plan.highGround?[{id:'highGround',label:'High-ground route',...plan.highGround}]:[]),...(plan.sections??[]).map(section=>({...section,label:section.name}))];
}

export interface CrossingStart { route: string; fromDonor: boolean; drive?: boolean }

/** A saved route identity, independent of the current route picker and of
 * other connections added or removed since the last playtest. */
export function crossingStartChoices(plan?: BspAssembly | null) {
  if (!plan || plan.separateNativeBsps) return [];
  return assemblyRouteHandles(plan).flatMap(({ key: route, label, points, size }) => {
    const name = route === 'primary' && plan.terrainSeam ? 'Terrain crossing' : label;
    return [false, true].map(fromDonor => ({
      start: { route, fromDonor },
      canDrive: size.width >= 6 && size.height >= 4 &&
        (fromDonor ? Math.hypot(points.at(-1)![0]-points.at(-2)![0], points.at(-1)![1]-points.at(-2)![1])
          : Math.hypot(points[0][0]-points[1][0], points[0][1]-points[1][1])) >= 6,
      label: name + (fromDonor ? ' · from ' + plan.donorTitle : ' · toward ' + plan.donorTitle),
    }));
  });
}

/** Keep exact native endpoints/materials while starting with an unraised strip. */
export function flattenTerrainConnector(plan:BspAssembly):BspAssembly {
 if(!plan.terrainSeam)throw Error('Plan adjacent terrain before flattening its connector.');
 return {...plan,terrainSeam:{...plan.terrainSeam,bankHeight:0}};
}
