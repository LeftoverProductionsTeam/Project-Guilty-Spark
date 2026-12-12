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
  for (let y=0;y<=n;y++) for(let x=0;x<=n;x++) {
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
  const shared = new Map<string, {id: string; index: number}[]>();
  const key = (id: string, index: number) => JSON.stringify([id, index]);
  const link = (id: string, index: number, neighbor: {id: string; index: number}) => {
    const address = key(id, index);
    const neighbors = shared.get(address);
    if (neighbors) neighbors.push(neighbor);
    else shared.set(address, [neighbor]);
  };
  for (const join of exactTerrainJoins(geometry)) {
    if (brushes.get(join.firstId)?.steps !== source.steps) continue;
    for (let sample = 0; sample < count; sample++) {
      const a = {id: join.firstId, index: terrainEdgeIndex(source.steps, join.firstSide, sample)};
      const b = {id: join.secondId, index: terrainEdgeIndex(source.steps, join.secondSide, sample)};
      link(a.id, a.index, b);
      link(b.id, b.index, a);
    }
  }
  const next = new Map<string, number[]>([[id, heights]]);
  const changes = heights.flatMap((height, index) =>
    height === (source.heights?.[index] ?? 0) ? [] : [{id, index, height}],
  );
  if (!changes.length) return geometry;
  const seen = new Set(changes.map(change => key(change.id, change.index)));
  for (let cursor = 0; cursor < changes.length; cursor++) {
    const change = changes[cursor];
    for (const neighbor of shared.get(key(change.id, change.index)) ?? []) {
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
