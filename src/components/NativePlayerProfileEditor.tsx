import { useId } from 'react';
import type { NativePlayerProfile } from '../firefight';
import { NumberField } from './ui';

import {defaultNativePlayerProfile} from '../firefight';
import type {QuickForgeDocument} from '../forge';

export function CampaignLoadout({doc,commit,weaponPaths=[],expanded=false,disabled=false}:{
  doc:QuickForgeDocument;
  commit:(next:QuickForgeDocument,description:string)=>void;
  weaponPaths?:readonly string[];
  expanded?:boolean;
  disabled?:boolean;
}){
  if(doc.native||doc.gameMode!=='campaign')return null;
  const manual=doc.logic?.manualSource!=null;
  const profile=doc.startingProfile;
  const weapons=[...weaponPaths,...doc.placements.filter(p=>p.tagClass==='weap').map(p=>p.tagPath),
    defaultNativePlayerProfile().primaryWeapon,profile?.primaryWeapon,profile?.secondaryWeapon]
    .filter((path):path is string=>!!path);
  return <details className="forge-details" open={expanded}>
    <summary>Campaign starting loadout · {profile?[profile.primaryWeapon,profile.secondaryWeapon].filter(Boolean).map(path=>path!.split(/[\\/]/).pop()).join(' + '):'Off'}</summary>
    <label><input type="checkbox" checked={!!profile} aria-label="Use campaign starting loadout"
      disabled={disabled||(!profile&&manual)}
      onChange={event=>commit({...doc,startingProfile:event.target.checked?defaultNativePlayerProfile():undefined},
        'Change campaign starting loadout')}/>Use campaign starting loadout</label>
    {manual&&<p className="forge-hint">A handwritten script controls startup. Keep a copy and switch to generated logic before editing the loadout.</p>}
    {profile&&<>
      <p className="forge-hint">Choose an imported or placed weapon, or enter its editing kit path. Save and rebuild to apply changes.</p>
      <NativePlayerProfileEditor value={profile} weaponPaths={weapons} disabled={disabled||manual}
        onChange={patch=>commit({...doc,startingProfile:{...profile,...patch}},'Edit campaign starting loadout')}/>
      <button type="button" disabled={disabled||manual}
        onClick={()=>commit({...doc,startingProfile:defaultNativePlayerProfile()},'Reset campaign starting loadout')}>Reset pistol loadout</button>
    </>}
  </details>;
}

/** Shared authoring fields; native validation and output stay in spark-core. */
export default function NativePlayerProfileEditor({ value, onChange, weaponPaths = [], disabled = false }: {
  value: NativePlayerProfile;
  onChange: (patch: Partial<NativePlayerProfile>) => void;
  weaponPaths?: readonly string[];
  disabled?: boolean;
}) {
  const choices = useId();
  return <fieldset className="forge-rule-grid forge-player-profile" aria-label="Native player starting loadout" disabled={disabled}>
    <datalist id={choices}>{[...new Set(weaponPaths)].map(path => <option key={path} value={path}/>)}</datalist>
    <label>Primary weapon tag<input aria-label="Primary weapon tag" list={choices} key={'primary:'+value.primaryWeapon}
      defaultValue={value.primaryWeapon} maxLength={240}
      onBlur={event => { if (event.target.value !== value.primaryWeapon) onChange({primaryWeapon:event.target.value}); }}/></label>
    <label>Secondary weapon tag (optional)<input aria-label="Secondary weapon tag" list={choices}
      key={'secondary:'+value.secondaryWeapon} defaultValue={value.secondaryWeapon ?? ''} maxLength={240}
      onBlur={event => {
        const weapon = event.target.value || null;
        if (weapon !== value.secondaryWeapon) onChange(weapon ? {secondaryWeapon:weapon} :
          {secondaryWeapon:null,secondaryLoaded:0,secondaryReserved:0});
      }}/></label>
    {([
      ['primaryLoaded','Primary rounds loaded',0,32767,1],
      ['primaryReserved','Primary rounds reserved',0,32767,1],
      ['secondaryLoaded','Secondary rounds loaded',0,32767,1],
      ['secondaryReserved','Secondary rounds reserved',0,32767,1],
      ['health','Starting health',.01,1,.05], ['shields','Starting shields',0,3,.1],
      ['fragmentationGrenades','Fragmentation grenades',0,4,1], ['plasmaGrenades','Plasma grenades',0,4,1],
    ] as const).map(([key,label,min,max,step]) => <label key={key}>{label}<NumberField label={label}
      disabled={key.startsWith('secondary')&&!value.secondaryWeapon} value={value[key]} min={min} max={max} step={step} onCommit={number => onChange({[key]:number})}/></label>)}
  </fieldset>;
}
