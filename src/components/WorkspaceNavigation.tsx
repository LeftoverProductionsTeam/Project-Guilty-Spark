import {createContext, useContext, useEffect, useLayoutEffect, useState} from 'react';
import type {ComponentPropsWithoutRef, Dispatch, ReactNode, SetStateAction} from 'react';
import {Menu} from 'lucide-react';
import SparkEmblem from './SparkEmblem';

const Navigation = createContext<[boolean,Dispatch<SetStateAction<boolean>>]>([false,()=>{}]);

// Keep the open state local to this window. Only the shell, drawer and
// toggle need to render when browsing destinations over a large scene.
export function NavigationShell(props:ComponentPropsWithoutRef<'div'>){
  const state=useState(false);
  const [open,setOpen]=state;
  useLayoutEffect(()=>{
    if(open)(document.querySelector<HTMLElement>('#gs-workspace-navigation [aria-current="page"]')
      ??document.querySelector<HTMLElement>('#gs-workspace-navigation .nav-item'))?.focus();
  },[open]);
  useEffect(()=>{
    const dismiss=(event:PointerEvent)=>{
      if(!(event.target as Element).closest('#gs-workspace-navigation,.gs-navigation-toggle'))setOpen(false);
    };
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'&&open&&!document.querySelector('[role="dialog"]')){
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
        document.querySelector<HTMLButtonElement>('.gs-navigation-toggle')?.focus();
      }else if((event.ctrlKey||event.metaKey)&&event.code==='Backslash'&&!event.altKey&&!event.shiftKey){
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(value=>!value);
      }
    };
    if(open)document.addEventListener('pointerdown',dismiss,true);
    window.addEventListener('keydown',key,true);
    return ()=>{
      document.removeEventListener('pointerdown',dismiss,true);
      window.removeEventListener('keydown',key,true);
    };
  },[open]);
  return <Navigation.Provider value={state}><div {...props} data-navigation-open={open}/></Navigation.Provider>;
}

export function NavigationToggle({monitor=false}:{monitor?:boolean}){
  const [open,setOpen]=useContext(Navigation);
  return <button className={monitor?'brand gs-spark-navigation gs-navigation-toggle':'gs-navigation-toggle'}
    aria-label="Toggle workspace navigation" aria-controls="gs-workspace-navigation" aria-expanded={open}
    aria-keyshortcuts="Control+\" title={monitor?undefined:'Workspaces (Ctrl+\\)'}
    onClick={()=>setOpen(value=>!value)} onKeyDown={event=>{
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();
        setOpen(true);
      }
    }}>
    {monitor?<SparkEmblem/>:<Menu size={16}/>}
  </button>;
}

export function NavigationDrawer({children}:{children:ReactNode}){
  const [open,setOpen]=useContext(Navigation);
  return <aside id="gs-workspace-navigation" className="sidebar gs-navigation-drawer"
    aria-label="Workspace navigation" hidden={!open} onClickCapture={event=>{
      if((event.target as Element).closest('.nav-item,.gs-nav-heading button'))setOpen(false);
    }}>{children}</aside>;
}
