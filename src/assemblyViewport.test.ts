import {describe,it,expect} from 'vitest';
import {assemblyMaterialOwner,paintTerrainJoin,assemblyViewportSource,assemblyBounds,currentAssemblyPreview,currentAssemblyDraftPreview} from './assemblyViewport';
import type {OpenProject,MapInspection,MeshData,SceneObject} from './types';
import {assemblySignature} from './bspAssembly';
import type {BspAssembly} from './bspAssembly';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {matchesSourceTag} from './editor';
import AssemblyMaterialSource from './components/AssemblyMaterialSource';
import type {ViewportLibraryControls} from './components/ViewportAssetLibrary';

const sha='a'.repeat(64);
function fixture(){
 const mesh:MeshData={label:'actual BSP',source:'halo-bsp',positions:[0,0,0,2,0,0,0,2,0,4,4,1],indices:[0,1,2,1,2,3],uvs:[0,0,1,0,0,1,1,1],lightmapUvs:[0,0,1,0,0,1,1,1],parts:[{name:'first',indexStart:0,indexCount:3},{name:'second',indexStart:3,indexCount:3}],materialRanges:[{shaderTagId:11,bspIndex:0,lightmapIndex:0,lightmapPage:0,lightmapBitmapTagId:20,hasLightmapUvs:true,indexStart:0,indexCount:3},{shaderTagId:12,bspIndex:1,lightmapIndex:1,lightmapPage:3,lightmapBitmapTagId:21,hasLightmapUvs:true,indexStart:3,indexCount:3}]};
 const inspection={sha256:sha,header:{version:609},mesh,renderMesh:mesh,tags:[{id:1,class:'sbsp',path:'levels/test/first'},{id:2,class:'sbsp',path:'levels/test/second'}],objects:[],modelMeshes:{}} as unknown as MapInspection;
 const source={sha256:sha,cacheVersion:609,resourceSha256:{'bitmaps.map':'b'.repeat(64)}};
 const open={project:{id:'independent-preview',source},inspection} as unknown as OpenProject;
 const plan={donorSource:source,donorBspIndex:1,includeDonorScenery:false,translation:[10,20,2],yawDegrees:90} as unknown as BspAssembly;
 return {open,plan,mesh};
}
describe('shared native assembly viewport',()=>{
 it('retains exact donor indices, UVs, material IDs and BSP-local lightmap pages',()=>{const {open,plan,mesh}=fixture(),view=assemblyViewportSource(open,plan);expect(view.terrain.indices).toEqual([1,2,3]);expect(view.terrain.uvs).toBe(mesh.uvs);expect(view.terrain.lightmapUvs).toBe(mesh.lightmapUvs);expect(view.terrain.materialRanges).toEqual([{...mesh.materialRanges![1],indexStart:0}]);expect(view.surfaces[0].tagId).toBe(2);expect(view.surfaces[0].project.id).toBe('independent-preview');expect(view.surfaces[0].project.source?.resourceSha256).toEqual(open.project.source?.resourceSha256);});
 it('refuses another source, format, missing BSP or ambiguous datum instead of borrowing the base map',()=>{const {open,plan}=fixture();expect(()=>assemblyViewportSource({...open,inspection:{...open.inspection!,sha256:'f'.repeat(64)}},plan)).toThrow(/revision/);expect(()=>assemblyViewportSource(open,{...plan,donorBspIndex:2})).toThrow(/unavailable/);expect(()=>assemblyViewportSource({...open,inspection:{...open.inspection!,tags:[...open.inspection!.tags,{...open.inspection!.tags[1],id:3}]}},plan)).toThrow(/ambiguous/);});
 it('transforms only the view bounds with Halo Z up and never stretches native UVs or mutates the donor',()=>{const {open,plan,mesh}=fixture(),before=JSON.stringify(open),view=assemblyViewportSource(open,plan),bounds=assemblyBounds(view.terrain,plan.translation,plan.yawDegrees);expect(bounds.min[0]).toBeCloseTo(6);expect(bounds.max[0]).toBeCloseTo(10);expect(bounds.min[1]).toBeCloseTo(20);expect(bounds.max[1]).toBeCloseTo(24);expect(bounds.min[2]).toBe(2);expect(bounds.max[2]).toBe(3);expect(JSON.stringify(open)).toBe(before);expect(view.terrain.positions).toBe(mesh.positions);});
 it('does not silently show every BSP when selection or geometry is invalid',()=>{const {mesh}=fixture();expect(()=>assemblyBounds({...mesh,indices:[900]},[0,0,0],0)).toThrow(/index/);expect(()=>assemblyBounds(mesh,[Infinity,0,0],0)).toThrow(/transform/);});
 it('reports collision-only fallback and multi-BSP scenery limits explicitly',()=>{const {open,plan}=fixture();expect(assemblyViewportSource({...open,inspection:{...open.inspection!,renderMesh:null}},plan).warning).toMatch(/collision/);expect(assemblyViewportSource(open,{...plan,includeDonorScenery:true}).warning).toMatch(/multi-BSP/);});
 it('includes only supported visible scenery, deduplicates models and preserves native object transforms',()=>{const {open,plan,mesh}=fixture();open.inspection!.mesh={...mesh,parts:[mesh.parts![0]]};open.inspection!.renderMesh=open.inspection!.mesh;open.inspection!.tags.push({id:30,class:'scen',path:'scenery/rock'} as never);const object={id:'rock1',tagId:30,kind:'Scenery',position:[1,2,3],rotation:[.2,0,0],scale:[1,1,1],visible:true} as SceneObject;open.inspection!.objects=[object,{...object,id:'rock2'},{...object,id:'hidden',visible:false},{...object,id:'vehicle',tagId:31,kind:'Vehicle'}];open.inspection!.modelMeshes={30:mesh};const view=assemblyViewportSource(open,{...plan,donorBspIndex:0,includeDonorScenery:true});expect(view.placements.map(o=>o.id)).toEqual(['rock1','rock2']);expect(view.placements[0].position).toBe(object.position);expect(view.surfaces.map(s=>s.tagId)).toEqual([1,30]);const gameplay=assemblyViewportSource(open,{...plan,donorBspIndex:0,includeDonorScenery:true},true);expect(gameplay.placements.map(o=>o.id)).toEqual(['rock1','rock2','vehicle']);});
});


describe('native render labels versus scenario references',()=>{
 it('uses scenario-ordered identities when the real render parts are generically numbered',()=>{const {open,plan,mesh}=fixture();open.inspection!.renderMesh={...mesh,parts:mesh.parts!.map((part,i)=>({...part,name:'BSP '+(i+1)}))};const view=assemblyViewportSource(open,plan);expect(view.surfaces[0].tagId).toBe(2);expect(view.terrain.indices).toEqual([1,2,3]);expect(view.terrain.materialRanges![0].shaderTagId).toBe(12);});
 it('prefers exact native paths over duplicate basenames and refuses a missing scenario reference',()=>{const {open,plan,mesh}=fixture();open.inspection!.mesh={...mesh,parts:mesh.parts!.map((part,i)=>({...part,name:i===1?'levels\\test\\second':part.name}))};open.inspection!.tags.push({id:3,class:'sbsp',path:'different/second'} as never);expect(assemblyViewportSource(open,plan).surfaces[0].tagId).toBe(2);open.inspection!.mesh.parts![1].name='levels/missing/second';expect(()=>assemblyViewportSource(open,plan)).toThrow(/unavailable/);});
});

it('accepts joined source geometry only for the exact project, source, donor and current assembly',()=>{
 const {open,plan,mesh}=fixture();const project={...open.project,bspAssembly:plan},preview={projectId:project.id,sourceSha256:sha,donorSha256:sha,assembly:plan,surfaces:[{source:0,mesh}]};
 expect(currentAssemblyPreview(project,preview)).toBe(preview);
 expect(currentAssemblyPreview({...project,id:'another-map'},preview)).toBeUndefined();
 expect(currentAssemblyPreview(project,{...preview,donorSha256:'b'.repeat(64)})).toBeUndefined();
 expect(currentAssemblyPreview({...project,bspAssembly:{...plan,translation:[99,0,0]}},preview)).toBeUndefined();
 expect(currentAssemblyPreview(project,undefined)).toBeUndefined();
});

it('retains native f32 route dimensions across a real JSON response',()=>{
 const {open,plan,mesh}=fixture();const local={...plan,tunnelWidth:2,tunnelHeight:1.6,infantryTunnel:{points:[[0,0,0],[10,3,0]] as [number,number,number][],width:2,height:1.6,shaderPath:'fixture/stone'}};
 const project={...open.project,bspAssembly:local},preview={projectId:project.id,sourceSha256:sha,donorSha256:sha,assembly:JSON.parse(JSON.stringify({...local,tunnelHeight:Math.fround(1.6),infantryTunnel:{...local.infantryTunnel,height:Math.fround(1.6)}})),surfaces:[{source:0,mesh}]};
 expect(currentAssemblyPreview(project,preview)).toBe(preview);
 expect(currentAssemblyPreview({...project,bspAssembly:{...local,tunnelHeight:1.61}},preview)).toBeUndefined();
});

it('unsaved seam previews remain fenced by the current saved revision and donor owner',()=>{
 const {open,plan,mesh}=fixture(),project={...open.project,bspAssembly:plan},draft={...plan,tunnelWidth:4},preview={projectId:project.id,sourceSha256:sha,donorSha256:sha,assembly:draft,surfaces:[{source:0,mesh}]};
 expect(currentAssemblyPreview(project,preview)).toBeUndefined();expect(currentAssemblyDraftPreview(project,draft,assemblySignature(plan),preview)).toBe(preview);
 expect(currentAssemblyDraftPreview({...project,bspAssembly:{...plan,yawDegrees:2}},draft,assemblySignature(plan),preview)).toBeUndefined();
 expect(currentAssemblyDraftPreview(project,{...draft,donorProjectId:'different'},assemblySignature(plan),preview)).toBeUndefined();
});

it('admits an uncommitted first plan and rejects it after the current project changes',()=>{
 const {open,plan,mesh}=fixture();
 const saved={...plan,separateNativeBsps:true,baseBspIndex:1};
 const project={...open.project,bspAssembly:saved};
 const first={...saved,baseBspIndex:0};
 const preview={projectId:project.id,sourceSha256:sha,donorSha256:sha,assembly:first,surfaces:[{source:0,mesh}],retainsBase:true};
 expect(assemblySignature(first)).toBe(assemblySignature({...first,baseBspIndex:undefined}));
 expect(currentAssemblyPreview(project,preview)).toBeUndefined();
 const empty={...project,bspAssembly:undefined};
 expect(currentAssemblyDraftPreview(empty,first,assemblySignature(null),preview)).toBe(preview);
 expect(currentAssemblyDraftPreview(project,first,assemblySignature(null),preview)).toBeUndefined();
 expect(currentAssemblyDraftPreview(project,saved,assemblySignature(saved),preview)).toBeUndefined();
});

function materialPair(){
 const {open,plan}=fixture();
 const shader={id:3939436889,class:'senv',path:'levels/test/sidewinder/shaders/sidewinder ice',references:[{label:'Base map',class:'bitm',targetId:24}]};
 open.inspection!.tags.push(shader as never,{id:24,class:'bitm',path:'levels/test/sidewinder/bitmaps/ice'} as never);
 open.inspection!.renderMesh!.materialRanges![1].shaderTagId=shader.id;
 const joined={...plan,donorProjectId:'saved-ice',donorTitle:'Sidewinder',baseBspIndex:1,
   terrainSeam:{baseShaderPath:'original-ground',donorShaderPath:'original-ice',bankHeight:3,shoulderWidth:6}};
 const source=assemblyViewportSource(open,joined);
 const donor={...open,project:{...open.project,id:joined.donorProjectId}};
 const base=structuredClone(donor);
 base.project.id='saved-ground';
 base.project.source!.sha256=base.inspection!.sha256='b'.repeat(64);
 base.inspection!.tags[2].path='levels/test/timberland/shaders/timberland_ground';
 const owner=assemblyMaterialOwner(source,joined,shader.id)!;
 return {source,joined,donor,base,owner};
}

it('routes identical shader numbers to the saved source, never to the host or temporary texture document',()=>{
 const {source,joined,donor,base,owner}=materialPair();
 expect(owner).toMatchObject({tagId:3939436889,projectId:'saved-ice',sha256:sha,tagClass:'senv'});
 expect(matchesSourceTag(donor,owner)).toBe(true);
 expect(matchesSourceTag(base,owner)).toBe(false);
 expect(matchesSourceTag(source.open,owner)).toBe(false);
 expect(matchesSourceTag(donor,{...owner,path:base.inspection!.tags[2].path})).toBe(false);
 expect(matchesSourceTag(donor,{...owner,tagClass:'bitm'})).toBe(false);
 expect(matchesSourceTag({...donor,inspection:base.inspection},owner)).toBe(false);
 expect(assemblyMaterialOwner(source,joined,24)).toBeNull();
 expect(assemblyMaterialOwner(source,{...joined,donorSource:base.project.source!},owner.tagId)).toBeNull();
});

it('shows the preserved material, follows its own bitmap and protects a changed donor',()=>{
 const {source,joined,donor,owner,base}=materialPair();
 const markup=(map?:OpenProject)=>renderToStaticMarkup(createElement(AssemblyMaterialSource,{
   plan:joined,source,selection:owner,library:{documents:map?[{id:owner.projectId,history:{current:map.project,dirty:true},inspection:map.inspection}]:[]} as unknown as ViewportLibraryControls,
 }));
 expect(markup()).toContain('Open source material');
 const opened=markup(donor);
 expect(opened).toContain('unsaved edits');
 expect(opened).toContain(owner.path);
 expect(opened).toContain('sidewinder/bitmaps/ice');
 expect(opened).not.toContain('timberland_ground');
 expect(markup(base)).not.toContain('Open source material');
 expect(markup(base)).toContain('Reconnect the original');
});

it('stages independent ground and ice projections on one crossing and rejects a stale or wrong-side pick',()=>{
 const {source,joined,base,owner}=materialPair();
 const before=JSON.stringify(joined);
 const baseOwner={...owner,projectId:base.project.id,sha256:base.inspection!.sha256,path:base.inspection!.tags[2].path};
 const changed=paintTerrainJoin(joined,source,owner)!;
 expect(changed.terrainSeam).toEqual({...joined.terrainSeam,donorShaderPath:owner.path});
 expect(paintTerrainJoin(changed,source,owner)).toBe(changed);
 const both=paintTerrainJoin(changed,base,baseOwner)!;
 expect(both.terrainSeam).toEqual({...changed.terrainSeam,baseShaderPath:baseOwner.path});
 expect(assemblySignature(both)).not.toEqual(assemblySignature(changed));
 expect(paintTerrainJoin(joined,base,owner)).toBeNull();
 expect(paintTerrainJoin(joined,source,baseOwner)).toBeNull();
 expect(paintTerrainJoin({...joined,donorBspIndex:0},source,owner)).toBeNull();
 expect(paintTerrainJoin({...joined,terrainSeam:undefined},source,owner)).toBeNull();
 expect(paintTerrainJoin(joined,source,{...owner,sha256:'f'.repeat(64)})).toBeNull();
 expect(JSON.stringify(joined)).toBe(before);
});
