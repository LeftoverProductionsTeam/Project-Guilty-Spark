import { bitmapChanges } from '../useBitmapChanges';
import { afterProjectMutation, projectMutationPending } from '../projectMutation';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { Project, Tag } from '../types';
import { bitmapChoices } from '../tagRenames';
import { firstPersonClipSource } from '../editor';
import { modelTextureChanges, sceneryArtworkTarget } from './MaterialBitmapSwap';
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

it.each([false,true])('explains the CE visibility bound before saving a copy, compact=%s',compact=>{
  const tag = {...weapon,fields:['bounding-radius','render-bounding-radius'].map((key,i)=>({
    key, label:i?'Render radius':'Bounding radius', kind:'f32' as const, offset:i?260:4, min:0, max:10000, unit:'world units', value:1, targetClass:null,
  }))};
  const tagEdits = [{tagId:1,fieldKey:'bounding-radius',value:2}];
  const render = () => renderToStaticMarkup(<TagFields project={{...project,tagEdits}} tag={tag} tags={[tag]} compact={compact} change={()=>{}} />);
  expect(render()).toContain('will raise Render radius to 2');
  tagEdits.push({tagId:1,fieldKey:'render-bounding-radius',value:1.5});
  expect(render()).toContain('Set Render radius to at least 2');
  tagEdits[1].value=3;
  expect(render()).not.toContain('role="status"');
});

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
  expect(sceneryArtworkTarget(project,all,source)?.id).toBe(20);
  expect(sceneryArtworkTarget(edited,all,source)?.id).toBe(23);
  expect(sceneryArtworkTarget(edited,all,{...source})).toBeUndefined();
  expect(sceneryArtworkTarget(edited,all.map(t=>t.id===23?{...t,external:true}:t),source)).toBeUndefined();
  expect(sceneryArtworkTarget(edited,all.filter(t=>t.id!==23),source)).toBeUndefined();
  const copy=(ids:number[],layers:boolean)=>modelTextureChanges(edited,all,source,ids,layers)
    .otherSurfaces.map(({material,changes})=>[material.id,...changes.map(c=>c.value)]);
  expect(copy([10,11,11,12,14,99],true)).toEqual([[11,23,21],[12,23]]);
  expect(copy([10,13],false)).toEqual([[13,23]]);
  expect(copy([11,12],true)).toEqual([]);
  expect(copy([],true)).toEqual([]);
});

function pendingTextures(id:string) {
  const shader={...model(10,'metal'),class:'soso',fields:['shader-base-bitmap','shader-multipurpose-bitmap'].map((key,offset)=>({
    ...weapon.fields[0], key, offset, targetClass:'bitm', value:20,
  }))};
  const loads=new Map<number,()=>void>();
  const messages:string[]=[];
  const editor={
    project:{...project,id},tags:[shader,...[20,21,22].map(id=>({...model(id,'image'),class:'bitm'}))],
    edit:(next:Project)=>{editor.project=next;},
    notify:(message:string)=>{messages.push(message);},
  };
  const changes=bitmapChanges(()=>editor,(_,bitmap)=>new Promise<void>(resolve=>loads.set(bitmap,resolve)));
  return {editor,shader,loads,messages,...changes};
}

it('saves both slots after reverse-order validation without losing other edits',async()=>{
  const {editor,shader,loads,change}=pendingTextures('concurrent-slots');
  const base=change(shader,shader.fields[0],21);
  const mask=change(shader,shader.fields[1],22);
  const save=afterProjectMutation(editor.project.id,()=>editor.project);
  editor.project={...editor.project,automaticBackupRetention:4};
  loads.get(22)!();await Promise.resolve();
  expect(projectMutationPending(editor.project.id)).toBe(true);
  loads.get(21)!();await Promise.all([base,mask]);
  const saved=await save;
  expect(saved.automaticBackupRetention).toBe(4);
  expect(saved.tagEdits.map(e=>e.value)).toEqual([4,21,22]);
  expect(projectMutationPending(editor.project.id)).toBe(false);
});

it('does not apply a superseded selection or save a cancelled one',async()=>{
  const {editor,shader,loads,change,cancel}=pendingTextures('changed-slot');
  const older=change(shader,shader.fields[0],21);
  const newer=change(shader,shader.fields[0],22);
  loads.get(22)!();await newer;
  loads.get(21)!();await older;
  expect(editor.project.tagEdits.map(e=>e.value)).toEqual([4,22]);
  const abandoned=change(shader,shader.fields[1],21);
  const save=afterProjectMutation(editor.project.id,()=>editor.project);
  cancel();
  await expect(save).rejects.toThrow(/cancelled/);
  loads.get(21)!();await abandoned;
  expect(editor.project.tagEdits.map(e=>e.value)).toEqual([4,22]);
  expect(projectMutationPending(editor.project.id)).toBe(false);
});

it('preserves a change made by a second control while a bitmap loads',async()=>{
  const {editor,shader,loads,change,messages}=pendingTextures('same-slot');
  const pending=change(shader,shader.fields[0],21);
  editor.project={...editor.project,tagEdits:[{tagId:shader.id,fieldKey:shader.fields[0].key,value:22}]};
  loads.get(21)!();await pending;
  expect(editor.project.tagEdits[0].value).toBe(22);
  expect(messages[0]).toContain('Select the bitmap again');
});

it('keeps the prior bitmap and rejects an in-flight Save when decoding fails',async()=>{
  const {editor,shader,messages}=pendingTextures('failed-decode');
  const before=editor.project;
  const {change}=bitmapChanges(()=>editor,async()=>{throw Error('Missing bitmap resources');});
  const pending=change(shader,shader.fields[0],21);
  const save=afterProjectMutation(before.id,()=>editor.project);
  await expect(save).rejects.toThrow(/Missing bitmap resources/);
  await pending;
  expect(editor.project).toBe(before);
  expect(messages[0]).toContain('Missing bitmap resources');
  expect(projectMutationPending(before.id)).toBe(false);
});
