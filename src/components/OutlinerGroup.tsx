import type { ReactNode } from 'react';
import { Folder, FolderOpen } from 'lucide-react';
import { useMapState } from '../mapSession';

export function matchesOutlinerSearch(query: string, ...labels: (string | undefined)[]) {
  const text = labels.filter(Boolean).join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(term => text.includes(term));
}

export default function OutlinerGroup({projectId, label, count, searching, select, children}: {
  projectId: string;
  label: string;
  count: number;
  searching?: boolean;
  select?: () => void;
  children: ReactNode;
}) {
  const key = label.toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,60);
  const [collapsed, setCollapsed] = useMapState(projectId,`outliner.folder.${key}`,false);
  const open = searching || !collapsed;
  return <section className="outliner-group" aria-label={label}>
    <details open={open}>
      <summary className="outliner-group-header" aria-label={`${label} folder`}
        onClick={event => {event.preventDefault();if (!searching) setCollapsed(!collapsed);}}>
        {open ? <FolderOpen size={14} /> : <Folder size={14} />}
        <strong>{label}</strong><small>{count}</small>
      </summary>
      {select && <button type="button" className="small-button outliner-select-group" aria-label={`Select group: ${label}`} onClick={select}>Select all</button>}
      {children}
    </details>
  </section>;
}
