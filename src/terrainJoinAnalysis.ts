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
  reversed?:true;
}
const near=(a:number,b:number,eps=1e-5)=>Math.abs(a-b)<eps;
function validFootprint(b:ForgeBrush): boolean {
  return b.kind==='terrain' && Number.isInteger(b.steps) && b.steps>=1 && b.steps<=32 &&
    [...b.position,...b.rotation,...b.dimensions].every(Number.isFinite) &&
    b.rotation[0]===0 && b.rotation[1]===0 && b.dimensions.every(v=>v>0) &&
    ((b.heights?.length??0)===0 || b.heights?.length===(b.steps+1)**2) &&
    (b.heights??[]).every(Number.isFinite);
}
function eligible(b:ForgeBrush): boolean {
  return b.steps>=2 && validFootprint(b);
}
export function terrainEdgeIndex(n:number,side:TerrainSide,k:number):number {
  const i=side===0?0:side===1?n:k;
  const j=side===2?0:side===3?n:k;
  return j*(n+1)+i;
}
function sample(b:ForgeBrush,side:TerrainSide,k:number):number {
  return b.heights?.[terrainEdgeIndex(b.steps,side,k)]??0;
}
type XY = [number,number];
const epsilon=1e-4;
const dot=(a:XY,b:XY)=>a[0]*b[0]+a[1]*b[1];
function bordersOf(tile:ForgeBrush) {
  const c=Math.cos(tile.rotation[2]),s=Math.sin(tile.rotation[2]);
  const axes:XY[]=[[c,s],[-s,c]];
  return ([0,1,2,3] as const).map(side=>{
    const axis=side<2?0:1, sign=side%2?1:-1;
    const normal:XY=[sign*axes[axis][0],sign*axes[axis][1]];
    const tangent=axes[1-axis], half=tile.dimensions[1-axis]/2;
    const center:XY=[tile.position[0]+normal[0]*tile.dimensions[axis]/2,
      tile.position[1]+normal[1]*tile.dimensions[axis]/2];
    return {tile,side,normal,tangent,half,center,uses:0};
  });
}
type Border=ReturnType<typeof bordersOf>[number];
function sameBase(a:ForgeBrush,b:ForgeBrush) {
  return Math.abs(a.position[2]-b.position[2])<=1e-5 && Math.abs(a.dimensions[2]-b.dimensions[2])<=1e-5;
}
// 0 = separate, 1 = partial contact, 2 = full forward, 3 = full reversed.
function contact(a:Border,b:Border) {
  if(dot(a.normal,b.normal)>-0.999999)return 0;
  const offset:XY=[b.center[0]-a.center[0],b.center[1]-a.center[1]];
  const plane=dot(offset,a.normal), skew=dot(a.normal,b.tangent)*b.half;
  if(Math.max(Math.abs(plane+skew),Math.abs(plane-skew))>epsilon)return 0;
  const direction=dot(a.tangent,b.tangent);
  const sign=direction<0?-1:1;
  const dx=a.tangent[0]*a.half-sign*b.tangent[0]*b.half;
  const dy=a.tangent[1]*a.half-sign*b.tangent[1]*b.half;
  if(Math.hypot(offset[0]+dx,offset[1]+dy)<=epsilon &&
     Math.hypot(offset[0]-dx,offset[1]-dy)<=epsilon)return sign<0?3:2;
  const mid=dot(offset,a.tangent), half=Math.abs(direction)*b.half;
  return Math.min(a.half,mid+half)-Math.max(-a.half,mid-half)>epsilon?1:0;
}
function analyzeBorders(geometry:ForgeBrush[]) {
  if(geometry.length>256)throw Error('Terrain source exceeds geometry safety bound');
  // Native one-step terrain can occupy an edge but cannot weld it.
  const tiles=geometry.filter(validFootprint).map(bordersOf);
  const matches:{a:Border;b:Border;reversed:boolean}[]=[];
  const blocked=new Set<string>();
  for(let i=0;i<tiles.length;i++)for(let j=i+1;j<tiles.length;j++){
    if(!sameBase(tiles[i][0].tile,tiles[j][0].tile))continue;
    for(const a of tiles[i])for(const b of tiles[j]){
      const type=contact(a,b);
      if(!type)continue;
      a.uses++;b.uses++;
      if(type===1){blocked.add(a.tile.id);blocked.add(b.tile.id);}
      else matches.push({a,b,reversed:type===3});
    }
  }
  const joins:TerrainJoin[]=[];
  for(const {a,b,reversed} of matches){
    if(a.uses!==1||b.uses!==1){
      blocked.add(a.tile.id);blocked.add(b.tile.id);
    }else joins.push({firstId:a.tile.id,secondId:b.tile.id,firstSide:a.side,secondSide:b.side,
      ...(reversed?{reversed:true as const}:{})});
  }
  return {joins,blocked};
}

/** Full unambiguous geometry only. A caller must still check grid steps before copying samples. */
export function matchedTerrainSides(geometry:ForgeBrush[]):TerrainJoin[] {
  return analyzeBorders(geometry).joins;
}
function edgeDifference(a:ForgeBrush,side:TerrainSide,b:ForgeBrush,other:TerrainSide,reversed=false) {
  if(a.steps<2||a.steps!==b.steps)return Infinity;
  let difference=0;
  for(let k=0;k<=a.steps;k++)
    difference=Math.max(difference,Math.abs(sample(a,side,k)-sample(b,other,reversed?a.steps-k:k)));
  return difference;
}
export function exactTerrainJoins(geometry:ForgeBrush[]):TerrainJoin[] {
  const joins=matchedTerrainSides(geometry);
  const byId=new Map(geometry.map(b=>[b.id,b]));
  return joins.filter(j=>near(edgeDifference(byId.get(j.firstId)!,j.firstSide,
    byId.get(j.secondId)!,j.secondSide,j.reversed),0));
}

/** Translate the moving tile so both ends of its border meet the target. */
export function terrainSnapCandidates(moving:ForgeBrush,target:ForgeBrush,maxDistance:number):{position:Vec3;axis:'x'|'y';distance:number}[]{
  if(moving.locked||!eligible(moving)||!eligible(target)||moving.id===target.id||
    moving.steps!==target.steps||!sameBase(moving,target)||!(maxDistance>0))return [];
  const moves:{position:Vec3;axis:'x'|'y';distance:number}[]=[];
  const edges=bordersOf(moving);
  for(const a of bordersOf(target))for(const b of edges){
    if(dot(a.normal,b.normal)>-0.999999)continue;
    const dx=a.center[0]-b.center[0],dy=a.center[1]-b.center[1];
    const distance=Math.hypot(dx,dy);
    if(distance<1e-7||distance>maxDistance)continue;
    const type=contact(a,{...b,center:a.center});
    if(type<2||!near(edgeDifference(target,a.side,moving,b.side,type===3),0))continue;
    const position:Vec3=[moving.position[0]+dx,moving.position[1]+dy,moving.position[2]];
    moves.push({position,axis:Math.abs(a.normal[0])>=Math.abs(a.normal[1])?'x':'y',distance});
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
  const byId=new Map(geometry.map(b=>[b.id,b]));
  return matchedTerrainSides(geometry).flatMap(join=>{
    const first=join.firstId===id;
    if(!first&&join.secondId!==id)return [];
    const target=byId.get(first?join.secondId:join.firstId)!;
    if(a.steps!==target.steps)return [];
    const side=first?join.firstSide:join.secondSide,opposite=first?join.secondSide:join.firstSide;
    const difference=edgeDifference(a,side,target,opposite,join.reversed);
    return near(difference,0)?[]:[{target,side,opposite,difference,...(join.reversed?{reversed:true}:{})}];
  });
}
export function blendTerrainBorder(geometry:ForgeBrush[], id:string, targetId:string, radius:number):ForgeBrush[] {
  const source=geometry.find(b=>b.id===id);
  const fit=terrainBlendTargets(geometry,id).find(row=>row.target.id===targetId);
  if(!source || !fit || !Number.isFinite(radius))
    throw Error('Select an unlocked tile with matching steps and base height. Remove duplicate tiles or partial overlaps.');
  const {side,opposite,target}=fit;
  const n=source.steps, depth=Math.max(1,Math.min(n,Math.round(radius)));
  const heights=source.heights?.length ? [...source.heights] : Array((n+1)**2).fill(0);
  const stride=[1,-1,n+1,-n-1][side];
  for(let k=0;k<=n;k++){
    const edge=terrainEdgeIndex(n,side,k), desired=sample(target,opposite,fit.reversed?n-k:k);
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
 * Link sample indices transitively so corners agree across rotated neighbors. */
export function stitchTerrain(geometry:ForgeBrush[],id:string,radius:number){
  const seed=geometry.find(t=>t.id===id);
  if(!seed||!eligible(seed)||seed.locked||!Number.isInteger(seed.steps)||!Number.isFinite(radius))
    throw Error('Select an unlocked, level terrain tile.');
  if(geometry.length>256)throw Error('Terrain source exceeds geometry safety bound');
  const {joins,blocked}=analyzeBorders(geometry);
  const byId=new Map(geometry.map(tile=>[tile.id,tile]));
  const ids=new Set([id]);
  const n=seed.steps,size=n+1,depth=Math.max(1,Math.min(n,Math.round(radius)));
  const sides=new Map<ForgeBrush,TerrainSide[]>();
  for(const key of ids){
    if(blocked.has(key))throw Error('Remove duplicate terrain tiles or partial edge overlaps before stitching.');
    if(byId.get(key)!.steps!==n)throw Error('Match the grid steps on neighboring terrain before stitching.');
    for(const join of joins){
      if(join.firstId===key)ids.add(join.secondId);
      if(join.secondId===key)ids.add(join.firstId);
    }
  }
  type Group=Map<ForgeBrush,number>;
  const groups=new Set<Group>();
  const samples=new Map<ForgeBrush,Map<number,Group>>();
  for(const key of ids){
    const tile=byId.get(key)!;
    samples.set(tile,new Map());
    sides.set(tile,[]);
  }
  let borders=0;
  for(const join of joins){
    if(!ids.has(join.firstId))continue;
    const a=byId.get(join.firstId)!,b=byId.get(join.secondId)!;
    sides.get(a)!.push(join.firstSide);
    sides.get(b)!.push(join.secondSide);
    borders++;
    for(let k=0;k<=n;k++){
      const ia=terrainEdgeIndex(n,join.firstSide,k);
      const ib=terrainEdgeIndex(n,join.secondSide,join.reversed?n-k:k);
      const left=samples.get(a)!.get(ia),right=samples.get(b)!.get(ib);
      if(left&&left===right)continue;
      const group:Group=left??right??new Map();
      if(left&&right){
        for(const [tile,index] of right){
          group.set(tile,index);
          samples.get(tile)!.set(index,group);
        }
        groups.delete(right);
      }
      group.set(a,ia);group.set(b,ib);
      samples.get(a)!.set(ia,group);samples.get(b)!.set(ib,group);
      groups.add(group);
    }
  }
  if(!borders)throw Error('Place another tile along a full edge with matching steps, thickness and base height.');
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
  if(exactTerrainJoins(next).filter(edge=>ids.has(edge.firstId)&&ids.has(edge.secondId)).length!==borders)
    throw Error('A shared edge could not be joined. Check duplicate tiles or conflicting locked heights.');
  return {geometry:next,borders,tiles:ids.size};
}

// A yawed footprint is occupied only when the rectangles overlap on all
// four local axes. Touching edges and corners are allowed.
function overlaps(a:Border[],b:Border[]) {
  const p=a[0].tile,q=b[0].tile;
  if(Math.abs(p.position[2]-q.position[2])>=(p.dimensions[2]+q.dimensions[2])/2)return false;
  const offset:XY=[p.position[0]-q.position[0],p.position[1]-q.position[1]];
  const radius=(edges:Border[],axis:XY)=>Math.abs(dot(edges[0].tangent,axis))*edges[0].half+
    Math.abs(dot(edges[2].tangent,axis))*edges[2].half;
  return [a[0],a[2],b[0],b[2]].every(({normal})=>
    Math.abs(dot(offset,normal))<radius(a,normal)+radius(b,normal)-epsilon);
}

/** Extend along the tile's local X or Y axis. Existing tiles stay untouched. */
export function extendTerrain(geometry:ForgeBrush[],id:string,side:TerrainSide,rise:number):ForgeBrush {
  const source=geometry.find(t=>t.id===id);
  if(!source||!eligible(source)||!Number.isInteger(source.steps)||!Number.isFinite(rise)||![0,1,2,3].includes(side))
    throw Error('Select a level terrain grid and enter a height change.');
  if(geometry.length>=256)throw Error('Remove a volume before adding another. The map has 256 volumes.');
  const axis=side<2?0:1, sign=side%2?1:-1, n=source.steps;
  const position:Vec3=[...source.position];
  const normal=bordersOf(source)[side].normal;
  position[0]+=normal[0]*source.dimensions[axis];
  position[1]+=normal[1]*source.dimensions[axis];
  const names=new Set(geometry.map(b=>b.name.toLowerCase()));
  let name='Terrain extension';
  for(let i=2;names.has(name.toLowerCase());i++)name='Terrain extension '+i;
  const next:ForgeBrush={...structuredClone(source),position,id:crypto.randomUUID(),name,visible:true,locked:false};
  // Extending continues the shape. Use Duplicate to copy an existing paint pattern.
  delete next.terrainMaterials;
  const fixed=new Map<number,number>();
  let opposite=false;
  const footprint=bordersOf(next);
  for(const other of geometry){
    if(validFootprint(other)&&overlaps(footprint,bordersOf(other)))
      throw Error('This space is occupied by '+other.name+'. Choose another edge.');
  }
  const {joins,blocked}=analyzeBorders([...geometry,next]);
  if(blocked.has(next.id))throw Error('Remove duplicate terrain or align partial edges before extending.');
  for(const join of joins){
    if(join.secondId!==next.id)continue;
    const other=geometry.find(t=>t.id===join.firstId)!;
    if(other.steps!==n)throw Error('Match the grid steps on neighboring terrain before extending.');
    if(join.secondSide===side)opposite=true;
    for(let k=0;k<=n;k++){
      const index=terrainEdgeIndex(n,join.secondSide,k);
      const value=sample(other,join.firstSide,join.reversed?n-k:k);
      if(fixed.has(index)&&!near(fixed.get(index)!,value))
        throw Error('Neighboring corners disagree. Stitch the existing terrain first.');
      fixed.set(index,value);
    }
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
