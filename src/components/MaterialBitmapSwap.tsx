import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { fieldValue, shortPath } from '../editor';
import { readOwnedBitmapImage } from '../ownedBitmapPreview';
import { renamedTagPath } from '../tagRenames';
import type { Project, Tag, TagField } from '../types';
import BitmapPreview from './BitmapPreview';
import '../materialBitmapSwap.css';

const bitmapRoles: Readonly<Record<string, string | undefined>> = {
  'shader-base-bitmap': 'base',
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

export function materialBitmapFields(tag: Tag | undefined) {
  return tag?.fields.filter(field => field.kind === 'reference' && materialBitmapRole(field.key)) ?? [];
}

export function materialBitmapField(tag: Tag | undefined) {
  return materialBitmapFields(tag)[0];
}

export default function MaterialBitmapSwap({
  project, shader, field, tags, change,
}: {
  project: Project;
  shader: Tag;
  field: TagField;
  tags: Tag[];
  change: (field: TagField, value: number) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const value = fieldValue(project, shader, field);
  const bitmaps = useMemo(() => tags.filter(tag => tag.class === 'bitm').map(tag => {
    const path = renamedTagPath(project, tag);
    const parts = path.split(/[\\/]/);
    return {id:tag.id, path, label:shortPath(path) + (parts.length > 1 ? ' · ' + parts.slice(0,-1).join('/') : '')};
  }).sort((a,b) => a.label.localeCompare(b.label)), [tags,project.tagRenames]);
  const label = field.key === 'shader-base-bitmap' ? 'Bitmap' : field.label;
  const current = bitmaps.find(tag => tag.id === value);
  useEffect(() => {
    setLoading(false);
    setError('');
    return () => { latest.current++; };
  }, [project.source, project.tagEdits, shader.id, value]);

  async function swap(replacement: number) {
    const revision = ++latest.current;
    setLoading(true);
    setError('');
    try {
      if (replacement !== field.value) await readOwnedBitmapImage(project, replacement, 0);
      if (revision === latest.current) change(field, replacement);
    } catch {
      if (revision === latest.current) setError('This bitmap could not be loaded. Choose another 2D bitmap from this map.');
    } finally {
      if (revision === latest.current) setLoading(false);
    }
  }

  return <section className="material-bitmap-swap" aria-label={label}>
    <div className="material-bitmap-current">
      {current && <BitmapPreview key={current.id} project={project} tagId={current.id} compact />}
      <div className="material-bitmap-controls">
        <label>{label}
          <select value={value} title={field.key === 'shader-multipurpose-bitmap'
            ? [current?.path, 'Material mask for effects such as reflection and color.'].filter(Boolean).join(' · ')
            : current?.path} onChange={event => void swap(Number(event.currentTarget.value))}>
            {!current && <option value={value} disabled>Unavailable</option>}
            {bitmaps.map(tag => <option key={tag.id} value={tag.id}>{tag.label}</option>)}
          </select>
        </label>
        <button type="button" className="field-reset" title={`Reset ${label}`} aria-label={`Reset ${label}`}
          disabled={value === field.value} onClick={() => void swap(field.value)}>
          <RotateCcw size={13} />
        </button>
      </div>
    </div>
    {(loading || error) && <small role="status">{loading ? 'Loading bitmap…' : error}</small>}
  </section>;
}
