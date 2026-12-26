/** Source heightfield sculpting: pure, deterministic, undoable in project history.
 *  Rebuild of render/collision geometry is performed by Rust QuickForge.
 *  No direct writes into compiled Halo BSPs.
 */
import type { ForgeBrush } from './forge';
import { exactTerrainJoins, matchedTerrainSides, terrainEdgeIndex, type TerrainSide, type TerrainJoin } from './terrainJoinAnalysis.ts';
export type SculptMode = 'raise' | 'lower' | 'flatten' | 'smooth';
/** Convert a brush-local surface hit to the same heightfield cell for mouse and controller. */
export function terrainGridAt(brush:ForgeBrush,local:{x:number;y:number}):[number,number] {
  const cell=(axis:0|1,value:number)=>Math.min(brush.steps, Math.max(0,
    Math.round((value/brush.dimensions[axis]+0.5)*brush.steps)));
  return [cell(0,local.x),cell(1,local.y)];
}
export function sculptTerrain(brush: ForgeBrush, gx: number, gy: number, radius: number, strength: number, mode: SculptMode): ForgeBrush {
  return sculptJoinedTerrain([brush],brush.id,gx,gy,radius,strength,mode)[0];
}
export function terrainVertexHeight(brush:ForgeBrush,x:number,y:number):number {
  if(brush.kind!=='terrain'||x<0||y<0||x>brush.steps||y>brush.steps) throw new Error('Invalid terrain grid address');
  return brush.heights?.[y*(brush.steps+1)+x] ?? 0;
}

export type TerrainTool = SculptMode|'paint';

export function terrainCellAt(b:ForgeBrush,local:{x:number;y:number}):[number,number]{
  const cell=(axis:0|1,value:number)=>Math.min(b.steps-1,Math.max(0,Math.floor((value/b.dimensions[axis]+.5)*b.steps)));
  return [cell(0,local.x),cell(1,local.y)];
}

/** Paint full top quads, preserving wall, underside, and collision geometry.
 * The empty paint ID removes the override, so future base changes are inherited. */
export function paintTerrain(geometry:ForgeBrush[],id:string,x:number,y:number,radius:number,material:string):ForgeBrush[] {
  const start=geometry.findIndex(b=>b.id===id),source=geometry[start];
  if(geometry.length>256||source?.kind!=='terrain'||source.locked)throw Error('Select an unlocked terrain tile.');
  const n=source.steps;
  if(![n,x,y].every(Number.isInteger)||n<2||n>32||x<0||x>=n||y<0||y>=n||
    !Number.isFinite(radius)||radius<0||radius>32)throw Error('Choose a cell on the terrain and a radius from 0 to 32.');
  const poses=new Map<number,Pose>([[start,{center:[x+.5,y+.5],scale:[1,1]}]]);
  if(geometry.length>1 && Math.min(x,y,n-1-x,n-1-y)+.5<=radius){
    const graph=neighbors(geometry,exactTerrainJoins(geometry));
    for(const [i,p] of poses)for(const edge of graph[i]){
      if(poses.has(edge.other))continue;
      const next=across(p,edge,geometry[i],geometry[edge.other],radius);
      if(next)poses.set(edge.other,next);
    }
  }
  let result=geometry;
  for(const [i,{center:[cx,cy],scale:[sx,sy]}] of poses){
    const b=geometry[i];
    if(b.terrainMaterials?.length&&b.terrainMaterials.length!==n*n)throw Error('The painted grid no longer matches the terrain. Undo the grid change.');
    let cells:string[]|undefined;
    for(let j=0;j<n;j++)for(let k=0;k<n;k++){
      if(Math.hypot((k+.5-cx)*sx,(j+.5-cy)*sy)>radius+1e-8)continue;
      const index=j*n+k;
      if((b.terrainMaterials?.[index]??'')===material)continue;
      if(b.locked)throw Error('Unlock the neighboring tile or reduce the paint radius.');
      cells??=b.terrainMaterials?.length?[...b.terrainMaterials]:Array<string>(n*n).fill('');
      cells[index]=material;
    }
    if(!cells)continue;
    if(result===geometry)result=geometry.slice();
    result[i]={...b};
    if(cells.some(Boolean))result[i].terrainMaterials=cells;
    else delete result[i].terrainMaterials;
  }
  return result;
}

type Edge = {other:number; from:TerrainSide; to:TerrainSide; reversed?:boolean};
function neighbors(geometry:ForgeBrush[], joins:TerrainJoin[]) {
  const indices=new Map(geometry.map((b,i)=>[b.id,i]));
  const graph=geometry.map(()=>[] as Edge[]);
  for(const {firstId,secondId,firstSide,secondSide,reversed} of joins) {
    const a=indices.get(firstId)!, b=indices.get(secondId)!;
    graph[a].push({other:b,from:firstSide,to:secondSide,reversed});
    graph[b].push({other:a,from:secondSide,to:firstSide,reversed});
  }
  return graph;
}

// Measure distance in the original brush's grid. Across each seam the tangent
// may flip, and a deeper tile has a larger sample pitch along its normal.
type Pose = {center:number[]; scale:number[]};
function across(p:Pose, edge:Edge, a:ForgeBrush, b:ForgeBrush, radius:number):Pose|undefined {
  const n=a.steps, u=edge.from<2?0:1, v=edge.to<2?0:1;
  const along=p.center[1-u];
  const out=(edge.from%2 ? p.center[u]-n : -p.center[u])*p.scale[u];
  if(Math.hypot(out,Math.max(0,-along,along-n)*p.scale[1-u])>radius+1e-8)return;
  const center:number[]=[],scale:number[]=[];
  scale[v]=p.scale[u]*b.dimensions[v]/a.dimensions[u];
  scale[1-v]=p.scale[1-u];
  center[v]=edge.to%2 ? n-out/scale[v] : out/scale[v];
  center[1-v]=edge.reversed ? n-along : along;
  return {center,scale};
}

/** One stroke, one undo record. A locked tile can be sampled but never changed. */
export function sculptJoinedTerrain(geometry:ForgeBrush[], id:string, gx:number, gy:number,
  radius:number, strength:number, mode:SculptMode):ForgeBrush[] {
  if(geometry.length>256)throw Error('Terrain source exceeds geometry safety bound');
  const start=geometry.findIndex(b=>b.id===id), source=geometry[start];
  if(source?.kind!=='terrain'||source.locked)throw Error('Select an unlocked source terrain tile');
  const n=source.steps, stride=n+1, size=stride**2;
  if(!Number.isInteger(n)||n<2||n>32||!Number.isInteger(gx)||!Number.isInteger(gy)||gx<0||gx>n||gy<0||gy>n||
    !Number.isFinite(radius)||radius<0||radius>32||!Number.isFinite(strength)||strength<=0||strength>16||
    !['raise','lower','flatten','smooth'].includes(mode))throw Error('Terrain sculpt values exceed safe bounds');

  const poses=new Map<number,Pose>([[start,{center:[gx,gy],scale:[1,1]}]]);
  // A shared corner may belong to four tiles. Compute it only once, using
  // unique neighbors on both sides of each seam when smoothing.
  const aliases=new Map<number,number[]>();
  if(geometry.length>1 && Math.min(gx,gy,n-gx,n-gy)<=radius) {
    const graph=neighbors(geometry,exactTerrainJoins(geometry));
    for(const [tile,p] of poses)for(const edge of graph[tile]){
      const other=edge.other;
      const next=across(p,edge,geometry[tile],geometry[other],radius);
      if(!next)continue;
      if(!poses.has(other))poses.set(other,next);
      for(let k=0;k<=n;k++){
        const a=tile*size+terrainEdgeIndex(n,edge.from,k);
        const b=other*size+terrainEdgeIndex(n,edge.to,edge.reversed?n-k:k);
        if(aliases.get(a)?.includes(b))continue;
        const points=[...(aliases.get(a)??[a]),...(aliases.get(b)??[b])];
        for(const point of points)aliases.set(point,points);
      }
    }
  }
  const old=(p:number)=>geometry[Math.floor(p/size)].heights?.[p%size]??0;
  const target=old(start*size+gy*stride+gx);
  function average(p:number) {
    const samples=new Set<number>([p]);
    const add=(q:number)=>samples.add(aliases.get(q)?.[0]??q);
    for(const q of aliases.get(p)??[p]){
      const x=q%stride, y=Math.floor((q%size)/stride);
      if(x>0)add(q-1);
      if(x<n)add(q+1);
      if(y>0)add(q-stride);
      if(y<n)add(q+stride);
    }
    let total=0;
    for(const q of samples)total+=old(q);
    return total/samples.size;
  }
  const changed=new Map<number,number[]>();
  for(const [tile,{center:[cx,cy],scale:[sx,sy]}] of poses){
    const reach=radius+1e-8;
    const left=Math.max(0,Math.ceil(cx-reach/sx)),right=Math.min(n,Math.floor(cx+reach/sx));
    const bottom=Math.max(0,Math.ceil(cy-reach/sy)),top=Math.min(n,Math.floor(cy+reach/sy));
    for(let y=bottom;y<=top;y++)for(let x=left;x<=right;x++){
      const p=tile*size+y*stride+x, group=aliases.get(p);
      if(group&&group[0]!==p)continue;
      const distance=Math.hypot((x-cx)*sx,(y-cy)*sy);
      if(distance>reach)continue;
      const amount=strength*(radius===0?1:Math.max(0,1-(distance/radius)**2));
      if(amount<=1e-10)continue;
      const h=old(p);
      const desired=mode==='raise'?h+amount:mode==='lower'?h-amount:
        h+((mode==='smooth'?average(p):target)-h)*Math.min(1,amount);
      const height=Math.max(-source.dimensions[2]+0.1,Math.min(64,Math.round(desired*10000)/10000));
      for(const q of group??[p]){
        if(old(q)===height)continue;
        const i=Math.floor(q/size), brush=geometry[i];
        if(brush.locked)throw Error('Unlock the neighboring terrain tile before sculpting this seam.');
        let values=changed.get(i);
        if(!values){
          values=Array.from({length:size},(_,j)=>brush.heights?.[j]??0);
          changed.set(i,values);
        }
        values[q%size]=height;
      }
    }
  }
  return changed.size ? geometry.map((b,i)=>changed.has(i)?{...b,heights:changed.get(i)!}:b) : geometry;
}

type Refinement = {tiles:number[];steps:number;error?:string};
function gcd(a:number,b:number):number{return b?gcd(b,a%b):a;}

/** Subdivide whole triangles. Mixing grids requires a common multiple, never decimation. */
export function terrainRefinementPlan(geometry:ForgeBrush[], id:string):Refinement {
  const start=geometry.findIndex(b=>b.id===id);
  const fail=(error:string)=>({tiles:[],steps:0,error});
  if(geometry.length>256 || geometry[start]?.kind!=='terrain')return fail('Select a terrain tile.');
  const graph=neighbors(geometry,matchedTerrainSides(geometry));
  const region=new Set([start]);
  for(const i of region)for(const edge of graph[i])region.add(edge.other);
  let steps=1;
  for(const i of region){
    const {steps:n,heights}=geometry[i];
    if(!Number.isInteger(n)||n<2||n>32||heights?.length&&heights.length!==(n+1)**2||heights?.some(h=>!Number.isFinite(h)))
      return fail('Check the terrain grid and heights before refining.');
    steps=steps*n/gcd(steps,n);
    if(steps>32)return fail('These grids need more than 32 cells per edge to match. Move the unmatched tile away or choose a compatible grid.');
  }
  const tiles=[...region];
  if(tiles.every(i=>geometry[i].steps===steps))steps*=2;
  if(steps>32)return {tiles:[],steps:0};
  const changes=tiles.filter(i=>geometry[i].steps!==steps);
  if(changes.some(i=>geometry[i].locked))return fail('Unlock the tiles that need a finer grid before refining.');
  // Count top and bottom triangles only. Native preflight includes all side walls and other geometry.
  const minimum=geometry.reduce((sum,b,i)=>sum+(b.kind==='terrain'?4*(region.has(i)?steps:b.steps)**2:0),0);
  if(minimum>32000)return fail('This refinement exceeds the map triangle limit. Reduce the terrain area first.');
  return {tiles:changes,steps};
}

export function refineTerrain(geometry:ForgeBrush[], id:string, steps:number):ForgeBrush[] {
  const plan=terrainRefinementPlan(geometry,id);
  if(plan.error||!plan.steps||steps!==plan.steps)throw Error(plan.error||'Select an available finer grid.');
  const changed=new Set(plan.tiles);
  return geometry.map((b,index)=>{
    if(!changed.has(index))return b;
    const factor=steps/b.steps;
    const heights=Array.from({length:(steps+1)**2},(_,p)=>{
      const x=p%(steps+1), y=Math.floor(p/(steps+1));
      const i=Math.min(b.steps-1,Math.floor(x/factor)),j=Math.min(b.steps-1,Math.floor(y/factor));
      const u=x-i*factor,v=y-j*factor;
      if(x%factor===0&&y%factor===0)return terrainVertexHeight(b,x/factor,y/factor);
      // Keep the same SW–NE diagonal as native terrain_tris and terrain_support.
      const sw=terrainVertexHeight(b,i,j), ne=terrainVertexHeight(b,i+1,j+1);
      const other=u>=v?terrainVertexHeight(b,i+1,j):terrainVertexHeight(b,i,j+1);
      return ((factor-Math.max(u,v))*sw+Math.abs(u-v)*other+Math.min(u,v)*ne)/factor;
    });
    if(!b.terrainMaterials?.length)return {...b,steps,heights};
    if(b.terrainMaterials.length!==b.steps*b.steps)throw Error('The painted grid no longer matches the terrain.');
    const terrainMaterials=Array.from({length:steps*steps},(_,p)=>
      b.terrainMaterials![Math.floor(p/steps/factor)*b.steps+Math.floor((p%steps)/factor)]);
    return {...b,steps,heights,terrainMaterials};
  });
}

export function terrainSideName(side:TerrainSide,yaw:number) {
  const axis=['−X','+X','−Y','+Y'][side];
  const degrees=(Math.round(yaw*180/Math.PI)+[180,0,270,90][side])%360;
  const dir=['East','North','West','South'][((degrees+360)%360)/90]??((degrees+360)%360)+'°';
  return dir+(Math.abs(yaw)<1e-6?' ':' · local ')+axis;
}
