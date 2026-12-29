import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { downloadLocalBlob, downloadLocalText } from '../exportHelpers';
import { Download, RefreshCw, Plus, Trash2, Gamepad2, Server, ShieldCheck } from 'lucide-react';
import { call, native } from '../api';
import type { RuntimeInventory } from '../types';
import type { QuickForgeDocument } from '../forge';
import { previewMultiplayerScenarioRequirements } from '../multiplayerScenario';
import type { CreatorStudioDocument, GameTypeDesign, ServerRuntime } from '../creatorStudio';
import { exportHaloCeServerInit } from '../creatorStudio';
import { CE_MATCH_OPTIONS, eligibleMatchOptions, equipmentAdvice, optionEligible, type CeMatchOption } from '../ceMatchOptions';
import {
  HALO_CE_STOCK_VARIANTS, HALO_CE_BASE_FAMILIES, analyzeHaloCeSession, checkCeRotationFiles, renamedCeRotation,
  defaultGameTypeDesign, exportSessionHandoff, forerunnerGameType, saveGameTypeFile,
} from '../multiplayerSetup';
import { Notice, NumberField, Pill } from './ui';
import { packageHaloCeSession } from '../multiplayerPackage';
import CoopRotationEditor from './CoopRotationEditor';
import '../multiplayer.css';

const nameFor=(n:number)=>String(n+1).padStart(2,'0');
function freshId():string {return crypto.randomUUID();}
const defaultWeapons = { 'items.primary_weapon': 'assault_rifle', 'items.secondary_weapon': 'pistol' };
const weaponFields = CE_MATCH_OPTIONS.filter(option=>Object.hasOwn(defaultWeapons,option.key));
const optionGroups = new Map<string,CeMatchOption[]>();
for (const field of CE_MATCH_OPTIONS) {
  if (weaponFields.includes(field)) continue;
  const group = field.key.split('.')[0];
  if (!optionGroups.has(group)) optionGroups.set(group,[]);
  optionGroups.get(group)!.push(field);
}
function readable(value:string) {
  return value==='ctf'||value==='pc'?value.toUpperCase():value.charAt(0).toUpperCase()+value.slice(1).replaceAll('_',' ');
}
type SetRule = (key:string,value?:boolean|number|string)=>void;
function RuleChoice({field,game,setRule,required=false}:{
  field:CeMatchOption;game:GameTypeDesign;setRule:SetRule;required?:boolean;
}) {
  const value=game.matchOptions?.[field.key];
  return <label>{field.label}
    <select aria-label={field.label} value={String(value??'')} onChange={event=>{
      const next=event.target.value;
      setRule(field.key,next===''?undefined:field.kind==='boolean'?next==='true':next);
    }}>
      {(!required||value===undefined)&&<option value="" disabled={required}>{required?'Choose a weapon':'Use base rule'}</option>}
      {field.kind==='boolean'?<><option value="true">On</option><option value="false">Off</option></>:
        field.choices?.map(choice=><option key={choice} value={choice}>{readable(choice)}</option>)}
    </select>
    {field.help&&<small>{field.help}</small>}
  </label>;
}
function MatchOptions({game,setRule}:{game:GameTypeDesign;setRule:SetRule}) {
  const [open,setOpen]=useState(false);
  const {weaponSet,grenades}=equipmentAdvice(game);
  const itemAdvice=weaponSet||grenades;
  const count=Object.keys(game.matchOptions??{}).filter(key=>!Object.hasOwn(defaultWeapons,key)).length;
  return <details className="gs-match-options" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Match options <Pill>{count} {count===1?'override':'overrides'}</Pill>
      {!open&&itemAdvice&&<small> {itemAdvice}</small>}
    </summary>
    {open&&<>
      <p className="subtle">Uncheck a number or choose Use base rule to restore the mode’s setting. Changing the mode, teams or equipment removes incompatible rules.</p>
      {[...optionGroups].map(([group,fields])=>{
        const available=fields.filter(field=>optionEligible(game,field));
        if(!available.length)return null;
        return <fieldset key={group}>
          <legend>{readable(group)}</legend>
          <div className="studio-fields">
            {available.map(field=>{
              if(field.kind!=='integer')return <RuleChoice key={field.key} field={field} game={game} setRule={setRule}/>;
              const value=game.matchOptions?.[field.key];
              const enabled=typeof value==='number';
              const initial=field.key==='players.health'?100:field.min??0;
              return <div key={field.key} className="gs-match-number">
                <label className="checkbox-label">
                  <input type="checkbox" aria-label={'Override '+field.label} checked={enabled}
                    onChange={event=>setRule(field.key,event.target.checked?initial:undefined)}/>
                  {field.label}
                </label>
                {enabled&&<NumberField label={field.label} value={value} step={1} min={field.min} max={field.max}
                  validate={n=>Number.isInteger(n)?'':'Enter a whole number.'} onCommit={n=>setRule(field.key,n)}/>}
                <small>{field.min}–{field.max}{field.help&&' · '+field.help}</small>
              </div>;
            })}
          </div>
          {group==='items'&&itemAdvice&&<p className="subtle" role="status">{itemAdvice}</p>}
        </fieldset>;
      })}
    </>}
  </details>;
}
export default function MultiplayerWorkbench({studio,forge,onChange,notify,onError,onOpenRuntimes}:{
  studio:CreatorStudioDocument;
  forge:QuickForgeDocument|null|undefined;
  onChange:(next:CreatorStudioDocument,description:string)=>void;
  notify:(message:string,tone?:string)=>void;
  onError:(message:string)=>void;
  onOpenRuntimes:()=>void;
}){
  const server=studio.server;
  const [coop,setCoop]=useState(false);
  const [inventory,setInventory]=useState<RuntimeInventory|null>(null);
  const [scanning,setScanning]=useState(false);
  const [savingRules,setSavingRules]=useState(false);
  const [scanError,setScanError]=useState('');
  const [checking,setChecking]=useState(false);
  const revision=useRef(0);
  useLayoutEffect(()=>()=>{revision.current++;},[studio,coop]);
  const readiness=useMemo(()=>analyzeHaloCeSession(server,inventory),[server,inventory]);
  const preview=useMemo(()=>{
    if(!readiness.canExportReviewConfig)return null;
    try{return {text:exportHaloCeServerInit(studio)};}
    catch(error){return {error:String(error)};}
  },[studio,readiness]);
  const busy=scanning||checking;
  const canShare=Boolean(preview?.text);
  const sourceWarnings=previewMultiplayerScenarioRequirements(forge,server);
  const patch=(next:Partial<typeof server>,label:string)=>onChange({...studio,server:{...server,...next}},label);
  const updateGame=(id:string,fields:Partial<GameTypeDesign>)=>{
    const runtimeRules=['name','baseVariant','teamPlay','scoreLimit','timeLimitMinutes','respawnSeconds','friendlyFire','startingEquipment','specialRules','matchOptions'];
    const changed=runtimeRules.some(key=>key in fields);
    const rotation=fields.name!==undefined?renamedCeRotation(server,id,fields.name):server.rotation;
    patch({rotation,gameTypes:(server.gameTypes??[]).map(game=>{
      if(game.id!==id)return game;
      const next={...game,...fields};
      if(changed){
        next.nativeStatus='draft';
        next.nativeEvidence='';
        if(fields.teamPlay===false)next.friendlyFire=false;
        if(next.startingEquipment==='custom'&&(fields.startingEquipment==='custom'||fields.specialRules==='standard'))
          next.matchOptions={...defaultWeapons,...next.matchOptions};
        const options=eligibleMatchOptions(next);
        if(Object.keys(options).length)next.matchOptions=options;
        else delete next.matchOptions;
      }
      return next;
    })},'Edit custom game type design');
  };
  const scan=useCallback(async()=>{
    setScanning(true);setScanError('');setInventory(null);
    try {
      const result=await call<RuntimeInventory>('runtime_inventory',{runtimeId:'haloCustomEdition'});
      if(result.runtimeId!=='haloCustomEdition')throw new Error('Wrong runtime inventory returned');
      setInventory(result);
    }catch(error){setScanError(String(error));}finally{setScanning(false);}
  },[]);
  function addDesign(template:'standard'|'rockets'|'zombie'){
    const names=new Set((server.gameTypes??[]).map(game=>game.name.trim().toLowerCase()));
    const title=template==='rockets'?'Rockets':template==='zombie'?'Zombie Apocalypse':'Match';
    let number=1,name=template==='standard'?'Match 1':title;
    while(names.has(name.toLowerCase()))name=`${title} ${++number}`;
    const next=defaultGameTypeDesign(freshId(),name);
    if(template==='rockets')next.startingEquipment='rockets';
    if(template==='zombie'){
      next.specialRules='infectionConcept';
      next.notes='Design-only: AI infection/spawn replication is unsupported by stock CE gametype settings. Requires custom scripting and real network tests.';
    }
    patch({gameTypes:[...(server.gameTypes??[]),next]},'Add game type design');
  }
  async function saveRules(rules:Parameters<typeof saveGameTypeFile>[0]){
    setSavingRules(true);
    try {
      const result=await saveGameTypeFile(rules);
      if(result==='cancelled')return;
      onError('');
      if(result==='saved')notify(`Saved and checked ${rules.stem}.toml.`,'success');
      else notify(`Download requested. Check Downloads for ${rules.stem}.toml or copy the preview.`);
    } catch(error) {
      onError(`${String(error)} You can also copy the rules from the preview.`);
    } finally {
      setSavingRules(false);
    }
  }
  async function requestExport(kind:'config'|'bundle'|'plan'){
    if(busy)return;
    const start=revision.current;
    setScanError('');
    try {
      if(kind!=='plan'&&!canShare)throw new Error('Check the map rotation and game types before exporting.');
      let checked:RuntimeInventory|null=null;
      if(canShare&&inventory){
        setChecking(true);
        const mapNames=[...new Set(server.rotation.map(row=>row.map.toLowerCase()))];
        try{
          checked=await call<RuntimeInventory>('runtime_inventory',{runtimeId:'haloCustomEdition',mapNames});
          if(revision.current!==start){
            setScanError('The plan changed during the map check. Review it and export again.');
            return;
          }
          checkCeRotationFiles(server,inventory,checked);
        }catch(error){
          if(revision.current===start){
            setInventory(null);
            setScanError(String(error));
          }
          return;
        }
      }
      if(kind==='plan'){
        downloadLocalText('guilty-spark-multiplayer-handoff.json',exportSessionHandoff(studio,checked),'application/json');
      }else if(checked&&preview?.text){
        if(kind==='bundle'){
          const bytes=packageHaloCeSession(studio,checked);
          downloadLocalBlob('guilty-spark-ce-private-session-REVIEW.zip',new Blob([new Uint8Array(bytes)],{type:'application/zip'}));
        }else downloadLocalText('guilty-spark-ce-init-REVIEW.txt',preview.text);
      }else throw new Error('Scan installed CE maps before exporting.');
      onError('');
      notify('Download requested. Check Downloads for the '+(kind==='bundle'?'session ZIP.':kind==='config'?'CE configuration.':'session plan.'),'success');
    }catch(error){onError(String(error));}
    finally{setChecking(false);}
  }
  return <div className="gs-multiplayer-workbench">
    <div className="button-row" role="group" aria-label="Session type">
      <button aria-pressed={!coop} onClick={()=>setCoop(false)}>Multiplayer</button>
      <button aria-pressed={coop} onClick={()=>setCoop(true)}>Co-op campaign{server.coopRotation?.length?' · '+server.coopRotation.length:''}</button>
    </div>
    {coop?<CoopRotationEditor rows={server.coopRotation??[]} setup={onOpenRuntimes}
      change={(list,label)=>patch({coopRotation:list.length?list:undefined},label)}/>:<>
    <section className="analysis-card">
      <div className="section-heading"><h2><Server size={18}/> Multiplayer Session Setup</h2><Pill>{server.runtime==='haloCustomEdition'?'Halo CE configuration supported':'Design-only target'}</Pill></div>
      <p>Scan your maps, choose a game type for each match and review the server file. Spark leaves your server and network settings alone.</p>
      <div className="studio-fields">
        <label title="The engine determines map compatibility, dedicated-server commands, and multiplayer AI behavior.">Target runtime
          <select disabled={busy} aria-label="Multiplayer target runtime" value={server.runtime} onChange={e=>{setInventory(null);patch({runtime:e.target.value as ServerRuntime},'Change server runtime');}}>
            <option value="haloCustomEdition">Halo Custom Edition (stock dedicated server)</option>
            <option value="haloPC">Halo PC (design only)</option>
            <option value="haloDemo">Halo Demo (design only)</option>
            <option value="mcc">MCC H1A (custom game lobby; no CE init exporter)</option>
            <option value="openCE">OpenCE (unverified server contract)</option>
            <option value="chupathingyCE">ChupathingyCE (unverified server contract)</option>
          </select>
        </label>
        <label title="Only printable names are accepted. No remote admin or RCON details are saved.">Server name
          <input maxLength={63} value={server.name} onChange={e=>patch({name:e.target.value},'Rename server plan')} />
        </label>
        <label title="Halo CE's traditional server player limit is 16.">Maximum players
          <NumberField value={server.maxPlayers} onCommit={n=>patch({maxPlayers:Math.round(n)},'Change player cap')} label="Player limit" min={1} max={16} step={1}/>
        </label>
      </div>
      <label className="checkbox-label" title="Local and invite-only play is the safe default. Changing this does not update firewall or router rules.">
        <input type="checkbox" checked={server.publicListing} onChange={e=>patch({publicListing:e.target.checked},'Change public listing intent')}/>
        Request public listing in the exported configuration (off by default)
      </label>
      <div className="analysis-actions">
        <button type="button" disabled={busy||!native||server.runtime!=='haloCustomEdition'} onClick={()=>void scan()} title="Read your registered Halo CE map inventory; verify source cache metadata and SHA-256. No files are changed.">
          <RefreshCw size={15}/> {scanning?'Scanning...':'Scan installed CE maps'}
        </button>
        <button type="button" onClick={onOpenRuntimes} title="Register a verified Halo CE installation or view supported tool adapters.">Choose installed runtime</button>
        <Pill tone={inventory?'green':'muted'}>{inventory?`${readiness.verifiedMaps.length} verified multiplayer maps`:'No verified map inventory'}</Pill>
      </div>
      {!native&&<Notice tone="info">Open the desktop app to scan your installed maps.</Notice>}
      {inventory?.diagnostics?.map((entry,i)=><p className="subtle" key={i}>{entry}</p>)}
      {server.runtime!=='haloCustomEdition'&&<Notice>Other engines require their own session APIs and map formats. This workbench will not export a classic Halo CE init.txt for a mismatched runtime.</Notice>}
    </section>
    <section className="analysis-card">
      <div className="section-heading"><h2><Gamepad2 size={18}/> Map rotation</h2><button disabled={server.rotation.length>=128} onClick={()=>patch({rotation:[...server.rotation,{id:freshId(),map:readiness.verifiedMaps[0]?.map??'bloodgulch',gameVariant:'slayer'}]},'Add match')} title="Add a map and game-type pairing to the planned server rotation"><Plus size={15}/> Add match</button></div>
      <p>Choose a scanned map or type its name without .map. Players need the same maps.</p>
      <datalist id="gs-ce-map-names">{readiness.verifiedMaps.map(m=><option key={m.map} value={m.map}/>)}</datalist>
      <datalist id="gs-ce-variant-names">{HALO_CE_STOCK_VARIANTS.map(v=><option key={v} value={v}/>)}{(server.gameTypes??[]).map(t=><option key={t.id} value={t.name}/>)}</datalist>
      {server.rotation.length===0&&<p className="subtle">Add your first map to create a private session rotation.</p>}
      {server.rotation.map((entry,i)=><div className="gs-match-row" key={entry.id}>
        <strong>#{nameFor(i)}</strong>
        <label title="Only a valid, hashed multiplayer .map from the selected installed CE runtime can pass preflight.">Map
          <input list="gs-ce-map-names" maxLength={64} value={entry.map} spellCheck={false}
            onChange={e=>patch({rotation:server.rotation.map(r=>r.id===entry.id?{...r,map:e.target.value}:r)},'Select map')}/>
        </label>
        <label title="Pick an official stock gametype or a native Halo-created variant declared in Game Type Workshop.">Game type
          <input list="gs-ce-variant-names" maxLength={64} spellCheck={false} value={entry.gameVariant}
            onChange={e=>patch({rotation:server.rotation.map(r=>r.id===entry.id?{...r,gameVariant:e.target.value}:r)},'Choose game type')}/>
        </label>
        <button aria-label={`Remove map rotation ${i+1}`} title="Remove this rotation entry without altering any installed maps" onClick={()=>patch({rotation:server.rotation.filter(r=>r.id!==entry.id)},'Remove map from rotation')}><Trash2 size={15}/></button>
      </div>)}
    </section>
    <section className="analysis-card">
      <div className="section-heading"><h2>Custom Game Type Workshop</h2><Pill>CE savegames unchanged</Pill></div>
      <p>Save this project, then choose your game type beside Play on a Custom Edition multiplayer map. Spark prepares the private match in Forerunner. For stock Halo CE, save the matching game type in Halo's editor before declaring its local source below.</p>
      <div className="analysis-actions">
        <button onClick={()=>addDesign('standard')} disabled={(server.gameTypes??[]).length>=64} title="Start a custom variant design based on Slayer"><Plus size={15}/> New game type</button>
        <button onClick={()=>addDesign('rockets')} disabled={(server.gameTypes??[]).length>=64} title="Start a Slayer match design with rocket launchers">Rockets template</button>
        <button onClick={()=>addDesign('zombie')} disabled={(server.gameTypes??[]).length>=64} title="Document the Zombie Apocalypse idea without falsely enabling multiplayer AI">Zombie design concept</button>
      </div>
      {(server.gameTypes??[]).map(t=>{
        const rules=forerunnerGameType(t,server.runtime);
        const advice=equipmentAdvice(t);
        const setRule:SetRule=(key,value)=>{
          // Fill both slots together when choosing a weapon on a legacy custom draft.
          const options:NonNullable<GameTypeDesign['matchOptions']>={
            ...(t.startingEquipment==='custom'?defaultWeapons:{}),...t.matchOptions
          };
          if(value===undefined)delete options[key];
          else options[key]=value;
          updateGame(t.id,{matchOptions:options});
        };
        return <details className="gs-gametype" key={t.id}>
        <summary><strong>{t.name}</strong> <Pill>{readable(t.baseVariant)}</Pill>
          {'error' in rules?<Pill tone="amber">Design only</Pill>:<Pill tone="green">Forerunner rules</Pill>}
          {t.nativeStatus==='userConfirmedInGame'&&<Pill>Stock CE save reported</Pill>}
        </summary>
        <div className="studio-fields">
          <label title="Exactly match the custom game type name stored in your Halo CE savegame folders.">Name<input maxLength={64} value={t.name} onChange={e=>updateGame(t.id,{name:e.target.value})}/></label>
          <label title="The Halo mode family determines the relevant native game-type options.">Base mode<select value={t.baseVariant} onChange={e=>updateGame(t.id,{baseVariant:e.target.value as GameTypeDesign['baseVariant']})}>
            {HALO_CE_BASE_FAMILIES.map(f=><option key={f} value={f}>{f}</option>)}</select></label>
          <label>Score goal <NumberField label="Score goal" value={t.scoreLimit} min={0} max={1000} step={1} onCommit={n=>updateGame(t.id,{scoreLimit:Math.round(n)})}/></label>
          <label>Time limit (min) <NumberField label="Game time limit" value={t.timeLimitMinutes} min={0} max={180} step={1} onCommit={n=>updateGame(t.id,{timeLimitMinutes:Math.round(n)})}/></label>
          <label>Respawn delay (sec) <NumberField label="Respawn delay" value={t.respawnSeconds} min={0} max={120} step={1} onCommit={n=>updateGame(t.id,{respawnSeconds:Math.round(n)})}/></label>
          <label title="Use the map loadout, a single weapon or a custom pair of starting weapons.">Equipment intent<select aria-label="Equipment intent" value={t.startingEquipment} onChange={e=>updateGame(t.id,{startingEquipment:e.target.value as GameTypeDesign['startingEquipment']})}>
            <option value="mapDefault">Map default</option><option value="rockets">Rockets</option><option value="snipers">Snipers</option><option value="custom">Custom weapons</option>
          </select></label>
          {t.specialRules==='standard'&&t.startingEquipment==='custom'&&weaponFields.map(field=>
            <RuleChoice key={field.key} field={field} game={t} setRule={setRule} required/>)}
          <label title="Special rules beyond stock Halo CE cannot be activated through init.txt.">Special rules<select value={t.specialRules} onChange={e=>updateGame(t.id,{specialRules:e.target.value as GameTypeDesign['specialRules'],nativeStatus:'draft',nativeEvidence:''})}>
            <option value="standard">Stock-mode rules only</option><option value="infectionConcept">Infection design (not implemented)</option><option value="firefightConcept">Firefight/AI design (not implemented)</option>
          </select></label>
          <label title="For stock Halo CE only. Enter evidence below before confirming the save.">Native save status<select value={t.nativeStatus} onChange={e=>updateGame(t.id,{nativeStatus:e.target.value as GameTypeDesign['nativeStatus']})}>
            <option value="draft">No stock CE save reported</option><option value="userConfirmedInGame" disabled={!t.nativeEvidence.trim()}>I saved this named variant in Halo CE</option>
          </select></label>
        </div>
        <div className="gs-rule-switches">
          <label className="checkbox-label" title="Design intent: enable team-versus-team play in the actual variant editor"><input type="checkbox" checked={t.teamPlay} onChange={e=>updateGame(t.id,{teamPlay:e.target.checked})}/> Teams</label>
          <label className="checkbox-label" title="Allow damage between teammates"><input type="checkbox" disabled={!t.teamPlay&&!t.friendlyFire} checked={t.friendlyFire} onChange={e=>updateGame(t.id,{friendlyFire:e.target.checked})}/> Friendly fire</label>
        </div>
        {t.specialRules==='standard'&&t.startingEquipment==='custom'&&weaponFields.some(field=>t.matchOptions?.[field.key]===undefined)&&
          <p className="subtle">This design has no saved weapon pair. Choose a weapon or change a match option to fill empty slots with an assault rifle and pistol.</p>}
        {advice.loadout&&<p className="subtle" role="status">{advice.loadout}</p>}
        {t.specialRules==='standard'&&<MatchOptions game={t} setRule={setRule}/>}
        <label title="Describe the source of the native variant, not a password or user directory path.">Where you saved it in Halo CE (enter this before confirming)
          <input value={t.nativeEvidence} maxLength={180} placeholder="Example: Created under Halo CE → Multiplayer → Edit Game Types" onChange={e=>updateGame(t.id,{nativeEvidence:e.target.value,...(!e.target.value.trim()?{nativeStatus:'draft' as const}:{})})}/>
        </label>
        <label title="Record rules that can't yet be represented as stock Halo game-type data.">Rule design notes
          <textarea maxLength={1000} rows={2} value={t.notes} onChange={e=>updateGame(t.id,{notes:e.target.value})}/>
        </label>
        {'error' in rules?<Notice>Forerunner play and export unavailable. {rules.error}</Notice>:<>
          <p>Choose <strong>{t.name}</strong> beside Play. Your Forerunner build must support saved CE game types.</p>
          <details><summary>Optional export for a separate host</summary>
          <p>Save <code>{rules.stem}.toml</code> in the <code>gametypes</code> folder inside the host’s private save folder. Keep the filename unchanged. Only the host needs the file.</p>
          <button type="button" disabled={savingRules} onClick={()=>void saveRules(rules)}><Download size={15}/> Save Forerunner rules (.toml)</button>
          <details><summary>Copy rules or set up a Blood Gulch match</summary>
            <p>If the download is unavailable, copy this text into a new UTF-8 file named <code>{rules.stem}.toml</code>.</p>
            <textarea aria-label="Forerunner rules preview" readOnly rows={9} value={rules.text} onFocus={e=>e.currentTarget.select()}/>
            <p>Check for <code>custom_mode.gametype_file</code> in the Forerunner authoring catalog. Set <code>HALO_SAVE_ROOT</code> to your private save folder. Before launching Forerunner, choose one of these environment settings. Restart the match after edits.</p>
            <p>Local match <code>HALO_NETWORK_TEST=local:bloodgulch:file:{rules.stem}</code></p>
            <p>System Link host <code>HALO_NETWORK_TEST=host:bloodgulch:file:{rules.stem}</code>. Guests join normally.</p>
          </details>
          </details>
        </>}
        <div className="analysis-actions">
          <button title="Add this variant to the map rotation; native readiness is still separately required" onClick={()=>patch({rotation:[...server.rotation,{id:freshId(),map:readiness.verifiedMaps[0]?.map??'bloodgulch',gameVariant:t.name}]},'Add custom variant to rotation')} disabled={server.rotation.length>=128}>Add to rotation</button>
          <button title="Remove this design, not the native game type in Halo" onClick={()=>patch({gameTypes:(server.gameTypes??[]).filter(g=>g.id!==t.id)},'Remove custom game type')}><Trash2 size={14}/> Remove design</button>
        </div>
      </details>})}
      {!(server.gameTypes??[]).length&&<p className="subtle">No custom game type designs yet. Stock Slayer, CTF, Oddball, King, Race and other built-in types can be used directly in rotation.</p>}
      <Notice tone="info"><strong>Network AI boundary:</strong> Halo CE's stock multiplayer protocol does not synchronize AI behavior. A Zombie Apocalypse concept will remain blocked for network play until an engine-specific synchronization implementation passes real multi-client testing.</Notice>
    </section>
    <section className="analysis-card">
      <div className="section-heading"><h2><ShieldCheck size={18}/> Review &amp; export</h2>
        <Pill tone={canShare&&!busy?'green':'amber'}>{checking?'Checking selected maps…':scanning?'Scanning…':canShare?'Ready for review':'Needs attention'}</Pill>
      </div>
      {scanError&&<Notice>{scanError}</Notice>}
      {preview?.error&&<Notice>{preview.error}</Notice>}
      {readiness.findings.map((item,i)=><div className="gs-session-finding" key={i}>
        <Pill tone={item.severity==='blocker'?'amber':'muted'}>{item.severity==='blocker'?'Fix':'Check'}</Pill>
        <span>{item.message}</span>
      </div>)}
      {preview?.text&&<details className="gs-gametype"><summary>Preview init.txt · {server.rotation.length} {server.rotation.length===1?'match':'matches'}</summary>
        <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{preview.text}</pre>
      </details>}
      {!!forge&&<details className="gs-gametype"><summary>Editable source scenario checklist ({sourceWarnings.length} advisories)</summary>
        <p className="subtle">These warnings concern the currently open QuickForge source, NOT the installed maps in the rotation. Resolve spawns and objectives in QuickForge and validate actual compiled map flags in Sapien.</p>
        {sourceWarnings.map((w,i)=><p key={i}><strong>{w.code}:</strong> {w.message}</p>)}
        {!sourceWarnings.length&&<p>No obvious spawn/objective issues in the authored source. Compiled engine checks are still required.</p>}
      </details>}
      <div className="analysis-actions">
        <button type="button" disabled={busy} onClick={()=>void requestExport('plan')} title="Download a portable JSON handoff with design data, map hashes and explicit unresolved checks"><Download size={15}/> Export session plan JSON</button>
        <button type="button" disabled={busy||!canShare} onClick={()=>void requestExport('bundle')}
          title="Download a safe review ZIP: manifest, init.txt, and manual setup checklist, no copyrighted maps or credentials"><Download size={15}/> Export private session ZIP</button>
        <button type="button" className="primary" disabled={busy||!canShare} onClick={()=>void requestExport('config')}
          title="Export a validated review-only init.txt; you must set up and run the Halo CE server yourself"><Download size={15}/> Export CE init.txt for review</button>
      </div>
      <small className="studio-hint">{canShare?'Spark rechecks the selected maps before download. The ZIP includes the plan, server file and setup instructions.':'You can save a draft plan while you resolve the checks above.'}</small>
    </section>
    </>}
  </div>;
}
