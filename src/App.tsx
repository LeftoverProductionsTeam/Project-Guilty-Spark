import {getForerunnerPreview} from './forerunnerPreview';
import {currentModelCopy,setModelCopy,matchingModelCopy,isAnimationDrop, isAssetDrop, isModelDrop} from './modelImport';
import {localCeCampaign,localCeMultiplayer} from './multiplayerSetup';
import {placeImportedScenery, isCeSourceBuild, transferCeDetail, transferCeMaterials} from './ceScenery';
import {librarySource} from './useAssetLibrarySources';
import {textureDetail,textureMapping} from './haloDds';
import {artworkRevisionSlots,checkArtworkPlacements,checkArtworkTargets,reviewedGeometryRevision,reviseSceneryArtwork} from './ceSceneryRevision';
import { buildTagFolder } from './kitAssets';
import {nativePreviewResource,releaseNativePreviewResources} from './nativePreviewResources';
import PagedSurface from './components/PagedSurface';
import {PREFERRED_RUNTIME} from './runtimeWorkbench';
import {cycleWorkArea,hasKeyboardDialog,navigateComposite} from './keyboardNavigation';
import { retainAssetSource } from './assetSources';
import {previewBudgets} from './resourceBudgets';
import {runtimeTextureSource,defaultPreviewMaterials} from './runtimeTexturePreview';
import {bitmapResourceSha256,publishTextureResources,textureResourceScope} from './textureResourceScope';
import type { NativeAssetImport } from './types';
import type { ForgeMaterial } from './forge';
import { prepareAssetImport, attachAssetImport, prepareSoundImport } from './nativeAssetImport';
import LaunchProgress from './components/LaunchProgress';
import MegaWorldWizard from './components/MegaWorldWizard';
import {useWorkflowHistory} from './useWorkflowHistory';
import {captureWorkflowPlace,restoreWorkflowPlace} from './workflowPlace';
import {useWorkspaceWindows,wasLayoutWriter} from './useWorkspaceWindows';
import type {SavedWorkspaceLayout,SavedWorkspaceWindow} from './useWorkspaceWindows';
import OpenWork from './components/OpenWork';
import type {LearningSection,WorkflowRoute} from './workflowHistory';
import {librarySoundEmitters} from './viewportAssets';
import {beginProjectMutation,projectMutationPending,afterProjectMutation} from './projectMutation';
import type { NativeLighting } from './environment';
import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import LiveStudioIndicator from './components/LiveStudioIndicator';
import ForgeCollaboration from './components/ForgeCollaboration';
import {
  ArrowLeft,
  ArrowRight,
  ArrowLeftRight,
  ArrowUpRight,
  BookOpen,
  GraduationCap,
  Compass,
  Clapperboard,
  Heart,
  Box,
  Check,
  ChevronRight,
  CircleHelp,
  FileCode2,
  FolderOpen,
  Globe2,
  Search,
  Hammer,
  Layers3,
  Flame,
  Home,
  Unplug,
  Server,
  LibraryBig,
  LoaderCircle,
  Plus,
  Palette,
  Redo2,
  Save,
  Settings2,
  ShieldCheck,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import type {
  AssetResult,
  Bootstrap,
  LibraryEntry,
  JobEvent,
  MapInspection,
  MeshData,
  OpenProject,
  ImportReport,
  Project,
  ProjectBuildHistory,
  RuntimeRegistration,
  RuntimeId,
  Settings,
  Workspace,
  Vec3,
} from './types';
import type {ViewportAsset} from './viewportAssets';
import {createEmitter,emptySoundScene} from './spatialAudio';
import { browserBootstrap, call, native } from './api';
import { borderDefaults, artCrop, artLayers, applyInterfacePreferences, readInterfacePreferences, saveInterfacePreferences, INTERFACE_STORAGE_KEY } from './interfacePreferences';
import { useWorkspaceBackground } from './useWorkspaceBackground';
import type { BorderLayer, InterfacePreferences, CueName, LocalCueReference } from './interfacePreferences';
import {useInterfaceScale} from './useInterfaceScale';
import { UiCuePlayer } from './uiCuePlayer';
import { pinOwnedInterfaceBitmap, matchesOwnedInterfaceBitmap, decodeBoundedInterfaceBitmap } from './ownedInterfaceBitmap';
import {bitmapSequenceFrame,readOwnedBitmapLayout} from './ownedBitmapLayout';
import type { OwnedBitmapPreview } from './ownedBitmapPreview';
import { initialHistory, thumbnail, matchesSourceTag, type SourceTagIdentity } from './editor';
import type {HistoryAction} from './editor';
import { assetMeshScope, matchesAssetMesh,activeDocument,documentReducer,emptyMapDocuments} from './mapDocuments';
import {applyLibraryReceipt,checkedSaveReceipt,applyBuildHistory} from './libraryReceipts';
import {createLatestRefresh} from './latestRefresh';
import {WindowHistories,queuedWindowRefresh} from './windowHistory';
import MapTabs from './components/MapTabs';
import RuntimeDock from './components/RuntimeDock';
import {DesktopPlaytest,hasImportedPickup,hasPickupRules,hasVehicleRules,type DesktopProfile} from './components/WorkspaceActivity';
import {EditorAudioProvider,EditorSoundControls} from './components/EditorAudio';
import ExternalMapSync from './components/ExternalMapSync';
import {applyComparedField} from './compare';
import {hasSourceBoundEdits} from './externalMapSync';
import SettingsPanel from './components/SettingsPanel';
const StorageSettings=lazy(()=>import('./components/StorageSettings'));
const GamesTools = lazy(() => import('./components/GamesTools'));
import MapTools from './components/MapTools';
import WorkspaceSession from './components/WorkspaceSession';
import RetainedLevelView from './components/RetainedLevelView';
import type { MapDocument } from './mapDocuments';
import WorkspacePanels,{WorkspacePanel,closeOtherHeaderMenus,headerMenuKeyDown}from'./components/WorkspacePanels';
import NavigationSettings from'./components/NavigationSettings';
import { assemblySignature, crossingStartChoices, type BspAssembly } from './bspAssembly';
import { BSP_STRUCTURE_WITNESS, parseHaloWrl, type BspStructureWitness } from './haloWrl';
import {readMapSession,writeMapSession,useMapState,useHostingRuntime,copyMapViewSession,configureMapViewWindow,rememberCompiledSource,VR_PLAYTEST_CONTROLS} from './mapSession';
import AssetTransfer,{transferTag} from './components/AssetTransfer';
import type {TransferSelection} from './components/AssetTransfer';
import {readHistoryLimit,saveHistoryLimit} from './historyPreferences';
import { firstVisitWorkspace, markFirstVisitSeen, WORKSPACE_TOOLTIPS } from './firstRun';
import {ResizeEdges} from './components/WindowFrame';
import {NavigationShell, NavigationDrawer, NavigationToggle} from './components/WorkspaceNavigation';
import ShowcaseChoice from './components/ShowcaseChoice';
import {startLaunchVoice} from './launchVoice';
import HeaderRuntime from './components/HeaderRuntime';
import { Empty, IconButton, Pill, Toast, Notice } from './components/ui';
import Library from './components/Library';
import CommunityMaps from './components/CommunityMaps';
import type {MapDownloadAction} from './components/MapDownload';
import DependencyPanel from './components/DependencyPanel';
const WorkspaceFinder = lazy(() => import('./components/WorkspaceFinder'));
import WorkbenchGuide from './components/WorkbenchGuide';
import LevelEditorWorkspace from './components/LevelEditorWorkspace';
import { WorkshopPlacement, workshopPlacement } from './useViewportAssetDrop';
import {workspaceCatalog as nav, mapWorkspaces, navGroups, finderItems, canonicalWorkspace, workspaceLabel} from './workspaceCatalog';
import { canDetachPanel, requestedPanel } from './detachedPanels';
import type { PanelDragAnchor } from './detachedPanels';
import Tags from './components/Tags';
import Build from './components/Build';
const loadWorld = () => import('./components/World');
const World = lazy(loadWorld);
const Assets = lazy(() => import('./components/Workspaces').then((m) => ({ default: m.Assets })));
const Preferences = lazy(() => import('./components/Workspaces').then((m) => ({ default: m.Preferences })));
const Preservation = lazy(() => import('./components/Workspaces').then((m) => ({ default: m.Preservation })));
const Scenario = lazy(() => import('./components/Workspaces').then((m) => ({ default: m.Scenario })));
const Compare = lazy(() => import('./components/Compare'));
const Runtimes = lazy(() => import('./components/Runtimes'));
const NewMapWizard = lazy(() => import('./components/QuickForge').then(module => ({default:module.NewMapWizard})));
const QuickForge = lazy(() => import('./components/QuickForge'));
const Firefight = lazy(() => import('./components/Firefight'));
const InterfaceStudio = lazy(() => import('./components/InterfaceStudio'));
const CreatorStudio = lazy(() => import('./components/CreatorStudio'));
const MachinimaWorkspace = lazy(() => import('./components/MachinimaWorkspace'));
const DockedDirector = lazy(() => import('./components/DirectorWindow'));
const LearningCenter = lazy(() => import('./components/LearningCenter'));
const GettingStarted = lazy(() => import('./components/GettingStarted'));
const Features = lazy(() => import('./components/Features'));
const CommunityThanks = lazy(() => import('./components/CommunityThanks'));
configureMapViewWindow(native?getCurrentWindow().label:null);
function requestedWorkspace():Workspace|null{const value=new URLSearchParams(location.search).get('workspace');if(value==='how-to'||value==='academy')return 'learning';return nav.some(item=>item.id===value)||value==='settings'||value==='preservation'?value as Workspace:null;}
function returnWorkspace():Workspace|null{const value=new URLSearchParams(location.search).get('returnWorkspace');return nav.some(item=>item.id===value)?value as Workspace:null;}
function initialLearningSection():LearningSection{const query=new URLSearchParams(location.search);if(query.get('workspace')==='academy'||query.has('lesson'))return 'academy';if(query.get('workspace')==='how-to')return 'guides';const saved=query.get('workspace')==='learning'?query.get('section')??readMapSession<string>('global','learning.section','guides'):readMapSession<string>('global','learning.section','guides');return saved==='academy'||saved==='glossary'||saved==='logs'?saved:'guides';}
function defaultProjectWorkspace(project: Project, inspection?: MapInspection | null): Workspace {
  return project.quickForge ? 'quickforge' : inspection?.header.scenarioType === 2 ? 'tags' : 'world';
}
function rememberedWorkspace(project: Project, inspection?: MapInspection | null): Workspace {
  const fallback = defaultProjectWorkspace(project, inspection);
  const stored = readMapSession<Workspace>(project.id, 'workspace', fallback);
  return stored !== 'machinima' && mapWorkspaces.includes(stored) ? stored : fallback;
}
function useLocalArt(current:Project|null,inspection:MapInspection|null,
  bitmapPreference:InterfacePreferences['bitmap'],pinBank:(bank:string)=>void,crop?:BorderLayer['crop']){
  const [ownedHeaderArt,setOwnedHeaderArt] = useState<{url:string;tagId:number}|null>(null);
  const [ownedHeaderLoading,setOwnedHeaderLoading] = useState(false);
  const [ownedHeaderStatus,setOwnedHeaderStatus] = useState('No local Halo bitmap selected.');

  // The profile stores a pinned tag and optional frame indices. Art is decoded
  // from a local, exact-source preserved map after opening that project, then
  // held in a revocable, memory-only blob URL. No copied game image is saved.
  useEffect(() => {
    let disposed=false;
    let ownedUrl:string|null=null;
    setOwnedHeaderArt(null);
    setOwnedHeaderLoading(false);
    if(!bitmapPreference) {setOwnedHeaderStatus('No local Halo bitmap selected.');return;}
    if(!current || !matchesOwnedInterfaceBitmap(bitmapPreference,current,inspection)) {
      const changedBank=current?.id===bitmapPreference.projectId && bitmapPreference.resourceSha256 &&
        bitmapResourceSha256(current.source)?.toLowerCase()!==bitmapPreference.resourceSha256;
      setOwnedHeaderStatus(changedBank?'The saved bitmap resource changed. Reconnect the original resources or choose the image again.':
        'Open the exact Halo source map to restore this local artwork.');return;
    }
    if(!native){setOwnedHeaderStatus('Game-owned artwork requires the desktop app.');return;}
    const selected=bitmapPreference;
    setOwnedHeaderLoading(true);
    setOwnedHeaderStatus('Reading verified local bitmap…');
    void (async()=>{
      try {
        const {projectId,bitmapTagId,sprite}=selected;
        const layout=sprite?await readOwnedBitmapLayout(current,bitmapTagId):undefined;
        if(disposed)return;
        const imageIndex=layout && sprite?bitmapSequenceFrame(layout,sprite.sequence,sprite.frame).imageIndex:0;
        const response=await nativePreviewResource<OwnedBitmapPreview>('preview_owned_cache_bitmap',
          {projectId,bitmapTagId,imageIndex,mipLevel:0},selected.sourceSha256,textureResourceScope(current.source));
        if(disposed)return;
        const image=decodeBoundedInterfaceBitmap(response,selected,bitmapResourceSha256(current.source),layout);
        // Legacy choices and inline tags can still get their pixels from an external bank.
        // Record its actual verified identity only after the native read and decode succeed.
        const bank=response.resourceSha256;
        if(!selected.resourceSha256 && bank){
          pinBank(bank);
          return;
        }
        const canvas=document.createElement('canvas');
        const area=crop?artCrop(image.width,image.height,crop):{x:0,y:0,width:image.width,height:image.height};
        canvas.width=area.width;canvas.height=area.height;
        const ctx=canvas.getContext('2d');
        if(!ctx)throw new Error('Local WebView canvas is unavailable');
        ctx.putImageData(new ImageData(new Uint8ClampedArray(image.pixels),image.width,image.height),-area.x,-area.y);
        const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not encode local bitmap preview')),'image/png'));
        if(disposed)return;
        ownedUrl=URL.createObjectURL(blob);
        setOwnedHeaderArt({url:ownedUrl,tagId:selected.bitmapTagId});
        setOwnedHeaderStatus(`${sprite?`Sprite frame ${sprite.frame+1}`:`Verified local bitmap #${bitmapTagId}`} · ${area.width} × ${area.height}. The image stays in memory while this map is open.`);
      } catch(error) {
        if(!disposed)setOwnedHeaderStatus(`Bitmap preview unavailable: ${String(error)}`);
      } finally{if(!disposed)setOwnedHeaderLoading(false);}
    })();
    return()=>{disposed=true;if(ownedUrl)URL.revokeObjectURL(ownedUrl);};
  },[bitmapPreference,current?.id,current?.source?.sha256,inspection?.sha256,
     textureResourceScope(current?.source),crop?.left,crop?.right,crop?.top,crop?.bottom]);
  return {art:ownedHeaderArt,loading:ownedHeaderLoading,status:ownedHeaderStatus};
}

export default function App() {
  const [data, setData] = useState<Bootstrap>(browserBootstrap);
  const [ready, setReady] = useState(!native);
  const [initialDocumentReady,setInitialDocumentReady]=useState(()=>!new URLSearchParams(location.search).has('project'));
  const [documents,dispatchDocument]=useReducer(documentReducer,readHistoryLimit(),emptyMapDocuments);
  const [windowRecoveryWarnings,setWindowRecoveryWarnings]=useState<Record<string,string>>({});
  const windowHistories=useRef(new WindowHistories((id,warning)=>{
    setWindowRecoveryWarnings(old=>{
      const next={...old};
      if(warning)next[id]=warning;
      else delete next[id];
      return next;
    });
    if(warning)notice('Automatic recovery could not be updated. You can keep editing in this window. '+warning,'error');
  }));
  const closingDocuments=useRef(new Set<string>());
  const [windowWriters,setWindowWriters]=useState<Record<string,boolean>>({});
  const [windowHistoryErrors,setWindowHistoryErrors]=useState<Record<string,string>>({});
  const [closePrompt,setClosePrompt]=useState<string[]|null>(null);
  const closeChoice=useRef<((choice:'save'|'discard'|'cancel')=>void)|null>(null);
  const resolveClose=useCallback((choice:'save'|'discard'|'cancel')=>{const resolve=closeChoice.current;closeChoice.current=null;setClosePrompt(null);resolve?.(choice);},[]);
  const chooseClose=useCallback((projects:Project[]):Promise<'save'|'discard'|'cancel'>=>{
    if(!projects.length)return Promise.resolve('discard');
    if(closeChoice.current)return Promise.resolve('cancel');
    setHelp(false);setCreateModal(false);setShowFinder(false);
    setClosePrompt(projects.map(project=>project.title));return new Promise(resolve=>{closeChoice.current=resolve;});
  },[]);
  const windowWritersRef=useRef(windowWriters);windowWritersRef.current=windowWriters;
  const previewProjects=useRef(new Set<string>());
  useEffect(()=>{const next=new Set(documents.documents.map(doc=>doc.id));for(const id of previewProjects.current)if(!next.has(id))releaseNativePreviewResources(id);previewProjects.current=next;},[documents.documents]);
  const resourceIdentities=useMemo(()=>JSON.stringify(documents.documents.map(d=>[d.id,textureResourceScope(d.history.current?.source)])),[documents.documents]);
  useEffect(()=>{for(const doc of documents.documents){if(doc.history.current)publishTextureResources(doc.history.current);}},[resourceIdentities]);
  const activeMap=activeDocument(documents),history=activeMap?.history??{...initialHistory,limit:documents.limit};
  const dispatch=useCallback((action:HistoryAction)=>dispatchDocument({type:'history',action}),[]);
  useEffect(()=>saveHistoryLimit(history.limit),[history.limit]);
  const inspection=activeMap?.inspection??null,meshes=activeMap?.meshes??{};
  const visitedLevelViews=useRef(new Set<string>());
  const visitedWorkspaces=useRef(new Map<string,{workspace:Workspace;projectId:string|null}>());
  const visitedHome=useRef(false);
  const [workspace, setWorkspaceState] = useState<Workspace>(()=>requestedWorkspace()??firstVisitWorkspace());
  const [shareBuildProjectId, setShareBuildProjectId] = useState<string | null>(null);
  const [learningSection,setLearningSection]=useState<LearningSection>(initialLearningSection);
  useEffect(()=>writeMapSession('global','learning.section',learningSection),[learningSection]);
  const [sharedHistory,setSharedHistory]=useState<Record<string,{undo:boolean;redo:boolean}>>({});
  useEffect(()=>{const update=(event:Event)=>{const {projectId,view,paused}=(event as CustomEvent).detail??{};if(typeof projectId!=='string')return;setSharedHistory(old=>({...old,[projectId]:{undo:!paused&&!!view?.canUndo,redo:!paused&&!!view?.canRedo}}));};window.addEventListener('guilty-spark-studio-status',update);return()=>window.removeEventListener('guilty-spark-studio-status',update);},[]);
  const [settingsTab,setSettingsTabState]=useState<WorkflowRoute['settingsTab']>(()=>{const section=new URLSearchParams(location.search).get('section');return section==='dependencies'||section==='interface'||section==='storage'?section:'tools';});
  const workspaceRef=useRef(workspace),workspaceNavigation=useRef(0);
  workspaceRef.current=workspace;
  const setWorkspace=useCallback((next:Workspace)=>{setShareBuildProjectId(null);workspaceNavigation.current++;if(next==='how-to'||next==='academy'){setLearningSection(next==='academy'?'academy':'guides');next='learning';}if(next===workspaceRef.current)return;window.dispatchEvent(new Event('gs:save-viewport-context'));workspaceRef.current=next;setWorkspaceState(next);},[]);
  const setSettingsTab=useCallback((next:WorkflowRoute['settingsTab'])=>setSettingsTabState(next),[]);
  const bootRouteHandled=useRef(false);
  useEffect(()=>{if(!ready||bootRouteHandled.current)return;bootRouteHandled.current=true;if(data.settings.onboardingCompleted){markFirstVisitSeen();if(workspace==='get-started'&&!requestedWorkspace())setWorkspace('library');}},[ready,data.settings.onboardingCompleted]);
  const [focusTagId, setFocusTagId] = useMapState<number | null>(activeMap?.id??'no-map','tags.focus',null);
  useEffect(()=>{if(activeMap&&mapWorkspaces.includes(workspace))writeMapSession(activeMap.id,'workspace',workspace);},[activeMap?.id,workspace]);
  const [interfacePreferences, setInterfacePreferences] = useState(readInterfacePreferences);
  const background=useWorkspaceBackground();
  const uiScaleStatus=useInterfaceScale(interfacePreferences.uiScale);
  useEffect(()=>{if(!native)return;const update=()=>{void call('set_inspection_cache_budget',{bytes:(previewBudgets().inspectionMiB??256)*1024**2}).catch(()=>{});};update();window.addEventListener('spark-preview-budgets',update);const changed=(event:StorageEvent)=>{if(event.key==='spark.previewBudgets.v1')update();};window.addEventListener('storage',changed);return()=>{window.removeEventListener('spark-preview-budgets',update);window.removeEventListener('storage',changed);};},[]);
  const interfacePreferencesRef = useRef(interfacePreferences);
  interfacePreferencesRef.current = interfacePreferences;
  const audioPlayer = useRef<UiCuePlayer | null>(null);
  const playInterfaceCue = useCallback((cue: CueName) => {
    if (!audioPlayer.current) audioPlayer.current = new UiCuePlayer();
    void audioPlayer.current.play(cue, interfacePreferencesRef.current);
  }, []);
  useEffect(()=>{audioPlayer.current?.sync(interfacePreferences);},[interfacePreferences,resourceIdentities]);
  useEffect(() => {
    saveInterfacePreferences(interfacePreferences);
    applyInterfacePreferences(interfacePreferences, document.documentElement);
  }, [interfacePreferences]);
  useEffect(()=>{const changed=(event:StorageEvent)=>{if(event.key===INTERFACE_STORAGE_KEY)setInterfacePreferences(readInterfacePreferences());};window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);},[]);
  useEffect(() => () => { audioPlayer.current?.dispose(); audioPlayer.current = null; }, []);
  useEffect(()=>{if(!native||!ready)return;const timer=setTimeout(()=>{void startLaunchVoice(data,()=>interfacePreferencesRef.current);},300);return()=>clearTimeout(timer);},[ready,data.dataDirectory]);
  useEffect(()=>{if(native&&(!interfacePreferences.launchVoiceEnabled||interfacePreferences.launchVoiceVolume<=0))void call('stop_launch_voice').catch(()=>{});},[interfacePreferences.launchVoiceEnabled,interfacePreferences.launchVoiceVolume]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: string } | null>(null);
  const [logs, setLogs] = useState<JobEvent[]>([]);
  const [activeJob, setActiveJob] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [createModal, setCreateModal] = useState<boolean | 'multiplayer' | 'megaworld' | 'workshop'>(() => {
    const query = new URLSearchParams(location.search);
    const creation = query.get('create');
    if (query.get('workspace') !== 'library') return false;
    return creation === 'multiplayer' || creation === 'megaworld' ? creation : creation === 'assets';
  });
  async function openCreationWindow(creation: 'multiplayer' | 'megaworld' | 'assets') {
    if (!native) { setCreateModal(creation === 'assets' ? true : creation); return; }
    try {
      await call('open_workspace_window', {workspace:'library', creation, another:true});
    } catch (error) { notice(String(error), 'error'); }
  }
  const [studioGuide,setStudioGuide]=useState(false);
  const returnPanelRequested=useRef(false);
  useEffect(()=>{
    if(!native)return;
    const returning=()=>{returnPanelRequested.current=true;void getCurrentWindow().close().catch(error=>{returnPanelRequested.current=false;notice(String(error),'error');});};
    window.addEventListener('gs:return-panel-to-origin',returning);
    return()=>window.removeEventListener('gs:return-panel-to-origin',returning);
  },[]);
  const [newTitle, setNewTitle] = useState('Untitled workshop');
  const [dragging, setDragging] = useState<'batch' | 'files' | 'texture' | 'fbx' | null>(null);
  const [mapImportStatus, setMapImportStatus] = useState<string>();
  const mapImports = useRef<Promise<void>>(Promise.resolve());
  const [help, setHelp] = useState(false);
  const [showFinder, setShowFinder] = useState<false|'all'|'launch'>(false);
  useEffect(()=>{if(native)document.documentElement.dataset.gsNativeFrame='true';},[]);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const saveQueues = useRef(new Map<string, Promise<void>>());
  const pendingTextureConnections = useRef(new Map<string, Promise<void>>());
  const libraryRefresh = useRef<ReturnType<typeof createLatestRefresh<void,Bootstrap>> | null>(null);
  const current = history.current;
  const unsaved=history.dirty||!!data.entries.find(entry=>entry.id===current?.id)?.sessionOnly;
  const warnedUnsaved=useRef(new Set<string>());
  useEffect(()=>{
    if(!native||!current?.source||current.source.audioResources)return;
    let disposed=false;
    void call<OpenProject|null>('auto_connect_sound_resources',{projectId:current.id,knownInspectionSha256:activeMap?.inspection?.sha256}).then(open=>{
      if(open&&!closingRef.current)dispatchDocument({type:'resources',project:open.project,kind:'audio'});
    }).catch(reason=>{if(!disposed)notice('Sound resources: '+String(reason),'error');});
    return()=>{disposed=true;};
  },[current?.id,current?.source?.sha256,data.installation.mccPath]);
  const [dockedDirectorProject, setDockedDirectorProject] = useState<string | null>(null);
  useEffect(() => {
    if (!native) return;
    const stop = listen<string>('spark:director-docked', ({payload}) => {
      if (typeof payload !== 'string' || historyRef.current.current?.id !== payload) return;
      setDockedDirectorProject(payload);
      setWorkspace('machinima');
    });
    return () => { void stop.then(unlisten => unlisten()); };
  }, [setWorkspace]);
  useEffect(() => {
    if (workspace !== 'machinima' || dockedDirectorProject !== current?.id) {
      setDockedDirectorProject(null);
    }
  }, [workspace, current?.id, dockedDirectorProject]);
  // Do not seed a launch preference from the loading placeholder before saved settings arrive.
  const [dependencyRuntime,setDependencyRuntime]=useHostingRuntime(current,data.settings.preferredHalo??PREFERRED_RUNTIME);
  function openBuildFolders(){
    writeMapSession('global','tools.dashboard','preferences');
    writeMapSession('global','tools.advanced',true);
    selectSettingsTab('tools');
  }
  function openDependencySetup(){setSettingsTab('dependencies');setWorkspace('settings');}
  function openCommunityFlavorSetup(flavor:import('./runtimeWorkbench').OpenCeFlavor){writeMapSession(current?.id??'global','hosting.runtime','openCe');writeMapSession('global','tools.dashboard','setup');writeMapSession('global','tools.enginePackage',flavor);writeMapSession('global','tools.downloadOpen',flavor!=='forerunner');if(flavor==='forerunner')writeMapSession('global','tools.connectRuntime','openCe');setDependencyRuntime('openCe');setSettingsTab('tools');setWorkspace('settings');}
  const navigateGuide: import('./featureWorkflow').FeatureNavigation = (target,setup) => {
    if (setup === 'forerunner') return openCommunityFlavorSetup('forerunner');
    if (setup === 'dependencies') return openDependencySetup();
    setWorkspace(target);
  };
  function selectSettingsTab(tab:WorkflowRoute['settingsTab']){setSettingsTab(tab);setWorkspace('settings');}
  const bitmapPreference=interfacePreferences.bitmap;
  const {art:ownedHeaderArt,loading:ownedHeaderLoading,status:ownedHeaderStatus}=useLocalArt(current,inspection,bitmapPreference,bank=>{
    setInterfacePreferences(p=>p.bitmap&&p.bitmap===bitmapPreference?{...p,bitmap:{...p.bitmap,resourceSha256:bank}}:p);
  });
  const border=interfacePreferences.borderLayer;
  const borderArt=useLocalArt(current,inspection,border?.image??null,bank=>{
    setInterfacePreferences(p=>p.borderLayer&&p.borderLayer.image===border?.image?
      {...p,borderLayer:{...p.borderLayer,image:{...p.borderLayer.image,resourceSha256:bank}}}:p);
  },border?.crop);
  const historyRef = useRef(history);
  historyRef.current = history;
  const documentsRef=useRef(documents);
  documentsRef.current=documents;
  const workflow=useWorkflowHistory({workspace,projectId:activeMap?.id??null,settingsTab,learningSection},mapWorkspaces,route=>{
    const target=documentsRef.current.documents.find(d=>d.id===route.projectId)?.history.current;
    if(mapWorkspaces.includes(route.workspace)&&!restoreWorkflowPlace(route,target)){notice('This place belongs to an older source revision. The current map stays open.','warning');return;}
    if(route.projectId&&documentsRef.current.documents.some(d=>d.id===route.projectId))dispatchDocument({type:'select',id:route.projectId});
    setSettingsTabState(route.settingsTab);if(route.learningSection)setLearningSection(route.learningSection);workspaceNavigation.current++;workspaceRef.current=route.workspace;setWorkspaceState(route.workspace);
  },route=>!mapWorkspaces.includes(route.workspace)||(route.projectId?documentsRef.current.documents.some(d=>d.id===route.projectId):!documentsRef.current.activeId),route=>mapWorkspaces.includes(route.workspace)?captureWorkflowPlace(route,documentsRef.current.documents.find(d=>d.id===route.projectId)?.history.current):route);
  const workspaceWindows=useWorkspaceWindows({workspace,project:activeMap?.id??null,section:workspace==='learning'?learningSection:workspace==='settings'?settingsTab:null,dirty:history.dirty,documents:documents.documents.filter(d=>!d.queuedTitle).map(d=>d.id)},ready&&initialDocumentReady,()=>documentsRef.current.documents.flatMap(document=>{
    const project=document.history.current;if(!project)return [];
    const place=captureWorkflowPlace({workspace:workspaceRef.current,projectId:project.id,settingsTab},project).place;
    return place?[{project:project.id,...place}]:[];
  }));
  function routeTitle(route:WorkflowRoute|null,direction:'Back'|'Forward'){
    if(!route)return direction==='Back'?'No previous workspace':'No next workspace';
    const label=route.workspace==='learning'?`Learning center · ${route.learningSection??'guides'}`:nav.find(item=>item.id===route.workspace)?.label??(route.workspace==='settings'?(route.settingsTab==='dependencies'?'Dependencies & setup':'Games & tools'):route.workspace);
    const map=documents.documents.find(d=>d.id===route.projectId)?.history.current?.title;
    return direction+' to '+label+(map?' · '+map:'')+' (Alt+'+(direction==='Back'?'Left':'Right')+')';
  }

  const applyHistory=useCallback((type:'undo'|'redo',projectId?:string)=>{
    const active=document.activeElement;
    const targetId=projectId??(active instanceof HTMLElement?active.closest<HTMLElement>('[data-history-project]')?.dataset.historyProject??documentsRef.current.activeId:documentsRef.current.activeId);
    if(targetId&&projectMutationPending(targetId))return;
    const apply=()=>{if(!targetId||projectMutationPending(targetId))return;const h=documentsRef.current.documents.find(d=>d.id===targetId)?.history;const candidate=type==='undo'?h?.past.at(-1):h?.future[0];const localOnly=(p:Project)=>JSON.stringify({...p,quickForge:null,modifiedAt:'',history:[],builds:[]});const hasUnsharedChange=!!candidate&&!!h?.current&&localOnly(candidate)!==localOnly(h.current);if(!hasUnsharedChange&&!window.dispatchEvent(new CustomEvent('guilty-spark-studio-undo',{cancelable:true,detail:{projectId:targetId,redo:type==='redo'}})))return;
      // A following Ctrl+S can run in this same animation frame. Publish the
      // history revision before its save callback captures a project snapshot.
      flushSync(()=>dispatchDocument({type:'history',id:targetId,action:{type}}));};
    if(native&&targetId&&!windowHistories.current.writable(targetId))return;
    if(active instanceof HTMLInputElement&&['number','range'].includes(active.type)){
      flushSync(()=>active.blur());apply();
    }else apply();
  },[]);
  const notice = useCallback((message: string, tone = 'info') => {
    setToast({ message, tone });
    if (tone === 'success') playInterfaceCue('confirm');
    else if (tone === 'error') playInterfaceCue('warning');
  }, [playInterfaceCue]);
  useEffect(()=>{
    if(!native)return;
    for(const doc of documents.documents){if(windowWriters[doc.id]===true&&!closingDocuments.current.has(doc.id))void windowHistories.current.persist(doc.id,doc.history).catch(e=>{setWindowHistoryErrors(old=>({...old,[doc.id]:String(e)}));notice(`Window history: ${String(e)}`,'error');});}
  },[documents,windowWriters,notice]);
  useEffect(()=>{
    if(!native)return;
    let alive=true;
    const queue=queuedWindowRefresh(async id=>{
      if(closingDocuments.current.has(id))return;
      const {status,history}=await windowHistories.current.attach(id);if(!alive||closingDocuments.current.has(id)||!documentsRef.current.documents.some(d=>d.id===id))return;
      setWindowWriters(old=>({...old,[id]:status.writable}));
      if(history)dispatchDocument({type:'window-history',id,history});
    },e=>notice(`Window synchronization: ${String(e)}`,'error'));
    const stop=listen<{projectId:string;revision?:number;owner?:string}>('spark:window-history',({payload})=>{
      if(closingDocuments.current.has(payload.projectId)||!documentsRef.current.documents.some(d=>d.id===payload.projectId))return;
      // Save also emits a clean-head notification without a new revision. Its
      // own writer already applies that receipt; rereading it can race the next
      // edit and replace it with the preceding saved snapshot. An ownership
      // return still needs a read when this window was an observer.
      if(payload.owner===getCurrentWindow().label&&windowWritersRef.current[payload.projectId]===true)return;
      if(payload.revision&&payload.revision<=windowHistories.current.revision(payload.projectId))return;
      // Acknowledge callbacks can race this notification; serialize the read
      // behind local pending commits, never replace an unacknowledged draft.
      queue.request(payload.projectId);
    });return()=>{alive=false;queue.dispose();void stop.then(stop=>stop());};
  },[notice]);
  useEffect(() => {
    if (!native) return;
    const queue=createLatestRefresh<void,Bootstrap>(()=>call<Bootstrap>('bootstrap'),next=>{
      setData(next);
      setEpoch(v=>v+1);
    });
    libraryRefresh.current=queue;
    return()=>{queue.dispose();if(libraryRefresh.current===queue)libraryRefresh.current=null;};
  },[]);
  const refresh = useCallback(async () => {
    if (!native) return;
    return libraryRefresh.current?.request();
  }, []);
  const action = useCallback(
    async (f: () => Promise<unknown>, success?: string) => {
      try {
        const result = await f();
        if (success && result !== null) notice(success, 'success');
        else if (typeof result === 'string') notice(result, 'info');
        await refresh();
      } catch (e) {
        notice(String(e),'error');
      }
    },
    [notice, refresh],
  );
  const descriptorHint='Save a .gsproject file. Maps and assets are separate. Put missing originals beside it before opening.';
  function exportDescriptor(id:string){
    void action(async()=>{
      await save(true,id);
      return call('export_project',{id});
    },'Project descriptor exported. Keep the original map, OBJ and audio files beside the .gsproject file if their locations change.');
  }
  const save = useCallback(
    (announce = false,id?:string,forceStage=false): Promise<void> => {
      const p = id?documentsRef.current.documents.find(d=>d.id===id)?.history.current:historyRef.current.current;
      if (!p) return Promise.resolve();
      if(!announce&&!forceStage&&closingDocuments.current.has(p.id))return Promise.resolve();
      // Capture an idle document immediately as before. If an already-started
      // source edit is validating, wait for that transaction before selecting
      // its immutable snapshot. A queued Save still cannot consume later edits.
      const snapshot = afterProjectMutation(p.id, () => {
        const history=documentsRef.current.documents.find(document=>document.id===p.id)?.history,project=history?.current;
        if(!project||!history)throw Error('The project closed before its pending source edit could be saved.');
        const publish=async()=>{
          if(native&&windowWritersRef.current[project.id]===false)throw Error('This window follows another editor. Choose Edit here in Changes before saving; your draft remains open.');
          const entry=checkedSaveReceipt(project,await call<LibraryEntry>(announce||!native?'save_project':'update_project',{project}));
          if(announce)windowHistories.current.clearRecoveryWarning(project.id);
          return entry;
        };
        // Reserve the native Save at capture, before later edits can enter the
        // journal. The UI receipt queue must not flush past this frozen head.
        const nativeSave=native?windowHistories.current.save(project.id,history,publish).then(entry=>({entry}),error=>({error})):null;
        return {project,nativeSave,publish};
      }).then(snapshot=>({snapshot}),error=>({error}));
      // Keep receipts ordered for this document while another map saves or reports its error.
      const queues=saveQueues.current;
      const operation = (queues.get(p.id)??Promise.resolve()).then(async () => {
        try {
          const settled = await snapshot;
          if ('error' in settled) throw settled.error;
          const {project:p,nativeSave,publish}=settled.snapshot;
          const result=nativeSave?await nativeSave:{entry:await publish()};
          if('error' in result)throw result.error;
          const entry=result.entry;
          setData(data=>applyLibraryReceipt(data,entry));
          void libraryRefresh.current?.invalidateActive()?.catch(error=>notice(String(error),'error'));
          if(announce)dispatchDocument({type:'saved',id:p.id,project:p});
          if (announce) notice('Project saved. Your original map is unchanged.', 'success');
        } catch (e) {
          notice(String(e), 'error');
          throw e;
        }
      });
      const settled = operation.catch(() => {});
      queues.set(p.id,settled);
      void settled.then(()=>{if(queues.get(p.id)===settled)queues.delete(p.id);});
      return operation;
    },
    [notice],
  );
  useEffect(()=>{
    if(!native)return;
    const timer=window.setInterval(()=>{
      const id=historyRef.current.current?.id;if(!id||windowWritersRef.current[id]!==true||closingDocuments.current.has(id))return;
      const project=historyRef.current.current;
      if(!project||(project.automaticBackupRetention??data.settings.snapshotRetention??0)===0)return;
      void save(false,id).then(()=>call('create_project_snapshot',{projectId:id,reason:'periodic'}))
        .catch(e=>notice(`Periodic snapshot could not be saved: ${String(e)}`,'error'));
    },Math.max(1,data.settings.snapshotIntervalMinutes??10)*60_000);
    return ()=>window.clearInterval(timer);
  },[save,notice,data.settings.snapshotIntervalMinutes]);
  useEffect(() => {
    if (!help && !createModal) return;
    const previous = document.activeElement;
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const focusable = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]',
        ) ?? [],
      );
    const focus = focusable();
    if (!dialog?.contains(document.activeElement)) focus[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.key === 'Escape') {
        if(busy){event.preventDefault();return;}
        setHelp(false);
        setCreateModal(false);
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) {
        event.preventDefault();
        return;
      }
      const first = items[0],
        last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !dialog?.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [help, createModal, busy]);
  useEffect(() => {
    if (!native) return;
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      event.preventDefault();
      if (closingRef.current) return;
      closingRef.current = true;
      try {
        // Closing an occluded WebView must not depend on its render frames.
        flushSync(() => {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        const editable=documentsRef.current.documents.filter(doc=>windowHistories.current.writable(doc.id));
        await Promise.all(editable.map(doc=>afterProjectMutation(doc.id,()=>undefined)));
        const dirty=documentsRef.current.documents.filter(doc=>doc.history.dirty&&windowHistories.current.writable(doc.id));
        for(const doc of dirty)closingDocuments.current.add(doc.id);
        const choice=returnPanelRequested.current?'discard':await chooseClose(dirty.flatMap(doc=>doc.history.current?[doc.history.current]:[]));
        if(choice==='cancel'){for(const doc of dirty)closingDocuments.current.delete(doc.id);closingRef.current=false;return;}
        setClosing(true);
        for(const doc of dirty){
          if(choice==='save')await save(true,doc.id);
          else if(!returnPanelRequested.current){closingDocuments.current.add(doc.id);await windowHistories.current.flush(doc.id);await call('discard_project_changes',{id:doc.id});windowHistories.current.block(doc.id);}
        }
        if(returnPanelRequested.current)for(const doc of dirty)await save(false,doc.id,true);
        await windowHistories.current.flush();
        const query=new URLSearchParams(location.search),original=query.get('project');
        if(original&&documentsRef.current.documents.some(d=>d.id===original)&&windowHistories.current.writable(original))
          await call('return_project_to_main',{id:original,workspace:returnWorkspace()??requestedWorkspace()??'world',panel:query.get('panel'),allowMissingMain:!returnPanelRequested.current,activate:returnPanelRequested.current});
        if(!original&&requestedPanel())await call('return_workspace_panel',{allowMissingOrigin:true});
        await call('close_application');
      } catch (error) {
        returnPanelRequested.current=false;
        closingRef.current = false;
        setClosing(false);
        closingDocuments.current.clear();
        notice(
          `The project could not be saved before closing. The window remains open. ${String(error)}`,
          'error',
        );
      }
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, [notice, save, chooseClose]);
  const load = useCallback(
    async (open: OpenProject,writer?:boolean,activate=true) => {
      const observe=writer===undefined?new URLSearchParams(location.search).get('observe')==='1':!writer;
      if(native&&!observe)await call('claim_project_document',{id:open.project.id});
      const attached=native?await windowHistories.current.attach(open.project.id):null;
      dispatchDocument({type:'open',open,activate});
      if(attached){setWindowWriters(old=>({...old,[open.project.id]:attached.status.writable}));if(attached.history)dispatchDocument({type:'window-history',id:open.project.id,history:attached.history});}
      if(native&&(!attached||attached.status.writable)&&open.project.source){const version=open.project.source.cacheVersion;
        const command=[6,7,609].includes(version)?'auto_connect_classic_textures':version===13&&(!open.project.source.resourceSha256?.['mcc-textures']||!open.project.source.resourceSha256?.['mcc-shared-bitmaps.map'])?'connect_mcc_texture_resources':null;
        const projectId = open.project.id;
        if (command && !pendingTextureConnections.current.has(projectId)) {
          const connection = call<OpenProject | null>(command, { projectId, ...(version===13 ? {knownInspectionSha256:open.inspection?.sha256} : {}) }).then(result => {
            if (result) dispatchDocument({ type: 'resources', project: result.project, inspection: result.inspection });
          }).catch(error => {
            if (version === 13) notice('MCC texture resources: ' + String(error), 'error');
          }).finally(() => {
            if (pendingTextureConnections.current.get(projectId) === connection) {
              pendingTextureConnections.current.delete(projectId);
            }
          });
          pendingTextureConnections.current.set(projectId, connection);
        }
      }
      if (open.inspection) {
        // The library overview is only needed on return. Do not draw and
        // synchronously encode a PNG between opening a map and its first frame.
        const {sha256,mesh} = open.inspection;
        const cacheOverview=()=>{
          try {
            const key = `spark:thumbnail:${sha256}`;
            if (!localStorage.getItem(key)?.startsWith('data:image/png;base64,')) {
              const preview = thumbnail(mesh);
              if (preview) localStorage.setItem(key, preview);
            }
          } catch {
            /* Geometry preview caching must not block imports. */
          }
        };
        if (typeof window.requestIdleCallback==='function') window.requestIdleCallback(cacheOverview,{timeout:2500});
        else setTimeout(cacheOverview,500);
      }
    },
    [notice],
  );
  // Preview loading follows the accepted documents, including Undo and
  // observer updates. Ordinary edits keep this list of input identities stable.
  const meshInputs = useMemo(()=>JSON.stringify(documents.documents.flatMap(({history})=>{
    const project = history.current;
    return project ? project.assets.filter(asset=>asset.kind==='obj').map(asset=>[project.id,project.source?.sha256??null,asset.id,asset.sha256]) : [];
  }).sort()),[documents.documents]);
  useEffect(()=>{
    if (!native) return;
    let living = true;
    const read = async()=>{
      for (const {history} of documentsRef.current.documents) {
        const project = history.current;
        if (!project) continue;
        for (const asset of project.assets) {
          if (!living) return;
          if (asset.kind!=='obj') continue;
          const scope = assetMeshScope(project,asset);
          const latest = ()=>documentsRef.current.documents.find(document=>document.id===project.id);
          const document = latest();
          if (!document || Object.hasOwn(document.meshes,asset.id) || !matchesAssetMesh(document.history.current,scope)) continue;
          try {
            const mesh = await call<MeshData>('asset_mesh',{id:project.id,...scope});
            if (living) dispatchDocument({type:'mesh',id:project.id,...scope,mesh});
          } catch (error) {
            if (living && matchesAssetMesh(latest()?.history.current,scope))
              notice(`Asset ${asset.name}: ${String(error)}`,'error');
          }
        }
      }
    };
    void read();
    return ()=>{living=false;};
  },[meshInputs,notice]);

  async function restoreSnapshot(id:string,snapshotId:string,sha256:string){
    const currentHistory=()=>documentsRef.current.documents.find(document=>document.id===id)?.history;
    const before=await afterProjectMutation(id,currentHistory);
    if(!before?.current)throw Error('Reopen the project before restoring a snapshot.');
    const checkCurrent=()=>{
      if(closingDocuments.current.has(id)||currentHistory()?.current!==before.current)
        throw Error('Project edits changed after restore began. Review the snapshot again.');
      if(windowWritersRef.current[id]===false||!windowHistories.current.writable(id))
        throw Error('Choose Edit here in Changes before restoring a snapshot.');
    };
    checkCurrent();
    await windowHistories.current.persist(id,before);
    checkCurrent();
    const expectedRevision=windowHistories.current.revision(id);
    const restored=await call<Project>('prepare_project_snapshot_restore',{projectId:id,snapshotId,sha256,confirmed:true,expectedRevision});
    checkCurrent();
    if(restored.id!==id||windowHistories.current.revision(id)!==expectedRevision)
      throw Error('Project history changed after restore began. Review the snapshot again.');
    flushSync(()=>dispatchDocument({type:'history',id,action:{type:'edit',project:restored,description:'Restore project snapshot'}}));
    await save(true,id);
  }
  const applyResourceMetadata=useCallback(async(open:OpenProject)=>{const existing=documentsRef.current.documents.find(d=>d.id===open.project.id);if(existing)dispatchDocument({type:'resources',project:open.project,inspection:open.inspection});else await load(open);},[load]);
  useEffect(()=>{const opened=(event:Event)=>{const result=(event as CustomEvent<OpenProject>).detail;if(!result?.project?.id)return;void (async()=>{try{await save();await load(result);writeMapSession(result.project.id,'bsp.open',true);setWorkspace('world');await refresh();}catch(e){notice(String(e),'error');}})();};window.addEventListener('gs:atlas-open',opened);return()=>window.removeEventListener('gs:atlas-open',opened);},[load,save,refresh,notice,setWorkspace]);
  const applyDependencyChoice=useCallback((open:OpenProject)=>{
    const existing=documentsRef.current.documents.find(d=>d.id===open.project.id);
    if(!existing)return;
    dispatchDocument({type:'history',id:open.project.id,action:{type:'edit',project:open.project,description:'Update map dependency setup'}});
    if(open.inspection)dispatchDocument({type:'resources',project:open.project,inspection:open.inspection});
    setEpoch(value=>value+1);
  },[]);
  const adoptExternalRevision=useCallback(async(previousId:string,opened:OpenProject,mode:'replaceClean'|'openSeparate'|'review')=>{
    if (documentsRef.current.activeId===previousId && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur(); await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    }
    let previous=documentsRef.current.documents.find(d=>d.id===previousId);
    if (!previous?.history.current) return;
    await call('claim_project_document',{id:opened.project.id});
    const prior=previous.history.current;
    if (!opened.project.buildTargets?.length && prior.buildTargets?.length && prior.source?.cacheVersion===opened.project.source?.cacheVersion) {
      // Keep chosen tool profiles; no edits, cache offsets or old build receipts
      // are copied. The normal native conversion preflight rechecks this source.
      await call('update_project',{project:{...opened.project,buildTargets:prior.buildTargets,activeBuildTarget:prior.activeBuildTarget}});
      opened=await call<OpenProject>('open_project',{id:opened.project.id});
    }
    previous=documentsRef.current.documents.find(d=>d.id===previousId);
    if (!previous?.history.current) {await call('release_project_document',{id:opened.project.id});return;}
    const replace=mode==='replaceClean'&&!previous.history.dirty&&!hasSourceBoundEdits(previous.history.current,previous.inspection);
    window.dispatchEvent(new CustomEvent('guilty-spark-flush-map-view',{detail:previousId}));
    if (!documentsRef.current.documents.some(d=>d.id===opened.project.id)) copyMapViewSession(previousId,opened.project.id,previous.inspection,opened.inspection);
    dispatchDocument({type:'external-revision',previousId,open:opened,replaceClean:replace,keepActive:mode==='review'});
    if (replace) {
      // React applies the reducer's final dirty/source checks before ownership is
      // released. A late edit can retain the old document as a separate tab.
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      if(!documentsRef.current.documents.some(d=>d.id===previousId))await call('release_project_document',{id:previousId});
    }
    if (documentsRef.current.activeId===previousId && workspaceRef.current==='live') setWorkspace('world');
    await refresh();
    if (mode === 'review') {
      writeMapSession(previousId, 'compare.before', previousId);
      writeMapSession(previousId, 'compare.after', opened.project.id);
      writeMapSession(previousId, 'compare.status', 'auto');
      writeMapSession(previousId, 'compare.category', 'all');
      writeMapSession(previousId, 'compare.query', '');
      writeMapSession(previousId, 'compare.page', 0);
      if (documentsRef.current.activeId === previousId) setWorkspace('compare');
    }
    notice(mode==='review'?'External save is ready to compare. Choose a reviewed value to apply to the Before map.':replace?'External save detected. Map and tags refreshed; the previous source revision is preserved.':'External save opened separately. Existing Spark edits remain in their original map tab.','info');
  },[refresh,notice]);
  useEffect(() => {
    if (!native) return;
    let alive = true;
    refresh()
      .then((d) => {
        if (alive && d) {
          setLogs(d.logs);
          setReady(true);
        }
      })
      .catch((e) => {
        if(alive){notice(String(e),'error');setReady(true);}
      });
    return () => {
      alive = false;
    };
  }, [notice,refresh]);
  useEffect(() => {
    if (!native || !data.discoveringInstallations) return;
    let alive = true;
    let timer: number | undefined;
    async function checkDiscovery() {
      try {
        const status = await call<{ ready: boolean }>('startup_status');
        if (!alive) return;
        if (status.ready) {
          await refresh();
          window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));
          return;
        }
      } catch {
        // A failed progress read can be retried without interrupting the editor.
      }
      if (alive) timer = window.setTimeout(() => void checkDiscovery(), 1000);
    }
    void checkDiscovery();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [data.discoveringInstallations, refresh]);
  const initialWindowProject=useRef(false);
  useEffect(()=>{
    if(!native||!ready)return;
    let alive=true;
    const pending=listen<{id:string;workspace:Workspace|null;panel?:string|null;activate?:boolean}>('spark:reattach-project',({payload})=>{
      if(!/^[0-9a-f-]{36}$/i.test(payload.id))return;
      void call<OpenProject>('open_project',{id:payload.id}).then(async opened=>{
        if(!alive)return;
        // An ordinary close returns ownership/content in the background. Never
        // restore a captured active tab after async reads: the user may already
        // have chosen a different map or workspace while the handoff settled.
        await load(opened,undefined,payload.activate!==false);
        if(alive&&payload.activate!==false){setWorkspace(payload.workspace??rememberedWorkspace(opened.project,opened.inspection));
          if(payload.panel)requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',{detail:{id:payload.panel}})));}
      }).catch(error=>notice(`Returned map remains saved in your library: ${String(error)}`,'error'));
    });
    return()=>{alive=false;void pending.then(stop=>stop());};
  },[ready,load,notice,setWorkspace]);
  useEffect(()=>{
    if(!native||!ready)return;
    const pending=listen<{workspace:Workspace;panel:string|null}>('spark:reattach-panel',({payload})=>{
      if(!nav.some(item=>item.id===payload.workspace))return;
      setWorkspace(payload.workspace);
      if(payload.panel)requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',{detail:{id:payload.panel}})));
    });
    const recover=()=>void call('recover_workspace_window').catch(error=>notice(`Window placement: ${String(error)}`,'error'));
    window.addEventListener('focus',recover);
    return()=>{window.removeEventListener('focus',recover);void pending.then(stop=>stop());};
  },[ready,notice,setWorkspace]);
  useEffect(()=>{const query=new URLSearchParams(location.search),id=query.get('project');if(!native||!ready||!id||initialWindowProject.current)return;initialWindowProject.current=true;if(!/^[0-9a-f-]{36}$/i.test(id)){notice('Invalid map window identity.','error');return;}void call<OpenProject>('open_project',{id}).then(async open=>{await load(open);const tag=Number(query.get('tag'));if(query.get('panel')==='object-tags'&&query.has('tag')&&open.inspection?.tags.some(t=>t.id===tag))writeMapSession(open.project.id,'tags.focus',tag);setWorkspace(requestedWorkspace()??rememberedWorkspace(open.project,open.inspection));}).catch(e=>notice(String(e),'error')).finally(()=>setInitialDocumentReady(true));},[ready,load,notice]);
  useEffect(() => {
    if (!native) return;
    let alive=true;
    const failed=(error:unknown)=>{if(alive)notice(String(error),'error');};
    const builds=createLatestRefresh<string,ProjectBuildHistory>(id=>call<ProjectBuildHistory>('project_build_history',{id}),receipt=>{
      const current=historyRef.current.current;
      if(current?.id===receipt.projectId)dispatch({type:'builds',project:applyBuildHistory(current,receipt)});
    });
    const unsubs: Promise<() => void>[] = [];
    unsubs.push(
      listen<JobEvent>('spark:job', ({ payload }) => {
        if (payload.phase === 'bsp-structure-witness') {
          try {
            const witness = JSON.parse(payload.message) as { sourceSha256: string; assembly: BspAssembly | null; text: string };
            if (!witness.assembly || typeof witness.sourceSha256 !== 'string' || typeof witness.text !== 'string') return;
            const diagnostics = parseHaloWrl(witness.text);
            if (diagnostics.segments.length || diagnostics.faces.length) {
              writeMapSession<BspStructureWitness>(payload.projectId, BSP_STRUCTURE_WITNESS, {
                sourceSha256: witness.sourceSha256,
                jobId: payload.jobId,
                assemblySignature: assemblySignature(witness.assembly),
                diagnostics,
              });
            }
          } catch {
            // The compiler failure still arrives through the normal job log.
          }
          return;
        }
        setLogs((v) => [...v, payload].slice(-2000));
        if (payload.progress > 0 && payload.progress < 100) setActiveJob(payload.jobId);
        if (payload.progress === 100) {
          setActiveJob(current=>current===payload.jobId?null:current);
        }
        if ((payload.severity === 'error' && payload.phase !== 'asset-import-failed') || payload.phase === 'blocked')
          notice(payload.message, payload.severity === 'error' ? 'error' : 'info');
      }),
    );
    unsubs.push(
      listen<{projectId:string;saved:boolean}>('spark:document-discarded',({payload})=>{
        if(closingDocuments.current.has(payload.projectId))return;
        if(!payload.saved){windowHistories.current.forgetDiscarded(payload.projectId);dispatchDocument({type:'close',id:payload.projectId});}
        else void windowHistories.current.attach(payload.projectId).then(next=>{setWindowWriters(old=>({...old,[payload.projectId]:next.status.writable}));if(next.history)dispatchDocument({type:'window-history',id:payload.projectId,history:next.history});}).catch(failed);
        void refresh().catch(failed);
      }),
    );
    unsubs.push(listen('spark:runtime-connections-changed',()=>window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'))));
    unsubs.push(
      listen('spark:library-changed', () => {
        void refresh().catch(failed);
        const p = historyRef.current.current;
        if (p) void builds.request(p.id).catch(failed);
      }),
    );
    unsubs.push(
      listen<string>('spark:imported', ({ payload }) => {
        notice(
          'Inbox map imported. Open it from your library to inspect the compatibility report.',
          'success',
        );
        void refresh().catch(failed);
      }),
    );
    unsubs.push(
      getCurrentWindow().onDragDropEvent(({ payload }) => {
        if (payload.type === 'enter' || payload.type === 'over') {
          if (payload.type === 'enter' && payload.paths.some(path => /\.fbx$/i.test(path)) && payload.paths.every(isAnimationDrop)) {
            setDragging('fbx');
            return;
          }
          const hit = document.elementFromPoint(payload.position.x / window.devicePixelRatio, payload.position.y / window.devicePixelRatio);
          const area = hit?.closest('.material-image-drop') ? 'texture' : hit?.closest('[data-batch-source-drop]') ? 'batch' : 'files';
          setDragging(previous => payload.type === 'over' && previous === 'fbx' ? previous : area);
        } else if (payload.type === 'leave') setDragging(null);
        else if (payload.type === 'drop') {
          setDragging(null);
          const animations=payload.paths.filter(isAnimationDrop);
          const assets=payload.paths.filter(isAssetDrop);
          const containsMap = payload.paths.some(path => /\.(map|yelo|gsproject|zip)$/i.test(path));
          const texture=payload.paths.length===1&&/\.(dds|png|jpe?g|webp)$/i.test(payload.paths[0]);
          if(texture){
            window.dispatchEvent(new CustomEvent('guilty-spark-texture-file-drop',{cancelable:true,detail:{
              paths:payload.paths,x:payload.position.x/window.devicePixelRatio,y:payload.position.y/window.devicePixelRatio,
            }}));
          } else if(assets.length&&!containsMap){if(assets.length!==payload.paths.length){notice('Drop maps/animations and custom assets separately.','info');return;}if(assets.length>16){notice('Import at most 16 custom files per drop.','error');return;}const event=new CustomEvent('guilty-spark-asset-file-drop',{cancelable:true,detail:{paths:assets,x:payload.position.x/window.devicePixelRatio,y:payload.position.y/window.devicePixelRatio}});window.dispatchEvent(event);if(!event.defaultPrevented)void importDroppedAssets(assets);}
          else if(animations.length&&!containsMap)void importAnimations(animations);
          else if (containsMap) {
            const event = new CustomEvent('guilty-spark-map-source-drop', {
              cancelable: true,
              detail: { paths: payload.paths, x: payload.position.x / window.devicePixelRatio, y: payload.position.y / window.devicePixelRatio },
            });
            window.dispatchEvent(event);
            if (!event.defaultPrevented) void importFiles(payload.paths);
          }
        }
      }),
    );
    return () => {
      alive=false;
      builds.dispose();
      for (const p of unsubs) void p.then((fn) => fn());
    };
  }, [notice, refresh]);
  useEffect(() => {
    const id=current?.id;
    if (!native || !history.dirty || !id || windowWriters[id]!==true) return;
    const timer = setTimeout(() => {
      if(windowWritersRef.current[id]===true)void save(false,id).catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
  }, [current, history.dirty, save, windowWriters]);
  useEffect(()=>{
    const needsFirstSave=data.entries.some(entry=>entry.id===current?.id&&entry.sessionOnly);
    if(!data.memoryFirst||!current||!history.dirty||(!needsFirstSave&&(current.automaticBackupRetention??data.settings.snapshotRetention??0)>0)||warnedUnsaved.current.has(current.id))return;
    warnedUnsaved.current.add(current.id);
    notice(needsFirstSave?'This new map stays in memory until its first Save. Save once to make it recoverable after a crash or exit.':'Edits stay in memory until you choose Save. Automatic recovery is off; a crash or exit loses unsaved work.','info');
  },[data.memoryFirst,data.entries,data.settings.snapshotRetention,current?.id,current?.automaticBackupRetention,history.dirty,notice]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if(e.defaultPrevented||e.isComposing)return;
      if(e.key==='F6'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
        e.preventDefault();if(!hasKeyboardDialog())cycleWorkArea(e.shiftKey);return;
      }
      if(e.key==='F1'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){
        e.preventDefault();if(!hasKeyboardDialog())setHelp(true);return;
      }
      if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='w'){
        e.preventDefault();if(!hasKeyboardDialog()&&!busy&&!closingRef.current&&documentsRef.current.activeId)void closeMap(documentsRef.current.activeId);return;
      }
      if(e.ctrlKey&&e.altKey&&e.key.toLowerCase()==='o'){e.preventDefault();setInterfacePreferences(p=>({...p,windowOpacity:1,windowTintStrength:0}));return;}
      if (closingRef.current&&!closeChoice.current) {
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        setCreateModal(false);
        setHelp(false);
        setShowFinder(false);
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault();
          // Avoid placing another dialog over modal confirmation or help.
          setShowFinder(open => open || createModal || help ? false : 'all');
          return;
        }
        if (e.key.toLowerCase() === 's') {
          e.preventDefault();
          // A donor tag drawer can belong to a different map than the viewport.
          // Capture that identity before committing its focused numeric draft.
          const field=document.activeElement instanceof HTMLElement?document.activeElement:null;
          const id=(e.target instanceof HTMLElement?e.target.closest<HTMLElement>('[data-history-project]')?.dataset.historyProject:undefined)??documentsRef.current.activeId;
          if(!id)return;
          // Commit the focused field before capturing Save, without waiting
          // for painting (an occluded native WebView may suspend its frames).
          flushSync(()=>field?.blur());
          void save(true,id).catch(() => {});
          if(field?.isConnected&&document.activeElement===document.body)field.focus();
        }
        if (e.key.toLowerCase() === 'z') {
          const text=e.target instanceof Element?e.target.closest('input,textarea,[contenteditable="true"]'):null;
          if(text&&!(text instanceof HTMLInputElement&&['number','range','checkbox','radio','color','button','submit','reset'].includes(text.type)))return;
          e.preventDefault();
          applyHistory(e.shiftKey?'redo':'undo');
        }
        if (e.key.toLowerCase() === 'y') {
          const text=e.target instanceof Element?e.target.closest('input,textarea,[contenteditable="true"]'):null;
          if(text&&!(text instanceof HTMLInputElement&&['number','range','checkbox','radio','color','button','submit','reset'].includes(text.type)))return;
          e.preventDefault();
          applyHistory('redo');
        }
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [save,help,createModal,applyHistory,busy]);
  function edit(project: Project, description: string) {
    if(native&&!windowHistories.current.writable(project.id)){notice('This view follows the editing window. Choose Edit here in Changes to take over safely.');return false;}
    const commit=()=>dispatchDocument({type:'history',id:project.id,action:{type:'edit',project,description}});
    // A validated source transaction must commit before its lease releases.
    if(projectMutationPending(project.id))flushSync(commit);else commit();
    return true;
  }
  function materialDefaults(projectId:string,materials:ForgeMaterial[]){
    if(native&&!windowHistories.current.writable(projectId))return;
    flushSync(()=>dispatchDocument({type:'history',id:projectId,action:{type:'forge-defaults',projectId,materials}}));
  }
  function importFiles(paths?: string[], destination?: 'build') {
    const next = mapImports.current.then(() => runMapImport(paths, destination));
    mapImports.current = next.catch(() => {});
    return next;
  }
  async function runMapImport(paths?: string[], destination?: 'build') {
    workspaceNavigation.current++;
    setBusy(true);
    setMapImportStatus(paths ? 'Importing '+paths.length+' files…' : 'Importing maps or archives…');
    try {
      if (historyRef.current.dirty) await save();
      const result = await call<ImportReport | OpenProject[]>(
        paths ? 'import_paths' : 'import_dialog',
        paths ? { paths, includeReport: true } : { includeReport: true },
      );
      const report: ImportReport = Array.isArray(result) ? { projects: result, failures: [] } : result;
      const { projects: imported, libraryProjectIds = [], failures } = report;
      const count = imported.length + libraryProjectIds.length;
      let first = imported[0];
      if (libraryProjectIds.length) {
        const snapshot = await refresh();
        const entries = new Map(snapshot?.entries.map(entry => [entry.id, entry]));
        dispatchDocument({type:'queue',entries:libraryProjectIds.flatMap(id=>entries.has(id)?[entries.get(id)!]:[])});
        const existing = documentsRef.current.documents.find(d=>d.id===libraryProjectIds[0] && d.history.current);
        if (existing?.history.current) {
          selectMap(existing.id, destination ?? defaultProjectWorkspace(existing.history.current, existing.inspection));
        } else {
          try {
            first = await call<OpenProject>('open_project', { id: libraryProjectIds[0] });
          } catch (error) {
            notice('Maps are in your tabs. The first map could not be opened: '+String(error), 'error');
            return;
          }
        }
      }
      for (const open of imported.length ? imported : first ? [first] : []) {
        if (!documentsRef.current.documents.some(d => d.id === open.project.id && d.history.current)) await load(open, undefined, false);
      }
      if (first) {
        dispatchDocument({type:'select',id:first.project.id});
        setWorkspace(destination && first.project.source ? destination : first.project.quickForge ? 'quickforge' : first.inspection?.header.scenarioType===2 ? 'tags' : first.inspection?.mesh.positions.length ? 'world' : 'tags');
      }
      if (imported.length) await refresh();
      const summary = count ? count + ' project' + (count === 1 ? '' : 's') +
        (libraryProjectIds.length ? ' added to tabs. Maps load when selected.' : failures.length ? ' opened.' : ' imported. Source data preserved.') : '';
      if (failures.length) {
        const failureDetails = failures.map(failure => failure.path.split(/[\\/]/).pop() + ': ' + failure.message).join('\n');
        notice((summary ? summary+' ' : '') + failures.length + ' file' + (failures.length === 1 ? '' : 's')+
          ' could not be opened.\n'+failureDetails, 'error');
      } else if (count) {
        notice(summary + (destination && first?.project.source ? ' Review the MCC conversion checks and prepare the installed tools.' : ''), 'success');
      }
    } catch (e) {
      notice(String(e), 'error');
      await refresh().catch(() => {});
    } finally {
      setMapImportStatus(undefined);
      setBusy(false);
    }
  }
  async function openDownloadedMaps(imported:OpenProject[],destination:MapDownloadAction){
    if(!imported.length)return;
    setBusy(true);
    try{
      if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
      await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
      if(historyRef.current.dirty)await save();
      for(const open of imported){
        // Reopening an imported download must retain an already open draft.
        if(!documentsRef.current.documents.some(d=>d.id===open.project.id))await load(open);
      }
      dispatchDocument({type:'select',id:imported[0].project.id});
      setWorkspace(destination==='convert'?'build':destination==='tags'||imported[0].inspection?.header.scenarioType===2?'tags':'world');
      await refresh();
      notice(`${imported.length} downloaded map${imported.length===1?'':'s'} opened. Original downloads and existing map drafts are preserved.${destination==='convert'?' Review the target runtime, required tools and conversion checks before building.':''}`,'success');
    }finally{setBusy(false);}
  }
  async function importAnimations(paths:string[]){
    const project=historyRef.current.current;if(!project){notice('Open a map or source project before dropping animations.','error');return;}
    setBusy(true);try{const imported=await call<import('./animation').AnimationAsset[]>('import_animation_sources',{projectId:project.id,paths});const current=documentsRef.current.documents.find(d=>d.id===project.id)?.history.current;
      if(imported.length&&current){dispatchDocument({type:'history',id:project.id,action:{type:'edit',project:{...current,animations:[...(current.animations??[]),...imported]},description:'Drop animation sources into the project'}});dispatchDocument({type:'select',id:project.id});setWorkspace('machinima');notice(`Imported ${imported.length} animation source${imported.length===1?'':'s'}. Choose a biped in Machinima.`,'success');}
    }catch(error){notice(String(error),'error');}finally{setBusy(false);}
  }
  function chooseSavedProject(){window.dispatchEvent(new CustomEvent('gs:open-work',{detail:{open:true,section:'projects'}}));}
  async function openSavedProjectWindow(id:string){
    if(!native||busy||closing)return;
    setBusy(true);try{
      const existing=documentsRef.current.documents.find(d=>d.id===id);
      if(existing)await flushWindowHandoff(id);
      const open=existing?null:await call<OpenProject>('open_project',{id});
      const project=existing?.history.current??open!.project;
      await call('open_project_window',{id,workspace:rememberedWorkspace(project!,existing?.inspection??open?.inspection),another:true,observe:!!existing});
      await workspaceWindows.refresh();
    }catch(error){notice(String(error),'error');}finally{setBusy(false);}
  }
  async function openProject(id: string, stayInWorkspace?: Workspace, expectedTag?: SourceTagIdentity) {
    const requestedNavigation=++workspaceNavigation.current;
    function acceptSource(open:OpenProject){
      if(!expectedTag)return true;
      if(id!==expectedTag.projectId || !matchesSourceTag(open,expectedTag)){
        notice('The source map or its material has changed. Reconnect the original map in BSP Connections.', 'error');
        return false;
      }
      writeMapSession(id,'tags.focus',expectedTag.tagId);
      return true;
    }
    const existing=documentsRef.current.documents.find(d=>d.id===id);
    if(existing?.history.current){
      if(!acceptSource({project:existing.history.current,inspection:existing.inspection}))return false;
      selectMap(id,stayInWorkspace ?? defaultProjectWorkspace(existing.history.current,existing.inspection));
      return true;
    }
    setBusy(true);
    try {
      const prior=historyRef.current;
      if(prior.dirty&&prior.current&&(!native||windowWritersRef.current[prior.current.id]!==false))await save();
      const open = await call<OpenProject>('open_project', { id });
      if(expectedTag && workspaceNavigation.current!==requestedNavigation)return false;
      if(!acceptSource(open))return false;
      await load(open);
      // Compare navigation intent, including leaving and returning to the same route.
      if(workspaceNavigation.current===requestedNavigation)setWorkspace(stayInWorkspace ?? defaultProjectWorkspace(open.project,open.inspection));
      return true;
    } catch (e) {
      notice(String(e), 'error');return false;
    } finally {
      setBusy(false);
    }
  }
  async function openSourceTag(id:string,tagId:number,expected?:SourceTagIdentity) {
    if(expected){
      if(expected.projectId!==id || expected.tagId!==tagId){notice('Select the surface again before opening its source.', 'error');return;}
      await openProject(id,'tags',expected);
      return;
    }
    // Bind focus to the source owner before opening it; the current map may
    // still be the destination while the native document claim is pending.
    writeMapSession(id,'tags.focus',tagId);
    await openProject(id,'tags');
  }
  async function openStudioProject(id:string) {
    writeMapSession(id,'studio.openRequest',true);
    await openProject(id,'quickforge');
    // A retained editor is already mounted, so its initial saved-request effect
    // will not run again. Use the same reveal event as the header indicator.
    requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-live-studio-open',{detail:{projectId:id}})));
  }
  function selectMap(id:string,targetWorkspace?:Workspace){
    const map=documentsRef.current.documents.find(d=>d.id===id);
    if(map?.queuedTitle){void openProject(id,targetWorkspace);return;}
    if(!map?.history.current){notice('This map is no longer open. Choose File → Open saved project… to reopen it.');return;}
    if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    window.dispatchEvent(new Event('gs:save-viewport-context'));
    // A Save shortcut can arrive before the next animation frame. Publish the
    // selected document now so its identity cannot be captured from the old tab.
    // Blurring first commits the old field through its original project owner.
    flushSync(()=>{dispatchDocument({type:'select',id});setWorkspace(targetWorkspace??rememberedWorkspace(map.history.current!,map.inspection));});
  }
  async function flushWindowHandoff(id:string){
    // Commit the focused draft before Save captures it, even if the
    // source window is occluded and its renderer has stopped painting.
    flushSync(()=>{
      if(document.activeElement instanceof HTMLElement)document.activeElement.blur();
    });
    // A blocked writer still needs to resolve its draft. Only an acknowledged
    // observer can skip staging because its edits belong to another window.
    if(!native||windowWritersRef.current[id]!==false){
      await save(false,id,true);
      const latest=documentsRef.current.documents.find(d=>d.id===id);
      if(latest&&native&&windowHistories.current.writable(id))await windowHistories.current.persist(id,latest.history);
    }
    await windowHistories.current.flush(id);window.dispatchEvent(new Event('gs:save-viewport-context'));
  }
  async function detachTagPanel(id:string,tagId:number,anchor?:PanelDragAnchor):Promise<boolean>{
    if(!native||busy||activeJob||closingDocuments.current.has(id))return false;
    if(!documentsRef.current.documents.some(d=>d.id===id)||!windowHistories.current.writable(id)){notice('Open this source map for editing before detaching its tags.');return false;}
    closingDocuments.current.add(id);setBusy(true);
    try{
      await flushWindowHandoff(id);
      await call('open_project_window',{id,workspace:'tags',panel:'object-tags',focusTag:tagId,originWorkspace:workspaceRef.current,...(anchor&&{panelDrag:anchor})});
      const attached=await windowHistories.current.attach(id);setWindowWriters(old=>({...old,[id]:attached.status.writable}));
      if(attached.history)dispatchDocument({type:'window-history',id,history:attached.history});
      return true;
    }catch(error){notice(String(error),'error');return false;}
    finally{closingDocuments.current.delete(id);setBusy(false);}
  }
  async function editHere(id:string){
    try {
      await call('take_project_document',{id});
      const next=await windowHistories.current.attach(id);
      setWindowWriters(old=>({...old,[id]:next.status.writable}));
      if(next.history)dispatchDocument({type:'window-history',id,history:next.history});
    }catch(error){notice(String(error),'error');}
  }
  async function detachWorkspacePanel(panel:string,anchor?:PanelDragAnchor):Promise<boolean>{
    if(!native||busy||activeJob||!canDetachPanel(workspaceRef.current,panel,!!current))return false;
    const id=current?.id;
    if(id&&(!windowHistories.current.writable(id)||closingDocuments.current.has(id))){notice('Choose Edit here in Changes before moving this editing panel.');return false;}
    if(id)closingDocuments.current.add(id);setBusy(true);
    try{
      if(id){
        await flushWindowHandoff(id);
        await call('open_project_window',{id,workspace:workspaceRef.current,originWorkspace:workspaceRef.current,panel,...(anchor&&{panelDrag:anchor})});
        const attached=await windowHistories.current.attach(id);setWindowWriters(old=>({...old,[id]:attached.status.writable}));
        if(attached.history)dispatchDocument({type:'window-history',id,history:attached.history});
      }else await call('open_workspace_window',{workspace:workspaceRef.current,panel,...(anchor&&{panelDrag:anchor})});
      return true;
    }catch(error){notice(String(error),'error');return false;}
    finally{if(id)closingDocuments.current.delete(id);setBusy(false);}
  }
  async function closeMap(id:string,separateWindow:boolean|'main'=false,another=false){
    if(closingDocuments.current.has(id))return false;
    if(!separateWindow&&documentsRef.current.documents.some(d=>d.id===id&&d.queuedTitle)){
      dispatchDocument({type:'close',id});return true;
    }
    const readOnly=native&&windowWritersRef.current[id]===false;
    if(readOnly&&separateWindow==='main')return false;
    const handoffWorkspace=separateWindow==='main'?returnWorkspace()??workspaceRef.current:workspaceRef.current,
      handoffSection=handoffWorkspace==='settings'?settingsTab:handoffWorkspace==='learning'?learningSection:null;
    // Stop background journal writes before transferring the native writer
    // lease. Saving the focused edit below is the final acknowledged write.
    closingDocuments.current.add(id);
    setBusy(true);try{
      await flushWindowHandoff(id);
      const document=documentsRef.current.documents.find(doc=>doc.id===id);
      if(!separateWindow&&!readOnly&&document?.history.dirty&&windowHistories.current.writable(id)){
        const choice=await chooseClose(document.history.current?[document.history.current]:[]);
        if(choice==='cancel')return false;
        if(choice==='save')await save(true,id);
        else if(native){await call('discard_project_changes',{id});windowHistories.current.block(id);}
      }
      if(separateWindow){
        if(!native)throw new Error('Separate editor windows require the desktop application.');
        if(separateWindow==='main'){
          await call('return_project_to_main',{id,workspace:handoffWorkspace,panel:new URLSearchParams(location.search).get('panel')});
        }else{
          await call('open_project_window',{
            id,workspace:handoffWorkspace,
            ...(handoffSection?{section:handoffSection}:{}),
            ...(readOnly?{observe:true,another:true}:another?{another:true}:{}),
          });
        }
      }else if(native&&!readOnly)await call('release_project_document',{id});
      await windowHistories.current.release(id);
      const state=documentsRef.current;
      if(state.activeId===id){
        const next=activeDocument(documentReducer(state,{type:'close',id}));
        setWorkspace(next?.history.current?rememberedWorkspace(next.history.current):'library');
      }
      dispatchDocument({type:'close',id});return true;
    }catch(e){notice(String(e),'error');return false;}finally{closingDocuments.current.delete(id);setBusy(false);}
  }
  async function popoutWorkspace(){if(!native){notice('Workspace windows require the desktop application.');return;}if(current&&mapWorkspaces.includes(workspaceRef.current)){if(busy||activeJob){notice('Finish the current map operation before moving its workspace to another window.');return;}await closeMap(current.id,true);return;}try{const section=workspaceRef.current==='learning'?learningSection:workspaceRef.current==='settings'?settingsTab:null;await call('open_workspace_window',{workspace:workspaceRef.current,section,context:section==='academy'?readMapSession<string>('global','learning.lesson','preservation'):null});notice('Workspace opened in a resizable window. Drag it to another monitor.','success');}catch(e){notice(String(e),'error');}}
  async function openWorkspaceView(target:Workspace,another=false){
    if(!native){notice('Workspace windows require the desktop application.');return;}
    try{
      if(current&&mapWorkspaces.includes(target)){
        if(busy){notice('Finish the current map operation before opening another view.');return;}
        await flushWindowHandoff(current.id);
        await call('open_project_window',{id:current.id,workspace:target,observe:true,another});
      }else await call('open_workspace_window',{workspace:target,section:target==='learning'?learningSection:target==='settings'?settingsTab:null,another});
      await workspaceWindows.refresh();
    }catch(e){notice(String(e),'error');}
  }
  async function returnToPlace(route:WorkflowRoute){
    if(mapWorkspaces.includes(route.workspace)&&route.projectId&&!documentsRef.current.documents.some(d=>d.id===route.projectId)){
      if(!await openProject(route.projectId,route.workspace))return;await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    }
    const activeId=documentsRef.current.activeId;
    workflow.restore(mapWorkspaces.includes(route.workspace)&&!route.projectId&&activeId
      ? {...route,projectId:activeId,place:undefined} : route);
  }
  const layoutOperation=useRef(false),startupLayout=useRef(false);
  const [desktopOrb]=useMapState('global','workspace.desktopOrb',false);
  useEffect(()=>{
    if(!native||!ready||getCurrentWindow().label!=='main')return;
    void call('show_spark_companion',{visible:desktopOrb===true}).catch(e=>notice(String(e),'error'));
  },[ready,desktopOrb]);
  useEffect(()=>{
    if(!native)return;const subscription=listen('spark:command-hub',()=>window.dispatchEvent(new CustomEvent('gs:open-work',{detail:{open:true}})));
    return()=>{void subscription.then(unlisten=>unlisten());};
  },[]);
  const [layoutName,setLayoutName]=useMapState('global','workspace.layoutName','Studio');
  const [layoutNames,setLayoutNames]=useState<string[]>([]);
  const listWorkspaceLayouts=()=>{if(native)void call<string[]>('workspace_layout_names').then(setLayoutNames).catch(e=>notice(String(e),'error'));};
  async function saveWorkspaceLayout(){
    if(!native||layoutOperation.current)return;layoutOperation.current=true;
    try{await windowHistories.current.flush();await workspaceWindows.capture();const layout=await call<SavedWorkspaceLayout>('save_workspace_layout',{name:layoutName});listWorkspaceLayouts();notice(`Saved “${layoutName.trim()}” · ${layout.windows.length} workspace window${layout.windows.length===1?'':'s'}. Source changes keep their own recovery history.`,'success');}
    catch(e){notice(String(e),'error');}finally{layoutOperation.current=false;}
  }
  async function restoreWindowView(row:SavedWorkspaceWindow){
    const failures:string[]=[];
    const restoredIds:string[]=[];
    const ids=[...new Set([...row.view.documents,...(row.view.project?[row.view.project]:[])])];
    for(const id of ids){
      try{
        const existing=documentsRef.current.documents.find(d=>d.id===id)?.history.current;
        const open=existing?null:await call<OpenProject>('open_project',{id});
        const project=existing??open!.project,place=row.view.places?.find(p=>p.project===id);
        const expected=place?place.sourceSha256:(id===row.view.project?row.sourceSha256:undefined);
        if(expected!==undefined&&(project.source?.sha256??null)!==expected)throw Error('Its source revision changed; saved view was not applied');
        if(open){
          const wantsWriter=wasLayoutWriter(row,id);
          try{await load(open,wantsWriter);}catch(reason){
            const owner=await call<import('./windowHistory').WindowHistoryStatus>('read_workspace_history',{projectId:id});
            if(!wantsWriter||!owner.owner||owner.owner===workspaceWindows.label)throw reason;
            await load(open,false);failures.push(`Map ${id}: another open window keeps its editing ownership; restored as a view`);
          }
        }
        if(place)restoreWorkflowPlace({workspace:row.view.workspace,projectId:id,settingsTab,place},project);
        restoredIds.push(id);
      }catch(reason){failures.push(`Map ${id}: ${String(reason)}`);}
    }
    await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    // Loads dispatch asynchronously. Keep every successfully loaded ID even if
    // React has not committed the last document ref when this frame runs.
    const order=[...restoredIds,...documentsRef.current.documents.map(d=>d.id).filter(id=>!restoredIds.includes(id))];
    dispatchDocument({type:'reorder',ids:order});
    if(row.view.project&&restoredIds.includes(row.view.project))dispatchDocument({type:'select',id:row.view.project});
    if(row.view.section&&row.view.workspace==='settings')setSettingsTabState(row.view.section as WorkflowRoute['settingsTab']);
    if(row.view.section&&row.view.workspace==='learning')setLearningSection(row.view.section as LearningSection);
    setWorkspace(row.view.workspace);
    await call('update_workspace_view',{view:{...row.view,documents:order,places:[]}});
    return failures;
  }
  async function restoreWorkspaceLayout(startup = false, savedName = layoutName) {
    if (!native || layoutOperation.current || busy) return;
    layoutOperation.current = true;
    let restoring = false;
    const navigation = workspaceNavigation.current;
    const failures: string[] = [];
    try {
      const name = savedName.trim();
      if (startup) {
        const names = await call<string[]>('workspace_layout_names');
        if (!names.includes(name) || workspaceNavigation.current !== navigation) return;
      }
      const layout = await call<SavedWorkspaceLayout>('read_workspace_layout', {name});
      if (startup && workspaceNavigation.current !== navigation) return;
      restoring = true;
      setBusy(true);
      await save();
      if (startup && workspaceNavigation.current !== navigation) return;
      const main = layout.windows.find(row => row.main)!;
      failures.push(...await restoreWindowView(main));
      await call('restore_workspace_placement',{label:workspaceWindows.label,index:layout.windows.indexOf(main),name});
      for(const [index,row] of layout.windows.entries()){
        if(row.main)continue;
        try{
          const p=row.view.project?(documentsRef.current.documents.find(d=>d.id===row.view.project)?.history.current??(await call<OpenProject>('open_project',{id:row.view.project})).project):null;
          if(row.view.project&&(!p||(p.source?.sha256??null)!==row.sourceSha256))throw Error('Saved map is unavailable or its source identity changed');
          const label=await call<string>(row.view.project?'open_project_window':'open_workspace_window',row.view.project?
            {id:row.view.project,workspace:row.view.workspace,section:row.view.section,observe:!row.writable,panel:row.panel,focusTag:row.focusTag,originWorkspace:row.panel?row.view.workspace:null,another:true}:
            {workspace:row.view.workspace,section:row.view.section,panel:row.panel,another:true});
          // New native windows are registered before their first WebView frame.
          await call('restore_workspace_placement',{label,index,name});
        }catch(e){failures.push(`${row.view.workspace}: ${String(e)}`);}
      }
      await workspaceWindows.refresh();
      notice(failures.length?`Layout restored with ${failures.length} unavailable place${failures.length===1?'':'s'}: ${failures.join(' · ')}`:'Workspace windows restored. Existing source histories and other open windows are preserved.',failures.length?'warning':'success');
    } catch (error) {
      notice(String(error), 'error');
    } finally {
      if (restoring) setBusy(false);
      layoutOperation.current = false;
    }
  }
  const restoredWindow=useRef(false);
  useEffect(()=>{
    if(!native||!ready||!initialDocumentReady)return;
    let alive=true;
    const apply=async()=>{
      if(restoredWindow.current)return;
      try{const row=await call<SavedWorkspaceWindow|null>('workspace_restore_context');if(!row||!alive)return;restoredWindow.current=true;
        const failures=await restoreWindowView(row);if(failures.length)notice(`Workspace restored with unavailable views: ${failures.join(' · ')}`,'warning');
      }catch(reason){notice(`Saved workspace: ${String(reason)}`,'error');}
    };
    const subscription=listen('spark:restore-workspace-view',()=>void apply());void apply();
    return()=>{alive=false;void subscription.then(stop=>stop());};
  },[ready,initialDocumentReady]);
  useEffect(()=>{
    if(!native||!ready||startupLayout.current||getCurrentWindow().label!=='main'||new URLSearchParams(location.search).has('workspace')||new URLSearchParams(location.search).has('project'))return;
    startupLayout.current=true;if(interfacePreferences.restoreWorkspaceLayout)void restoreWorkspaceLayout(true);
  },[ready]);
  async function transferAsset(selection: TransferSelection) {
    if(selection.kind==='obj'){await placeLibraryMesh(selection.item,[0,0,0],null,selection.open);return;}
    const target=historyRef.current.current;
    if(!target)return;
    setBusy(true);
    try {
      if (selection.kind === 'tag') {
        const binding = await prepareAssetImport(target, selection.asset);
        const latest = documentsRef.current.documents.find((d) => d.id === target.id)?.history.current;
        if (!latest)
          throw Error('The target map was closed during import. Extracted tags remain in managed storage.');
        const next = transferTag(attachAssetImport(latest, binding), selection.asset);
        edit(next, 'Import and place ' + selection.asset.name);
        notice(
          `${binding.fileCount} native tags imported with their dependencies. Build the map copy to use the placement in Halo.`,
          'success',
        );
      } else if (selection.kind === 'sound') {
        const binding = await prepareSoundImport(target, selection.item);
        const emitters=await librarySoundEmitters(selection.item,[0,0,0]);
        const latest = documentsRef.current.documents.find((d) => d.id === target.id)?.history.current;
        if (!latest) throw Error('The target map was closed during sound import');
        const next = binding ? attachAssetImport(latest, binding) : latest;
        const scene = next.audioPreview ?? emptySoundScene();
        if(scene.emitters.length+emitters.length>64)throw Error('The map sound emitter limit is full');
        edit(
          { ...next, audioPreview: { ...scene, emitters: [...scene.emitters, ...emitters] } },
          'Place transferred sound ' + selection.item.name,
        );
      }
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    if (!newTitle.trim()) return;
    setBusy(true);
    try {
      if (historyRef.current.dirty) await save();
      await load(await call<OpenProject>('create_project', { title: newTitle.trim() }));
      setCreateModal(false);
      setWorkspace('assets');
      await refresh();
    } catch (e) {
      notice(String(e),'error');
    } finally {
      setBusy(false);
    }
  }
  async function createQuickForge(title: string, template: string, target: RuntimeId, workshop = false) {
    setBusy(true);
    let previewDefaultsReady=false;
    try {
      if (historyRef.current.dirty) await save();
      const open = await call<OpenProject>('create_quickforge_project', { title, template, target });
      if (workshop) writeMapSession(open.project.id, 'forge.bspWorkshop', true);
      if(native){
        try{
          const source=await runtimeTextureSource(target),materials=defaultPreviewMaterials(source);
          if(open.project.quickForge&&materials.length){
            open.project={...open.project,quickForge:{...open.project.quickForge,materials:[...materials,...open.project.quickForge.materials.filter(m=>!materials.some(defaultMaterial=>defaultMaterial.id===m.id))]}};
            await call('update_project',{project:open.project});
            writeMapSession(open.project.id,'forge.materialSource',source.project.id);
            writeMapSession(open.project.id,'forge.assetSource',source.project.id);retainAssetSource(source);
            previewDefaultsReady=true;
          }
        }catch(error){notice('Choose an owned Halo texture source to finish the default materials: '+String(error),'info');}
      }
      await load(open);
      setWorkspace('quickforge');
      await refresh();
      if (native) {
        try {
          notice('Preparing your runtime’s real grass and metal materials…', 'info');
          const defaults = await call<{
            source: OpenProject;
            materials: ForgeMaterial[];
            bindings: NativeAssetImport[];
          }>('prepare_default_halo_materials', { projectId: open.project.id });
          const latest = documentsRef.current.documents.find((d) => d.id === open.project.id)?.history
            .current;
          if (latest?.quickForge) {
            let next = latest;
            for (const binding of defaults.bindings) next = attachAssetImport(next, binding);
            edit(
              {
                ...next,
                quickForge: {
                  ...latest.quickForge,
                  materials: [
                    ...defaults.materials.map((material) => {
                      const current = latest.quickForge!.materials.find((value) => value.id === material.id);
                      const initial = open.project.quickForge!.materials.find(
                        (value) => value.id === material.id,
                      );
                      return current && current.shaderPath !== initial?.shaderPath ? current : material;
                    }),
                    ...latest.quickForge.materials.filter(
                      (material) => !defaults.materials.some((value) => value.id === material.id),
                    ),
                  ],
                },
              },
              'Assign native Halo grass and metal defaults',
            );
            writeMapSession(latest.id, 'forge.assetSource', defaults.source.project.id);
            writeMapSession(latest.id, 'forge.materialSource', defaults.source.project.id);
            retainAssetSource(defaults.source);
            await refresh();
            notice(
              'Real grass and metal are ready. Terrain uses grass; new walls and boxes use metal.',
              'success',
            );
          }
        } catch (error) {
          notice((previewDefaultsReady?'Preview materials assigned. Native tag preparation needs matching source/tools: ':'Native defaults need source setup: ') + String(error), 'info');
        }
      }
    } finally {
      setBusy(false);
    }
  }
  // Keep generated campaign scripts and lighting in the same undoable snapshot.
  async function prepareBuildRevision(project:Project,current:()=>Project|null|undefined,
    options:{lighting?:NativeLighting;missionIntro?:boolean}={}){
    const {lighting,missionIntro}=options;
    const campaign=project.quickForge?.gameMode==='campaign'&&!project.quickForge.native;
    if(!lighting&&!campaign&&missionIntro===undefined)return;
    if(projectMutationPending(project.id)||closingDocuments.current.has(project.id))
      throw Error('Finish the current map edit before building.');
    const release=beginProjectMutation(project.id);
    let failure:Error|undefined;
    try{
      let prepared=project;
      if(campaign||missionIntro!==undefined){
        const {prepareCampaignPlay,prepareCampaignBuild}=await import('./haloScript');
        prepared=missionIntro===undefined?await prepareCampaignBuild(project):await prepareCampaignPlay(project,missionIntro);
      }
      if(lighting)prepared=prepared.quickForge
        ? {...prepared,quickForge:{...prepared.quickForge,nativeLighting:lighting,buildQuality:lighting.quality}}
        : {...prepared,nativeLighting:lighting};
      if(current()!==project||closingDocuments.current.has(project.id))
        throw Error('The map changed during preparation. Review your edits and try again.');
      const description=lighting?'Apply native sky lighting and bake':missionIntro===undefined?'Refresh campaign mission for Build':'Prepare campaign for Play';
      if(prepared!==project&&!edit(prepared,description))
        throw Error('Choose Edit here before building this map.');
    }catch(problem){
      failure=problem instanceof Error?problem:Error(String(problem));
      throw failure;
    }finally{release(failure);}
  }
  async function bakeProjectLighting(projectId:string, lighting:NativeLighting) {
    const findProject=()=>documentsRef.current.documents.find(document=>document.id===projectId)?.history.current;
    const project=findProject();
    if(!project)throw Error('Open the map again before baking its lighting.');
    await prepareBuildRevision(project,findProject,{lighting});
    const prepared=findProject();
    await save(true,projectId);
    if(!prepared||findProject()!==prepared)throw Error('The map changed while saving. Confirm its lighting settings and bake again.');
    const jobId=await call<string>(prepared.quickForge ? 'quickforge_build' : 'start_build',
      prepared.quickForge ? {projectId} : {id:projectId});
    setActiveJob(jobId);
  }
  async function buildQuickForge(immersiveProjectId?:string) {
    const project=historyRef.current.current;
    if(immersiveProjectId!==undefined&&(project?.id!==immersiveProjectId||!project.quickForge))
      throw Error('Return to the map you were editing.');
    if(!project?.quickForge)return;
    if(projectMutationPending(project.id)||closingDocuments.current.has(project.id))
      throw Error('Finish the current map edit before building.');
    await prepareBuildRevision(project,()=>historyRef.current.current);
    const staged=historyRef.current.current;
    if(staged?.id!==project.id||!staged.quickForge||closingDocuments.current.has(project.id))
      throw Error('Return to the map before building.');
    await save(immersiveProjectId!==undefined,project.id);
    const current=historyRef.current.current;
    if(current?.id!==project.id||current.quickForge!==staged.quickForge||current.studio!==staged.studio||
       projectMutationPending(project.id)||closingDocuments.current.has(project.id))
      throw Error('The map changed during Save. Review your changes before compiling.');
    const jobId = await call<string>('quickforge_build', { projectId: project.id });
    setActiveJob(jobId);
  }
  async function importAsset(position?:Vec3,path?:string|import("./modelImport").CopiedModel,expectedSha256?:string,expectedProjectId?:string) {
    const target=historyRef.current.current;
    if (!target) return;
    if(expectedProjectId&&target.id!==expectedProjectId){notice('Return to the handoff’s map before importing this geometry.','error');return;}
    setBusy(true);
    try {
      if (historyRef.current.dirty) await save();
      // Keep the imported file in the library. Placement belongs to document history,
      // so Undo or closing without saving must not leave a second mesh at the origin.
      const scenery=isCeSourceBuild(target,documentsRef.current.documents.find(doc=>doc.id===target.id)?.inspection);
      const existing=typeof path==='object'?await matchingModelCopy(target,path):undefined;
      const result = existing ? {
        project:target,asset:existing,warnings:[],
        mesh:await call<MeshData>('asset_mesh',{id:target.id,...assetMeshScope(target,existing)}),
      } : await call<AssetResult | null>('import_asset', { id: target.id,libraryOnly:true,...(typeof path==="object"?{copied:{name:path.name,obj:path.obj}}:path?{path}:{}),...(expectedSha256?{expectedSha256}:{}) });
      if (result) {
        const latest=documentsRef.current.documents.find(document=>document.id===target.id)?.history.current;
        const {object:imported,project,assignedArtwork}=placeImportedScenery(target,latest??undefined,result,
          documentsRef.current.documents.find(doc=>doc.id===target.id)?.inspection,position,!!existing,typeof path==='object'?path.impact:undefined,
          typeof path==='object'?path.placement:undefined);
        if(!existing)dispatchDocument({type:'history',id:target.id,action:{type:'assets',project:result.project}});
        dispatchDocument({type:'mesh',id:target.id,...assetMeshScope(result.project,result.asset),mesh:result.mesh});
        if(!edit(project,'Place imported model '+result.asset.name))return;
        if(typeof path==='object'&&currentModelCopy()===path)setModelCopy(null);
        writeMapSession(target.id,'world.selection',imported.id);
        writeMapSession(target.id,'forge.workshopSelection',imported.id);
        const guidance=assignedArtwork?'Placed with its saved texture. Change materials in Inspector → Details.':existing?'Placed another copy. Material changes apply to all copies of this model.':scenery?'Assign a Halo shader to each material in Inspector → Details.':'Model imported into this map. Its source preview can be moved and replaced.';
        notice([guidance,...result.warnings].join(' '),'info');
        await refresh();
        return imported.id;
      }
    } catch (e) {
      notice(String(e), 'error');
    } finally {
      setBusy(false);
    }
  }
  async function replacePlacementTexture(projectId:string,placementId:string,assetId:string,file:File,selected:string[],ids?:readonly string[]){
    const doc=()=>documentsRef.current.documents.find(row=>row.id===projectId);
    const original=doc()?.history.current?.assets.find(a=>a.id===assetId);
    const source=doc()?.history.current?.source?.sha256;
    if(!original||!source||!file.size||file.size>16*1024*1024)throw Error('Select a placed model and choose a nonempty DDS file up to 16 MiB.');
    const current=()=>{
      const latest=doc()?.history.current;
      if(!latest||historyRef.current.current?.id!==projectId||latest.source?.sha256!==source||
         !latest.assets.some(a=>a.id===assetId&&a.sha256===original.sha256)||
         !latest.scene.some(row=>row.id===placementId&&row.assetId===assetId)||
         !isCeSourceBuild(latest,doc()?.inspection)||latest.bspAssembly||closingDocuments.current.has(projectId)||
         !windowHistories.current.writable(projectId))throw Error('The placement changed. Select it again.');
      checkArtworkPlacements(latest,assetId,placementId,ids);
      checkArtworkTargets(latest,original,selected);
      return latest;
    };
    current();
    setBusy(true);
    try{
      const encoded=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result).split(',')[1]);
        reader.onerror=()=>reject(reader.error);
        reader.onabort=()=>reject(Error('Texture read cancelled.'));
        reader.readAsDataURL(file);
      });
      const artworkSlots=artworkRevisionSlots(current(),original,selected);
      const result=await call<AssetResult>('import_asset',{id:projectId,libraryOnly:true,artworkSlots,artworkUv:textureMapping(file),artworkDetail:textureDetail(file),
        artwork:[assetId,original.sha256,source,encoded]});
      const latest=current();
      if(JSON.stringify(artworkRevisionSlots(latest,original,selected))!==JSON.stringify(artworkSlots)||
          artworkSlots.some(([name,id])=>result.mesh.artworkMaterials?.[name]!==id))
        throw Error('The saved materials changed. Reopen this placement and choose the texture again.');
      if(!result.project.assets.some(a=>a.id===result.asset.id&&a.sha256===result.asset.sha256)||
          !result.project.assets.some(a=>a.id===original.id&&a.sha256===original.sha256))
        throw Error('The Asset Library changed. Reopen the project before applying the texture.');
      const merged={...result,project:{...result.project,assets:latest.assets.some(a=>a.id===result.asset.id)
        ?latest.assets:[...latest.assets,result.asset]}};
      const next=reviseSceneryArtwork(latest,placementId,original,merged,selected,ids);
      flushSync(()=>{
        dispatchDocument({type:'history',id:projectId,action:{type:'assets',project:merged.project}});
        dispatchDocument({type:'mesh',id:projectId,...assetMeshScope(result.project,result.asset),mesh:result.mesh});
      });
      if(!edit(next,ids?'Change texture on '+ids.length+' placements':'Change this placement’s texture'))throw Error('Select the new model in the Asset Library.');
      notice(ids?'Texture changed on '+ids.length+' placements. Undo restores them together.':'Texture changed on this placement. Undo restores the original.','success');
    }finally{setBusy(false);}
  }

  async function reduceCePlacement(projectId:string, placementId:string, assetId:string, targetTriangles:number, maxError:number, signal:AbortSignal) {
    const document=()=>documentsRef.current.documents.find(row=>row.id===projectId);
    const initial=document();
    const project=initial?.history.current;
    const original=project?.assets.find(asset=>asset.id===assetId&&asset.kind==='obj');
    const mesh=initial?.meshes[assetId];
    if(!project||!original||!mesh)throw Error('Wait for the OBJ preview to load before simplifying it.');
    const current=()=>{
      const latest=document()?.history.current;
      if(!latest||latest.source?.sha256!==project.source?.sha256||!matchesAssetMesh(latest,assetMeshScope(project,original))||
        !latest.scene.some(row=>row.id===placementId&&row.assetId===assetId)||
        !isCeSourceBuild(latest,document()?.inspection)||latest.bspAssembly||closingDocuments.current.has(projectId)||
        !windowHistories.current.writable(projectId))throw Error('The selection or editing window changed. Select the original model and try again.');
      return latest;
    };
    current();
    const {reduceCeMeshInWorker}=await import('./ceModelReduction');
    if(signal.aborted)return;
    const result=await reduceCeMeshInWorker(mesh,targetTriangles,maxError,signal);
    if(signal.aborted)return;
    current();
    if(projectMutationPending(projectId))throw Error('Wait for the current geometry change to finish, then try again.');
    const release=beginProjectMutation(projectId);
    try {
      const copy=await call<AssetResult>('reduce_ce_obj',{id:projectId,assetId,expectedSha256:original.sha256,
        indices:result.indices,partCounts:result.partCounts});
      const latest=document()?.history.current;
      if(!latest||latest.source?.sha256!==project.source?.sha256||copy.project.id!==projectId||
        copy.project.source?.sha256!==project.source?.sha256)return;
      // Keep additions from concurrent imports and never resurrect an old project snapshot.
      const assets=latest.assets.some(a=>a.id===copy.asset.id)?latest.assets:[...latest.assets,copy.asset];
      const merged={...copy,project:{...copy.project,assets}};
      flushSync(()=>{
        dispatchDocument({type:'history',id:projectId,action:{type:'assets',project:merged.project}});
        dispatchDocument({type:'mesh',id:projectId,...assetMeshScope(copy.project,copy.asset),mesh:copy.mesh});
      });
      if(signal.aborted){
        notice('The copy is in the Asset Library. The original placement is unchanged.','info');
        return;
      }
      const {project:next}=reviewedGeometryRevision(current(),assetId,merged,copy.asset.sha256,placementId);
      if(!edit(next,'Use simplified OBJ for this placement'))throw Error('The copy is in the Asset Library. Select the model in the editing window to place it.');
      notice('Simplified to '+copy.asset.triangles.toLocaleString()+' triangles. The original is in the Asset Library.','info');
    } catch(reason) {
      const problem=reason instanceof Error?reason:new Error(String(reason));
      release(problem);
      throw problem;
    } finally {
      release();
    }
  }
  async function applyGeometryRevision(projectId:string,handoffId:string,sha256:string) {
    if(historyRef.current.current?.id!==projectId) throw Error('Return to the reviewed project before applying this geometry.');
    setBusy(true);
    try {
      await save(false,projectId);
      const revision=await call<{path:string;assetId:string}>('pin_geometry_handoff',{projectId,id:handoffId,sha256});
      const result=await call<AssetResult>('import_asset',{
        id:projectId,path:revision.path,expectedSha256:sha256,libraryOnly:true,
      });
      const latest=documentsRef.current.documents.find(document=>document.id===projectId)?.history.current;
      if(!latest?.assets.some(asset=>asset.id===revision.assetId)) throw Error('The original asset is no longer in the project. The reviewed geometry is retained in the asset library.');
      if (result.project.id!==projectId || result.project.source?.sha256!==latest.source?.sha256)
        throw Error('The destination changed. Reopen the original map before applying the revision.');
      // The importer has already registered this copy. Keep it available for
      // review even if it cannot replace the current pair on placed objects.
      dispatchDocument({type:'history',id:projectId,action:{type:'assets',project:result.project}});
      dispatchDocument({type:'mesh',id:projectId,...assetMeshScope(result.project,result.asset),mesh:result.mesh});
      const {count,project}=reviewedGeometryRevision(latest,revision.assetId,result,sha256);
      if(project!==latest&&!edit(project,'Apply reviewed Blender geometry')) {
        throw Error('The editing window changed before the placements could be updated.');
      }
      return { count, assetId: result.asset.id };
    } finally {
      setBusy(false);
    }
  }

  async function importTagSound(projectId: string) {
    setBusy(true);
    try {
      await save(false, projectId);
      const result = await call<{project: Project; asset: import('./types').Asset} | null>(
        'import_custom_sound', {projectId,nativeReplacement:true},
      );
      if (result) {
        dispatchDocument({type:'history', id: projectId, action:{type:'assets', project: result.project}});
        await refresh();
      }
    } catch (reason) {
      notice(String(reason), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function importSound(position?:Vec3,path?:string){
    const target=historyRef.current.current;if(!target)return false;setBusy(true);
    try{await save(false,target.id);const result=await call<{project:Project;asset:import('./types').Asset}|null>('import_custom_sound',{projectId:target.id,...(path?{path}:{})});if(!result)return false;
      dispatchDocument({type:'history',id:target.id,action:{type:'assets',project:result.project}});
      const latest=documentsRef.current.documents.find(document=>document.id===target.id)?.history.current;if(!latest)return false;
      const scene=latest.audioPreview??emptySoundScene();if(scene.emitters.length>=64)throw Error('The sound scene is full; the file is retained in the asset library.');
      const emitter=createEmitter(0,result.asset.name.slice(0,120),position??[0,0,0]);emitter.sourceProjectId=target.id;emitter.sourceSha256=result.asset.sha256;emitter.customSound={assetId:result.asset.id,sha256:result.asset.sha256};emitter.loop=false;emitter.event='manual';emitter.bus='effects';
      edit({...latest,assets:result.project.assets,audioPreview:{...scene,emitters:[...scene.emitters,emitter]}},'Place custom sound '+result.asset.name);writeMapSession(target.id,'sound-emitter-selection',emitter.id);await refresh();notice('Custom sound imported into the saved spatial mix.','success');return true;
    }catch(reason){notice(String(reason),'error');return false;}finally{setBusy(false);}
  }
  async function importDroppedAssets(paths:string[],point?:Vec3){
    const target=historyRef.current.current?.id;if(!target){notice('Open a map or asset project before importing custom files.','info');return;}
    for(const path of paths){if(historyRef.current.current?.id!==target){notice('Remaining files were not imported because the active map changed.','info');break;}if(isModelDrop(path))await importAsset(point,path);else await importSound(point,path);}
  }
  const [placement, setPlacement] = useState<ReturnType<typeof workshopPlacement> | null>(null);
  function placeWorkshopModel(project: Project, assetId: string) {
    if (workspaceRef.current !== 'assets' || documentsRef.current.activeId !== project.id || placement) return;
    const asset = project.assets.find(a => a.kind === 'obj' && a.id === assetId);
    if (!asset || busy || activeJob || projectMutationPending(project.id) || closingDocuments.current.has(project.id)) {
      notice('Finish the current operation and select an available model.', 'warning');
      return;
    }
    if (native && !windowHistories.current.writable(project.id)) {
      notice('Choose Edit here in Changes before placing a model.', 'warning');
      return;
    }
    writeMapSession(project.id, 'level.creating', false);
    writeMapSession(project.id, 'level.target', 'source');
    setWorkspace('world');
    const navigation = workspaceNavigation.current;
    const request = workshopPlacement(project, asset, () =>
      workspaceRef.current === 'world' && workspaceNavigation.current === navigation &&
      documentsRef.current.activeId === project.id && !closingDocuments.current.has(project.id) &&
      !projectMutationPending(project.id) ? historyRef.current.current : null,
    problem => {
      setPlacement(null);
      if (problem) notice(problem, 'warning');
    });
    setPlacement(request);
  }
  useEffect(() => {
    if (!placement) return;
    if (workspace !== 'world' || current?.id !== placement.projectId || busy || activeJob) {
      placement.cancel('Model placement cancelled.');
      return;
    }
    const cancel = () => placement.cancel('Model placement cancelled.');
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    };
    const timer = window.setTimeout(() => placement.cancel('The viewport was not ready. Try placing the model again.'), 10000);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancel);
    };
  }, [placement, workspace, current?.id, busy, activeJob]);

  async function placeLibraryMesh(item:ViewportAsset,position:Vec3,replaceId?:string|null,fromPanel?:OpenProject|null){
    if(item.kind!=='mesh')return;
    const target=historyRef.current.current;
    if(!target)return;
    setBusy(true);
    try{
      let asset=item.asset;
      const copying=item.sourceId!==target.id;
      let donor:OpenProject|null=null;
      let nearCopy:AssetResult['asset']|undefined;
      let copiedArtwork:AssetResult['mesh']|undefined;
      if(copying){
        // Use one donor snapshot for both the native copy and the later
        // material remap. The active library may change while disk I/O runs.
        donor=librarySource(documentsRef.current.documents,item.sourceId) ??
          (fromPanel?.project.id===item.sourceId ? fromPanel : null);
        const inspection=documentsRef.current.documents.find(document=>document.id===target.id)?.inspection??null;
        if(!donor && isCeSourceBuild(target,inspection))
          throw Error('Reopen the model’s source map so Spark can check its materials and detail levels.');
        const detail=transferCeDetail(target,inspection,donor,item.asset);
        await save(false,target.id);
        const result=await call<AssetResult & {nearAsset?:AssetResult['asset']}>('copy_project_asset',{
          sourceId:item.sourceId,assetId:item.asset.id,targetId:target.id,expectedSha256:item.asset.sha256,detail,
        });
        if(result.project.id!==target.id || result.project.source?.sha256!==target.source?.sha256)
          throw Error('The target map changed during the copy. Reopen the destination map.');
        asset=result.asset;
        nearCopy=result.nearAsset;
        copiedArtwork=result.mesh;
        // Undo removes the placement and its assignments together. Both
        // imported sources stay in the library for another placement or Redo.
        flushSync(()=>{
          dispatchDocument({type:'history',id:target.id,action:{type:'assets',project:result.project}});
          dispatchDocument({type:'mesh',id:target.id,...assetMeshScope(result.project,asset),mesh:result.mesh});
        });
      }
      const doc=documentsRef.current.documents.find(document=>document.id===target.id);
      const latest=doc?.history.current;
      if(!doc || !latest || latest.source?.sha256!==target.source?.sha256)
        throw Error('Return to the original map to place this model from the Asset Library.');
      const old=replaceId?latest.scene.find(object=>object.id===replaceId):undefined;
      if(replaceId&&!old)throw Error('The selected object is no longer available.');
      const object={...(old??{id:crypto.randomUUID(),position,rotation:[0,0,0] as Vec3,scale:[1,1,1] as Vec3,visible:true,sourceOffset:null,rotationOffset:null}),name:asset.name,kind:'Workshop mesh',tagId:null,assetId:asset.id,sourceModel:null};
      let next:Project={...latest,assets:latest.assets.some(value=>value.id===asset.id)?latest.assets:[...latest.assets,asset],
        scene:old?latest.scene.map(value=>value.id===old.id?object:value):[...latest.scene,object]};
      if(copying){
        if (nearCopy&&!isCeSourceBuild(next,doc.inspection))
          throw Error('The build target changed. Return to Custom Edition and place the model again.');
        next=transferCeMaterials(next,doc.inspection,asset,donor,item.asset,nearCopy,copiedArtwork);
      }
      if(!edit(next,`${old?'Replace':'Place'} custom model ${asset.name}`))return;
      writeMapSession(target.id,'world.selection',object.id);
      writeMapSession(target.id,'forge.workshopSelection',object.id);
      if (!copying && !old && placement?.projectId === target.id && placement.assetId === asset.id) {
        notice('Placed ' + asset.name + ' at the center of the view. Ctrl+Z removes the placement.', 'success');
      }
      if(copying){
        const ce=isCeSourceBuild(next,doc.inspection);
        const matched=Object.keys(next.ceSceneryMaterials?.[asset.id]??{}).length;
        const pending=ce && matched<asset.materials.length;
        notice(!ce?'OBJ copied and placed. Ctrl+Z removes the placement.':
          `Placed ${asset.name}${nearCopy?' with both detail levels':''}. Assigned ${matched}/${asset.materials.length} materials.`+
          (pending?' Assign the rest in Inspector → Details → CE scenery materials.':''),
          pending?'warning':'success');
        await refresh();
      }
      return object.id;
    }catch(reason){notice(String(reason),'error');}finally{setBusy(false);}
  }
  const immersiveTestBusy=useRef(false);
  async function immersivePlaytest(projectId:string,release:()=>Promise<void>,update:(status:string)=>void,signal:AbortSignal,desktop?:DesktopProfile){
    const preview=desktop?getForerunnerPreview():'default';
    if(immersiveTestBusy.current)throw Error('A playtest is already preparing.');
    immersiveTestBusy.current=true;
    let unsubscribe:(()=>void)|undefined, unsubscribeReuse:(()=>void)|undefined;
    try{
      const selectedGame=()=>historyRef.current.current?.studio?.server?.gameTypes?.find(game=>game.id===desktop?.gameTypeId);
      const pairMode=desktop?.localPair?historyRef.current.current?.quickForge?.gameMode:undefined;
      const originalGame=desktop?.gameTypeId?JSON.stringify(selectedGame()):undefined;
      const checkCurrent=()=>{
        signal.throwIfAborted();
        if(historyRef.current.current?.id!==projectId||windowWritersRef.current[projectId]!==true)
          throw Error('Return to the editing window for this map before starting the playtest.');
        if(desktop?.gameTypeId&&(!originalGame||originalGame!==JSON.stringify(selectedGame())))
          throw Error('The selected game type changed. Check its rules and choose Play again.');
        if(desktop?.stockMode||desktop?.localPair||desktop?.checkPickups||desktop?.crossingStart){
          const map=historyRef.current.current;
          const target=map.buildTargets?.find(item=>item.id===map.activeBuildTarget);
          const scenario=documentsRef.current.documents.find(doc=>doc.id===projectId)?.inspection?.header.scenarioType
            ?? data.entries.find(entry=>entry.id===projectId)?.scenarioType;
          const multiplayer=localCeMultiplayer(target,map.quickForge,map.source?.cacheVersion,scenario);
          if(desktop.stockMode&&(!multiplayer||desktop.gameTypeId||desktop.crossingStart||desktop.combatTest))
            throw Error('Choose a built-in mode on a CE multiplayer map and press Play again.');
          const crossing=desktop.crossingStart;
          if(crossing&&(!multiplayer||map.quickForge||desktop.checkPickups||desktop.gameTypeId||desktop.localPair||desktop.combatTest||
              !crossingStartChoices(map.bspAssembly).some(({start,canDrive})=>start.route===crossing.route&&start.fromDonor===crossing.fromDonor&&(!crossing.drive||canDrive))))
            throw Error('Choose a crossing in the saved CE world or return to regular spawns.');
          if(desktop.checkPickups&&(desktop.localPair||desktop.combatTest||!multiplayer||!(hasImportedPickup(map)||hasPickupRules(map)||hasVehicleRules(map))))
            throw Error('To check spawns, use a solo CE match with imported pickups, edited pickup settings or vehicle mode changes.');
          if(desktop.localPair&&(preview!=='default'||map.quickForge?.gameMode!==pairMode||
              !(multiplayer&&!desktop.combatTest||!desktop.gameTypeId&&localCeCampaign(target,map.quickForge))))
            throw Error('Choose Play again with a CE campaign or multiplayer map and the default renderer. AI combat testing requires a campaign.');
        }
        return historyRef.current.current;
      };
      checkCurrent();
      update(desktop?'Checking Forerunner…':'Checking Forerunner VR…');
      const profile=desktop?.registration??(await call<RuntimeRegistration[]>('list_runtime_registrations')).find(item=>item.runtimeId==='openCe');
      if(!profile)throw Error('Connect and review the Forerunner Windows64 OpenXR build in Settings & tools.');
      const plan=await call<{executableSha256:string}>('inspect_runtime_launch',{registration:profile});
      const expected=desktop?{desktop:true,gameTypeId:desktop.gameTypeId,stockMode:desktop.stockMode,...(desktop.crossingStart?{crossingStart:desktop.crossingStart}:{}),...(desktop.localPair?{localPair:true}:{}),expectedRegistration:profile,expectedExecutableSha256:desktop.sha256}:{expectedRegistration:profile,expectedExecutableSha256:plan.executableSha256,
        ...Object.fromEntries(VR_PLAYTEST_CONTROLS.map(control=>[control.argument,readMapSession<boolean>(projectId,control.key,false)===true]))};
      await call('runtime_rebuild_check_vr',expected);
      const input=checkCurrent();
      if(desktop?.convertedBuildId&&desktop.missionIntro!==undefined)
        throw Error('Choose a campaign project to play this mission.');
      if(!desktop?.convertedBuildId&&(desktop?.missionIntro!==undefined||
          (input.quickForge?.gameMode==='campaign'&&!input.quickForge.native))){
        update('Preparing mission objectives and scenes…');
        await prepareBuildRevision(input,checkCurrent,{missionIntro:desktop?.missionIntro});
      }
      const staged=checkCurrent();
      update(desktop?.crossingStart?'Checking the saved crossing…':'Saving and checking this map…');
      await save(true,projectId);
      const checkRevision=()=>{
        const current=checkCurrent();
        if(current.quickForge!==staged.quickForge||current.studio!==staged.studio||
           projectMutationPending(projectId)||closingDocuments.current.has(projectId))
          throw Error('The map changed during preparation. Review your edits and choose Play again.');
        return current;
      };
      const project=checkRevision();
      // A converted cache is already built. Never substitute a CE edit plan or original copy.
      const converted=desktop?.convertedBuildId;
      const workingSource=converted?null:await call<{expectedBuildId:string;expectedSourceDirectory:string}|{reuseBuildId:string}|{verifiedCopyId:string}|{copyRevision:string}|{editPlanId:string}|null>('runtime_rebuild_check_vr',{projectId,...expected,checkPickups:desktop?.checkPickups});
      checkRevision();
      if(desktop&&!converted&&!project.quickForge&&!project.activeBuildTarget&&project.source?.cacheVersion===609&&
        (!workingSource||!('copyRevision' in workingSource||'verifiedCopyId' in workingSource||'editPlanId' in workingSource))){
        throw Error('This map needs a native build. Choose Custom Edition under Build for in Build & playtest, then check the map and source files.');
      }
      let jobId:string;
      if(converted){
        if(project.conversionProfile!=='mcc-multiplayer-ui'||project.source?.cacheVersion!==609||project.quickForge||project.bspAssembly||
          desktop?.localPair||desktop?.stockMode||desktop?.gameTypeId||desktop?.checkPickups||desktop?.crossingStart||desktop?.combatTest){
          throw Error('Refresh the MCC build checks and choose Play MCC build again.');
        }
        update('Checking the converted MCC map…');
        jobId=converted;
      }else if(workingSource&&'editPlanId' in workingSource){
        if(!desktop||desktop.crossingStart||project.quickForge)throw Error('Unexpected edited map. Choose Play again.');
        update('Applying supported edits to a private map copy…');
        const edit=await call<import('./smartEdit').EditExecution>('smart_edit_execute',{planId:workingSource.editPlanId});
        if(edit.route!=='directCache'||edit.status!=='validated'||edit.record?.target!=='ce-direct'||
          edit.record.id!==edit.jobId||!edit.record.sha256)throw Error('The edited map did not pass validation. Review Save a map copy before playing.');
        jobId=edit.jobId;
      }else if(workingSource&&'copyRevision' in workingSource){
        if(!desktop||desktop.crossingStart||project.quickForge)throw Error('Unexpected CE source. Choose Play again.');
        update('Verifying a private copy of the original CE map…');
        jobId=await call<string>('validate_existing',{id:projectId,playRevision:workingSource.copyRevision});
      }else if(workingSource&&'verifiedCopyId' in workingSource){
        if(!desktop||desktop.crossingStart||project.quickForge)throw Error('Unexpected CE copy. Choose Play again.');
        jobId=workingSource.verifiedCopyId;
        update('Checking the saved CE map copy before play…');
      }else if(workingSource&&'reuseBuildId' in workingSource){
        if(!desktop?.crossingStart)throw Error('Unexpected crossing build. Choose Play again.');
        jobId=workingSource.reuseBuildId;
        update('Reusing the verified build for this crossing…');
      }else{
        const terminal=new Map<string,JobEvent>();
        type Reuse={projectId:string;jobId:string;buildId:string;sha256:string};
        const reused=new Map<string,Reuse>();
        if(project.quickForge&&!workingSource){
          unsubscribeReuse=await listen<Reuse>('spark:forge-reused',({payload})=>{
            if(payload.projectId===projectId)reused.set(payload.jobId,payload);
          });
        }
        unsubscribe=await listen<JobEvent>('spark:job',({payload})=>{
          if(payload.projectId===projectId&&payload.progress===100)terminal.set(payload.jobId,payload);
        });
        checkRevision();
        jobId=workingSource
          ? await call<string>('build_working_tags',{projectId,...workingSource})
          : await call<string>(project.quickForge?'quickforge_build':'start_build',project.quickForge?{projectId}:{id:projectId});
        if(!terminal.has(jobId))setActiveJob(jobId);
        const deadline=Date.now()+20*60_000;
        for(;;){
          checkCurrent();
          const done=terminal.get(jobId);
          if(done&&(done.severity==='error'||['failed','blocked','cancelled'].includes(done.phase)))throw Error(done.message);
          const history=await call<ProjectBuildHistory>('project_build_history',{id:projectId});
          const reuse=reused.get(jobId);
          const result=history.builds.find(build=>build.id===(reuse?.buildId??jobId));
          if(reuse){
            if(!result||result.status!=='validated'||!reuse.sha256||result.sha256!==reuse.sha256)
              throw Error('The previous map no longer matches the verified build. Save and rebuild it before playing.');
            jobId=result.id;
            update('The saved map matches its verified build. Starting Forerunner…');
            break;
          }
          if(result?.status==='validated')break;
          if(result)throw Error(result.message||'Native map validation failed.');
          if(Date.now()>deadline)throw Error('The build is still in progress. Review the native build before starting this playtest.');
          await new Promise(resolve=>setTimeout(resolve,1000));
        }
      }
      checkCurrent();
      if(documentsRef.current.documents.find(map=>map.id===projectId)?.history.dirty)throw Error('Save and rebuild the newer edits before starting the playtest.');
      await call('runtime_rebuild_check_vr',{projectId,vrBuildId:jobId,...expected});
      checkCurrent();
      update('Map verified. Switching to Forerunner…');
      await release();
      checkCurrent();
      const session=await call<{detail:string}>('runtime_rebuild_start',{projectId,confirmedRestart:true,runtimeId:'openCe',...(desktop?{desktopBuildId:jobId,worldTracing:preview==='default'?undefined:preview,combatTest:desktop.combatTest,...(desktop.checkPickups?{checkPickups:true}:{}),replaceSessionId:desktop.replaceSessionId}:{vrBuildId:jobId}),...expected});
      update(session.detail);
      notice(session.detail,'success');
    }catch(error){
      if(!signal.aborted)notice(String(error),'error');
      throw error;
    }finally{
      unsubscribeReuse?.();
      unsubscribe?.();
      immersiveTestBusy.current=false;
    }
  }
  async function startBuild() {
    if (!current) return;
    try {
      if (historyRef.current.dirty) await save(true);
      const job = await call<string>('start_build', { id: current.id });
      setActiveJob(job);
      notice(current.shapeDraft?.vehicleMount?'Mesh attachment build started.':'Conversion started. The build log records tool output and validation results.', 'success');
    } catch (e) {
      notice(String(e),'error');
    }
  }
  async function applySettings(settings: Settings) {
    try {
      const d = await call<Bootstrap>('save_settings', { settings });
      if (JSON.stringify([data.settings.mccDirectory,data.settings.steamDirectory,data.settings.resourceDirectory]) !==
        JSON.stringify([settings.mccDirectory,settings.steamDirectory,settings.resourceDirectory]))
        window.dispatchEvent(new Event('guilty-spark-runtime-connections-changed'));
      if(settings.preferredHalo&&settings.preferredHalo!==data.settings.preferredHalo)setDependencyRuntime(settings.preferredHalo);
      setData(d);
      notice('Preferences saved.','success');
    } catch(error) {notice(String(error),'error');throw error;}
  }
  const commonEmpty = (
    <Empty icon={<FolderOpen size={30} />} title="Choose a world to work on">
      Open a project from your library, import a Halo map, or create an asset workspace.
      <div className="empty-actions">
        <button onClick={() => setWorkspace('library')}>
          <LibraryBig size={15} />
          Map library
        </button>
        <button className="primary" onClick={() => void importFiles()}>
          Import map
        </button>
      </div>
    </Empty>
  );
  function reviewAiStart(projectId:string,key='world.ai-start'){
    if(historyRef.current.current?.id!==projectId)return;
    const draft=readMapSession<{projectId:string;reviewRequest?:number}|null>(projectId,key,null);
    if(!draft||draft.projectId!==projectId)return;
    writeMapSession(projectId,key,{...draft,reviewRequest:Date.now()});setWorkspace('scenario');
  }
  function openCompiledForConnections(projectId: string, buildId: string) {
    return action(async () => {
      await save(false, projectId);
      const opened = await call<OpenProject>('open_built_map', {projectId,buildId});
      rememberCompiledSource(projectId,buildId,opened.project);
      writeMapSession(opened.project.id,'bsp.open',true);
      await load(opened);
      await refresh();
      setWorkspace('quickforge');
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',
        {detail:{id:'construction'}})));
    }, 'Compiled map opened in Construction.');
  }
  function forgeView(project:Project|null,map?:MapDocument){return <QuickForge library={{documents:documents.documents,onImportModel:importAsset,onImportSound:importSound,onPlaceMesh:placeLibraryMesh,onSaveMap:id=>save(true,id),onOpenSourceTag:openSourceTag,busy}} key={project?.id??'new'} project={project} data={data} edit={edit} onDefaultMaterials={materials=>materialDefaults(project!.id,materials)} onSharedDocument={document=>dispatch({type:'forge-remote',projectId:project!.id,document})} onCreate={createQuickForge} onSave={persist=>save(persist===true,project?.id)} onBuild={buildQuickForge} onConnectBuild={openCompiledForConnections} onBakeLighting={bakeProjectLighting} immersiveWritable={!native||windowWriters[project?.id??'']===true} onImmersiveWorkspace={setWorkspace} onImmersiveHistory={project?kind=>applyHistory(kind,project.id):undefined} onImmersivePlaytest={project?(...args)=>immersivePlaytest(project.id,...args):undefined} onSetupFlavor={openCommunityFlavorSetup} onRuntimes={()=>setWorkspace('runtimes')} onLive={()=>setWorkspace('live')} onReviewAiStart={()=>project&&reviewAiStart(project.id)} onReviewTrigger={()=>project&&reviewAiStart(project.id,'world.trigger-volume')} onSettings={openBuildFolders} notify={notice} logs={logs} activeJob={activeJob} epoch={epoch+(map?.savedRevision??0)} dirty={map?.history.dirty??false}/>;}
  function openBipedAnimations(projectId: string, tagId: number) {
    writeMapSession(projectId, 'animation.target', tagId);
    writeMapSession(projectId, 'animation.reveal', true);
    setDockedDirectorProject(null);
    setWorkspace('machinima');
  }
  function sourceView(map?:MapDocument){const project=map?.history.current;return project?.quickForge?forgeView(project,map):project?<Suspense fallback={<div className="loading">Loading map viewer…</div>}><World activeJob={activeJob} onSetupForerunner={()=>openCommunityFlavorSetup('forerunner')} savedSourceModifiedAt={map?.history.saved?.modifiedAt} nativeSourceDirty={map?.history.dirty??false} nativeSourceEpoch={epoch+(map?.savedRevision??0)} onImmersiveWorkspace={setWorkspace} onImmersiveHistory={type=>applyHistory(type,project.id)} onImmersiveBuild={()=>setWorkspace('build')} onImmersivePlaytest={(...args)=>immersivePlaytest(project.id,...args)} immersiveWritable={!native||windowWriters[project.id]===true} library={{documents:documents.documents,onImportModel:importAsset,onImportSound:importSound,onPlaceMesh:placeLibraryMesh,onReplaceTexture:native?replacePlacementTexture:undefined,onReduceModel:native?reduceCePlacement:undefined,onSaveMap:id=>save(true,id),onOpenSourceTag:openSourceTag,busy}} key={project.id} project={project} inspection={map.inspection} assetMeshes={map.meshes} edit={edit} notify={notice} onSelectMap={id=>{void openProject(id,'quickforge');}} onBipedAnimations={tagId=>openBipedAnimations(project.id,tagId)} onReviewAiStart={()=>reviewAiStart(project.id)} onReviewCamera={()=>reviewAiStart(project.id,'world.cutscene-camera')} onReviewTrigger={()=>reviewAiStart(project.id,'world.trigger-volume')} onReviewDevice={()=>reviewAiStart(project.id,'world.device-placement')} onReviewCommand={()=>reviewAiStart(project.id,'world.command-list')} onBeforeResources={persist=>save(persist===true,project.id)} onBakeBuild={startBuild} onBakeLighting={bakeProjectLighting} onResourcesConnected={applyResourceMetadata} onDetachTags={detachTagPanel} onOpenTag={(tagId,sourceId)=>{void openSourceTag(sourceId??project.id,tagId);}}/></Suspense>:forgeView(null);}
  async function openRecordingDirector(shots?: readonly import('./creatorStudio').CameraShot[]) {
    const project=historyRef.current.current;
    if(!project)return;
    try {
      await save(false, project.id);
      window.dispatchEvent(new CustomEvent('guilty-spark-flush-map-view',{detail:project.id}));
      const session=await call<import('./directorSession').DirectorSession>('director_session',{projectId:project.id});
      if (shots?.length) {
        const composition = session.composition;
        if (session.recording || composition.playing) throw Error('Stop playback or recording in the Director before queuing a range.');
        if (composition.shots.length + shots.length > 256) throw Error('The Recording Director holds up to 256 camera keys.');
        const copied = shots.map(({name,durationMs,cameraPosition,lookAt,fov,roll,easing}) =>
          ({id:crypto.randomUUID(),name,durationMs,cameraPosition,lookAt,fov,roll:roll??0,easing:easing??'smooth'}));
        const first = copied[0];
        await call('director_update', {projectId:project.id, revision:session.revision, save:true, idleRequired:true,
          composition:{...composition, shots:[...composition.shots, ...copied], selected:first.id,
            pose:{position:first.cameraPosition, lookAt:first.lookAt, fov:first.fov, roll:first.roll},
            tracking:'free', target:null, startedAtMs:0,
            playheadMs:composition.shots.reduce((total,key)=>total + key.durationMs, 0)}});
      } else if (session.revision === 0 && !session.recording) {
        const pose=readMapSession<{position:number[];target?:number[];quaternion:number[]}|null>(
          project.id,'camera.world.PerspectiveCamera',null);
        if (pose?.position.length===3 && pose.quaternion?.length===4) {
          const [x,y,z,w]=pose.quaternion,p=pose.position;
          const target=pose.target??[p[0]-2*(x*z+w*y),p[1]-2*(y*z-w*x),p[2]-(1-2*(x*x+y*y))];
          await call('director_update',{projectId:project.id,revision:session.revision,
            composition:{...session.composition,pose:{position:p,lookAt:target,fov:55,roll:0}},save:true});
        }
      }
      await call('director_popout',{projectId:project.id});
      if (historyRef.current.current?.id === project.id) {
        setDockedDirectorProject(null);
        if(!shots && workspace==='machinima')setWorkspace('world');
      }
      notice(shots?.length ? 'Camera range queued in Recording Director.' :
        'Recording Director opened. Use its display selector or drag it to another monitor.','success');
    } catch(e) {
      notice(String(e),'error');
    }
  }
  function chooseDrawerWorkspace(id: Parameters<typeof setWorkspace>[0]) {
    markFirstVisitSeen();
    setWorkspace(id);
    playInterfaceCue('select');
  }
  function libraryView(){return (<Library
          data={data}
          onWorkspace={setWorkspace}
          onImport={() => void importFiles()}
          onForerunner={()=>openCommunityFlavorSetup('forerunner')}
          onRuntime={id=>{
            writeMapSession(current?.id??'global','hosting.runtime',id);
            writeMapSession('global','tools.dashboard','tools');
            if(id!=='chupathingyCe'&&id!=='mccSteam')writeMapSession('global','tools.compatibilityOpen',true);
            setDependencyRuntime(id);setSettingsTab('tools');setWorkspace('settings');
          }}
          onMccTools={()=>{setDependencyRuntime('mccSteam');openDependencySetup();}}
          onBatchSources={entries=>dispatchDocument({type:'queue',entries})}
          onNew={() => setCreateModal(true)}
          onNewMap={() => setCreateModal('multiplayer')}
          onFindMaps={() => setWorkspace('map-finder')}
          onMapIntent={() => { void loadWorld().catch(()=>{/* The editor handles import errors on open. */}); }}
          onOpen={(e) => void openProject(e.id)}
          onInbox={() => void action(() => call('reveal_folder', { kind: 'inbox' }))}
          onInitializeInbox={() =>
            void action(async () => {
              setData(await call<Bootstrap>('initialize_mcc_inbox'));
            }, 'MCC Inbox initialized.')
          }
          busy={busy}
        />);}
  const inLevelEditor=workspace==='world'||workspace==='quickforge'||workspace==='live';
  const otherKey=`${mapWorkspaces.includes(workspace)?current?.id??'empty':'global'}:${workspace}`;
  if(ready&&!inLevelEditor&&workspace!=='library'){
    visitedWorkspaces.current.delete(otherKey);
    visitedWorkspaces.current.set(otherKey,{workspace,projectId:mapWorkspaces.includes(workspace)?current?.id??null:null});
  }
  for(const [key,view] of visitedWorkspaces.current)if(view.projectId&&!documents.documents.some(d=>d.id===view.projectId))visitedWorkspaces.current.delete(key);
  function retainedWorkspaces(){
    const warm=new Set([...visitedWorkspaces.current.keys()].slice(-previewBudgets().warmEditors));
    return [...visitedWorkspaces.current].map(([key,view])=>{
      const map=view.projectId?documents.documents.find(d=>d.id===view.projectId):activeMap;
      return <RetainedLevelView key={key} id={`workspace:${key}`} active={!inLevelEditor&&otherKey===key} graphicsResident={warm.has(key)}>
        <Suspense fallback={<div className="loading">Opening workspace…</div>}><WorkspaceSession id={view.projectId??'global'} workspace={view.workspace}>{['machinima','assets','tags','settings','interface','compare'].includes(view.workspace)?workspaceContent(view.workspace,map):<PagedSurface name={view.workspace} label={view.workspace+' workspace'} fill>{workspaceContent(view.workspace,map)}</PagedSurface>}</WorkspaceSession></Suspense>
      </RetainedLevelView>;
    });
  }
  if(ready&&workspace==='library')visitedHome.current=true;
  if(inLevelEditor&&ready){const id=current?.id??'new';visitedLevelViews.current.delete(id);visitedLevelViews.current.add(id);}
  for(const id of visitedLevelViews.current)if(id!=='new'&&!documents.documents.some(map=>map.id===id))visitedLevelViews.current.delete(id);
  function retainedLevels(){
    // Keep the two most recently used maps warm. The editor components, native
    // payloads, draft/history and camera session survive graphics retirement.
    const warm=new Set([...visitedLevelViews.current].filter(id=>id!=='new').slice(-previewBudgets().warmEditors));
    return [...visitedLevelViews.current].map(id=>{
    const map=documents.documents.find(map=>map.id===id),project=map?.history.current??null;
    const active=inLevelEditor&&id===(current?.id??'new');
    return <RetainedLevelView key={id} id={id} active={active} graphicsResident={warm.has(id)}
      parkedInputs={[map,documents.documents,data,epoch,busy,activeJob,logs,windowWriters]} renderGraphics={!requestedPanel(location.search,workspace)}>
      <Suspense fallback={<div className="loading">Opening level editor…</div>}>
        <LevelEditorWorkspace defaultRuntime={data.settings.preferredHalo??undefined} entries={data.entries} onBuild={()=>setWorkspace('build')} project={project} inspection={map?.inspection??null} assetMeshes={map?.meshes??{}} intent={active?workspace as 'world'|'quickforge'|'live':'world'} onSourceEdit={edit} onImportMap={()=>void importFiles()} onContinue={id=>void openProject(id,'world')}
          onOpenWorkshop={()=>setCreateModal('workshop')} onEditingWorkspaceChange={setWorkspace}
          source={<WorkshopPlacement.Provider value={active && workspace === 'world' && !busy && !activeJob ? placement : null}>{sourceView(map)}</WorkshopPlacement.Provider>}
          newMap={forgeView(null)} notify={notice} onBeforeResources={persist=>save(persist===true,project?.id)} onResourcesConnected={applyResourceMetadata}
          onOpenMap={async()=>{await save(false,project?.id);const opened=await call<OpenProject>('live_mcc_import_map');await load(opened);await refresh();}}/>
      </Suspense>
    </RetainedLevelView>;
  });}
  function workspaceContent(target:Workspace,map:MapDocument|undefined) {
    // Retained workspaces always receive their own latest document. Never bind
    // a hidden editor to whichever map happens to be active in this window.
    const workspace=target,current=map?.history.current??null,inspection=map?.inspection??null,meshes=map?.meshes??{},history=map?.history??{...initialHistory,limit:documents.limit},activeMap=map;
    if (workspace === 'learning') return <LearningCenter project={current} inspection={inspection} settings={data.settings} section={learningSection} onSection={setLearningSection} navigate={navigateGuide}/>;
    if (workspace === 'get-started') return <GettingStarted onImport={() => void importFiles()} onCreateMap={() => setCreateModal('multiplayer')} importing={busy} onSetupFlavor={openCommunityFlavorSetup} onWalkthrough={()=>setInterfacePreferences(previous=>({...previous,walkthroughEnabled:true}))} data={data} onApply={applySettings} navigate={target => {
      markFirstVisitSeen();
      if (target === 'host-game') {
        writeMapSession(current?.id ?? 'global', 'hosting.tab', 'hosting');
        setWorkspace('runtimes');
      } else if (target === 'classic-guides') {
        writeMapSession('global', 'learning.legacyOpen', true);
        setWorkspace('academy');
      } else setWorkspace(target);
    }}/>;
    if (workspace === 'features') return <Features project={current} openMaps={documents.documents.length} navigate={navigateGuide}/>;
    if (workspace === 'community') return <CommunityThanks/>;
    if (workspace === 'map-finder') return <CommunityMaps onImport={()=>void importFiles()} onImportConvert={()=>void importFiles(undefined,'build')} currentMapTitle={current?.source?current.title:null} onConvertCurrent={()=>setWorkspace('build')} onLibrary={()=>setWorkspace('library')} busy={busy} onDownloaded={openDownloadedMaps} targetLabel={data.settings.preferredHalo==='mccSteam'||!data.settings.preferredHalo?'MCC Halo 1':data.settings.preferredHalo}/>;
    if (workspace === 'interface' || workspace === 'settings' && settingsTab === 'interface') return <SettingsPanel tab="interface" onTab={selectSettingsTab}><InterfaceStudio resolveMedia={(hash,id,kind,bank)=>{
        const candidates=documents.documents.filter(({history,inspection})=>{
          const project=history.current;
          return project?.source?.sha256.toLowerCase()===hash.toLowerCase() &&
            inspection?.sha256.toLowerCase()===hash.toLowerCase() &&
            (!bank||bitmapResourceSha256(project.source)?.toLowerCase()===bank.toLowerCase()) &&
            inspection.tags.some(tag=>tag.class===kind&&tag.id===id);
        });
        return (candidates.find(d=>d.id===current?.id)??candidates[0])?.history.current?.id;
      }} background={background} key={current?.id} scaleStatus={uiScaleStatus}
      preferences={interfacePreferences} onChange={setInterfacePreferences} onPreview={cue=>{
        audioPlayer.current ??= new UiCuePlayer();
        return audioPlayer.current.play(cue,interfacePreferencesRef.current,true);
      }}
      homeModelSettings={<ShowcaseChoice data={data}/>}
      sourceTags={current?.source && inspection?.sha256.toLowerCase()===current.source.sha256.toLowerCase()?inspection.tags:undefined}
      bitmapProject={current}
      borderPreview={borderArt.art?.url} borderStatus={borderArt.status}
      onChooseBorder={(id,sprite)=>{try{
        if(!current||!inspection)throw Error('Open a map before choosing a border.');
        const image=pinOwnedInterfaceBitmap(current,inspection,id);
        if(sprite)image.sprite=sprite;
        setInterfacePreferences(p=>({...p,borderLayer:{...borderDefaults,...p.borderLayer,image,crop:borderDefaults.crop}}));
      }catch(error){notice(String(error),'error');}}}
      bitmapStatus={ownedHeaderStatus} bitmapLoading={ownedHeaderLoading} bitmapUrl={ownedHeaderArt?.url}
      onOpenMap={()=>setWorkspace('library')}
      soundSource={current?.source&&inspection?.sha256===current.source.sha256?{id:current.id,title:current.title,hash:inspection.sha256}:undefined}
      onAssignSound={(cue,ref)=>setInterfacePreferences(previous=>({...previous,cues:{...previous.cues,[cue]:ref}}))}
      onSoundResources={()=>void action(async()=>{if(!current)return;await save(false,current.id);const open=await call<OpenProject|null>('choose_project_resources',{projectId:current.id});if(open)await applyResourceMetadata(open);})}
      onChooseBitmap={(id,background,sprite)=>{try{
        if(!current || !inspection)throw new Error('Import/open a preserved Halo map before choosing an interface bitmap');
        const pinned=pinOwnedInterfaceBitmap(current,inspection,id);
        if(sprite)pinned.sprite=sprite;
        setInterfacePreferences(previous=>{
          const prior=previous.bitmap;
          const same=prior?.bitmapTagId===id && prior.sprite?.sequence===sprite?.sequence &&
            prior.sprite?.frame===sprite?.frame && matchesOwnedInterfaceBitmap(prior,current,inspection);
          return {...previous,bitmap:same?prior:pinned,bitmapBackground:background};
        });
      }catch(error){notice(String(error),'error');}}}
      onClearBitmap={()=>setInterfacePreferences(previous=>({...previous,bitmap:null,bitmapBackground:false}))}
      onOpenTags={() => {
        setFocusTagId(inspection?.tags.find((tag) => tag.class === 'snd!')?.id ?? null);
        setWorkspace('tags');
      }} /></SettingsPanel>;
    if (workspace === 'settings')
      return (
        <SettingsPanel tab={settingsTab} onTab={selectSettingsTab}>{settingsTab==='storage'?<StorageSettings project={current} settings={data.settings} onEditProject={edit} onBeforeSave={persist=>save(persist===true,current?.id)}/>:settingsTab==='dependencies'?<div className="analysis-page">
          <HeaderRuntime label="Dependency target" ariaLabel="Dependency target runtime" className="field dependency-target"
            includeCompatibility value={dependencyRuntime} onChange={setDependencyRuntime} onSetupFlavor={openCommunityFlavorSetup}/>
          <DependencyPanel project={current} runtime={dependencyRuntime} onSetupChanged={next=>{setData(next);setEpoch(value=>value+1);}} onProjectUpdated={applyDependencyChoice} onChooseAssets={()=>setWorkspace(current?'assets':'library')} onChooseRuntime={()=>{writeMapSession(current?.id??'global','hosting.runtime',dependencyRuntime);writeMapSession('global','tools.dashboard','setup');writeMapSession('global','tools.connectRuntime',dependencyRuntime);writeMapSession('global','tools.downloadOpen',true);if(dependencyRuntime==='chupathingyCe')writeMapSession('global','tools.enginePackage','chupathingy');setSettingsTab('tools');}}/>
        </div>:<GamesTools data={data} project={current} busy={busy}
          onSelectMap={id=>void openProject(id,'settings')} onLibrary={()=>setWorkspace('library')}
          onSetup={id=>{setDependencyRuntime(id);openDependencySetup();}}
          onOpenWorkspace={target=>setWorkspace(target)}><Preferences embedded
          onSetupFlavor={openCommunityFlavorSetup}
          data={data}
          undoLimit={history.limit} onUndoLimit={limit=>dispatch({type:'history-limit',limit})}
          onApply={applySettings}
          onAction={action}
          onRuntimes={() => setWorkspace('runtimes')}
        /></GamesTools>}</SettingsPanel>
      );
    if (workspace === 'compare')
      return (
        <Compare entries={data.entries}
          openMaps={documents.documents.flatMap(({history}) => history.current?.source
            ? [{id:history.current.id,title:history.current.title,version:history.current.source.cacheVersion}]
            : [])} currentId={current?.id} dirty={history.dirty} onSave={() => save()}
          onApplyField={(change, label) => {
            const current = documentsRef.current.documents.find(document => document.id === change.projectId);
            if (!current?.history.current || !current.inspection || documentsRef.current.activeId !== change.projectId)
              throw Error('Activate the Before map to apply this value.');
            if (busy || activeJob || projectMutationPending(change.projectId))
              throw Error('Wait for the current operation before applying the reviewed value.');
            const revised = applyComparedField(current.history.current, current.inspection, change);
            return edit(revised, 'Apply compared value for ' + label);
          }} />
      );
    if (workspace === 'runtimes')
      return <Runtimes project={current} dirty={history.dirty} onSave={() => save(true)} settings={data.settings} onSettings={openDependencySetup} onSetupFlavor={openCommunityFlavorSetup} onOpenWorkspace={(target, intent) => {
          setWorkspace(target);
          if (target === 'build' && intent === 'share' && current) {
            writeMapSession(current.id, 'build.view', 'build');
            setShareBuildProjectId(current.id);
          }
        }} onCollaborate={()=>{setStudioGuide(true);requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',{detail:{id:'co-edit-setup'}})));}} edit={edit} />;
    if (!current) return commonEmpty;
    switch (workspace) {
      case 'firefight': return <Firefight key={current.id} project={current} entries={data.entries} edit={edit} onSave={!activeJob&&windowWriters[current.id]!==false?()=>save(false,current.id):undefined} />;
      case 'creator': return <CreatorStudio kitTarget={buildTagFolder(current,data.settings)} project={current} inspection={inspection} entries={data.entries} readOnly={windowWriters[current.id]===false}
        onSave={!activeJob&&windowWriters[current.id]!==false?()=>save(true,current.id):undefined} onScenario={()=>setWorkspace('scenario')} edit={edit} notify={notice} onOpenRuntimes={() => setWorkspace('runtimes')} onBuild={()=>setWorkspace('build')} onLevelEditor={()=>setWorkspace('quickforge')} onMachinima={()=>setWorkspace('machinima')}/>;
      case 'machinima': if(dockedDirectorProject===current.id)return <DockedDirector key={current.id} projectId={current.id} embedded onPopout={()=>void openRecordingDirector()} onClose={()=>setDockedDirectorProject(null)} onEditLevel={()=>{setDockedDirectorProject(null);setWorkspace('world');}}/>;return <MachinimaWorkspace key={current.id} project={current} inspection={inspection} assetMeshes={meshes} data={data} edit={edit} notify={notice} onResourcesConnected={applyResourceMetadata} onSave={save} onLive={()=>setWorkspace('live')} onEditor={()=>setWorkspace('quickforge')} onDirector={shots=>void openRecordingDirector(shots)} onBuild={()=>setWorkspace('build')}/>;
      case 'tags':
        return (
          <Tags key={current.id} project={current} inspection={inspection} entries={data.entries} hasUnsavedChanges={history.dirty} onSave={()=>save(false,current.id)}
            onBuild={()=>setWorkspace('build')}
            onImportSound={()=>importTagSound(current.id)}
            onLevelEditor={()=>setWorkspace('quickforge')}
            onBipedAnimations={tagId=>openBipedAnimations(current.id,tagId)}
            onNativeEditor={()=>window.dispatchEvent(new CustomEvent('guilty-spark-runtime-tool',{detail:{projectId:current.id,actionId:'editTags'}}))}
            onSelectMap={(id) => { void openProject(id, 'tags'); }} edit={edit} notify={notice}
            focusTagId={documents.activeId===current.id?focusTagId:null} onFocusHandled={()=>writeMapSession(current.id,'tags.focus',null)}
            onResources={()=>void action(async()=>{const id=current.id;await save(false,id);const open=await call<OpenProject|null>('choose_project_resources',{projectId:id});if(open)await applyResourceMetadata(open);return open;},'Map resources connected; sound samples are verified when opened.')}
            onAssignSound={(cue: CueName, ref: LocalCueReference) => {
              setInterfacePreferences((previous) => ({ ...previous, cues: { ...previous.cues, [cue]: ref } }));
              notice(`Assigned ${cue} sound locally. Enable UI audio in Interface Studio to hear it.`, 'success');
            }} />
        );
      case 'assets':
        return (
          <Assets
            key={current.id}
            project={current}
            inspection={inspection}
            meshes={meshes}
            onImport={() => void importAsset()}
            onApplyShapeDraft={draft=>edit({...current,shapeDraft:draft}, "Apply Workshop shape and paint")}
            onImportRevised={(id,sha256)=>applyGeometryRevision(current.id,id,sha256)}
            onPlace={assetId => placeWorkshopModel(current, assetId)}
          />
        );
      case 'scenario':
        return <Scenario project={current} dirty={history.dirty} projectId={current?.id} inspection={inspection} onWorld={() => setWorkspace('world')} onTag={current?tagId=>{void openSourceTag(current.id,tagId);}:undefined} onFirefight={current?()=>setWorkspace('firefight'):undefined} />;
      case 'preservation':
        return <Preservation key={current.id} project={current} inspection={inspection} edit={edit} readOnly={windowWriters[current.id]===false}
          onBeforeSave={()=>save(false,current.id)} onRestore={(snapshotId,sha256)=>restoreSnapshot(current.id,snapshotId,sha256)} />;
      case 'build':
        return current.quickForge ? <QuickForge key={current.id} project={current} buildWorkspace shareBuild={shareBuildProjectId === current.id} data={data} edit={edit} onDefaultMaterials={materials=>materialDefaults(current!.id,materials)} onSharedDocument={document=>dispatch({type:'forge-remote',projectId:current!.id,document})} onCreate={createQuickForge} onSave={persist=>save(persist===true,current.id)} onBuild={buildQuickForge} onConnectBuild={openCompiledForConnections} onBakeLighting={bakeProjectLighting} immersiveWritable={!native||windowWriters[current.id]===true} onImmersiveWorkspace={setWorkspace} onImmersiveHistory={kind=>applyHistory(kind,current.id)} onImmersivePlaytest={(...args)=>immersivePlaytest(current.id,...args)} onSetupFlavor={openCommunityFlavorSetup} onRuntimes={() => setWorkspace('runtimes')} onReviewAiStart={()=>reviewAiStart(current.id)} onReviewTrigger={()=>reviewAiStart(current.id,'world.trigger-volume')} onSettings={openBuildFolders} notify={notice} logs={logs} activeJob={activeJob} epoch={epoch+(activeMap?.savedRevision??0)} dirty={history.dirty} /> : current.source ? (
          <Build
            onSetupFlavor={openCommunityFlavorSetup}
            key={current.id}
            shareBuild={shareBuildProjectId === current.id}
            edit={edit}
            onSave={persist=>save(persist===true,current.id)}
            onReviewGeometry={() => setWorkspace('quickforge')}
            onReviewRoutes={() => { writeMapSession(current.id,'scenario.tool','flights'); setWorkspace('scenario'); }}
            onSourceLibrary={() => setWorkspace('library')}
            onOnline={() => setWorkspace('runtimes')}
            onOpenCompiled={buildId=>void action(async()=>{await save();const opened=await call<OpenProject>('open_built_map',{projectId:current.id,buildId});rememberCompiledSource(current.id,buildId,opened.project);await load(opened);await refresh();setWorkspace('quickforge');},'Compiled map preserved and opened in its own Level Editor tab.')}
            project={current}
            data={data}
            logs={logs}
            activeJob={activeJob}
            dirty={history.dirty}
            epoch={epoch+(activeMap?.savedRevision??0)}
            onStart={() => void startBuild()}
            onValidateExisting={async spatialEdit => {
              const id = current.id;
              await pendingTextureConnections.current.get(id);
              return call<string>('validate_existing', { id, ...(spatialEdit ? { spatialEdit: true } : {}) });
            }}
            onAction={action}
            onSettings={openDependencySetup}
            onResources={() =>
              void action(async () => {
                const projectId = current.id;
                await save(historyRef.current.dirty,projectId);
                const open = await call<OpenProject | null>('choose_project_resources', { projectId });
                if (open) await applyResourceMetadata(open);
                return open;
              }, 'Source resource directory updated and source inspection refreshed.')
            }
            onRefresh={() =>
              void action(async () => {
                await call('refresh_installation');
                await refresh();
              })
            }
          />
        ) : (
          <Empty icon={<Hammer size={30} />} title="A source map is required for a Halo build">
            Asset workspaces can be saved and edited. Converting workshop geometry into Halo tags is not
            implemented.
          </Empty>
        );
    }
  }
  const artImage = ownedHeaderArt && ownedHeaderArt.tagId===bitmapPreference?.bitmapTagId &&
    matchesOwnedInterfaceBitmap(bitmapPreference,current,inspection)
    ? 'linear-gradient(90deg,rgba(7,17,26,.96) 0%,rgba(9,24,35,.9) 44%,rgba(8,22,33,.58) 100%),url("'+ownedHeaderArt.url+'")'
    : undefined;
  const frameLayer=border&&borderArt.art?.tagId===border.image.bitmapTagId&&matchesOwnedInterfaceBitmap(border.image,current,inspection)
    ?{'--gs-frame-image':'url("'+borderArt.art.url+'")','--gs-frame-slice':border.slice+'%',
      '--gs-frame-width':border.width+'px','--gs-frame-inset':border.inset+'px','--gs-frame-opacity':border.opacity/100}:null;
  const workspaceArt=artLayers(interfacePreferences.workspaceFrame);
  const orbWorkspace = workspace === 'world' ? 'quickforge' : workspace === 'interface' ? 'settings' : canonicalWorkspace(workspace);
  const orbWorkspaceTitle = workspaceLabel(orbWorkspace);
  const windowTitle = orbWorkspace === 'quickforge' ? 'Level Editor'
    : workspace === 'settings' && settingsTab === 'interface' ? workspaceLabel('interface')
    : workspaceLabel(workspace);
  return (
    <>
      <div className="gs-window-content" onKeyDown={navigateComposite}
        data-map-art={artImage && interfacePreferences.bitmapBackground ? 'true' : undefined}
        data-art-border={frameLayer?border?.target:undefined}
        style={{...frameLayer,...(artImage && interfacePreferences.bitmapBackground ? {'--gs-map-art':artImage,
          '--gs-art-position':workspaceArt.backgroundPosition,'--gs-art-size':workspaceArt.backgroundSize,
          '--gs-art-repeat':workspaceArt.backgroundRepeat} : {})} as React.CSSProperties}>
        <NavigationShell className="application gs-drawers" data-panel-window={requestedPanel(location.search,workspace)??undefined} inert={closing || undefined} onWheelCapture={event=>{const field=event.target;if(field instanceof HTMLInputElement&&field.type==='number'&&document.activeElement===field)field.blur();}}>
          <header
            id="gs-window-header"
            className="app-header gs-compact-header"
            data-tauri-drag-region="deep"
            style={
              artImage
                ? {
                    backgroundImage: artImage,
                    ...artLayers(interfacePreferences.headerFrame),
                  }
                : undefined
            }
          >
            <NavigationToggle monitor data={data} busy={busy}/>
            <div id="gs-header-file-tools"/>
            {documents.documents.length ? (
              <MapTabs
                state={documents}
                disabled={busy || closing}
                onSelect={selectMap}
                onOpenSaved={chooseSavedProject}
                onReorder={ids=>dispatchDocument({type:'reorder',ids})}
                onClose={(id) => void closeMap(id)}
                onWindow={(id) => closeMap(id, true, true)}
                isReadOnly={id=>windowWriters[id]===false}
                onReturn={native&&getCurrentWindow().label.startsWith('editor-')?(id)=>void closeMap(id,'main'):undefined}

              />
            ) : null}
            <div className="gs-titlebar-drag-space" data-tauri-drag-region="deep">
              <h1 id="gs-workspace-title" className="gs-workspace-window-title">{windowTitle}</h1>
            </div>
            <div id="gs-header-workspace-tools"/>
            {(workspace==='live'||(!inLevelEditor&&current))&&
              <button type="button" className="gs-level-editor-return" aria-label="Back to Level Editor" title="Back to Level Editor" onClick={()=>setWorkspace('quickforge')}>
                <Layers3 size={13} aria-hidden="true"/><span>Level Editor</span>
              </button>}
            <OpenWork workspace={workspace} workspaceTitle={orbWorkspaceTitle} documents={documents} entries={data.entries} windows={workspaceWindows.windows} recent={workflow.recent} error={workspaceWindows.error} jobs={logs}
              disabled={busy||closing} onNavigate={setWorkspace} onSelect={selectMap} onOpenProject={id=>void openProject(id)} onProjectWindow={id=>void openSavedProjectWindow(id)} onRecent={route=>void returnToPlace(route)}
              onFocus={label=>void workspaceWindows.focus(label).catch(e=>notice(String(e),'error'))} onRefresh={()=>void workspaceWindows.refresh()} onWindow={(target,another)=>void openWorkspaceView(target,another)}/>
            <details className="gs-studio-menu" onToggle={event=>{if(event.currentTarget.open)closeOtherHeaderMenus(event.currentTarget);}} onKeyDown={headerMenuKeyDown}>
              <summary aria-label="Studio options" title="Halo runtime, collaboration, tools and help">Studio <span aria-hidden="true">▾</span></summary>
            <div className="header-actions" role="menu" aria-label="Studio commands" onClickCapture={event=>{
              if(!(event.target instanceof Element)||!event.target.closest('button'))return;
              const menu=event.currentTarget.closest('details')!;menu.open=false;menu.querySelector<HTMLElement>('summary')?.focus();
            }}>
              <LiveStudioIndicator
                projectId={current?.id ?? null}
                canHost={!!current?.quickForge}
                onSetup={()=>{setStudioGuide(true);requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',{detail:{id:'co-edit-setup'}})));}}
                onOpen={id=>{void openStudioProject(id);}}
              />
              <HeaderRuntime onSetupFlavor={openCommunityFlavorSetup} value={dependencyRuntime} onChange={id=>{setDependencyRuntime(id);void applySettings({...data.settings,preferredHalo:id}).catch(()=>{});}}/>
              <button
                className="gs-header-find"
                title="Search all Spark tools and workspaces (Ctrl+K)"
                onClick={() => {
                  setHelp(false);
                  setCreateModal(false);
                  setShowFinder('all');
                }}
              >
                <Search size={15} />
                Find tools <kbd>Ctrl K</kbd>
              </button>
              <button onClick={() => setHelp(true)} aria-keyshortcuts="F1"><CircleHelp size={16}/><span>Help & shortcuts</span></button>
              <button onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');setWorkspace('community');}}>About Project Guilty Spark</button>
            </div>
            </details>
            <div id="gs-window-actions" className="gs-window-actions" />
          </header>
          <NavigationDrawer>
            <div className="sidebar-label gs-nav-heading"><strong className="gs-current-workspace" aria-label="Current workspace" aria-live="polite" style={{position:"absolute",clipPath:"inset(50%)",width:1,height:1,overflow:"hidden"}}>{orbWorkspaceTitle}</strong><button aria-label="Open work & recent places" onClick={()=>{window.dispatchEvent(new Event('gs:open-work'));}}>Open work</button><button onClick={()=>{setShowFinder('all');}}>Find tools</button></div>
            <nav aria-label="Workspaces"><PagedSurface name="navigation" label="Workspaces" fill findControls={false}><div className="gs-nav-groups">
              {navGroups.map(([group, ids]) => (
                <div className={`gs-nav-group${group==='Home & first setup'?' gs-nav-home':''}`} key={group}>
                  <div className="sidebar-label">{group}</div>
                  {nav
                    .filter((item) => (ids as readonly string[]).includes(item.id))
                    .map(({ id, label, icon: Icon }) => (
                      <button
                        className={orbWorkspace === id ? 'nav-item selected' : 'nav-item'}
                        aria-current={orbWorkspace === id ? 'page' : undefined}
                        key={id}
                        title={WORKSPACE_TOOLTIPS[id]}
                        aria-label={label}
                        aria-description={WORKSPACE_TOOLTIPS[id]}
                        onClick={() => chooseDrawerWorkspace(id)}
                      >
                        <Icon size={17} />
                        <span>{label}</span>
                        {id === 'library' && <small>{data.entries.length}</small>}
                        {id === 'build' && activeJob && <span className="live-dot pulse" />}
                        {orbWorkspace === id && <Check size={13} className="gs-workspace-current-mark" aria-hidden="true" />}
                      </button>
                    ))}
                </div>
              ))}
            </div></PagedSurface></nav>
            <div className="sidebar-project">
              <div className="sidebar-label">CURRENT PROJECT</div>
              {current ? (
                <>
                  <div className="current-project-name">
                    <span className="project-glyph">
                      <Box size={17} />
                    </span>
                    <span>
                      <strong title={current.title}>{current.title}</strong>
                      <small>
                        {current.source
                          ? `Cache ${current.source.cacheVersion} · source preserved`
                          : 'Asset workspace'}
                      </small>
                    </span>
                  </div>
                  <button
                    className="small-button full"
                    aria-label="Export .gsproject"
                    title={descriptorHint}
                    disabled={!native||busy||windowWriters[current.id]===false}
                    onClick={()=>exportDescriptor(current.id)}
                  >
                    <Save size={13} />
                    <span className="sidebar-export-label">Export .gsproject</span>
                  </button>
                </>
              ) : (
                <p>No project open.</p>
              )}
            </div>
            <div className="sidebar-bottom">
              <div className="restoration-card">
                <div>
                  <span className="pending-dot" />
                  PRESERVATION TARGET
                </div>
                <strong>Zombie Apocalypse</strong>
                <span>Historical restoration · pending</span>
                <small>Fonzie / Fonzeh · MacGamingMods</small>
              </div>
              <button
                className={workspace === 'preservation' ? 'nav-item selected' : 'nav-item'}
                aria-current={orbWorkspace === 'preservation' ? 'page' : undefined}
                onClick={() => chooseDrawerWorkspace('preservation')}
              >
                <BookOpen size={17} />
                <span>Preservation record</span>
                {orbWorkspace === 'preservation' && <Check size={13} className="gs-workspace-current-mark" aria-hidden="true" />}
              </button>
              <button
                className={orbWorkspace === 'settings' ? 'nav-item selected' : 'nav-item'}
                aria-current={orbWorkspace === 'settings' ? 'page' : undefined}
                onClick={() => chooseDrawerWorkspace('settings')}
              >
                <Settings2 size={17} />
                <span>Settings &amp; tools</span>
                {orbWorkspace === 'settings' && <Check size={13} className="gs-workspace-current-mark" aria-hidden="true" />}
              </button>
              <div className="local-only">
                <ShieldCheck size={13} />
                Local. Source-safe. Yours.
              </div>
            </div>
          </NavigationDrawer>
          <main aria-labelledby="gs-workspace-title" className={`main-content workspace-${workspace}`}>
            <DesktopPlaytest.Provider value={(id,profile,progress,signal)=>immersivePlaytest(id,async()=>{},progress,signal,profile)}>
            <EditorAudioProvider
              project={current}
              inspection={inspection}
              active={
                !closing &&
                [
                  'world',
                  'quickforge',
                  'live',
                  'tags',
                  'assets',
                  'scenario',
                  'creator',
                  'firefight',
                  'build',
                  'preservation',
                ].includes(workspace)
              }
              resourceScope={JSON.stringify(
                documents.documents.map((document) => [
                  document.id,
                  {
                    map: document.history.current?.source?.resourceSha256,
                    audio: document.history.current?.source?.audioResources?.sha256,
                  },
                ]),
              )}
            >
              <WorkspacePanels
                onSaveLayout={native?()=>void saveWorkspaceLayout():undefined}
                onRestoreLayout={native?name=>void restoreWorkspaceLayout(false,name):undefined}
                layoutName={layoutName} layoutNames={layoutNames} onLayoutName={native?setLayoutName:undefined} onListLayouts={listWorkspaceLayouts}
                onPopout={() => void popoutWorkspace()}
                onNewWindow={() => void openWorkspaceView(workspaceRef.current, true)}
                onLaunchTools={() => setShowFinder('launch')}
                fileActions={[
                  {id:'open-saved-project',label:'Open saved project…',hint:'Browse saved projects; other open maps keep their drafts and Undo history.',run:chooseSavedProject,disabled:busy},
                  {id:'open-map',label:'Open map or archive…',run:()=>void importFiles(),disabled:busy},
                  {id:'new-multiplayer',group:'new',label:'Multiplayer Map',run:()=>void openCreationWindow('multiplayer'),disabled:busy},
                  {id:'new-megaworld',group:'new',label:'MegaWorld',run:()=>void openCreationWindow('megaworld'),disabled:busy},
                  {id:'new-project',group:'new',label:'Asset Workspace',run:()=>void openCreationWindow('assets'),disabled:busy},
                  ...(current ? [
                    {id:'save-project',label:'Save',shortcut:'Control+s',run:()=>void save(true,current.id).catch(()=>{}),disabled:!native||busy||windowWriters[current.id]===false},
                    {id:'save-as-project',label:'Save As…',hint:current.source||current.quickForge?'Review a native map copy; structural edits use the existing source compiler.':descriptorHint,run:()=>{if(current.source||current.quickForge){writeMapSession(current.id,'smart-edit.open',true);setWorkspace('build');if(current.quickForge)requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',{detail:{id:'forge-palette'}})));}else exportDescriptor(current.id);},disabled:!native||busy||windowWriters[current.id]===false},
                    {id:'export-project',label:'Export project descriptor…',hint:descriptorHint,run:()=>exportDescriptor(current.id),disabled:!native||busy||windowWriters[current.id]===false},
                    ...((current.source||current.quickForge)?[{id:'native-output',label:'Build / export map…',hint:'Review the saved source and native output through the existing build workflow.',run:()=>{setWorkspace('build');if(current.quickForge)requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',{detail:{id:'forge-palette'}})));},disabled:busy}]:[]),
                    {id:'close-map',label:'Close map',shortcut:'Control+w',run:()=>void closeMap(current.id),disabled:busy},
                  ]:[]),
                ]}
                onDetachPanel={detachWorkspacePanel}
                onEditHere={current&&windowWriters[current.id]===false&&!activeJob&&!busy?()=>void editHere(current.id):undefined}
                canDetachPanel={panel=>canDetachPanel(workspace,panel,!!current)}
                id={current?.id ?? 'global'}
                workspace={['world', 'quickforge', 'live'].includes(workspace) ? 'level' : workspace}
                viewActions={current&&<EditorSoundControls projectId={current.id} />}
                actions={
                  <>
                    <div role="group" aria-label="Workflow navigation">
                      <IconButton
                        label="Back to previous workspace"
                        title={routeTitle(workflow.back, 'Back')}
                        onClick={workflow.goBack}
                        disabled={!workflow.back}
                      >
                        <ArrowLeft size={14} />
                      </IconButton>
                      <IconButton
                        label="Forward to next workspace"
                        title={routeTitle(workflow.forward, 'Forward')}
                        onClick={workflow.goForward}
                        disabled={!workflow.forward}
                      >
                        <ArrowRight size={14} />
                      </IconButton>
                    </div>
                  </>
                }
              >
                {documents.documents.map((document) => {
                  const project=document.history.current;
                  return project?.quickForge&&windowWriters[project.id]!==false?<ForgeCollaboration key={project.id} hidden={current?.id!==project.id} projectId={project.id} document={project.quickForge} entries={data.entries} onRestore={next=>edit({...project,quickForge:next},'Restore SparkLink draft')} onShared={next=>dispatch({type:'forge-remote',projectId:project.id,document:next})} onSave={()=>save(false,project.id)}/>:null;
                })}
                {current && (
                  <WorkspacePanel id="project-setup" label="Project setup">
                    <MapTools
                      key={current.id}
                      project={current}
                      settings={data.settings}
                      edit={edit}
                      onSave={() => save()}
                    />
                  </WorkspacePanel>
                )}
                {['world', 'quickforge', 'live', 'machinima'].includes(workspace) && (
                  <WorkspacePanel id="navigation" label="Camera">
                    <NavigationSettings />
                  </WorkspacePanel>
                )}
                <WorkspacePanel id="source-changes" label="Changes">
                  {current && (
                    <div className="gs-edit-history-controls" role="group" aria-label="Project edit history">
                      <span>{current.title} · edit history</span>
                      <IconButton
                        label="Undo (Ctrl+Z)"
                        onClick={() => applyHistory('undo')}
                        disabled={!history.past.length && !sharedHistory[current?.id ?? '']?.undo}
                      >
                        <Undo2 size={14} />
                      </IconButton>
                      <IconButton
                        label="Redo (Ctrl+Y / Ctrl+Shift+Z)"
                        onClick={() => applyHistory('redo')}
                        disabled={!history.future.length && !sharedHistory[current?.id ?? '']?.redo}
                      >
                        <Redo2 size={14} />
                      </IconButton>
                    </div>
                  )}
                  {native&&current&&<div className="gs-edit-history-controls" role="group" aria-label="Workspace window ownership">
                    <span>{windowWriters[current.id]===false?'Following the editing window':'Editing here · window history'}</span>
                    {windowWriters[current.id]===false?<button onClick={()=>void editHere(current.id)}>Edit here</button>:<button disabled={busy||!!activeJob} onClick={()=>void (async()=>{try{await save(false,current.id);await windowHistories.current.flush(current.id);await call('open_project_window',{id:current.id,workspace:workspaceRef.current,observe:true});}catch(e){notice(String(e),'error');}})()}>Open another view</button>}
                  </div>}
                  {native&&current&&windowRecoveryWarnings[current.id]&&<Notice>
                    Automatic recovery could not be updated. Keep this window open until you can save your edits. {windowRecoveryWarnings[current.id]}
                  </Notice>}
                  {native&&current&&windowHistoryErrors[current.id]&&<Notice tone="error">{windowHistoryErrors[current.id]} <button onClick={()=>void (async()=>{try{const h=documentsRef.current.documents.find(d=>d.id===current.id)?.history;if(!h)return;const recovered=await windowHistories.current.retainAndRefresh(current.id,h);if(recovered.history)dispatchDocument({type:'window-history',id:current.id,history:recovered.history});setWindowWriters(old=>({...old,[current.id]:recovered.status.writable}));setWindowHistoryErrors(old=>{const next={...old};delete next[current.id];return next;});notice(`Draft preserved at ${recovered.retained}. Showing the accepted revision.`,'success');}catch(e){notice(String(e),'error');}})()}>Save draft and use accepted revision</button></Notice>}
                  <ExternalMapSync
                    documents={documents.documents.flatMap((d) =>
                      d.history.current
                        ? [{ project: d.history.current, inspection: d.inspection, dirty: d.history.dirty }]
                        : [],
                    )}
                    onRevision={adoptExternalRevision}
                  />
                </WorkspacePanel>
                {current && (
                  <AssetTransfer
                    key={current.id}
                    data={data}
                    documents={documents.documents}
                    target={current}
                    busy={busy}
                    onTransfer={transferAsset}
                    onTags={() => {
                      setWorkspace('tags');
                    }}
                  />
                )}
                {current &&
                  ![
                    'library',
                    'settings',
                    'community',
                    'get-started',
                    'world',
                    'quickforge',
                    'live',
                  ].includes(workspace) && (
                    <div className="editor-bar">
                      <div className="breadcrumb">
                        <button onClick={() => setWorkspace('library')}>Library</button>
                        <ChevronRight size={12} />
                        <span>{current.title}</span>
                        <Pill>{current.source?.engine ?? 'Asset workspace'}</Pill>
                      </div>
                      <div>
                        <button className="small-button" onClick={() => void save(true).catch(() => {})}>
                          <Save size={14} />
                          {unsaved ? 'Save changes' : 'Saved'}
                        </button>
                      </div>
                    </div>
                  )}
                {ready && (
                  <WorkspacePanel id="help" label="Help">
                    <WorkbenchGuide
                      key={workspace}
                      walkthroughEnabled={interfacePreferences.walkthroughEnabled}
                      onWalkthroughChange={enabled=>setInterfacePreferences(previous=>({...previous,walkthroughEnabled:enabled}))}
                      workspace={workspace}
                      evidence={{
                        desktop: native,
                        project: !!current,
                        source: !!current?.source,
                        inspectedSource:
                          !!current?.source &&
                          !!inspection &&
                          inspection.sha256.toLowerCase() === current.source.sha256.toLowerCase(),
                        forge: !!current?.quickForge,
                        toolFolder: !!data.settings.hekDirectory || !!data.settings.invaderDirectory,
                        unsaved,
                        runningJob: !!activeJob,
                      }}
                      onNavigate={(target) => {
                        markFirstVisitSeen();
                        setWorkspace(target);
                        playInterfaceCue('select');
                      }}
                    />
                  </WorkspacePanel>
                )}
                {studioGuide&&<WorkspacePanel id="co-edit-setup" label="Co-edit setup" defaultDock="right">
                  <p>Choose an editable map, then host or join SparkLink with a private LAN/VPN invitation. Steam invitations require an authorized Spark application integration.</p>
                  {documents.documents.filter(d=>d.history.current?.quickForge).map(d=><button key={d.id} onClick={()=>{setStudioGuide(false);void openStudioProject(d.id);}}>{d.history.current?.title} · open SparkLink</button>)}
                  <button disabled={busy} onClick={()=>void createQuickForge('Shared map','emptyArena',dependencyRuntime).then(()=>{const project=historyRef.current.current;if(project?.quickForge){writeMapSession(project.id,'studio.openRequest',true);window.dispatchEvent(new CustomEvent('guilty-spark-live-studio-open',{detail:{projectId:project.id}}));setStudioGuide(false);}})}>Create shared editable map</button>
                  <small>Editor collaboration and in-game multiplayer are separate connections. Each participant keeps a separate project copy.</small>
                </WorkspacePanel>}
                {!ready ? (
                  <LaunchProgress />
                ) : (
                  retainedWorkspaces()
                )}
                {ready&&visitedHome.current&&<RetainedLevelView id="home-library" active={workspace==='library'} graphicsResident
                  parkedInputs={[data,busy,current?.id]}>
                  <Suspense fallback={<div className="loading">Opening your library…</div>}>
                    <WorkspaceSession id="global" workspace="library">{libraryView()}</WorkspaceSession>
                  </Suspense>
                </RetainedLevelView>}
                {ready&&retainedLevels()}
              </WorkspacePanels>
            </EditorAudioProvider>
            </DesktopPlaytest.Provider>
          </main>
          {ready&&<RuntimeDock
            onSetupFlavor={openCommunityFlavorSetup}
            onEdit={edit}
            project={current}
            settings={data.settings}
            dirty={unsaved}
            working={busy || !!activeJob}
            activeStep={activeJob ? logs.slice().reverse().find(row=>row.jobId===activeJob) : undefined}
            recoveryError={current ? windowHistoryErrors[current.id] : undefined}
            epoch={epoch+(activeMap?.savedRevision??0)}
            onSave={() => save(true)}
            onNavigate={(next) => (next === 'settings' ? openDependencySetup() : setWorkspace(next))}
            onOpenSourceProject={id=>openProject(id,'quickforge')}
            onOpenCompiled={(buildId) => {
              if(current)void action(async()=>{await save();const opened=await call<OpenProject>('open_built_map',{projectId:current.id,buildId});rememberCompiledSource(current.id,buildId,opened.project);await load(opened);await refresh();setWorkspace('quickforge');},'Working tag changes compiled, preserved and opened in a new map tab.');
            }}
          />}
          {busy && (
            <div className="busy-indicator" role="status">
              <LoaderCircle className="spin" size={17} />
              {mapImportStatus ?? 'Processing source data…'}
            </div>
          )}
          {toast && <Toast {...toast} onClose={() => setToast(null)} />}
          {dragging && (
            <div className="file-drop-hint" data-drop-area={dragging}>
              {dragging === 'fbx' ? 'Drop for animation. For static FBX, use Import model.' :
               dragging === 'texture' ? 'Release to open texture artwork' : dragging === 'batch' ? 'Release to add batch source maps' : 'Release to open maps or import supported files'}
            </div>
          )}
          {showFinder && !help && !createModal && (
            <Suspense fallback={<div role="status">Opening search…</div>}><WorkspaceFinder
              items={finderItems}
              onNewLevel={busy?undefined:()=>{markFirstVisitSeen();setCreateModal('workshop');}}
              launchOnly={showFinder==='launch'}
              runtime={dependencyRuntime}
              onRuntimeChange={setDependencyRuntime}
              project={current}
              settings={data.settings}
              onSettings={openDependencySetup}
              onSetupFlavor={openCommunityFlavorSetup}
              onNavigate={(target,setup) => {
                markFirstVisitSeen();
                navigateGuide(target,setup);
              }}
              onClose={() => setShowFinder(false)}
            /></Suspense>
          )}
          {(createModal==='multiplayer'||createModal==='megaworld'||createModal==='workshop')&&<div className="modal-backdrop"><div className="modal new-map-modal" role="dialog" aria-modal="true" aria-label={createModal==='workshop'?'New BSP Workshop level':createModal==='multiplayer'?'New Multiplayer Map':'New MegaWorld'}>
            <button className="modal-close" aria-label="Close new map" disabled={busy} onClick={()=>setCreateModal(false)}><X size={18}/></button>
            <Suspense fallback={<p>Opening map creator…</p>}>{createModal!=='megaworld'?<NewMapWizard compact workshop={createModal==='workshop'} initialTitle={createModal==='workshop'?'My BSP Level':'My Multiplayer Map'} initialTemplate="customBlank" preferredHalo={data.settings.preferredHalo} onCancel={()=>setCreateModal(false)} onCreate={async(title,template,target)=>{await createQuickForge(title,template,target,createModal==='workshop');setCreateModal(false);}}/>:<MegaWorldWizard entries={data.entries} onCancel={()=>setCreateModal(false)} onCreate={async(title,baseProjectId,donorProjectId,terrainSeam)=>{
              setBusy(true);try{if(historyRef.current.dirty)await save();const open=await call<OpenProject>('create_megaworld_project',{title,baseProjectId,donorProjectId,donorBspIndex:0,...(terrainSeam?{terrainSeam}:{})});writeMapSession(open.project.id,'bsp.open',true);writeMapSession(open.project.id,'bsp.donor',donorProjectId);await load(open);setWorkspace('quickforge');await refresh();setCreateModal(false);requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent('guilty-spark-reveal-drawer',{detail:{id:'construction'}})));}finally{setBusy(false);}
            }}/>}</Suspense></div></div>}
          {createModal===true && (
            <div className="modal-backdrop">
              <form
                className="modal"
                role="dialog"
                aria-modal="true"
                aria-labelledby="new-workspace-title"
                onSubmit={(e) => {
                  e.preventDefault();
                  void create();
                }}
              >
                <button
                  className="modal-close"
                  type="button"
                  onClick={() => setCreateModal(false)}
                  aria-label="Close new workspace"
                >
                  <X size={18} />
                </button>
                <div className="empty-icon">
                  <Plus size={24} />
                </div>
                <div className="eyebrow">NEW ASSET WORKSPACE</div>
                <h2 id="new-workspace-title">Make room for an idea.</h2>
                <p>
                  A persistent scene for your own geometry. Halo maps can be imported as separate source
                  projects.
                </p>
                <label>
                  Workspace name
                  <input
                    autoFocus
                    value={newTitle}
                    maxLength={200}
                    onChange={(e) => setNewTitle(e.target.value)}
                  />
                </label>
                <button className="primary full" disabled={busy || !newTitle.trim()}>
                  Create workspace
                  <ArrowUpRight size={15} />
                </button>
              </form>
            </div>
          )}
          {help && (
            <div className="modal-backdrop">
              <div className="modal help-modal" role="dialog" aria-modal="true" aria-labelledby="help-title">
                <button className="modal-close" onClick={() => setHelp(false)} aria-label="Close help">
                  <X size={18} />
                </button>
                <div className="eyebrow">QUICK REFERENCE</div>
                <h2 id="help-title">A familiar spark of possibility.</h2>
                <p>
                  Import your own Halo map, inspect its tags and placements, then configure Invader in
                  Settings to build an MCC cache. Excession metadata is required before packaging.
                </p>
                <div className="shortcut-list">
                  {[
                    ['Find tools, BSP help or community maps', 'Ctrl + K'],
                    ['Workspace guidance', 'Help drawer'],
                    ['Workspace navigation', 'Ctrl + \\'],
                    ['Back / Forward through your workflow', 'Alt + Left / Right or mouse side buttons'],
                    ['Open work and workspace windows', 'Ctrl + Shift + P'],
                    ['Next / previous map', 'Ctrl + Tab / Ctrl + Shift + Tab'],
                    ['Next / previous map (alternative)', 'Ctrl + Page Down / Page Up'],
                    ['Close map (with save prompt)', 'Ctrl + W'],
                    ['Next / previous work area', 'F6 / Shift + F6'],
                    ['Menus and workspace tabs', 'Arrow keys · Home / End · Enter / Space'],
                    ['Menu item by name', 'Type its first letters'],
                    ['Help & shortcuts', 'F1'],
                    ['Fullscreen / restore', 'F11 / Escape'],
                    ['Dismiss help tooltip', 'Esc while focused'],
                    ['Save project', 'Ctrl + S'],
                    ['Undo / redo', 'Ctrl + Z / Ctrl + Shift + Z'],
                    ['Move / rotate / scale', 'W / E / R'],
                    ['Fly camera', 'Hold RMB + WASD; Q down / E up; wheel changes speed'],
                    ['Grid / mesh snap', 'G / M'],
                    ['Clear selection', 'Esc'],
                  ].map(([label, key]) => (
                    <div key={label}>
                      <span>{label}</span>
                      <kbd>{key}</kbd>
                    </div>
                  ))}
                </div>
                <p className="subtle">
                  QuickForge refreshes editable source meshes and simulated collision. Compiled Halo
                  collision, portals, AI synchronization and live engine editing remain separate and require
                  real runtime testing.
                </p>
                <button className="primary full" onClick={() => setHelp(false)}>
                  Back to the workbench
                  <ArrowLeft size={15} />
                </button>
              </div>
            </div>
          )}
        </NavigationShell>
        <ResizeEdges />
        {closePrompt && (
          <div className="modal-backdrop">
            <div className="modal" role="dialog" aria-modal="true" aria-labelledby="unsaved-title" onKeyDown={event=>{event.stopPropagation();if(event.key==='Escape'){event.preventDefault();resolveClose('cancel');}if(event.key==='Tab'){const buttons=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));const first=buttons[0],last=buttons[buttons.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}}}>
              <h2 id="unsaved-title">Save changes before closing?</h2>
              <p>{closePrompt.slice(0,3).join(', ')}{closePrompt.length>3?` and ${closePrompt.length-3} more`:''}</p>
              <p className="subtle">Unsaved edits stay in memory. Discard removes these changes from every view of the map. With automatic recovery disabled, a crash or exit loses unsaved work.</p>
              <div className="button-row"><button className="primary" onClick={()=>resolveClose('save')}>Save changes</button><button onClick={()=>resolveClose('discard')}>Discard changes</button><button autoFocus onClick={()=>resolveClose('cancel')}>Cancel</button></div>
            </div>
          </div>
        )}
        {closing && !closePrompt && (
          <div className="modal-backdrop">
            <div className="modal" role="status">
              <LoaderCircle className="spin" size={24} />
              <h2>Closing workspace…</h2>
              <p>Finishing the selected Save or Discard action.</p>
            </div>
          </div>
        )}
      </div>
      <div className="gs-window-tint" aria-hidden="true" />
    </>
  );
}
