import {useLayoutEffect, useRef} from 'react';
import {fieldValue, lookupTag, setTagValue, shortPath} from './editor';
import {readOwnedBitmapImage} from './ownedBitmapPreview';
import {beginProjectMutation} from './projectMutation';
import {textureResourceScope} from './textureResourceScope';
import type {Project, Tag, TagField} from './types';

interface Editor {
  project:Project;
  tags?:Tag[];
  edit:(next:Project, label:string)=>boolean|void;
  notify:(message:string)=>void;
  applied?:(shader:Tag, field:TagField)=>void;
  writable?:boolean;
}

// Validation belongs to the editor, not the currently visible material row.
// Commit against the most recent project, never the snapshot before decoding.
export function bitmapChanges(current:()=>Editor, read:(project:Project,bitmap:number,index:number)=>Promise<unknown>=readOwnedBitmapImage) {
  const pending=new Map<string,(reason:Error)=>void>();
  // Decode in parallel, but keep Undo in the order the creator picked images.
  let tail=Promise.resolve();
  function cancel() {
    for(const stop of pending.values())stop(Error('Texture change cancelled. Reopen the map and choose the bitmap again.'));
  }
  async function change(shader:Tag, field:TagField, bitmap:number | null) {
    const key=shader.id+':'+field.key;
    pending.get(key)?.(Error('Texture selection changed. Save again after the new selection loads.'));
    if(bitmap===null)return;
    const {project}=current();
    const before=fieldValue(project,shader,field);
    const release=beginProjectMutation(project.id);
    const earlier=tail;
    let done!:()=>void;
    const settled=new Promise<void>(resolve=>{done=resolve;});
    tail=Promise.all([earlier,settled]).then(()=>{});
    const finish=(reason?:Error)=>{
      if(pending.get(key)!==finish)return;
      clearTimeout(timer);
      pending.delete(key);
      release(reason);
      done();
    };
    const timer=setTimeout(()=>{
      const error=Error('Texture loading timed out. Check the map resources and select the bitmap again.');
      finish(error);
      current().notify(error.message);
    },15000);
    pending.set(key,finish);
    try {
      const decoded=bitmap===field.value?undefined:read(project,bitmap,0);
      await Promise.race([settled,Promise.all([earlier,decoded])]);
      if(pending.get(key)!==finish)return;
      const editor=current();
      const next=editor.project;
      const target=lookupTag(editor.tags,shader.id);
      const slot=target?.fields.find(f=>f.key===field.key && f.kind==='reference' && f.targetClass==='bitm');
      if(next.id!==project.id || textureResourceScope(next.source)!==textureResourceScope(project.source)
        || !target || !slot || slot.offset!==field.offset || fieldValue(next,target,slot)!==before
        || (bitmap!==slot.value && lookupTag(editor.tags,bitmap)?.class!=='bitm'))
        throw Error('The material or map changed while loading. Select the bitmap again.');
      if(editor.writable===false || editor.edit(setTagValue(next,target,slot,bitmap),shortPath(target.path)+' · '+slot.label)===false)
        throw Error('Choose Edit here in Changes before changing the texture.');
      editor.applied?.(target,slot);
      finish();
    } catch(reason) {
      if(pending.get(key)!==finish)return;
      const error=reason instanceof Error?reason:Error(String(reason));
      finish(error);
      current().notify(shortPath(shader.path)+' · '+field.label+' — '+error.message);
    }
  }
  return {change,cancel};
}

export function useBitmapChanges(editor:Editor) {
  const committed=useRef(editor);
  const changes=useRef<ReturnType<typeof bitmapChanges>|null>(null);
  changes.current??=bitmapChanges(()=>committed.current);
  const session=changes.current;
  useLayoutEffect(()=>{ committed.current=editor; });
  useLayoutEffect(()=>session.cancel,[session,editor.project.id,editor.project.source?.sha256]);
  return session.change;
}
