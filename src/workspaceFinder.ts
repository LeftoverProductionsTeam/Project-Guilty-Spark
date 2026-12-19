import { SPARK_FEATURES, matchesGuide, searchWords, taskKeywords, taskLabel, taskSummary, type SparkFeature } from './featureCatalog';
import type { Workspace } from './types';
export interface WorkspaceFinderItem {id: Workspace; label: string; help: string; keywords?: string; feature?: SparkFeature}

export const taskItems: WorkspaceFinderItem[] = SPARK_FEATURES
  .filter(feature => feature.status !== 'Research')
  .map(feature => ({
    id: feature.workspace, label: taskLabel(feature), help: taskSummary(feature),
    keywords: taskKeywords(feature), feature,
  }));
/** Stable, bounded, local-only search: never runs commands or opens arbitrary paths. */
export function filterWorkspaceFinder(items: readonly WorkspaceFinderItem[], input: string, limit=12): WorkspaceFinderItem[] {
  const words=searchWords(input);
  if (!words.length) return items.slice(0,Math.max(0,Math.min(limit,items.length)));
  const phrase=input.trim().toLowerCase();
  return items.map((item,index)=>{
    const title=item.label.toLocaleLowerCase();
    const terms=`${item.feature?'':item.id} ${item.label} ${item.keywords??''} ${item.help}`.toLocaleLowerCase();
    if(!words.every(word=>terms.includes(word))){
      // Instructions can mention other tasks. Prefer a matching tool name.
      if(!item.feature||!matchesGuide(item.feature.id,words))return null;
      return {item,index,rank:0};
    }
    const exact=title===phrase || (!item.feature && item.id===phrase);
    const rank=(exact?1000:0) + (item.feature && words.every(word=>item.keywords?.toLowerCase().includes(word))?2:0) + words.reduce((score,word)=>score+(title.startsWith(word)?5:title.includes(word)?3:1),0);
    return {item,index,rank};
  }).filter((candidate):candidate is NonNullable<typeof candidate>=>candidate!==null)
    .sort((a,b)=>b.rank-a.rank||a.index-b.index).slice(0,Math.max(0,Math.min(limit,items.length)))
    .map(candidate=>candidate.item);
}
