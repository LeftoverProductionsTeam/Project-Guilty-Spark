import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { extraTextureKey } from './haloMaterial';
import { readReplacementTexture } from './ownedBitmapMipmaps';
import { texturePreviewBudget } from './resourceBudgets';
import { configureSourceTexture } from './sourceTexture';
import { textureResourceScope } from './textureResourceScope';
import type { Project } from './types';

type Source = Pick<Project,'id'|'source'>;
type Replacement = NonNullable<Awaited<ReturnType<typeof readReplacementTexture>>>;
type Slot = {shader:number; role:string; bitmap:number; uvScale?:[number,number]; alphaTest?:boolean};
type Variant = {texture?:THREE.Texture; error?:string};
type Entry = {pixels?:Replacement; variants:Map<string,Variant>};
type Admit = (texture:THREE.Texture) => void;

const layerNames:Record<string,string>={base:'Base texture',normalMap:'Bump map',multipurpose:'Multipurpose map',primaryDetail:'Detail map',
  secondaryDetail:'Secondary detail',microDetail:'Micro detail',layer1:'Layer 1',layer2:'Layer 2',layer3:'Layer 3'};

export function replacementStatus(role:string,variant:Variant){
  const layer=layerNames[role]??role;
  if(!variant.error)return '';
  return layer+' — '+(variant.texture?'Using the replacement at reduced detail. ':'Replacement unavailable. The original may still be visible. ')+variant.error;
}

function variantKey(slot:Slot) {
  return slot.role==='base' ? JSON.stringify([slot.uvScale ?? [1,1], !!slot.alphaTest]) : 'detail';
}

// A view owns its textures. Keep CPU levels once per bitmap, and reuse the GPU
// texture only for matching sampling and cutout settings. Never retain unused slots.
export class ReplacementTextures {
  private entries=new Map<number,Entry>();
  private scope='';
  private generation=0;
  private bytes=0;

  private release(variant:Variant) {
    if(!variant.texture)return;
    this.bytes-=variant.texture.userData.rgbaBytes;
    variant.texture.dispose();
  }

  clear() {
    this.generation++;
    for(const entry of this.entries.values())for(const variant of entry.variants.values())this.release(variant);
    this.entries.clear();
    this.scope='';
  }

  get(scope:string,slot:Slot) {
    return this.scope===scope ? this.entries.get(slot.bitmap)?.variants.get(variantKey(slot)) : undefined;
  }

  async update(scope:string, project:Source|undefined, slots:readonly Slot[], changed:()=>void, admit?:Admit) {
    if(scope!==this.scope || !project || !slots.length)this.clear();
    if(!project || !slots.length)return;
    this.scope=scope;
    const generation=++this.generation;
    const current=()=>generation===this.generation;
    const groups=new Map<number,Map<string,Slot>>();
    for(const slot of slots){
      let variants=groups.get(slot.bitmap);
      if(!variants)groups.set(slot.bitmap,variants=new Map());
      variants.set(variantKey(slot),slot);
    }
    for(const [bitmap,entry] of this.entries){
      const group=groups.get(bitmap);
      for(const [key,variant] of entry.variants){
        if(!group?.has(key)||!variant.texture){
          this.release(variant);
          entry.variants.delete(key);
        }
      }
      if(!group)this.entries.delete(bitmap);
    }
    for(const [bitmap,group] of groups){
      if(!current())return;
      const entry:Entry=this.entries.get(bitmap)??{variants:new Map()};
      if(entry.variants.size===group.size)continue;
      this.entries.set(bitmap,entry);
      let pixels=entry.pixels;
      if(!pixels){
        try {
          pixels=await readReplacementTexture(project,bitmap,current)??undefined;
        } catch {
          if(!current())return;
          for(const key of group.keys())entry.variants.set(key,{error:'Bitmap preview unavailable. Check the connected bitmap resources.'});
          changed();
          continue;
        }
        if(!current()||!pixels)return;
      }
      const {image,levels,warning}=pixels;
      for(const [key,slot] of group){
        if(entry.variants.has(key))continue;
        const texture=new THREE.DataTexture(image.pixels,image.width,image.height,THREE.RGBAFormat);
        configureSourceTexture(texture,slot.role==='base'?'shader':'detail',levels);
        if(slot.role==='base'){
          texture.userData.alphaTest=!!slot.alphaTest;
          if(slot.uvScale)texture.repeat.set(...slot.uvScale);
        }
        try {
          if(admit)admit(texture); // World accounts for other resident textures and disposes rejected candidates.
          else if(this.bytes+texture.userData.rgbaBytes>texturePreviewBudget()){
            texture.dispose();
            throw Error('Texture preview budget full. Check Storage & Cache.');
          }
          this.bytes+=texture.userData.rgbaBytes;
          entry.variants.set(key,{texture,error:warning});
        } catch(error) {
          entry.variants.set(key,{error:String(error)});
        }
      }
      entry.pixels=[...entry.variants.values()].some(v=>v.texture)?pixels:undefined;
      changed();
    }
  }

  cancel() { this.generation++; }
}

export function useReplacementTextures(project:Source|undefined, slots:readonly Slot[], admit?:Admit) {
  const [pool]=useState(()=>new ReplacementTextures());
  const [revision,refresh]=useState(0);
  const scope=slots.length && project ? project.id+':'+textureResourceScope(project.source) : '';
  const latest=useRef({project,admit});
  latest.current={project,admit};
  useEffect(()=>{
    const {project,admit}=latest.current;
    void pool.update(scope,project,slots,()=>refresh(n=>n+1),admit);
    return ()=>pool.cancel();
  },[scope,slots,pool]);
  useEffect(()=>()=>pool.clear(),[pool]);
  return useMemo(()=>{
    const textures:Record<number,THREE.Texture>={}, extras:Record<string,THREE.Texture>={};
    const status:Record<number,string>={}, resolved:Record<number,number>={};
    const pending=new Set<number>();
    let failed=false;
    for(const slot of slots){
      const {shader,role,bitmap}=slot;
      const variant=pool.get(scope,slot);
      if(!variant){pending.add(shader);continue;}
      if(variant.error){
        const message=replacementStatus(role,variant);
        status[shader]=status[shader]?status[shader]+' '+message:message;
        failed=true;
      }
      if(!variant.texture)continue;
      if(role==='base'){textures[shader]=variant.texture;resolved[shader]=bitmap;}
      else extras[extraTextureKey(shader,role)]=variant.texture;
    }
    for(const id of pending)status[id]??='Updating viewport…';
    return {textures,extras,status,resolved,failed,baseCount:new Set(Object.values(textures)).size};
  },[pool,scope,slots,revision]);
}
