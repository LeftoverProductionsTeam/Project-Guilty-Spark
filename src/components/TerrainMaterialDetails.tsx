import { effectiveReferenceId, formatNumber, shortPath } from '../editor';
import { renamedTagPath } from '../tagRenames';
import type { MapInspection, Project, Tag, TagField } from '../types';
import { materialBitmapFields } from './MaterialBitmapSwap';

export default function TerrainMaterialDetails({
  project, inspection, shader, shaderPath, onOpenShader, onReplaceBitmap,
}: {
  project: Project;
  inspection?: MapInspection | null;
  shader?: Tag;
  shaderPath?: string | null;
  onOpenShader?: () => void;
  onReplaceBitmap?: (field: TagField) => void;
}) {
  const fields = materialBitmapFields(shader);
  const preview = shader?.shaderPreview;
  const path = shader ? renamedTagPath(project, shader) : shaderPath;
  const bitmaps = shader?.references.filter(reference => reference.class === 'bitm') ?? [];
  return <section className="terrain-material-inspector" aria-label="Shared material" data-shader-tag={shader?.id}>
    <strong>Shared material</strong>
    <p className="subtle">Changes to a shared shader affect every surface that uses it.</p>
    <div className="terrain-material-rows">
      <div><span>Shader</span><strong title={path ?? undefined}>{path ? shortPath(path) : 'Unavailable'}</strong></div>
      {shader && bitmaps.map(reference => {
        const id = effectiveReferenceId(project, shader, reference);
        const target = inspection?.tags.find(tag => tag.id === id && tag.class === 'bitm');
        const bitmapPath = target && renamedTagPath(project, target);
        const field = fields.find(candidate => candidate.offset === reference.offset);
        const label = /^(base|diffuse) map$/i.test(reference.label) ? 'Base bitmap' : reference.label;
        return <div key={reference.offset} data-bitmap-role={field?.key} data-bitmap-tag={target?.id}>
          <span>{label}</span><strong title={bitmapPath}>{bitmapPath ? shortPath(bitmapPath) : 'Unavailable'}</strong>
          {field && onReplaceBitmap && <button type="button" className="small-button"
            aria-label={'Browse replacement for '+label.toLowerCase()} onClick={() => onReplaceBitmap(field)}>Replace</button>}
        </div>;
      })}
      {preview && <>
        <div><span>Shader class</span><strong>{shader?.class}</strong></div>
        <div><span>UV tiling</span><strong>{preview.uvScale.map(value => formatNumber(value)).join(' × ')}</strong></div>
        {preview.detailScales && <div><span>{preview.rescaleDetailMaps?'Detail tiling · match image size':'Detail tiling'}</span>
          <strong title="Primary, secondary and micro detail">{preview.detailScales.map(value => formatNumber(value)).join(' / ')}</strong></div>}
        {preview.bumpScale != null && <div><span>Bump scale</span><strong>{preview.bumpRepeat?.map(value=>formatNumber(value)).join(' × ') ?? formatNumber(preview.bumpScale)}</strong></div>}
        <div><span>Alpha test</span><strong>{preview.alphaTest ? 'On' : 'Off'}</strong></div>
        <div><span>Two-sided</span><strong>{preview.twoSided ? 'On' : 'Off'}</strong></div>
      </>}
    </div>
    {!shader && path && <p className="subtle">Connect the source map to inspect this shader’s textures.</p>}
    {onOpenShader && <button type="button" onClick={onOpenShader}>Open shared material in Tag Editor</button>}
  </section>;
}
