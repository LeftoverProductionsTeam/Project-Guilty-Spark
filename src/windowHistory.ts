import {sameAuthoredSnapshot,type HistoryState} from './editor';
import type { Project } from './types';
import { call } from './api';
type Head={current:string;past:string[];future:string[];dirty:boolean;limit:number;savedKey?:string};
type Snapshot={key:string;project:Project};
export type WindowHistoryView={revision:number;head:Head;snapshots:Snapshot[]};
export type WindowHistoryStatus={writable:boolean;owner:string|null;history:WindowHistoryView|null};
type CommitReceipt={revision:number;recoveryWarning:string|null};
type Entry={revision:number;keys:WeakMap<Project,string>;known:Set<string>;tail:Promise<void>;blocked:boolean;last?:HistoryState;recoveryWarning?:string};
/** A notification received during an in-flight read requires another read.
 * Dropping it can leave an observing window permanently one revision behind. */
export function queuedWindowRefresh(refresh:(id:string)=>Promise<void>,failed:(error:unknown)=>void){
  const running=new Set<string>(),pending=new Set<string>();let disposed=false;
  function request(id:string){
    if(disposed)return;pending.add(id);if(running.has(id))return;running.add(id);
    void(async()=>{try{while(!disposed&&pending.delete(id))await refresh(id);}
      catch(error){pending.delete(id);failed(error);}
      finally{running.delete(id);if(!disposed&&pending.has(id))request(id);}})();
  }
  return{request,dispose(){disposed=true;pending.clear();}};
}
/** Local WebViews hold revisioned caches; only the native journal acknowledges
 * history. A lease permits one writer; all other views observe that same head. */
export class WindowHistories {
  private entries=new Map<string,Entry>();
  constructor(private readonly onRecoveryWarning?: (id:string, warning:string|null)=>void) {}
  private reportRecovery(id:string,entry:Entry,warning:string|null){
    if(entry.recoveryWarning===(warning??undefined))return;
    entry.recoveryWarning=warning??undefined;
    this.onRecoveryWarning?.(id,warning);
  }
  async attach(id:string):Promise<{status:WindowHistoryStatus;history:HistoryState|null}>{
    await this.flush(id);
    const status=await call<WindowHistoryStatus>('read_workspace_history',{projectId:id});
    const entry:Entry={revision:status.history?.revision??0,keys:new WeakMap(),known:new Set(),tail:Promise.resolve(),blocked:!status.writable,recoveryWarning:this.entries.get(id)?.recoveryWarning};
    let history:HistoryState|null=null;
    if(status.history){
      const byKey=new Map(status.history.snapshots.map(s=>{entry.keys.set(s.project,s.key);entry.known.add(s.key);return[s.key,s.project] as const;}));
      const get=(key:string)=>{const p=byKey.get(key);if(!p||p.id!==id)throw Error('Window history contains an unknown project snapshot');return p;};
      const h=status.history.head,current=get(h.current);
      const saved=h.savedKey?byKey.get(h.savedKey):h.dirty?undefined:current;
      history={current,past:h.past.map(get),future:h.future.map(get),dirty:h.dirty,limit:h.limit,saved};entry.last=history;
    }
    this.entries.set(id,entry);return{status,history};
  }
  writable(id:string){const e=this.entries.get(id);return !e||!e.blocked;}
  revision(id:string){return this.entries.get(id)?.revision??0;}
  block(id:string){const e=this.entries.get(id);if(e)e.blocked=true;}
  async release(id:string){await this.flush(id);this.forgetDiscarded(id);}
  forgetDiscarded(id:string){this.clearRecoveryWarning(id);this.entries.delete(id);}
  async retainAndRefresh(id:string,history:HistoryState){
    if(!history.current)throw Error('No local draft to retain');
    const keys=new Map<Project,string>(),key=(p:Project)=>{let k=keys.get(p);if(!k){k=crypto.randomUUID();keys.set(p,k);}return k;};
    const head:Head={current:key(history.current),past:history.past.map(key),future:history.future.map(key),dirty:history.dirty,limit:history.limit};
    if(history.saved){const saved=[...keys].find(([project])=>sameAuthoredSnapshot(project,history.saved!));if(saved)head.savedKey=saved[1];}
    const snapshots=[...keys].map(([project,key])=>({key,project}));
    const retained=await call<string>('retain_workspace_draft',{projectId:id,revision:this.revision(id),head,snapshots});
    this.forgetDiscarded(id);return{retained,...await this.attach(id)};
  }
  persist(id:string,history:HistoryState):Promise<void>{
    const entry=this.entries.get(id);if(!entry||entry.blocked||!history.current||entry.last===history)return entry?.tail??Promise.resolve();
    const previous=entry.last;
    if(previous){
      // Existing reducer metadata merges clone current/past/future together.
      // Carry only a verified authored-equivalent object's acknowledged key;
      // never mutate an immutable native snapshot or discard an actual edit.
      const inherit=(next:Project,old:Project|undefined|null)=>{
        const known=old&&entry.keys.get(old);
        if(!entry.keys.has(next)&&known&&sameAuthoredSnapshot(next,old!))entry.keys.set(next,known);
      };
      inherit(history.current,previous.current);
      history.past.forEach((p,i)=>inherit(p,previous.past[i]));history.future.forEach((p,i)=>inherit(p,previous.future[i]));
    }
    entry.last=history;
    const key=(p:Project)=>{let k=entry.keys.get(p);if(!k){k=crypto.randomUUID();entry.keys.set(p,k);}return k;};
    const all=[history.current,...history.past,...history.future];
    const head:Head={current:key(history.current),past:history.past.map(key),future:history.future.map(key),dirty:history.dirty,limit:history.limit};
    if(history.saved){
      head.savedKey=entry.keys.get(history.saved);
      if(!head.savedKey){const retained=all.find(p=>sameAuthoredSnapshot(p,history.saved!));if(retained)head.savedKey=key(retained);}
    }
    if(previous?.current&&previous.saved===history.saved&&previous.dirty===head.dirty&&previous.limit===head.limit&&
       entry.keys.get(previous.current)===head.current&&previous.past.length===head.past.length&&previous.future.length===head.future.length&&
       previous.past.every((p,i)=>entry.keys.get(p)===head.past[i])&&previous.future.every((p,i)=>entry.keys.get(p)===head.future[i]))return entry.tail;
    const operation=entry.tail.then(async()=>{
      if(entry.blocked)throw Error('Window history is awaiting conflict review. Your draft remains open.');
      // Metadata refreshes can give different objects the same immutable key.
      // Publish one copy per key, even when edits queue behind the initial attach.
      const snapshots:Snapshot[]=[];
      for(const project of all){
        const snapshotKey=key(project);
        if(entry.known.has(snapshotKey))continue;
        snapshots.push({key:snapshotKey,project});
        // A failed commit blocks this entry until reattachment. On success
        // the acknowledged head below replaces the entire set.
        entry.known.add(snapshotKey);
      }
      const receipt=await call<CommitReceipt>('commit_workspace_history',{projectId:id,revision:entry.revision,head,snapshots});
      entry.revision=receipt.revision;
      entry.known=new Set([head.current,...head.past,...head.future]);
      this.reportRecovery(id,entry,receipt.recoveryWarning);
    });
    entry.tail=operation.catch(error=>{entry.blocked=true;throw error;});
    // The caller reports the failure. Attach/close must still observe it.
    void entry.tail.catch(()=>{});return operation;
  }
  /** Reserve document publication in the same journal queue as edits. A later
   * commit must not overtake a frozen Save and change its acknowledged head. */
  save<T>(id:string,history:HistoryState,publish:()=>Promise<T>):Promise<T>{
    const entry=this.entries.get(id);
    if(!entry||entry.blocked||!history.current)return Promise.reject(Error('No writable native history is attached. Keep this draft open; use Edit here in Changes if another window owns it.'));
    const ready=this.persist(id,history);
    const operation=ready.then(()=>{if(entry.blocked)throw Error('Window history is awaiting conflict review. Your draft remains open.');return publish();});
    // Publication errors remain visible to Save, without silently retrying or
    // preventing further safe edits. A failed history commit stays blocked.
    entry.tail=operation.then(()=>{},error=>{if(entry.blocked)throw error;});
    void entry.tail.catch(()=>{});return operation;
  }
  clearRecoveryWarning(id:string){
    const entry=this.entries.get(id);
    if(entry)this.reportRecovery(id,entry,null);
  }
  async flush(id?:string){if(id)await this.entries.get(id)?.tail;else await Promise.all([...this.entries.values()].map(e=>e.tail));}
}
