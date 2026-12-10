import type { ReactNode } from 'react';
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
        title={select ? 'Shift-click to select all items in this category' : undefined}
        aria-description={select ? 'Shift-click or Shift+Enter to select all items in this category' : undefined}
        onClick={event => {
          event.preventDefault();
          if (event.shiftKey && select) select();
          else if (!searching) setCollapsed(!collapsed);
        }}
        onKeyDown={event => {
          if (event.shiftKey && select && (event.key==='Enter' || event.key===' ')) {
            event.preventDefault();
            select();
          }
        }}>
        <strong>{label}</strong><small>{count}</small>
      </summary>
      <div className="outliner-children">{children}</div>
    </details>
  </section>;
}
