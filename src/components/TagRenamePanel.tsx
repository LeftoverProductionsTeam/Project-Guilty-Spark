import { useEffect, useState } from 'react';
import { Pencil } from 'lucide-react';
import type { MapInspection, Project, Tag } from '../types';
import { renamedTagPath, queueTagRename } from '../tagRenames';
import { shortPath } from '../editor';

export default function TagRenamePanel({project, inspection, tag, edit, inline = false}: {
  project: Project; inspection: MapInspection; tag: Tag; edit: (project: Project, description: string) => void; inline?: boolean;
}) {
  const path = renamedTagPath(project, tag);
  const [value, setValue] = useState(shortPath(path)), [error, setError] = useState('');
  useEffect(() => { setValue(shortPath(path)); setError(''); }, [project.id, tag.id, path]);
  const root = ['scnr', 'sbsp', 'matg'].includes(tag.class);
  const Container = inline ? "section" : "details", Heading = inline ? "h3" : "summary";
  return <Container className="tag-rename-panel">
    <Heading><Pencil size={12}/> {path !== tag.path ? 'Rename pending' : 'Rename tag'}</Heading>
    {root ? <p>This tag needs its original path to build.</p> : <>
      <form onSubmit={event => {
        event.preventDefault();
        try { edit(queueTagRename(project, inspection, tag, value), `Rename tag ${shortPath(tag.path)} → ${value.trim()}`); setError(''); }
        catch(reason) { setError(String(reason)); }
      }}>
        <label><input aria-label="New tag name or path" value={value} maxLength={240} onChange={event => {setValue(event.target.value);setError('');}} placeholder="New name or folder/name"/></label>
        <button type="submit" disabled={!value.trim() || value.trim() === shortPath(path)}>Apply</button>
        {path !== tag.path && <button type="button" onClick={() => edit({...project, tagRenames: project.tagRenames?.filter(rename => rename.sourceTagId !== tag.id)}, 'Restore original tag name')}>Reset name</button>}
      </form>
      <small>Use folder/name to move. Rebuild a copy to update references.</small>
      {path !== tag.path && <code className="wrap-code">{path}</code>}
      {error && <p role="alert">{error}</p>}
    </>}
  </Container>;
}
