import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Project, Tag } from '../types';
import { bitmapChoices } from '../tagRenames';
import { firstPersonClipSource } from '../editor';
import { modelTextureChanges } from './MaterialBitmapSwap';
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
it('uses only a verified donor graph for a replacement first-person model',()=>{
  const gun=(id:number,mesh:number,graph:number):Tag=>({...weapon,id,references:[
    {label:'First-person model',targetId:mesh,class:'mod2',offset:24},
    {label:'First-person animation graph',targetId:graph,class:'antr',offset:40},
  ]});
  const original=gun(1,2,10), donor=gun(5,4,11), variant=gun(6,4,11);
  const set=[original,...tags.slice(1),donor,variant,...[10,11].map(id=>({...model(id,'fp'),class:'antr'}))];
  expect(firstPersonClipSource(set,tags[3],original)?.weapon.id).toBe(5);
  expect(firstPersonClipSource(set,tags[3])?.graph.id).toBe(11);
  const mixed=[...set,gun(7,4,10)];
  expect(firstPersonClipSource(mixed,tags[3],original)).toBeUndefined();
  expect(firstPersonClipSource(mixed,tags[3],variant)?.weapon.id).toBe(6);
  expect(firstPersonClipSource(set.filter(t=>t.id!==11),tags[3])).toBeUndefined();
  expect(firstPersonClipSource(set,{...tags[3],external:true})).toBeUndefined();
});

it('shares sorted material choices across slots and invalidates on rename, undo and map changes',()=>{
  const bitmaps=[...tags,{...model(12,'sky/b'),class:'bitm'},{...model(13,'metal/a'),class:'bitm'}];
  const original=bitmapChoices(bitmaps);
  expect(original.items.map(item=>item.label)).toEqual(['a · metal','b · sky']);
  expect(bitmapChoices(bitmaps)).toBe(original);
  const edits=[{sourceTagId:13,path:'sky/z'}];
  const changed=bitmapChoices(bitmaps,edits);
  expect(changed.byId.get(13)?.label).toBe('z · sky');
  expect(changed.items[0].id).toBe(12);
  expect(bitmapChoices(bitmaps,edits)).toBe(changed);
  expect(bitmapChoices(bitmaps).items).toEqual(original.items);
  expect(bitmapChoices(tags).byId.has(13)).toBe(false);
});

it('matches only the displayed mesh and compatible slots, including staged first-person edits',()=>{
  const surface=(id:number,kind='soso'):Tag=>({
    ...model(id,'surface'), class:kind,
    fields:['shader-base-bitmap','shader-multipurpose-bitmap'].map((key,index)=>({
      ...weapon.fields[0], targetClass:'bitm', key, value:id===10?20+index:22,
    })),
  });
  const source=surface(10);
  const all=[source,surface(11),surface(12,'senv'),surface(13),{...surface(14),external:true},
    ...[20,21,22,23].map(id=>({...model(id,'image'),class:'bitm'}))];
  const edited={...project,tagEdits:[{tagId:10,fieldKey:'shader-base-bitmap',value:23}]};
  const copy=(ids:number[],layers:boolean)=>modelTextureChanges(edited,all,source,ids,layers)
    .otherSurfaces.map(({material,changes})=>[material.id,...changes.map(c=>c.value)]);
  expect(copy([10,11,11,12,14,99],true)).toEqual([[11,23,21],[12,23]]);
  expect(copy([10,13],false)).toEqual([[13,23]]);
  expect(copy([11,12],true)).toEqual([]);
  expect(copy([],true)).toEqual([]);
});
