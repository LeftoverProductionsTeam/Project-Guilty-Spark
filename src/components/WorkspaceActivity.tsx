import { createContext, useContext } from 'react';
export const WorkspaceActivity = createContext({ active: true, graphicsResident: true, scope: 'workspace' });
export const useWorkspaceActivity = () => useContext(WorkspaceActivity);

export function hasVehicleRules(project:import('../types').Project) {
  return !project.quickForge&&project.source?.cacheVersion===609&&project.tagEdits.some(edit=>
    /^vehicle-spawn-flags-(0|[1-9]\d*)$/.test(edit.fieldKey));
}

export function hasPickupRules(project:import('../types').Project) {
  return !project.quickForge&&project.source?.cacheVersion===609&&project.tagEdits.some(edit=>
    /^pickup-(0|[1-9]\d*)-(flags|seconds|mode-[0-3])$/.test(edit.fieldKey));
}

export function hasImportedPickup(project:import('../types').Project) {
  const imports=project.nativeAssetImports;
  if(!imports?.length)return false;
  return project.scene.some(object=>{
    const source=object.sourceModel;
    return !!source&&(source.class==='weap'||source.class==='eqip')&&imports.some(binding=>
        binding.sourceProjectId===source.projectId&&binding.sourceSha256===source.sourceSha256&&
        binding.tagId===source.tagId&&binding.tagClass===source.class&&binding.tagPath===source.path);
  });
}
export type DesktopProfile = {missionIntro?:boolean;convertedBuildId?:string;crossingStart?:import('../bspAssembly').CrossingStart;gameTypeId?:string;stockMode?:string;localPair?:boolean;checkPickups?:boolean;replaceSessionId?:string;combatTest?:boolean;registration:import('../types').RuntimeRegistration;sha256:string};
export const DesktopPlaytest = createContext<null | ((id:string,profile:DesktopProfile,progress:(text:string)=>void,signal:AbortSignal)=>Promise<void>)>(null);
