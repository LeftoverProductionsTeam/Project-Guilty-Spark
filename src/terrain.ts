/** Source heightfield sculpting: pure, deterministic, undoable in project history.
 *  Rebuild of render/collision geometry is performed by Rust QuickForge.
 *  No direct writes into compiled Halo BSPs.
 */
import type { ForgeBrush } from './forge';
import { exactTerrainJoins, terrainEdgeIndex } from './terrainJoinAnalysis.ts';
export type SculptMode = 'raise' | 'lower' | 'flatten' | 'smooth';
/** Convert a brush-local surface hit to the same heightfield cell for mouse and controller. */
export function terrainGridAt(brush:ForgeBrush,local:{x:number;y:number}):[number,number] {
  const cell=(axis:0|1,value:number)=>Math.min(brush.steps, Math.max(0,
    Math.round((value/brush.dimensions[axis]+0.5)*brush.steps)));
  return [cell(0,local.x),cell(1,local.y)];
}
export function sculptTerrain(brush: ForgeBrush, gx: number, gy: number, radius: number, strength: number, mode: SculptMode): ForgeBrush {
  if (brush.kind !== 'terrain' || brush.locked) throw new Error('Select an unlocked source terrain tile');
  const n = brush.steps;
  if (!Number.isInteger(n) || n < 2 || n > 32 || !Number.isInteger(gx) || !Number.isInteger(gy) || gx<0 || gx>n || gy<0 || gy>n ||
      !Number.isFinite(radius) || radius<0 || radius>32 || !Number.isFinite(strength) || strength<=0 || strength>16 ||
      !['raise','lower','flatten','smooth'].includes(mode)) throw new Error('Terrain sculpt values exceed safe bounds');
  const heights = brush.heights?.length === (n+1)**2 ? [...brush.heights] : Array((n+1)**2).fill(0);
  const old = [...heights], index = (x:number,y:number) => y*(n+1)+x, target=old[index(gx,gy)];
  const minHeight = -brush.dimensions[2] + 0.1;
  const span=Math.floor(radius);
  for (let y=Math.max(0,gy-span);y<=Math.min(n,gy+span);y++) for(let x=Math.max(0,gx-span);x<=Math.min(n,gx+span);x++) {
    const distance=Math.hypot(x-gx,y-gy);
    if(distance>radius || (radius===0 && distance!==0)) continue;
    const weight=radius===0 ? 1 : Math.max(0,1-(distance/radius)**2);
    const i=index(x,y);
    let desired=old[i];
    switch(mode) {
      case 'raise': desired=old[i]+strength*weight; break;
      case 'lower': desired=old[i]-strength*weight; break;
      case 'flatten': desired=old[i]+(target-old[i])*Math.min(1,strength*weight); break;
      case 'smooth': {
        let total=0, count=0;
        for(const [dx,dy] of [[0,0],[1,0],[-1,0],[0,1],[0,-1]]) {
          if (x+dx>=0&&x+dx<=n&&y+dy>=0&&y+dy<=n) { total+=old[index(x+dx,y+dy)];count++; }
        }
        desired=old[i]+(total/count-old[i])*Math.min(1,strength*weight);
        break;
      }
    }
    heights[i]=Math.max(minHeight,Math.min(64,Math.round(desired*10000)/10000));
  }
  return {...brush,heights};
}
export function terrainVertexHeight(brush:ForgeBrush,x:number,y:number):number {
  if(brush.kind!=='terrain'||x<0||y<0||x>brush.steps||y>brush.steps) throw new Error('Invalid terrain grid address');
  return brush.heights?.[y*(brush.steps+1)+x] ?? 0;
}

/** Keep already welded borders aligned when a stroke changes a shared sample. */
export function sculptJoinedTerrain(geometry: ForgeBrush[], id: string, gx: number, gy: number,
  radius: number, strength: number, mode: SculptMode): ForgeBrush[] {
  const brushes = new Map(geometry.map(brush => [brush.id, brush]));
  const source = brushes.get(id);
  if (!source) throw new Error('Select a source terrain tile');
  const edited = sculptTerrain(source, gx, gy, radius, strength, mode);
  const heights = edited.heights!;
  const count = source.steps + 1;
  if (geometry.length>256) throw new Error('Terrain source exceeds geometry safety bound');
  const next = new Map<string, number[]>([[id, heights]]);
  const changes: {id:string; index:number; height:number}[] = [];
  let changed = false;
  for (let index=0; index<heights.length; index++) {
    if (heights[index] === (source.heights?.[index] ?? 0)) continue;
    changed = true;
    const x=index%count, y=Math.floor(index/count);
    if (!x || !y || x===source.steps || y===source.steps) changes.push({id,index,height:heights[index]});
  }
  if (!changed) return geometry;
  if (!changes.length) return geometry.map(brush=>brush===source?edited:brush);

  // Store the adjoining sides once, then project only changed edge samples.
  // Following both edges at a corner propagates the edit to diagonal tiles.
  type Side = import('./terrainJoinAnalysis').TerrainSide;
  const shared = new Map<string, {id:string; from:Side; to:Side}[]>();
  const link = (id:string, from:Side, other:string, to:Side) => {
    const edges=shared.get(id)??[];
    edges.push({id:other,from,to});
    shared.set(id,edges);
  };
  for (const join of exactTerrainJoins(geometry)) {
    if (brushes.get(join.firstId)?.steps !== source.steps) continue;
    link(join.firstId,join.firstSide,join.secondId,join.secondSide);
    link(join.secondId,join.secondSide,join.firstId,join.firstSide);
  }
  const key = (id: string, index: number) => JSON.stringify([id, index]);
  const seen = new Set(changes.map(change => key(change.id, change.index)));
  for (let cursor = 0; cursor < changes.length; cursor++) {
    const change = changes[cursor];
    for (const edge of shared.get(change.id) ?? []) {
      const sample=edge.from<2?Math.floor(change.index/count):change.index%count;
      if (terrainEdgeIndex(source.steps,edge.from,sample)!==change.index) continue;
      const neighbor={id:edge.id,index:terrainEdgeIndex(source.steps,edge.to,sample)};
      const address = key(neighbor.id, neighbor.index);
      if (seen.has(address)) continue;
      seen.add(address);
      changes.push({...neighbor, height: change.height});
      const brush = brushes.get(neighbor.id)!;
      if ((brush.heights?.[neighbor.index] ?? 0) === change.height) continue;
      if (brush.locked) throw new Error('Unlock the neighboring terrain tile before sculpting this seam.');
      const values = next.get(brush.id) ?? Array.from({length: count ** 2}, (_, index) => brush.heights?.[index] ?? 0);
      values[neighbor.index] = change.height;
      next.set(brush.id, values);
    }
  }
  return geometry.map(brush => next.has(brush.id) ? {...brush, heights: next.get(brush.id)!} : brush);
}
