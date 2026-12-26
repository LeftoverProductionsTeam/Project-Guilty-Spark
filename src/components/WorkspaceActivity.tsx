import { createContext, useContext } from 'react';
export const WorkspaceActivity = createContext({ active: true, graphicsResident: true, scope: 'workspace' });
export const useWorkspaceActivity = () => useContext(WorkspaceActivity);

export type DesktopProfile = {gameTypeId?:string;localPair?:boolean;replaceSessionId?:string;combatTest?:boolean;registration:import('../types').RuntimeRegistration;sha256:string};
export const DesktopPlaytest = createContext<null | ((id:string,profile:DesktopProfile,progress:(text:string)=>void,signal:AbortSignal)=>Promise<void>)>(null);
