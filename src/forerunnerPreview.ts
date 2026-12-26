export type ForerunnerPreview = 'default' | 'ray' | 'path';

// One choice for the Play controls in this window. Never write it to a map or runtime profile.
let preview: ForerunnerPreview = 'default';
const listeners = new Set<() => void>();

export function getForerunnerPreview(): ForerunnerPreview {
  return preview;
}

export function setForerunnerPreview(value: string) {
  const next = value === 'ray' || value === 'path' ? value : 'default';
  if (preview === next) return;
  preview = next;
  for (const notify of listeners) notify();
}

export function subscribeForerunnerPreview(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
