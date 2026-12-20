import {call} from './api';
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
