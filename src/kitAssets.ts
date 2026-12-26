import {call} from './api';
import type { Project, Settings } from './types';

export function buildTagFolder(project:Pick<Project,'activeBuildTarget'|'buildTargets'>,settings:Pick<Settings,'hekDirectory'|'hekTagsDirectory'>){
  const target=project.buildTargets?.find(t=>t.id===project.activeBuildTarget);
  const kit=target?target.hekDirectory:settings.hekDirectory;
  return (target?target.tagsDirectory:settings.hekTagsDirectory)||(kit?kit.replace(/[\\/]+$/,'')+'/tags':null);
}
export type KitListing=[string,{tags:[string,string][];skipped:number;truncated:boolean}];
let kitRequest:{scope:string;result:Promise<KitListing[]>}|undefined;
export function readKits(projectId:string, target?:string|null){
  const scope=JSON.stringify([projectId,target]);
  if(kitRequest?.scope===scope)return kitRequest.result;
  // The native scanner is exclusive. Finish the running request before switching folders.
  const result=(kitRequest?.result.catch(()=>undefined)??Promise.resolve())
    .then(()=>call<KitListing[]>('editing_kit_assets',{projectId}))
    .finally(()=>{if(kitRequest?.result===result)kitRequest=undefined;});
  kitRequest={scope,result};
  return result;
}
