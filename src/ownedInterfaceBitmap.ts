/** Game-owned Halo 1 UI art gate. The stored preference is ONLY a source-pinned
 * tag reference. A decoded bitmap is optional, read-only and memory-only.
 * Halo's compiled bitmap format is not assumed to be a menu sprite or panel.
 */
import {bitmapSequenceFrame, validateOwnedBitmapLayout, type OwnedBitmapLayout} from './ownedBitmapLayout.ts';
import {bitmapResourceSha256} from './textureResourceScope.ts';
import type { Project, MapInspection } from './types';
import type { OwnedBitmapPreview } from './ownedBitmapPreview.ts';
import { decodeOwnedBitmapPreview } from './ownedBitmapPreview.ts';

export interface InterfaceSprite { sequence: number; frame: number }
export interface LocalInterfaceBitmapRef {
  sprite?: InterfaceSprite;
  projectId: string;
  bitmapTagId: number;
  sourceSha256: string;
  resourceSha256?: string;
}
const sha=(value:unknown):value is string => typeof value==='string' && /^[0-9a-f]{64}$/i.test(value);
export function validLocalInterfaceBitmapRef(value:unknown):value is LocalInterfaceBitmapRef {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const item=value as Partial<LocalInterfaceBitmapRef>;
  return typeof item.projectId==='string' && !!item.projectId && item.projectId.length<160 &&
    Number.isSafeInteger(item.bitmapTagId) && (item.bitmapTagId as number)>=0 && (item.bitmapTagId as number)<=0xffffffff &&
    sha(item.sourceSha256) && (item.resourceSha256===undefined||sha(item.resourceSha256)) &&
    (item.sprite===undefined || (!!item.sprite &&
      Number.isInteger(item.sprite.sequence) && item.sprite.sequence>=0 && item.sprite.sequence<256 &&
      Number.isInteger(item.sprite.frame) && item.sprite.frame>=0 && item.sprite.frame<64));
}
export function pinOwnedInterfaceBitmap(project:Pick<Project,'id'|'source'>,inspection:MapInspection,bitmapTagId:number):LocalInterfaceBitmapRef {
  const sha256=project.source?.sha256;
  if(!sha(sha256) || !sha(inspection?.sha256) || sha256.toLowerCase()!==inspection.sha256.toLowerCase())
    throw new Error('Select a locally preserved, exact-source Halo map before choosing theme artwork');
  const tag=inspection.tags.find(tag=>tag.id===bitmapTagId && tag.class==='bitm');
  if(!Number.isSafeInteger(bitmapTagId) || !tag)
    throw new Error('Selected interface artwork is not a verified bitmap tag in this Halo cache');
  const resource=tag.external?bitmapResourceSha256(project.source):null;
  if(tag.external&&!sha(resource))throw Error('Connect this map’s original bitmap resources and choose the image again.');
  return {projectId:project.id,sourceSha256:inspection.sha256.toLowerCase(),bitmapTagId,
    ...(resource?{resourceSha256:resource.toLowerCase()}:{})};
}
export function matchesOwnedInterfaceBitmap(ref:LocalInterfaceBitmapRef|null|undefined, project:Pick<Project,'id'|'source'>|null,
    inspection:MapInspection|null):boolean {
  return validLocalInterfaceBitmapRef(ref) && !!project && !!inspection &&
    ref.projectId===project.id && project.source?.sha256?.toLowerCase()===ref.sourceSha256.toLowerCase() &&
    inspection.sha256.toLowerCase()===ref.sourceSha256.toLowerCase() &&
    (!ref.resourceSha256||bitmapResourceSha256(project.source)?.toLowerCase()===ref.resourceSha256.toLowerCase()) &&
    inspection.tags.some(tag=>tag.id===ref.bitmapTagId && tag.class==='bitm');
}
export function decodeBoundedInterfaceBitmap(preview:OwnedBitmapPreview,ref:LocalInterfaceBitmapRef,
    resourceSha256:string|null, layout?:OwnedBitmapLayout) {
  if(!validLocalInterfaceBitmapRef(ref))throw new Error('Unpinned bitmap theme source');
  if(ref.resourceSha256 && ref.resourceSha256.toLowerCase()!==resourceSha256?.toLowerCase())
    throw Error('The saved bitmap resource changed. Reconnect the original resources or choose the image again.');
  const target={bitmapTagId:ref.bitmapTagId,sourceSha256:ref.sourceSha256,resourceSha256};
  const frame=ref.sprite && layout && bitmapSequenceFrame(
    validateOwnedBitmapLayout(layout,target),ref.sprite.sequence,ref.sprite.frame);
  if(ref.sprite&&!frame?.sprite)throw Error('Choose a sprite frame from this bitmap or use the whole image.');
  const image=decodeOwnedBitmapPreview(preview,{...target,imageIndex:frame?.imageIndex??0});
  // Keep one optional local header image well below the World Editor GPU budget.
  if(image.width>2048 || image.height>2048 || image.width*image.height>2_097_152 ||
      image.pixels.byteLength!==image.width*image.height*4)
    throw new Error('Bitmap is too large for the optional UI header; choose a smaller bitmap tag');
  if(!frame || !layout)return image;
  const page=layout.images[frame.imageIndex];
  if(page.width!==image.width || page.height!==image.height)
    throw Error('The sprite page dimensions changed. Choose the image again.');
  // Round shared boundaries identically, without sampling a neighbouring frame.
  const [left,top,w,h]=frame.crop;
  const x=Math.round(left*page.width),y=Math.round(top*page.height);
  const width=Math.round((left+w)*page.width)-x,height=Math.round((top+h)*page.height)-y;
  if(!width||!height)throw Error('This sprite has no visible pixels. Choose another frame.');
  const pixels=new Uint8Array(width*height*4);
  for(let row=0;row<height;row++){
    const start=((y+row)*page.width+x)*4;
    pixels.set(image.pixels.subarray(start,start+width*4),row*width*4);
  }
  return {...image,width,height,pixels};
}
