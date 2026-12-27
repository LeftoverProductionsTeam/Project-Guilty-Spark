// Original Spark adapter for the integrated Forerunner host. Protocol references
// and upstream credits are in CONTRIBUTORS.md. This never writes a game cache.
export const COOP_DIFFICULTIES = ['easy','normal','hard','impossible'] as const;
export const COOP_LABELS = ['Easy','Normal','Heroic','Legendary'] as const;
export type CoopDifficulty = typeof COOP_DIFFICULTIES[number];
export interface CoopMission {
  id:string;
  level:string;
  difficulty?:CoopDifficulty;
  riding?:boolean;
}

export function supportsCoopRotation(value:unknown):boolean {
  if (!value || typeof value!=='object') return false;
  const v=value as Record<string,unknown>;
  return v.game==='halo1' && v.setting==='server.rotation' &&
    v.default_setting==='server.coop_difficulty' && v.environment==='HALO_SERVER_ROTATION' &&
    v.live_edit===false && Array.isArray(v.difficulty) && v.difficulty.length===4 &&
    COOP_DIFFICULTIES.every(name=>(v.difficulty as unknown[]).includes(name));
}

// Keep the level namespace. The same basename can exist on Xbox, CE and MCC.
export function validCoopLevel(value:unknown):value is string {
  if (typeof value!=='string'||value.length>127||/[^\x20-\x7e]|[,'";:*?<>|/]/.test(value)) return false;
  const [family,...parts]=value.split('\\');
  if (!parts.length||parts.some(p=>!p||p.trim()!==p||p.endsWith('.')||p.toLowerCase().endsWith('.map')) ||
    /^(?:ui|bitmaps|sounds|loc)$/i.test(parts.at(-1)!)) return false;
  if (family==='mcc_maps') return parts.length<=2 && value.length<=63;
  if (!/^[a-z0-9_-][a-z0-9_.-]*$/.test(parts[0])) return false;
  return family==='custom_maps' ? parts.length===1 :
    family==='levels' && parts.length===2 && parts[0]===parts[1];
}

function token(row:CoopMission) {
  return row.level+':coop'+(row.difficulty===undefined?'':'+difficulty='+row.difficulty)+
    (row.riding===undefined?'':'+riding='+row.riding);
}

export function coopRotationIssue(rows:CoopMission[]):string {
  if (!Array.isArray(rows)||rows.length>64) return 'Use up to 64 co-op missions.';
  const ids=new Set<string>();
  let bytes=0;
  for (const [index,row] of rows.entries()) {
    if (!row||typeof row.id!=='string'||!/^[A-Za-z0-9_-]{1,72}$/.test(row.id)||ids.has(row.id)||
        Object.keys(row).some(key=>!['id','level','difficulty','riding'].includes(key))||
        !validCoopLevel(row.level)||
        row.difficulty!==undefined&&!COOP_DIFFICULTIES.includes(row.difficulty)||
        row.riding!==undefined&&typeof row.riding!=='boolean') return 'Check co-op mission '+(index+1)+' and its rules.';
    ids.add(row.id);
    // All allowed characters are ASCII. Account for separators before export.
    const entry=token(row);
    bytes+=entry.length+(index?1:0);
    if (entry.length>255||bytes>4096) return 'The host cannot read a schedule this long. Remove a mission or use shorter level names.';
  }
  return '';
}

export function coopLevelLabel(level:string) {
  const [family,...path]=level.split('\\');
  if (family==='levels') return path[0]+' · Xbox';
  return path.join(' / ')+(family==='custom_maps'?' · Custom Edition':' · MCC');
}

// Only consume the campaign list. Ignore player names, settings and credentials.
// Duplicate identities, including case aliases, cannot identify a single mission.
export function coopHostLevels(data:unknown):string[] {
  const report=data as {ok?:unknown;campaigns?:unknown} | null;
  const rows=report?.campaigns;
  if (report?.ok!==true||!Array.isArray(rows)||rows.length>16384) throw Error('Choose the map list from the Forerunner host.');
  const unique=new Map<string,string|null>();
  for (const row of rows) {
    const level:unknown=row?.level;
    if (typeof level!=='string'||level.length>127) continue;
    const key=level.toLowerCase();
    const kind=key.startsWith('levels\\')?'xbox':key.startsWith('custom_maps\\')?'custom':'mcc';
    unique.set(key,!unique.has(key)&&row.kind===kind&&validCoopLevel(level)?level:null);
  }
  const levels=[...unique.values()].filter((x):x is string=>!!x).sort();
  if (!levels.length) throw Error('No unambiguous supported Halo 1 campaign missions were found in this list.');
  return levels;
}

const presetHeader="[server]\npublic = false\nlist_on_brokers = false\nrotation_fallback = false\nrotation = '";
export function coopPreset(rows:CoopMission[],levels:readonly string[]) {
  if (!rows.length) throw Error('Add at least one campaign mission.');
  const issue=coopRotationIssue(rows);
  if (issue) throw Error(issue);
  const names=new Set(levels);
  const missing=rows.find(row=>!names.has(row.level));
  if (missing) throw Error('Choose a listed replacement for '+coopLevelLabel(missing.level)+'.');
  // Dedicated host defaults to public. This new file is unlisted and never
  // enables hosting, asks for credentials or edits an existing configuration.
  const rotation=rows.map(token).join(',');
  return {stem:'spark-coop',text:presetHeader+rotation+"'\n"};
}

/** Import only the unlisted preset Spark writes. Never ingest a host config
 * (which may contain credentials) as project data or silently drop its keys. */
export function readCoopPreset(text:string, makeId:()=>string):CoopMission[] {
  const source=text.replaceAll('\r\n','\n');
  const mismatch='Choose a co-op preset exported by Spark. Full server settings cannot be imported.';
  if (!source.startsWith(presetHeader)||!source.endsWith("'\n")) throw Error(mismatch);
  const body=source.slice(presetHeader.length,-2);
  if (!body||body.length>4096) throw Error(mismatch);
  const rows=body.split(',').map(entry=>{
    const match=/^([^:]+):coop(?:\+difficulty=(easy|normal|hard|impossible))?(?:\+riding=(true|false))?$/.exec(entry);
    if (!match||!validCoopLevel(match[1])) throw Error(mismatch);
    const row:CoopMission={id:makeId(),level:match[1]};
    if (match[2]) row.difficulty=match[2] as CoopDifficulty;
    if (match[3]) row.riding=match[3]==='true';
    return row;
  });
  if (coopPreset(rows,rows.map(row=>row.level)).text!==source) throw Error(mismatch);
  return rows;
}

/** Optional readback from the integrated host's saved /api/rotation response.
 * A match covers the exported order and resolved overrides, never a live lobby. */
export function compareCoopSchedule(rows:CoopMission[],snapshot:unknown):string[] {
  const report=snapshot as {ok?:unknown;entries?:unknown}|null;
  const entries=report?.entries;
  if (!rows.length||coopRotationIssue(rows)) throw Error('Choose a valid co-op order first.');
  if (report?.ok!==true||!Array.isArray(entries)) throw Error('Choose a successful rotation report from the host.');
  if (entries.length!==rows.length) throw Error('The report lists '+entries.length+' games. The project has '+rows.length+'.');
  return rows.map((row,i)=>{
    const entry=entries[i], label='Mission '+(i+1)+' ('+coopLevelLabel(row.level)+')';
    if (entry?.rejected) throw Error(label+' was rejected. Check the edition and installed map on the host.');
    if (entry?.rejected!==null||entry?.gametype!=='coop'||entry.text!==token(row))
      throw Error(label+' differs from the host preset. Check mission order, edition and overrides.');
    const rules=entry.rules;
    if (!rules||typeof rules!=='object'||Array.isArray(rules)||
        Object.keys(rules).some(k=>k!=='difficulty'&&k!=='vehicle_riding'))
      throw Error(label+' has missing or unexpected host rules.');
    const rank=COOP_DIFFICULTIES.indexOf(entry.coop_difficulty);
    if (rank<0 || (row.difficulty===undefined ? Object.hasOwn(rules,'difficulty') :
        entry.coop_difficulty!==row.difficulty || rules.difficulty!==rank))
      throw Error(label+' has a different difficulty or inheritance setting.');
    if (row.riding===undefined ? Object.hasOwn(rules,'vehicle_riding') : rules.vehicle_riding!==Number(row.riding))
      throw Error(label+' has a different rule for standing riders.');
    return COOP_LABELS[rank];
  });
}
