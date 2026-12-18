import {useLayoutEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import './pagedSurface.css';

export default function PagedSurface({
 children,label,name,fill=false,maxHeight=440,reserveBottom=12,className='',findControls=true,
}:{
 children:ReactNode;label:string;name:string;fill?:boolean;maxHeight?:number;reserveBottom?:number;className?:string;findControls?:boolean;
}){
 const viewport=useRef<HTMLDivElement>(null);
 const body=useRef<HTMLDivElement>(null);
 const [height,setHeight]=useState(maxHeight);
 const [overflow,setOverflow]=useState(false);
 const [query,setQuery]=useState('');
 const [hint,setHint]=useState('');

 useLayoutEffect(()=>{
  const view=viewport.current,content=body.current;
  if(!view||!content)return;
  const measure=()=>{
   if(!view.getClientRects().length)return;
   if(fill&&findControls)setOverflow(content.scrollHeight>(view.parentElement?.clientHeight??view.clientHeight)+1||
    [...content.querySelectorAll('details:not([open])')].some(details=>details.checkVisibility()));
   else if(!fill)setHeight(Math.max(40,Math.min(maxHeight,window.innerHeight-view.getBoundingClientRect().top-reserveBottom)));
  };
  const observer=new ResizeObserver(measure);
  observer.observe(view);
  observer.observe(content);
  window.addEventListener('resize',measure);
  content.addEventListener('toggle',measure,true);
  measure();
  return()=>{observer.disconnect();window.removeEventListener('resize',measure);content.removeEventListener('toggle',measure,true);};
 },[fill,maxHeight,reserveBottom,findControls]);

 function find(value:string,reveal=false){
  setQuery(value);
  const search=value.trim().toLocaleLowerCase();
  const content=body.current;
  if(!search||!content){setHint('');return;}
  const matches:HTMLElement[]=[];
  for(const node of content.querySelectorAll<HTMLElement>('button,a[href],input,select,textarea,summary')){
   if(node.closest('[hidden],[inert],[aria-hidden="true"]'))continue;
   const label=node.getAttribute('aria-label')||node.closest('label')?.textContent||node.textContent||node.title;
   if(!label.toLocaleLowerCase().replace(/\s+/g,' ').includes(search))continue;
   if(node.checkVisibility({visibilityProperty:true})){
    node.scrollIntoView({block:'nearest',inline:'nearest'});
    if(reveal)node.focus({preventScroll:true});
    setHint('Enter to focus');
    return;
   }
   if(node.closest('details:not([open])'))matches.push(node);
  }
  setHint(matches.length&&!reveal?'Enter to expand':'No matching control');
  if(!reveal)return;
  for(const match of matches){
   const disclosures:HTMLDetailsElement[]=[];
   for(let parent=match.parentElement;parent&&parent!==content;parent=parent.parentElement){
    if(parent instanceof HTMLDetailsElement&&!parent.open)disclosures.push(parent);
   }
   if(!disclosures.length)continue;
   for(const details of disclosures.reverse())details.open=true;
   if(!match.checkVisibility({visibilityProperty:true})){
    for(const details of disclosures)details.open=false;
    continue;
   }
   setHint("Enter to focus");
   requestAnimationFrame(()=>{
    if(!match.isConnected)return;
    match.scrollIntoView({block:'nearest',inline:'nearest'});
    match.focus({preventScroll:true});
   });
   break;
  }
 }
 return <div className={'gs-paged-surface '+className} data-fill={fill||undefined} data-navigation="scroll" data-surface={name}>
  <div ref={viewport} className="gs-page-viewport" data-scroll-id={'surface.'+name} role={fill?'region':undefined} aria-label={fill?label:undefined} tabIndex={fill||height<maxHeight?0:-1} style={fill||!Number.isFinite(height)?undefined:{maxHeight:height}} onKeyDown={event=>{
   if(event.target!==event.currentTarget||event.altKey||event.metaKey)return;
   const view=event.currentTarget;
   if(event.key==='Home'||event.key==='End'){
    event.preventDefault();event.stopPropagation();
    view.scrollTop=event.key==='Home'?0:view.scrollHeight;
   }
  }}><div ref={body} className="gs-page-body">{children}</div></div>
  {fill&&findControls&&(overflow||query)&&<div className="gs-surface-search"><input type="search" aria-label={'Find in '+label} placeholder="Find controls…" title="Press Enter to open a matching section and focus its control" value={query} onChange={event=>find(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();find(query,true);}}}/>{hint&&<small role="status">{hint}</small>}</div>}
 </div>;
}
