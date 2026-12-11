import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {KeyboardEvent,PointerEvent} from 'react';
import type {Project,Tag,TagField} from '../types';
import type {DdsImage} from '../haloDds';
import {fieldValue,setTagValue,shortPath} from '../editor';
import {blendCeMeterTexel,ceHudArtworkScale,ceHudDigitAtlas,ceHudNumberPreview,ceUnitMeterPreview,ceWeaponMeterPreview,hudAnchorBasis,nativeHudAnchor,nativeHudArtwork,nativeHudDefinition,nativeHudDuplicateSource,nativeHudLayers} from '../nativeHud';
import type {HudDuplicateSource,HudLayer,HudWarningPreview} from '../nativeHud';
import {readMapSession,useMapState} from '../mapSession';
import {NumberField} from './ui';
import TagFields from './TagFields';
import BitmapPreview from './BitmapPreview';
import {useHudArtworks} from './useHudArtworks';
import type {HudArtworkTarget} from './useHudArtworks';
import {nativePreviewResource} from '../nativePreviewResources';

interface FontGlyph {code:number;advance:number;width:number;height:number;originX:number;originY:number;alpha:number[]}
interface FontPreview {glyphs:FontGlyph[];metrics:[number,number,number];resourceSha256:string|null}

/** In-game HUD authoring inside Tags. All tag edits use the existing history
 * and source artwork uses the bounded bitmap reader. */
export default function HudEditor({project,tag,tags,advanced,edit,notify,onNavigate,onDuplicate}:{
  project:Project;tag:Tag;tags:Tag[];advanced:boolean;edit:(project:Project,description:string)=>void;
  notify:(message:string)=>void;onNavigate:(id:number)=>void;
  onDuplicate?:(source:HudDuplicateSource)=>void;
}) {
  const layers=useMemo(()=>nativeHudLayers(tag),[tag]);
  const sourceHash=project.source?.sha256;
  const stateKey='hud:'+(sourceHash?.slice(0,32)??'source')+':'+tag.id;
  const legacyKey='hud:'+sourceHash+':'+tag.id;
  const previous=<T,>(key:string,fallback:T)=>readMapSession(project.id,legacyKey+':'+key,fallback);
  const [selection,setSelection]=useMapState(project.id,stateKey+':selection',previous('selection',layers[0]?.id??''));
  const [size,setSize]=useMapState(project.id,stateKey+':canvas',previous('canvas','640x480'));
  const [split,setSplit]=useMapState(project.id,stateKey+':split',previous('split',false));
  const [query,setQuery]=useState('');
  const [showArtwork,setShowArtwork]=useMapState(project.id,stateKey+':artwork',previous('artwork',true));
  const [allElements,setAllElements]=useMapState(project.id,stateKey+':allElements',previous('allElements',true));
  const [ceScale,setCeScale]=useMapState(project.id,stateKey+':ceScale',previous('ceScale',true));
  const [previewMeter,setPreviewMeter]=useState(false);
  const [meterFill,setMeterFill]=useState(100);
  const [weaponMeterValue,setWeaponMeterValue]=useState(12);
  const [meterFlash,setMeterFlash]=useState(false);
  const [numberSample,setNumberSample]=useState(12);
  const [numberWarning,setNumberWarning]=useState<HudWarningPreview>('normal');
  const [numberZoom,setNumberZoom]=useState(false);
  const [fontSample,setFontSample]=useState('Reload\n012 345');
  const [fontPreview,setFontPreview]=useState<{scope:string;preview?:FontPreview;error?:string}>();
  const fontField=tag.class==='hudg'?tag.fields.find(field=>field.key===(split?'hud:splitscreen_font':'hud:fullscreen_font')):undefined;
  const fontTag=tag.class==='font'?tag:fontField?tags.find(candidate=>candidate.class==='font'&&candidate.id===fieldValue(project,tag,fontField)):undefined;
  const fontTagId=project.source?.cacheVersion===609&&showArtwork?fontTag?.id:undefined;
  const fontResource=fontTag?.external?project.source?.resourceSha256?.['loc.map']:undefined;
  const fontScope=JSON.stringify([project.id,sourceHash,fontTagId,fontResource,fontSample]);
  useEffect(()=>{
    if(!sourceHash||fontTagId===undefined||!fontSample)return;
    let active=true;
    const wait=setTimeout(()=>{
      nativePreviewResource<FontPreview>('preview_owned_cache_font',{projectId:project.id,fontTagId,sample:fontSample},sourceHash,fontResource).then(
        response=>{if(active)setFontPreview(response.resourceSha256===(fontResource??null)?{scope:fontScope,preview:response}
          :{scope:fontScope,error:'Native font resource identity changed.'});},
        error=>{if(active)setFontPreview({scope:fontScope,error:String(error)});},
      );
    },150);
    return ()=>{active=false;clearTimeout(wait);};
  },[fontScope,project.id,sourceHash,fontTagId,fontSample,fontResource]);
  const fontResult=fontPreview?.scope===fontScope?fontPreview:undefined;
  const canPreviewCeScale=project.source?.cacheVersion===609&&['unhi','wphi','grhi'].includes(tag.class);
  const artworkCanvas=useRef<HTMLCanvasElement>(null),atlasCanvases=useRef(new Map<DdsImage,HTMLCanvasElement>());
  const [previewBitmap,setPreviewBitmap]=useState<number|null>(null);
  const [ghost,setGhost]=useState<{layer:string;x:number;y:number}|null>(null);
  const svg=useRef<SVGSVGElement>(null),latest=useRef(project);latest.current=project;
  const drag=useRef<{project:Project;layer:HudLayer;pointer:number;startX:number;startY:number;x:number;y:number;signX:number;signY:number}|null>(null);
  const chosen=layers.find(layer=>layer.id===selection)??layers[0];
  const duplicateSource=onDuplicate?nativeHudDuplicateSource(tag,chosen):undefined;
  const [width,height]=({'640x480':[640,480],'854x480':[854,480],'1280x720':[1280,720]} as Record<string,number[]>)[size]??[640,480];
  const canvasHeight=split?height/2:height;
  const value=(field:TagField|undefined,fallback=0)=>field?fieldValue(project,tag,field):fallback;
  function commit(changes:[TagField,number][],description:string,base=project){
    if(latest.current!==base){notify('The project changed during this HUD edit. Review the new values and try again.');return;}
    try{let next=base;for(const [field,n] of changes){if(field.kind==='reference'&&!tags.some(target=>target.id===n&&target.class===field.targetClass))throw Error('Choose a matching native tag from this source map.');next=setTagValue(next,tag,field,n);}edit(next,description);}
    catch(error){notify(String(error));}
  }
  const basis=(layer:HudLayer)=>hudAnchorBasis(nativeHudAnchor(project,tag,layer),width,canvasHeight);
  function position(layer:HudLayer){
    const {origin,sign}=basis(layer);
    const x=ghost?.layer===layer.id?ghost.x:value(layer.x),y=ghost?.layer===layer.id?ghost.y:value(layer.y);
    return [origin[0]+x*sign[0],origin[1]+y*sign[1]];
  }
  function cancelDrag(){
    const d=drag.current;drag.current=null;setGhost(null);
    if(d&&svg.current?.hasPointerCapture(d.pointer))svg.current.releasePointerCapture(d.pointer);
  }
  function selectLayer(id:string){if(drag.current?.layer.id!==id)cancelDrag();setSelection(id);}
  function point(event:PointerEvent<SVGElement>){
    const matrix=svg.current?.getScreenCTM();if(!matrix)return null;
    return new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
  }
  function start(event:PointerEvent<SVGElement>,layer:HudLayer){
    if(event.button!==0||!layer.x||!layer.y||drag.current||nativeHudAnchor(project,tag,layer)<0)return;
    const p=point(event);if(!p)return;event.preventDefault();selectLayer(layer.id);
    svg.current?.setPointerCapture(event.pointerId);
    drag.current={project,layer,pointer:event.pointerId,startX:p.x,startY:p.y,x:value(layer.x),y:value(layer.y),signX:basis(layer).sign[0],signY:basis(layer).sign[1]};
  }
  function move(event:PointerEvent<SVGSVGElement>){
    const d=drag.current,p=point(event);if(!d||!p||d.pointer!==event.pointerId)return;
    const round=(n:number,field:TagField)=>Math.min(field.max,Math.max(field.min,Math.round(n)));
    setGhost({layer:d.layer.id,x:round(d.x+(p.x-d.startX)*d.signX,d.layer.x!),y:round(d.y+(p.y-d.startY)*d.signY,d.layer.y!)});
  }
  function finish(event:PointerEvent<SVGSVGElement>,cancel=false){
    const d=drag.current;if(!d||d.pointer!==event.pointerId)return;
    const p=point(event);drag.current=null;setGhost(null);
    if(svg.current?.hasPointerCapture(event.pointerId))svg.current.releasePointerCapture(event.pointerId);
    if(cancel||!p||!d.layer.x||!d.layer.y)return;
    const clamp=(n:number,f:TagField)=>Math.min(f.max,Math.max(f.min,Math.round(n)));
    const x=clamp(d.x+(p.x-d.startX)*d.signX,d.layer.x),y=clamp(d.y+(p.y-d.startY)*d.signY,d.layer.y);
    if(x!==d.x||y!==d.y)commit([[d.layer.x,x],[d.layer.y,y]],'Move HUD '+d.layer.label,d.project);
  }
  function nudge(event:KeyboardEvent<SVGElement>,layer:HudLayer){
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    if(!layer.x||!layer.y||nativeHudAnchor(project,tag,layer)<0)return;
    const delta=event.key==='ArrowLeft'?[-1,0]:event.key==='ArrowRight'?[1,0]:event.key==='ArrowUp'?[0,-1]:event.key==='ArrowDown'?[0,1]:null;
    if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();selectLayer(layer.id);return;}
    if(!delta)return;event.preventDefault();event.stopPropagation();const step=event.shiftKey?10:1;
    commit([[layer.x,value(layer.x)+delta[0]*step*basis(layer).sign[0]],[layer.y,value(layer.y)+delta[1]*step*basis(layer).sign[1]]],'Move HUD '+layer.label);
  }
  const visibleFields=chosen?.fields.filter(field=>!query.trim()||field.label.toLowerCase().includes(query.trim().toLowerCase()))??[];
  const {reference,sequence:artworkSequence}=nativeHudArtwork(tag,chosen);
  const bitmap=reference?tags.find(candidate=>candidate.id===value(reference)&&candidate.class==='bitm'):undefined;
  const [storedFrame]=useMapState(project.id,'bitmap.hud.frame.'+(bitmap?.id??-1)+'.'+value(artworkSequence,-1),0);
  const digitAtlas=ceHudDigitAtlas(project,tag,tags);
  const placed=layers.map(layer=>{
    const art=nativeHudArtwork(tag,layer);
    const target=art.reference?tags.find(candidate=>candidate.id===value(art.reference)&&candidate.class==='bitm'):undefined;
    const scaleX=tag.fields.find(field=>field.key===layer.prefix+'width_scale');
    const scaleY=tag.fields.find(field=>field.key===layer.prefix+'height_scale');
    const number=digitAtlas?ceHudNumberPreview(project,tag,layer,digitAtlas,numberSample,numberWarning,numberZoom,split):undefined;
    const atlasSample=tag.class==='hud#'&&digitAtlas?Array.from({length:10},(_,frameIndex)=>({
      frameIndex,x:(frameIndex-4.5)*digitAtlas.spacing,
    })):undefined;
    const glyphs=number?.glyphs??atlasSample;
    const supported=!!glyphs||!!(target&&art.sequence&&layer.x&&layer.y&&scaleX&&scaleY&&nativeHudAnchor(project,tag,layer)>=0);
    const reason=!art.reference?'This element has no supported native artwork.':!target?'The bitmap dependency is unavailable in this source.':!art.sequence?'No admitted native sequence field.':!scaleX||!scaleY?'Native scale fields are unavailable.':nativeHudAnchor(project,tag,layer)<0?'The native anchor is not admitted.':'';
    const flags=layer.fields.find(field=>field.key===layer.prefix+'scaling_flags');
    return {layer,bitmap:glyphs?digitAtlas?.bitmap:target,sequence:art.sequence,supported,reason,number,glyphs,atlasSample,
      scaleX:value(scaleX,1),scaleY:value(scaleY,1),placementFlags:value(flags)};
  });
  const visible=placed.filter(item=>item.supported&&(allElements||item.layer.id===chosen?.id));
  const targets=visible.flatMap<HudArtworkTarget>(item=>{
    const layerId=item.layer.id,bitmapTagId=item.bitmap!.id;
    if(item.glyphs){
      const frames=new Set([...Array.from({length:10},(_,index)=>index),...item.glyphs.map(glyph=>glyph.frameIndex)]);
      return [...frames].map(frameIndex=>({layerId,bitmapTagId,sequenceIndex:0,frameIndex,exactFrame:true}));
    }
    return [{layerId,bitmapTagId,sequenceIndex:value(item.sequence,-1),frameIndex:layerId===chosen?.id?storedFrame:0}];
  });
  const composition=useHudArtworks(project,targets,showArtwork);
  const unavailable=placed.filter(item=>item.layer.x&&item.layer.y&&!item.supported&&(allElements||item.layer.id===chosen?.id));
  const issues=[...composition.errors,...unavailable.map(item=>({layerId:item.layer.id,reason:item.reason}))];
  const drawn=composition.layers.flatMap(art=>{
    const item=placed.find(candidate=>candidate.layer.id===art.layerId);if(!item)return [];
    if(item.glyphs){
      const groupFlags=art.groupFlags??0;
      const factor=(groupFlags&128?0.5:1)*(groupFlags&16?0.5:1)*(item.number?.spacingScale??1);
      const widthPx=art.frame.width*factor,heightPx=art.frame.height*factor;
      const [x,y]=item.atlasSample?[width/2,canvasHeight/2]:position(item.layer);
      const {normalized}=item.atlasSample?{normalized:[0.5,0.5]}:basis(item.layer);
      return item.glyphs.filter(glyph=>glyph.frameIndex===art.exactFrame).map(glyph=>({
        ...item,art,scaleX:factor,scaleY:factor,left:x+glyph.x-normalized[0]*widthPx,top:y-normalized[1]*heightPx,width:widthPx,height:heightPx,
      }));
    }
    const factor=canPreviewCeScale&&ceScale?ceHudArtworkScale(tag.class,item.layer.prefix,item.placementFlags,art.groupFlags):1;
    const scaleX=item.scaleX*factor,scaleY=item.scaleY*factor;
    const [x,y]=position(item.layer),{normalized}=basis(item.layer),w=art.frame.width*scaleX,h=art.frame.height*scaleY;
    if(!Number.isFinite(w)||!Number.isFinite(h)||Math.max(Math.abs(w),Math.abs(h))>1_000_000)return [];
    return [{...item,art,scaleX,scaleY,left:x-normalized[0]*w,top:y-normalized[1]*h,width:w,height:h}];
  });
  const selectionBounds=new Map<string,{layer:HudLayer;left:number;right:number;top:number;bottom:number}>();
  for(const item of drawn){
    const {layer,left,top,width,height}=item;
    if(!layer.x||!layer.y||width===0||height===0)continue;
    const bounds=selectionBounds.get(layer.id);
    selectionBounds.set(layer.id,{layer,left:Math.min(bounds?.left??Infinity,left,left+width),right:Math.max(bounds?.right??-Infinity,left,left+width),
      top:Math.min(bounds?.top??Infinity,top,top+height),bottom:Math.max(bounds?.bottom??-Infinity,top,top+height)});
  }
  const selectedArtwork=drawn.find(item=>item.layer.id===chosen?.id);
  const selectedNumber=placed.find(item=>item.layer.id===chosen?.id)?.number;
  const weaponMeter=ceWeaponMeterPreview(project,tag,chosen,weaponMeterValue,meterFlash);
  const meter=weaponMeter??ceUnitMeterPreview(project,tag,chosen,meterFill,meterFlash);
  const meterDraw=previewMeter&&meter?selectedArtwork:undefined;
  const dimensions=(w:number,h:number)=>`${Math.abs(w).toFixed(1)} × ${Math.abs(h).toFixed(1)}`;
  useLayoutEffect(()=>{
    const context=artworkCanvas.current?.getContext('2d');if(!context)return;
    context.clearRect(0,0,width,canvasHeight);
    const layers=[...drawn];
    if(meterDraw&&meter){
      // The native meter blends with the layers behind it, and the unit
      // panel frame is drawn above it. Use the existing reference backdrop.
      const backdrop=svg.current?.querySelector('.hud-canvas-background');
      context.fillStyle=backdrop?getComputedStyle(backdrop).fill:'#1c2832';
      context.fillRect(0,0,width,canvasHeight);
      const frame=layers.findIndex(item=>item.layer.id===meterDraw.layer.id.replace(/_meter$/,'_background'));
      const index=layers.indexOf(meterDraw);
      if(frame>=0&&frame<index){layers.splice(index,1);layers.splice(frame,0,meterDraw);}
    }
    const used=new Set(drawn.map(item=>item.art.image));
    for(const [image,canvas] of atlasCanvases.current)if(!used.has(image)){canvas.width=0;canvas.height=0;atlasCanvases.current.delete(image);}
    const tintedGlyph=document.createElement('canvas');
    const glyphContext=tintedGlyph.getContext('2d');
    for(const item of layers){
      const {image,frame}=item.art;
      if(item===meterDraw&&meter){
        if(!meter.shown||!item.width||!item.height)continue;
        const startX=Math.max(0,Math.ceil(Math.min(item.left,item.left+item.width)-0.5));
        const endX=Math.min(width,Math.ceil(Math.max(item.left,item.left+item.width)-0.5));
        const startY=Math.max(0,Math.ceil(Math.min(item.top,item.top+item.height)-0.5));
        const endY=Math.min(canvasHeight,Math.ceil(Math.max(item.top,item.top+item.height)-0.5));
        if(endX<=startX||endY<=startY)continue;
        const [u,v,w,h]=frame.crop;
        const area=context.getImageData(startX,startY,endX-startX,endY-startY);
        const texelX=(x:number)=>Math.max(0,Math.min(image.width-1,Math.floor((u+w*(x+0.5-item.left)/item.width)*image.width)));
        const texelY=(y:number)=>Math.max(0,Math.min(image.height-1,Math.floor((v+h*(y+0.5-item.top)/item.height)*image.height)));
        const columns=Array.from({length:area.width},(_,x)=>4*texelX(x+startX));
        for(let y=0;y<area.height;y++){
          const row=4*image.width*texelY(y+startY);
          for(let x=0;x<area.width;x++){
            blendCeMeterTexel(area.data,4*(y*area.width+x),image.pixels,row+columns[x],meter);
          }
        }
        context.putImageData(area,startX,startY);
        continue;
      }
      let atlas=atlasCanvases.current.get(image);
      if(!atlas){
        atlas=document.createElement('canvas');atlas.width=image.width;atlas.height=image.height;
        const pixels=atlas.getContext('2d');if(!pixels)continue;
        const data=pixels.createImageData(image.width,image.height);data.data.set(image.pixels);pixels.putImageData(data,0,0);
        // View-owned raster surfaces, not another source cache. The loader
        // reserves their bytes before decoding; pointer moves only drawImage.
        atlasCanvases.current.set(image,atlas);
      }
      const [u,v,w,h]=frame.crop;
      context.save();context.translate(item.left,item.top);context.scale(item.scaleX,item.scaleY);
      if(item.number&&glyphContext){
        tintedGlyph.width=Math.ceil(frame.width);
        tintedGlyph.height=Math.ceil(frame.height);
        glyphContext.drawImage(atlas,u*image.width,v*image.height,w*image.width,h*image.height,0,0,tintedGlyph.width,tintedGlyph.height);
        const pixels=glyphContext.getImageData(0,0,tintedGlyph.width,tintedGlyph.height);
        const color=item.number.rgba;
        for(let offset=0;offset<pixels.data.length;offset+=4)for(let channel=0;channel<4;channel++)pixels.data[offset+channel]*=color[channel]/255;
        glyphContext.putImageData(pixels,0,0);
        context.drawImage(tintedGlyph,0,0,frame.width,frame.height);
      }else context.drawImage(atlas,u*image.width,v*image.height,w*image.width,h*image.height,0,0,frame.width,frame.height);
      context.restore();
    }
    if(fontResult?.preview&&fontTag&&glyphContext){
      const glyphs=new Map(fontResult.preview.glyphs.map(glyph=>[glyph.code,glyph]));
      const lineHeight=['ascending_height','descending_height','leading_height'].reduce((sum,key,index)=>{
        const field=fontTag.fields.find(candidate=>candidate.key==='hud:'+key);
        return sum+(field?fieldValue(project,fontTag,field):fontResult.preview!.metrics[index]);
      },0);
      let y=Math.round(canvasHeight/2);
      for(const line of fontSample.split('\n')){
        const row=Array.from(line,character=>glyphs.get(character.charCodeAt(0)));
        const advance=row.reduce((sum,glyph)=>sum+(glyph?.advance??0),0);
        let x=Math.floor((width-advance)/2);
        for(const glyph of row){
          if(!glyph)continue;
          if(glyph.width&&glyph.height){
            tintedGlyph.width=glyph.width;
            tintedGlyph.height=glyph.height;
            const pixels=glyphContext.createImageData(glyph.width,glyph.height);
            for(let index=0;index<glyph.alpha.length;index++){
              pixels.data.fill(255,index*4,index*4+3);
              pixels.data[index*4+3]=glyph.alpha[index];
            }
            glyphContext.putImageData(pixels,0,0);
            context.drawImage(tintedGlyph,x-glyph.originX,y-glyph.originY);
          }
          x+=glyph.advance;
        }
        y+=lineHeight;
      }
    }
    tintedGlyph.width=0;tintedGlyph.height=0;
  },[drawn,width,canvasHeight,meter,meterDraw,fontTag,fontResult,fontSample,project]);
  useLayoutEffect(()=>()=>{for(const canvas of atlasCanvases.current.values()){canvas.width=0;canvas.height=0;}atlasCanvases.current.clear();},[]);
  return <section className="native-hud-editor" aria-label="In-game HUD editor">
    <div className="hud-editor-toolbar"><strong>In-game HUD</strong>
      <label>Element <select aria-label="HUD element" value={chosen?.id??''} onChange={event=>{selectLayer(event.target.value);setQuery('');}}>
        {layers.map(layer=><option key={layer.id} value={layer.id}>{layer.label}</option>)}</select></label>
      <label>Reference <select aria-label="HUD reference viewport" value={size} onChange={event=>{cancelDrag();setSize(event.target.value);}}>
        <option value="640x480">640 × 480 · 4:3</option><option value="854x480">854 × 480 · 16:9</option><option value="1280x720">1280 × 720 · 16:9</option>
      </select></label><label className="checkbox-label"><input type="checkbox" checked={split} onChange={event=>{cancelDrag();setSplit(event.target.checked);}}/> Half-height reference</label><label className="checkbox-label"><input type="checkbox" checked={showArtwork} onChange={event=>setShowArtwork(event.target.checked)}/> Source artwork</label><label>View <select aria-label="HUD artwork composition" value={allElements?'all':'selected'} onChange={event=>setAllElements(event.target.value==='all')}><option value="all">All artwork</option><option value="selected">Selected element</option></select></label>
    </div>
    {canPreviewCeScale&&<label className="checkbox-label"><input type="checkbox" checked={ceScale} onChange={event=>setCeScale(event.target.checked)}/> Preview CE artwork scale</label>}
    {showArtwork&&meter&&<div className="hud-editor-toolbar" role="group" aria-label="Meter preview">
      <label className="checkbox-label"><input type="checkbox" checked={previewMeter} onChange={event=>setPreviewMeter(event.target.checked)}/> Preview meter state</label>
      {previewMeter&&<>
        {weaponMeter?<label>{weaponMeter.input.label} <input type="range" aria-label={weaponMeter.input.label} min={0} max={weaponMeter.input.max} value={weaponMeter.sampleValue} onChange={event=>setWeaponMeterValue(Number(event.target.value))}/><output>{weaponMeter.sampleValue}</output></label>:
          <label>Fill <input type="range" aria-label="Meter fill" min={0} max={100} value={meterFill} onChange={event=>setMeterFill(Number(event.target.value))}/><output>{meterFill}%</output></label>}
        {meter.flashes&&<label className="checkbox-label"><input type="checkbox" checked={meterFlash} onChange={event=>setMeterFlash(event.target.checked)}/> Show flash phase</label>}
      </>}
    </div>}
    {showArtwork&&selectedNumber&&<div className="hud-editor-toolbar" role="group" aria-label="Counter preview">
      <NumberField label="Counter value" value={numberSample} min={-32767} max={32767} step={1} onCommit={setNumberSample}/>
      <label>State <select aria-label="Counter state" value={numberWarning} onChange={event=>setNumberWarning(event.target.value as HudWarningPreview)}>
        <option value="normal">Normal</option><option value="flash">Warning flash</option><option value="disabled">Disabled</option>
      </select></label>
      <label className="checkbox-label"><input type="checkbox" checked={numberZoom} onChange={event=>setNumberZoom(event.target.checked)}/> Zoomed</label>
      {digitAtlas&&<button type="button" className="small-button" onClick={()=>onNavigate(digitAtlas.definition.id)}>Open digit atlas</button>}
    </div>}
    {fontTagId!==undefined&&<div className="hud-editor-toolbar" role="group" aria-label="Native font preview">
      <label>Font sample <textarea aria-label="Font sample" rows={2} maxLength={64} value={fontSample} onChange={event=>setFontSample(event.target.value)}/></label>
      {fontTag!==tag&&<button type="button" className="small-button" onClick={()=>onNavigate(fontTagId)}>Open font tag</button>}
      {fontResult?.error&&<span role="status">{fontResult.error}</span>}
      {!fontResult&&fontSample&&<span role="status">Reading native glyphs…</span>}
    </div>}
    <p className="subtle">Drag artwork or an anchor; arrow keys move it (Shift: 10 units). Each completed move is one Undo action.</p>
    <details className="hud-reference-notes"><summary>About this reference view</summary><p className="subtle">Corner offsets increase inward. Artwork uses this tag’s native bitmap sequences and scales. Select a supported CE meter or counter to preview its value and colors. Preview controls leave the tag unchanged. Reference size and Half-height reference leave source units unchanged.</p></details>
    <svg ref={svg} className="hud-layout-canvas" viewBox={'0 0 '+width+' '+canvasHeight} role="group" aria-label="HUD anchor layout"
      onPointerMove={move} onPointerUp={event=>finish(event)} onPointerCancel={event=>finish(event,true)}
      onLostPointerCapture={event=>{if(drag.current?.pointer===event.pointerId){drag.current=null;setGhost(null);}}}
      onKeyDown={event=>{if(event.key==='Escape'&&drag.current){event.preventDefault();cancelDrag();}}}>
      <rect x="0" y="0" width={width} height={canvasHeight} className="hud-canvas-background"/>
      <foreignObject x={0} y={0} width={width} height={canvasHeight} pointerEvents="none"><canvas ref={artworkCanvas} width={width} height={canvasHeight} className="hud-artwork-canvas" aria-hidden="true"/></foreignObject>
      {[...selectionBounds.values()].map(item=><rect key={item.layer.id} x={item.left} y={item.top} width={item.right-item.left} height={item.bottom-item.top}
        className={'hud-artwork-selection'+(chosen?.id===item.layer.id?' selected':'')} role="button" tabIndex={0} aria-pressed={chosen?.id===item.layer.id} aria-label={'Move '+item.layer.label+' artwork'}
        onFocus={()=>selectLayer(item.layer.id)} onPointerDown={event=>start(event,item.layer)} onKeyDown={event=>nudge(event,item.layer)}><title>{item.layer.label}</title></rect>)}
      <path d={'M '+width/2+' 0 V '+canvasHeight+' M 0 '+canvasHeight/2+' H '+width} className="hud-canvas-guide"/>
      {layers.filter(layer=>layer.x&&layer.y&&nativeHudAnchor(project,tag,layer)>=0).map(layer=>{const [x,y]=position(layer);return <g key={layer.id} transform={'translate('+x+' '+y+')'}
        role="button" tabIndex={0} aria-label={'Move '+layer.label} aria-pressed={chosen?.id===layer.id}
        className={chosen?.id===layer.id?'hud-layout-point selected':'hud-layout-point'} onFocus={()=>selectLayer(layer.id)}
        onPointerDown={event=>start(event,layer)} onClick={()=>selectLayer(layer.id)} onKeyDown={event=>nudge(event,layer)}>
        <circle r="10"/><path d="M -17 0 H 17 M 0 -17 V 17"/><title>{layer.label+' · X '+value(layer.x)+' Y '+value(layer.y)}</title>
      </g>;})}
    </svg>
    {showArtwork&&<div className="hud-artwork-status" role="status"><span>{composition.loading?'Reading shared source artwork…':new Set(drawn.map(item=>item.layer.id)).size+' / '+visible.length+' artwork elements shown'} · {placed.filter(item=>item.layer.x&&item.layer.y).length} native layout elements</span>
      {selectedArtwork&&<span>Source frame {dimensions(selectedArtwork.art.frame.width,selectedArtwork.art.frame.height)} px · Preview {dimensions(selectedArtwork.width,selectedArtwork.height)} units</span>}
      {canPreviewCeScale&&ceScale&&drawn.some(item=>item.art.groupFlags===undefined)&&<span>Some artwork is missing native bitmap flags and uses tag scale alone.</span>}
      {composition.errors.length>0&&<button className="small-button" onClick={composition.retry}>Retry artwork</button>}</div>}
    {showArtwork&&issues.length>0&&<details className="hud-artwork-issues"><summary>{issues.length} elements need attention</summary><ul>{issues.map((issue,index)=><li key={issue.layerId+':'+index}><strong>{layers.find(layer=>layer.id===issue.layerId)?.label??'HUD artwork'}: </strong>{issue.reason}</li>)}</ul></details>}
    {showArtwork&&composition.layers.some(art=>art.exactFrame===undefined&&!drawn.some(item=>item.art===art))&&<p role="status">Some elements exceed the reference view’s display extent.</p>}
    {showArtwork&&chosen?.x&&chosen.y&&!placed.find(item=>item.layer.id===chosen.id)?.supported&&<p className="subtle">This element has no admitted bitmap/sequence/anchor/scale combination. Its native properties remain editable; no placeholder artwork is substituted.</p>}
    {!layers.length&&<p role="status">This source has no admitted HUD layout fields. Native Output provides the compatible external tag-editor route; unsupported layouts are not guessed.</p>}
    {chosen&&<><div className="hud-field-heading"><h3>{chosen.label}</h3>{duplicateSource&&<button type="button" className="small-button" onClick={()=>onDuplicate?.(duplicateSource)}>{duplicateSource.array.includes(".")?"Duplicate crosshair layer…":chosen.id.includes(".")?"Duplicate parent element…":"Duplicate element…"}</button>}<button className="small-button" disabled={!chosen.fields.some(field=>value(field)!==field.value)} onClick={()=>{cancelDrag();commit(chosen.fields.filter(field=>value(field)!==field.value).map((field):[TagField,number]=>[field,field.value]),"Reset HUD "+chosen.label);}}>Reset element</button><input aria-label="Search HUD element properties" placeholder="Find a property…" value={query} onChange={event=>setQuery(event.target.value)}/></div>
      <div className="hud-native-fields">{visibleFields.map(field=>{
        const definition=nativeHudDefinition(tag,field),n=value(field);
        const caption=field.label+(advanced?' · 0x'+field.offset.toString(16).toUpperCase():'');
        const change=(next:number)=>commit([[field,next]],'HUD: '+field.label);
        if(definition?.options&&field.kind!=='reference')return <div className="hud-choice" key={field.key}><span>{caption}</span><select aria-label={field.label} value={n} onChange={event=>change(Number(event.target.value))}>{definition.options.map((label,index)=>index<=field.max&&<option key={index} value={index}>{label}</option>)}</select><button className="field-reset" aria-label={'Reset '+field.label} disabled={n===field.value} onClick={()=>change(field.value)}>↶</button></div>;
        if(definition?.flags)return <fieldset className="hud-flag-set" key={field.key}><legend>{caption}</legend>{definition.flags.map((label,index)=>{const bit=2**index;return <label key={index} className="checkbox-label"><input type="checkbox" checked={Math.floor(n/bit)%2===1} onChange={event=>change(event.target.checked?n+bit:n-bit)}/>{label}</label>;})}<small>Unknown native bits are preserved.</small></fieldset>;
        if(field.unit==='ARGB32')return <div className="hud-color" key={field.key}><label>{caption}<input type="color" aria-label={field.label+' RGB'} value={'#'+(n%0x1000000).toString(16).padStart(6,'0')} onChange={event=>change(Math.floor(n/0x1000000)*0x1000000+parseInt(event.target.value.slice(1),16))}/></label><NumberField label={field.label+' alpha'} value={Math.floor(n/0x1000000)} min={0} max={255} step={1} onCommit={alpha=>{if(!Number.isInteger(alpha)){notify('Alpha must be a whole number from 0 to 255.');return;}change(alpha*0x1000000+n%0x1000000);}}/><button className="field-reset" aria-label={'Reset '+field.label} disabled={n===field.value} onClick={()=>change(field.value)}>↶</button></div>;
        return <TagFields key={field.key} project={project} tag={{...tag,fields:[field]}} tags={tags} advanced={advanced} change={(_,next)=>change(next)}/>;
      })}</div>
      {!visibleFields.length&&<p className="subtle">No matching properties in this element.</p>}
      {bitmap&&<details key={bitmap.id} className="hud-bitmap-source" open={previewBitmap===bitmap.id} onToggle={event=>setPreviewBitmap(event.currentTarget.open?bitmap.id:null)}><summary>Original bitmap · {shortPath(bitmap.path)}</summary>{previewBitmap===bitmap.id&&<BitmapPreview project={project} tagId={bitmap.id} hudSequence={artworkSequence?{index:value(artworkSequence),onSelect:index=>commit([[artworkSequence,index]],'HUD: '+artworkSequence.label)}:undefined}/>}<button onClick={()=>onNavigate(bitmap.id)}>Open bitmap tag</button><p className="subtle">Selecting a native sequence edits this element. Frame arrows and Full atlas change the reference view.</p></details>}
    </>}
    <p className="subtle">Save preserves HUD edits in this project. Use Native Output and the reviewed native build route to playtest them.</p>
  </section>;
}
