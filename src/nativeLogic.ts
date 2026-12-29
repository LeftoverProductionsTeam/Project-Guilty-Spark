import {sameJson} from './semanticJson.ts';
import {conquestMarker,conquestReview} from './haloGametypeScenario.ts';
import type { ForgeNode, QuickForgeDocument } from './forge';
import type { Vec3 } from './types';

export interface LogicTrigger {
  /** Optional authoring binding written to the standard scenario name. */
  nativeName?: string;
  id: string;
  name: string;
  position: Vec3;
  rotation: Vec3;
  dimensions: Vec3;
  visible: boolean;
  locked: boolean;
}
export type VariableComparison = 'atLeast'|'above'|'equal'|'notEqual'|'below'|'atMost';
export type LogicEvent =
  | { kind:'variable'; name:string; atLeast:number; comparison?:VariableComparison }
  | { kind: 'enter' | 'exit'; triggerId: string }
  | { kind: 'timer'; seconds: number }
  | { kind: 'survivalEnded'; victory:boolean }
  | { kind: 'waveCleared'; wave: number; round?:number }
  | { kind: 'conquest'; signal: string; percent: number }
  | { kind: 'vehicleOccupied' | 'vehicleEmpty'; targetId: string };
export type LogicAction =
  | {kind:'awardTicket';team:'red'|'blue'}
  | { kind:'checkpoint' | 'saveAndWait' }
  | { kind:'finishMission'; nextLevel?:string }
  | { kind:'timedEncounter'; encounterName:string; additionalGroups?:string[]; seconds:number }
  | { kind:'alliance'; first:string; second:string; allied:boolean }
  | { kind:'setVariable'; name:string; number:number }
  | { kind:'changeVariable'; name:string; number:number }
  | { kind:'waitForVariable'; name:string; atLeast:number; comparison?:VariableComparison }
  | { kind: 'hillLock'; hill: number; locked: boolean; initiallyLocked: boolean }
  | { kind: 'devicePosition' | 'devicePower'; targetId: string; value: number }
  | { kind: 'releaseSupplies'; targetId: string }
  | { kind: 'aiVehicleLoad'; targetId: string; encounterName: string; seat: string; unloadAt?:string; minimumRideSeconds?:number }
  | { kind:'waitForArea'; triggerId:string }
  | { kind: 'delay'; seconds: number }
  | { kind: 'aiPlace' | 'waitForEncounterClear'; encounterName: string }
  | { kind: 'objective'; text: string }
  | { kind: 'wakeScript'; scriptName: string };
export interface LogicRule {
  id: string;
  name: string;
  enabled: boolean;
  once: boolean;
  event: LogicEvent;
  actions: LogicAction[];
  branch?: { name:string; comparison:VariableComparison; value:number; otherwiseFrom?:number };
  condition?: { targetId: string; atLeast: number } | null;
}
export interface NativeLogicDocument {
  schemaVersion: 1;
  triggers: LogicTrigger[];
  devices: { placementId: string; initialPosition: number; powered: boolean; nativeName?: string; positionControlId?: string }[];
  rules: LogicRule[];
  manualSource?: string | null;
  handwrittenSources?: { filename: string; content: string }[];
}
export interface NativeLogicSource {
  dependencies?:string[];
  hudMessages?:import('./firefight').NativeFirefightHudMessage[];
  filename: string;
  content: string;
  sha256: string;
  manual: boolean;
  regions: { ruleId: string; name: string; nativeName: string; firstLine: number; lastLine: number }[];
}
export function logicDocument(doc: QuickForgeDocument): NativeLogicDocument {
  return structuredClone(doc.logic ?? { schemaVersion: 1, triggers: [], devices: [], rules: [] });
}
export function addLogicSequence(doc: QuickForgeDocument, event: LogicEvent, action: LogicAction): QuickForgeDocument {
  const logic = logicDocument(doc);
  if (logic.manualSource != null || logic.rules.length >= 32) throw Error('This level cannot add another visual connection.');
  logic.rules.push({
    id: crypto.randomUUID(), name: 'New sequence', enabled: true, once: true, event, actions: [action],
  });
  if (action.kind === 'devicePosition' || action.kind === 'devicePower') bindLogicDevice(logic, action.targetId);
  return { ...doc, logic };
}

export const sequenceStepLimit=16;
export interface CombatStage {groups:string[];objective:string}
export function fightAreas(plan:CampaignFight){
  return [...new Set([plan.triggerId,...(plan.travel??[]).map(stop=>stop?.id),plan.destinationId].filter((id):id is string=>!!id))];
}
export interface CampaignFight {
  /** Route between successive fights. Reordering squads leaves the route in place. */
  rewards?:string[][];
  travel?:({id:string;objective:string}|undefined)[];
  populations?:{before:FightGroup;counts:FightCounts}[];
  nextLevel?:string;
  retrySeconds?:(number|undefined)[];
  additionalFirst?:string[];
  additionalSecond?:string[];
  reinforcements?:CombatStage[];
  triggerId:string;
  first:string;
  objective:string;
  second:string;
  nextObjective:string;
  finish:boolean;
  destinationId?:string;
  destinationObjective?:string;
}

type FightGroup=NonNullable<QuickForgeDocument['campaignEncounters']>[number];
type FightCounts={normal:number;insane:number};
export function fightCounts(group:FightGroup):FightCounts{
  return group.difficulty??{normal:group.count??1,insane:group.count??1};
}

/** A population edit belongs to its squad, even after reordering stages. */
export function changeFightCount(plan:CampaignFight,group:FightGroup,field:keyof FightCounts,value:number){
  const other=(plan.populations??[]).filter(edit=>edit.before.name!==group.name);
  const prior=plan.populations?.find(edit=>edit.before.name===group.name);
  const before=prior?.before??structuredClone(group);
  const counts={...(prior?.counts??fightCounts(group)),[field]:Math.round(value)};
  if(!sameJson(fightCounts(before),counts))other.push({before,counts});
  return other;
}

export function fightPopulation(groups:FightGroup[],names:string[],plan?:CampaignFight){
  const rows=names.flatMap(name=>{
    const group=groups.find(g=>g.name===name);
    if(!group)return [];
    const edit=plan?.populations?.find(x=>x.before.name===name);
    return [{group,counts:edit?.counts??fightCounts(group),changed:!!edit}];
  });
  const normal=rows.reduce((sum,row)=>sum+row.counts.normal,0);
  const insane=rows.reduce((sum,row)=>sum+row.counts.insane,0);
  const missing=[!normal?'Normal':'',!insane?'Insane':''].filter(Boolean).join(' and ');
  return {rows,normal,insane,missing};
}

function applyFightPopulation(doc:QuickForgeDocument,plan:CampaignFight){
  if(!plan.populations?.length)return doc;
  const used=new Set(combatStages(plan).flatMap(s=>s.groups));
  const campaignEncounters=doc.campaignEncounters?.map(group=>{
    const edit=plan.populations!.find(x=>x.before.name===group.name);
    if(!edit||!used.has(group.name))return group;
    if(!sameJson(edit.before,group))throw Error(group.name+' changed. Reset the population edits and check the squad again.');
    if([edit.counts.normal,edit.counts.insane].some(n=>!Number.isInteger(n)||n<0||n>(group.count??1)))
      throw Error(group.name+' needs counts between zero and its number of starts.');
    return {...group,difficulty:{...edit.counts}};
  });
  return {...doc,campaignEncounters};
}

export function combatStages(plan:CampaignFight):CombatStage[]{
  return [{groups:[plan.first,...(plan.additionalFirst??[])],objective:plan.objective},
    ...(plan.second?[{groups:[plan.second,...(plan.additionalSecond??[])],objective:plan.nextObjective},...(plan.reinforcements??[])]:[])];
}

/** Reuse consecutive stages. The incoming travel gate becomes the new start.
 * Only the final stage owns the original destination. */
export function campaignStageRange(plan:CampaignFight,from:number,through:number):CampaignFight{
  const stages=combatStages(plan);
  if(!Number.isInteger(from)||!Number.isInteger(through)||from<0||through<from||through>=stages.length)
    throw Error('Choose a valid first and last stage in this fight.');
  const [first,second,...rest]=stages.slice(from,through+1);
  const ends=through===stages.length-1;
  return {
    triggerId:from===0?plan.triggerId:plan.travel?.[from-1]?.id??'',
    first:first.groups[0],additionalFirst:first.groups.slice(1),objective:first.objective,
    second:second?.groups[0]??'',additionalSecond:second?.groups.slice(1),nextObjective:second?.objective??'',
    reinforcements:rest,travel:plan.travel?.slice(from,through),
    rewards:plan.rewards?.slice(from,through+1),retrySeconds:plan.retrySeconds?.slice(from,through+1),
    destinationId:ends?plan.destinationId:undefined,destinationObjective:ends?plan.destinationObjective:undefined,
    finish:false
  };
}

export function moveCombatStage(plan:CampaignFight,index:number,delta:-1|1):CampaignFight{
  const stages=combatStages(plan).map((stage,i)=>({...stage,deadline:plan.retrySeconds?.[i],rewards:plan.rewards?.[i]??[]}));
  const to=index+delta;
  if(!stages[index]||!stages[to]||stages.some(s=>!s.groups[0]))throw Error('Choose each group before moving a fight.');
  [stages[index],stages[to]]=[stages[to],stages[index]];
  const [first,second,...rest]=stages;
  return {...plan,first:first.groups[0],additionalFirst:first.groups.slice(1),objective:first.objective,
    second:second.groups[0],additionalSecond:second.groups.slice(1),nextObjective:second.objective,
    reinforcements:rest.map(({groups,objective})=>({groups,objective})),rewards:stages.map(s=>s.rewards),retrySeconds:stages.map(s=>s.deadline)};
}

export function combatSteps(plan:CampaignFight) {
  // Each timed step owns its checkpoint. Ordinary fights need a separate
  // checkpoint before reinforcements and explicit spawn / wait pairs.
  return 1+(plan.rewards?.flat().length??0)+2*(plan.travel?.filter(Boolean).length??0)+(plan.destinationId?2:0)+combatStages(plan).reduce((n,stage,i)=>n+(plan.retrySeconds?.[i]!=null?2:1+(i?1:0)+2*stage.groups.length),0);
}

// A timed fight needs exclusive ownership. Rescues must also keep the same
// survivors, while ordinary untimed fights can deliberately reuse a group.
export function competingMissionSpawn(rules:readonly LogicRule[],name:string,rescue:boolean){
  return rules.find(rule=>rule.enabled&&rule.actions.some(action=>
    (action.kind==='timedEncounter'||(rescue&&action.kind==='aiPlace'))&&actionGroups(action).includes(name)));
}

function actionGroups(action:LogicAction){
  return 'encounterName' in action?[action.encounterName,...(action.kind==='timedEncounter'?action.additionalGroups??[]:[])]:[];
}

/** Only reopen sequences the builder can reproduce without dropping a step. */
export function readCampaignFight(rule:LogicRule):CampaignFight|undefined{
  if(!rule.once||!rule.enabled||rule.branch||rule.condition)return;
  const event=rule.event;
  if(event.kind!=='enter'&&!(event.kind==='timer'&&event.seconds===1))return;
  const actions=rule.actions,last=actions.at(-1);
  if(last?.kind!=='finishMission'&&last?.kind!=='saveAndWait')return;
  const stages:CombatStage[]=[],retrySeconds:CampaignFight['retrySeconds']=[];
  const rewards:string[][]=[];
  const travel:NonNullable<CampaignFight['travel']>=[];
  let destinationId:string|undefined,destinationObjective:string|undefined;
  let i=0;
  while(i<actions.length-1){
    if(actions[i].kind==='saveAndWait')i++;
    const objective=actions[i++],step=actions[i];
    if(objective?.kind!=='objective'||!step)return;
    if(step.kind==='waitForArea'){
      if(i<actions.length-2){
        if(!stages.length||travel[stages.length-1])return;
        travel[stages.length-1]={id:step.triggerId,objective:objective.text};
        i++;
        continue;
      }
      destinationId=step.triggerId;
      destinationObjective=objective.text;
      break;
    }
    if(step.kind==='timedEncounter'){
      retrySeconds[stages.length]=step.seconds;
      stages.push({objective:objective.text,groups:actionGroups(step)});
      i++;
    }else{
      const groups:string[]=[];
      while(actions[i]?.kind==='aiPlace')groups.push(...actionGroups(actions[i++]));
      if(!groups.length)return;
      i+=groups.length; // Exact wait order is checked against regenerated actions below.
      stages.push({objective:objective.text,groups});
    }
    const pickups:string[]=[];
    while(i<actions.length-1){
      const reward=actions[i];
      if(reward.kind!=='releaseSupplies')break;
      pickups.push(reward.targetId);
      i++;
    }
    rewards.push(pickups);
  }
  const [first,second,...reinforcements]=stages;
  if(!first)return;
  const plan:CampaignFight={
    first:first.groups[0],additionalFirst:first.groups.slice(1),objective:first.objective,
    second:second?.groups[0]??'',additionalSecond:second?.groups.slice(1),nextObjective:second?.objective??'',
    triggerId:event.kind==='enter'?event.triggerId:'',retrySeconds,reinforcements,destinationId,destinationObjective,...travel.length?{travel}:{},...rewards.some(row=>row.length)?{rewards}:{},
    finish:last.kind==='finishMission',nextLevel:last.kind==='finishMission'?last.nextLevel:undefined
  };
  const rebuilt=fightSteps(plan);
  return sameJson(rebuilt.actions,actions)&&sameJson(rebuilt.event,event)?plan:undefined;
}

function fightContext(doc:QuickForgeDocument,original?:LogicRule){
  if(!original)return doc;
  const logic=doc.logic;
  const matches=logic?.rules.filter(r=>r.id===original.id);
  if(!logic||matches?.length!==1||!sameJson(matches[0],original)||!readCampaignFight(original))
    throw Error('This sequence changed. Reopen it before applying edits.');
  return {...doc,logic:{...logic,rules:logic.rules.filter(r=>r.id!==original.id)}};
}

export function campaignPickups(doc:QuickForgeDocument,editingId?:string){
  const claimed=new Set<string>();
  for(const rule of doc.logic?.rules??[])if(rule.enabled&&rule.id!==editingId)
    for(const action of rule.actions)if(action.kind==='releaseSupplies')claimed.add(action.targetId);
  return doc.placements.filter(p=>(p.tagClass==='weap'||p.tagClass==='eqip')&&!claimed.has(p.id));
}

export function campaignFightIssue(doc:QuickForgeDocument,plan:CampaignFight,original?:LogicRule) {
  try{doc=applyFightPopulation(fightContext(doc,original),plan);}catch(error){return String(error);}
  if(doc.gameMode!=='campaign'||doc.native)return 'Open an editable campaign first.';
  if(doc.logic?.manualSource!=null)return 'Return to generated logic to add a fight.';
  const rules=doc.logic?.rules??[];
  if(rules.length>=32)return 'Remove a sequence before adding another. The limit is 32.';
  if(plan.triggerId&&!doc.logic?.triggers.some(t=>t.id===plan.triggerId))return 'Choose an existing starting area.';
  if(plan.destinationId){
    if(!doc.logic?.triggers.some(t=>t.id===plan.destinationId))return 'Choose an existing destination area.';
    const issue=sequenceTextIssue('objective',plan.destinationObjective??'');
    if(issue)return 'Destination · '+issue;
  }
  if(plan.second&&plan.second===plan.first)return 'Choose a different group for the second fight.';
  if(!plan.second&&(plan.additionalSecond?.length||plan.reinforcements?.length))return 'Choose the second group before adding reinforcements.';
  const stages=combatStages(plan);
  for(const [i,stop] of (plan.travel??[]).entries()){
    if(!stop)continue;
    if(i>=stages.length-1)return 'Remove the extra travel objective or add another fight.';
    if(!doc.logic?.triggers.some(t=>t.id===stop.id))return 'Choose an existing area before fight '+(i+2)+'.';
    const issue=sequenceTextIssue('objective',stop.objective);
    if(issue)return 'Travel before fight '+(i+2)+' · '+issue;
  }
  const available=new Set(campaignPickups(doc).map(p=>p.id));
  for(const [index,ids] of (plan.rewards??[]).entries()){
    if(index>=stages.length&&ids.length)return 'Remove the extra reward or add another fight.';
    for(const id of ids)if(!available.delete(id))return 'Fight '+(index+1)+' needs a placed weapon or equipment that no other reward uses.';
  }
  const cost=combatSteps(plan);
  if(plan.retrySeconds?.some(value=>value!=null&&(!Number.isInteger(value)||value<1||value>1092)))return 'Set each deadline between 1 and 1092 seconds.';
  if(plan.retrySeconds?.some(Boolean)&&rules.some(r=>r.enabled&&r.actions.some(a=>['timedEncounter','saveAndWait','checkpoint'].includes(a.kind))))
    return 'Keep all checkpoints in this timed sequence. Disable the other checkpoint sequence first.';
  if(cost>sequenceStepLimit)return 'This fight needs '+cost+' steps. Remove a group or stage to fit '+sequenceStepLimit+'.';
  const selected=new Set<string>();
  for(const [stage,{groups,objective:text}] of stages.entries()){
    if(!groups.length)return 'Choose an enemy group for every stage.';
    for(const name of groups){
      if(selected.has(name))return 'Choose a different group. '+name+' already appears in this fight.';
      selected.add(name);
      const group=doc.campaignEncounters?.find(g=>g.name===name);
      if(!group)return 'Choose an existing group in AI encounters.';
      if(group.spawner?.minimum!=null||group.spawner?.respawnSeconds!=null)
        return 'Turn off Random amount and Respawn for '+name+' in AI encounters first.';
      const owner=rules.find(r=>r.enabled&&r.actions.some(a=>actionGroups(a).includes(name)));
      if(owner)return name+' is already used in “'+owner.name+'”. Choose another group or disable that sequence.';
      const issue=sequenceTextIssue('objective',text);
      if(issue)return name+' · '+issue;
    }
    const {missing}=fightPopulation(doc.campaignEncounters??[],groups);
    if(plan.retrySeconds?.[stage]!=null&&missing)return 'Fight '+(stage+1)+' needs at least one enemy on '+missing+' for the timer to start.';
  }
  if((plan.second||!plan.finish)&&rules.some(r=>r.enabled&&r.actions.some(a=>a.kind==='timedEncounter')))
    return 'Keep checkpoints in the timed sequence. Add the fight there or disable that sequence first.';
  return '';
}

function fightSteps(plan:CampaignFight){
  const rule:Pick<LogicRule,'event'|'actions'>={
    event:plan.triggerId?{kind:'enter',triggerId:plan.triggerId}:{kind:'timer',seconds:1},
    actions:[{kind:'objective',text:plan.objective.trim()}]
  };
  const selected=new Set<string>();
  const release=(index:number)=>{
    for(const targetId of plan.rewards?.[index]??[])rule.actions.push({kind:'releaseSupplies',targetId});
  };
  for(const [index,stage] of combatStages(plan).entries()){
    const seconds=plan.retrySeconds?.[index];
    if(index){
      const stop=plan.travel?.[index-1];
      if(stop)rule.actions.push({kind:'objective',text:stop.objective.trim()},{kind:'waitForArea',triggerId:stop.id});
      if(seconds==null)rule.actions.push({kind:'saveAndWait'});
      rule.actions.push({kind:'objective',text:stage.objective.trim()});
    }
    if(seconds!=null){
      const [encounterName,...additionalGroups]=stage.groups;
      for(const name of stage.groups)selected.add(name);
      rule.actions.push({kind:'timedEncounter',encounterName,seconds,...additionalGroups.length?{additionalGroups}:{}});
      release(index);
      continue;
    }
    for(const encounterName of stage.groups){
      selected.add(encounterName);
      rule.actions.push({kind:'aiPlace',encounterName});
    }
    for(const encounterName of stage.groups)rule.actions.push({kind:'waitForEncounterClear',encounterName});
    release(index);
  }
  if(plan.destinationId)rule.actions.push(
    {kind:'objective',text:plan.destinationObjective!.trim()},
    {kind:'waitForArea',triggerId:plan.destinationId});
  rule.actions.push(plan.finish?{kind:'finishMission',...(plan.nextLevel?{nextLevel:plan.nextLevel}:{})}:{kind:'saveAndWait'});
  return {...rule,selected};
}

export function addCampaignFight(doc:QuickForgeDocument,plan:CampaignFight,original?:LogicRule):QuickForgeDocument {
  const issue=campaignFightIssue(doc,plan,original);
  if(issue)throw Error(issue);
  doc=applyFightPopulation(doc,plan);
  const {event,actions,selected}=fightSteps(plan);
  const logic=logicDocument(doc);
  if(original){
    const index=logic.rules.findIndex(r=>r.id===original.id);
    logic.rules[index]={...logic.rules[index],event,actions};
  }else{
    logic.rules.push({id:crypto.randomUUID(),name:'Clear '+plan.first,enabled:true,once:true,event,actions});
  }
  const next={...doc,logic,campaignEncounters:doc.campaignEncounters!.map(group=>
    selected.has(group.name)?{...group,startActive:false}:group)};
  const problem=campaignSequenceIssue(next.logic!.rules,next.campaignEncounters);
  if(problem)throw Error(problem);
  return next;
}

/** The next start becomes an arrival gate instead of a separate script. */
export function joinCampaignFights(doc:QuickForgeDocument,original:LogicRule,draft:CampaignFight,following:LogicRule,arrival:string){
  if(original.id===following.id)throw Error('Choose another combat sequence.');
  if(draft.finish)throw Error('Change the first outcome to a checkpoint before joining fights.');
  const remaining=fightContext(doc,following);
  const firstIssue=campaignFightIssue(remaining,draft,original);
  if(firstIssue)throw Error(firstIssue);
  const tail=readCampaignFight(following)!;
  if(draft.destinationId&&tail.triggerId&&draft.destinationId!==tail.triggerId)
    throw Error('Use the same area for the first destination and the next start, or choose Continue immediately for the first destination.');
  const left=combatStages(draft),right=combatStages(tail);
  const [,second,...reinforcements]=[...left,...right];
  const gate=draft.destinationId||tail.triggerId;
  const travel=left.map((_,i)=>draft.travel?.[i]);
  if(gate)travel[left.length-1]={id:gate,objective:draft.destinationId?draft.destinationObjective!:arrival};
  const plan:CampaignFight={
    ...draft,second:second.groups[0],additionalSecond:second.groups.slice(1),nextObjective:second.objective,
    reinforcements,travel:[...travel,...(tail.travel??[])],
    rewards:[...left.map((_,i)=>draft.rewards?.[i]??[]),...(tail.rewards??[])],
    retrySeconds:[...left.map((_,i)=>draft.retrySeconds?.[i]),...(tail.retrySeconds??[])],
    destinationId:tail.destinationId,destinationObjective:tail.destinationObjective,
    finish:tail.finish,nextLevel:tail.nextLevel
  };
  const next=addCampaignFight(remaining,plan,original);
  return next;
}

/** Only duplicate area fights the campaign editor can reopen losslessly.
 * Never create a second automatic mission start or mission transition. */
export function workshopFightItems(rule:LogicRule,nodes:readonly ForgeNode[]){
  const fight=readCampaignFight(rule);
  if(!fight?.triggerId)return;
  const groups=new Set(combatStages(fight).flatMap(stage=>stage.groups));
  const areas=new Set(fightAreas(fight));
  const rewards=new Set(fight.rewards?.flat());
  const ids=nodes.filter(node=>node.type==='trigger'?
    areas.has(node.value.id):node.type==='placement'?rewards.has(node.value.id):
    (node.type==='campaignStart'||node.type==='campaignPatrol'||node.type==='campaignFiring')&&groups.has(node.value.encounterName))
    .map(node=>node.value.id);
  return {id:rule.id,name:rule.name,ids,groups:[...groups]};
}

export function copyWorkshopFight(doc:QuickForgeDocument,ruleId:string,areas:Map<string,string>,names:Map<string,string>,pickups=new Map<string,string>()){
  const rule=doc.logic?.rules.find(r=>r.id===ruleId);
  const fight=rule&&readCampaignFight(rule);
  if(!fight?.triggerId)throw Error('Choose an enabled campaign fight that starts in an area.');
  return insertCampaignFightCopy(doc,fight,areas,names,pickups);
}

/** Overrides are indexed within the selected range. Area, reward and group
 * identities stay under the transfer planner's control. */
export interface FightCopyEdits {
  objectives?:Partial<Record<number,string>>;
  directions?:Partial<Record<number,string>>;
  deadlines?:Partial<Record<number,string>>;
  destination?:string;
  finish?:boolean;
  nextLevel?:string;
}
export function customizeFightCopy(fight:CampaignFight,edits:FightCopyEdits={}):CampaignFight{
  const stages=combatStages(fight);
  const text=(name:string,value:string)=>{
    const issue=sequenceTextIssue('objective',value);
    if(issue)throw Error(name+' · '+issue);
    return value.trim();
  };
  const [first,second,...reinforcements]=stages.map((stage,i)=>({...stage,
    objective:text('Fight '+(i+1),edits.objectives?.[i]??stage.objective)}));
  const retrySeconds=stages.map((_,i)=>{
    const value=edits.deadlines?.[i]??String(fight.retrySeconds?.[i]??'');
    if(!value.trim())return undefined;
    const seconds=Number(value);
    if(!Number.isInteger(seconds)||seconds<1||seconds>1092)
      throw Error('Fight '+(i+1)+' · Use 1–1092 whole seconds or clear the time limit.');
    return seconds;
  });
  return {...fight,objective:first.objective,nextObjective:second?.objective??'',reinforcements,retrySeconds,
    travel:fight.travel?.map((stop,i)=>stop&&{...stop,
      objective:text('Before fight '+(i+2),edits.directions?.[i]??stop.objective)}),
    destinationObjective:fight.destinationId?text('Destination',edits.destination??fight.destinationObjective??''):undefined,
    finish:!!edits.finish,nextLevel:edits.finish?edits.nextLevel:undefined};
}

export function insertCampaignFightCopy(doc:QuickForgeDocument,source:CampaignFight,areas:Map<string,string>,names:Map<string,string>,pickups:ReadonlyMap<string,string>=new Map(),startOverride?:string,edits?:FightCopyEdits){
  const fight=customizeFightCopy(source,edits);
  function mapped(map:Map<string,string>,key:string){
    const copy=map.get(key);
    if(!copy)throw Error('Include all start and destination areas and squads for this fight.');
    return copy;
  }
  const stages=combatStages(fight).map(stage=>({...stage,groups:stage.groups.map(name=>mapped(names,name))}));
  const [first,second,...reinforcements]=stages;
  const next=addCampaignFight(doc,{...fight,triggerId:startOverride??(fight.triggerId?mapped(areas,fight.triggerId):''),
    rewards:fight.rewards?.map(row=>row.map(id=>{
      const target=pickups.get(id);
      if(!target)throw Error('Include or choose a pickup for every fight reward.');
      return target;
    })),
    travel:fight.travel?.map(stop=>stop?{...stop,id:mapped(areas,stop.id)}:undefined),
    destinationId:fight.destinationId?mapped(areas,fight.destinationId):undefined,
    first:first.groups[0],additionalFirst:first.groups.slice(1),
    second:second?.groups[0]??'',additionalSecond:second?.groups.slice(1),reinforcements});
  return next;
}

export function duplicateLogicSequence(doc: QuickForgeDocument, id: string): QuickForgeDocument {
  const logic = logicDocument(doc);
  if (logic.manualSource != null) throw Error('Return to generated logic before copying a sequence.');
  if (logic.rules.length >= 32) throw Error('This map already has 32 sequences. Remove one before copying.');
  const index = logic.rules.findIndex(rule => rule.id === id);
  if (index < 0) throw Error('Select an existing sequence to copy.');
  const copy = structuredClone(logic.rules[index]);
  copy.id = crypto.randomUUID();
  // Keep object and variable references, but don't double-fire rewards or spawn actions.
  copy.enabled = false;
  const prefix = Array.from(copy.name).slice(0, 145).join('');
  const names = new Set(logic.rules.map(rule => rule.name));
  copy.name = prefix + ' (copy)';
  for (let n = 2; names.has(copy.name); n++) copy.name = prefix + ' (copy ' + n + ')';
  logic.rules.splice(index + 1, 0, copy);
  return { ...doc, logic };
}

export function bindLogicDevice(logic: NativeLogicDocument, targetId: string) {
  if (!logic.devices.some(device => device.placementId === targetId)) {
    logic.devices.push({ placementId: targetId, initialPosition: 0, powered: true });
  }
}

/** Explicit native binding. Display names/UUIDs and handwritten source stay intact.
 * Blank restores the existing generated name; a copied object needs its own binding.
 */
export function setNativeLogicName(doc:QuickForgeDocument,node:ForgeNode,name:string):QuickForgeDocument {
  const logic=logicDocument(doc),value=name.trim();
  if(logic.manualSource!=null)throw Error('Return to generated logic before changing native names. Keep handwritten source separately.');
  if(value&&(!/^[a-z][a-z0-9_]{0,30}$/.test(value)||value.startsWith('gs_')))
    throw Error('Use 1–31 lowercase letters, digits or underscores, starting with a letter. gs_ is reserved for generated names.');
  const trigger=node.type==='trigger'?logic.triggers.find(t=>t.id===node.value.id):undefined;
  const vehicle=node.type==='placement'?doc.placements.find(p=>p.id===node.value.id&&p.tagClass==='vehi'):undefined;
  if(vehicle&&value&&(doc.native||!['campaign','firefight','zombie'].includes(doc.gameMode)))throw Error('Vehicle script names require editable solo source. Multiplayer collections and recovered BSP recipes keep their own native source workflow.');
  const device=node.type==='placement'?doc.placements.find(p=>p.id===node.value.id&&['mach','ctrl'].includes(p.tagClass)):undefined;
  if(!trigger&&!device&&!vehicle)throw Error('Select an existing native trigger, door, control terminal or solo vehicle.');
  if((trigger??device??vehicle)!.locked)throw Error('Unlock this object before changing its native name.');
  const existing=vehicle?.nativeName??trigger?.nativeName??logic.devices.find(d=>d.placementId===device?.id)?.nativeName;
  if(value===(existing??''))return doc;
  if(value.startsWith('extraction_')&&device?.tagClass==='ctrl'&&logic.devices.some(d=>d.positionControlId===device.id))
    throw Error('Disconnect this switch from its machines before giving it an Extraction role.');
  if(vehicle?.transportSignals)throw Error('Disable transport groups before changing this vehicle name; handwritten references are never rewritten.');
  if(vehicle&&!value&&logic.rules.some(rule=>('targetId' in rule.event && rule.event.targetId===vehicle.id)||rule.actions.some(a=>a.kind==='aiVehicleLoad'&&a.targetId===vehicle.id)))throw Error('Remove the vehicle’s event and AI seating connections before clearing its native name.');
  if(value&&[...logic.triggers.filter(t=>t.id!==trigger?.id).map(t=>t.nativeName),
      ...logic.devices.filter(d=>d.placementId!==device?.id).map(d=>d.nativeName),
      ...doc.placements.filter(p=>p.id!==vehicle?.id).map(p=>p.nativeName)].includes(value))
    throw Error('Another object already uses this native name. Choose a unique binding.');
  if(vehicle){
    if(value&&!existing&&logic.devices.length+doc.placements.filter(p=>p.nativeName).length>=512)throw Error('Native scenario object name limit512 reached.');
    return {...doc,logic,placements:doc.placements.map(p=>{if(p.id!==vehicle.id)return p;const copy={...p};if(value)copy.nativeName=value;else delete copy.nativeName;return copy;})};
  }
  if(trigger) {
    if(value)trigger.nativeName=value;else delete trigger.nativeName;
  } else {
    let binding=logic.devices.find(d=>d.placementId===device!.id);
    if(!binding) {
      if(!value)return doc;
      if(device!.tagClass!=='ctrl')throw Error('Connect this door to its trigger first. Naming alone must not change automatic door behavior.');
      if(logic.devices.length>=64)throw Error('The native device binding budget is full.');
      binding={placementId:device!.id,initialPosition:0,powered:true};logic.devices.push(binding);
    }
    if(value)binding.nativeName=value;else delete binding.nativeName;
  }
  return {...doc,logic};
}

export function setDevicePositionControl(doc:QuickForgeDocument,machineId:string,controlId:string):QuickForgeDocument {
  const logic=logicDocument(doc);
  if(doc.native||logic.manualSource!=null)throw Error('Switch wiring requires generated Logic / Events in editable source.');
  const machine=doc.placements.find(p=>p.id===machineId&&p.tagClass==='mach');
  if(!machine||machine.locked)throw Error('Select an unlocked native machine.');
  const binding=logic.devices.find(device=>device.placementId===machineId);
  if((binding?.positionControlId??'')===controlId)return doc;
  if(!controlId){
    if(binding)delete binding.positionControlId;
    return {...doc,logic};
  }
  const control=doc.placements.find(p=>p.id===controlId&&p.tagClass==='ctrl');
  const controlBinding=logic.devices.find(device=>device.placementId===controlId);
  if(!control||(controlBinding?.nativeName??'').startsWith('extraction_'))throw Error('Choose a placed non-Extraction control.');
  if(control.locked&&!controlBinding)throw Error('Unlock the control so Spark can add its native binding.');
  if(logic.devices.length+Number(!binding)+Number(!controlBinding)>64)throw Error('The native device binding budget is full.');
  if(!controlBinding)logic.devices.push({placementId:controlId,initialPosition:0,powered:true});
  if(binding)binding.positionControlId=controlId;
  else logic.devices.push({placementId:machineId,initialPosition:0,powered:true,positionControlId:controlId});
  return {...doc,logic};
}

/** Standard device groups, not a new runtime state or inventory format. */
export function transportSignalNames(name:string):string[] {
  return ['extraction_pelican','extraction_spirit'].includes(name)?[name+'_boarded',name+'_called',name+'_landed']:[];
}
export function setNativeTransportSignals(doc:QuickForgeDocument,node:ForgeNode,enabled:boolean):QuickForgeDocument {
  const vehicle=node.type==='placement'?doc.placements.find(p=>p.id===node.value.id&&p.tagClass==='vehi'):undefined;
  if(!vehicle)throw Error('Select an existing solo transport vehicle.');
  if(vehicle.locked)throw Error('Unlock this vehicle before changing its native transport groups.');
  if(doc.logic?.manualSource!=null)throw Error('Return to generated logic first; companion handwritten modules stay unchanged.');
  if(enabled&&(doc.native||!['campaign','firefight','zombie'].includes(doc.gameMode)||!transportSignalNames(vehicle.nativeName??'').length||doc.placements.filter(p=>p.nativeName===vehicle.nativeName).length!==1))
    throw Error('Bind one unique Pelican or Spirit in editable solo source before enabling its native groups.');
  if((vehicle.transportSignals===true)===enabled)return doc;
  return {...doc,logic:logicDocument(doc),placements:doc.placements.map(p=>{if(p.id!==vehicle.id)return p;const next={...p};next.transportSignals=enabled;return next;})};
}
/** Existing native field-control and transfer-volume pairs for recovered Forerunner campaign missions. */
export const missionExtractionFields = [
  {control:'extraction_activate', zone:'extraction_zone', label:'Shared evacuation'},
  {control:'extraction_pelican_activate', zone:'extraction_pelican_zone', label:'UNSC Pelican'},
  {control:'extraction_spirit_activate', zone:'extraction_spirit_zone', label:'Covenant Spirit'},
] as const;
/** Authoring-space review only. Native collision, use distance, source tags and
 * actual runtime admission still need independent native/game verification. */
export function extractionLayout(doc:QuickForgeDocument,options:{activationPowered?:boolean}={}) {
  const logic=doc.logic,issues:{message:string;objectId?:string}[]=[];
  const terminal=(name:string,label:string,requiredPower=true)=>{
    const bindings=logic?.devices.filter(d=>d.nativeName===name)??[];
    const placements=bindings.flatMap(d=>doc.placements.filter(p=>p.id===d.placementId));
    const value=bindings.length===1&&placements.length===1&&placements[0].tagClass==='ctrl'?placements[0]:undefined;
    if(!value)issues.push({message:label+' needs one named native control terminal.',objectId:placements[0]?.id});
    else if(bindings[0].powered!==requiredPower)issues.push({message:label+(requiredPower?' has startup power turned off.':' must start unpowered so mission objectives gate evacuation.'),objectId:value.id});
    return value;
  };
  const zone=(name:string,label:string)=>{
    const values=logic?.triggers.filter(t=>t.nativeName===name)??[];
    if(values.length!==1)issues.push({message:label+' needs one named trigger volume.',objectId:values[0]?.id});
    return values.length===1?values[0]:undefined;
  };
  const deploy=terminal('extraction_deploy','Deployment'),activate=terminal('extraction_activate','Activation',options.activationPowered??true);
  const loadout=logic?.devices.some(d=>d.nativeName==='extraction_loadout')?terminal('extraction_loadout','Loadout'):undefined;
  const debrief=logic?.devices.some(d=>d.nativeName==='extraction_debrief')?terminal('extraction_debrief','Debrief'):undefined;
  const activation=zone('extraction_zone','Activation area'),returnZone=zone('extraction_return','Safe return area');
  const inside=(point:Vec3,volume:LogicTrigger)=>{
    if(point.some(v=>!Number.isFinite(v))||volume.position.some(v=>!Number.isFinite(v))||
      volume.rotation.some(v=>!Number.isFinite(v))||volume.dimensions.some(v=>!Number.isFinite(v)||v<=0)||
      Math.abs(volume.rotation[0])>1e-5||Math.abs(volume.rotation[1])>1e-5)return false;
    const dx=point[0]-volume.position[0],dy=point[1]-volume.position[1],yaw=volume.rotation[2];
    return [dx*Math.cos(yaw)+dy*Math.sin(yaw),-dx*Math.sin(yaw)+dy*Math.cos(yaw),point[2]-volume.position[2]]
      .every((v,i)=>Math.abs(v)<=volume.dimensions[i]/2+1e-5);
  };
  if(deploy&&returnZone&&!inside(deploy.position,returnZone))
    issues.push({message:'Deployment terminal origin is outside the safe return volume.',objectId:deploy.id});
  if(deploy&&activation&&inside(deploy.position,activation))
    issues.push({message:'Deployment terminal must be outside the activation volume.',objectId:deploy.id});
  if(activate&&activation&&!inside(activate.position,activation))
    issues.push({message:'Activation terminal origin is outside its activation volume.',objectId:activate.id});
  for(const [label,control] of [['Loadout',loadout],['Debrief',debrief]] as const){
    if(control&&((returnZone&&!inside(control.position,returnZone))||(activation&&inside(control.position,activation))))
      issues.push({message:label+' terminal must be inside the safe hub and outside activation.',objectId:control.id});
  }
  if(returnZone&&activation) {
    const c=Math.cos(returnZone.rotation[2]),s=Math.sin(returnZone.rotation[2]);
    const corners=[-1,1].flatMap(x=>[-1,1].flatMap(y=>[-1,1].map(z=>[
      returnZone.position[0]+c*x*returnZone.dimensions[0]/2-s*y*returnZone.dimensions[1]/2,
      returnZone.position[1]+s*x*returnZone.dimensions[0]/2+c*y*returnZone.dimensions[1]/2,
      returnZone.position[2]+z*returnZone.dimensions[2]/2,
    ] as Vec3)));
    if(corners.every(p=>inside(p,activation)))
      issues.push({message:'The return volume is entirely inside activation; Forerunner requires a return outside activation.',objectId:returnZone.id});
    // Every authored start is emitted into the native scenario, including hidden
    // rows. Forerunner's solo fallback can select starts with multiplayer modes;
    // neither visibility nor team/game-mode metadata proves a row unreachable.
    if(!doc.spawns.length)issues.push({message:'Author at least one player start inside the safe hub and outside activation.',objectId:returnZone.id});
    for(const spawn of doc.spawns){
      if(!inside(spawn.position,returnZone))issues.push({message:'Player start '+(spawn.name||spawn.id)+' is outside the safe hub return volume.',objectId:spawn.id});
      if(inside(spawn.position,activation))issues.push({message:'Player start '+(spawn.name||spawn.id)+' is inside activation; move it into the safe hub outside activation.',objectId:spawn.id});
    }
  }
  if(logic?.manualSource!=null)issues.push({message:'Handwritten HaloScript owns startup behavior; metadata power settings need native review.'});
  if(!['haloCustomEdition','chupathingyCe'].includes(doc.runtimeId))
    issues.push({message:'The current Forerunner authoring handoff needs a standard Custom Edition build target. Other source formats require explicit conversion.'});
  if(doc.gameMode==='campaign') {
    if(!doc.startingProfile)issues.push({message:'Choose Campaign starting loadout in Map properties before building solo source.'});
    if(logic?.handwrittenSources?.some(source=>source.filename.toLowerCase()==='gs_firefight.hsc'))
      issues.push({message:'A survival HaloScript module is still present. Review and remove it explicitly before building independent Extraction source.'});
  } else if(!['firefight','zombie'].includes(doc.gameMode))
    issues.push({message:'This source exports multiplayer. In Map properties, choose Campaign / scripted solo for standard solo Extraction content.'});
  else issues.push({message:'This solo route includes survival authoring. An independent Extraction campaign must not start a second Firefight controller.'});
  const bindings=[deploy,activate,activation,returnZone].filter(Boolean).length;
  const present=[...(logic?.devices??[]),...(logic?.triggers??[])].some(t=>t.nativeName?.startsWith('extraction_'));
  const playerStarts={total:doc.spawns.length,safe:returnZone&&activation
    ?doc.spawns.filter(spawn=>inside(spawn.position,returnZone)&&!inside(spawn.position,activation)).length:null};
  return {present,bindings,deploy,activate,loadout,debrief,activation,returnZone,playerStarts,issues};
}

/** Create just the missing standard volume, through the existing authoring
 * helper/history path. Never move terminals, replace zones, teleport or add AI. */
export function addExtractionZone(doc:QuickForgeDocument,role:'activation'|'return') {
  const logic=logicDocument(doc),name=role==='activation'?'extraction_zone':'extraction_return';
  const matches=logic.triggers.filter(t=>t.nativeName===name);
  if(matches.length>1)throw Error('Resolve duplicate native volume names before editing this setup.');
  if(matches.length)return {document:doc,id:matches[0].id};
  const terminalName=role==='activation'?'extraction_activate':'extraction_deploy';
  const bindings=logic.devices.filter(d=>d.nativeName===terminalName);
  const terminal=bindings.length===1?doc.placements.find(p=>p.id===bindings[0].placementId&&p.tagClass==='ctrl'):undefined;
  if(!terminal)throw Error('Place a control terminal and choose its native Extraction role first.');
  if(logic.triggers.length>=64)throw Error('The native trigger-volume budget is full.');
  const added=addLogicTrigger(doc,[terminal.position[0],terminal.position[1],terminal.position[2]+1.5]);
  const trigger=added.document.logic!.triggers.find(t=>t.id===added.id)!;
  trigger.name=role==='activation'?'Extraction activation area':'Extraction safe return area';
  trigger.dimensions=[6,6,4];trigger.rotation=[0,0,terminal.rotation[2]];
  return {document:setNativeLogicName(added.document,{type:'trigger',value:trigger},name),id:added.id};
}

export function addLogicTrigger(
  doc: QuickForgeDocument,
  position: Vec3,
): { document: QuickForgeDocument; id: string } {
  const logic = logicDocument(doc),
    id = crypto.randomUUID();
  logic.triggers.push({
    id,
    name: `Trigger ${logic.triggers.length + 1}`,
    position: [...position],
    rotation: [0, 0, 0],
    dimensions: [3, 3, 3],
    visible: true,
    locked: false,
  });
  return { document: { ...doc, logic }, id };
}
/** Reusable parameterized behavior template; its bindings are instance IDs,
 * never extra fields in a device tag or native binary patches. */
// Pickup and door releases share the visual event document. Only manage simple
// timeline-owned sequences here. Keep custom branches and delays in Logic / Events.
const waveSupplyName='Wave supplies';
function simpleWaveSupplies(rule:LogicRule){
  return typeof rule.id==='string'&&rule.id.startsWith('wave-supply-')&&rule.name===waveSupplyName&&rule.enabled&&rule.once&&!rule.condition&&!rule.branch&&
    rule.event.kind==='waveCleared'&&rule.actions.every(a=>a.kind==='releaseSupplies');
}

const waveDoorName='Wave doors';
function simpleWaveDoors(rule:LogicRule){
  return typeof rule.id==='string'&&rule.id.startsWith('wave-door-')&&rule.name===waveDoorName&&rule.enabled&&rule.once&&!rule.condition&&!rule.branch&&
    rule.event.kind==='waveCleared'&&rule.actions.every(a=>a.kind==='devicePosition'&&a.value===1);
}

export function waveSupplyOwners(doc:QuickForgeDocument,doors=false){
  const owners=new Map<string,{wave:number;round:number;custom?:string}>();
  for(const rule of doc.logic?.rules??[]){
    const editable=doors?simpleWaveDoors(rule):simpleWaveSupplies(rule);
    for(const a of rule.actions)if('targetId' in a&&(doors?(a.kind==='devicePosition'||a.kind==='devicePower'):a.kind==='releaseSupplies')){
      owners.set(a.targetId,{wave:rule.event.kind==='waveCleared'?rule.event.wave:0,round:rule.event.kind==='waveCleared'?rule.event.round??1:1,
        custom:editable&&!owners.has(a.targetId)?undefined:rule.name||'Existing sequence'});
    }
  }
  if(doors)for(const device of doc.logic?.devices??[]){
    const reason=device.positionControlId?'Linked switch':device.nativeName?.startsWith('extraction_')?'Extraction':
      !device.powered?'Power off':device.initialPosition!==0?'Starts open':'';
    if(reason&&!owners.has(device.placementId))owners.set(device.placementId,{wave:0,round:1,custom:reason});
  }
  return owners;
}

export function setWaveSupply(project:import('./types').Project,targetIds:string|readonly string[],waveId:string,round=1,doors=false){
  const doc=project.quickForge,waves=project.firefight?.waves;
  if(!doc||doc.native||!waves||!['firefight','zombie'].includes(doc.gameMode)||
    !['haloCustomEdition','chupathingyCe','mccSteam'].includes(doc.runtimeId))
    throw Error('Choose an editable Firefight or Zombie Survival solo map.');
  if(doc.logic?.manualSource!=null)throw Error('Return to visual events before assigning a wave.');
  const eligible=new Set(doc.placements.filter(p=>!p.locked&&(doors?p.tagClass==='mach':p.tagClass==='weap'||p.tagClass==='eqip')).map(p=>p.id));
  const wave=waveId?waves.findIndex(w=>w.id===waveId)+1:0;
  if(waveId&&(!wave||wave>32||waves.filter(w=>w.id===waveId).length!==1))
    throw Error('Choose a unique wave from the first 32.');
  if(wave&&(!Number.isInteger(round)||round<1||round>Math.min(32,project.firefight!.rounds)))
    throw Error('Choose a round in the current native plan.');
  const owners=waveSupplyOwners(doc,doors),changed=new Set<string>();
  const managed=doors?simpleWaveDoors:simpleWaveSupplies;
  for(const id of typeof targetIds==='string'?[targetIds]:targetIds){
    if(!eligible.has(id))throw Error(doors?'Choose an unlocked door or machine.':'Choose an unlocked weapon or equipment placement.');
    const previous=owners.get(id);
    if(previous?.custom)throw Error('Review “'+previous.custom+'” in Logic / Events before changing this '+(doors?'machine.':'pickup.'));
    if(doors&&wave){
      const device=doc.logic?.devices.find(d=>d.placementId===id);
      if(device&&(device.positionControlId||device.nativeName?.startsWith('extraction_')||!device.powered||device.initialPosition!==0))
        throw Error('Choose a powered, closed machine without a switch or Extraction connection.');
    }
    if((previous?.wave??0)!==wave||(wave&&previous?.round!==round))changed.add(id);
  }
  if(!changed.size)return project;
  const logic=logicDocument(doc);
  for(const rule of logic.rules)if(managed(rule))
    rule.actions=rule.actions.filter(a=>!('targetId' in a)||!changed.has(a.targetId));
  logic.rules=logic.rules.filter(r=>!managed(r)||r.actions.length);
  if(wave)for(const targetId of changed){
    if(doors){
      bindLogicDevice(logic,targetId);
      if(logic.devices.length>64)throw Error('Free a device slot before assigning more doors.');
    }
    let group=logic.rules.find(r=>managed(r)&&r.event.kind==='waveCleared'&&r.event.wave===wave&&(r.event.round??1)===round&&r.actions.length<sequenceStepLimit);
    if(!group){
      if(logic.rules.length>=32)throw Error('Free a sequence in Logic / Events or choose a wave with room for more actions.');
      group={id:(doors?'wave-door-':'wave-supply-')+crypto.randomUUID(),name:doors?waveDoorName:waveSupplyName,enabled:true,once:true,event:{kind:'waveCleared',wave,...(round===1?{}:{round})},actions:[]};
      logic.rules.push(group);
    }
    group.actions.push(doors?{kind:'devicePosition',targetId,value:1}:{kind:'releaseSupplies',targetId});
  }
  const next={...doc,logic};
  if(wave&&logicNameCount(next)>512)throw Error('Free a named object slot before assigning more wave actions.');
  return {...project,quickForge:next};
}

function logicNameCount(doc:QuickForgeDocument){
  return doc.placements.filter(p=>p.nativeName).length+(doc.logic?.devices.length??0)+
    (doc.logic?.rules.reduce((sum,r)=>sum+(r.enabled?r.actions.filter(a=>a.kind==='releaseSupplies').length:0),0)??0);
}

function nameEventVehicle(doc:QuickForgeDocument,id:string){
  const vehicle=doc.placements.find(p=>p.id===id&&p.tagClass==='vehi');
  if(!vehicle||vehicle.locked)throw Error('Select an unlocked vehicle in this campaign.');
  if(vehicle.nativeName)return doc;
  const used=new Set([...doc.placements.map(p=>p.nativeName),...(doc.logic?.devices??[]).map(d=>d.nativeName),
    ...(doc.logic?.triggers??[]).map(t=>t.nativeName)]);
  let index=1;
  while(used.has('garage_vehicle_'+index))index++;
  return setNativeLogicName(doc,{type:'placement',value:vehicle},'garage_vehicle_'+index);
}

export function connectGarageDoor(doc:QuickForgeDocument,vehicleId:string,doorId:string){
  if(doc.native||doc.gameMode!=='campaign'||doc.logic?.manualSource!=null)
    throw Error('Choose an editable campaign with visual events.');
  const door=doc.placements.find(p=>p.id===doorId&&p.tagClass==='mach');
  if(!door||door.locked)throw Error('Place or unlock a door before connecting it.');
  const target=nameEventVehicle(doc,vehicleId);
  const logic=logicDocument(target);
  if(logic.rules.length>30)throw Error('Free two sequences for opening and closing the door.');
  const binding=logic.devices.find(d=>d.placementId===doorId);
  if(binding?.positionControlId||binding?.nativeName?.startsWith('extraction_')||
    logic.rules.some(r=>r.actions.some(a=>a.kind==='devicePosition'&&a.targetId===doorId)))
    throw Error('This door already has a controller. Choose another door or remove the existing connection.');
  if(binding&&!binding.powered)throw Error('Turn on the door’s power before connecting it.');
  if(binding&&binding.initialPosition!==0)throw Error('Set the door’s starting position to closed before connecting it.');
  if(!binding&&logic.devices.length>=64)throw Error('Free a device slot for the door.');
  bindLogicDevice(logic,doorId);
  if(logicNameCount({...target,logic})>512)
    throw Error('Free a named object slot before connecting the door.');
  for(const kind of ['vehicleOccupied','vehicleEmpty'] as const){
    const enter=kind==='vehicleOccupied';
    logic.rules.push({id:crypto.randomUUID(),enabled:true,once:false,
      name:enter?'Board vehicle → open door':'Last occupant leaves → close door',
      event:{kind,targetId:vehicleId},actions:[{kind:'devicePosition',targetId:doorId,value:enter?1:0}]});
  }
  const next={...target,logic};
  return next;
}

export function connectDoor(
  doc: QuickForgeDocument,
  triggerId: string,
  targetId: string,
  kind: 'enter' | 'exit' = 'enter',
  position = 1,
): QuickForgeDocument {
  const logic = logicDocument(doc);
  if (logic.manualSource != null)
    throw Error(
      'Visual logic is paused while its generated source is overridden. Keep that source, or explicitly return to generated HaloScript before changing connections.',
    );
  if (
    !logic.triggers.some((t) => t.id === triggerId) ||
    !doc.placements.some((p) => p.id === targetId && p.tagClass === 'mach')
  )
    throw Error('Choose an existing trigger volume and a device-machine placement.');
  if (!Number.isFinite(position) || position < 0 || position > 1)
    throw Error('Device position must be between closed (0) and open (1).');
  if (!logic.devices.some((d) => d.placementId === targetId))
    logic.devices.push({ placementId: targetId, initialPosition: 0, powered: true });
  logic.rules.push({
    id: crypto.randomUUID(),
    name: `${kind === 'enter' ? 'Enter' : 'Leave'} → ${position === 1 ? 'open' : 'close'} door`,
    enabled: true,
    once: false,
    event: { kind, triggerId },
    actions: [{ kind: 'devicePosition', targetId, value: position }],
  });
  return { ...doc, logic };
}
/** Seat only existing native AI. Spawning stays with its encounter/mission owner. */
/** Match the native build's case-sensitive substring and reservation rules. */
export function passengerSeatIssue(labels:readonly string[],drivers:readonly string[]|null,seat:string){
  const key=seat.toLowerCase();
  if(!seat.trim()||!labels.includes(seat)||labels.some(s=>s!==seat&&s.toLowerCase().includes(key)))
    return 'Choose a full passenger label that matches only one seat type.';
  if(!drivers)return 'Driver seats could not be checked. Choose a different vehicle or leave the crew aboard.';
  return drivers.some(s=>s.toLowerCase()===key)?'Drivers must stay aboard. Choose a passenger seat.':'';
}

export function crewSeatReview(labels:readonly string[],seat:string,group:FightGroup|undefined,
  vehicleId:string,rules:readonly LogicRule[],editing?:{ruleId:string;step:number}){
  const required=group?Math.max(fightCounts(group).normal,fightCounts(group).insane):0;
  const matches=seat.trim()?labels.filter(label=>label.includes(seat)):[];
  const owners=new Set<string>();
  for(const rule of rules)if(rule.enabled)rule.actions.forEach((step,index)=>{
    if(editing?.ruleId===rule.id&&editing.step===index)return;
    if(step.kind==='aiVehicleLoad'&&step.targetId===vehicleId&&step.seat.trim()&&matches.some(label=>label.includes(step.seat)))
      owners.add(step.encounterName);
  });
  const issue=!/^[\x20-\x7e]{1,31}$/.test(seat)||!seat.trim()||/["\\]/.test(seat)?'Choose a printable seat label without quotes or backslashes.':
    owners.size?'Reserved by '+[...owners].join(', '):
    !matches.length?'No matching seat':
    group&&!eligibleCrew(group)?'Choose a crew with actors on both difficulties':
    matches.length<required?'Needs '+required+' seats':'';
  return {count:matches.length,required,issue};
}

export function eligibleCrew(group:NonNullable<QuickForgeDocument['campaignEncounters']>[number]){
  const count=group.count??1, normal=group.difficulty?.normal??count, insane=group.difficulty?.insane??count;
  return /^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(group.name)&&count>=1&&count<=32&&
    Math.min(normal,insane)>=1&&Math.max(normal,insane)<=count;
}

export function connectVehicleCrew(doc:QuickForgeDocument,targetId:string,encounterName:string,seat:string,event:LogicEvent={kind:'timer',seconds:.1},spawn=false,unloadAt?:string,minimumRideSeconds=0):QuickForgeDocument {
 const logic=logicDocument(doc),vehicle=doc.placements.find(p=>p.id===targetId&&p.tagClass==='vehi');
 if(doc.native||doc.gameMode!=='campaign'||!['haloCustomEdition','chupathingyCe','mccSteam'].includes(doc.runtimeId)||logic.manualSource!=null)
  throw Error('AI seating needs editable Campaign source and generated Logic / Events. Keep native/manual source in its existing workflow.');
 if(!vehicle||vehicle.locked||!vehicle.nativeName)throw Error('Choose an unlocked vehicle with a unique native scenario name first.');
 if(!/^[\x20-\x7e]{1,31}$/.test(seat)||!seat.trim()||/["\\]/.test(seat))throw Error('Seat text must match the native vehicle label:1–31 printable ASCII characters without quotes or backslashes. Inspect Native vehicle seats; the build verifies available matching seats.');
 const group=doc.campaignEncounters?.find(group=>group.name===encounterName);
 if(!group||!eligibleCrew(group))
  throw Error('Choose an authored campaign encounter with at least one actor on every difficulty. Its existing startup flag or mission still owns creation.');
 if(logic.rules.length>=32)throw Error('Native logic supports at most32 connections.');
 if(logic.rules.some(rule=>rule.enabled&&rule.actions.some(a=>a.kind==='aiVehicleLoad'&&a.encounterName===encounterName)))throw Error('This encounter already has an enabled seating owner. Disable or edit that connection first.');
 if(event.kind==='timer'?(!Number.isFinite(event.seconds)||event.seconds<0||event.seconds>3600):!('triggerId' in event)||!logic.triggers.some(t=>t.id===event.triggerId))throw Error('Choose an existing trigger or a finite startup delay within one hour.');
 const actions:LogicAction[]=[];
 if(spawn){
   if(group.startActive||group.spawner?.minimum||group.spawner?.respawnSeconds)
     throw Error('This group already starts automatically. Use the existing crew.');
   const owner=logic.rules.find(r=>r.enabled&&r.actions.some(a=>
     (a.kind==='aiPlace'||a.kind==='timedEncounter')&&actionGroups(a).includes(encounterName)));
   if(owner)throw Error('“'+owner.name+'” already spawns this crew. Use the existing crew.');
   actions.push({kind:'aiPlace',encounterName});
 }
 if(unloadAt&&!logic.triggers.some(t=>t.id===unloadAt))throw Error('Select an existing passenger drop-off area.');
 if(!Number.isFinite(minimumRideSeconds)||minimumRideSeconds<0||minimumRideSeconds>3600||(!unloadAt&&minimumRideSeconds))
   throw Error('Choose a drop-off area and a minimum ride time from 0 to 3600 seconds.');
 actions.push({kind:'aiVehicleLoad',targetId,encounterName,seat,...unloadAt?{unloadAt}:{},...minimumRideSeconds?{minimumRideSeconds}:{}});
 logic.rules.push({id:crypto.randomUUID(),name:'Seat '+encounterName+' in '+vehicle.name,enabled:true,once:true,event,actions});
 return {...doc,logic};
}
/** Explicit template reuse. Clone the complete self-contained behavior with
 * new trigger/rule identities; never share hidden bindings between instances. */
export function copyDeviceBehavior(
  doc: QuickForgeDocument,
  fromId: string,
  toId: string,
): { document: QuickForgeDocument; triggerIds: string[] } {
  const logic = logicDocument(doc);
  if (logic.manualSource != null)
    throw Error(
      'Behavior copying requires generated logic. Handwritten source cannot be safely rebound automatically.',
    );
  const from = doc.placements.find((p) => p.id === fromId && p.tagClass === 'mach');
  const to = doc.placements.find((p) => p.id === toId && p.tagClass === 'mach');
  const binding = logic.devices.find((d) => d.placementId === fromId);
  if (!from || !to || fromId === toId || !binding)
    throw Error('Choose two different placed devices and a source with configured behavior.');
  if (to.locked) throw Error('Unlock the destination device before copying its behavior.');
  if(binding.positionControlId||logic.devices.some(device=>device.placementId===toId&&device.positionControlId))
    throw Error('Disconnect shared switch wiring before copying the machine’s scripted behavior.');
  if ([from, to].some((p) => Math.abs(p.rotation[0]) > 0.00001 || Math.abs(p.rotation[1]) > 0.00001))
    throw Error(
      'Automatic trigger copying currently supports yaw-only devices. Rebind tilted devices manually.',
    );
  const related = (r: LogicRule, id: string) =>
    r.actions.some((a) => 'targetId' in a && a.targetId === id) || r.condition?.targetId === id;
  const rules = logic.rules.filter((r) => related(r, fromId));
  if (!rules.length) throw Error('The source device has no behavior to copy.');
  if (logic.rules.some((r) => related(r, toId)))
    throw Error('The destination already has behavior. Its existing connections were preserved.');
  if (
    rules.some(
      (r) =>
        'targetId' in r.event ||
        r.actions.some((a) => a.kind !== 'delay' && (!('targetId' in a) || a.targetId !== fromId)) ||
        (r.condition && r.condition.targetId !== fromId),
    )
  )
    throw Error(
      'This setup controls another device. Copying it requires explicit rebinding; no connection was dropped.',
    );
  const ids = new Set(rules.flatMap((r) => 'triggerId' in r.event ? [r.event.triggerId] : []));
  const sourceTriggers = [...ids].map((id) => logic.triggers.find((t) => t.id === id));
  if (sourceTriggers.some((t) => !t)) throw Error('A source trigger is missing; repair it before copying.');
  if (
    logic.triggers.length + ids.size > 64 ||
    logic.rules.length + rules.length > 32 ||
    (!logic.devices.some((d) => d.placementId === toId) && logic.devices.length >= 64)
  )
    throw Error('Copying this setup would exceed the supported native logic budget.');
  const remap = new Map<string, string>();
  const angle = to.rotation[2] - from.rotation[2],
    c = Math.cos(angle),
    s = Math.sin(angle);
  for (const trigger of sourceTriggers) {
    const t = trigger!;
    const id = crypto.randomUUID(),
      x = t.position[0] - from.position[0],
      y = t.position[1] - from.position[1];
    remap.set(t.id, id);
    logic.triggers.push({
      ...structuredClone(t),
      nativeName: undefined,
      id,
      name: `${t.name} · ${to.name}`.slice(0, 160),
      position: [
        to.position[0] + c * x - s * y,
        to.position[1] + s * x + c * y,
        to.position[2] + t.position[2] - from.position[2],
      ],
      rotation: [0, 0, Math.atan2(Math.sin(t.rotation[2] + angle), Math.cos(t.rotation[2] + angle))],
      locked: false,
    });
  }
  const targetNativeName=logic.devices.find(d=>d.placementId===toId)?.nativeName;
  logic.devices = logic.devices.filter((d) => d.placementId !== toId);
  logic.devices.push({ ...binding, nativeName: targetNativeName, placementId: toId });
  for (const rule of rules)
    logic.rules.push({
      ...structuredClone(rule),
      id: crypto.randomUUID(),
      name: `${rule.name} · ${to.name}`.slice(0, 160),
      event:
        'triggerId' in rule.event
          ? { ...rule.event, triggerId: remap.get(rule.event.triggerId)! }
          : { ...rule.event },
      actions: rule.actions.map((a) => 'targetId' in a ? { ...a, targetId: toId } : { ...a }),
      condition: rule.condition ? { ...rule.condition, targetId: toId } : undefined,
    });
  return { document: { ...doc, logic }, triggerIds: [...remap.values()] };
}
/** Import exact source text, without stripping comments, BOMs or line endings.
 * The file picker checks bytes before decoding; native compilation owns syntax. */
export function addHandwrittenSource(
  doc: QuickForgeDocument,
  filename: string,
  content: string,
): QuickForgeDocument {
  const logic = logicDocument(doc),
    modules = logic.handwrittenSources ?? [];
  const stem = filename.endsWith('.hsc') ? filename.slice(0, -4) : '';
  if (
    !stem.length ||
    stem.length > 31 ||
    /[\x00-\x1f\x7f-\uffff<>:"/\\|?*]/.test(filename) ||
    /^(gs_logic|global_scripts)\.hsc$/i.test(filename) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)
  )
    throw Error(
      'Use a plain ASCII .hsc filename with a native name of 1–31 characters. Generated names and Windows device names are reserved.',
    );
  if (modules.some((m) => m.filename.toLowerCase() === filename.toLowerCase()))
    throw Error('That source filename already exists; its original text was preserved.');
  const sourceLimit = doc.runtimeId === 'mccSteam' ? 1024 * 1024 : 256 * 1024;
  const moduleLimit = doc.runtimeId === 'mccSteam' ? 14 : 7;
  if (
    modules.length >= moduleLimit ||
    !content.length ||
    content.length > sourceLimit ||
    /[^\x01-\x7f]/.test(content)
  )
    throw Error(
      `Import ASCII HaloScript within ${sourceLimit / 1024} KiB, with at most ${moduleLimit} additional modules for this target. Global sources also count toward native limits.`,
    );
  logic.handwrittenSources = [...modules, { filename, content }];
  return { ...doc, logic };
}
export function setConquest(doc:QuickForgeDocument,enabled:boolean):QuickForgeDocument {
  const review=conquestReview(doc);
  if(review.enabled===enabled)return doc;
  if(enabled){
    if(review.problem)throw Error(review.problem);
    return addHandwrittenSource(doc,conquestMarker.filename,conquestMarker.content);
  }
  const logic=logicDocument(doc);
  if(logic.rules.some(rule=>rule.event.kind==='conquest'||rule.actions.some(a=>a.kind==='hillLock'||a.kind==='awardTicket')))throw Error('Change or remove the Conquest events, ticket rewards and hill locks in Logic / Events before removing the marker.');
  logic.handwrittenSources=logic.handwrittenSources?.filter(s=>
    s.filename!==conquestMarker.filename||s.content!==conquestMarker.content);
  return {...doc,logic};
}
export function centerDoorTrigger(
  doc: QuickForgeDocument,
  triggerId: string,
  targetId: string,
): QuickForgeDocument {
  const logic = logicDocument(doc),
    trigger = logic.triggers.find((t) => t.id === triggerId),
    door = doc.placements.find((p) => p.id === targetId && p.tagClass === 'mach');
  if (!trigger || !door) throw Error('Choose an existing trigger and door first.');
  if (trigger.locked) throw Error('Unlock the trigger before centering it.');
  trigger.position = [door.position[0], door.position[1], door.position[2] + 1.5];
  trigger.rotation = [0, 0, door.rotation[2]];
  trigger.dimensions = [6, 3, 3];
  return { ...doc, logic };
}
export function removeLogicReferences(
  doc: QuickForgeDocument,
  removed: Set<string>,
): NativeLogicDocument | undefined {
  if (!doc.logic) return undefined;
  return {
    ...doc.logic,
    triggers: doc.logic.triggers.filter((t) => !removed.has(t.id)),
    devices: doc.logic.devices.filter((d) => !removed.has(d.placementId)).map(device=>{
      if(!device.positionControlId||!removed.has(device.positionControlId))return device;
      const detached={...device};
      delete detached.positionControlId;
      return detached;
    }),
    rules: doc.logic.rules.map(rule=>{
      if(simpleWaveDoors(rule))return {...rule,actions:rule.actions.filter(a=>a.kind!=='devicePosition'||!removed.has(a.targetId))};
      if(!rule.actions.some(a=>a.kind==='releaseSupplies'&&removed.has(a.targetId))||(!readCampaignFight(rule)&&!simpleWaveSupplies(rule)))return rule;
      // Retain the fight or other supplies when one pickup is deleted.
      return {...rule,actions:rule.actions.filter(a=>a.kind!=='releaseSupplies'||!removed.has(a.targetId))};
    }).filter(
      (r) =>
        (r.actions.length>0||(!simpleWaveSupplies(r)&&!simpleWaveDoors(r)))&&
        !('triggerId' in r.event && removed.has(r.event.triggerId)) &&
        !('targetId' in r.event && removed.has(r.event.targetId)) &&
        !r.actions.some(a=>a.kind==='waitForArea'&&removed.has(a.triggerId)) &&
        !r.actions.some(a=>a.kind==='aiVehicleLoad'&&a.unloadAt&&removed.has(a.unloadAt)) &&
        !r.actions.some((a) => 'targetId' in a && removed.has(a.targetId)) &&
        !(r.condition && removed.has(r.condition.targetId)),
    ),
  };
}
export type DeviceLinks=Pick<NativeLogicDocument,'devices'|'rules'>&{omitted:number};

function circuitNames(r:LogicRule){
  const names=new Set<string>();
  if(r.branch)names.add(r.branch.name);
  if(r.event.kind==='variable')names.add(r.event.name);
  for(const a of r.actions)if(a.kind==='setVariable'||a.kind==='changeVariable'||a.kind==='waitForVariable')names.add(a.name);
  return names;
}

// A timer may initialize a counter without touching a device. Carry its entire
// connected group or none of it, preserving the source execution order.
function circuitGroups(rules:LogicRule[]){
  const byName=new Map<string,LogicRule[]>();
  for(const rule of rules)for(const name of circuitNames(rule)){
    const list=byName.get(name)??[];
    list.push(rule);byName.set(name,list);
  }
  const remaining=new Set(rules),groups:LogicRule[][]=[];
  for(const root of rules){
    if(!remaining.delete(root))continue;
    const group=[root];
    for(const rule of group)for(const name of circuitNames(rule)){
      for(const peer of byName.get(name)??[])if(remaining.delete(peer))group.push(peer);
      byName.delete(name);
    }
    groups.push(group);
  }
  return groups;
}

function pickupIds(nodes:ForgeNode[]){
  return new Set(nodes.filter(n=>n.type==='placement'&&(n.value.tagClass==='weap'||n.value.tagClass==='eqip')).map(n=>n.value.id));
}

function localDeviceRule(r:LogicRule,triggers:Set<string>,bound:Set<string>,vehicles:Set<string>,pickups:Set<string>){
  const unit=(n:number)=>Number.isFinite(n)&&n>=0&&n<=1;
  const seconds=(n:number)=>Number.isFinite(n)&&n>=0&&n<=3600;
  const short=(n:number)=>Number.isInteger(n)&&n>=-32768&&n<=32767;
  const validName=(name:string)=>typeof name==='string'&&name.trim()===name&&!sequenceTextIssue('variable',name);
  const comparison=(v:unknown)=>['atLeast','above','equal','notEqual','below','atMost'].some(c=>c===v);
  const e=r.event,b=r.branch;
  return typeof r.name==='string'&&!sequenceTextIssue('sequence',r.name)&&typeof r.enabled==='boolean'&&typeof r.once==='boolean'&&
    Array.isArray(r.actions)&&r.actions.length>0&&r.actions.length<=16&&
    (!b||validName(b.name)&&comparison(b.comparison)&&short(b.value)&&
      (b.otherwiseFrom===undefined||Number.isInteger(b.otherwiseFrom)&&b.otherwiseFrom>0&&b.otherwiseFrom<r.actions.length))&&
    (e.kind==='survivalEnded'?r.once&&typeof e.victory==='boolean':e.kind==='waveCleared'?r.once&&Number.isInteger(e.wave)&&e.wave>=1&&e.wave<=32&&
      Number.isInteger(e.round??1)&&(e.round??1)>=1&&(e.round??1)<=32:
      e.kind==='timer'?seconds(e.seconds)&&(r.once||e.seconds>=1/30):e.kind==='vehicleOccupied'||e.kind==='vehicleEmpty'?vehicles.has(e.targetId):e.kind==='variable'?validName(e.name)&&short(e.atLeast)&&(e.comparison===undefined||comparison(e.comparison)):
      (e.kind==='enter'||e.kind==='exit')&&triggers.has(e.triggerId))&&
    (r.condition==null||bound.has(r.condition.targetId)&&unit(r.condition.atLeast))&&
    r.actions.every(a=>{
      switch(a.kind){
        case 'releaseSupplies':return (e.kind==='waveCleared'||(e.kind==='survivalEnded'&&e.victory))&&pickups.has(a.targetId);
        case 'delay':return seconds(a.seconds);
        case 'devicePosition':case 'devicePower':return bound.has(a.targetId)&&unit(a.value);
        case 'waitForArea':return triggers.has(a.triggerId);
        case 'setVariable':case 'changeVariable':return validName(a.name)&&short(a.number)&&
          (a.kind==='setVariable'||a.number!==0&&a.number!==-32768);
        case 'waitForVariable':return validName(a.name)&&short(a.atLeast)&&(a.comparison===undefined||comparison(a.comparison));
        default:return false;
      }
    });
}

/** Only self-contained visual device sequences belong to a copied set.
 * Never carry source scripts, native names or links back into the old map. */
export function collectDeviceLinks(doc:Pick<QuickForgeDocument,'logic'|'native'>,nodes:ForgeNode[]):DeviceLinks|undefined{
  const logic=doc.logic;
  if(!logic)return;
  const vehicles=new Set(nodes.filter(n=>n.type==='placement'&&n.value.tagClass==='vehi').map(n=>n.value.id));
  const selected=new Set(nodes.filter(n=>n.type==='trigger'||(n.type==='placement'&&
    (n.value.tagClass==='mach'||n.value.tagClass==='ctrl'||n.value.tagClass==='vehi'))).map(n=>n.value.id));
  const pickups=pickupIds(nodes);
  for(const id of pickups)selected.add(id);
  if(!selected.size)return;
  const links:DeviceLinks={devices:[],rules:[],omitted:0};
  const bound=new Set(logic.devices.filter(d=>selected.has(d.placementId)&&
    !d.nativeName?.startsWith('extraction_')).map(d=>d.placementId));
  for(const d of logic.devices){
    const control=d.positionControlId;
    if(!bound.has(d.placementId)){
      if(selected.has(d.placementId)||(control&&selected.has(control)))links.omitted++;
      continue;
    }
    if(control&&!bound.has(control))links.omitted++;
    links.devices.push({placementId:d.placementId,initialPosition:d.initialPosition,powered:d.powered,
      ...(control&&bound.has(control)?{positionControlId:control}:{})});
  }
  const triggers=new Set(nodes.filter(n=>n.type==='trigger').map(n=>n.value.id));
  const kept=new Set<LogicRule>();
  // The timeline packs independent doors or pickups together to save script slots.
  // Split those batches by selection, never split an authored sequence.
  const rules=logic.rules.map(rule=>simpleWaveDoors(rule)
    ?{...rule,actions:rule.actions.filter(a=>a.kind==='devicePosition'&&bound.has(a.targetId))}:simpleWaveSupplies(rule)
    ?{...rule,actions:rule.actions.filter(a=>a.kind==='releaseSupplies'&&pickups.has(a.targetId))}:rule);
  for(const group of circuitGroups(rules)){
    if(!group.some(rule=>[...selected].some(id=>referencesLogicTarget(rule,id))))continue;
    if(!group.every(rule=>localDeviceRule(rule,triggers,bound,vehicles,pickups))||variableSequenceIssue(group)){
      links.omitted+=group.length;
      continue;
    }
    for(const rule of group)kept.add(rule);
  }
  links.rules=structuredClone(rules.filter(rule=>kept.has(rule)));
  if(!links.devices.length&&!links.rules.length&&!links.omitted)return;
  if(doc.native||logic.manualSource!=null)return {devices:[],rules:[],omitted:links.omitted+links.devices.length+links.rules.length};
  return links;
}

export function validateDeviceLinks(links:DeviceLinks,nodes:ForgeNode[]){
  const unit=(n:number)=>Number.isFinite(n)&&n>=0&&n<=1;
  const triggers=new Set<string>(),devices=new Map<string,string>(),bound=new Set<string>(),vehicles=new Set<string>();
  for(const n of nodes){
    if(n.type==='trigger')triggers.add(n.value.id);
    if(n.type==='placement'&&n.value.tagClass==='vehi')vehicles.add(n.value.id);
    if(n.type==='placement'&&['mach','ctrl'].includes(n.value.tagClass))devices.set(n.value.id,n.value.tagClass);
  }
  if(!Array.isArray(links.devices)||links.devices.length>64||!Array.isArray(links.rules)||links.rules.length>32||
    !Number.isSafeInteger(links.omitted)||links.omitted<0)throw Error('Invalid copied device setup.');
  for(const d of links.devices){
    if(!devices.has(d.placementId)||bound.has(d.placementId)||d.nativeName!=null||
      typeof d.powered!=='boolean'||!unit(d.initialPosition))throw Error('Invalid copied device settings.');
    bound.add(d.placementId);
  }
  for(const d of links.devices)if(d.positionControlId!=null&&
    (devices.get(d.placementId)!=='mach'||devices.get(d.positionControlId)!=='ctrl'||!bound.has(d.positionControlId)))
    throw Error('Include the switch with its machine.');
  const pickups=pickupIds(nodes);
  if(!links.rules.every(r=>localDeviceRule(r,triggers,bound,vehicles,pickups))||variableSequenceIssue(links.rules)||
    circuitGroups(links.rules).some(group=>!group.some(r=>[...bound,...triggers,...vehicles,...pickups].some(id=>referencesLogicTarget(r,id)))))
    throw Error('A copied connection is incomplete or unsupported.');
  for(const rule of links.rules)for(const a of rule.actions)
    if(a.kind==='releaseSupplies'&&!pickups.delete(a.targetId))throw Error('Only one release is allowed per copied pickup.');
}

export type WaveSlot={round:number;wave:number};
export type WaveTargets=ReadonlyMap<string,WaveSlot>;
export function copiedWaveSlots(links?:DeviceLinks){
  const slots=new Map<string,WaveSlot>();
  for(const {event:e} of links?.rules??[])if(e.kind==='waveCleared')
    slots.set((e.round??1)+':'+e.wave,{round:e.round??1,wave:e.wave});
  return slots;
}

export function retargetWaves(links:DeviceLinks,targets?:WaveTargets):DeviceLinks{
  if(!targets?.size)return links;
  return {...links,rules:links.rules.map(rule=>{
    const e=rule.event;
    if(e.kind!=='waveCleared')return rule;
    const slot=targets.get((e.round??1)+':'+e.wave);
    if(!slot)return rule;
    const {wave,round}=slot;
    return {...rule,event:{kind:'waveCleared' as const,wave,...(round===1?{}:{round})}};
  })};
}

export function pasteWiringIssue(doc:QuickForgeDocument,links?:DeviceLinks,project?:Pick<import('./types').Project,'firefight'>){
  if(!links||(!links.rules.length&&!links.devices.length))return '';
  if(doc.native||doc.logic?.manualSource!=null)return 'Use an editable level with visual events or paste without connections.';
  if(links.rules.some(r=>r.event.kind==='survivalEnded')){
    if(!['firefight','zombie'].includes(doc.gameMode))return 'Survival outcomes need Firefight or Zombie Survival. Paste without connections to keep only the objects.';
    if(project&&!project.firefight)return 'Set up survival rules first or paste without connections.';
  }
  for(const {round,wave} of copiedWaveSlots(links).values()){
    if(!Number.isInteger(round)||!Number.isInteger(wave)||round<1||wave<1||round>32||wave>32)
      return 'Choose a native round and wave from 1 to 32.';
    if(!['firefight','zombie'].includes(doc.gameMode))return 'Wave events need Firefight or Zombie Survival. Paste without connections to keep only the objects.';
    if(project&&!project.firefight)return 'Set up waves in Firefight rules or paste without connections.';
    if(project?.firefight&&(round>project.firefight.rounds||wave>project.firefight.waves.length))
      return 'Round '+round+', wave '+wave+' is missing. Choose an existing round and wave.';
  }
  if(doc.gameMode!=='campaign'&&links.rules.some(r=>r.actions.some(a=>a.kind==='waitForArea')))
    return 'Waiting for an area requires a campaign. Paste without connections or choose a campaign.';
  if((doc.logic?.devices.length??0)+links.devices.length>64||(doc.logic?.rules.length??0)+links.rules.length>32)
    return 'The level supports 64 devices and 32 sequences. Free space or paste without connections.';
  const vehicles=new Set(links.rules.flatMap(r=>'targetId' in r.event?[r.event.targetId]:[]));
  if(vehicles.size&&doc.gameMode!=='campaign')return 'Vehicle connections require a campaign. Paste without connections or choose a campaign.';
  const supplies=links.rules.reduce((n,r)=>n+(r.enabled?r.actions.filter(a=>a.kind==='releaseSupplies').length:0),0);
  if(logicNameCount(doc)+links.devices.length+vehicles.size+supplies>512)return 'This would exceed 512 named objects. Paste without connections or remove unused names.';
  return '';
}

export function attachDeviceLinks(doc:QuickForgeDocument,links:DeviceLinks,nodes:ForgeNode[],ids:string[]){
  const issue=pasteWiringIssue(doc,links);
  if(issue)throw Error(issue);
  validateDeviceLinks(links,nodes);
  const remap=new Map(nodes.map((n,i)=>[n.value.id,ids[i]]));
  const local=(id:string)=>{
    const value=remap.get(id);
    if(!value)throw Error('A connected object was not pasted. Copy the full selection again.');
    return value;
  };
  let target=doc;
  const eventVehicles=new Set(links.rules.flatMap(({event})=>event.kind==='vehicleOccupied'||event.kind==='vehicleEmpty'?[event.targetId]:[]));
  for(const id of eventVehicles)target=nameEventVehicle(target,local(id));
  const logic=logicDocument(target);
  for(const d of links.devices)logic.devices.push({placementId:local(d.placementId),powered:d.powered,initialPosition:d.initialPosition,
    ...(d.positionControlId?{positionControlId:local(d.positionControlId)}:{})});
  const reserved=new Set([...logic.rules,...links.rules].flatMap(r=>[...circuitNames(r)]));
  const copies=new Map<string,string>();
  const counter=(source:string)=>{
    const found=copies.get(source);
    if(found)return found;
    let index=1,name:string;
    do{
      const suffix=' copy '+index++;
      let base=Array.from(source);
      while(sequenceTextIssue('variable',base.join('')+suffix))base.pop();
      name=base.join('')+suffix;
    }while(reserved.has(name));
    reserved.add(name);copies.set(source,name);
    return name;
  };
  for(const r of links.rules){
    const e=r.event,b=r.branch;
    if(e.kind!=='timer'&&e.kind!=='enter'&&e.kind!=='exit'&&e.kind!=='variable'&&e.kind!=='vehicleOccupied'&&e.kind!=='vehicleEmpty'&&e.kind!=='waveCleared'&&e.kind!=='survivalEnded')throw Error('Unsupported copied event.');
    logic.rules.push({id:(simpleWaveSupplies(r)?'wave-supply-':simpleWaveDoors(r)?'wave-door-':'')+crypto.randomUUID(),name:r.name,enabled:r.enabled,once:r.once,
      event:e.kind==='survivalEnded'?{kind:e.kind,victory:e.victory}:e.kind==='waveCleared'?{kind:e.kind,wave:e.wave,...(e.round?{round:e.round}:{})}:
        'targetId' in e?{kind:e.kind,targetId:local(e.targetId)}:e.kind==='timer'?{kind:e.kind,seconds:e.seconds}:e.kind==='variable'?
        {kind:e.kind,name:counter(e.name),atLeast:e.atLeast,comparison:e.comparison}:{kind:e.kind,triggerId:local(e.triggerId)},
      ...(b?{branch:{name:counter(b.name),comparison:b.comparison,value:b.value,otherwiseFrom:b.otherwiseFrom}}:{}),
      ...(r.condition?{condition:{targetId:local(r.condition.targetId),atLeast:r.condition.atLeast}}:{}),
      actions:r.actions.map(a=>{
        if(a.kind==='releaseSupplies')return {kind:a.kind,targetId:local(a.targetId)};
        if(a.kind==='delay')return {kind:a.kind,seconds:a.seconds};
        if(a.kind==='devicePower'||a.kind==='devicePosition')return {kind:a.kind,targetId:local(a.targetId),value:a.value};
        if(a.kind==='waitForArea')return {kind:a.kind,triggerId:local(a.triggerId)};
        if(a.kind==='waitForVariable')return {kind:a.kind,name:counter(a.name),atLeast:a.atLeast,comparison:a.comparison};
        if(a.kind==='setVariable'||a.kind==='changeVariable')return {kind:a.kind,name:counter(a.name),number:a.number};
        throw Error('Unsupported copied action.');
      })});
  }
  const next={...target,logic};
  return next;
}

export function referencesLogicTarget(rule:LogicRule,id:string):boolean {
  return rule.condition?.targetId===id ||
    ('triggerId' in rule.event && rule.event.triggerId===id) ||
    ('targetId' in rule.event && rule.event.targetId===id) ||
    rule.actions.some(action=>action.kind==='waitForArea'?action.triggerId===id:
      (action.kind==='aiVehicleLoad'&&action.unloadAt===id)||('targetId' in action&&action.targetId===id));
}

// The object filter only changes what the creator sees. Ownership is level-wide.
// Compose ordinary editable steps so save, undo and the native compiler share one representation.
export function removeSequenceStep(rule:LogicRule,index:number):LogicRule {
  const split=rule.branch?.otherwiseFrom;
  if(rule.actions.length<=1||index<0||index>=rule.actions.length||(split===1&&index===0))return rule;
  const actions=rule.actions.filter((_,i)=>i!==index);
  if(!rule.branch||split===undefined)return {...rule,actions};
  const otherwiseFrom=index<split?split-1:split===actions.length?undefined:split;
  return {...rule,actions,branch:{...rule.branch,otherwiseFrom}};
}

export function checkpointAfterFight(rule:LogicRule,index:number,otherTimer:boolean) {
  const step=rule.actions[index];
  if(step?.kind!=='aiPlace'&&step?.kind!=='timedEncounter'&&step?.kind!=='waitForEncounterClear')return null;
  const split=rule.branch?.otherwiseFrom;
  const inFirst=split!==undefined&&index<split;
  const end=inFirst?split:rule.actions.length;
  const insert:LogicAction[]=[];
  if(step.kind==='aiPlace'){
    // Offer the shortcut at the existing wait instead. Moving it might skip scripted combat.
    if(rule.actions.slice(index+1,end).some(a=>a.kind==='waitForEncounterClear'&&a.encounterName===step.encounterName))return null;
    insert.push({kind:'waitForEncounterClear',encounterName:step.encounterName});
  }
  const next=index+1<end?rule.actions[index+1]:undefined;
  if(next?.kind==='timedEncounter'||next?.kind==='saveAndWait'||next?.kind==='checkpoint'){
    if(!insert.length)return null;
  }else insert.push({kind:'saveAndWait'});
  const extra=rule.actions.length+insert.length-sequenceStepLimit;
  const issue=otherTimer?'Keep checkpoints in the sequence with the timed encounter.':
    extra>0?'Free '+extra+(extra===1?' step':' steps')+' to save after this fight.':'';
  const actions=[...rule.actions];
  actions.splice(index+1,0,...insert);
  return {issue,actions,branch:inFirst&&rule.branch?{...rule.branch,otherwiseFrom:split+insert.length}:rule.branch};
}

export function reservedSequenceTargets(rules:readonly LogicRule[], current:LogicRule, index:number) {
  const supplies=new Set<string>(), crews=new Set<string>();
  const timed=new Set<string>(),spawns=new Set<string>();
  let otherTimer=false,otherSave=false;
  for(const rule of rules){
    if(!rule.enabled && rule.id!==current.id) continue;
    rule.actions.forEach((step,i)=>{
      if(rule.id===current.id && i===index)return;
      if(step.kind==='timedEncounter'||step.kind==='aiPlace')spawns.add(step.encounterName);
      if(step.kind==='timedEncounter')for(const name of actionGroups(step)){spawns.add(name);timed.add(name);}
      if(rule.id!==current.id){
        if(step.kind==='timedEncounter')otherTimer=true;
        if(step.kind==='saveAndWait'||step.kind==='checkpoint'||step.kind==='timedEncounter')otherSave=true;
      }
      if(step.kind==='releaseSupplies')supplies.add(step.targetId);
      if(step.kind==='aiVehicleLoad')crews.add(step.encounterName);
    });
  }
  return {supplies,crews,timed,spawns,otherTimer,otherSave};
}

export function sequenceTextIssue(kind:'sequence'|'variable'|'objective',value:string){
  const field=kind==='objective'?'objective':kind+' name';
  if(!value.trim())return kind==='objective'?'Enter an objective.':'Enter a '+field+'.';
  if(/\p{Cc}/u.test(value))return 'Remove control characters from the '+field+'.';
  if(kind==='objective')return value.includes('%')?'Write “percent” instead of % in the objective.':
    value.length>254?'Keep the objective within 254 characters.':'';
  const limit=kind==='sequence'?160:128;
  return new TextEncoder().encode(value).length>limit?'Shorten the '+field+' to fit the map.':'';
}

export function sequenceVariables(rules:readonly LogicRule[]){
  return [...new Set(rules.filter(r=>r.enabled).flatMap(r=>r.actions.flatMap(a=>
    (a.kind==='setVariable'||a.kind==='changeVariable')&&a.name.trim()?[a.name]:[])))];
}

// Called only on the cloned logic document. Other writers keep ownership of a
// shared counter. When its sole writer moves, carry its readers in the same edit.
export function renameSequenceWriter(rules:LogicRule[],id:string,index:number,name:string){
  const owner=rules.find(r=>r.id===id),writer=owner?.actions[index];
  if(!owner||!writer||(writer.kind!=='setVariable'&&writer.kind!=='changeVariable'))return;
  const previous=writer.name;
  writer.name=name;
  if(!owner.enabled||previous===name||sequenceVariables(rules).includes(previous))return;
  for(const rule of rules){
    if(rule.branch?.name===previous)rule.branch.name=name;
    if(rule.event.kind==='variable'&&rule.event.name===previous)rule.event.name=name;
    for(const step of rule.actions)if(step.kind==='waitForVariable'&&step.name===previous)step.name=name;
  }
}

export function variableSequenceIssue(rules:readonly LogicRule[]){
  const names=new Set(sequenceVariables(rules));
  for(const rule of rules){
    if(!rule.enabled)continue;
    const missing=rule.branch&&!names.has(rule.branch.name)?rule.branch:
      rule.event.kind==='variable'&&!names.has(rule.event.name)?rule.event:
      rule.actions.find(a=>a.kind==='waitForVariable'&&!names.has(a.name));
    if(missing&&'name' in missing)return '“'+rule.name+'” needs “'+missing.name+'”. Keep an enabled Set variable or Change variable step, or change the sequence that uses it first.';
  }
  return '';
}

// Check transitions such as enabling a duplicate before committing to the native undo journal.
export function campaignSequenceIssue(rules:readonly LogicRule[],groups:NonNullable<QuickForgeDocument['campaignEncounters']>){
  for(const rule of rules){
    for(const [index,action] of rule.actions.entries()){
      if(action.kind==='finishMission'&&((index!==rule.actions.length-1&&index+1!==rule.branch?.otherwiseFrom)||!rule.once))return 'Keep Finish mission last in its path and enable Once.';
      const names=actionGroups(action);
      if(new Set(names).size!==names.length)return 'Choose each encounter only once in this fight.';
      for(const name of names){
        const group=groups.find(value=>value.name===name);
        if(!group)return 'Change the encounter in “'+rule.name+'” before removing or renaming its group.';
        if((action.kind==='timedEncounter'||action.kind==='aiPlace')&&group.startActive)
          return 'Remove the spawn step in “'+rule.name+'” before enabling this group at map start.';
      }
      if(action.kind==='timedEncounter'&&rule.enabled){
        const {missing}=fightPopulation(groups,names);
        if(missing)return '“'+rule.name+'” needs at least one enemy on '+missing+' for its timer. Raise a squad count or turn off Retry on timeout.';
        const {spawns,otherSave}=reservedSequenceTargets(rules,rule,index);
        for(const name of names)if(spawns.has(name))return 'Choose a different squad. Another step already spawns '+name+'.';
        if(otherSave)return 'Keep checkpoints in the timed sequence so that retries use the correct save.';
      }
    }
  }
  return '';
}

export function isLogicTarget(node: ForgeNode | null): boolean {
  return node?.type === 'trigger' || (node?.type === 'placement' && ['mach','ctrl','vehi'].includes(node.value.tagClass));
}
