import {describe,expect,it} from 'vitest';
import {sanitizeInterfacePreferences} from './interfacePreferences';
import type {OwnedBitmapLayout} from './ownedBitmapLayout';
import {decodeBoundedInterfaceBitmap,matchesOwnedInterfaceBitmap,pinOwnedInterfaceBitmap} from './ownedInterfaceBitmap';
import type {Project,MapInspection} from './types';

// Original 4x4 DXT1 test block. Only the lower right 2x2 uses blue.
function fixture(){
  const bytes=new Uint8Array(136),view=new DataView(bytes.buffer);
  bytes.set([68,68,83,32]);
  for(const [offset,value] of [[4,124],[8,0x81007],[12,4],[16,4],[20,8],[76,32],[80,4],[108,0x1000]])
    view.setUint32(offset,value,true);
  bytes.set([68,88,84,49],84);
  bytes.set([0,0xf8,0x1f,0,0,0,0x50,0x50],128);
  const sourceSha256='a'.repeat(64),resourceSha256='b'.repeat(64),bitmapTagId=55;
  const tag={sourceSha256,bitmapTagId,projectId:'ui'};
  const ref={...tag,sprite:{sequence:0,frame:1}};
  const layout:OwnedBitmapLayout={sourceSha256,bitmapTagId,sourceKind:'verified-resource',resourceSha256,
    images:[{width:8,height:8,kind:0,registration:[0,0]},{width:4,height:4,kind:0,registration:[0,0]}],
    sequences:[{name:'buttons',firstImage:0,imageCount:0,sprites:[
      {imageIndex:0,left:0,right:1,top:0,bottom:1,registration:[0,0]},
      {imageIndex:1,left:.5,right:1,top:.5,bottom:1,registration:[0,0]},
    ]}]};
  const preview={sourceSha256,bitmapTagId,sourceKind:'verified-resource' as const,resourceSha256,
    imageIndex:1,imageCount:2,width:4,height:4,format:'DXT1',ddsBase64:btoa(String.fromCharCode(...bytes))};
  return {tag,ref,layout,preview,resourceSha256};
}

describe('Interface Studio sprite artwork',()=>{
  it('restores only the pinned indices, reads the right page and crops exact pixels',()=>{
    const {ref,layout,preview,resourceSha256}=fixture();
    const {bitmap}=sanitizeInterfacePreferences({schemaVersion:1,bitmap:{...ref,sprite:{...ref.sprite,bytes:'discard'}}});
    expect(bitmap).toEqual(ref);
    const frame=decodeBoundedInterfaceBitmap(preview,bitmap!,resourceSha256,layout);
    expect([frame.width,frame.height]).toEqual([2,2]);
    expect([...frame.pixels]).toEqual(Array(4).fill([0,0,255,255]).flat());
  });
  it('ties a CE indexed tag to the selected bank even if another bank has identical page dimensions',()=>{
    const {tag,layout,preview,resourceSha256}=fixture();
    const project=(bank:string):Pick<Project,'id'|'source'>=>({id:tag.projectId,source:{
      originalPath:'ui.map',preservedPath:'copy/ui.map',engine:'Custom Edition',scenarioPath:'ui/ui',
      sha256:tag.sourceSha256,cacheVersion:609,resourceSha256:{'bitmaps.map':bank}}});
    const inspection={sha256:tag.sourceSha256,tags:[{id:tag.bitmapTagId,class:'bitm',external:true}]} as MapInspection;
    const pin=pinOwnedInterfaceBitmap(project(resourceSha256),inspection,tag.bitmapTagId);
    expect(pin.resourceSha256).toBe(resourceSha256);
    expect(matchesOwnedInterfaceBitmap(pin,project(resourceSha256),inspection)).toBe(true);
    const changed='c'.repeat(64);
    expect(matchesOwnedInterfaceBitmap(pin,project(changed),inspection)).toBe(false);
    expect(()=>decodeBoundedInterfaceBitmap({...preview,resourceSha256:changed},pin,changed,
      {...layout,resourceSha256:changed})).toThrow(/choose the image again/);
  });
  it('keeps the original full image path without sequence metadata',()=>{
    const {tag,preview,resourceSha256}=fixture();
    expect(sanitizeInterfacePreferences({schemaVersion:1,bitmap:tag}).bitmap).toEqual(tag);
    const image=decodeBoundedInterfaceBitmap({...preview,imageIndex:0},tag,resourceSha256);
    expect([image.width,image.height]).toEqual([4,4]);
    expect([...image.pixels.slice(0,4)]).toEqual([255,0,0,255]);
  });
  it('rejects stale page indices, different banks and unverified frame positions',()=>{
    const {ref,layout,preview,resourceSha256}=fixture();
    expect(()=>decodeBoundedInterfaceBitmap(preview,ref,resourceSha256)).toThrow(/sprite frame/);
    expect(()=>decodeBoundedInterfaceBitmap({...preview,imageIndex:0},ref,resourceSha256,layout)).toThrow(/different tag/);
    expect(()=>decodeBoundedInterfaceBitmap(preview,ref,'c'.repeat(64),layout)).toThrow(/resource identity/);
    layout.images[1].width=5;
    expect(()=>decodeBoundedInterfaceBitmap(preview,ref,resourceSha256,layout)).toThrow(/dimensions/);
    layout.sequences[0].sprites[1].left=-1;
    expect(()=>decodeBoundedInterfaceBitmap(preview,ref,resourceSha256,layout)).toThrow(/escapes/);
    expect(sanitizeInterfacePreferences({schemaVersion:1,bitmap:{...ref,sprite:{sequence:0,frame:-1}}}).bitmap).toBeNull();
  });
});
