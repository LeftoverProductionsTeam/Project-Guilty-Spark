/** Shared-renderer direct lighting and optional sampled surface transport. Native artwork goes through the reviewed bitmap operation.
 * Uses existing BSP lightmap UVs. No re-unwrapping, source mutation, alternate
 * renderer, fallback material or object shadows.
 * Native encoding/chart padding/mips/readback remain separate acceptance gates.
 */
import * as THREE from 'three';
import type {MeshData, ShaderPreview, Tag, Vec3} from './types';
import {lightmapPageKey} from './haloLightmap';

/** Only the selected BSP casts shadows. A separate bump alpha overrides the base alpha. */
export function workshopMaskSlots(mesh:Pick<MeshData,'materialRanges'>,tags:readonly Tag[],bsp:number){
  const used=new Set(mesh.materialRanges?.filter(r=>r.bspIndex===bsp).map(r=>r.shaderTagId));
  const slots:{shaderId:number;bitmapTagId:number;imageIndex:number;separate:boolean}[]=[];
  for(const tag of tags){
    if(!used.has(tag.id)||tag.shaderPreview?.kind!=='environment'||!tag.shaderPreview.alphaTest)continue;
    const bump=tag.references.find(r=>r.label==='Bump map');
    const ref=bump??tag.references.find(r=>r.label==='Base map');
    if(ref)slots.push({shaderId:tag.id,bitmapTagId:ref.targetId,imageIndex:0,separate:!!bump});
  }
  return slots;
}

type Cutouts = Record<number,{texture:THREE.Texture;scale:[number,number]}>;
// A missing edited image must never silently bake shadows from the old base.
// A separate bump alpha remains authoritative even when the base changes.
export function viewportCutoutMasks(tags:readonly Tag[],textures:Record<number,THREE.Texture>,
  extras:Record<string,THREE.Texture>,edits:readonly {tagId:number;fieldKey:string}[],
  replacements:Record<number,THREE.Texture>,extraReplacements:Record<string,THREE.Texture>={}){
  const changed=new Set(edits.filter(e=>e.fieldKey==='shader-base-bitmap').map(e=>e.tagId));
  const changedBumps=new Set(edits.filter(e=>e.fieldKey==='shader-bump-bitmap').map(e=>e.tagId));
  const masks:Cutouts={};
  for(const tag of tags){
    const shader=tag.shaderPreview;
    if(shader?.kind!=='environment'||!shader.alphaTest)continue;
    const id=tag.id;
    const separate=tag.references.some(r=>r.label==='Bump map');
    const texture=separate
      ? changedBumps.has(id)?extraReplacements[id+':normalMap']:extras[id+':alphaMask']??extras[id+':normalMap']
      : changed.has(id)?replacements[id]:textures[id];
    if(texture)masks[id]={texture,scale:separate?[1,1]:shader.uvScale??[1,1]};
  }
  return masks;
}
export const gpuPageSizes:readonly number[]=[8,16,32,64,128,256,512,1024];
export interface GpuLightmapRequest {
  cutouts?:Cutouts;
  sourceSha256:string;
  bspIndex:number;
  page:number;
  /** Width in texels. Older square requests omit height. */
  size:number;
  height?:number;
  emission?:number;
  bounce?:number;
  shadowSize?:512|1024|2048;
  /** Explicit LINEAR colors and relative powers; not native radiosity units. */
  ambient:Vec3;
  sunlight:Vec3;
  directionToSun:Vec3;
  additionalLights?:{direction:Vec3;color:Vec3}[];
  original?:{texture:THREE.Texture;weight:number};
  signal:AbortSignal;
  /** Existing viewport budget admission. Held until the caller releases output. */
  reserveBytes:(bytes:number)=>()=>void;
  progress?:(stage:string, progress:number)=>void;
}
export interface GpuLightmapDraft {
  sourceSha256:string;
  key:string;
  size:number;
  height?:number;
  pixels:Float32Array;
  surfaceLights?:number;
  lampSamples?:number;
  coveredTexels:number;
  triangles:number;
  release:()=>void;
}

function additive(shader:ShaderPreview|undefined) {
  return (shader?.kind==='chicago'||shader?.kind==='generic')&&shader.framebufferBlend===3&&!shader.alphaTest;
}

export function supportsGpuLightmapMaterial(shader: ShaderPreview | undefined, hasMask=false): boolean {
  if(additive(shader))return !!shader?.emittedRadiance;
  if(shader?.kind==='glass')return !!shader.alphaBlended&&!shader.alphaTest&&!shader.decal;
  return shader?.kind === 'environment' && (!shader.alphaTest||hasMask) && !shader.alphaBlended && !shader.decal;
}

export function gpuPageHasCompleteUvs(mesh:Pick<MeshData,'materialRanges'>,bspIndex:number,page:number) {
  const receivers=mesh.materialRanges?.filter(r=>r.bspIndex===bspIndex&&r.lightmapPage===page);
  return !!receivers?.length&&receivers.every(r=>r.hasLightmapUvs===true);
}

// Invader's FramebufferBlendFunction 3 adds light to the framebuffer.
// Unlightmapped additive overlays do not cover the surfaces behind them.
// Keep alpha-tested, unknown and receiving materials subject to normal checks.
function nonOccludingOverlay(page:number|undefined,shader:ShaderPreview|undefined){
  // Unlightmapped transparent glass transmits direct light in this draft.
  // Its native tint and reflections stay in the runtime material pass.
  if(page!==-1||!shader||shader.alphaTest)return false;
  return (shader.kind==='glass'&&shader.alphaBlended&&!shader.decal)||
    additive(shader);
}

/** Check the whole BSP for shadow casters, including other lightmap pages. */
export function gpuPageOptions(mesh:Pick<MeshData,'materialRanges'> | null, shaders:Record<number,ShaderPreview>,cutouts:Cutouts={}) {
  const blocked = new Map<number,number>();
  const incomplete = new Set<string>();
  for (const range of mesh?.materialRanges ?? []) {
    if(nonOccludingOverlay(range.lightmapPage,shaders[range.shaderTagId]))continue;
    if (!blocked.has(range.bspIndex) && !supportsGpuLightmapMaterial(shaders[range.shaderTagId],!!cutouts[range.shaderTagId]))
      blocked.set(range.bspIndex,range.shaderTagId);
    if (!range.hasLightmapUvs) incomplete.add(range.bspIndex+':'+range.lightmapPage);
  }
  return {
    blocked,
    compatible: (p:{bspIndex:number;page:number;withRealUvs:boolean}) =>
      p.withRealUvs && !blocked.has(p.bspIndex) && !incomplete.has(p.bspIndex+':'+p.page),
  };
}

export function gpuLightmapRendererIssue(renderer: THREE.WebGLRenderer, resolution: number, shadowSize=1024): string | undefined {
  if(!renderer.capabilities.isWebGL2||!renderer.extensions.has('EXT_color_buffer_float')||
      !renderer.extensions.has('EXT_float_blend')||!renderer.capabilities.textureTypeReadable(THREE.FloatType))
    return 'This GPU needs readable floating-point targets to preview lightmaps.';
  if(renderer.capabilities.reversedDepthBuffer)return 'GPU lighting previews require the standard depth mode.';
  if(![512,1024,2048].includes(shadowSize))return 'Choose a supported shadow quality.';
  if(Math.max(shadowSize,resolution)>renderer.capabilities.maxTextureSize)return 'This resolution exceeds the viewport GPU texture limit.';
}

export function nativePageBitmap(mesh:Pick<MeshData,'materialRanges'>, bsp:number, page:number) {
  const target=nativePageTarget(mesh,bsp,page);
  return target?.indexed?undefined:target?.id;
}

export function nativePageTarget(mesh:Pick<MeshData,'materialRanges'>, bsp:number, page:number) {
  if(!Number.isInteger(page)||page<0||page>=256)return;
  const ranges=mesh.materialRanges??[];
  const receivers=ranges.filter(r=>r.bspIndex===bsp&&r.lightmapPage===page);
  const id=receivers[0]?.lightmapBitmapTagId;
  if(id==null||!Number.isSafeInteger(id)||id<0||
    receivers.some(r=>r.lightmapBitmapTagId!==id||!r.hasLightmapUvs)||
    ranges.some(r=>r.lightmapBitmapTagId===id&&r.bspIndex!==bsp))return;
  const indexed=ranges.some(r=>r.lightmapBitmapTagId===id&&r.lightmapPage!==0&&r.lightmapPage!==-1);
  return {id,indexed,page};
}

export function nativeLightmapRgba(draft:Pick<GpuLightmapDraft,'size'|'height'|'pixels'>) {
  // The shader maps native V=0 to GL row zero. Halo reads V=0 at the
  // first bitmap row. Keep this order for preview and writeback.
  const bgr=encodeAetherLightmapPage(draft);
  const rgba=new Uint8ClampedArray(draft.size*(draft.height??draft.size)*4);
  for(let i=18,j=0;i<bgr.length;i+=3,j+=4){
    rgba[j]=bgr[i+2];rgba[j+1]=bgr[i+1];rgba[j+2]=bgr[i];rgba[j+3]=255;
  }
  return rgba;
}

/** An ordinary image for the matching BSP page in Aether. The GPU returns
 * bottom-up rows, so the TGA specifies that origin and can keep the row order.
 * Lighting is mapped to linear 8-bit channels without display tone mapping. */
export function encodeAetherLightmapPage(draft: Pick<GpuLightmapDraft,'size'|'height'|'pixels'>): Uint8Array<ArrayBuffer> {
  const {size,height=size,pixels}=draft;
  if (!gpuPageSizes.includes(size) || !gpuPageSizes.includes(height) || pixels.length!==size*height*4) {
    throw Error('Choose a baked GPU lightmap page.');
  }
  const output=new Uint8Array(18+size*height*3);
  const header=new DataView(output.buffer);
  output[2]=2;
  header.setUint16(12,size,true);
  header.setUint16(14,height,true);
  output[16]=24;
  const coverage=new Uint8Array(size*height);
  const encode=(channel:number)=>Math.round(Math.min(1,Math.max(0,channel))*255);
  for(let i=0;i<coverage.length;i++){
    const p=i*4;
    if(!Number.isFinite(pixels[p+3]))throw Error('Lightmap coverage is invalid.');
    if(pixels[p+3]<=0.5)continue;
    if(!Number.isFinite(pixels[p])||!Number.isFinite(pixels[p+1])||!Number.isFinite(pixels[p+2]))throw Error('Lightmap color is invalid.');
    coverage[i]=1;
    output[18+i*3]=encode(pixels[p+2]);
    output[19+i*3]=encode(pixels[p+1]);
    output[20+i*3]=encode(pixels[p]);
  }
  if(!coverage.includes(1))throw Error('This lightmap page has no covered texels.');
  // Extend colors two texels for bilinear filtering. Bake values and original
  // chart coordinates stay intact, and every step reads only the previous ring.
  const usable=(j:number,ring:number)=>coverage[j]>0 && coverage[j]<=ring;
  for(let ring=1;ring<=2;ring++){
    for(let i=0;i<coverage.length;i++){
      if(coverage[i])continue;
      const x=i%size;
      // Preserve top, bottom, left, right precedence without a per-pixel array.
      const source=usable(i-size,ring)?i-size:usable(i+size,ring)?i+size:
        x>0&&usable(i-1,ring)?i-1:x+1<size&&usable(i+1,ring)?i+1:-1;
      if(source<0)continue;
      coverage[i]=ring+1;
      const at=18+source*3;
      output.copyWithin(18+i*3,at,at+3);
    }
  }
  return output;
}

const uvVertex=[
  'precision highp float;',
  'in vec3 position; in vec3 normal; in vec2 lightmapUv;',
  'out vec3 worldPoint; out vec3 worldNormal;',
  'void main(){ worldPoint=position; worldNormal=normal;',
  'gl_Position=vec4(lightmapUv*2.0-1.0,0.0,1.0); }',
].join('\n');
const shadowVertex=[
  'precision highp float; in vec3 position;',
  'uniform mat4 projectionMatrix; uniform mat4 modelViewMatrix;',
  'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
].join('\n');
const cutoutVertex=[
  'precision highp float; in vec3 position; in vec2 uv; out vec2 maskUv;',
  'uniform mat4 projectionMatrix; uniform mat4 modelViewMatrix; uniform vec2 maskScale;',
  'void main(){maskUv=uv*maskScale; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
].join('\n');
const cutoutFragment=[
  'precision highp float; in vec2 maskUv; out vec4 result; uniform sampler2D maskPage;',
  'void main(){if(texture(maskPage,maskUv).a<0.5)discard;result=vec4(gl_FragCoord.z,0.0,0.0,1.0);}',
].join('\n');
const shadowFragment=[
  'precision highp float; out vec4 result;',
  'void main(){ result=vec4(gl_FragCoord.z,0.0,0.0,1.0); }',
].join('\n');
const lightFragment=[
  'precision highp float;',
  'in vec3 worldPoint; in vec3 worldNormal; out vec4 result;',
  'uniform mat4 shadowMatrix; uniform sampler2D depthPage;',
  'uniform sampler2D originalPage; uniform float keep; uniform float directWeight; uniform vec2 pageSize;',
  'uniform vec3 sunDirection; uniform vec3 ambient; uniform vec3 sunlight;',
  'uniform vec3 emitter; uniform float area;',
  'uniform float shadowTexel; uniform float normalBias;',
  'void main(){ vec3 n=normalize(worldNormal);',
  'vec4 clip=shadowMatrix*vec4(worldPoint+n*normalBias,1.0);',
  'vec3 p=clip.xyz/clip.w*0.5+0.5;',
  'if(area>0.0&&(clip.w<=0.0||any(lessThan(p,vec3(0.0)))||any(greaterThan(p,vec3(1.0))))){result=vec4(0.0);return;}',
  'float visibility=0.0;',
  'for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){',
  'vec2 uv=clamp(p.xy+vec2(float(x),float(y))*shadowTexel,vec2(0.0),vec2(1.0));',
  'visibility+=p.z<=texture(depthPage,uv).r+0.00001?1.0:0.0; }',
  'float flux=max(dot(n,sunDirection),0.0);',
  'if(area>0.0){vec3 delta=emitter-worldPoint; float d2=max(dot(delta,delta),1e-8);',
  'vec3 wi=delta*inversesqrt(d2);',
  'flux=max(dot(n,wi),0.0)*max(dot(-wi,sunDirection),0.0)*area/(area+3.14159265*d2);}',
  'vec3 direct=ambient+sunlight*flux*(visibility/9.0);',
  'vec3 prior=keep>0.0?textureLod(originalPage,gl_FragCoord.xy/pageSize,0.0).rgb:vec3(0.0);',
  'result=vec4(directWeight*direct+keep*prior,1.0); }',
].join('\n');

function cancelled(request:GpuLightmapRequest,renderer:THREE.WebGLRenderer) {
  request.signal.throwIfAborted();
  if(renderer.getContext().isContextLost())throw Error('GPU draft stopped: the viewport context was lost.');
}

/** Each slice restores the existing renderer BEFORE yielding back to its canvas. */
function isolated<T>(renderer:THREE.WebGLRenderer,run:()=>T):T {
  const target=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
  const viewport=renderer.getViewport(new THREE.Vector4()),scissor=renderer.getScissor(new THREE.Vector4());
  const scissorTest=renderer.getScissorTest(),clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
  const auto=renderer.autoClear,xr=renderer.xr.enabled;
  const checking=renderer.debug.checkShaderErrors,callback=renderer.debug.onShaderError;
  let shaderError=false;
  try {
    renderer.autoClear=false;renderer.xr.enabled=false;renderer.setScissorTest(false);
    renderer.debug.checkShaderErrors=true;
    renderer.debug.onShaderError=()=>{shaderError=true;};
    const result=run();
    if(shaderError)throw Error('GPU draft shader compilation failed; no draft was adopted.');
    return result;
  } finally {
    renderer.debug.checkShaderErrors=checking;renderer.debug.onShaderError=callback;
    renderer.autoClear=auto;renderer.xr.enabled=xr;
    renderer.setRenderTarget(target,face,mip);renderer.setViewport(viewport);
    renderer.setScissor(scissor);renderer.setScissorTest(scissorTest);renderer.setClearColor(clear,alpha);
  }
}
const yieldUi=()=>new Promise<void>(resolve=>setTimeout(resolve,0));

type PatchLight={lamp:boolean;point:THREE.Vector3; axis:THREE.Vector3; area:number; color:THREE.Vector3};
type PatchInput={
  positions:Float32Array; normals:Float32Array; indices:MeshData['indices'];
  ranges:NonNullable<MeshData['materialRanges']>;
  shaders:Readonly<Record<number,ShaderPreview>>;
  emission:number; bounce:number; sun:THREE.Vector3; sunlight:THREE.Vector3;
  depth:Float32Array; size:number; projection:THREE.Matrix4; bias:number;
  count:number; signal:AbortSignal;
};

// Deterministic stratified sampling by emitted flux. Integrate triangle area
// rather than vertex count, so subdividing a surface does not brighten it.
// Use the actual sun shadow map to reject unlit bounce samples. A neutral
// reflectance is controlled by the caller, not inferred from a bitmap name.
export async function sampleBspLights(input:PatchInput):Promise<PatchLight[]> {
  const {positions,normals,indices,ranges,shaders,sun,sunlight,depth,size,projection,bias,count}=input;
  const a=new THREE.Vector3(),b=a.clone(),c=a.clone(),axis=a.clone(),point=a.clone(),q=a.clone(),rgb=a.clone();
  const samples:PatchLight[]=[];
  let flux=0,step=0,next=0,visits=0;
  for(let pass=0;pass<2;pass++){
    let cumulative=0;
    for(const range of ranges){
      const shader=shaders[range.shaderTagId];
      const lamp=additive(shader);
      const diffuse=shader?.kind==='environment'&&!shader.alphaTest&&!shader.decal&&!shader.alphaBlended;
      if(!lamp&&!diffuse)continue;
      const emitted=input.emission?shader.emittedRadiance:undefined;
      if(!emitted&&!(diffuse&&input.bounce))continue;
      for(let i=range.indexStart;i<range.indexStart+range.indexCount;i+=3){
        if(++visits%8192===0){await yieldUi();input.signal.throwIfAborted();}
        const ia=indices[i]*3,ib=indices[i+1]*3,ic=indices[i+2]*3;
        a.fromArray(positions,ia);b.fromArray(positions,ib);c.fromArray(positions,ic);
        point.copy(a).add(b).add(c).multiplyScalar(1/3);
        axis.crossVectors(b.sub(a),c.sub(a));
        const area=axis.length()/2;
        if(area<1e-10)continue;
        axis.normalize();
        if(axis.dot(q.fromArray(normals,ia))<0)axis.negate();
        rgb.set(0,0,0);
        if(emitted)rgb.fromArray(emitted).multiplyScalar(input.emission);
        const facing=axis.dot(sun);
        if(diffuse&&input.bounce&&facing>0){
          q.copy(point).addScaledVector(axis,bias).applyMatrix4(projection);
          const x=Math.floor((q.x+1)*.5*size),y=Math.floor((q.y+1)*.5*size);
          if(x>=0&&x<size&&y>=0&&y<size&&(q.z+1)*.5<=depth[y*size+x]+.00001)
            rgb.addScaledVector(sunlight,input.bounce*facing);
        }
        const power=Math.max(rgb.x,rgb.y,rgb.z);
        if(!Number.isFinite(power)||power<0)throw Error('Invalid emitted color. Check the shader light power.');
        if(!power)continue;
        // A double-sided lamp radiates into both hemispheres. Keep the
        // existing sample budget and never reflect sunlight off an overlay.
        const sides=lamp&&shader.twoSided?2:1;
        for(let side=0;side<sides;side++){
          cumulative+=area*power;
          if(!pass)continue;
          let hits=0;
          while(next<count&&cumulative>=(next+.5)*step){hits++;next++;}
          if(hits)samples.push({lamp,point:point.clone(),axis:axis.clone().multiplyScalar(side?-1:1),area:step*hits/power,color:rgb.clone()});
        }
      }
    }
    if(!pass){
      flux=cumulative;
      if(!flux)return [];
      step=flux/count;
    }
  }
  return samples;
}

export async function bakeGpuLightmapDraft(
  renderer:THREE.WebGLRenderer,mesh:MeshData,shaders:Readonly<Record<number,ShaderPreview>>,
  request:GpuLightmapRequest,
):Promise<GpuLightmapDraft> {
  cancelled(request,renderer);
  const key=lightmapPageKey(request.bspIndex,request.page);
  if(!/^[a-f0-9]{64}$/i.test(request.sourceSha256))throw Error('A verified source SHA-256 is required.');
  const height=request.height??request.size;
  if(!gpuPageSizes.includes(request.size)||!gpuPageSizes.includes(height))throw Error('Choose a supported draft resolution.');
  const shadowSize=request.shadowSize??1024;
  const rendererIssue=gpuLightmapRendererIssue(renderer,Math.max(request.size,height),shadowSize);
  if(rendererIssue)throw Error(rendererIssue);
  const lights=[{direction:request.directionToSun,color:request.sunlight},...request.additionalLights??[]];
  if(lights.length>8)throw Error('Use at most seven additional sky lights.');
  const emission=request.emission??0,bounce=request.bounce??0;
  if(!Number.isFinite(emission)||emission<0||emission>4||!Number.isFinite(bounce)||bounce<0||bounce>1)
    throw Error('Check the surface light strength and bounce amount.');
  const keep=request.original?.weight??0;
  if(!Number.isFinite(keep)||keep<0||keep>1)throw Error('Choose a valid original lighting contribution.');
  for(const color of [request.ambient,...lights.map(light=>light.color)])if(color.length!==3||color.some(v=>!Number.isFinite(v)||v<0||v>50))
    throw Error('Invalid lighting color or intensity.');
  for(const {direction} of lights)if(direction.length!==3||direction.some(v=>!Number.isFinite(v))||
      Math.hypot(...direction)<0.001)throw Error('A finite sun direction is required.');

  const vertices=mesh.positions.length/3,ranges=mesh.materialRanges?.filter(r=>r.bspIndex===request.bspIndex)??[];
  const receivers=ranges.filter(r=>r.lightmapPage===request.page);
  if(!Number.isSafeInteger(vertices)||vertices<3||!mesh.normals||mesh.normals.length!==mesh.positions.length||
      !mesh.lightmapUvs||mesh.lightmapUvs.length!==vertices*2||!receivers.length)
    throw Error('This BSP page needs real positions, normals and native lightmap UVs.');
  // Conservative transient+retained payload estimate: CPU/GPU geometry, two GPU
  // targets, depth, tiled readback, float result and a display image. No disk cache.
  const bytes=mesh.positions.length*8*2+mesh.lightmapUvs.length*16+mesh.indices.length*16+
    request.size*height*56+shadowSize**2*(bounce?28:24)+Math.max(request.size,shadowSize)*32*16;
  if(!Number.isSafeInteger(bytes))throw Error('Invalid draft allocation size.');
  const releaseReservation=request.reserveBytes(bytes);
  let released=false;
  const release=()=>{if(!released){released=true;releaseReservation();}};
  const geometry=new THREE.BufferGeometry();
  let pageTarget:THREE.WebGLRenderTarget|undefined,shadowTarget:THREE.WebGLRenderTarget|undefined;
  const materials:THREE.RawShaderMaterial[]=[];
  let accepted=false;
  try {
    const sorted=[...ranges].sort((a,b)=>a.indexStart-b.indexStart);
    // Budget work across the entire BSP, including maps with many tiny ranges.
    const total=sorted.reduce((n,r)=>n+r.indexCount,0);
    let end=-1;
    const selectedIndices:number[]=[];
    const shadowGroups:{start:number;count:number;shader:number}[]=[];
    const pageGroups:{start:number;count:number}[]=[];
    const box=new THREE.Box3();
    for(const range of sorted) {
      if(!Number.isSafeInteger(range.indexStart)||!Number.isSafeInteger(range.indexCount)||range.indexStart<0||
          range.indexStart%3||range.indexCount<=0||range.indexCount%3||
          range.indexStart+range.indexCount>mesh.indices.length||range.indexStart<end)
        throw Error('Invalid or overlapping BSP material index ranges.');
      end=range.indexStart+range.indexCount;
      const shader=shaders[range.shaderTagId];
      const overlay=nonOccludingOverlay(range.lightmapPage,shader);
      if(overlay&&!(emission&&additive(shader)&&shader?.emittedRadiance))continue;
      const cutout=shader?.alphaTest?request.cutouts?.[range.shaderTagId]:undefined;
      if(!supportsGpuLightmapMaterial(shader,!!cutout))
        throw Error('GPU draft cannot bake shader #'+range.shaderTagId+'. Use the native baker for this BSP.');
      const receiver=range.lightmapPage===request.page;
      if(receiver&&range.hasLightmapUvs!==true)throw Error('A page material has no verified secondary UVs.');
      const start=selectedIndices.length;
      for(let i=range.indexStart;i<end;i++) {
        const vertex=mesh.indices[i];
        if(!Number.isSafeInteger(vertex)||vertex<0||vertex>=vertices)throw Error('BSP vertex reference is outside the source buffer.');
        if(cutout&&(!mesh.uvs||mesh.uvs.length!==vertices*2||!Number.isFinite(mesh.uvs[vertex*2])||!Number.isFinite(mesh.uvs[vertex*2+1])))
          throw Error('A cutout needs native texture coordinates to cast shadows.');
        const p=vertex*3,x=mesh.positions[p],y=mesh.positions[p+1],z=mesh.positions[p+2];
        const nx=mesh.normals[p],ny=mesh.normals[p+1],nz=mesh.normals[p+2];
        if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z)||Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>1e6||
            !Number.isFinite(nx)||!Number.isFinite(ny)||!Number.isFinite(nz)||Math.hypot(nx,ny,nz)<0.001)
          throw Error('Invalid native position or normal.');
        box.min.set(Math.min(box.min.x,x),Math.min(box.min.y,y),Math.min(box.min.z,z));
        box.max.set(Math.max(box.max.x,x),Math.max(box.max.y,y),Math.max(box.max.z,z));
        if(selectedIndices.length%32766===0){
          request.progress?.('Preparing BSP surfaces',Math.floor(15*selectedIndices.length/total));
          await yieldUi();
          cancelled(request,renderer);
        }
        if(receiver) {
          const u=mesh.lightmapUvs[vertex*2],v=mesh.lightmapUvs[vertex*2+1];
          if(!Number.isFinite(u)||!Number.isFinite(v)||u<0||u>1||v<0||v>1)
            throw Error('Native page UVs must be finite and inside the page.');
        }
        selectedIndices.push(vertex);
      }
      // Transparent glass receives irradiance at its native UVs but must not
      // black out the room below it. Keep the index gap between opaque spans.
      if(receiver)pageGroups.push({start,count:range.indexCount});
      if(shader?.kind==='glass'||additive(shader))continue;
      const shadowShader=cutout?range.shaderTagId:-1;
      const previous=shadowGroups.at(-1);
      if(previous?.shader===shadowShader&&previous.start+previous.count===start)previous.count+=range.indexCount;
      else shadowGroups.push({start,count:range.indexCount,shader:shadowShader});
    }
    const positions=new Float32Array(mesh.positions),normals=new Float32Array(mesh.normals),uvs=new Float32Array(mesh.lightmapUvs);
    request.progress?.('Checking UV triangles',15);
    let trianglesChecked=0;
    for(const group of pageGroups)for(let i=group.start;i<group.start+group.count;i+=3) {
      if(++trianglesChecked%16384===0){await yieldUi();cancelled(request,renderer);}
      const a=selectedIndices[i]*2,b=selectedIndices[i+1]*2,c=selectedIndices[i+2]*2;
      if(Math.abs((uvs[b]-uvs[a])*(uvs[c+1]-uvs[a+1])-(uvs[b+1]-uvs[a+1])*(uvs[c]-uvs[a]))<1e-12)
        throw Error('Degenerate native lightmap UV triangle; repair the atlas before baking.');
    }
    geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
    geometry.setAttribute('normal',new THREE.BufferAttribute(normals,3));
    geometry.setAttribute('lightmapUv',new THREE.BufferAttribute(uvs,2));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(selectedIndices),1));
    const sphere=box.getBoundingSphere(new THREE.Sphere()),radius=sphere.radius*1.02;
    if(!Number.isFinite(radius)||radius<0.001)throw Error('BSP bounds cannot frame the lighting pass.');
    const camera=new THREE.OrthographicCamera(-radius,radius,radius,-radius,Math.max(radius/4096,0.0001),radius*4);
    const makeMaterial=(vertexShader:string,fragmentShader:string,extra:THREE.ShaderMaterialParameters={})=>{
      const material=new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader,fragmentShader,
        side:THREE.DoubleSide,toneMapped:false,...extra});materials.push(material);return material;
    };
    const blocker=makeMaterial(shadowVertex,shadowFragment);
    const shadowMaterials=[blocker],maskSlots=new Map<number,number>();
    for(const {shader} of shadowGroups){
      if(shader<0||maskSlots.has(shader))continue;
      const mask=request.cutouts![shader];
      maskSlots.set(shader,shadowMaterials.length);
      shadowMaterials.push(makeMaterial(cutoutVertex,cutoutFragment,{uniforms:{
        maskPage:{value:mask.texture},maskScale:{value:new THREE.Vector2(...mask.scale)}
      }}));
    }
    if(maskSlots.size)geometry.setAttribute('uv',new THREE.Float32BufferAttribute(mesh.uvs!,2));
    const coverage=makeMaterial(uvVertex,'precision highp float; out vec4 result; void main(){result=vec4(1.0);}',{
      depthTest:false,depthWrite:false,transparent:true,blending:THREE.CustomBlending,
      blendEquation:THREE.AddEquation,blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor});
    pageTarget=new THREE.WebGLRenderTarget(request.size,height,{type:THREE.FloatType,format:THREE.RGBAFormat,
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthBuffer:false,generateMipmaps:false});
    shadowTarget=new THREE.WebGLRenderTarget(shadowSize,shadowSize,{type:THREE.FloatType,format:THREE.RGBAFormat,
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthBuffer:true,generateMipmaps:false});
    const surface=new THREE.Mesh(geometry,[blocker]);surface.frustumCulled=false;
    const scene=new THREE.Scene();scene.add(surface);
    const renderPass=(target:THREE.WebGLRenderTarget,material:THREE.RawShaderMaterial,pageOnly:boolean,clear:number|null,view:THREE.Camera=camera)=>{
      cancelled(request,renderer);
      isolated(renderer,()=>{
        renderer.setRenderTarget(target);renderer.setViewport(0,0,target.width,target.height);
        const gl=renderer.getContext();
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('GPU draft target is incomplete.');
        if(clear!==null){renderer.setClearColor(clear,0);renderer.clear(true,true,false);}
        surface.material=[material];geometry.clearGroups();
        if(pageOnly) {
          // Groups are honored for material arrays, not a single material.
          pageGroups.forEach(g=>geometry.addGroup(g.start,g.count,0));
        } else {
          surface.material=shadowMaterials;
          shadowGroups.forEach(g=>geometry.addGroup(g.start,g.count,maskSlots.get(g.shader)??0));
        }
        renderer.render(scene,view);
      });
    };
    request.progress?.('Checking lightmap UVs', 20);
    renderPass(pageTarget,coverage,true,0);
    // Synchronous reads finish before the next slice. Poison reused storage
    // so a failed read can never be mistaken for the preceding slice.
    const scratch=new Float32Array(Math.max(request.size,shadowSize)*32*4);
    for(let y=0;y<height;y+=32) {
      cancelled(request,renderer);
      const rows=Math.min(32,height-y),tile=scratch.subarray(0,request.size*rows*4).fill(NaN);
      isolated(renderer,()=>renderer.readRenderTargetPixels(pageTarget!,0,y,request.size,rows,tile));
      for(let i=0;i<tile.length;i+=4) {
        if(!Number.isFinite(tile[i])) throw Error('GPU coverage readback failed. Retry the preview or use native radiosity.');
        if(tile[i]>1.001) {
          const pixel=i/4;
          throw Error(`BSP ${request.bspIndex+1}, page ${request.page} has overlapping lightmap charts at texel (${pixel%request.size}, ${y+Math.floor(pixel/request.size)}) at ${request.size} × ${height}. No draft was applied. Choose another page or repair the source UVs before baking this page.`);
        }
      }
      request.progress?.('Checking lightmap UVs',20+Math.floor(25*(y+rows)/height));
      await yieldUi();
    }
    const sunDepth=new Float32Array(bounce?shadowSize**2:0);
    let patches:PatchLight[]=[];
    // Reuse the depth target. Ambient and existing indoor lighting contribute once.
    for(const [iLight,light] of lights.entries()){
      const direction=new THREE.Vector3(...light.direction).normalize();
      camera.up.set(Math.abs(direction.z)>0.99?1:0,0,Math.abs(direction.z)>0.99?0:1);
      camera.position.copy(sphere.center).addScaledVector(direction,radius*2);
      camera.lookAt(sphere.center);camera.updateMatrixWorld();camera.updateProjectionMatrix();
      const shadowMatrix=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
      const stage=iLight?'Rendering sky light '+iLight:'Rendering sun shadows';
      renderPass(shadowTarget,blocker,false,0xffffff);
      let shadowTexels=0;
      for(let y=0;y<shadowSize;y+=32) {
        cancelled(request,renderer);
        const tile=scratch.subarray(0,shadowSize*32*4).fill(NaN);
        isolated(renderer,()=>renderer.readRenderTargetPixels(shadowTarget!,0,y,shadowSize,32,tile));
        for(let i=0;i<tile.length;i+=4) {
          if(!Number.isFinite(tile[i])||tile[i]<0||tile[i]>1)throw Error('Invalid GPU shadow depth.');
          if(!iLight&&bounce)sunDepth[y*shadowSize+i/4]=tile[i];
          if(tile[i+3]>0.5)shadowTexels++;
        }
        request.progress?.(stage,45+Math.floor((bounce||emission?15:30)*(iLight+(y+32)/shadowSize)/lights.length));
        await yieldUi();
      }
      if(!shadowTexels)throw Error('The GPU shadow pass produced no BSP coverage.');
      const lighting=makeMaterial(uvVertex,lightFragment,{depthTest:false,depthWrite:false,
        ...(iLight?{transparent:true,blending:THREE.CustomBlending,blendEquation:THREE.AddEquation,
          blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor}:{}),
        uniforms:{
        emitter:{value:new THREE.Vector3()},area:{value:0},
        originalPage:{value:request.original?.texture??shadowTarget.texture},pageSize:{value:new THREE.Vector2(request.size,height)},
        keep:{value:iLight?0:keep},directWeight:{value:1-keep},
        shadowMatrix:{value:shadowMatrix},depthPage:{value:shadowTarget.texture},sunDirection:{value:direction},
        ambient:{value:iLight?new THREE.Vector3():new THREE.Vector3(...request.ambient)},sunlight:{value:new THREE.Vector3(...light.color)},
        shadowTexel:{value:1/shadowSize},normalBias:{value:radius/(shadowSize*4)},
      }});
      renderPass(pageTarget,lighting,true,iLight?null:0);
      if(!iLight&&(bounce||emission)){
        patches=await sampleBspLights({positions,normals,indices:mesh.indices,ranges:sorted,shaders,
          emission,bounce,sun:direction,sunlight:new THREE.Vector3(...light.color),depth:sunDepth,
          size:shadowSize,projection:shadowMatrix,bias:radius/(4*shadowSize),
          count:shadowSize===512?4:shadowSize===1024?8:16,signal:request.signal});
      }
    }
    if(patches.length){
      const bias=Math.max(radius*.00001,.0001);
      const view=new THREE.PerspectiveCamera(155,1,bias,4*radius);
      const matrix=new THREE.Matrix4();
      const local=makeMaterial(uvVertex,lightFragment,{depthTest:false,depthWrite:false,
        transparent:true,blending:THREE.CustomBlending,blendEquation:THREE.AddEquation,
        blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor,blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor,
        uniforms:{
          emitter:{value:new THREE.Vector3()},area:{value:0},ambient:{value:new THREE.Vector3()},
          sunDirection:{value:new THREE.Vector3()},sunlight:{value:new THREE.Vector3()},
          shadowMatrix:{value:matrix},depthPage:{value:shadowTarget.texture},originalPage:{value:shadowTarget.texture},
          normalBias:{value:bias},shadowTexel:{value:1/shadowSize},keep:{value:0},directWeight:{value:1-keep},
          pageSize:{value:new THREE.Vector2(request.size,height)}
        }});
      for(const [index,patch] of patches.entries()){
        await yieldUi();cancelled(request,renderer);
        view.position.copy(patch.point).addScaledVector(patch.axis,bias);
        view.up.set(Math.abs(patch.axis.z)>.99?1:0,0,Math.abs(patch.axis.z)>.99?0:1);
        view.lookAt(patch.point.clone().add(patch.axis));
        view.updateMatrixWorld();
        matrix.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse);
        local.uniforms.emitter.value.copy(patch.point);
        local.uniforms.area.value=patch.area;
        local.uniforms.sunDirection.value.copy(patch.axis);
        local.uniforms.sunlight.value.copy(patch.color);
        renderPass(shadowTarget,blocker,false,0xffffff,view);
        renderPass(pageTarget,local,true,null);
        request.progress?.('Tracing surface light '+(index+1)+' of '+patches.length,60+Math.floor(15*(index+1)/patches.length));
      }
    }
    const pixels=new Float32Array(request.size*height*4);
    let coveredTexels=0;
    for(let y=0;y<height;y+=32) {
      cancelled(request,renderer);
      const rows=Math.min(32,height-y),tile=pixels.subarray(y*request.size*4,(y+rows)*request.size*4);
      isolated(renderer,()=>renderer.readRenderTargetPixels(pageTarget!,0,y,request.size,rows,tile));
      for(let i=0;i<tile.length;i+=4) {
        if(tile[i+3]>0.5)coveredTexels++;
        for(let c=0;c<4;c++)if(!Number.isFinite(tile[i+c])||tile[i+c]<0||tile[i+c]>100)
          throw Error('GPU draft produced invalid irradiance; no draft was adopted.');
      }
      request.progress?.('Rendering the lightmap page',75+Math.floor(15*(y+rows)/height));
      await yieldUi();
    }
    cancelled(request,renderer);
    if(!coveredTexels)throw Error('No native page texels were rasterized.');
    accepted=true;
    return {sourceSha256:request.sourceSha256,key,size:request.size,height,pixels,coveredTexels,surfaceLights:patches.length,lampSamples:patches.filter(p=>p.lamp).length,
      triangles:receivers.reduce((n,r)=>n+r.indexCount/3,0),release};
  } finally {
    geometry.dispose();materials.forEach(m=>m.dispose());pageTarget?.dispose();shadowTarget?.dispose();
    if(!accepted)release();
  }
}
