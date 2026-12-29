import { describe, it, expect } from 'vitest';
import { assemblyGradeLimit, passagePickSegment, passageRails, switchbackRamp, reviewRouteGrade, routeRepairBend, assemblyRouteIssuePoint, closestEditableRoutePoint, crossingStartChoices, liftCoveredStarts, addInfantryTunnel, addHighGroundRoute, addCliffPath, addFlatLandBridge, makeThreeRouteSeam, flattenTerrainConnector,fillTerrainToRidge, assemblyRoutes, assemblySignature, rotateAssemblyAtEntrance, moveDonorToLandingDistance, transformAssembly, resizeAssemblyRoute, assemblyRouteHandles, assemblyTunnelContainsPoint, editAssemblyRoutePoints, isAppliedAssemblyRoute, canAutoRecutAssemblyRoute, translateAssemblyRoute, transformAssemblyRoute, assemblyRouteTransform } from './bspAssembly';
import type { BspAssembly } from './bspAssembly';
const plan: BspAssembly = {
  schemaVersion: 1,
  donorProjectId: 'fixture',
  donorTitle: 'Synthetic interior',
  donorSource: {
    originalPath: 'fixture.map',
    preservedPath: 'fixture.map',
    sha256: '0'.repeat(64),
    cacheVersion: 13,
    engine: 'synthetic',
    scenarioPath: 'fixture',
  },
  donorTagsDirectory: 'fixture-tags',
  donorBspIndex: 0,
  translation: [20, 0, 0],
  yawDegrees: 0,
  tunnelPoints: [
    [0, 0, 0],
    [10, 0, 0],
    [25, 0, 0],
  ],
  tunnelWidth: 2,
  tunnelHeight: 1.6,
  tunnelShaderPath: 'fixture/stone',
};
describe('Repair a route after clearance review',()=>{
  it('matches native joined corners and checks the shorter rail when a passage widens',()=>{
    const route:BspAssembly['tunnelPoints']=[[0,0,0],[8,0,1.8],[8,8,2]];
    const [a,b]=passageRails(route,4);
    expect([a.end,b.start,a.inside,b.inside]).toEqual([-1,1,6,6]);
    expect([8+2*a.end,2]).toEqual([8-2,2*b.start]);
    expect(reviewRouteGrade(route,.25,false,1)).toBeNull();
    const repair=reviewRouteGrade(route,.25,false,4)!;
    expect(repair.issue).toContain('inside edge');
    expect(repair.points![1][2]).toBeLessThan(1.5);
    expect(reviewRouteGrade(repair.points!,.25,false,4)).toBeNull();
    expect(reviewRouteGrade(route,.25,false,16)?.issue).toContain('folds');
  });
  it('picks the outer wedge and follows the native floor diagonal in a rising turn',()=>{
    const turn:BspAssembly={...plan,openRoad:false,tunnelWidth:4,tunnelHeight:3,tunnelPoints:[[0,0,0],[8,0,2],[8,8,2]]};
    expect(assemblyTunnelContainsPoint(turn,[9.5,-1.8,2])).toBe(true);
    expect(assemblyTunnelContainsPoint(turn,[9.5,-1.8,1.7])).toBe(false);
    expect(assemblyTunnelContainsPoint(turn,[3,0,1])).toBe(true);
    expect(assemblyTunnelContainsPoint(turn,[3,0,.75])).toBe(true);
    expect(assemblyTunnelContainsPoint(turn,[3,0,.65])).toBe(false);
    const {vertices,faces}=passagePickSegment(passageRails(turn.tunnelPoints,4)[0],2,4,3);
    for(let i=0;i<24;i+=3){
      const center=[0,1,2].map(axis=>[4,0,1][axis]+
        (vertices[faces[i]*3+axis]+vertices[faces[i+1]*3+axis]+vertices[faces[i+2]*3+axis])/3) as [number,number,number];
      expect(assemblyTunnelContainsPoint(turn,center)).toBe(true);
      center[2]+=i<12?-.1:.1;
      expect(assemblyTunnelContainsPoint(turn,center)).toBe(false);
    }
    expect(assemblyTunnelContainsPoint(turn,[10.2,-1.8,2])).toBe(false);
  });
  it('accepts opposing offsets, rejects reversals and reports collapsed inside rails',()=>{
    const turn:BspAssembly['tunnelPoints']=[[0,0,0],[8,0,0],[8,3,0],[16,3,0]];
    expect(passageRails(turn,4)[1].inside).toBe(3);
    expect(reviewRouteGrade(turn,.35,false,4)).toBeNull();
    expect(reviewRouteGrade([...turn.slice(0,3),[0,3,0]],.35,false,4)?.issue).toContain('Segment 2 folds');
    expect(reviewRouteGrade([[0,0,0],[5,0,0],[0,0,0]],.35,false,1)?.issue).toContain('too sharply');
  });
  it('extends steep crossings to either side with level aligned landings and a flat turning deck',()=>{
    for(const limit of [.25,.35])for(const side of [-1,1] as const){
      const ends:BspAssembly['tunnelPoints']=[[10,-20,12],[10,4,0]];
      const route=switchbackRamp(ends,6,limit,side)!;
      expect(route).toHaveLength(6);
      expect(route[0]).toEqual(ends[0]);expect(route[5]).toEqual(ends[1]);
      expect(route[1][0]).toBe(10);expect(route[4][0]).toBe(10);
      expect(route.map(p=>p[2])).toEqual([12,12,6,6,0,0]);
      expect(Math.sign(10-route[2][0])).toBe(side);
      expect(reviewRouteGrade(route,limit)).toBeNull();
      const edited=editAssemblyRoutePoints(plan,'primary',route);
      expect(JSON.parse(JSON.stringify(edited)).tunnelPoints).toEqual(route);
      expect(edited.tunnelShaderPath).toBe(plan.tunnelShaderPath);
    }
  });
  it('leaves existing bends and legal slopes alone and refuses narrow or out-of-bounds turns',()=>{
    expect(switchbackRamp([[0,0,0],[20,0,5]],6,.25,1)).toBeNull();
    expect(switchbackRamp([[0,0,0],[10,0,5],[20,0,10]],6,.25,1)).toBeNull();
    expect(switchbackRamp([[0,0,0],[10,0,8]],6,.25,1)).toBeNull();
    expect(switchbackRamp([[0,2047,0],[20,2047,10]],6,.25,1)).toBeNull();
    expect(switchbackRamp([[0,2047,0],[20,2047,10]],6,.25,-1)).not.toBeNull();
    expect(switchbackRamp([[0,0,0],[20,0,300]],6,.25,1)).toBeNull();
  });
  it('fits vehicle grades along a turning route without moving the two switch entrances',()=>{
    const points:BspAssembly['tunnelPoints']=[[0,0,0],[3,0,0],[7,0,3],[7,7,-1],[8,7,2],[12,7,2]];
    const fixed=reviewRouteGrade(points,0.25,true)!.points!;
    expect(fixed.map(p=>p.slice(0,2))).toEqual(points.map(p=>p.slice(0,2)));
    expect(fixed.slice(0,2)).toEqual(points.slice(0,2));
    expect(fixed.slice(-2)).toEqual(points.slice(-2));
    expect(reviewRouteGrade(fixed,0.25,true)).toBeNull();
    expect(points[2][2]).toBe(3);
    expect(reviewRouteGrade([[0,0,0],[4,0,3],[8,0,2]],.25)?.points).toEqual([[0,0,0],[4,0,1],[8,0,2]]);
    expect(assemblyGradeLimit(plan,'primary')).toBe(.35);
    expect(assemblyGradeLimit({...plan,openRoad:true},'primary')).toBe(.25);
    expect(assemblyGradeLimit({...plan,tunnelWidth:6,tunnelHeight:4},'primary')).toBe(.25);
  });
  it('reports short or impossible ramps without suggesting unsafe edits',()=>{
    expect(reviewRouteGrade([[0,0,0],[.4,0,0]],.35)?.issue).toContain('too short');
    expect(reviewRouteGrade([[0,0,0],[5,0,1.5]],.25)?.points).toBeNull();
    expect(reviewRouteGrade([[0,0,0],[5,0,1.5]],.35)).toBeNull();
    expect(reviewRouteGrade([[0,0,0],[1,0,1],[5,0,1],[6,0,1]],.25,true)?.issue).toContain('fixed');
  });
  it('frames floor gaps, ridge failures and the midpoint of a step in either direction',()=>{
    const point=assemblyRouteIssuePoint;
    expect(point('Shared passage has no floor in this BSP at -2.000, 3.000, 1.250')).toEqual([-2,3,1.25]);
    expect(point('The canyon-top floor is 4.00 units below its authored route near 1.00, 2.00, 5.00; align')).toEqual([1,2,5]);
    expect(point('Ramp between (9, 0, 0) and (11, 0, 1).')).toEqual([10,0,.5]);
    expect(point('Ramp between (11, 0, 1) and (9, 0, 0).')).toEqual([10,0,.5]);
    expect(point('Ramp between (-3000, 0, 0) and (3000, 0, 0).')).toBeNull();
    expect(point('near 2, 1, 1e9')).toBeNull();
    expect(point('near 2, 1')).toBeNull();
  });
  it('splits the failed segment at floor height and leaves both landings intact',()=>{
    const repair=routeRepairBend(plan.tunnelPoints,[4,0.8,0],2,false)!;
    expect(repair.index).toBe(1);
    expect(repair.points).toEqual([[0,0,0],[4,0,0],[10,0,0],[25,0,0]]);
    expect(plan.tunnelPoints).toHaveLength(3);
    expect(routeRepairBend([[0,0,0],[10,0,2]],[5,0,1],2,false)?.bend).toEqual([5,0,1]);
    expect(routeRepairBend(plan.tunnelPoints,[9.8,0,0],2,false)).toBeNull();
    expect(routeRepairBend(plan.tunnelPoints,[4,5,0],2,false)).toBeNull();
    expect(routeRepairBend(plan.tunnelPoints,[4,0,0],2,true)).toBeNull();
    const straight:BspAssembly['tunnelPoints']=[[0,0,0],[32,0,4]];
    expect(routeRepairBend(straight,[8,0,1],2,true)?.points)
      .toEqual([[0,0,0],[4,0,.5],[8,0,1],[28,0,3.5],[32,0,4]]);
    expect(routeRepairBend(straight,[2,0,.25],2,true)).toBeNull();
    expect(routeRepairBend(straight,[30,0,3.75],2,true)).toBeNull();
    expect(straight).toHaveLength(2);
    expect(routeRepairBend([...plan.tunnelPoints,[40,0,0]],[15,0,0],2,true)?.index).toBe(2);
    expect(routeRepairBend(Array.from({length:16},(_,i)=>[i*2,0,0]),[5,0,0],2,false)).toBeNull();
  });
  it('selects a nearby point without exposing locked switch anchors',()=>{
    expect(closestEditableRoutePoint(plan.tunnelPoints,[9,0,0],false)).toBe(1);
    expect(closestEditableRoutePoint(plan.tunnelPoints,[9,0,0],true)).toBe(-1);
    expect(closestEditableRoutePoint([[0,0,0],[1,0,0],[4,0,0],[5,0,0],[6,0,0]],[1,0,0],true)).toBe(2);
  });
});
describe('Crossing playtest starts', () => {
  it('offers parking only at an end with enough straight road and room for the driver', () => {
    const road = { ...plan, tunnelWidth:6, tunnelHeight:4, tunnelPoints:[[0,0,0],[3,0,0],[3,6,0]] as BspAssembly['tunnelPoints'] };
    expect(crossingStartChoices(road).map(c=>c.canDrive)).toEqual([false,true]);
    expect(crossingStartChoices({...road,tunnelWidth:5.9}).some(c=>c.canDrive)).toBe(false);
    expect(crossingStartChoices({...road,tunnelHeight:3.9}).some(c=>c.canDrive)).toBe(false);
  });
  it('offers both directions of each merged route and keeps stable keys across edits', () => {
    const three = makeThreeRouteSeam(plan);
    const section = { id: 'primary', name: 'Garden', ...three.infantryTunnel!, edges: [] } as unknown as NonNullable<BspAssembly['sections']>[number];
    const choices = crossingStartChoices({ ...three, sections: [section] });
    expect(choices.map(c => c.start)).toEqual(['primary','infantry','highGround','section:primary']
      .flatMap(route => [{ route, fromDonor: false }, { route, fromDonor: true }]));
    expect(crossingStartChoices({ ...plan, sections: [section] }).slice(-2)).toEqual(choices.slice(-2));
    expect(choices.at(-1)?.label).toContain('Garden');
    expect(crossingStartChoices({ ...plan, separateNativeBsps:true })).toEqual([]);
    expect(crossingStartChoices(null)).toEqual([]);
  });
});

describe('BSP assembly transforms', () => {
  it('treats old omitted scenery options and reordered IPC keys as the same plan', () => {
    const reordered = Object.fromEntries(
      Object.entries({ ...plan, includeDonorScenery: false }).reverse(),
    ) as unknown as BspAssembly;
    expect(assemblySignature(reordered)).toBe(assemblySignature(plan));
  });
  it('changes semantic identity for scenery and donor transforms', () => {
    expect(assemblySignature({ ...plan, includeDonorScenery: true })).not.toBe(assemblySignature(plan));
    expect(assemblySignature(transformAssembly(plan, [30, 0, 0], 0))).not.toBe(assemblySignature(plan));
  });
  it('resizes one tunnel without changing the donor or another route', () => {
    const original = addInfantryTunnel(plan);
    const resized = resizeAssemblyRoute(original, 'infantry', 'width', 3);
    expect(resized.infantryTunnel).toMatchObject({ width: 3, points: original.infantryTunnel!.points });
    expect(resized.tunnelWidth).toBe(original.tunnelWidth);
    expect(resized.donorSource).toBe(original.donorSource);
    expect(resizeAssemblyRoute(plan, 'primary', 'height', Number.NaN)).toBe(plan);
  });
  it('moves a complete free passage and leaves other routes and pinned lips in place', () => {
    const original = addInfantryTunnel(plan);
    const moved = translateAssemblyRoute(original, 'primary', [0, 2, 1]);
    expect(moved.tunnelPoints).toEqual([[0, 2, 1], [10, 2, 1], [25, 2, 1]]);
    expect(moved.infantryTunnel).toBe(original.infantryTunnel);
    expect(moved.translation).toBe(original.translation);
    const pinned = { ...original, rebuildNativeConnector: true };
    expect(translateAssemblyRoute(pinned, 'primary', [0, 2, 1])).toBe(pinned);
    expect(translateAssemblyRoute(original, 'primary', [3000, 0, 0])).toBe(original);
  });
  it('rotates and scales a free passage about its move pivot without moving the donor', () => {
    const sloped = { ...plan, tunnelPoints: [[0, 0, 0], [10, 0, 2]] as typeof plan.tunnelPoints };
    const rotated = transformAssemblyRoute(sloped, 'primary', 'yaw', 90);
    const longer = transformAssemblyRoute(rotated, 'primary', 'length', 20);
    expect(assemblyRouteTransform(longer.tunnelPoints)).toEqual({ length: 20, yaw: 90 });
    expect(longer.tunnelPoints).toEqual([[5, -10, -1], [5, 10, 3]]);
    expect(longer.translation).toBe(sloped.translation);
    expect(longer.donorSource).toBe(sloped.donorSource);
    expect(sloped.tunnelPoints).toEqual([[0, 0, 0], [10, 0, 2]]);
    expect(transformAssemblyRoute(longer, 'primary', 'length', 5000)).toBe(longer);
    expect(transformAssemblyRoute(longer, 'primary', 'yaw', NaN)).toBe(longer);
    const retained = { ...sloped, rebuildNativeConnector: true };
    expect(transformAssemblyRoute(retained, 'primary', 'yaw', 90)).toBe(retained);
  });
  it('closes the gap along the primary landing axis and moves all donor entrances', () => {
    const original=addInfantryTunnel(plan), moved=moveDonorToLandingDistance(original,18);
    expect(moved.translation).toEqual([13,0,0]);
    expect(moved.tunnelPoints).toEqual([[0,0,0],[10,0,0],[18,0,0]]);
    expect(moved.infantryTunnel?.points.at(-1)).toEqual([18,0,0]);
    expect(original.tunnelPoints.at(-1)).toEqual([25,0,0]);
  });
  it('moves the donor mouth while preserving the destination and authored bends', () => {
    const moved = transformAssembly(plan, [30, 10, 2], 90);
    expect(moved.tunnelPoints[0]).toEqual([0, 0, 0]);
    expect(moved.tunnelPoints[1]).toEqual([10, 0, 0]);
    expect(moved.tunnelPoints[2][0]).toBeCloseTo(30);
    expect(moved.tunnelPoints[2][1]).toBeCloseTo(15);
    expect(moved.tunnelPoints[2][2]).toBe(2);
    expect(plan.tunnelPoints[2]).toEqual([25, 0, 0]);
  });
  it('successive adjustments keep the same local mouth instead of accumulating drift', () => {
    let moved = plan;
    for (let i = 0; i < 4; i++) moved = transformAssembly(moved, plan.translation, moved.yawDegrees + 90);
    expect(moved.tunnelPoints.at(-1)![0]).toBeCloseTo(25, 10);
    expect(moved.tunnelPoints.at(-1)![1]).toBeCloseTo(0, 10);
  });
  it('rotates the donor around its entrance while preserving every tunnel point', () => {
    const rotated = rotateAssemblyAtEntrance(plan, 90);
    expect(rotated.translation[0]).toBeCloseTo(25);
    expect(rotated.translation[1]).toBeCloseTo(-5);
    expect(rotated.translation[2]).toBe(0);
    expect(rotated.tunnelPoints).toEqual(plan.tunnelPoints);
    const mouth = transformAssembly(rotated, rotated.translation, 0).tunnelPoints.at(-1)!;
    expect(mouth[0]).toBeCloseTo(30);
    expect(mouth[1]).toBeCloseTo(-5);
    const restored = rotateAssemblyAtEntrance(rotated, 0);
    restored.translation.forEach((v, i) => expect(v).toBeCloseTo(plan.translation[i], 10));
  });
});


describe('separate road and infantry route authoring',()=>{
  it('leaves the existing native source and primary route untouched while creating a reviewable separate tunnel',()=>{
    const before=JSON.stringify(plan),next=addInfantryTunnel(plan);expect(JSON.stringify(plan)).toBe(before);expect(next.tunnelPoints).toBe(plan.tunnelPoints);expect(next.infantryTunnel?.points).toEqual([[0,0,0],[6.25,8,0],[18.75,8,0],[25,0,0]]);expect(next.infantryTunnel?.shaderPath).toBe(plan.tunnelShaderPath);expect(addInfantryTunnel(next)).toBe(next);
    expect(assemblySignature({...plan,openRoad:false,infantryTunnel:undefined})).toBe(assemblySignature(plan));expect(assemblySignature(next)).not.toBe(assemblySignature(plan));
  });
  it('moves both donor mouths and restores their exact local relationship over multiple rotations',()=>{
    const initial=addInfantryTunnel(plan),moved=transformAssembly(initial,[30,10,2],90);
    expect(moved.infantryTunnel!.points.at(-1)).toEqual(moved.tunnelPoints.at(-1));expect(moved.infantryTunnel!.points[1]).toBe(initial.infantryTunnel!.points[1]);
    let rotated=initial;for(let i=0;i<4;i++)rotated=transformAssembly(rotated,initial.translation,rotated.yawDegrees+90);
    rotated.infantryTunnel!.points.at(-1)!.forEach((v,i)=>expect(v).toBeCloseTo(initial.infantryTunnel!.points.at(-1)![i],10));
  });
  it('rotates a separate donor-side infantry entrance with the donor while keeping the primary pivot fixed',()=>{
    const initial=addInfantryTunnel(plan);initial.infantryTunnel!.points[3]=[25,3,0];const next=rotateAssemblyAtEntrance(initial,90);
    expect(next.tunnelPoints).toBe(initial.tunnelPoints);expect(next.infantryTunnel!.points.at(-1)![0]).toBeCloseTo(22);expect(next.infantryTunnel!.points.at(-1)![1]).toBeCloseTo(0);expect(initial.infantryTunnel!.points.at(-1)).toEqual([25,3,0]);
  });
  it('refuses unsupported offsets and too-short connections before creating an unusable route',()=>{
    expect(()=>addInfantryTunnel(plan,Infinity)).toThrow(/offset/);expect(()=>addInfantryTunnel(plan,2)).toThrow(/offset/);expect(()=>addInfantryTunnel({...plan,tunnelPoints:[[0,0,0],[1,0,0]]})).toThrow(/8 world units/);
  });
});

it('preserves terrain-sidecar identity through transforms without altering the original plan',()=>{
 const terrain={...plan,terrainSeam:{shoulderWidth:8,bankHeight:4,baseShaderPath:'owned/grass',donorShaderPath:'owned/snow'}};
 expect(assemblySignature({...plan,terrainSeam:undefined})).toBe(assemblySignature(plan));
 const moved=transformAssembly(terrain,[22,1,0],0);expect(moved.terrainSeam).toEqual(terrain.terrainSeam);
 expect(assemblySignature(terrain)).not.toBe(assemblySignature({...terrain,terrainSeam:{...terrain.terrainSeam,bankHeight:5}}));
 expect(plan).not.toHaveProperty('terrainSeam');
});

describe('three-route canyon seam authoring',()=>{
  it('keeps source identities and the primary points intact while drafting three independent routes',()=>{
    const before=JSON.stringify(plan),next=makeThreeRouteSeam(plan);
    expect(JSON.stringify(plan)).toBe(before);expect(next.donorSource).toBe(plan.donorSource);expect(next.tunnelPoints).toBe(plan.tunnelPoints);
    expect([next.tunnelWidth,next.tunnelHeight]).toEqual([6,4]);
    expect(assemblyRoutes(next).map(route=>route.id)).toEqual(['primary','infantry','highGround']);
    expect(next.highGround!.points).toHaveLength(6);expect(next.highGround!.points[2][2]).toBeGreaterThan(plan.tunnelPoints[0][2]);
    expect(next.highGround!.points[2][1]).toBeLessThan(0);expect(next.infantryTunnel!.points[1][1]).toBeGreaterThan(0);
    expect(assemblySignature(makeThreeRouteSeam(next))).toBe(assemblySignature(next));
    expect(assemblySignature({...plan,highGround:undefined})).toBe(assemblySignature(plan));
  });
  it('retains custom ridge floors through donor transforms and entrance-pivot round trips',()=>{
    const next=makeThreeRouteSeam(plan),source=JSON.stringify(next);next.highGround!.points[next.highGround!.points.length-1]=[25,-3,2];
    const before=JSON.stringify(next),moved=transformAssembly(next,[30,10,2],90);
    expect(JSON.stringify(next)).toBe(before);expect(moved.highGround!.points[1]).toBe(next.highGround!.points[1]);
    const pivot=rotateAssemblyAtEntrance(next,90),restored=rotateAssemblyAtEntrance(pivot,0);
    restored.highGround!.points.at(-1)!.forEach((v,i)=>expect(v).toBeCloseTo(next.highGround!.points.at(-1)![i],10));
    expect(assemblySignature(next)).not.toBe(assemblySignature(plan));expect(source).not.toBe(before);
  });
  it('refuses unsupported length, grade, offset and world bounds before altering a draft',()=>{
    expect(()=>addHighGroundRoute({...plan,tunnelPoints:[[0,0,0],[8,0,0]]})).toThrow(/16 world units/);
    expect(()=>addHighGroundRoute({...plan,tunnelPoints:[[0,0,0],[25,0,10]]})).toThrow(/steep/);
    expect(()=>addHighGroundRoute(plan,Infinity)).toThrow(/offset/);
    expect(()=>addHighGroundRoute({...plan,tunnelPoints:[[2040,0,0],[2065,0,0]]})).toThrow(/world bounds/);
    const next=addHighGroundRoute(plan);expect(addHighGroundRoute(next)).toBe(next);
    expect(assemblyRoutes(next).map(route=>route.label)).toEqual(['Primary connection','High-ground route']);
  });
});

it('starts a flat native connector without losing source edges, materials or other routes',()=>{
 const source={...plan,terrainSeam:{shoulderWidth:8,bankHeight:4,baseShaderPath:'fixture/grass',donorShaderPath:'fixture/snow'}};
 const before=structuredClone(source),flat=flattenTerrainConnector(source);
 expect(flat.terrainSeam).toEqual({...source.terrainSeam,bankHeight:0});
 expect(flat.tunnelPoints).toEqual(source.tunnelPoints);expect(flat.donorSource).toEqual(source.donorSource);
 expect(source).toEqual(before);expect(()=>flattenTerrainConnector(plan)).toThrow(/Plan adjacent terrain/);
});

it('places a natural seam cave outside the vehicle shoulders and uses native ground on its ridge',()=>{
 const source={...plan,tunnelPoints:[[0,0,0],[100,0,0]] as [number,number,number][],tunnelWidth:6,terrainSeam:{shoulderWidth:8,bankHeight:0,baseShaderPath:'fixture/grass',donorShaderPath:'fixture/snow'}};
 const next=makeThreeRouteSeam(source);expect(next.infantryTunnel!.points[1][1]).toBe(13);
 expect(next.highGround!.shaderPath).toBe('fixture/grass');expect(source).not.toHaveProperty('infantryTunnel');
});


it('matches native f32 passage-size readback while retaining f64 coordinate edits',()=>{
 const next=makeThreeRouteSeam(plan),native={...next,tunnelHeight:Math.fround(next.tunnelHeight),infantryTunnel:{...next.infantryTunnel!,height:Math.fround(next.infantryTunnel!.height)}};
 expect(assemblySignature(native)).toBe(assemblySignature(next));
 expect(assemblySignature({...next,translation:[20+1e-10,0,0]})).not.toBe(assemblySignature(next));
 expect(assemblySignature({...next,tunnelWidth:2.01})).not.toBe(assemblySignature(next));
});

it('sectioned seams retain edge identities, native dimensions and independent donor mouths through transforms',()=>{
 const edge={sourceSha256:'a'.repeat(64),bspIndex:0,vertices:[[0,0,0],[0,4,0]] as [[number,number,number],[number,number,number]],point:[0,2,0] as [number,number,number]};
 const section={id:'first',name:'Existing doorway',points:[[0,0,0],[25,3,0]] as [number,number,number][],width:4,height:1.6,shaderPath:'fixture/stone',archSegments:6,edges:[edge,edge] as [typeof edge,typeof edge]};
 const p={...plan,sections:[section]},moved=transformAssembly(p,[30,10,2],90);
 expect(moved.sections![0].points[0]).toEqual(section.points[0]);expect(moved.sections![0].points.at(-1)).toEqual([27,15,2]);expect(moved.sections![0].edges).toBe(section.edges);
 expect(assemblyRoutes(p).at(-1)!.label).toBe('Existing doorway');expect(assemblySignature({...plan,sections:[]})).toBe(assemblySignature(plan));
 expect(assemblySignature({...p,sections:[{...section,height:Math.fround(1.6)}]})).toBe(assemblySignature(p));
});

it('widens the native terrain ribbon to the complete ridge deck and keeps the original plan',()=>{
  const road={...plan,tunnelWidth:6,terrainSeam:{shoulderWidth:8,bankHeight:4,baseShaderPath:'owned/grass',donorShaderPath:'owned/snow'}};
  const draft=addHighGroundRoute(road);
  const widened=fillTerrainToRidge(draft);
  expect(widened.terrainSeam?.shoulderWidth).toBe(12);
  expect(widened.highGround).toBe(draft.highGround);
  expect(draft.terrainSeam?.shoulderWidth).toBe(8);
  expect(fillTerrainToRidge(widened)).toBe(widened);
  expect(()=>fillTerrainToRidge(addHighGroundRoute(road,-40))).toThrow(/fill limit/);
});

it('drafts a six-unit flat bridge above both landings with graded ramps and a separate cave',()=>{
  const road:BspAssembly={...plan,openRoad:true,tunnelPoints:[[0,0,0],[40,0,1]],tunnelWidth:6,tunnelHeight:4,
    terrainSeam:{shoulderWidth:8,bankHeight:0,baseShaderPath:'owned/grass',donorShaderPath:'owned/snow'}};
  const bridge=addFlatLandBridge(road);
  const route=bridge.highGround!;
  expect(route.width).toBe(6);
  expect(route.points[0]).toEqual(road.tunnelPoints[0]);
  expect(route.points.at(-1)).toEqual(road.tunnelPoints.at(-1));
  expect(route.points[2][2]).toBe(route.points[3][2]);
  expect(route.points[2][2]).toBeGreaterThan(1);
  for(let i=1;i<route.points.length;i++){
    const a=route.points[i-1],b=route.points[i];
    expect(Math.abs(b[2]-a[2])/Math.hypot(b[0]-a[0],b[1]-a[1])).toBeLessThanOrEqual(.25);
  }
  expect(bridge.infantryTunnel!.points[1][1]).toBeGreaterThan(0);
  expect(route.points[2][1]).toBeLessThan(0);
  expect(bridge.tunnelPoints).toBe(road.tunnelPoints);
  expect(bridge.terrainSeam?.shoulderWidth).toBe(13);
  expect(road).not.toHaveProperty('highGround');
});

it('keeps a chosen ridge landing and existing cave and refuses impossible bridge elevations',()=>{
  const existing=makeThreeRouteSeam({...plan,tunnelPoints:[[0,0,0],[40,0,0]]});
  const selected:[number,number,number]=[40,-2,1];
  existing.highGround!.points[5]=selected;
  const bridge=addFlatLandBridge(existing);
  expect(bridge.highGround!.points.at(-1)).toEqual(selected);
  expect(bridge.infantryTunnel).toBe(existing.infantryTunnel);
  expect(()=>addFlatLandBridge({...plan,separateNativeBsps:true})).toThrow(/joined BSP/);
  expect(()=>addFlatLandBridge({...plan,tunnelPoints:[[0,0,0],[20,0,3]]})).toThrow(/landing elevations/);
});


it('exposes each passage at its own viewport handle and protects retained openings', () => {
  const draft = makeThreeRouteSeam(plan);
  const handles = assemblyRouteHandles(draft);
  expect(handles.map(handle => handle.key)).toEqual(['primary','infantry','highGround']);
  expect(handles[1].point).not.toEqual(handles[0].point);
  expect(handles[1].size).toMatchObject({width:draft.infantryTunnel!.width,height:draft.infantryTunnel!.height});
  const moved = editAssemblyRoutePoints(draft,'infantry',[[0,1,0],[20,1,0]]);
  expect(isAppliedAssemblyRoute(moved,draft)).toBe(true);
  expect(isAppliedAssemblyRoute({...moved,donorBspIndex:2},draft)).toBe(false);
  expect(isAppliedAssemblyRoute({...moved,donorSource:{...moved.donorSource,sha256:'d'.repeat(64)}},draft)).toBe(false);
  expect(isAppliedAssemblyRoute({...moved,rebuildNativeConnector:true},draft)).toBe(false);
  expect(assemblyRouteHandles({...draft,rebuildNativeConnector:true})[0].canResize).toBe(false);
});

it('only recuts an unambiguous inherited crossing and preserves another pending connection', () => {
  const prior = {...plan, separateNativeBsps:true, preserveDonorBsp:true};
  const draft = {...prior, rebuildNativeConnector:true};
  expect(canAutoRecutAssemblyRoute(draft, null, [prior])).toBe(true);
  expect(canAutoRecutAssemblyRoute(draft, null, [prior, prior])).toBe(false);
  expect(canAutoRecutAssemblyRoute(draft, null, [{...prior, yawDegrees:prior.yawDegrees + 90}])).toBe(false);
  expect(canAutoRecutAssemblyRoute(draft, null, [{...prior, translation:[99,0,0]}])).toBe(false);
  expect(canAutoRecutAssemblyRoute(draft, plan, [prior])).toBe(false);
});

it('picks the whole tunnel along its slope without picking its landings or adjacent BSP', () => {
  const raised = {...plan, tunnelPoints: [[0,0,0],[20,0,10]] as typeof plan.tunnelPoints,
    tunnelWidth: 4, tunnelHeight: 3};
  expect(assemblyTunnelContainsPoint(raised, [10,1.9,6])).toBe(true);
  expect(assemblyTunnelContainsPoint(raised, [10,2.2,6])).toBe(false);
  expect(assemblyTunnelContainsPoint(raised, [10,0,8.5])).toBe(false);
  expect(assemblyTunnelContainsPoint(raised, [0,0,1])).toBe(false);
  expect(assemblyTunnelContainsPoint({...raised, openRoad: true}, [10,1.9,6])).toBe(false);
});

it('fits ramped cliff paths to either bank with the source material and leaves a separate tunnel intact',()=>{
 const road={...plan,openRoad:true,tunnelPoints:[[0,0,0],[0,40,2]] as [number,number,number][],tunnelWidth:6,
  terrainSeam:{shoulderWidth:4,bankHeight:5,baseShaderPath:'owned/rock',donorShaderPath:'owned/grass'}};
 const source=addInfantryTunnel(road,16);
 for(const side of ['left','right'] as const){
  const result=addCliffPath(source,side);
  const path=result.highGround!;
  expect(path.shaderPath).toBe('owned/rock');
  expect(path.points[2][0]).toBe(side==='left'?-8:8);
  expect(path.points[2][2]).toBeGreaterThan(2);
  expect(result.terrainSeam!.shoulderWidth).toBeGreaterThanOrEqual(8);
  expect(result.infantryTunnel).toBe(source.infantryTunnel);
  expect(path.points[0]).toEqual(road.tunnelPoints[0]);
  expect(path.points.at(-1)).toEqual(road.tunnelPoints[1]);
  for(let i=1;i<path.points.length;i++){
   const [x,y,z]=path.points[i],p=path.points[i-1];
   expect(Math.abs(z-p[2])/Math.hypot(x-p[0],y-p[1])).toBeLessThanOrEqual(.300001);
  }
  expect(()=>addCliffPath(result,side)).toThrow(/existing ridge/);
 }
 expect(source.highGround).toBeUndefined();
 expect(()=>addCliffPath({...source,tunnelPoints:[[0,0,0],[20,0,7]]},'left')).toThrow(/too steep/);
});

describe('Repair a start buried by the landing', () => {
  const issue = { index: 29, imported: false, position: [37.485168457, 37.39598465, -21.36673737] as [number,number,number], floorHeight: -21.24807259 };
  const spawn = {id:'spawn-29', kind:'Player spawn', tagId:null, sourceOffset:100, rotationOffset:112,
    position:[37.48517,37.395985,-21.366737], rotation:[1,0,0], visible:true};
  const source = {bspAssembly:{...plan,terrainSeam:{}},scene:[{...spawn,id:'spawn-28'},spawn]} as unknown as import('./types').Project;
  it('raises the matched native start in a single project edit and keeps the old scene for Undo', () => {
    const moved=liftCoveredStarts(source,[issue])!;
    expect(moved.scene[1]).toEqual({...spawn,position:[37.48517,37.395985,-21.22]});
    expect(moved.scene[0]).toBe(source.scene[0]);
    expect(moved.bspAssembly).toBe(source.bspAssembly);
    expect(source.scene[1].position[2]).toBe(-21.366737);
    expect(liftCoveredStarts(moved,[issue])).toBeNull();
  });
  it('refuses imported, stale, duplicate and unsupported starts without a partial edit', () => {
    for(const change of [{imported:true},{index:30},{floorHeight:NaN},{floorHeight:-19},{floorHeight:-22}]){
      expect(liftCoveredStarts(source,[{...issue,...change}])).toBeNull();
    }
    expect(liftCoveredStarts(source,[issue,issue])).toBeNull();
    expect(liftCoveredStarts(source,[issue,{...issue,index:28,imported:true}])).toBeNull();
    expect(liftCoveredStarts({...source,bspAssembly:plan},[issue])).toBeNull();
    expect(liftCoveredStarts({...source,scene:[{...source.scene[1],sourceOffset:null}]},[issue])).toBeNull();
  });
});
