/** Original classic-material implementation based on source tag metadata.
 * Stored diffuse/detail/lightmap colours are combined without a PBR BRDF or
 * ACES exposure. Unsupported effects remain explicit gaps, not invented art.
 */
import * as THREE from 'three';
import type {ShaderPreview} from './types';

// A private material has no stock tag to inspect until CE compilation.
// Match the generated shader_model defaults checked during cache readback.
export const savedSceneryShader:ShaderPreview={
  kind:'model',alphaTest:true,twoSided:false,uvScale:[1,1],
};
export function savedModelShader(repeat?:number):ShaderPreview {
  return repeat ? {...savedSceneryShader,detailScales:[repeat,1,1],detailVScale:1} : savedSceneryShader;
}
import {skyLightDirection,sunlightPosition} from './environment';
import {applyHaloBlend,genericCombiner,haloWaveGlsl} from './haloTransparency';
import {glassWithoutDiffuse,nativeMeterInputs,nativeBumpedReflection} from './nativeShaderTextures';
import type {SourceObjectLighting} from './haloLightmap';
export const extraTextureKey=(id:number,role:string)=>`${id}:${role}`;
const vertex = `varying vec2 haloUv;varying vec2 haloLightUv;varying float haloDepth;varying vec3 haloNormal,haloView;varying vec4 haloClip;
varying vec3 haloReflectionDirection;varying vec4 haloReflectionFront,haloReflectionBack;
uniform int kind;uniform vec2 reflectionBrightness;uniform vec3 reflectionPerpTint,reflectionParallelTint;
uniform bool localObjectLighting;uniform vec3 localReflectionTint;uniform float localReflectionBrightness;
attribute vec2 uv1;
#ifdef USE_COLOR
varying vec3 haloVertexColor;
#endif
void main(){
#ifdef USE_COLOR
haloVertexColor=color;
#endif
haloUv=uv;haloLightUv=uv1;haloNormal=normalize(normalMatrix*normal);vec4 view=modelViewMatrix*vec4(position,1.0);haloView=view.xyz;haloDepth=-view.z;haloClip=projectionMatrix*view;gl_Position=haloClip;
  haloReflectionDirection=vec3(0.0);haloReflectionFront=vec4(0.0);haloReflectionBack=vec4(0.0);
  if(kind==1){
    // Native model shaders interpolate reflected vectors and saturated endpoint
    // ARGB from vertices. Per-pixel diffuse lighting does not change this path.
    vec3 eye=-view.xyz;float facing=dot(eye,haloNormal)/max(length(eye),.000001);
    haloReflectionDirection=2.0*dot(eye,haloNormal)*haloNormal-eye;
    vec4 parallel=vec4(reflectionParallelTint,reflectionBrightness.y);
    vec4 difference=vec4(reflectionPerpTint,reflectionBrightness.x)-parallel;
    vec4 local=localObjectLighting?vec4(localReflectionTint,localReflectionBrightness):vec4(1.0);
    haloReflectionFront=clamp((parallel+difference*facing)*local,0.0,1.0);
    haloReflectionBack=clamp((parallel-difference*facing)*local,0.0,1.0);
  }
}`;
const fragment = `
varying vec2 haloUv;varying vec2 haloLightUv;varying float haloDepth;varying vec3 haloNormal,haloView;varying vec4 haloClip;
varying vec3 haloReflectionDirection;varying vec4 haloReflectionFront,haloReflectionBack;
#ifdef USE_COLOR
varying vec3 haloVertexColor;
#endif
uniform bool portraitVisor;uniform samplerCube reflectionCube;uniform bool hasReflection,nativeBumpedReflection;uniform mat3 viewToWorld;uniform vec2 reflectionBrightness,reflectionRange;uniform vec3 reflectionPerpTint,reflectionParallelTint;
uniform sampler2D baseMap,lightMap,primaryDetail,secondaryDetail,microDetail,alphaMask,layer1,layer2,layer3;
uniform bool hasBase,hasLight,hasPrimary,hasSecondary,hasMicro,hasMask,alphaTest,baseEncoded,alphaBlended;
uniform float reflectionLightmapScale;
uniform vec4 rippleTransform[4];uniform vec2 rippleVelocity[4];

uniform int kind,shaderType,detailFunction,microFunction,layerCount,detailMask;
uniform bool bumpIsSpecular,detailAfterReflection;
uniform bool glassTintPass,hasGlassTintMap;uniform vec3 glassTint;uniform sampler2D glassTintMap;uniform float glassTintScale;
uniform vec2 baseScale,layerScale[4],layerOffset[4];uniform float layerRotation[4];
uniform vec2 rotationCenter[4];uniform vec4 motionU[4],motionV[4],motionRotation[4];uniform int layerFlags[4];uniform float time;
uniform vec2 primaryRepeat,secondaryRepeat,microRepeat;uniform int colorFunction[4],alphaFunction[4];
uniform bool fogEnabled;uniform vec3 fogColor;uniform float fogNear,fogFar,fogMaximum;
uniform int extraSkyCount;uniform vec3 extraSkyColors[7],extraSkyDirections[7];
uniform bool overrideLighting,localObjectLighting;uniform vec3 lightDirection,ambientFill,sunFill,bounceFill,bounceDirection,localReflectionTint;uniform float localReflectionBrightness;
uniform sampler2D normalMap,multipurpose;uniform bool hasNormal,hasMultipurpose,multipurposeXbox,linearOutput,enhancedNormal,enhancedSpecular,enhancedSelfIllum;
uniform vec2 normalScale;uniform float normalStrength,specularStrength,selfIllumStrength;
uniform bool hasNativeSelfIllum;uniform vec3 selfIllumLower,selfIllumUpper;uniform vec2 selfIllumAnimation;
uniform bool hasChangeColor,firstMapScreenspace,scaleFirstMapWithDistance;uniform vec3 changeColor;
uniform vec3 meterMinimum,meterMaximum,meterBackground,meterFlash;
uniform vec4 meterParameters;uniform vec2 meterTransparencies;uniform bool meterNegative,meterTintMode2;
vec3 lightUnit(vec3 value){return value/max(length(value),.000001);}
vec4 sourceColor(vec4 c){return baseEncoded?c:sRGBTransferOETF(c);}
${haloWaveGlsl}
// Native map periods are signed. Waterfalls use negative periods to scroll down.
float animation(vec4 m){float period=m.y==0.0?1.0:m.y;return haloWave(m.x,(time+m.z)/period)*m.w;}
vec2 layerUv(int i){vec2 uv=haloUv;if(i==0&&firstMapScreenspace){uv=haloClip.xy/max(abs(haloClip.w),.00001)*.5+.5;if(scaleFirstMapWithDistance)uv=(uv-.5)*length(haloView)+.5;}
vec2 p=uv*layerScale[i]+layerOffset[i]+vec2(animation(motionU[i]),animation(motionV[i]));
float angle=layerRotation[i]+animation(motionRotation[i])*0.0174532925199433,c=cos(angle),s=sin(angle);
return mat2(c,-s,s,c)*(p-rotationCenter[i])+rotationCenter[i];}
vec4 stageSample(vec4 c,int i){if(mod(floor(float(layerFlags[i])/2.0),2.0)>0.5)c.rgb=vec3(c.a);return sourceColor(c);}
vec3 detailBlend(vec3 base,vec3 detail,int fn){
  if(fn==1)return clamp(base*detail,0.0,1.0);
  if(fn==2)return clamp(base+detail*2.0-1.0,0.0,1.0);
  return clamp(base*detail*2.0,0.0,1.0);
}
vec4 combine(vec4 current,vec4 next,int c,int a){
  vec3 rgb=current.rgb;float alpha=current.a;
  if(c==1)rgb=next.rgb;else if(c==2)rgb*=next.rgb;else if(c==3)rgb*=next.rgb*2.0;else if(c==4)rgb+=next.rgb;
  else if(c==5)rgb+=next.rgb-0.5;else if(c==6)rgb=next.rgb+rgb-0.5;else if(c==7)rgb-=next.rgb;else if(c==8)rgb=next.rgb-rgb;
  else if(c==9)rgb=mix(next.rgb,rgb,current.a);else if(c==10)rgb=mix(rgb,next.rgb,current.a);
  else if(c==11)rgb=mix(rgb,next.rgb,next.a);else if(c==12)rgb=mix(next.rgb,rgb,next.a);
  if(a==1)alpha=next.a;else if(a==2)alpha*=next.a;else if(a==3)alpha*=next.a*2.0;else if(a==4)alpha+=next.a;
  else if(a==5||a==6)alpha+=next.a-0.5;else if(a==7)alpha-=next.a;else if(a==8)alpha=next.a-alpha;
  else if(a==9)alpha=mix(next.a,alpha,current.a);else if(a==10)alpha=mix(alpha,next.a,current.a);
  else if(a==11)alpha=mix(alpha,next.a,next.a);else if(a==12)alpha=mix(next.a,alpha,next.a);
  return clamp(vec4(rgb,alpha),0.0,1.0);
}
float reflectionFacing(vec3 normal){
  // The native environment combiner compares a bumped normal to the
  // camera forward axis. A per-pixel eye vector creates a false sweep
  // across broad flat walls. The flat reflection with a bump map uses
  // its existing separate path.
  if(kind==4||kind==6)return clamp(normalize(haloNormal).z,0.0,1.0);
  if(kind==0&&(nativeBumpedReflection||!hasNormal))return clamp(normal.z,0.0,1.0);
  return clamp(dot(normalize(-haloView),normal),0.0,1.0);
}
// Reuse the existing UV derivative basis for source reflection relief and
// diffuse lighting, with independent strengths and lighting scope.
vec2 rippleUv(int i){
  return haloUv*rippleTransform[i].x+rippleTransform[i].zw+time*rippleVelocity[i];
}
vec3 bumpNormal(vec3 n,float strength){
  vec3 dp1=dFdx(haloView),dp2=dFdy(haloView);vec2 duv1=dFdx(haloUv),duv2=dFdy(haloUv);
  vec3 a=cross(dp2,n),b=cross(n,dp1),t=a*duv1.x+b*duv2.x,bt=a*duv1.y+b*duv2.y;
  // The screen derivatives get smaller when the surface fills more of the
  // viewport. Rescale both axes together before measuring their length so
  // magnification cannot turn a valid basis into the flat-normal fallback.
  vec3 extent=max(abs(t),abs(bt));
  float basisScale=max(extent.x,max(extent.y,extent.z));
  if(!(basisScale>0.0))return n;
  t/=basisScale;
  bt/=basisScale;
  float normalizer=inversesqrt(max(dot(t,t),dot(bt,bt)));
  vec3 sampleN;
  if(kind==6){
    vec2 slope=(texture2D(normalMap,rippleUv(0)).rg*2.0-1.0)*rippleTransform[0].y;
    if(rippleTransform[1].y>0.0)slope+=(texture2D(layer1,rippleUv(1)).rg*2.0-1.0)*rippleTransform[1].y;
    if(rippleTransform[2].y>0.0)slope+=(texture2D(layer2,rippleUv(2)).rg*2.0-1.0)*rippleTransform[2].y;
    if(rippleTransform[3].y>0.0)slope+=(texture2D(layer3,rippleUv(3)).rg*2.0-1.0)*rippleTransform[3].y;
    sampleN=vec3(slope,1.0);
  }else sampleN=texture2D(normalMap,haloUv*normalScale).rgb*2.0-1.0;
  sampleN.xy*=strength;
  vec3 mapped=mat3(t*normalizer,bt*normalizer,n)*sampleN;
  return dot(mapped,mapped)>.00000001?normalize(mapped):n;
}
void main(){
  if(kind==4&&glassTintPass){
    vec3 tint=glassTint*(hasGlassTintMap?texture2D(glassTintMap,haloUv*glassTintScale).rgb:vec3(1.0));
    gl_FragColor=linearOutput?sRGBTransferEOTF(vec4(tint,1.0)):vec4(tint,1.0);return;
  }
  vec4 base=hasBase?sourceColor(texture2D(baseMap,(kind==2||kind==3)?layerUv(0):haloUv*baseScale)):vec4(0.0,0.0,0.0,kind==4?0.0:1.0);
  if(kind==5){
    // Independently derived native meter pipeline: blue encodes fill position,
    // alpha masks the dial. Saturate each combiner stage before the next.
    if(base.a==0.0)discard;
    float ramp=clamp(8.0*meterParameters.y*base.b,-1.0,1.0);
    vec3 gauge=clamp(meterMinimum*(1.0-clamp(ramp,0.0,1.0))+meterMaximum*max(ramp,0.0),-1.0,1.0);
    float edge=clamp(1.0-2.0*max(0.0,clamp(4.0*(meterParameters.z-base.b),-1.0,1.0)),-1.0,1.0);
    gauge=clamp(gauge+max(edge,0.0)*meterFlash*(meterNegative?-1.0:1.0),-1.0,1.0);
    bool background=clamp(base.b+0.5-meterParameters.x,-1.0,1.0)>=0.5;
    vec4 result=vec4(max(background?meterBackground:gauge,vec3(0.0))*base.a,background?meterTransparencies.y:meterTransparencies.x);
    // WebGL forbids CONSTANT_ALPHA paired with CONSTANT_COLOR. Move that
    // scalar into the source RGB, retaining exactly the native destination tint.
    if(!meterTintMode2)result.rgb*=meterParameters.w;
    gl_FragColor=linearOutput?sRGBTransferEOTF(result):result;return;
  }
  if(kind==2||kind==3){
    vec4 maps[4];maps[0]=stageSample(texture2D(baseMap,layerUv(0)),0);
    maps[1]=stageSample(texture2D(layer1,layerUv(1)),1);maps[2]=stageSample(texture2D(layer2,layerUv(2)),2);maps[3]=stageSample(texture2D(layer3,layerUv(3)),3);
    base=maps[0];
    if(kind==3){/* GENERIC_COMBINER */}else{
      if(layerCount>1)base=combine(base,maps[1],colorFunction[0],alphaFunction[0]);
      if(layerCount>2)base=combine(base,maps[2],colorFunction[1],alphaFunction[1]);
      if(layerCount>3)base=combine(base,maps[3],colorFunction[2],alphaFunction[2]);
    }
    if(alphaTest&&base.a<0.5)discard;
  }else{
    vec3 detail=vec3(0.5);bool hasDetail=hasPrimary;
    if(hasPrimary)detail=texture2D(primaryDetail,haloUv*primaryRepeat).rgb;
    if(kind==0&&hasSecondary){
      vec4 other=texture2D(secondaryDetail,haloUv*secondaryRepeat);
      // Normal environments use the second layer's alpha. Blended terrain uses the base.
      detail=mix(other.rgb,detail,shaderType==0?other.a:base.a);
      hasDetail=true;
    }
    float detailAmount=1.0;
    if(kind==1&&hasMultipurpose&&detailMask>0){vec4 masks=texture2D(multipurpose,haloUv*baseScale);
      float specular=multipurposeXbox?masks.r:masks.b,change=multipurposeXbox?masks.b:masks.a,aux=multipurposeXbox?masks.a:masks.r;
      float selected=detailMask<=2?specular:detailMask<=4?masks.g:detailMask<=6?change:aux;
      detailAmount=mod(float(detailMask),2.0)>0.5?1.0-selected:selected;}
    if(hasDetail&&!(kind==1&&detailAfterReflection)){
      base.rgb=mix(base.rgb,detailBlend(base.rgb,detail,detailFunction),detailAmount);
      if(kind==4)base.a*=texture2D(primaryDetail,haloUv*primaryRepeat).a;
    }
    if(hasMicro)base.rgb=detailBlend(base.rgb,texture2D(microDetail,haloUv*microRepeat).rgb,microFunction);
    if(kind==1&&hasMultipurpose&&hasChangeColor){vec4 masks=texture2D(multipurpose,haloUv*baseScale);float mask=multipurposeXbox?masks.b:masks.a;base.rgb*=mix(vec3(1.0),changeColor,mask);}
    if(alphaTest){float mask=hasMask?texture2D(alphaMask,haloUv).a:base.a;if(mask<0.5)discard;}
    vec3 surface=base.rgb;
    vec3 bakedLight=hasLight?texture2D(lightMap,haloLightUv).rgb:vec3(1.0);
    base.rgb*=bakedLight;
    vec3 n=normalize(haloNormal)*(gl_FrontFacing?1.0:-1.0);
    vec3 nativeReflectionNormal=hasReflection&&hasNormal&&nativeBumpedReflection&&!(kind==0&&bumpIsSpecular)?bumpNormal(n,1.0):n;
    if(kind!=6&&hasNormal&&enhancedNormal&&!(kind==0&&bumpIsSpecular)){
      vec3 perturbed=bumpNormal(n,normalStrength);
      if(!overrideLighting&&!localObjectLighting){
        vec3 light=lightUnit(lightDirection);
        float baseDiffuse=max(.25,dot(n,light)*.5+.5),relief=max(.25,dot(perturbed,light)*.5+.5);
        base.rgb*=clamp(relief/baseDiffuse,.25,2.0);
      }
      n=perturbed;
    }
    if(kind==1&&hasMultipurpose){vec4 masks=texture2D(multipurpose,haloUv*baseScale);
      if(enhancedSpecular){float mask=multipurposeXbox?masks.r:masks.b;vec3 halfVector=normalize(lightUnit(lightDirection)+normalize(-haloView));base.rgb+=sunFill*mask*pow(max(0.0,dot(n,halfVector)),32.0)*specularStrength;}}
    if(overrideLighting||localObjectLighting){vec3 illumination=ambientFill+sunFill*max(0.0,dot(n,lightUnit(lightDirection)))+
      (localObjectLighting?bounceFill*max(0.0,dot(n,lightUnit(bounceDirection))):vec3(0.0));
      for(int skyIndex=0;skyIndex<7;skyIndex++){
        if(skyIndex>=extraSkyCount)break;
        illumination+=extraSkyColors[skyIndex]*max(0.0,dot(n,lightUnit(extraSkyDirections[skyIndex])));
      }
      // Native diffuse lighting saturates before modulating the texture. Keep
      // source reflections/emission and explicit artist HDR overrides separate.
      base.rgb*=localObjectLighting?clamp(illumination,0.0,1.0):illumination;}
    // Native emission adds to diffuse illumination before multiplication by
    // the surface colour. It survives darkness and does not require optional
    // post-processing. A black diffuse texel still cannot invent light.
    if(kind==1&&hasMultipurpose&&hasNativeSelfIllum){float mask=texture2D(multipurpose,haloUv*baseScale).g;
      vec3 emission=mix(selfIllumLower,selfIllumUpper,haloWave(selfIllumAnimation.x,time/max(selfIllumAnimation.y,.001)));
      base.rgb+=surface*emission*mask*(enhancedSelfIllum?selfIllumStrength:1.0);}
    // Native glass is tint, additive reflection, then alpha-blended diffuse.
    // Compose its latter two stages without treating transparent diffuse RGB
    // as an opaque additive mask. Tint is a separate source-controlled pass.
    float glassOpacity=kind==4?clamp(base.a,0.0,1.0):0.0;
    if(portraitVisor){
      vec3 ray=normalize(viewToWorld*reflect(normalize(haloView),n));
      float sky=smoothstep(-.14,.38,ray.z);
      float glint=pow(max(0.,dot(ray,normalize(vec3(.87,-.32,.38)))),18.);
      base.rgb+=mix(vec3(.09,.035,.008),vec3(.72,.34,.042),sky)+glint*vec3(1.,.83,.55);
    }
    if(kind==4)base.rgb*=glassOpacity;
    if(hasReflection){bool nativeModel=kind==1&&!(hasNormal&&enhancedNormal);vec3 reflectionNormal=(kind==0||nativeBumpedReflection)?nativeReflectionNormal:n;vec3 reflected=viewToWorld*(nativeModel?haloReflectionDirection:reflect(normalize(haloView),reflectionNormal));float facing=reflectionFacing(reflectionNormal);
      // Native glass uses the camera axis and squared facing. Its authored
      // reflection colour blends glossy and broad cube response; it is not
      // the multiplicative tint used by opaque model shaders. Environment
      // reflection also uses squared facing and the broad-to-glossy blend.
      float grazing=1.0-((kind==0||kind==4)?facing*facing:facing);float brightness=mix(reflectionBrightness.x,reflectionBrightness.y,grazing);vec3 tint=mix(reflectionPerpTint,reflectionParallelTint,grazing);
      if(nativeModel){vec4 endpoint=gl_FrontFacing?haloReflectionFront:haloReflectionBack;tint=endpoint.rgb;brightness=endpoint.a;}
      float mask=1.0;if(kind==1&&hasMultipurpose){vec4 masks=texture2D(multipurpose,haloUv*baseScale);mask=multipurposeXbox?masks.r:masks.b;}
      else if(bumpIsSpecular&&hasNormal)mask=texture2D(normalMap,haloUv*normalScale).a;
      // Halo uses the lightmap dot product in destination alpha, interpolated
      // towards full reflection by the shader environment brightness scale.
      if(kind==0&&hasLight)mask*=mix(clamp(dot(bakedLight,vec3(128.0,176.0,80.0)/255.0),0.0,1.0),1.0,reflectionLightmapScale);
      float fade=reflectionRange.y>0.0?1.0-clamp((length(haloView)-reflectionRange.x)/max(.001,reflectionRange.y-reflectionRange.x),0.0,1.0):1.0;
      vec3 cubeColour=textureCube(reflectionCube,reflected).rgb;
      vec3 reflectionColour=(kind==0||kind==4)?mix(pow(cubeColour,vec3(8.0)),cubeColour,tint):cubeColour*tint;
      if(localObjectLighting&&kind<=1&&!nativeModel)reflectionColour*=localReflectionTint*localReflectionBrightness;
      base.rgb+=reflectionColour*brightness*mask*fade*(kind==4?1.0-glassOpacity:1.0);}
    // Preserve the model tag's authored combiner order. Reflection remains
    // source-coloured; detail can modulate it only when that flag is set.
    if(kind==1&&detailAfterReflection&&hasDetail)base.rgb=mix(base.rgb,detailBlend(base.rgb,detail,detailFunction),detailAmount);
    if(!alphaBlended)base.a=1.0;
  }
  if(fogEnabled){float amount=clamp((haloDepth-fogNear)/max(0.001,fogFar-fogNear),0.0,1.0)*fogMaximum;
    if(kind>=2){/* TRANSPARENT_FOG */}else base.rgb=mix(base.rgb,fogColor,amount);}
  #ifdef USE_COLOR
  base.rgb*=haloVertexColor;
  #endif
  gl_FragColor=linearOutput?sRGBTransferEOTF(base):base;
}`;
// Texture.clone() marks the shared Three.js Source dirty. Share sampler variants
// across live passes and release the GPU texture with the last owning material.
const variants=new WeakMap<THREE.Texture,Map<number,{texture:THREE.Texture;users:number}>>();
function borrowSampler(source:THREE.Texture,flags:number,release:(()=>void)[]){
  const wrapS=flags&4?THREE.ClampToEdgeWrapping:THREE.RepeatWrapping;
  const wrapT=flags&8?THREE.ClampToEdgeWrapping:THREE.RepeatWrapping;
  const mag=flags&1?THREE.NearestFilter:source.magFilter;
  const min=flags&1?THREE.NearestMipmapNearestFilter:source.minFilter;
  const anisotropy=flags&16?1:source.anisotropy;
  if(source.wrapS===wrapS&&source.wrapT===wrapT&&source.magFilter===mag&&source.minFilter===min&&source.anisotropy===anisotropy)return source;
  let pool=variants.get(source);
  if(!pool){pool=new Map();variants.set(source,pool);}
  let entry=pool.get(flags);
  if(!entry){
    const texture=source.clone();
    texture.wrapS=wrapS;texture.wrapT=wrapT;texture.magFilter=mag;texture.minFilter=min;texture.anisotropy=anisotropy;
    entry={texture,users:0};pool.set(flags,entry);
  }
  entry.users++;
  release.push(()=>{if(--entry.users===0){pool.delete(flags);entry.texture.dispose();}});
  return entry.texture;
}

export function createHaloMaterial(
  base: THREE.Texture|null,
  light: THREE.Texture | null,
  metadata: ShaderPreview | undefined,
  extra: Record<string, THREE.Texture>,
  sky = false,
): THREE.ShaderMaterial {
  if(!base&&!glassWithoutDiffuse(metadata))throw Error('This native shader requires its actual diffuse image.');
  const m=metadata,layerCount=Math.min(4,m?.layers?.length??1),kind=m?.kind==='water'?6:m?.kind==='meter'?5:m?.kind==='glass'?4:m?.kind==='generic'?3:m?.kind==='chicago'?2:m?.kind==='model'?1:0;
  // Use each bitmap's top level, independent of the mip sampled at this distance.
  // Resolve once per binding so a texture swap recalculates both axes.
  const repeat=(layer:THREE.Texture|undefined,index:number)=>{
    const scale=m?.detailScales?.[index]??1;
    const uv=new THREE.Vector2(scale,scale);
    if(kind===1&&index===0)uv.y*=m?.detailVScale||1;
    if(kind===0&&m?.rescaleDetailMaps&&base&&layer){
      const image=base.image as {width:number;height:number}|null;
      const tile=layer.image as {width:number;height:number}|null;
      if(image&&tile&&image.width>0&&image.height>0&&tile.width>0&&tile.height>0)
        uv.set(scale*image.width/tile.width,scale*image.height/tile.height);
    }
    return uv;
  };
  const meter=m?.meter,inputs=m?.meterInputs??nativeMeterInputs(m,undefined);
  if(kind===5&&(!meter||!inputs||inputs.some(v=>!Number.isFinite(v)||v<0||v>1)))throw Error('Native meter inputs are unavailable for this source preview.');
  // Native constants are packed ARGB8 with nearest-even rounding.
  const packed=(value:number)=>{const x=value*255,n=Math.floor(x);return (x-n===.5?(n%2?n+1:n):Math.round(x))/255;};
  const brightness=inputs?.[0]??1,mode2=!!(meter&&meter.flags&8);
  const meterTint=(meter?.tint??[1,1,1]).map(v=>packed(v*(mode2?brightness:1)));
  const blend=m?.framebufferBlend??0;
  const fogCode=blend===1||blend===2?`base.rgb=mix(base.rgb,vec3(${blend===1?'1.0':'0.5'}),amount);`:
    blend>=3?'base.rgb*=1.0-amount;':'base.rgb=mix(base.rgb,fogColor,amount);';
  const motion=(axis:number)=>Array.from({length:4},(_,i)=>{const a=m?.layers?.[i]?.animations?.[axis];
    return a&&a.source===0?new THREE.Vector4(a.function,a.period,a.phase,a.scale):new THREE.Vector4(1,1,0,0);});
  const samplers:(()=>void)[]=[];
  const stageTexture=(source:THREE.Texture|null,i:number)=>{
    if(!source)return null;
    const flags=m?.layers?.[i]?.flags??0;
    if(kind===5&&i===0)return borrowSampler(source,meter!.flags&16?17:0,samplers);
    return flags&13?borrowSampler(source,flags&13,samplers):source;
  };
  const reflection = m?.reflection;
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment
      .replace('/* GENERIC_COMBINER */', genericCombiner(m))
      .replace('/* TRANSPARENT_FOG */', fogCode),
    side: m?.twoSided === false ? THREE.FrontSide : THREE.DoubleSide,
    toneMapped: false,
    transparent: kind >= 2 || !!m?.alphaBlended,
    depthWrite: !sky && kind < 2 && !m?.alphaBlended,
    polygonOffset: !!m?.decal,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: {
      meterMinimum:{value:new THREE.Vector3(...(meter?.gradientMin??[0,0,0]).map(packed))},
      meterMaximum:{value:new THREE.Vector3(...(meter?.gradientMax??[0,0,0]).map(packed))},
      meterBackground:{value:new THREE.Vector3(...(meter?.background??[0,0,0]).map(packed))},
      meterFlash:{value:new THREE.Vector3(...(meter?.flash??[0,0,0]).map(v=>packed(v*(inputs?.[1]??1))))},
      meterParameters:{value:new THREE.Vector4(packed(inputs?.[2]??1),packed(1/Math.max(8*(inputs?.[3]??1),1)),packed(inputs?.[4]??1),packed(brightness))},
      meterTransparencies:{value:new THREE.Vector2(packed(mode2?meter!.meterTransparency:brightness),packed(mode2?meter!.backgroundTransparency:0))},
      meterNegative:{value:!!(meter&&meter.flags&4)},meterTintMode2:{value:mode2},
      reflectionCube: { value: extra.reflectionCube ?? null },
      hasReflection: { value: !!extra.reflectionCube && !!reflection },
      nativeBumpedReflection:{value:kind===6||nativeBumpedReflection(m)},
      rippleTransform:{value:Array.from({length:4},(_,i)=>{
        const ripple=m?.ripples?.[i];
        return ripple&&extra[i?'layer'+i:'normalMap']?new THREE.Vector4(ripple.scale,ripple.strength,...ripple.offset):new THREE.Vector4(0,0,0,0);
      })},
      rippleVelocity:{value:Array.from({length:4},(_,i)=>new THREE.Vector2(...(m?.ripples?.[i]?.velocity??[0,0])))},
      portraitVisor: { value:m?.portraitVisor===true },
      viewToWorld: { value: new THREE.Matrix3() },
      reflectionBrightness: {
        value: new THREE.Vector2(
          reflection?.perpendicularBrightness ?? 0,
          reflection?.parallelBrightness ?? 0,
        ),
      },
      reflectionRange: { value: new THREE.Vector2(reflection?.falloff ?? 0, reflection?.cutoff ?? 0) },
      reflectionLightmapScale: { value: reflection?.lightmapBrightnessScale ?? 1 },
      reflectionPerpTint: { value: new THREE.Vector3(...(reflection?.perpendicularTint ?? [1, 1, 1])) },
      reflectionParallelTint: { value: new THREE.Vector3(...(reflection?.parallelTint ?? [1, 1, 1])) },
      baseMap: { value: kind >= 2 ? stageTexture(base, 0) : base },
      hasBase: { value: !!base },
      glassTintPass: { value: false },
      glassTint: { value: new THREE.Vector3(...(m?.glassTint??[1,1,1])) },
      glassTintMap: { value: extra.glassTintMap??base },
      hasGlassTintMap: { value: !!extra.glassTintMap },
      glassTintScale: { value: m?.glassTintScale??1 },
      lightMap: { value: light ?? base },
      primaryDetail: { value: extra.primaryDetail ?? base },
      secondaryDetail: { value: extra.secondaryDetail ?? base },
      microDetail: { value: extra.microDetail ?? base },
      alphaMask: { value: extra.alphaMask ?? base },
      layer1: { value: stageTexture(extra.layer1 ?? base, 1) },
      layer2: { value: stageTexture(extra.layer2 ?? base, 2) },
      layer3: { value: stageTexture(extra.layer3 ?? base, 3) },
      hasLight: { value: !!light },
      hasPrimary: { value: !!extra.primaryDetail },
      hasSecondary: { value: !!extra.secondaryDetail },
      hasMicro: { value: !!extra.microDetail },
      hasMask: { value: !!extra.alphaMask },
      // Native model decals blend fractional alpha instead of applying the
      // opaque model cutout rule, including older cached preview metadata.
      alphaTest: { value: !!m?.alphaTest && kind !== 4 && !(kind === 1 && m?.alphaBlended) },
      alphaBlended: { value: kind===4 || !!m?.alphaBlended },
      baseEncoded: { value: !!base?.userData.sourceEncoded },
      kind: { value: kind },
      shaderType: { value: m?.shaderType ?? 0 },
      detailFunction: { value: m?.detailFunction ?? 0 },
      detailMask:{value:m?.detailMask??0},
      detailAfterReflection:{value:!!m?.detailAfterReflection},
      bumpIsSpecular:{value:!!m?.bumpIsSpecular},
      microFunction: { value: m?.microDetailFunction ?? 0 },
      primaryRepeat: { value: repeat(extra.primaryDetail,0) },
      secondaryRepeat: { value: repeat(extra.secondaryDetail,1) },
      microRepeat: { value: repeat(extra.microDetail,2) },
      baseScale: { value: new THREE.Vector2(...(m?.uvScale ?? [1, 1])) },
      layerCount: { value: layerCount },
      layerScale: {
        value: Array.from({ length: 4 }, (_, i) => new THREE.Vector2(...(m?.layers?.[i]?.uvScale ?? [1, 1]))),
      },
      layerOffset: {
        value: Array.from(
          { length: 4 },
          (_, i) => new THREE.Vector2(...(m?.layers?.[i]?.uvOffset ?? [0, 0])),
        ),
      },
      layerRotation: { value: Array.from({ length: 4 }, (_, i) => m?.layers?.[i]?.rotation ?? 0) },
      rotationCenter: {
        value: Array.from(
          { length: 4 },
          (_, i) => new THREE.Vector2(...(m?.layers?.[i]?.rotationCenter ?? [0.5, 0.5])),
        ),
      },
      motionU: { value: motion(0) },
      motionV: { value: motion(1) },
      motionRotation: { value: motion(2) },
      time: { value: 0 },
      layerFlags: { value: Array.from({ length: 4 }, (_, i) => m?.layers?.[i]?.flags ?? 0) },
      colorFunction: { value: Array.from({ length: 4 }, (_, i) => m?.layers?.[i]?.colorFunction ?? 0) },
      alphaFunction: { value: Array.from({ length: 4 }, (_, i) => m?.layers?.[i]?.alphaFunction ?? 0) },
      fogEnabled: { value: false },
      fogColor: { value: new THREE.Color() },
      fogNear: { value: 0 },
      fogFar: { value: 1 },
      fogMaximum: { value: 1 },
      localObjectLighting:{value:false},bounceFill:{value:new THREE.Vector3()},bounceDirection:{value:new THREE.Vector3(0,0,-1)},
      localReflectionTint:{value:new THREE.Vector3(1,1,1)},localReflectionBrightness:{value:1},
      overrideLighting: { value: false },
      extraSkyCount: { value: 0 },
      extraSkyColors: { value: Array.from({length:7},()=>new THREE.Vector3()) },
      extraSkyDirections: { value: Array.from({length:7},()=>new THREE.Vector3()) },
      lightDirection: { value: new THREE.Vector3() },
      ambientFill: { value: new THREE.Vector3() },
      sunFill: { value: new THREE.Vector3() },
    },
  });
  Object.assign(material.uniforms,{normalMap:{value:extra.normalMap??base},multipurpose:{value:extra.multipurpose??base},
    hasNativeSelfIllum:{value:!!m?.selfIllumination&&m.selfIllumination.source===0},selfIllumLower:{value:new THREE.Vector3(...(m?.selfIllumination?.lower??[0,0,0]))},selfIllumUpper:{value:new THREE.Vector3(...(m?.selfIllumination?.upper??[0,0,0]))},selfIllumAnimation:{value:new THREE.Vector2(m?.selfIllumination?.function??1,m?.selfIllumination?.period??1)},
    hasChangeColor:{value:!!m?.changeColor},changeColor:{value:new THREE.Vector3(...(m?.changeColor??[1,1,1]))},firstMapScreenspace:{value:!!m?.firstMapScreenspace},scaleFirstMapWithDistance:{value:!!m?.scaleFirstMapWithDistance},
    hasNormal:{value:!!extra.normalMap},hasMultipurpose:{value:!!extra.multipurpose},multipurposeXbox:{value:!!m?.multipurposeXbox},linearOutput:{value:false},
    enhancedNormal:{value:false},enhancedSpecular:{value:false},enhancedSelfIllum:{value:false},normalScale:{value:kind===0&&m?.bumpRepeat?new THREE.Vector2(...m.bumpRepeat):new THREE.Vector2().setScalar(m?.bumpScale||1)},normalStrength:{value:1},specularStrength:{value:.35},selfIllumStrength:{value:1}});
  if(extra.normalMap&&!extra.alphaMask){material.uniforms.alphaMask.value=extra.normalMap;material.uniforms.hasMask.value=true;}
  material.userData.haloSource=true;
  material.userData.haloAnimated=!!(kind===6&&extra.normalMap&&extra.reflectionCube&&m?.ripples?.some(r=>r.velocity.some(v=>v!==0)))||!!m?.layers?.slice(0,4).some(layer=>layer.animations?.some(a=>a.source===0&&a.function>=2&&a.scale!==0)) ||
    (kind===3&&!!m?.stages?.some(stage=>stage.constant0Function>=2&&stage.constant0Lower.some((value,index)=>value!==stage.constant0Upper[index])))||
    (m?.selfIllumination?.source===0&&m.selfIllumination.function>=2&&m.selfIllumination.lower.some((value,index)=>value!==m.selfIllumination!.upper[index]));
  material.userData.sky=sky;
  material.addEventListener('dispose',()=>samplers.splice(0).forEach(release=>release()));
  if(kind>=2||m?.alphaBlended)applyHaloBlend(material,blend);
  if(kind===4){
    // Diffuse alpha attenuates both the already tinted scene and reflection.
    // Use createHaloMaterialPasses for the preceding authored tint stage.
    material.blending=THREE.CustomBlending;material.blendEquation=THREE.AddEquation;
    material.blendSrc=THREE.OneFactor;material.blendDst=THREE.OneMinusSrcAlphaFactor;
    material.blendSrcAlpha=THREE.ZeroFactor;material.blendDstAlpha=THREE.OneFactor;
    material.depthWrite=false;
  }
  if(kind===5){
    material.blending=THREE.CustomBlending;material.blendEquation=THREE.AddEquation;
    material.blendSrc=mode2?THREE.ConstantColorFactor:THREE.OneFactor;
    material.blendDst=mode2?THREE.SrcAlphaFactor:THREE.ConstantColorFactor;
    material.blendColor=new THREE.Color().setRGB(...meterTint as [number,number,number],THREE.LinearSRGBColorSpace);
    // Halo writes RGB only for meter surfaces.
    material.blendSrcAlpha=THREE.ZeroFactor;material.blendDstAlpha=THREE.OneFactor;
    material.userData.haloMeter={inputs,scope:'source-preview',unfiltered:!!(meter!.flags&16)};
  }
  return material;
}
/** Ordered passes for the one shared native renderer. Only glass needs a
 * preceding tint operation, and neutral tint costs no additional draw call.
 * Passes share immutable source textures; no copied images or GPU snapshots. */
export function createHaloMaterialPasses(...args:Parameters<typeof createHaloMaterial>):THREE.ShaderMaterial[]{
  const surface=createHaloMaterial(...args),metadata=args[2],extra=args[3];
  if(metadata?.kind!=='glass'||(!extra.glassTintMap&&(metadata.glassTint??[1,1,1]).every(value=>value===1)))return[surface];
  const tint=new THREE.ShaderMaterial({
    vertexShader:surface.vertexShader,fragmentShader:surface.fragmentShader,
    uniforms:{...surface.uniforms,glassTintPass:{value:true}},
    side:surface.side,toneMapped:false,transparent:true,depthWrite:false,
    polygonOffset:surface.polygonOffset,polygonOffsetFactor:surface.polygonOffsetFactor,polygonOffsetUnits:surface.polygonOffsetUnits,
    blending:THREE.CustomBlending,blendEquation:THREE.AddEquation,
    blendSrc:THREE.ZeroFactor,blendDst:THREE.SrcColorFactor,
    blendSrcAlpha:THREE.ZeroFactor,blendDstAlpha:THREE.OneFactor,
  });
  tint.userData={...surface.userData,haloAnimated:false,haloGlassPass:'tint'};
  surface.userData.haloGlassPass='surface';
  return[tint,surface];
}
export function updateHaloMaterial(material: THREE.Material, scene: THREE.Scene, camera: THREE.Camera, redraw?:()=>void) {
  if(!material.userData.haloSource)return;
  const m=material as THREE.ShaderMaterial,fog=scene.fog as (THREE.Fog&{maximumDensity?:number})|null;
  m.uniforms.time.value=performance.now()/1000;
  // Only an animated surface actually submitted by the renderer requests its
  // next frame. Off-screen effects do not keep a static editor spinning.
  if(material.userData.haloAnimated)redraw?.();
  m.uniforms.viewToWorld.value.setFromMatrix4(camera.matrixWorld);
  m.uniforms.fogEnabled.value=!!fog&&!material.userData.sky;
  if(fog){m.uniforms.fogColor.value.copy(fog.color).convertLinearToSRGB();m.uniforms.fogNear.value=fog.near;m.uniforms.fogFar.value=fog.far;m.uniforms.fogMaximum.value=fog.maximumDensity??1;}
  const environment=scene.userData.gsEnvironment;
  const features=scene.userData.gsRenderFeatures;
  m.uniforms.linearOutput.value=!!scene.userData.gsLinearOutput;
  m.uniforms.enhancedNormal.value=(features?.normalMaps??true)&&!material.userData.sky;
  m.uniforms.enhancedSpecular.value=!!features?.enabled&&!!features.specular;
  m.uniforms.enhancedSelfIllum.value=!!features?.enabled&&!!features.selfIllumination;
  m.uniforms.normalStrength.value=features?.normalStrength??1;
  m.uniforms.specularStrength.value=features?.specularStrength??.35;
  m.uniforms.selfIllumStrength.value=features?.selfIllumStrength??1;
  // Placed native objects need the verified source sky just as tag previews do.
  // Baked BSP pages keep their own illumination; an explicit user override
  // retains its existing scope. Missing source lighting never invents a rig.
  const sourceObjectLighting=material.userData.haloSourceObject&&environment?.sourceObjectLighting&&!m.uniforms.hasLight.value;
  m.uniforms.overrideLighting.value=!!(environment?.overrideLighting||sourceObjectLighting)&&!!environment?.value?.previewEnabled&&!material.userData.sky;
  const local=material.userData.haloObjectLighting as SourceObjectLighting|undefined;
  const useLocal=!!local&&!!material.userData.haloSourceObject&&!m.uniforms.hasLight.value&&!material.userData.sky&&!environment?.overrideLighting;
  m.uniforms.localObjectLighting.value=useLocal;
  if(useLocal){
    m.uniforms.overrideLighting.value=false;
    m.uniforms.ambientFill.value.fromArray(local!.ambient);m.uniforms.sunFill.value.fromArray(local!.primary);
    m.uniforms.lightDirection.value.fromArray(local!.primaryDirection).transformDirection(camera.matrixWorldInverse);
    m.uniforms.bounceFill.value.fromArray(local!.bounce);m.uniforms.bounceDirection.value.fromArray(local!.bounceDirection).transformDirection(camera.matrixWorldInverse);
    m.uniforms.localReflectionTint.value.fromArray(local!.reflection);m.uniforms.localReflectionBrightness.value=local!.reflectionBrightness;
  }
  const additional=environment?.value?.additionalLights??[];
  const count=m.uniforms.overrideLighting.value&&!useLocal?additional.length:0;
  m.uniforms.extraSkyCount.value=count;
  for(let index=0;index<count;index++){
    const light=additional[index];
    m.uniforms.extraSkyColors.value[index].fromArray(light.color).multiplyScalar(light.intensity);
    m.uniforms.extraSkyDirections.value[index].fromArray(skyLightDirection(light.azimuth,light.elevation)).transformDirection(camera.matrixWorldInverse);
  }
  if(!useLocal&&environment?.value){const v=environment.value;m.uniforms.lightDirection.value.fromArray(sunlightPosition(v)).transformDirection(camera.matrixWorldInverse);
    m.uniforms.ambientFill.value.fromArray(v.ambientColor).multiplyScalar(v.ambientIntensity);m.uniforms.sunFill.value.fromArray(v.sunColor).multiplyScalar(v.sunIntensity);}
}

/** Only the last committed set of passes for a mesh may be reused. Streaming a
 * different page rebuilds the texture dictionary, even for unchanged roles. */
export function resolveHaloPasses(previous: HaloPassBinding | undefined,
  ...inputs: Parameters<typeof createHaloMaterial>) {
  if (previous) {
    const [base, light, metadata, extra, sky] = previous.inputs;
    if (base === inputs[0] && light === inputs[1] && metadata === inputs[2] && sky === inputs[4] &&
      (extra === inputs[3] || (Object.keys(extra).length === Object.keys(inputs[3]).length &&
        Object.keys(extra).every(role => extra[role] === inputs[3][role])))) return previous;
  }
  return { inputs, passes: createHaloMaterialPasses(...inputs) };
}
export interface HaloPassBinding {
  inputs: Parameters<typeof createHaloMaterial>;
  passes: THREE.ShaderMaterial[];
}
