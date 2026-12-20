import type { MapInspection, Project, Tag } from './types';
export interface TagRename { sourceTagId: number; path: string }
export const normalizeTagPath = (path: string) => path.replaceAll('\\', '/').toLowerCase();
const normalize=normalizeTagPath;
const searchPaths=new WeakMap<Tag,{path:string,text:string}>();
export function tagMatches(tag:Tag,term:string){
  if(!term||tag.class.toLowerCase().includes(term))return true;
  let row=searchPaths.get(tag);
  if(row?.path!==tag.path){
    row={path:tag.path,text:normalizeTagPath(tag.path)};
    searchPaths.set(tag,row);
  }
  return row.text.includes(term);
}
// Inspection arrays and rename lists are immutable. Retain just the last search
// per snapshot so unrelated scene edits can reuse it without pinning closed maps.
const searches=new WeakMap<readonly Tag[],{
  renames:readonly TagRename[]|undefined;
  paths:ReadonlyMap<number,string>;
  term:string;
  matches:readonly Tag[];
}>();
export function searchMapTags(tags:readonly Tag[],term:string,renames?:readonly TagRename[]){
  const cached=searches.get(tags);
  const last=cached?.renames===renames?cached:undefined;
  if(last?.term===term)return last;
  const paths=last?.paths??new Map(renames?.map(r=>[r.sourceTagId,r.path]));
  const candidates=last&&term.includes(last.term)?last.matches:tags;
  const matches=term?candidates.filter(tag=>{
    if(tagMatches(tag,term))return true;
    const renamed=paths.get(tag.id);
    return renamed!==undefined&&normalize(renamed).includes(term);
  }):tags;
  const result={renames,paths,term,matches};
  searches.set(tags,result);
  return result;
}
// One sorted bitmap list per immutable inspection and its current rename history.
interface BitmapChoice {id:number;path:string;label:string}
interface BitmapChoices {
  renames:Project['tagRenames'];
  items:readonly BitmapChoice[];
  byId:ReadonlyMap<number,BitmapChoice>;
}
const bitmapLists=new WeakMap<readonly Tag[],BitmapChoices>();
export function bitmapChoices(tags:readonly Tag[],renames?:Project['tagRenames']):BitmapChoices {
  const last=bitmapLists.get(tags);
  if(last && last.renames===renames)return last;
  const paths=new Map(renames?.map(r=>[r.sourceTagId,r.path]));
  const items=tags.filter(t=>t.class==='bitm').map(tag=>{
    const path=paths.get(tag.id)??tag.path;
    const parts=path.split(/[\\/]/);
    const name=parts.pop()!;
    return {id:tag.id,path,label:name+(parts.length?' · '+parts.join('/'):'')};
  }).sort((a,b)=>a.label.localeCompare(b.label));
  const result={renames,items,byId:new Map(items.map(item=>[item.id,item]))};
  bitmapLists.set(tags,result);
  return result;
}

export const renamedTagPath = (project: Project, tag: Tag) =>
  project.tagRenames?.find(rename => rename.sourceTagId === tag.id)?.path ?? tag.path;
export function queueTagRename(project: Project, inspection: MapInspection, tag: Tag, name: string): Project {
  if (!project.source || project.quickForge || project.source.sha256 !== inspection.sha256)
    throw Error('Open a preserved map revision before renaming its tags.');
  if (![6, 7, 13, 609].includes(inspection.header.version))
    throw Error('This cache needs a compatible native extraction route before its tags can be renamed.');
  if (['scnr', 'sbsp', 'matg'].includes(tag.class))
    throw Error('Scenario, BSP and globals roots use their dedicated build paths.');
  if (inspection.tags.filter(candidate => candidate.class === tag.class && normalize(candidate.path) === normalize(tag.path)).length !== 1)
    throw Error('This tag identity is ambiguous in the preserved map.');
  const value = name.trim().replaceAll('\\', '/');
  const parent = tag.path.replaceAll('\\', '/').split('/').slice(0, -1).join('/');
  const path = value.includes('/') || !parent ? value : `${parent}/${value}`;
  const parts = path.split('/');
  if (!value || path.length > 240 || path.startsWith('-') || /[^\x20-\x7e]|[:*?\[\]<>"|]/.test(path) ||
      parts.some(part => !part || part === '.' || part === '..' || /[ .]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)))
    throw Error('Choose a name or relative tag path without reserved characters, trailing dots or an extension.');
  const others = (project.tagRenames ?? []).filter(rename => rename.sourceTagId !== tag.id);
  if (normalize(path) === normalize(tag.path)) return { ...project, tagRenames: others };
  if (others.length >= 128 || inspection.tags.some(candidate => candidate.class === tag.class && normalize(candidate.path) === normalize(path)) ||
      others.some(rename => inspection.tags.find(candidate => candidate.id === rename.sourceTagId)?.class === tag.class && normalize(rename.path) === normalize(path)) ||
      project.tagDuplicates?.some(duplicate => duplicate.sourceTagId === tag.id || duplicate.ownerTagId === tag.id || normalize(duplicate.path) === normalize(path)))
    throw Error('That tag name is already in use, conflicts with a queued duplicate, or exceeds the 128-rename limit.');
  return { ...project, tagRenames: [...others, { sourceTagId: tag.id, path }] };
}
