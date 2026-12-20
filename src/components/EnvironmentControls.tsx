import { sameJson } from '../semanticJson';
import { useState } from 'react';
import type { EditorEnvironment, SkyLight } from '../environment';
import { DEFAULT_ENVIRONMENT, fromHex, toHex, validateEnvironment } from '../environment';
import { downloadLocalText } from '../exportHelpers';
import { HelpTip, Notice, NumberField } from './ui';

/** Shared controls for live World inspection and persistent QuickForge source authorship.
 * The caller decides whether changes are saved or intentionally session-only.
 */
export default function EnvironmentControls({value,onChange,persisted=false,skyPath=null,onBake,bakeDisabled,bakedQuality,bakedEnvironment,buildQuality,onQuality,inline=false}: {
  buildQuality?:"draft"|"final"; onQuality?:(quality:"draft"|"final")=>void;
  value:EditorEnvironment; onChange:(next:EditorEnvironment)=>void; persisted?:boolean; skyPath?:string|null; onBake?:(quality:"draft"|"final")=>Promise<void>; bakeDisabled?:string; bakedQuality?:"draft"|"final"; bakedEnvironment?:EditorEnvironment; inline?:boolean;
}) {
  const [error,setError] = useState(''),[baking,setBaking]=useState(false),[localQuality,setQuality]=useState<'draft'|'final'>(bakedQuality??'draft');
  const quality=buildQuality??localQuality;
  const edit=<K extends keyof EditorEnvironment>(key:K, newValue:EditorEnvironment[K])=> {
    const next={...value,[key]:newValue};
    try { validateEnvironment(next);setError('');onChange(next); }
    catch(e) { setError(String(e)); }
  };
  const blocked=bakeDisabled||(!skyPath?'Choose a map sky before baking.':undefined);
  const nativeSettings=({previewEnabled,skyColor,additionalLights=[],...settings}:EditorEnvironment)=>({...settings,additionalLights});
  const changed=bakedEnvironment&&!sameJson(nativeSettings(value),nativeSettings(bakedEnvironment));
  const lights=value.additionalLights??[];
  const SkyLights = inline ? "section" : "details", SkyHeading = inline ? "h3" : "summary";
  const changeLight=(index:number,patch:Partial<SkyLight>)=>{
    edit('additionalLights',lights.map((light,at)=>at===index?{...light,...patch}:light));
  };
  return <div className="gs-environment-controls">
    <div className="gs-scene-presets" role="group" aria-label="Lighting presets">
      {(['Daylight','Sunset','Night','Mist'] as const).map(name=><button type="button" key={name} title="Replace lighting and fog. Keep your extra lights."
        onClick={()=>{
          const next=structuredClone(DEFAULT_ENVIRONMENT);
          if(name==='Sunset')Object.assign(next,{skyColor:fromHex('#693b51'),sunColor:fromHex('#ff9b55'),ambientColor:fromHex('#a08dbd'),sunElevation:9,sunIntensity:1.8,ambientIntensity:.44});
          if(name==='Night')Object.assign(next,{skyColor:fromHex('#07112a'),sunColor:fromHex('#91bbff'),ambientColor:fromHex('#7292cf'),sunElevation:30,sunIntensity:.3,ambientIntensity:.22});
          if(name==='Mist')Object.assign(next,{skyColor:fromHex('#8dabb3'),fogColor:fromHex('#8dabb3'),fogEnabled:true,fogNear:4,fogFar:70,sunIntensity:.6});
          setError('');onChange({...next,additionalLights:value.additionalLights});
        }}>{name}</button>)}
    </div>
    {!onBake&&<small>{persisted?'Project preview only':'Temporary preview'}</small>}
    <label className="gs-env-switch" title="Switch between these preview colors and the original editor lighting. This does not touch the game or its files.">
      <input type="checkbox" checked={value.previewEnabled} onChange={e=>edit('previewEnabled',e.target.checked)}/> Preview in viewport
    </label>
    <div className="gs-env-grid">
      {([['skyColor','Backdrop','Preview backdrop color; real Halo sky is a 3D model referenced from a .sky tag.'],
        ['ambientColor','Ambient tint','Color of the light that fills shadows.'],
        ['sunColor','Sun color',onBake?'Color of the native sky light when baked; viewport lighting is an approximation.':'Editor-only directional source; the real sky tag influences baked lighting.'],
        ['fogColor','Fog color','Preview distance fog; Halo atmospheric fog belongs to the sky tag, planar fog to a fog tag.']] as const).map(([key,label,help])=>
        <label className="forge-field" title={help} key={key}>{label} <HelpTip help={help}/>
          <input type="color" aria-label={label} value={toHex(value[key])} onChange={e=>edit(key,fromHex(e.target.value))}/>
        </label>)}
      {([['ambientIntensity','Ambient brightness',0,5,0.05,onBake?'Indoor and outdoor ambient radiosity power when baked; preview alone does not change Halo.':'0 is no ambient fill; larger values brighten unlit faces in the editor, not Halo lightmaps.'],
        ['sunIntensity','Sun brightness',0,10,0.1,'Changes the viewport light; Halo radiosity must be recompiled.'],
        ['sunAzimuth','Sun bearing (degrees)',-180,180,1,'Horizontal sun direction measured around Z axis.'],
        ['sunElevation','Sun elevation (degrees)',-90,90,1,'Positive values place sun above the horizon; negative values place it below.']] as const)
        .map(([key,label,min,max,step,help])=><div className="forge-field" title={help} key={key}>
          <span className="gs-env-field-label">{label}</span>
          <NumberField label={label} value={value[key]} min={min} max={max} step={step} onCommit={n=>edit(key,n)}/>
        </div>)}
    </div>
    <SkyLights className="gs-sky-sources">
      <SkyHeading>Additional sky lights · {lights.length}</SkyHeading>
      {lights.map((light,index)=><fieldset key={index} className="gs-env-grid">
        <legend>Sky light {index+2}</legend>
        <label className="forge-field">Color<input type="color" aria-label={'Sky light '+(index+2)+' color'}
          value={toHex(light.color)} onChange={e=>changeLight(index,{color:fromHex(e.target.value)})}/></label>
        {([{key:'intensity',label:'intensity',min:0,max:10,step:.1},
          {key:'azimuth',label:'bearing',min:-180,max:180,step:1},
          {key:'elevation',label:'elevation',min:-90,max:90,step:1}] as const).map(({key,label,min,max,step})=>
          <div className="forge-field" key={key}><span>{label}</span>
            <NumberField label={'Sky light '+(index+2)+' '+label} value={light[key]} min={min} max={max} step={step}
              onCommit={n=>changeLight(index,{[key]:n})}/></div>)}
        <button type="button" onClick={()=>edit('additionalLights',lights.filter((_,at)=>at!==index))}>Remove light</button>
      </fieldset>)}
      <button type="button" disabled={lights.length>=7}
        title="Add a directional sky light. Set intensity to zero to switch it off."
        onClick={()=>edit('additionalLights',[...lights,{color:[1,1,1],intensity:.5,azimuth:45,elevation:45}])}>Add sky light</button>
    </SkyLights>
    <label className="gs-env-switch" title={onBake?'Include atmospheric fog in the native bake. The viewport is an approximation.':'Show a distance-based fog approximation in the editor, not an actual Halo sky or fog tag edit.'}>
      <input type="checkbox" checked={value.fogEnabled} onChange={e=>edit('fogEnabled',e.target.checked)}/> Distance fog
    </label>
    {value.fogEnabled && <div className="gs-env-grid">
      <div className="forge-field"><span className="gs-env-field-label">Fog starts</span><NumberField label="Fog begins (world units)" value={value.fogNear} min={0} max={19999} step={1} onCommit={n=>edit('fogNear',n)}/></div>
      <div className="forge-field"><span className="gs-env-field-label">Full fog</span><NumberField label="Fog fully obscures (world units)" value={value.fogFar} min={1} max={20000} step={1} onCommit={n=>edit('fogFar',n)}/></div>
    </div>}
    {error && <Notice tone="warning">{error}</Notice>}
    {onBake&&<div className="gs-native-lighting-bake">
      <label>Quality <select aria-label="Native lighting bake quality" value={quality} disabled={baking} onChange={e=>(onQuality??setQuality)(e.target.value as 'draft'|'final')}><option value="draft">Draft</option><option value="final">Final</option></select></label>
      <button className="primary" disabled={baking||!!blocked} title={blocked||'Save a separate native sky, bake real lightmaps and rebuild a map copy.'} onClick={()=>{setBaking(true);setError('');void onBake(quality).catch(e=>setError(String(e))).finally(()=>setBaking(false));}}>{baking?'Starting native bake…':'Bake lighting & rebuild'}</button>
      <small role="status">{blocked||(changed?'Preview changed. Bake to use these settings in the map.':bakedEnvironment?'Build uses your saved lights and fog. Backdrop color is preview only.':'Bake to include these lights and fog. Backdrop color is preview only.')}</small>
      {changed&&bakedEnvironment&&<button type="button" disabled={baking||!!blocked} onClick={()=>onChange({...structuredClone(bakedEnvironment),skyColor:value.skyColor,previewEnabled:value.previewEnabled})}>Restore saved lighting</button>}
    </div>}
    <div className="analysis-actions">
      <button className="small-button" title="Restore the preview baseline. Does not change any game files." onClick={()=>{setError('');onChange(structuredClone(DEFAULT_ENVIRONMENT));}}>Reset preview</button>
      <button className="small-button" title="Export a JSON authoring intent with a warning that it is not a compiled .sky or .fog tag." onClick={()=>downloadLocalText('guilty-spark-environment-intent.json',
        JSON.stringify({schemaVersion:1,kind:'guilty-spark-environment-intent',status:'AUTHORING_ONLY_NOT_COMPILED',haloSkyTag:skyPath,environment:value},null,2)+'\n','application/json')}>Export preview settings</button>
    </div>
  </div>;
}
