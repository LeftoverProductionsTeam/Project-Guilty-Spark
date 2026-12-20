import type {MeshData,ShaderPreview,TagEdit} from './types';

export const isReflectionField = (key: string) => key.startsWith('shader-reflection-');

export function withEditedReflections(
  shaders: Record<number, ShaderPreview>,
  edits: readonly TagEdit[] = [],
): Record<number, ShaderPreview> {
  let result = shaders;
  for (const {tagId, fieldKey, value} of edits) {
    const shader = result[tagId];
    if (!isReflectionField(fieldKey) || !shader?.reflection || !Number.isFinite(value) || value < 0 || value > 1) continue;
    const [, , angle, component] = fieldKey.split('-');
    if (angle !== 'face' && angle !== 'edge') continue;
    const reflection = {...shader.reflection};
    if (component === 'strength') {
      reflection[angle === 'face' ? 'perpendicularBrightness' : 'parallelBrightness'] = value;
    } else {
      const channel = ['red', 'green', 'blue'].indexOf(component);
      if (channel < 0) continue;
      const tint = angle === 'face' ? 'perpendicularTint' : 'parallelTint';
      reflection[tint] = [...reflection[tint]];
      reflection[tint][channel] = value;
    }
    if (result === shaders) result = {...shaders};
    result[tagId] = {...shader, reflection};
  }
  return result;
}
/** Only an explicitly null native glass diffuse map permits texture-free
 * diffuse contribution. Missing/corrupt required images remain failures. */
export const glassWithoutDiffuse=(shader:ShaderPreview|undefined|null)=>shader?.kind==='glass'&&shader.glassDiffuseAbsent===true;
/** Native bumped cube reflection is source behavior, independent of optional enhancements. */
export const nativeBumpedReflection=(shader:ShaderPreview|undefined|null)=>shader?.kind==='environment'&&shader.reflection?.nativeType===0;
/** Labels emitted by the bounded native shader readers. Keep the preview and
 * world paths in agreement; generic transparent stages are not Chicago tags. */
export function nativeShaderTextureRole(label: string): string | undefined {
  const role: Record<string, string> = {
    'Base map': 'base', 'Diffuse map': 'base', 'Primary detail map': 'primaryDetail',
    'Detail map': 'primaryDetail', 'Secondary detail map': 'secondaryDetail',
    'Micro detail map': 'microDetail', 'Bump map': 'normalMap', 'Multipurpose map': 'multipurpose',
    'Background tint map': 'glassTintMap',
  };
  return role[label] ?? (/^(?:Chicago|Transparent) layer [1-3]$/.test(label) ? `layer${label.at(-1)}` : undefined);
}

/** Count actual triangles without source material attribution, including models
 * whose unsupported references were correctly refused by the native reader.
 * Null is malformed metadata, never proof of complete material coverage. */
export function unassignedNativeTriangles(mesh:Pick<MeshData,'indices'|'materialRanges'>):number|null {
  const total=mesh.indices.length,ranges=mesh.materialRanges??[];
  if(total%3||ranges.length>16384)return null;
  let end=0,covered=0;
  for(const range of [...ranges].sort((a,b)=>a.indexStart-b.indexStart)){
    const start=range.indexStart,count=range.indexCount,stop=start+count;
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||start<0||count<=0||start%3||count%3||stop>total)return null;
    covered+=Math.max(0,stop-Math.max(end,start));end=Math.max(end,stop);
  }
  return (total-covered)/3;
}

/** No animation block uses Halo's default 1. An object with unknown source
 * outputs must not silently acquire that default or fabricated live telemetry. */
export function nativeMeterInputs(shader:ShaderPreview|undefined|null,values:MeshData['stationaryFunctionValues']):[number,number,number,number,number]|null{
 if(shader?.kind!=='meter'||!shader.meter||shader.meter.sources.length!==5||shader.meter.sources.some(v=>!Number.isInteger(v)||v<0||v>4))return null;
 const result=shader.meter.sources.map(source=>source===0||values===undefined?1:source>=1&&source<=4?values?.[source-1]:null);
 return result.every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1)?result as [number,number,number,number,number]:null;
}

const bitmapRoles: Readonly<Record<string, string | undefined>> = {
  'shader-base-bitmap': 'base',
  'shader-bump-bitmap': 'normalMap',
  'shader-multipurpose-bitmap': 'multipurpose',
  'shader-primary-detail-bitmap': 'primaryDetail',
  'shader-secondary-detail-bitmap': 'secondaryDetail',
  'shader-micro-detail-bitmap': 'microDetail',
  'shader-layer-1-bitmap': 'layer1',
  'shader-layer-2-bitmap': 'layer2',
  'shader-layer-3-bitmap': 'layer3',
};

export function materialBitmapRole(key: string) {
  return bitmapRoles[key];
}

// A datum is local to one map. Never apply another revision's edits to it.
export function linkedShaderEdits(project:Pick<import('./types').Project,'source'|'tagEdits'>|undefined,hash:string|undefined) {
  return project && hash && project.source?.sha256===hash
    ? project.tagEdits.filter(edit=>materialBitmapRole(edit.fieldKey)||isReflectionField(edit.fieldKey))
    : [];
}

/** Forerunner plasma_energy uses additive source alpha scaled by the
 * object's A-D intensity raised to a positive exponent. A fresh, undamaged
 * object with zero output contributes no pixels or depth. Keep unknown
 * inputs distinct from zero, including a standalone model without a unit. */
export function inactivePlasma(shader:ShaderPreview|undefined, values:MeshData['stationaryFunctionValues']){
  const source=shader?.plasmaIntensitySource;
  return shader?.kind==='plasma' && source!==undefined && Number.isInteger(source)
    && source>=1 && source<=4 && values?.[source-1]===0;
}
