import {useLayoutEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import './pagedSurface.css';

export default function PagedSurface({
 children,label,name,fill=false,maxHeight=440,reserveBottom=12,className='',
}:{
 children:ReactNode;label:string;name:string;fill?:boolean;maxHeight?:number;reserveBottom?:number;className?:string;
}){
 const viewport=useRef<HTMLDivElement>(null);
 const body=useRef<HTMLDivElement>(null);
 const [height,setHeight]=useState(maxHeight);
 const [overflow,setOverflow]=useState(false);
 const [query,setQuery]=useState('');

 useLayoutEffect(()=>{
  const view=viewport.current,content=body.current;
  if(!view||!content)return;
  const measure=()=>{
   if(!view.getClientRects().length)return;
   if(fill)setOverflow(content.scrollHeight>(view.parentElement?.clientHeight??view.clientHeight)+1);
   else setHeight(Math.max(40,Math.min(maxHeight,window.innerHeight-view.getBoundingClientRect().top-reserveBottom)));
  };
  const observer=new ResizeObserver(measure);
  observer.observe(view);
  observer.observe(content);
  window.addEventListener('resize',measure);
  measure();
  return()=>{observer.disconnect();window.removeEventListener('resize',measure);};
 },[fill,maxHeight,reserveBottom]);

 function find(value:string){
  setQuery(value);
  const search=value.trim().toLocaleLowerCase();
  if(!search||!body.current||!viewport.current)return;
  const control=[...body.current.querySelectorAll<HTMLElement>('button,a[href],input,select,textarea,summary')].find(node=>
   node.checkVisibility()&&!node.closest('[hidden],[inert],[aria-hidden="true"]')&&
   (node.getAttribute('aria-label')||node.closest('label')?.textContent||node.textContent||node.title).toLocaleLowerCase().includes(search));
  if(control)control.scrollIntoView({block:'nearest',inline:'nearest'});
 }

 return <div className={'gs-paged-surface '+className} data-fill={fill||undefined} data-navigation="scroll" data-surface={name}>
  <div ref={viewport} className="gs-page-viewport" data-scroll-id={'surface.'+name} role={fill?'region':undefined} aria-label={fill?label:undefined} tabIndex={fill||height<maxHeight?0:-1} style={fill?undefined:{maxHeight:height}} onKeyDown={event=>{
   if(event.target!==event.currentTarget||event.altKey||event.metaKey)return;
   const view=event.currentTarget;
   if(event.key==='Home'||event.key==='End'){
    event.preventDefault();event.stopPropagation();
    view.scrollTop=event.key==='Home'?0:view.scrollHeight;
   }
  }}><div ref={body} className="gs-page-body">{children}</div></div>
  {fill&&overflow&&<div className="gs-surface-search"><input type="search" aria-label={'Find in '+label} placeholder="Find controls…" value={query} onChange={event=>find(event.target.value)}/></div>}
 </div>;
}
