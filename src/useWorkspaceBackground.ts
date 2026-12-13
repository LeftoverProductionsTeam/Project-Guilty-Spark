import {useEffect,useState} from 'react';

// One local image, separate from project data and the small preference store.
async function wallpaper(change?:Blob|null):Promise<Blob|null>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('spark-workbench-art',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('images');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
  try {
    return await new Promise<Blob|null>((resolve,reject)=>{
      const tx=db.transaction('images',change===undefined?'readonly':'readwrite');
      const store=tx.objectStore('images');
      const read=change===undefined?store.get('background'):null;
      if(change===null)store.delete('background');
      else if(change)store.put(change,'background');
      tx.oncomplete=()=>resolve(read?.result??change??null);
      tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}

export function useWorkspaceBackground(){
  const [image,setImage]=useState<Blob|null>(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    void wallpaper().then(blob=>{if(active&&blob instanceof Blob)setImage(blob);},
      ()=>{if(active)setError('Local background storage is unavailable.');})
      .finally(()=>{if(active)setBusy(false);});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    if(!image)return;
    const root=document.documentElement,url=URL.createObjectURL(image);
    root.style.setProperty('--gs-wallpaper','url("'+url+'")');
    root.dataset.gsWallpaper='true';
    return ()=>{
      URL.revokeObjectURL(url);
      root.style.removeProperty('--gs-wallpaper');
      delete root.dataset.gsWallpaper;
    };
  },[image]);
  async function choose(file:File|null){
    if(busy)return;
    setError('');
    if(file&&(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>16*1024**2)){
      setError('Choose a PNG, JPEG or WebP up to 16 MB.');return;
    }
    setBusy(true);
    try{
      let blob:Blob|null=null;
      if(file){
        const bitmap=await createImageBitmap(file);
        try{
          const scale=Math.min(1,3840/Math.max(bitmap.width,bitmap.height));
          const canvas=document.createElement('canvas');
          canvas.width=Math.max(1,Math.round(bitmap.width*scale));
          canvas.height=Math.max(1,Math.round(bitmap.height*scale));
          const ctx=canvas.getContext('2d');
          if(!ctx)throw Error();
          ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
          blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(),'image/webp',.9));
          canvas.width=canvas.height=0;
        } finally {bitmap.close();}
      }
      await wallpaper(blob);
      setImage(blob);
    }catch{setError('Could not save the background. Check the image and available local storage.');}
    finally{setBusy(false);}
  }
  return {choose,hasImage:!!image,busy,error};
}
