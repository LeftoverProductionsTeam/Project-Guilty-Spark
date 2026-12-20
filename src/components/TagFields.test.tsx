import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Project, Tag } from '../types';
import TagFields from './TagFields';

const model = (id: number, path: string): Tag => ({
  id, index: id, path, class: 'mod2', external: false, dataOffset: 0, fields: [], references: [],
});
const weapon: Tag = {
  ...model(1, 'weapons/pistol/pistol'), class: 'weap',
  fields: [
    { label: 'First-person model', kind: 'reference', key: 'ref-24', targetClass: 'mod2', value: 2, offset: 24, unit: '', min: 0, max: 100 },
    { label: 'World model', kind: 'reference', key: 'ref-48', targetClass: 'mod2', value: 3, offset: 48, unit: '', min: 0, max: 100 },
  ],
};
const tags = [weapon, model(2,'weapons\\pistol\\fp\\fp'), model(3,'weapons/pistol/pistol'), model(4,'weapons/plasma pistol/fp/fp')];
const project = {tagEdits: [{tagId: 1, fieldKey: 'ref-24', value: 4}]} as Project;

it.each([false,true])('keeps one identified model field next to the preview, compact=%s',compact=>{
  const props = {project, tag: weapon, tags, compact, change: ()=>{}, onNavigate: ()=>{}};
  const picker = renderToStaticMarkup(<TagFields {...props} firstPersonField="only"/>);
  const rest = renderToStaticMarkup(<TagFields {...props} firstPersonField="omit"/>);
  expect(picker).toContain('Open First-person model tag');
  expect(picker).toContain('pistol · weapons\\pistol\\fp\\fp');
  expect(picker).toContain('selected="">plasma pistol · weapons/plasma pistol/fp/fp');
  expect(picker).not.toContain('World model');
  expect(rest).toContain('World model');
  expect(rest).not.toContain('First-person model');
  expect(renderToStaticMarkup(<TagFields {...props} tag={{...weapon,fields:weapon.fields.slice(1)}} firstPersonField="only"/>)).toBe('');
});