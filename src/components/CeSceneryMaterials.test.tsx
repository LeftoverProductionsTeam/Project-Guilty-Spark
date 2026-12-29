import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { copyTexture } from '../haloDds';
import type { Asset, Tag, Project } from '../types';
import CeSceneryMaterials from './CeSceneryMaterials';

const asset: Asset = {
  id:'cliff', name:'Cliff.obj', path:'Cliff.obj', kind:'obj', sha256:'a'.repeat(64),
  vertices:3000, triangles:4097, hasUvs:true, materials:['Rock'],
};
const props = {
  asset, shaders:new Map(), textures:{}, textured:true, disabled:false, setupRequired:false, assign:()=>{},
};

it('shows a single restore action only for recoverable materials',()=>{
  const panel=(count:number)=>renderToStaticMarkup(
    <CeSceneryMaterials {...props} restore={{count,apply:()=>{}}}/>);
  expect(panel(0)).not.toContain('Restore 0');
  expect(panel(1)).toContain('Restore 1 saved material');
});

it('offers fill only for missing slots with a usable assignment',()=>{
  const panel=(paths:Record<string,string>,shaders=props.shaders)=>renderToStaticMarkup(
    <CeSceneryMaterials {...props} shaders={shaders} paths={paths} asset={{...asset,materials:['Rock','Wall','Base']}}/>);
  expect(panel({Rock:'props/stone'})).toContain('Fill 2 unassigned');
  expect(panel({},new Map())).not.toContain('Fill ');
  expect(panel({Rock:'props/stone'},new Map([['props/stone',null]]))).not.toContain('Fill ');
  expect(panel({Rock:'props/stone',Wall:'props/metal',Base:'props/metal'})).not.toContain('Fill ');
});

it('offers a local DDS without a clipboard only for compatible placement edits',()=>{
  const panel=(model:Asset,replaceTexture?:()=>Promise<void>)=>renderToStaticMarkup(
    <CeSceneryMaterials {...props} paths={{}} asset={model} replaceTexture={replaceTexture}/>);
  const apply=async()=>{};
  const label='Choose DDS for this placement';
  const html=panel(asset,apply);
  expect(html).toContain(label);
  expect(html).not.toContain('Apply texture to');
  const shared=renderToStaticMarkup(<CeSceneryMaterials {...props} asset={asset} paths={{}} replaceTexture={apply} placementIds={['a','b']}/>);
  expect(shared).toContain('All 2 placements of this model');
  expect(shared).toContain(label);
  expect(html).toContain('accept=".dds"');
  expect(html).not.toContain('Use copied texture on this placement');
  expect(panel(asset)).not.toContain(label);
  expect(panel({...asset,hasUvs:false},apply)).not.toContain(label);
  const multi=panel({...asset,materials:['Rock','Grass']},apply);
  expect(multi).toContain('Material to replace');
  expect(multi).toContain('Choose a material');
  expect(multi).toContain('disabled="">'+label);
  const linked=renderToStaticMarkup(<CeSceneryMaterials {...props} asset={{...asset,materials:['Rock','Grass']}}
    paths={{Rock:'scenery/spark_art/gs_a_art_3',Grass:'scenery/spark_art/gs_a_art_4'}} replaceTexture={apply}/>);
  expect(linked).toContain('Texture for Rock, Grass');
});

it('offers copied artwork only for resolved map materials and keeps the preview reversible',()=>{
  const image=new File([new Uint8Array(128)],'sign.dds');
  const tag={id:22,class:'soso',path:'sign'} as Tag;
  const load=vi.fn(),clear=vi.fn();
  function panel(shader:Tag|null,file?:File){
    return renderToStaticMarkup(<CeSceneryMaterials {...props} paths={{Rock:'sign'}}
      shaders={new Map([['sign',shader]])} localPreview={()=>({file,load,clear})}/>);
  }
  copyTexture(image);
  try {
    expect(panel(null)).not.toContain('Preview copied texture');
    expect(panel(tag)).toContain('Preview copied texture');
    expect(panel(tag,image)).toContain('Clear preview');
    expect(panel(tag,image)).not.toContain('Preview copied texture');
    copyTexture(null);
    expect(panel(tag,image)).toContain('Clear preview');
    expect(panel(tag)).not.toContain('Clear preview');
    expect(load).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  } finally { copyTexture(null); }
});

it('shows the exact shared bitmap for native review only with an active preview and eligible source',()=>{
  const shader={id:22,class:'soso',path:'sign',fields:[
    {kind:'reference',key:'shader-base-bitmap',targetClass:'bitm',value:33}
  ]} as Tag;
  const bitmap={id:33,class:'bitm',path:'signs/blue'} as Tag;
  const review={project:{id:'ce',tagEdits:[]} as unknown as Project,tags:[shader,bitmap],dirty:false,epoch:1};
  const image=new File([new Uint8Array(128)],'sign.dds');
  const panel=(eligible:boolean,file?:File)=>renderToStaticMarkup(<CeSceneryMaterials {...props}
    shaders={new Map([['sign',shader]])} paths={{Rock:'sign'}}
    nativeReview={eligible?review:undefined} localPreview={()=>({file,load:vi.fn(),clear:vi.fn()})}/>);
  expect(panel(true,image)).toContain('Shared bitmap · signs/blue');
  expect(panel(true,image)).toContain('Replace artwork in native build');
  expect(panel(false,image)).not.toContain('Replace artwork in native build');
  expect(panel(true)).not.toContain('Replace artwork in native build');
});

it('keeps saved artwork available without reading or applying it during selection',()=>{
  const read=vi.fn();
  const panel=renderToStaticMarkup(<CeSceneryMaterials {...props} readArtwork={read}/>);
  expect(panel).toContain('Copy saved model texture');
  expect(panel).not.toContain('Use saved texture in CE build');
  const eligible=renderToStaticMarkup(<CeSceneryMaterials {...props} readArtwork={read} artworkDigest={'a'.repeat(64)}/>);
  expect(eligible).toContain('Use saved texture in CE build');
  const assigned=renderToStaticMarkup(<CeSceneryMaterials {...props} artworkDigest={'a'.repeat(64)}
    paths={Object.fromEntries(props.asset.materials.map(name=>[name,'scenery/spark_art/gs_'+'a'.repeat(32)+'_art']))}/>);
  expect(assigned).toContain('Using saved texture');
  expect(assigned).toContain('selected="">Saved model texture · Separate CE material');
  expect(assigned).not.toContain('Shader path for Rock');
  expect(read).not.toHaveBeenCalled();
  expect(renderToStaticMarkup(<CeSceneryMaterials {...props}/>)).not.toContain('Copy saved model texture');
});

it('offers an explicit copy for oversized CE scenery without starting the reduction', () => {
  const onReduce = vi.fn(async () => {});
  const html = renderToStaticMarkup(<CeSceneryMaterials {...props} onReduce={onReduce}/>);
  expect(html).toContain('Create simplified copy');
  expect(html).toContain('value="4096"');
  expect(html).toContain('value="1"');
  expect(html).toContain('Asset Library');
  expect(html).toContain('Halo shader for Rock');
  expect(onReduce).not.toHaveBeenCalled();
});

it('distinguishes separate collision from an oversized or incomplete visible mesh', () => {
  for (const triangles of [4097,32768]) {
    const html=renderToStaticMarkup(<CeSceneryMaterials {...props} asset={{...asset,triangles}}/>);
    expect(html).toContain('separate closed collision shape');
    expect(html).not.toContain('Create simplified copy');
  }
  for (const override of [{hasUvs:false},{triangles:32769},{vertices:65536}]) {
    const html=renderToStaticMarkup(<CeSceneryMaterials {...props} asset={{...asset,...override}}/>);
    expect(html).toContain('Use complete UVs');
    expect(html).not.toContain('Keep this detail');
    expect(html).not.toContain('Create simplified copy');
  }
});

it('allows an optional half-size copy without warnings at the CE collision limit', () => {
  const html = renderToStaticMarkup(<CeSceneryMaterials {...props} asset={{...asset,triangles:4096}} onReduce={async()=>{}}/>);
  expect(html).toContain('<details><summary>Make a smaller model for distance</summary>');
  expect(html).toContain('value="2048"');
  expect(html).toContain('max="4095"');
  expect(html).not.toContain('Keep this detail');
  expect(html).not.toContain('Use complete UVs');
});

it('keeps the near model optional and shows a pixel cutoff only for a matching pair', () => {
  const far = {...asset,id:'copy',sha256:'b'.repeat(64),triangles:12};
  const lod = {choices:[asset],change:vi.fn()};
  const binding = {nearAssetId:asset.id,nearSha256:asset.sha256,farSha256:far.sha256,switchPixels:128};
  const single = renderToStaticMarkup(<CeSceneryMaterials {...props} asset={far} lod={lod}/>);
  expect(single).toContain('aria-label="Near model"');
  expect(single).toContain('Single model at all distances');
  expect(single).not.toContain('Switch size (pixels)');
  const paired = renderToStaticMarkup(<CeSceneryMaterials {...props} asset={far} lod={{...lod,binding}}/>);
  expect(paired).toContain('aria-label="Switch size (pixels)"');
  expect(paired).toContain('value="128"');
  expect(paired).toContain('editor preview');
  const missing = renderToStaticMarkup(<CeSceneryMaterials {...props} asset={far} lod={{...lod,binding,choices:[]}}/>);
  expect(missing).toContain('Missing or changed model');
  expect(missing).not.toContain('Switch size (pixels)');
  expect(lod.change).not.toHaveBeenCalled();
});
