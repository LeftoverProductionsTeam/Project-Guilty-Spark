import { useState } from 'react';
import type { EditorEnvironment, SkyLight } from '../environment';
import { DEFAULT_ENVIRONMENT, fromHex, toHex, validateEnvironment } from '../environment';
import { downloadLocalText } from '../exportHelpers';
import { HelpTip, Notice, NumberField } from './ui';

/** Shared controls for live World inspection and persistent QuickForge source authorship.
 * The caller decides whether changes are saved or intentionally session-only.
 */
export default function EnvironmentControls({value,onChange,persisted=false,skyPath=null,onBake,bakeDisabled,bakedQuality,inline=false}: {
  value:EditorEnvironment; onChange:(next:EditorEnvironment)=>void; persisted?:boolean; skyPath?:string|null; onBake?:(quality:"draft"|"final")=>Promise<void>; bakeDisabled?:string; bakedQuality?:"draft"|"final"; inline?:boolean;
}) {
  const [error,setError] = useState(''),[baking,setBaking]=useState(false),[quality,setQuality]=useState<'draft'|'final'>(bakedQuality??'draft');
  const edit=<K extends keyof EditorEnvironment>(key:K, newValue:EditorEnvironment[K])=> {
    const next={...value,[key]:newValue};
    try { validateEnvironment(next);setError('');onChange(next); }
    catch(e) { setError(String(e)); }
  };
  const lights=value.additionalLights??[];
  const SkyLights = inline ? "section" : "details", SkyHeading = inline ? "h3" : "summary";
  const changeLight=(index:number,patch:Partial<SkyLight>)=>{
    edit('additionalLights',lights.map((light,at)=>at===index?{...light,...patch}:light));
  };
  return <div className="gs-environment-controls">
    <p className="forge-hint">{persisted?'Saved project lighting/fog intent.':'Temporary, read-only inspection lighting/fog.'} {onBake?'Choose Bake lighting & rebuild to apply it to native source.':'Visual preview only; native sky/fog tags are not edited.'} PVS and sky model textures are unchanged.</p>
    <label className="gs-env-switch" title="Switch between these preview colors and the original editor lighting. This does not touch the game or its files.">
      <input type="checkbox" checked={value.previewEnabled} onChange={e=>edit('previewEnabled',e.target.checked)}/> Use environment preview
    </label>
    <div className="gs-env-grid">
      {([['skyColor','Sky/backdrop','Preview backdrop color; real Halo sky is a 3D model referenced from a .sky tag.'],
        ['ambientColor','Ambient tint','Approximation of Halo indoor/outdoor ambient radiosity tint.'],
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
      </fieldset>)}
      <button type="button" disabled={lights.length>=7}
        title="Add a directional sky light. Set intensity to zero to switch it off."
        onClick={()=>edit('additionalLights',[...lights,{color:[1,1,1],intensity:.5,azimuth:45,elevation:45}])}>Add sky light</button>
    </SkyLights>
    <label className="gs-env-switch" title={onBake?'Include atmospheric fog in the native bake. The viewport is an approximation.':'Show a distance-based fog approximation in the editor, not an actual Halo sky or fog tag edit.'}>
      <input type="checkbox" checked={value.fogEnabled} onChange={e=>edit('fogEnabled',e.target.checked)}/> Enable preview distance fog
    </label>
    {value.fogEnabled && <div className="gs-env-grid">
      <div className="forge-field"><span className="gs-env-field-label">Fog begins · world units</span><NumberField label="Fog begins (world units)" value={value.fogNear} min={0} max={19999} step={1} onCommit={n=>edit('fogNear',n)}/></div>
      <div className="forge-field"><span className="gs-env-field-label">Fog fully obscures · world units</span><NumberField label="Fog fully obscures (world units)" value={value.fogFar} min={1} max={20000} step={1} onCommit={n=>edit('fogFar',n)}/></div>
    </div>}
    {error && <Notice tone="warning">{error}</Notice>}
    <div className="analysis-actions">
      <button className="small-button" title="Restore the preview baseline. Does not change any game files." onClick={()=>{setError('');onChange(structuredClone(DEFAULT_ENVIRONMENT));}}>Reset preview</button>
      <button className="small-button" title="Export a JSON authoring intent with a warning that it is not a compiled .sky or .fog tag." onClick={()=>downloadLocalText('guilty-spark-environment-intent.json',
        JSON.stringify({schemaVersion:1,kind:'guilty-spark-environment-intent',status:'AUTHORING_ONLY_NOT_COMPILED',haloSkyTag:skyPath,environment:value},null,2)+'\n','application/json')}>Export preview settings</button>
    </div>
    {onBake&&<div className="gs-native-lighting-bake">
      <label>Bake quality <select aria-label="Native lighting bake quality" value={quality} disabled={baking} onChange={e=>setQuality(e.target.value as 'draft'|'final')}><option value="draft">Draft radiosity</option><option value="final">Final radiosity</option></select></label>
      <button disabled={baking||!!bakeDisabled||!skyPath} title={bakeDisabled||'Save a separate native sky, bake real lightmaps and rebuild a map copy.'} onClick={()=>{setBaking(true);setError('');void onBake(quality).catch(e=>setError(String(e))).finally(()=>setBaking(false));}}>{baking?'Starting native bake…':'Bake lighting & rebuild'}</button>
      <small>{bakeDisabled||'Uses the selected sky, sun, indoor/outdoor ambient light and atmospheric fog. The backdrop color is preview only. Original tags stay unchanged.'}</small>
    </div>}
    <Notice tone="info">{onBake?'Bake writes standard native sky settings and rebuilds lightmaps through the configured Halo toolchain. Verify the result in Halo; the editor preview is an approximation.':"Fog distances and illumination in Three.js will not reproduce Halo's sun/sky shader or baked BSP lightmap. Use matching H1 Guerilla/Sapien/Tool and a real in-engine test for final lighting."}</Notice>
  </div>;
}
