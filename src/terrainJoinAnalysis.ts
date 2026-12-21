/** Exact source-heightfield seam analysis. Mirrors the guarded QuickForge Rust join.
 * An eligible join removes duplicate *source* perimeter walls; the engine must
 * still compile/validate its own collision, portals, lightmaps and visibility.
 */
import type { ForgeBrush, QuickForgeDocument } from './forge';
import type { Vec3 } from './types';
export type TerrainSide = 0 | 1 | 2 | 3; // x-, x+, y-, y+
export interface TerrainJoin {
  firstId:string;
  secondId:string;
  firstSide:TerrainSide;
  secondSide:TerrainSide;
}
const near=(a:number,b:number,eps=1e-5)=>Math.abs(a-b)<eps;
function eligible(b:ForgeBrush): boolean {
  return b.kind==='terrain' && b.steps>=2 && b.steps<=32 &&
    [...b.position,...b.rotation,...b.dimensions].every(Number.isFinite) &&
    b.rotation.every(v=>Math.abs(v)<=1e-6) && b.dimensions.every(v=>v>0) &&
    ((b.heights?.length??0)===0 || b.heights?.length===(b.steps+1)**2) &&
    (b.heights??[]).every(Number.isFinite);
}
export function terrainEdgeIndex(n:number,side:TerrainSide,k:number):number {
  const i=side===0?0:side===1?n:k;
  const j=side===2?0:side===3?n:k;
  return j*(n+1)+i;
}
function sample(b:ForgeBrush,side:TerrainSide,k:number):number {
  return b.heights?.[terrainEdgeIndex(b.steps,side,k)]??0;
}
function sameGrid(a:ForgeBrush,b:ForgeBrush) {
  return a.steps===b.steps && a.dimensions.every((v,i)=>near(v,b.dimensions[i])) && near(a.position[2],b.position[2]);
}
function sameSurface(a:ForgeBrush,sideA:TerrainSide,b:ForgeBrush,sideB:TerrainSide):boolean {
  if(!sameGrid(a,b)) return false;
  for(let k=0;k<=a.steps;k++) if(!near(sample(a,sideA,k),sample(b,sideB,k))) return false;
  return true;
}
function touching(a:ForgeBrush,b:ForgeBrush):[TerrainSide,TerrainSide]|null {
  const dx=b.position[0]-a.position[0],dy=b.position[1]-a.position[1];
  if(near(dx,a.dimensions[0])&&near(dy,0))return [1,0];
  if(near(dx,-a.dimensions[0])&&near(dy,0))return [0,1];
  if(near(dy,a.dimensions[1])&&near(dx,0))return [3,2];
  if(near(dy,-a.dimensions[1])&&near(dx,0))return [2,3];
  return null;
}
/** Ambiguous three-way source seams are refused rather than falsely welded. */
export function exactTerrainJoins(geometry:ForgeBrush[]):TerrainJoin[] {
  if(geometry.length>256)throw new Error('Terrain source exceeds geometry safety bound');
  const matches:TerrainJoin[]=[];
  // Eligibility scans the entire heightfield. Check each tile once per edit.
  const tiles=geometry.filter(eligible);
  const uses=new Map<string,number[]>();
  const sidesFor=(id:string)=>{
    let counts=uses.get(id);
    if(!counts)uses.set(id,counts=[0,0,0,0]);
    return counts;
  };
  for(let i=0;i<tiles.length;i++) {
    const a=tiles[i];
    for(let j=i+1;j<tiles.length;j++) {
      const b=tiles[j];
      const sides=touching(a,b);if(!sides||!sameSurface(a,sides[0],b,sides[1]))continue;
      sidesFor(a.id)[sides[0]]++;
      sidesFor(b.id)[sides[1]]++;
      matches.push({firstId:a.id,secondId:b.id,firstSide:sides[0],secondSide:sides[1]});
    }
  }
  return matches.filter(m=>sidesFor(m.firstId)[m.firstSide]===1&&sidesFor(m.secondId)[m.secondSide]===1);
}
/** Required exact center for a moving terrain tile to meet a target by a full border. */
export function terrainSnapCandidates(moving:ForgeBrush,target:ForgeBrush,maxDistance:number):{position:Vec3;axis:'x'|'y';distance:number}[]{
  if(!eligible(moving)||!eligible(target)||moving.id===target.id||
      moving.steps!==target.steps||moving.dimensions.some((v,i)=>!near(v,target.dimensions[i]))||
      !near(moving.position[2],target.position[2]))return [];
  const moves:{position:Vec3;axis:'x'|'y';distance:number}[]=[];
  for(const [axis,sign] of [[0,-1],[0,1],[1,-1],[1,1]] as const) {
    const position=[...moving.position] as Vec3;
    position[axis]=target.position[axis]+sign*target.dimensions[axis];
    const change=Math.hypot(...position.map((v,i)=>v-moving.position[i]));
    if(change<1e-7||change>maxDistance)continue;
    const moved={...moving,position};
    const pair=touching(target,moved);
    if(!pair||!sameSurface(target,pair[0],moved,pair[1]))continue;
    moves.push({position,axis:axis===0?'x':'y',distance:change});
  }
  return moves;
}
export function describeTerrainJoins(document:QuickForgeDocument):string {
  const n=exactTerrainJoins(document.geometry).length;
  return `${n} exact terrain-source seam${n===1?'':'s'} · ${n?'internal walls omitted from generated source mesh':'no terrain source seams'} · NOT compiled Halo collision`;
}

/** Only match a full aligned border. Never resample another tile or break an existing seam. */
export function terrainBlendTargets(geometry:ForgeBrush[], id:string) {
  const a=geometry.find(tile=>tile.id===id);
  if (!a || a.locked || !eligible(a) || !Number.isInteger(a.steps)) return [];
  return geometry.flatMap(b=>{
    if (b.id===id || !eligible(b) || !sameGrid(a,b)) return [];
    const sides=touching(a,b);
    if(!sides || sameSurface(a,sides[0],b,sides[1])) return [];
    const [side,opposite]=sides;
    let difference=0;
    for(let k=0;k<=a.steps;k++) difference=Math.max(difference,Math.abs(sample(a,side,k)-sample(b,opposite,k)));
    return [{target:b,side,opposite,difference}];
  });
}
export function blendTerrainBorder(geometry:ForgeBrush[], id:string, targetId:string, radius:number):ForgeBrush[] {
  const source=geometry.find(b=>b.id===id);
  const fit=terrainBlendTargets(geometry,id).find(row=>row.target.id===targetId);
  if(!source || !fit || !Number.isFinite(radius))
    throw Error('Select an unlocked tile beside a matching grid at the same base height.');
  const {side,opposite,target}=fit;
  const n=source.steps, depth=Math.max(1,Math.min(n,Math.round(radius)));
  const heights=source.heights?.length ? [...source.heights] : Array((n+1)**2).fill(0);
  const stride=[1,-1,n+1,-n-1][side];
  for(let k=0;k<=n;k++){
    const edge=terrainEdgeIndex(n,side,k), desired=sample(target,opposite,k);
    const delta=desired-heights[edge];
    for(let d=0;d<depth;d++){
      const index=edge+d*stride, t=d/depth;
      const value=d===0 ? desired : heights[index]+delta*(1-t*t*(3-2*t));
      if(value < -source.dimensions[2]+0.1-1e-6 || value>64)
        throw Error('Blending would exceed the terrain height range. Reduce brush radius or smooth the edge first.');
      heights[index]=value;
    }
  }
  const next=geometry.map(b=>b===source?{...b,heights}:b);
  const seams=exactTerrainJoins(next);
  if(!seams.some(j=>[j.firstId,j.secondId].includes(id)&&[j.firstId,j.secondId].includes(targetId)))
    throw Error('Remove duplicate tiles at this border before joining it.');
  const preserved=exactTerrainJoins(geometry).every(old=>seams.some(j=>j.firstId===old.firstId&&j.secondId===old.secondId));
  if(!preserved) throw Error('This would split another seam. Match the shared corners first or blend from the other tile.');
  return next;
}

/** Fit every shared edge in the selected grid component in one source edit.
 * Integer tile coordinates give all four copies of a corner the same address. */
export function stitchTerrain(geometry:ForgeBrush[],id:string,radius:number){
  const seed=geometry.find(t=>t.id===id);
  if(!seed||!eligible(seed)||seed.locked||!Number.isInteger(seed.steps)||!Number.isFinite(radius))
    throw Error('Select an unlocked, level terrain tile.');
  if(geometry.length>256)throw Error('Terrain source exceeds geometry safety bound');
  const tiles=geometry.filter(t=>eligible(t)&&sameGrid(t,seed));
  const positions=new Map<ForgeBrush,[number,number]>([[seed,[0,0]]]);
  const occupied=new Set(['0:0']);
  const n=seed.steps,size=n+1,depth=Math.max(1,Math.min(n,Math.round(radius)));
  const groups=new Map<string,Map<ForgeBrush,number>>();
  const sides=new Map<ForgeBrush,TerrainSide[]>();
  let borders=0;
  for(const [tile,[x,y]] of positions){
    const edges:TerrainSide[]=[];
    sides.set(tile,edges);
    for(const other of tiles){
      if(tile===other)continue;
      const pair=touching(tile,other);
      if(!pair)continue;
      const side=pair[0];
      const u=x+[-1,1,0,0][side],v=y+[0,0,-1,1][side];
      if(edges.includes(side))throw Error('Remove duplicate terrain tiles next to '+tile.name+' before stitching.');
      edges.push(side);
      const at=positions.get(other);
      if(!at){
        if(occupied.has(u+':'+v))throw Error('Overlapping terrain tiles need separate positions.');
        positions.set(other,[u,v]);occupied.add(u+':'+v);
      }else if(at[0]!==u||at[1]!==v)throw Error('Align terrain tiles to the same grid before stitching.');
      if(side===1||side===3)borders++;
      for(let k=0;k<=n;k++){
        const index=terrainEdgeIndex(n,side,k);
        const key=(x*n+index%size)+':'+(y*n+Math.floor(index/size));
        const group=groups.get(key)??new Map<ForgeBrush,number>();
        group.set(tile,index);groups.set(key,group);
      }
    }
  }
  if(!borders)throw Error('Place another tile edge to edge with the same grid, dimensions and base height.');
  const targets=new Map<ForgeBrush,Map<number,number>>();
  for(const group of groups.values()){
    let pinned:number|undefined,sum=0;
    for(const [tile,index] of group){
      const value=tile.heights?.[index]??0;
      sum+=value;
      if(tile.locked){
        if(pinned!==undefined&&!near(value,pinned))throw Error('Locked heights conflict at '+tile.name+'. Unlock one of the tiles first.');
        pinned=value;
      }
    }
    for(const [tile,index] of group){
      if(tile.locked)continue;
      const changes=targets.get(tile)??new Map<number,number>();
      changes.set(index,pinned??sum/group.size);
      targets.set(tile,changes);
    }
  }
  const next=geometry.map(tile=>{
    const desired=targets.get(tile);
    if(!desired)return tile;
    const old=tile.heights?.length?tile.heights:Array<number>(size*size).fill(0);
    const heights=old.slice();
    // Combine overlapping brush falloffs before assigning any heights. Seam
    // samples are pinned, including seams that were already welded.
    const sums=new Float64Array(old.length),weights=new Float64Array(old.length);
    for(const side of sides.get(tile)!)for(let k=0;k<=n;k++){
      const edge=terrainEdgeIndex(n,side,k),delta=desired.get(edge)!-old[edge];
      if(delta===0)continue;
      for(let d=1;d<depth;d++){
        const t=d/depth,weight=1-t*t*(3-2*t),index=edge+d*[1,-1,size,-size][side];
        sums[index]+=weight*delta;weights[index]+=weight;
      }
    }
    let changed=false;
    for(let i=0;i<old.length;i++){
      heights[i]=desired.get(i)??(old[i]+sums[i]/Math.max(1,weights[i]));
      if(heights[i]<-tile.dimensions[2]+0.1-1e-6||heights[i]>64)
        throw Error('The blend exceeds the height limits on '+tile.name+'. Reduce the brush radius.');
      if(heights[i]!==old[i])changed=true;
    }
    return changed?{...tile,heights}:tile;
  });
  const ids=new Set([...positions.keys()].map(t=>t.id));
  if(exactTerrainJoins(next).filter(edge=>ids.has(edge.firstId)&&ids.has(edge.secondId)).length!==borders)
    throw Error('A shared edge could not be joined. Check duplicate tiles or conflicting locked heights.');
  return {geometry:next,borders,tiles:positions.size};
}

/** Continue a full border or span a one-tile gap. Existing tiles stay untouched. */
export function extendTerrain(geometry:ForgeBrush[],id:string,side:TerrainSide,rise:number):ForgeBrush {
  const source=geometry.find(t=>t.id===id);
  if(!source||!eligible(source)||!Number.isInteger(source.steps)||!Number.isFinite(rise)||![0,1,2,3].includes(side))
    throw Error('Select a level terrain grid and enter a height change.');
  if(geometry.length>=256)throw Error('Remove a volume before adding another. The map has 256 volumes.');
  const axis=side<2?0:1, sign=side%2?1:-1, n=source.steps;
  const position:Vec3=[...source.position];
  position[axis]+=sign*source.dimensions[axis];
  const names=new Set(geometry.map(b=>b.name.toLowerCase()));
  let name='Terrain extension';
  for(let i=2;names.has(name.toLowerCase());i++)name='Terrain extension '+i;
  const next:ForgeBrush={...structuredClone(source),position,id:crypto.randomUUID(),name,visible:true,locked:false};
  const fixed=new Map<number,number>();
  let opposite=false;
  for(const other of geometry){
    if(!eligible(other))continue;
    const sides=touching(next,other);
    if(sides&&sameGrid(next,other)){
      if(sides[0]===side)opposite=true;
      for(let k=0;k<=n;k++){
        const index=terrainEdgeIndex(n,sides[0],k),value=sample(other,sides[1],k);
        if(fixed.has(index)&&!near(fixed.get(index)!,value))
          throw Error('Neighboring corners disagree. Stitch the existing terrain first.');
        fixed.set(index,value);
      }
    }else if([0,1].every(i=>Math.abs(position[i]-other.position[i])<(other.dimensions[i]+source.dimensions[i])/2-1e-5)
      && Math.abs(position[2]-other.position[2])<(other.dimensions[2]+source.dimensions[2])/2)
      throw Error('This space is occupied by '+other.name+'. Choose another edge.');
  }
  if(opposite&&rise!==0)throw Error('The far edge already meets terrain. Set height change to 0 to match it.');
  const index=(distance:number,k:number)=>{
    const along=sign>0?distance:n-distance;
    return axis===0?k*(n+1)+along:along*(n+1)+k;
  };
  const strip=(d:number,k:number)=>{
    const a=sample(source,side,k),b=fixed.get(index(n,k))??a+rise;
    return a+(b-a)*d/n;
  };
  const heights=Array<number>((n+1)**2);
  for(let d=0;d<=n;d++){
    // Blend side constraints into the strip without changing its end profiles.
    const offset=(k:number)=>(fixed.get(index(d,k))??strip(d,k))-strip(d,k);
    const left=offset(0),right=offset(n);
    for(let k=0;k<=n;k++){
      const i=index(d,k);
      const h=fixed.get(i)??(strip(d,k)+left*(1-k/n)+right*k/n);
      if(h< -source.dimensions[2]+0.1||h>64)throw Error('Reduce the height change or increase terrain thickness.');
      heights[i]=h;
    }
  }
  next.heights=heights;
  return next;
}
