import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fieldValue, shortPath } from '../editor';
import { readOwnedBitmapImage } from '../ownedBitmapPreview';
import { renamedTagPath } from '../tagRenames';
import type { Project, Tag, TagField } from '../types';
import BitmapPreview from './BitmapPreview';
import '../materialBitmapSwap.css';

export function materialBitmapField(tag: Tag | undefined) {
  return tag?.fields.find(field => field.key === 'shader-base-bitmap' && field.kind === 'reference');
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
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const value = fieldValue(project, shader, field);
  const current = tags.find(tag => tag.id === value && tag.class === 'bitm');
  const currentPath = current ? renamedTagPath(project, current) : '';
  const bitmaps = useMemo(() => tags.filter(tag => tag.class === 'bitm'), [tags]);
  const text = query.trim().toLowerCase();
  const matches = open ? bitmaps.filter(tag => tag.id !== value &&
    (tag.path.toLowerCase().includes(text) || renamedTagPath(project, tag).toLowerCase().includes(text))) : [];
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

  return <section className="material-bitmap-swap" aria-label="Material bitmap">
    <div className="material-bitmap-current">
      {current && <BitmapPreview key={current.id} project={project} tagId={current.id} compact />}
      <div className="material-bitmap-name">
        <span>Current bitmap</span>
        <strong title={currentPath}>{currentPath ? shortPath(currentPath) : 'Unavailable'}</strong>
        <div className="material-bitmap-actions">
          <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>Swap bitmap</button>
          {value !== field.value && <button type="button" onClick={() => void swap(field.value)}>Reset bitmap</button>}
        </div>
      </div>
    </div>
    {open && <div id={id} className="material-bitmap-results">
      <input type="search" aria-label="Find a bitmap in this map" placeholder="Search this map’s bitmaps…" value={query}
        onChange={event => setQuery(event.currentTarget.value)} />
      <label>Replace with <select aria-label="Replace with bitmap" value="" disabled={!matches.length}
        onChange={event => { if (event.currentTarget.value) void swap(Number(event.currentTarget.value)); }}>
        <option value="">{matches.length ? 'Choose a bitmap…' : 'No matching bitmaps'}</option>
        {matches.slice(0, 100).map(tag => <option key={tag.id} value={tag.id}>{renamedTagPath(project, tag)}</option>)}
      </select></label>
      {matches.length > 100 && <small>{matches.length} matches. Search to narrow the list.</small>}
    </div>}
    {(loading || error) && <small role="status">{loading ? 'Loading bitmap…' : error}</small>}
  </section>;
}
