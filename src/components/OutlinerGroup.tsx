import type { ReactNode } from 'react';

export function matchesOutlinerSearch(query: string, ...labels: (string | undefined)[]) {
  const text = labels.filter(Boolean).join(' ').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(term => text.includes(term));
}

export default function OutlinerGroup({label, count, select, children}: {
  label: string;
  count: number;
  select?: () => void;
  children: ReactNode;
}) {
  return <section className="outliner-group" aria-label={label}>
    <div className="outliner-group-header">
      <strong>{label}</strong><small>{count}</small>
      {select && <button type="button" className="small-button" aria-label={`Select group: ${label}`} onClick={select}>Select all</button>}
    </div>
    {children}
  </section>;
}
