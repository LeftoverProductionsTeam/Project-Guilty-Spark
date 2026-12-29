import {expect} from '@playwright/test';

// Observe the installed exporter's actual Blob and filename. Cancel only
// the browser save step so the proof never writes to the user's Downloads.
// No app state, file contents or command responses are supplied by this probe.
export async function readExportPayload(page,button,filename,binary=false){
  await expect(button).toBeEnabled({timeout:20000});
  const probe=await page.evaluateHandle(()=>{
    const original=URL.createObjectURL;
    const blobs=new Map();
    let output;
    URL.createObjectURL=function(file){
      const url=original.call(URL,file);
      if(file instanceof Blob)blobs.set(url,file);
      return url;
    };
    const capture=event=>{
      const a=event.target;
      if(!(a instanceof HTMLAnchorElement)||!a.download||!a.href.startsWith('blob:'))return;
      event.preventDefault();
      output={filename:a.download,blob:blobs.get(a.href)};
    };
    document.addEventListener('click',capture,true);
    return {
      ready:()=>!!output,
      read:async bytes=>({filename:output?.filename,data:bytes?
        Array.from(new Uint8Array(await output.blob.arrayBuffer())):await output.blob.text()}),
      stop:()=>{
        document.removeEventListener('click',capture,true);
        URL.createObjectURL=original;
        blobs.clear();
      },
    };
  });
  try{
    await button.click({timeout:15000});
    await expect.poll(()=>probe.evaluate(handle=>handle.ready()),{timeout:30000}).toBe(true);
    const result=await probe.evaluate((handle,bytes)=>handle.read(bytes),binary);
    expect(result.filename).toBe(filename);
    expect(result.data?.length).toBeGreaterThan(100);
    return binary?Buffer.from(result.data):result.data;
  }finally{
    await probe.evaluate(handle=>handle.stop());
    await probe.dispose();
  }
}
