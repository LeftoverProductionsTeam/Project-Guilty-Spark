import type {MapInspection,Vec3} from './types';
import stockCompactAtlas from './stockCompactAtlas.json';
export const originalMultiplayerMaps=['beavercreek','bloodgulch','boardingaction','carousel','chillout','damnation','dangercanyon','deathisland','gephyrophobia','hangemhigh','icefields','infinity','longest','prisoner','putput','ratrace','sidewinder','timberland','wizard'] as const;
export interface AtlasRegion {id:string;mapName:string;bspName:string;bspIndex:number;cacheSha256:string;cacheVersion:number;scenarioType:number;coordinates:string;minimum:Vec3;maximum:Vec3;collisionTriangles:number;renderTriangles:number;boundaryEdges:number;nonmanifoldEdges:number;degenerateTriangles:number;shaders:string[];runtimes:string[];translation:Vec3;yawDegrees:number}
export interface LayoutRegion {campaign?:boolean;regionId:string;cacheSha256:string;cacheVersion:number;bspIndex:number;mapName:string;bspName:string;minimum:Vec3;maximum:Vec3;translation:Vec3;yawDegrees:number;hexSlot?:[number,number];underground?:boolean;sky?:boolean;surfaceAccess?:{surfaceRegionId:string;roofClearance:number;headingDegrees:number}}
export const extractionCategories = ['weapons','equipment','vehicles','encounters'] as const;
export type ExtractionCategory = typeof extractionCategories[number];
export type ExtractionQuantities = Record<ExtractionCategory,number>;
export const defaultExtractionQuantities:ExtractionQuantities = {weapons:3,equipment:0,vehicles:1,encounters:0};
export type SupplyFaction = 'unsc'|'cov';
export type SupplyClass = 'weap'|'eqip'|'vehi';
export interface ExtractionPassengerFare { faction:SupplyFaction; destination:string; price:number }
export interface ExtractionSupplyOffer { class:SupplyClass;tagPath:string;price:number }
export interface ExtractionSupplyStore { faction:SupplyFaction;destination?:Vec3;offers:ExtractionSupplyOffer[] }
export interface ExtractionPool {equipment?:number[];encounters?:number[];quantities?:ExtractionQuantities;playerStarts:number[];weapons:number[];vehicles:number[];authoredVehicleIds?:string[];authoredWeaponIds?:string[];authoredEquipmentIds?:string[]}
export interface ExtractionPoint {row:number;label:string;position:Vec3;teamIndex?:number}
export type ExtractionPoints = Record<"playerStarts"|"weapons"|"vehicles", ExtractionPoint[]> & Partial<Record<"equipment"|"encounters", ExtractionPoint[]>>;
export const authoredExtractionFields = ["authoredWeaponIds","authoredEquipmentIds","authoredVehicleIds"] as const;
export interface MegaworldLayout {schemaVersion:1;regions:LayoutRegion[];extraction?:Record<string, ExtractionPool>}

export function stockExtractionDraft(points:ExtractionPoints):ExtractionPool {
  const eligible=(team:number)=>points.playerStarts.filter(point=>point.teamIndex===team||point.teamIndex===-1);
  const first=eligible(0).find(start=>eligible(1).some(other=>other.row!==start.row));
  const second=first&&eligible(1).find(start=>start.row!==first.row);
  const vehicles=points.vehicles.map(point=>point.row);
  const occupied=new Set(points.vehicles.map(point=>point.position.join(',')));
  const weapons=points.weapons.filter(point=>{
    const key=point.position.join(',');
    if(occupied.has(key))return false;
    occupied.add(key);
    return true;
  }).map(point=>point.row);
  return {playerStarts:first&&second?[first.row,second.row]:[],weapons,vehicles};
}

export function selectedExtractionPoints(pool:ExtractionPool, candidates:ExtractionPoints, authored:ReadonlyMap<string,ExtractionPoint>=new Map()):ExtractionPoints {
  const select = (kind:keyof ExtractionPoints, minimum:number, maximum=Infinity) => {
    const rows = pool[kind]??[];
    if (rows.length<minimum || rows.length>maximum || new Set(rows).size!==rows.length)
      throw Error('Choose two player starts, at least three weapon points and at least one vehicle point.');
    return rows.map(row=>{
      const point=candidates[kind]?.find(candidate=>candidate.row===row);
      if (!point) throw Error('A saved point is unavailable on the exact source. Review the selected rows.');
      return point;
    });
  };
  const playerStarts=select('playerStarts',2,2), weapons=select('weapons',0), vehicles=select('vehicles',0);
  if (playerStarts.every(point => point.teamIndex !== undefined) &&
      ![0, 1].every(team => playerStarts.some(point => point.teamIndex === team || point.teamIndex === -1)))
    throw Error('Choose starts that cover both UNSC and Covenant, or include a start usable by either faction.');
  const authoredIds=authoredExtractionFields.flatMap(field=>pool[field]??[]);
  if(new Set(authoredIds).size!==authoredIds.length) throw Error('Choose distinct placed loot and vehicles.');
  const placed=(field:typeof authoredExtractionFields[number])=>(pool[field]??[]).map(id=>{
    const point=authored.get(id);
    if(!point) {
      const kind = {authoredVehicleIds:'vehicle',authoredWeaponIds:'weapon',authoredEquipmentIds:'equipment'}[field];
      throw Error('A '+kind+' placement is unavailable. Review the selected points.');
    }
    return point;
  });
  weapons.push(...placed('authoredWeaponIds'));
  vehicles.push(...placed('authoredVehicleIds'));
  const equipment=[...select('equipment',0),...placed('authoredEquipmentIds')];
  const encounters=select('encounters',0);
  const choices={weapons,equipment,vehicles,encounters};
  for(const kind of extractionCategories){
    const count=(pool.quantities??defaultExtractionQuantities)[kind];
    if(!Number.isInteger(count)||count<0||count>8) throw Error('Set each quantity from 0 to 8.');
    if(count>choices[kind].length) throw Error('Choose at least '+count+' '+kind+' for this pool.');
  }
  // Stock points use source coordinates. Editor placements use built-map coordinates.
  const occupied=new Set([...weapons,...vehicles,...equipment].map(point=>(point.row<0?'placed:':'stock:')+point.position.join(',')));
  if (occupied.size!==weapons.length+vehicles.length+equipment.length) throw Error('Choose separate loot and vehicle points.');
  return pool.quantities?{playerStarts,...choices}:{playerStarts,weapons,vehicles};
}

export function previewExtractionRoll(points:ExtractionPoints, random=Math.random, quantities=defaultExtractionQuantities):ExtractionPoints {
  const draw=(pool:ExtractionPoint[], count:number)=>{
    const options=pool.slice();
    const selected:ExtractionPoint[]=[];
    for(let i=0;i<count&&options.length;i++){
      const [point]=options.splice(Math.floor(random()*options.length),1);
      selected.push(point);
    }
    return selected;
  };
  return {playerStarts:draw(points.playerStarts,1),weapons:draw(points.weapons,quantities.weapons),vehicles:draw(points.vehicles,quantities.vehicles),
    ...(points.equipment&&{equipment:draw(points.equipment,quantities.equipment)}),
    ...(points.encounters&&{encounters:draw(points.encounters,quantities.encounters)})};
}
export function planRegion(region:AtlasRegion):LayoutRegion {
  return {regionId:region.id,cacheSha256:region.cacheSha256,cacheVersion:region.cacheVersion,bspIndex:region.bspIndex,mapName:region.mapName,bspName:region.bspName,minimum:[...region.minimum],maximum:[...region.maximum],translation:[0,0,0],yawDegrees:0};
}
export function addLayoutRegions(layout:MegaworldLayout|undefined|null,regions:AtlasRegion[]):MegaworldLayout {
  const next=layout?.regions.slice()??[],seen=new Set(next.map(r=>r.regionId));
  for(const region of regions)if(!seen.has(region.id)){next.push(planRegion(region));seen.add(region.id);}
  if(next.length>atlasRegionLimit)throw Error('The Atlas holds up to '+atlasRegionLimit+' region plans.');
  return {...layout,schemaVersion:1,regions:next};
}
/** Add already opened or user-imported maps without an installation scan. */
export function addOpenedAtlasBsp(layout:MegaworldLayout|null|undefined,map:MapInspection,bspIndex:number):MegaworldLayout {
  const part=map.mesh.parts?.[bspIndex];
  if(!part||!part.indexCount||part.indexStart<0||part.indexStart+part.indexCount>map.mesh.indices.length)
    throw Error('Choose a BSP with native collision geometry.');
  const minimum:Vec3=[Infinity,Infinity,Infinity],maximum:Vec3=[-Infinity,-Infinity,-Infinity];
  for(let at=part.indexStart;at<part.indexStart+part.indexCount;at++){
    const start=map.mesh.indices[at]*3;
    for(let axis=0;axis<3;axis++){
      const value=map.mesh.positions[start+axis];
      if(!Number.isFinite(value))throw Error('The selected BSP contains invalid native bounds.');
      minimum[axis]=Math.min(minimum[axis],value);
      maximum[axis]=Math.max(maximum[axis],value);
    }
  }
  const row:LayoutRegion={regionId:map.sha256+':'+bspIndex,cacheSha256:map.sha256,cacheVersion:map.header.version,
    bspIndex,mapName:map.header.name,bspName:part.name,minimum,maximum,translation:[0,0,0],yawDegrees:0};
  const regions=layout?.regions??[];
  if(regions.some(old=>old.regionId===row.regionId))return layout!;
  if(regions.length>=atlasRegionLimit)throw Error('The Atlas holds up to '+atlasRegionLimit+' region plans.');
  return {...layout,schemaVersion:1,regions:[...regions,row]};
}

/** Require an explicit edition when a map name has multiple source hashes. */
export function originalRegions(regions:AtlasRegion[]):{regions:AtlasRegion[];missing:string[]} {
  const result:AtlasRegion[]=[],missing:string[]=[];
  for(const name of originalMultiplayerMaps){const matches=regions.filter(r=>r.scenarioType===1&&r.bspIndex===0&&r.mapName.toLowerCase()===name);
    if(matches.length>1)throw Error('Choose one runtime or add individual source variants for '+name+'.');
    if(matches[0])result.push(matches[0]);else missing.push(name);
  }return {regions:result,missing};
}

const atlasRegionLimit = 128;
const stockCampaigns = [
  {name:'a30', title:'Halo', parts:2, anchor:'beavercreek', layer:'surface'},
  {name:'b30', title:'The Silent Cartographer', parts:2, anchor:'deathisland', layer:'surface'},
  {name:'c10', title:'343 Guilty Spark', parts:6, anchor:'b30', layer:'surface'},
  {name:'b40', title:'Assault on the Control Room', parts:13, anchor:'icefields', layer:'surface'},
  {name:'c40', title:'Two Betrayals', parts:13, anchor:'b40', layer:'surface'},
  {name:'d40', title:'The Maw', parts:10, anchor:'bloodgulch', layer:'surface'},
  {name:'a50', title:'Truth and Reconciliation', parts:4, anchor:'a30', layer:'surface'},
  {name:'c20', title:'The Library', parts:4, anchor:'c10', layer:'underground'},
  {name:'a10', title:'The Pillar of Autumn', parts:9, anchor:'boardingaction', layer:'sky'},
  {name:'d20', title:'Keyes', parts:5, anchor:'a50', layer:'sky'},
] as const;
export const originalCampaignNames = new Map<string, string>(stockCampaigns.map(row=>[row.name,row.title]));

function layoutBounds(regions: readonly LayoutRegion[]): [Vec3, Vec3] {
  const points = regions.flatMap(region => {
    const floor = region.minimum[2] + region.translation[2];
    const roof = region.maximum[2] + region.translation[2];
    return regionFootprint(region).flatMap(([x,y])=>[[x,y,floor],[x,y,roof]]);
  });
  const bounds = (extreme: (...values:number[])=>number): Vec3 =>
    [extreme(...points.map(point=>point[0])),extreme(...points.map(point=>point[1])),extreme(...points.map(point=>point[2]))];
  return [bounds(Math.min),bounds(Math.max)];
}

/** Place whole campaign caches near matching multiplayer terrain. The Atlas
 * stores their original local frames, including any stock in-mission overlap. */
export function addStockCampaignLayout(layout: MegaworldLayout, inventory: AtlasRegion[]): MegaworldLayout {
  const regions = [...layout.regions];
  if (!originalMultiplayerMaps.every(name=>regions.some(region=>region.bspIndex===0&&region.mapName===name))) {
    throw Error('Load the compact multiplayer layout before placing the campaigns.');
  }
  const candidates = inventory.filter(region=>region.scenarioType===0&&region.cacheVersion===13);
  const surface = regions.filter(region=>!region.campaign&&atlasLayer(region)==='surface');
  if(!surface.length) throw Error('Keep a surface region for the original campaigns.');
  const [groundMin,groundMax] = layoutBounds(surface);
  for (const mission of stockCampaigns) {
    const source = candidates.filter(region=>region.mapName.toLowerCase()===mission.name);
    const hashes = new Set(source.map(region=>region.cacheSha256));
    if(hashes.size!==1||source.length!==mission.parts||
        !Array.from({length:mission.parts},(_,index)=>index).every(index=>source.some(region=>region.bspIndex===index))) {
      throw Error('Scan one complete original MCC Halo 1 copy of '+mission.title+'.');
    }
    const hash = source[0].cacheSha256;
    const existing = regions.filter(region=>region.cacheSha256===hash);
    if (existing.length===source.length&&existing.every(region=>region.campaign)) continue;
    if (regions.some(region=>region.mapName.toLowerCase()===mission.name)) throw Error('Remove the separately placed BSPs of '+mission.title+' before placing the whole mission.');
    const anchor = regions.filter(region=>region.mapName===mission.anchor);
    const [nearMin,nearMax] = layoutBounds(anchor);
    const authored = source.slice().sort((a,b)=>a.bspIndex-b.bspIndex).map(planRegion);
    const [low,high] = layoutBounds(authored);
    const size = high.map((value,axis)=>value-low[axis]);
    const z = mission.layer==='sky' ? groundMax[2]+24-low[2] :
      mission.layer==='underground' ? groundMin[2]-24-high[2] :
      nearMin[2]-low[2];
    const center = [(nearMin[0]+nearMax[0]-size[0])/2,(nearMin[1]+nearMax[1]-size[1])/2];
    const occupied = regions.map(region=>layoutBounds([region]));
    let translation: Vec3 | undefined;
    // Try the four faces of the matching terrain before increasing the gap.
    for(const gap of [24,48,96,192,384,768,1536,3072,6144]) {
      const positions = [
        [nearMax[0]+gap,center[1]], [center[0],nearMax[1]+gap],
        [nearMin[0]-size[0]-gap,center[1]], [center[0],nearMin[1]-size[1]-gap],
      ];
      const spot = positions.find(([x,y])=>occupied.every(([min,max])=>
        x+size[0]+8<=min[0]||x>=max[0]+8||y+size[1]+8<=min[1]||y>=max[1]+8||
        z+high[2]+8<=min[2]||z+low[2]>=max[2]+8,
      ));
      if (spot) {
        translation = [spot[0]-low[0],spot[1]-low[1],z];
        break;
      }
    }
    if(!translation) throw Error('Find an open placement near '+mission.title+' in the Atlas.');
    const position = translation;
    regions.push(...authored.map(region=>({...region,campaign:true,translation:[...position] as Vec3,
      sky:mission.layer==='sky'||undefined,underground:mission.layer==='underground'||undefined})));
  }
  if(regions.length>atlasRegionLimit) throw Error('The Atlas holds up to '+atlasRegionLimit+' region plans.');
  return {...layout,regions};
}

interface StockCompactRegion {
  mapName: string;
  cacheSha256: string;
  hexSlot: number[];
  translation: number[];
  yawDegrees: number;
  surface?: string;
  roofClearance?: number;
  headingDegrees?: number;
}

/** Use the surveyed CE609 transforms, the built seed frame, and owned source identities. */
export function applyCompactStockLayout(layout: MegaworldLayout | null | undefined,
  inventory: AtlasRegion[], built: readonly LayoutRegion[] = [], includeElevation = false): MegaworldLayout {
  const stock: StockCompactRegion[] = stockCompactAtlas;
  const names = new Map(stock.map(row => [row.mapName, row.cacheSha256 + ':0']));
  const specs = new Map(stock.map(row => [row.cacheSha256 + ':0', row]));
  const owned = new Map(inventory.filter(row => row.cacheVersion === 609 && row.bspIndex === 0 && row.scenarioType === 1)
    .map(row => [row.id, planRegion(row)]));
  const saved = new Map(layout?.regions.map(row => [row.regionId, row]) ?? []);
  const unresolved = stock.filter(row => {
    const id = row.cacheSha256 + ':0';
    const source = owned.get(id) ?? saved.get(id);
    return !source || source.cacheVersion !== 609 || source.cacheSha256 !== row.cacheSha256 || source.bspIndex !== 0;
  });
  if (unresolved.length) throw Error('Scan the original Custom Edition maps. Missing ' + unresolved.map(row => row.mapName).join(', ') + '.');

  const canonical = stock.map((spec): LayoutRegion => {
    const id = spec.cacheSha256 + ':0';
    const source = owned.get(id) ?? saved.get(id)!;
    return {
      ...source, translation: [spec.translation[0], spec.translation[1], spec.translation[2]],
      yawDegrees: spec.yawDegrees, hexSlot: [spec.hexSlot[0], spec.hexSlot[1]],
      underground: spec.surface ? true : undefined,
      sky: undefined,
      surfaceAccess: spec.surface ? {
        surfaceRegionId: names.get(spec.surface)!,
        roofClearance: spec.roofClearance!,
        headingDegrees: spec.headingDegrees!,
      } : undefined,
    };
  });
  // Elevate stock maps before anchoring to the compiled frame. Custom regions keep their placement.
  const template = includeElevation ? arrangeAtlasLayers({schemaVersion:1, regions:canonical}, []).regions : canonical;
  const reference = built.find(region => specs.has(region.regionId));
  const referenceSpec = template.find(region => region.regionId === reference?.regionId);
  const yaw = reference && referenceSpec ? reference.yawDegrees - referenceSpec.yawDegrees : 0;
  const angle = yaw * Math.PI / 180;
  const rotate = ([x, y, z]: number[]): Vec3 => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle), z];
  const referenceOffset = referenceSpec && rotate(referenceSpec.translation);
  const origin: Vec3 = reference && referenceOffset ? [
    reference.translation[0] - referenceOffset[0],
    reference.translation[1] - referenceOffset[1],
    reference.translation[2] - referenceOffset[2],
  ] : [0, 0, 0];
  const stockRegions = template.map((region): LayoutRegion => {
    const [x, y, z] = rotate(region.translation);
    const access = region.surfaceAccess;
    return {
      ...region, translation: [origin[0] + x, origin[1] + y, origin[2] + z],
      yawDegrees: yaw + region.yawDegrees,
      surfaceAccess: access ? {
        ...access, headingDegrees: ((access.headingDegrees! + yaw + 180) % 360 + 360) % 360 - 180,
      } : undefined,
    };
  });
  for (const region of built) {
    const planned = stockRegions.find(item => item.regionId === region.regionId);
    if (planned && (planned.translation.some((axis, i) => Math.abs(axis - region.translation[i]) > 1e-5)
      || Math.abs(planned.yawDegrees - region.yawDegrees) > 1e-5)) {
      throw Error('The compact layout would move compiled ' + region.mapName + '. Keep its Atlas placement or load the compact layout in another project.');
    }
  }
  const extra = (layout?.regions ?? []).filter(region => !specs.has(region.regionId));
  if (stockRegions.length + extra.length > atlasRegionLimit) throw Error('The Atlas holds up to '+atlasRegionLimit+' region plans.');
  if (extra.some(region => region.hexSlot && stockRegions.some(stockRegion =>
    stockRegion.hexSlot![0] === region.hexSlot![0] && stockRegion.hexSlot![1] === region.hexSlot![1]))) {
    throw Error('A custom region occupies a stock hex slot. Move it before loading the compact stock layout.');
  }
  return {...layout,schemaVersion:1,regions:[...stockRegions,...extra]};
}

export type AtlasLayer = 'surface' | 'sky' | 'underground';
export function atlasLayer(region: LayoutRegion): AtlasLayer {
  return region.sky ? 'sky' : region.underground ? 'underground' : 'surface';
}

export function setAtlasLayer(layout: MegaworldLayout, regionId: string, layer: AtlasLayer): MegaworldLayout {
  const selected=layout.regions.find(row=>row.regionId===regionId);
  return {...layout,regions:layout.regions.map(region=>{
    if(region.regionId===regionId||(selected?.campaign&&region.campaign&&region.cacheSha256===selected.cacheSha256))return {
      ...region,sky:layer==='sky'||undefined,underground:layer==='underground'||undefined,
      surfaceAccess:layer==='underground'?region.surfaceAccess:undefined,
    };
    return layer!=='surface'&&region.surfaceAccess?.surfaceRegionId===regionId
      ? {...region,surfaceAccess:undefined} : region;
  })};
}

/** Preserve surveyed frames and roof links. Pack new fleets horizontally before
 * separating their world Z bands. This changes Atlas plans, never a map cache. */
export function arrangeAtlasLayers(layout: MegaworldLayout, fixed: readonly LayoutRegion[]): MegaworldLayout {
  const pinned = new Map(fixed.map(region=>[region.regionId,region]));
  const unplaced = layout.regions.some(region=>!region.campaign&&!region.hexSlot&&!region.surfaceAccess);
  const classified = layout.regions.map(region=>{
    if(pinned.has(region.regionId))return region;
    const name=region.mapName.toLowerCase();
    const stock = stockCompactAtlas.find(row=>row.mapName===name&&row.cacheSha256===region.cacheSha256);
    if(stock&&['boardingaction','carousel'].includes(name)&&!region.sky)
      return {...region,sky:true,underground:undefined,surfaceAccess:undefined};
    if(!region.hexSlot&&atlasLayer(region)==='surface'&&stock?.surface)return {...region,underground:true};
    return region;
  });
  const byId = new Map(classified.map(region=>[region.regionId,region]));
  const layers = ['surface','sky','underground'] as const;
  for(const [layerIndex,layer] of layers.entries()){
      const movedToSky = layer==='sky' && classified.some((region,index)=>region.sky&&!layout.regions[index].sky);
      if(!unplaced&&!movedToSky)continue;
      // Reviewed access pairs retain their relative footprint. Move the room
      // with its surface below, using exactly the previous native Z clearance.
      const group=classified.filter(region=>!region.campaign&&atlasLayer(region)===layer&&!region.surfaceAccess);
      if(!group.length)continue;
      const anchor=group.find(region=>pinned.has(region.regionId))??group[0];
      const placed=spreadLayout({schemaVersion:1,regions:group},anchor.regionId).regions;
      const origin=placed.find(region=>region.regionId===anchor.regionId)!;
      for(const region of placed)byId.set(region.regionId,{
        ...region,hexSlot:[region.hexSlot![0]+layerIndex*20,region.hexSlot![1]],
        translation:[region.translation[0]+anchor.translation[0]-origin.translation[0],
          region.translation[1]+anchor.translation[1]-origin.translation[1],region.translation[2]],
      });
  }
  if(unplaced) {
    for(const room of classified){
      const access=room.surfaceAccess;
      if(!access)continue;
      const oldSurface=classified.find(region=>region.regionId===access.surfaceRegionId)!;
      const surface=byId.get(access.surfaceRegionId)!;
      const [x,y,z]=room.translation;
      byId.set(room.regionId,{...room,hexSlot:undefined,translation:[
        x+surface.translation[0]-oldSurface.translation[0],y+surface.translation[1]-oldSurface.translation[1],z,
      ]});
    }
  }
  const placed=[...byId.values()];
  for(const region of placed){
    const locked=pinned.get(region.regionId);
    if(locked&&(region.translation.some((axis,i)=>Math.abs(axis-locked.translation[i])>1e-5)
      ||region.yawDegrees!==locked.yawDegrees))
      throw Error('Layering would move compiled '+region.mapName+'. Keep its current placement.');
  }
  const surface=placed.filter(region=>atlasLayer(region)==='surface');
  if(!surface.length)throw Error('Keep at least one ground-level region.');
  const top = Math.max(...surface.map(region=>region.maximum[2]+region.translation[2]));
  const bottom = Math.min(...surface.map(region=>region.minimum[2]+region.translation[2]));
  const clearance=16;
  const regions=placed.map((region):LayoutRegion=>{
    if(pinned.has(region.regionId)||region.campaign||region.surfaceAccess||atlasLayer(region)==='surface')return region;
    const [x,y,z]=region.translation;
    const height = region.sky ? Math.max(z,top+clearance-region.minimum[2]) :
      Math.min(z,bottom-clearance-region.maximum[2]);
    return {...region,translation:[x,y,height]};
  });
  if(regions.some(region=>region.translation.some(value=>!Number.isFinite(value)||Math.abs(value)>1_000_000)))
    throw Error('These layers exceed the supported layout range.');
  const oldClashes = new Set(overlappingRegions(layout.regions).map(pair=>pair.join('|')));
  if(overlappingRegions(regions).some(pair=>!oldClashes.has(pair.join('|'))))
    throw Error('This layering would overlap two regions. Separate the conflicting plans first.');
  return {...layout,regions};
}

function linkedSurface(a: LayoutRegion, b: LayoutRegion): boolean {
  return Boolean(a.underground && !b.underground && !b.sky && a.surfaceAccess?.surfaceRegionId === b.regionId);
}

export function atlasAdjacentRegions(regions: readonly LayoutRegion[], base: LayoutRegion): LayoutRegion[] {
  const slot=base.hexSlot;
  return regions.filter(region=>{
    if(base.campaign||region.campaign)return false;
    if(linkedSurface(base,region)||linkedSurface(region,base))return true;
    if(atlasLayer(base)!==atlasLayer(region)||!slot||!region.hexSlot)return false;
    const q=region.hexSlot[0]-slot[0],r=region.hexSlot[1]-slot[1];
    return Math.max(Math.abs(q),Math.abs(r),Math.abs(q+r))===1;
  });
}

/** Keep the solver's full precision when applying its verified boundary alignment. */
export function alignAtlasDonor(layout:MegaworldLayout,base:LayoutRegion,donor:LayoutRegion,
  translation:Vec3,yawDegrees:number,origin=base,carryRooms=false):MegaworldLayout {
  if(!atlasAdjacentRegions(layout.regions,base).some(row=>row.regionId===donor.regionId))
    throw Error('Arrange both sources as neighboring Atlas regions first.');
  const angle=origin.yawDegrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const [x,y,z]=translation;
  const position:Vec3=[origin.translation[0]+c*x-s*y,origin.translation[1]+s*x+c*y,origin.translation[2]+z];
  return {...layout,regions:layout.regions.map(region=>{
    if(region.regionId===donor.regionId)return {...region,translation:position,yawDegrees:origin.yawDegrees+yawDegrees};
    if(!carryRooms||!linkedSurface(region,donor))return region;
    return {...region,translation:region.translation.map((n,i)=>n+(position[i]-donor.translation[i])) as Vec3};
  })};
}

export function applyAtlasSurfaceAccess(layout: MegaworldLayout, interiorId: string, surfaceId: string,
  roofClearance: number, translationZ: number, headingDegrees: number): MegaworldLayout {
  const interior=layout.regions.find(region=>region.regionId===interiorId);
  const surface=layout.regions.find(region=>region.regionId===surfaceId);
  if(!interior?.underground||!surface||surface.underground||surface.sky||!Number.isFinite(roofClearance)
      ||roofClearance<0.1||roofClearance>64||!Number.isFinite(translationZ)||Math.abs(translationZ)>1_000_000
      ||!Number.isFinite(headingDegrees)||Math.abs(headingDegrees)>180){
    throw Error('Choose a surface region, supported roof clearance and passage heading.');
  }
  return {...layout,regions:layout.regions.map(region=>region===interior?{
    ...region,translation:[region.translation[0],region.translation[1],translationZ],
    surfaceAccess:{surfaceRegionId:surfaceId,roofClearance,headingDegrees},
  }:region)};
}

export function regionFootprint(r:LayoutRegion):[number,number][] {
  const angle=r.yawDegrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  return [[r.minimum[0],r.minimum[1]],[r.maximum[0],r.minimum[1]],[r.maximum[0],r.maximum[1]],[r.minimum[0],r.maximum[1]]].map(([x,y])=>[x*c-y*s+r.translation[0],x*s+y*c+r.translation[1]]);
}
/** Coarse cover candidates for placement review. The source bounds do not measure terrain thickness. */
export function atlasCoveringRegions(regions:LayoutRegion[],interior:LayoutRegion):LayoutRegion[] {
  const footprint=regionFootprint(interior);
  const roof=interior.maximum[2]+interior.translation[2];
  return regions.filter(surface=>{
    if(surface.underground||surface.sky||surface.regionId===interior.regionId||surface.maximum[2]+surface.translation[2]<=roof)return false;
    const angle=-surface.yawDegrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
    return footprint.every(([worldX,worldY])=>{
      const x=worldX-surface.translation[0],y=worldY-surface.translation[1];
      const localX=x*c-y*s,localY=x*s+y*c;
      return localX>=surface.minimum[0]&&localX<=surface.maximum[0]&&localY>=surface.minimum[1]&&localY<=surface.maximum[1];
    });
  });
}

/** Rotated source bounds only: overlaps are candidates, never collision/seam proof. */
export function overlappingRegions(regions:LayoutRegion[]):[string,string][] {
  const polygons=regions.map(regionFootprint),result:[string,string][]=[];
  for(let a=0;a<regions.length;a++)for(let b=a+1;b<regions.length;b++){
    const ra=regions[a],rb=regions[b];
    if(ra.campaign&&rb.campaign&&ra.cacheSha256===rb.cacheSha256)continue;
    if(ra.minimum[2]+ra.translation[2]>=rb.maximum[2]+rb.translation[2]||rb.minimum[2]+rb.translation[2]>=ra.maximum[2]+ra.translation[2])continue;
    const p=polygons[a],q=polygons[b];let separate=false;
    for(const poly of [p,q])for(let i=0;i<4;i++){const u=poly[i],v=poly[(i+1)%4],normal=[u[1]-v[1],v[0]-u[0]];
      if(Math.hypot(...normal)<1e-9)continue;
      const project=(r:number[])=>r[0]*normal[0]+r[1]*normal[1],x=p.map(project),y=q.map(project);
      if(Math.max(...x)<=Math.min(...y)||Math.max(...y)<=Math.min(...x))separate=true;
    }if(!separate)result.push([regions[a].regionId,regions[b].regionId]);
  }return result;
}

/** Hexagonal planning rings preserve each source's dimensions and orientation.
 * Bounds are only a placement proxy; terrain blends/caves require native rebuild. */
export function spreadLayout(layout:MegaworldLayout,centerId=layout.regions[0]?.regionId):MegaworldLayout {
  const sizes=layout.regions.map(r=>{const p=regionFootprint(r);return [Math.min(...p.map(v=>v[0])),Math.min(...p.map(v=>v[1])),Math.max(...p.map(v=>v[0])),Math.max(...p.map(v=>v[1]))];});
  const order=layout.regions.map((r,i)=>i).sort((a,b)=>Number(layout.regions[b].regionId===centerId)-Number(layout.regions[a].regionId===centerId));
  const slots:[number,number][]=[[0,0]];
  for(let radius=1;slots.length<layout.regions.length;radius++){
    const ring:[number,number][]=[];for(let q=-radius;q<=radius;q++)for(let r=-radius;r<=radius;r++)if(Math.max(Math.abs(q),Math.abs(r),Math.abs(q+r))===radius)ring.push([q,r]);
    ring.sort((a,b)=>Math.atan2(a[1],a[0]+a[1]/2)-Math.atan2(b[1],b[0]+b[1]/2));slots.push(...ring);
  }
  const positions=new Map(order.map((index,i)=>[index,slots[i]]));
  const rows=new Map<number,number[]>();
  for(const [index,[,row]] of positions){
    const members=rows.get(row)??[];
    members.push(index);
    rows.set(row,members);
  }
  const strip=2;
  const centers=new Map<number,[number,number]>();
  let y=0;
  for(const [row,members] of [...rows].sort(([a],[b])=>a-b)){
    members.sort((a,b)=>positions.get(a)![0]-positions.get(b)![0]);
    const widths=members.map(i=>Math.max(1,sizes[i][2]-sizes[i][0]));
    const height=Math.max(1,...members.map(i=>sizes[i][3]-sizes[i][1]));
    let x=-(widths.reduce((total,width)=>total+width,0)+strip*(members.length-1))/2;
    members.forEach((i,column)=>{
      centers.set(i,[x+widths[column]/2,y+height/2]);
      x+=widths[column]+strip;
    });
    y+=height+strip;
  }
  const [originX,originY]=centers.get(order[0])??[0,0];
  const regions=layout.regions.map((r,i)=>{
    const [x,y]=centers.get(i)!;
    const [left,bottom,right,top]=sizes[i];
    return {...r,hexSlot:positions.get(i)!,translation:[
      r.translation[0]+x-originX-(left+right)/2,
      r.translation[1]+y-originY-(bottom+top)/2,
      r.translation[2],
    ] as Vec3};
  });
  const moved=new Map(regions.map((region,index)=>[region.regionId,index]));
  const attached=regions.map((region,index):LayoutRegion=>{
    const parent=region.surfaceAccess&&moved.get(region.surfaceAccess.surfaceRegionId);
    if(parent===undefined||!linkedSurface(region,regions[parent]))return region;
    const original=layout.regions[index].translation;
    const before=layout.regions[parent].translation,after=regions[parent].translation;
    return {...region,translation:[original[0]+after[0]-before[0],original[1]+after[1]-before[1],original[2]]};
  });
  if(attached.some(r=>r.translation.some(n=>!Number.isFinite(n)||Math.abs(n)>1000000)))throw Error('These bounds exceed the supported layout range. Arrange them individually.');
  return {...layout,schemaVersion:1,regions:attached};
}
