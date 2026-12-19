import {memo,useEffect,useRef,useState} from 'react';
import type {ViewportAsset} from '../viewportAssets';
import SoundAudition from './SoundAudition';
import NativeModelPreview from './NativeModelPreview';
import {librarySoundEmitters} from '../viewportAssets';
import {useWorkspaceActivity} from './WorkspaceActivity';
import {useTextureResourceScope} from '../textureResourceScope';
const thumbs=new Map<string,string>();
// This WebView cache holds only rendered previews. Never use it to authorize placement.
const maxCards=128,maxUrl=192*1024;
let database:Promise<IDBDatabase|null>|undefined;
function previewCache(){
  return database??=new Promise<IDBDatabase|null>(resolve=>{
    const request=indexedDB.open('spark-model-previews',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('cards').createIndex('age','time');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=request.onblocked=()=>resolve(null);
  }).catch(()=>null);
}
async function cachedPreview(key:string){
  const db=await previewCache();
  if(!db)return '';
  return new Promise<string>(resolve=>{
    const request=db.transaction('cards').objectStore('cards').get(key);
    request.onsuccess=()=>{
      const url=request.result?.url;
      resolve(typeof url==='string'&&url.length<=maxUrl&&url.startsWith('data:image/png;base64,')?url:'');
    };
    request.onerror=()=>resolve('');
  }).catch(()=>'');
}
function remember(key:string,url:string){
  thumbs.set(key,url);
  while(thumbs.size>maxCards)thumbs.delete(thumbs.keys().next().value!);
}
async function persist(key:string,url:string){
  if(url.length>maxUrl||!url.startsWith('data:image/png;base64,'))return;
  const db=await previewCache();
  if(!db)return;
  const cards=db.transaction('cards','readwrite').objectStore('cards');
  cards.put({time:Date.now(),url},key);
  const count=cards.count();
  count.onsuccess=()=>{
    let excess=count.result-maxCards;
    if(excess<=0)return;
    const oldest=cards.index('age').openKeyCursor();
    oldest.onsuccess=()=>{
      const row=oldest.result;
      if(row){cards.delete(row.primaryKey);if(--excess>0)row.continue();}
    };
  };
}
// One visibility pass for the grid. Only intersecting previews may read
// from disk or take a renderer slot, including after a filter or dock resize.
const watchers = new WeakMap<Element, (visible: boolean)=>void>();
let observer: IntersectionObserver | undefined;
function watchPreview(element: Element, update: (visible: boolean)=>void) {
  observer ??= new IntersectionObserver(rows=>{
    for(const row of rows) watchers.get(row.target)?.(row.isIntersecting && row.intersectionRect.height>0 && row.intersectionRect.width>0);
  },{threshold:[0,0.001]});
  watchers.set(element,update);
  observer.observe(element);
  return ()=>{
    watchers.delete(element);
    observer?.unobserve(element);
  };
}
// Reserve at most one renderer per texture identity, even across two maps.
// A card leaving the grid releases its queued closure immediately.
const rendering=new Set<string>();
type PreviewTask={key:string;start:()=>void;priority:()=>number};
const queue=new Set<PreviewTask>();
function drainQueue(){
  while(rendering.size<2){
    let next:PreviewTask|undefined;
    let best=0;
    for(const card of queue){
      if(rendering.has(card.key))continue;
      const priority=card.priority();
      if(priority>best){next=card;best=priority;if(best===2)break;}
    }
    if(!next)return;
    queue.delete(next);
    next.start();
  }
}
function schedule(key:string,action:()=>Promise<void>,priority:()=>number,signal:AbortSignal){
  return new Promise<void>((resolve,reject)=>{
    if(signal.aborted){resolve();return;}
    const cancel=()=>{queue.delete(card);resolve();};
    const card={key,priority,start:()=>{
      signal.removeEventListener('abort',cancel);
      rendering.add(key);
      void action().then(resolve,reject).finally(()=>{
        rendering.delete(key);
        drainQueue();
      });
    }};
    signal.addEventListener('abort',cancel,{once:true});
    queue.add(card);
    drainQueue();
  });
}
export default memo(function LibraryAssetPreview({ item }: { item: ViewportAsset }) {
  if(item.kind!=='model')return <div className="library-asset-preview">{item.kind === 'sound' ? (
        <>
          <SoundAudition tracks={async()=>{
            if(!item.looping)return [{projectId:item.sourceId,tagId:item.tagId,sourceHash:item.sourceSha256}];
            const emitters=await librarySoundEmitters(item,[0,0,0]);
            return [...new Map(emitters.map(e=>[e.tagId,{projectId:e.sourceProjectId??item.sourceId,tagId:e.tagId,sourceHash:item.sourceSha256}])).values()];
          }}/>
        </>
      ) : (
        <small>{item.kind === 'mesh' ? 'Custom model' : 'Custom sound'}</small>
      )}</div>;
  return <ModelThumbnail item={item}/>;
});

type ModelItem=Extract<ViewportAsset,{kind:'model'}>;
function ModelThumbnail({item}:{item:ModelItem}){
  const scope=useTextureResourceScope(item.sourceId);
  // Identical source bytes and texture pins can share thumbnails across
  // separate open documents. Unpinned resources stay document-local.
  const persistent=!!scope&&/^[a-f0-9]{64}$/i.test(item.asset.sourceSha256);
  const cacheKey=JSON.stringify(['framed-v2',persistent?item.asset.tagId:item.key,item.asset.sourceSha256,item.asset.class,item.asset.modelVariant,item.path,scope]);
  return <AssetPreview key={cacheKey} item={item} cacheKey={cacheKey} persistent={persistent}/>;
}
function AssetPreview({item,cacheKey,persistent}:{item:ModelItem;cacheKey:string;persistent:boolean}) {
  const host = useRef<HTMLDivElement>(null),
    cancel = useRef<(()=>void)|null>(null);
  const [src, setSrc] = useState(thumbs.get(cacheKey) ?? ''),
    [diskHit,setDiskHit]=useState(false),
    [error, setError] = useState(''),
    [snapshot, setSnapshot] = useState<((url:string,ok?:boolean)=>void)|null>(null);
  const activity=useWorkspaceActivity();
  useEffect(() => {
    if(item.kind!=='model'||src||!activity.active||!activity.graphicsResident)return;
    let active=true,visible=false,scheduled=false,finished=false;
    let hovered=false,waiting:AbortController|undefined;
    const priority=()=>!active||!visible?-1:hovered?2:1;
    const startVisible = () => {
      if(!active||!visible||scheduled||finished)return;
      scheduled=true;
      void (async()=>{
        const memory=thumbs.get(cacheKey);
        const cached=memory || (persistent?await cachedPreview(cacheKey):'');
        if(!active||!visible)return;
        if(cached){finished=true;setDiskHit(!memory);remember(cacheKey,cached);setSrc(cached);return;}
        waiting=new AbortController();
        await schedule(cacheKey,async()=>{
          if(!active||!visible)return;
          const ready=thumbs.get(cacheKey);
          if(ready){finished=true;setSrc(ready);return;}
          setError('');
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => {
              finished=true;
              cancel.current=null;
              if(active)setSnapshot(null);
              reject(Error('Model preview timed out. Open the source to inspect its missing resources.'));
            },30000);
            let pending=true;
            cancel.current=()=>{
              pending=false;
              clearTimeout(timer);
              cancel.current=null;
              setSnapshot(null);
              resolve();
            };
            const finish=(url:string,completeMaterials?:boolean)=>{
              if(!pending||finished)return;
              pending=false;
              clearTimeout(timer);
              cancel.current=null;
              finished=true;
              if(active){
                if(url){
                  if(completeMaterials)remember(cacheKey,url);
                  if(persistent&&completeMaterials)void persist(cacheKey,url).catch(()=>{});
                  setSrc(url);
                }else{
                  setError('Model unavailable in this source map.');
                }
                setSnapshot(null);
              }
              resolve();
            };
            setSnapshot(()=>finish);
          });
        },priority,waiting.signal);
      })().catch(error=>{
        finished=true;
        if(active)setError(String(error));
      }).finally(()=>{
        scheduled=false;
        startVisible();
      });
    };
    const element=host.current;
    const stop=element && watchPreview(element,value=>{visible=value;if(value)startVisible();else {waiting?.abort();cancel.current?.();}});
    const enter=()=>{hovered=true;},leave=()=>{hovered=false;};
    if(element){
      element.addEventListener('pointerenter',enter);
      element.addEventListener('pointerleave',leave);
    }
    return ()=>{
      active=false;
      waiting?.abort();
      stop?.();
      element?.removeEventListener('pointerenter',enter);
      element?.removeEventListener('pointerleave',leave);
      cancel.current?.();
      setSnapshot(null);
    };
  }, [cacheKey, persistent, src, activity.active, activity.graphicsResident]);
  return (
    <div className="library-asset-preview" ref={host} data-preview-source={diskHit?'disk':undefined}>
      {snapshot ? (
          <>
            <small className="asset-thumb-loading">Loading&hellip;</small>
            <NativeModelPreview asset={item.asset} live={false} thumbnail onSnapshot={snapshot} />
          </>
        ) : src ? (
          <img src={src} draggable={false} alt={'Actual textured Halo model: ' + item.name} width="192" height="128" />
        ) : error ? <small title={error} role="alert">Preview unavailable</small> :
            <small aria-label={'Loading '+item.name} className="asset-thumb-loading">Loading&hellip;</small>}

    </div>
  );
}
