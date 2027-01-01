import {useEffect, useMemo, useRef, useState} from 'react';
import type {LibraryEntry, MapInspection, Project} from '../types';
import {forgeModes, forgeNodes, type ForgeMode} from '../forge';
import {conquestReview,CLASSIC_GAME_MODES,validSpawnForMode} from '../haloGametypeScenario';
import {isLogicTarget,setConquest} from '../nativeLogic';
import {useMapState, writeMapSession} from '../mapSession';
import Firefight from './Firefight';
import { isSoloSurvivalMode } from '../firefight';
import LogicEvents from './LogicEvents';
import AtlasExtraction, {ExtractionSupply,PassengerFares} from './AtlasExtraction';
import type { NativeScenarioTool } from './NativeTagOperations';

export default function GameModeAuthoring({
  project, inspection, entries, edit, onSave, readOnly, onBuild, onLevelEditor, onObjectives, onScenario, onTransport, onSelectObject,
}: {
  project: Project;
  inspection: MapInspection | null;
  entries: LibraryEntry[];
  edit: (project:Project, description:string)=>boolean|void;
  onSave?:()=>Promise<void>;
  readOnly:boolean;
  onBuild:()=>void;
  onLevelEditor?:()=>void;
  onObjectives:()=>void;
  onScenario:()=>void;
  onTransport?:()=>void;
  onSelectObject?:(id:string)=>void;
}) {
  const latestProject=useRef(project);
  latestProject.current=project;
  const viewActive=useRef(false);
  useEffect(()=>{viewActive.current=true;return()=>{viewActive.current=false;};},[]);
  const doc=project.quickForge;
  const [section,setSection]=useMapState<'rules'|'events'|'extraction'|'regional'>(project.id,'creator.modeSection','rules');
  const [regionId,setRegionId]=useState('');
  const [logicId,setLogicId]=useState('');
  const layout=project.megaworldLayout;
  const region=layout?.regions.find(row=>row.regionId===regionId)??layout?.regions[0];
  const targets=useMemo(()=>doc?forgeNodes(doc).filter(isLogicTarget):[],[doc]);
  const target=targets.find(node=>node.value.id===logicId)??null;
  const fresh=!!doc&&!doc.native;
  const recovery=!!project.source&&(!doc||!!doc.native);
  const compiledLoot=recovery&&!doc&&!!inspection&&inspection.sha256===project.source?.sha256&&inspection.header.scenarioType===1&&[609,13].includes(inspection.header.version);
  const editableEncounters=!!doc||project.builds.some(build=>build.status==='validated'&&['mcc-cea','gbx-custom'].includes(build.target));
  const compatibleSupply=compiledLoot&&inspection.header.version===13&&!inspection.header.extended;
  const soloSource=recovery&&!!inspection&&inspection.sha256===project.source?.sha256&&
    inspection.header.scenarioType===0&&inspection.header.version===609&&!inspection.header.extended;
  const conquest=useMemo(()=>doc&&!doc.native?conquestReview(doc):null,[doc]);
  const spawnMode=CLASSIC_GAME_MODES.find(mode=>mode===(doc?.gameMode==='teamSlayer'?'slayer':doc?.gameMode));
  const eligible=doc&&spawnMode?doc.spawns.filter(s=>validSpawnForMode(s,spawnMode)):[];
  const expandable=doc&&spawnMode?doc.spawns.filter(s=>!s.locked&&s.gameModes.length<4&&!validSpawnForMode(s,spawnMode)):[];
  // Forerunner game_engine_force_team_spawns switches to CTF start filters
  // for both teams only when the host enables forced team spawning.
  const teamStarts=conquest?.enabled&&spawnMode==='king'?doc?.spawns.filter(s=>validSpawnForMode(s,'ctf'))??[]:[];
  const canShare=eligible.filter(s=>!s.locked&&s.gameModes.length<4&&!teamStarts.includes(s));
  const [modeError,setModeError]=useState('');
  const survival=isSoloSurvivalMode(doc?.gameMode);
  const waves=project.firefight?.waves.length??0;
  const objectives=project.studio?.missions.length??0;
  function openEncounters() {
    if(editableEncounters&&onLevelEditor)inViewport('encounters');
    else onScenario();
  }
  function openNativeTool(tool:NativeScenarioTool) {
    writeMapSession(project.id,'scenario.tool',tool);
    onScenario();
  }
  function inViewport(view:'firefight'|'extraction'|'encounters'|'construction'|'hills') {
    if(!onLevelEditor)return;
    writeMapSession(project.id,'level.target','source');
    writeMapSession(project.id,'level.creating',false);
    if(fresh) {
      writeMapSession(project.id,'forge.inspector',view==='hills'?'palette':view==='firefight'?'firefight':'encounters');
    }
    writeMapSession(project.id,'creator.modeViewport',view);
    onLevelEditor();
  }

  const activeSection=section==='regional'&&!compiledLoot?'rules':section;
  return <section className="analysis-card" aria-label="Game mode authoring">
    <div className="studio-heading">
      <div><h2>Game modes</h2><p>{project.title}</p></div>
      <div className="analysis-actions">
        {onSave&&<button type="button" onClick={()=>void onSave().catch(()=>{})}>Save mode</button>}
        <button type="button" onClick={onBuild}>Build &amp; playtest</button>
      </div>
    </div>
    {fresh&&<label>Map mode <select aria-label="Map mode" value={doc.gameMode}
      disabled={readOnly} onChange={event=>edit({...project,quickForge:{...doc,gameMode:event.target.value as ForgeMode}},'Change map game mode')}>
      {Object.entries(forgeModes).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select></label>}
    {fresh&&spawnMode&&doc.spawns.length>0&&eligible.length<doc.spawns.length&&
      <div className="analysis-actions">
        <span role="status">{eligible.length} of {doc.spawns.length} starts allow {forgeModes[doc.gameMode]}.</span>
        {expandable.length>0&&<button type="button" disabled={readOnly} title="Keep existing multiplayer modes, positions and teams. Skip locked starts and full filters."
          onClick={()=>edit({...project,quickForge:{...doc,spawns:doc.spawns.map(s=>expandable.includes(s)
            ?{...s,gameModes:[...s.gameModes,spawnMode]}:s)}},'Allow current mode at player starts')}>
          Allow this mode at {expandable.length} starts</button>}
        {eligible.length+expandable.length<doc.spawns.length&&<small>For locked or full starts, select a player start in Level Editor and review its mode filters.</small>}
      </div>}
    {fresh&&spawnMode&&eligible.length>1&&(conquest?.enabled||doc.gameMode==='teamSlayer'||doc.gameMode==='ctf')&&
      ![0,1].every(team=>eligible.some(s=>s.team===team))&&
      <div className="analysis-actions">
        <span>Both teams need player starts. Team changes apply to every mode using these starts.</span>
        {!eligible.some(s=>s.locked)&&<button type="button" disabled={readOnly} onClick={()=>{
          let index=0;
          edit({...project,quickForge:{...doc,spawns:doc.spawns.map(s=>eligible.includes(s)?{...s,team:index++%2}:s)}},'Alternate red and blue player starts');
        }}>Alternate red and blue starts</button>}
      </div>}
    <div className="studio-tabs" role="tablist" aria-label="Game mode tools">
      <button type="button" role="tab" aria-selected={activeSection==='rules'} onClick={()=>setSection('rules')}>Rules</button>
      <button type="button" role="tab" aria-selected={section==='events'} onClick={()=>setSection('events')}>Logic / Events</button>
      <button type="button" role="tab" aria-selected={section==='extraction'} onClick={()=>setSection('extraction')}>Extraction</button>
      {compiledLoot&&<button type="button" role="tab" aria-selected={section==='regional'} onClick={()=>setSection('regional')}>Regional warfare</button>}
    </div>
    {activeSection==='rules'&&<>
      <div className="analysis-actions">
        <button type="button" onClick={onObjectives}>Objectives{objectives? ` · ${objectives}`:''}</button>
        <button type="button" onClick={()=>survival&&onLevelEditor?inViewport('firefight'):openEncounters()}>
          {survival?'Place AI spawn zones':'Open AI encounters'}
        </button>
      </div>
      {doc&&conquest&&(doc.gameMode==='king'||conquest.enabled)&&<section aria-label="Forerunner Conquest">
        <strong>Forerunner Conquest</strong>
        <p>Use team King of the Hill on matching Forerunner builds. Capture each hill to drain the other team's tickets.</p>
        <div className="analysis-actions">
          {onLevelEditor&&<button type="button" onClick={()=>inViewport('hills')}>Place hills in Level Editor</button>}
          <span>{conquest.count} hills</span>
          <button type="button" disabled={readOnly||(!conquest.enabled&&!!conquest.problem)} onClick={()=>{
            setModeError('');
            try{
              edit({...project,quickForge:setConquest(doc,!conquest.enabled)},conquest.enabled?'Remove Conquest marker':'Enable Conquest');
            }catch(error){setModeError(error instanceof Error?error.message:String(error));}
          }}>{conquest.enabled?'Remove Conquest marker':'Enable Conquest'}</button>
        </div>
        {conquest.enabled&&spawnMode==='king'&&<div className="analysis-actions">
          <span>Team starts · Red {teamStarts.filter(s=>s.team===0).length} · Blue {teamStarts.filter(s=>s.team===1).length}</span>
          <small>For fixed sides, enable Force Team Spawns on the host. Forerunner then uses CTF starts if both teams have one. Otherwise either team can start on either side.</small>
          {canShare.length>0&&<button type="button" disabled={readOnly} onClick={()=>edit({...project,quickForge:{
            ...doc,spawns:doc.spawns.map(s=>canShare.includes(s)?{...s,gameModes:[...s.gameModes,'ctf']}:s)
          }},'Allow CTF at King starts for forced team spawning')}>Allow CTF at {canShare.length} King starts</button>}
          {eligible.some(s=>!teamStarts.includes(s)&&!canShare.includes(s))&&<small>Locked or full starts skipped. Select each start in Level Editor to review its mode filters.</small>}
        </div>}
        {conquest.enabled&&!conquest.problem&&<p>In Logic / Events, add a sequence and choose Conquest signal. Use ownership for completed captures. Progress resets after each phase. Use the Lock or unlock hill step to gate the next hill. Choose Award a Conquest point to reward a team for an objective. Host Team King in Forerunner.</p>}
        {conquest.problem&&<p>{conquest.problem}</p>}
        {modeError&&<p role="alert">{modeError}</p>}
      </section>}
      {(survival||project.firefight)&&<div>
        {waves>0&&<dl className="studio-fields">
          <div><dt>Native victory</dt><dd>Clear every wave and survive</dd></div>
          <div><dt>Native defeat</dt><dd>Lose the player or let a wave time out</dd></div>
          <div><dt>Reward</dt><dd>Team score for each cleared wave</dd></div>
        </dl>}
        {readOnly?<p>Use the editing window to change rules.</p>:<Firefight key={project.id} project={project}
          entries={entries} edit={edit} onSave={onSave} compact onSelectZone={fresh&&survival&&onLevelEditor?id=>{
            writeMapSession(project.id,'forge.zone',id);
            writeMapSession(project.id,'forge.selection',[]);
            inViewport('firefight');
          }:undefined}/>}
      </div>}
      {!project.firefight&&!survival&&doc?.gameMode!=='king'&&<p>
        {fresh?'Choose Firefight or Zombie Apocalypse to design waves, spawn zones, starting gear and score. Campaign objectives use the mission director.':
          'Open an editable Firefight or Zombie Apocalypse level to author a standalone round. Use the mission director for objectives or Extraction for regional pools.'}
      </p>}
    </>}
    {section==='events'&&<>
      <div className="analysis-actions">
        <button type="button" onClick={onObjectives}>Edit objectives</button>
        <button type="button" onClick={openEncounters}>Open AI encounters</button>
        {recovery&&<>
          <button type="button" onClick={()=>openNativeTool('areas')}>Trigger areas</button>
          <button type="button" onClick={()=>openNativeTool('devices')}>Controls &amp; machines</button>
        </>}
      </div>
      {fresh&&!readOnly?<div>
        {targets.length>0&&<label>Trigger or object <select aria-label="Trigger or object"
          value={target?.value.id??''} onChange={event=>setLogicId(event.target.value)}>
          <option value="">Map events</option>
          {targets.map(node=><option key={node.value.id} value={node.value.id}>{node.value.name}</option>)}
        </select></label>}
        {target&&onSelectObject&&<button type="button" onClick={()=>onSelectObject(target.value.id)}>
          Edit {target.type==='trigger'?'area':'object'} in Level Editor
        </button>}
        <LogicEvents campaignEdit={{project,edit}} missions={project.studio?.missions} projectId={project.id} waves={project.firefight?.waves} document={doc} node={target} initiallyOpen
          missionGatedExtraction={project.studio?.missions.some(beat=>beat.trigger==='forerunnerExtractionSettled')}
          commit={(next,description)=>edit({...project,quickForge:next},description)} onSelect={id=>{
            const pickup=doc.placements.find(item=>item.id===id&&(item.tagClass==='weap'||item.tagClass==='eqip'));
            if(pickup&&onSelectObject)onSelectObject(id);
            else setLogicId(id);
          }}/>
      </div>:<p>{readOnly?'Use the editing window to edit connections.':'Use the recovered scenario controls to edit native triggers and devices.'}</p>}
    </>}
    {activeSection==='regional'&&<div className="analysis-actions" aria-label="Regional authoring tools">
      {onLevelEditor&&<button type="button" onClick={()=>inViewport('construction')}>Terrain &amp; connections</button>}
      <button type="button" onClick={()=>openNativeTool('areas')}>Territory trigger areas</button>
      <button type="button" onClick={()=>openNativeTool('factions')}>Faction bases &amp; kits</button>
      <button type="button" onClick={()=>openNativeTool('encounters')}>AI defenses</button>
      <button type="button" onClick={()=>openNativeTool('reinforcements')}>Reinforcement starts</button>
      <button type="button" onClick={()=>openNativeTool('flights')}>Aircraft waypoints</button>
      {onLevelEditor&&<button type="button" onClick={()=>inViewport('extraction')}>Place regional loot</button>}
      <button type="button" onClick={()=>setSection('extraction')}>Passenger flights, vehicle pools &amp; supplies</button>
      <p className="subtle">Set up the native map here. Scoring, capture ownership and contested areas require a compatible game mode.</p>
    </div>}
    {section==='extraction'&&<>
      <div className="analysis-actions">
        <button type="button" onClick={onObjectives}>Extraction objectives</button>
        {(soloSource||compatibleSupply)&&<>
          <button type="button" onClick={()=>openNativeTool('factions')}>Faction terminals &amp; kits</button>
          <button type="button" onClick={()=>openNativeTool('bodies')}>Faction characters</button>
          <button type="button" onClick={()=>openNativeTool('squads')}>Squad objectives</button>
        </>}
        {recovery&&<>
          <button type="button" onClick={()=>openNativeTool('devices')}>Move terminals &amp; vehicles</button>
          <button type="button" onClick={()=>openNativeTool('areas')}>Pickup &amp; return areas</button>
          <button type="button" onClick={()=>openNativeTool('flights')}>Aircraft waypoints</button>
          {soloSource&&onTransport&&<button type="button" onClick={onTransport}>Set up insertion and evacuation</button>}
        </>}
        {onLevelEditor&&compiledLoot&&<button type="button" onClick={()=>inViewport('extraction')}>Place loot in viewport</button>}
      </div>
      {compatibleSupply&&<PassengerFares key={project.id} project={project} readOnly={readOnly} edit={edit}/>}
      {compatibleSupply&&<ExtractionSupply key={project.id+inspection.sha256} projectId={project.id} inspection={inspection}
        stores={project.extractionSupply??[]} readOnly={readOnly}
        onChange={stores=>{
          const current=latestProject.current;
          if(readOnly||!viewActive.current||current.id!==project.id||current.source?.sha256!==inspection.sha256||current.extractionSupply!==project.extractionSupply) return false;
          return edit({...current,extractionSupply:stores},'Configure Extraction supply store')!==false;
        }}/>}
      {layout&&region&&<>
        <label>Region <select aria-label="Game mode region" value={region.regionId}
          onChange={event=>setRegionId(event.target.value)}>
          {layout.regions.map(row=><option key={row.regionId} value={row.regionId}>{row.mapName} · BSP {row.bspIndex+1}</option>)}
        </select></label>
        <AtlasExtraction key={region.regionId} layout={layout} region={region} project={project} readOnly={readOnly}
          onLayout={(next,description)=>edit({...project,megaworldLayout:next},description)}/>
      </>}
      {!region&&<p>{compiledLoot?'Add a visible BSP in the Extraction loot drawer to configure its pool.':'Open an Extraction map with authored regions to edit its spawn pools.'}</p>}
    </>}
  </section>;
}
