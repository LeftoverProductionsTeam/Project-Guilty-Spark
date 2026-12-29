import {useEffect,useRef} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import {
  BufferGeometry, CanvasTexture, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, Matrix4,
  PerspectiveCamera, PlaneGeometry, Raycaster, SRGBColorSpace, Vector3,
} from 'three';
import type {Object3D,XRTargetRaySpace} from 'three';
import type { WorkshopSelection } from '../bspWorkshop';
import {snapPoint,trackedMotionAxes} from '../forge';
import type {TerrainTool} from '../terrain';
import type {SceneObject,Vec3,Workspace} from '../types';
import {navGroups,workspaceCatalog} from '../workspaceCatalog';

import {useMapState,VR_PLAYTEST_CONTROLS} from '../mapSession';

function VrPlaytestOption({projectId,control}:{projectId:string;control:(typeof VR_PLAYTEST_CONTROLS)[number]}){
  const [enabled,setEnabled]=useMapState(projectId,control.key,false);
  return <label><input type="checkbox" checked={enabled} onChange={event=>setEnabled(event.target.checked)}/> {control.label}</label>;
}

export function VrPlaytestOptions({projectId,disabled}:{projectId:string;disabled:boolean}){
  return <fieldset className="vr-playtest-options" aria-label="Forerunner VR test controls" disabled={disabled}>
    {VR_PLAYTEST_CONTROLS.map(control=><VrPlaytestOption key={control.key} projectId={projectId} control={control}/>)}
  </fieldset>;
}

export type ImmersivePlaytest=(releaseHeadset:()=>Promise<void>, update:(status:string)=>void, signal:AbortSignal)=>Promise<void>;
export type ImmersiveObject=Pick<SceneObject,'id'|'name'|'position'|'rotation'|'visible'> & {kind?:string};
export type ImmersiveControl = {toggle:()=>Promise<void>; stop:()=>Promise<void>};
type Tool = 'select'|'move'|'place'|'properties'|'bsp'|'encounter'|'library'|'mission'|'sculpt'|'outliner'|'workspaces';
export type ImmersiveBspMode = 'face'|'edge'|'vertex';
type Item = {key:string; name:string; group:string; floorOnly?:boolean};
type Mission = {
  objectives:{id:string;title:string}[];
  hasEnding?:boolean;
  move:(id:string, direction:1|-1)=>Promise<void>;
  prepare:()=>Promise<void>;
  add?:(finish:boolean)=>Promise<void>;
  loadout?:()=>void;
};
const pageSize=10;
function immersiveShelf(items:Item[], group:string, page:number) {
  const groups=[...new Set(items.map(item=>item.group))];
  const active=groups.includes(group)?group:groups[0]??'';
  const matches=items.filter(item=>item.group===active);
  const pages=Math.max(1,Math.ceil(matches.length/pageSize));
  const index=(page%pages+pages)%pages;
  return {groups,active,index,pages,items:matches.slice(index*pageSize,(index+1)*pageSize)};
}
type Command = TerrainTool|'desktop'|'select'|'move'|'place'|'prev'|'next'|'turn-left'|'turn-right'|'undo'|'redo'|'save'|'exit'
  |'play-vr'|'library'|'previous-group'|'next-group'|'choose'|'mission'|'earlier'|'later'|'prepare'|'arrival'|'finish'|'loadout'|'properties'|'less'|'more'|'duplicate'|'remove'|'build'|'bsp'|'bsp-face'|'bsp-edge'|'bsp-vertex'|'bsp-move'|'bsp-extrude'|'bsp-portal'|'encounter'
  |'axis'|'step'|'nudge-minus'|'nudge-plus'|'toggle-snap'
  |'match-axis'|'visit'|'back-view'|'clear-asset-filters'|'outliner'|'choose-object'|'workspaces'|'workspace-group'|'workspace-list'|'open-workspace';
export type ImmersiveField = {key:string; label:string; value:number|string; unit:string};
type Props = {
  connect:(control:ImmersiveControl|null)=>void;
  onActive:(active:boolean)=>void;
  onStatus:(message:string)=>void;
  selected:string|null;
  rotationMode:'none'|'yaw'|'full';
  objects:ImmersiveObject[];
  assets:Item[];
  onResetAssetFilters?:()=>void;
  fields:ImmersiveField[];
  bsp?: {
    mode:ImmersiveBspMode;
    anchor:Vec3|null;
    canExtrude:boolean;
    choose:(mode:ImmersiveBspMode)=>void;
    pick:(triangle:number,point:Vec3,face?:WorkshopSelection)=>boolean;
    move:(position:Vec3)=>boolean|Promise<boolean>;
    extrude:()=>boolean|Promise<boolean>;
    portal?:()=>Promise<boolean>;
  };
  encounterFloor?:(hit:import("three").Intersection)=>Vec3|null;
  encounterDrawing?:boolean;
  onEncounterPoint?:(point:Vec3)=>boolean;
  onSelect:(id:string|null,face?:WorkshopSelection,point?:Vec3)=>void;
  snapStep:number;
  toggleSnap:()=>void;
  onTransform:(object:ImmersiveObject,mode:'surface'|'precise')=>boolean|Promise<boolean>;
  onPlace:(key:string,position:Vec3)=>Promise<boolean>;
  onHistory:(kind:'undo'|'redo')=>void;
  onAdjust:(key:string,direction:1|-1)=>boolean|Promise<boolean>;
  onDuplicate:()=>boolean;
  onRemove:()=>boolean;
  onBuild?:()=>void;
  onCompile?:()=>Promise<void>;
  terrainReady?:boolean;
  onSculpt?:(hit:import('three').Intersection,mode:TerrainTool)=>boolean;
  desktop?:{label:string;open:()=>void};
  onWorkspace?:(workspace:Workspace)=>void;
  mission?:Mission;
  onPlaytest?:ImmersivePlaytest;
  onSave:()=>Promise<void>;
};
type Key = readonly [Command,string,string?];
const desktopIds=new Set<Workspace>(navGroups.flatMap(([,ids]):Workspace[]=>[...ids]));
const desktopGroups=[
  ...navGroups.map(([name,ids])=>({name,items:workspaceCatalog.filter(item=>ids.some(id=>id===item.id)&&item.id!=='quickforge')})),
  {name:'Records & settings',items:workspaceCatalog.filter(item=>!desktopIds.has(item.id)&&item.id!=='world')},
];
const projectCommands:ReadonlyArray<Key>=[
  ['undo','Undo'], ['redo','Redo'], ['save','Save'], ['build','Build workspace'], ['exit','Exit VR'],
];
const commands:ReadonlyArray<Key> = [
  ['select','Select'], ['move','Move'], ['turn-left','Turn −15°'], ['turn-right','Turn +15°'], ['properties','Properties'],
  ['outliner','World Outliner'], ['library','Asset Library'], ['place','Place asset'], ['duplicate','Duplicate'], ['remove','Remove'],
  ...projectCommands,
  ['bsp','BSP tools'], ['encounter','AI spawn point'], ['play-vr','Play in Forerunner VR'], ['mission','Mission'], ['workspaces','Desktop workspaces'],
];
const missionCommands:ReadonlyArray<Key> = [
  ['prev','Previous'], ['next','Next'], ['earlier','Move earlier'], ['later','Move later'], ['prepare','Prepare mission'],
  ['arrival','Add arrival'],['finish','Finish here'],['loadout','Use default loadout'],['select','Back to tools'],
  ...projectCommands,
];
const propertyCommands:ReadonlyArray<Key> = [
  ['prev','Previous field'], ['next','Next field'], ['less','Decrease'], ['more','Increase'], ['select','Back to tools'],
  ...projectCommands,
  ['raise','Raise'], ['lower','Lower'], ['flatten','Flatten'], ['smooth','Smooth'], ['desktop','Desktop'],
  ['axis','Axis'], ['step','Step'], ['nudge-minus','Nudge −'], ['nudge-plus','Nudge +'], ['toggle-snap','Snap'],
];
const bspCommands:ReadonlyArray<Key> = [
  ['bsp-face','Face'], ['bsp-edge','Edge'], ['bsp-vertex','Vertex'], ['bsp-move','Move to point'], ['bsp-extrude','Extrude face'], ['bsp-portal','Place portal'],
  ...projectCommands, ['select','Back to tools'], ['desktop','Desktop'],
];

function panelLabel(width:number,height:number){
  const canvas=document.createElement('canvas');
  canvas.width=width; canvas.height=height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('The VR tool panel could not create its text surface.');
  const texture=new CanvasTexture(canvas);
  texture.colorSpace=SRGBColorSpace;
  let lastLabel:string|undefined;
  let lastChecked=false;
  const draw=(label:string,checked=false)=>{
    if(label===lastLabel&&checked===lastChecked)return;
    lastLabel=label;lastChecked=checked;
    ctx.fillStyle=checked?'#285d70':'#181d35';
    ctx.fillRect(0,0,width,height);
    ctx.strokeStyle='#7aacb8';ctx.lineWidth=2;ctx.strokeRect(1,1,width-2,height-2);
    ctx.fillStyle='#f5fcff';ctx.font='bold 21px sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(label,width/2,height/2,width-14);
    texture.needsUpdate=true;
  };
  return {texture,draw};
}

function requestHeadset(xr:XRSystem,signal:AbortSignal):Promise<XRSession> {
  return new Promise((resolve,reject)=>{
    let pending=true;
    const finish=()=>{
      if(!pending)return false;
      pending=false;
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
      return true;
    };
    const abort=()=>{if(finish())reject(new DOMException('Headset request cancelled','AbortError'));};
    const timer=setTimeout(()=>{
      if(finish())reject(Error('The headset did not start a session. Wake it and check for an approval prompt, then try again.'));
    },25000);
    signal.addEventListener('abort',abort,{once:true});
    void xr.requestSession('immersive-vr').then(
      session=>{if(finish())resolve(session);else void session.end().catch(()=>{});},
      error=>{if(finish())reject(error);},
    );
  });
}

export default function ImmersiveMapEditor(props:Props){
  const {gl,scene,get}=useThree();
  const current=useRef(props);
  current.current=props;
  const motion=useRef<Group|null>(null);
  const refreshPanel=useRef<()=>void>(()=>{});
  const workspaceAvailable=!!props.onWorkspace;
  const filtersActive=!!props.onResetAssetFilters;
  const bspAvailable=!!props.bsp;
  const bspSelected=!!props.bsp?.anchor;
  const bspCanPlacePortal=!!props.bsp?.portal;
  const encounterAvailable=!!props.onEncounterPoint;
  useEffect(()=>refreshPanel.current(),[props.assets,props.fields,props.selected,props.objects,
    props.mission,props.onSculpt,props.terrainReady,props.desktop,props.onCompile,props.onBuild,props.onPlaytest,workspaceAvailable,filtersActive,bspAvailable,bspSelected,props.bsp?.mode,props.bsp?.canExtrude,bspCanPlacePortal,encounterAvailable]);
  useEffect(()=>{
    const xr=navigator.xr;
    if(!xr)return;
    let mounted=true;
    let opening:AbortController|null=null;
    let session:XRSession|null=null;
    let detach:(()=>void)|undefined;
    const stop=async()=>{
      opening?.abort();
      if(session)await session.end();
    };
    const toggle=async()=>{
      if(session){await stop();return;}
      if(opening)return;
      const camera=get().camera;
      if(!(camera instanceof PerspectiveCamera))throw Error('Switch to Perspective before entering VR.');
      const pending=new AbortController();
      opening=pending;
      try{
        const opened=await requestHeadset(xr,pending.signal);
        if(!mounted||pending.signal.aborted){await opened.end();return;}
        session=opened;
        const previous={parent:camera.parent,position:camera.position.clone(),orientation:camera.quaternion.clone(),enabled:gl.xr.enabled};
        const rig=new Group(), facing=camera.getWorldDirection(new Vector3());
        rig.position.copy(camera.getWorldPosition(new Vector3()));
        rig.rotation.set(Math.PI/2,0,Math.atan2(-facing.x,facing.y),'ZYX');
        const palette=new Group();
        // Palette stays at the first viewpoint and follows translation. It remains
        // outside the central view so its labels do not cover the selected object.
        palette.position.set(0,-0.34,-1.12);
        rig.add(palette);
        const info=panelLabel(640,58);
        const resources:Array<{dispose:()=>void}>=[info.texture];
        const bounds=new PlaneGeometry(0.86,0.08);
        const background=new MeshBasicMaterial({map:info.texture,toneMapped:false});
        resources.push(bounds,background);
        const title=new Mesh(bounds,background);
        title.position.set(0,0.14,0);
        palette.add(title);
        const buttons:Mesh[]=[];
        const keycaps:Array<(label:string,active:boolean)=>void>=[];
        const geometry=new PlaneGeometry(0.165,0.064);
        resources.push(geometry);
        commands.forEach(([id],index)=>{
          const keycap=panelLabel(200,60);
          const material=new MeshBasicMaterial({map:keycap.texture,toneMapped:false});
          resources.push(keycap.texture,material);
          const button=new Mesh(geometry,material);
          button.position.set((index%5-2)*0.174,0.058-Math.floor(index/5)*0.072,0);
          button.userData.command=id;
          palette.add(button);buttons.push(button);
          keycaps.push((name:string,active:boolean)=>keycap.draw(name,active));
        });
        let tool:Tool='select';
        let assetKey:string|undefined;
        let group='',page=0,objectiveId:string|undefined;
        let objectGroup='',objectPage=0;
        let workspaceGroup:typeof desktopGroups[number]|undefined;
        let shelf=immersiveShelf(current.current.assets,group,page);
        let objectShelf=immersiveShelf([],objectGroup,objectPage);
        const objective=()=>current.current.mission?.objectives.find(item=>item.id===objectiveId);
        let fieldIndex=0;
        let axis=0,precision=0;
        const axisNames=['X','Y','Z','Yaw','Pitch','Roll'];
        const axisCount=()=>current.current.rotationMode==='none'?3:current.current.rotationMode==='yaw'?4:6;
        let previousView:Vector3|undefined;
        let matching:string|undefined;
        const increment=()=>axis>=3?[1,5,15][precision]:[0.01,0.1,0.5][precision];
        let sculpt:TerrainTool='raise';
        let bspMoving=false;
        let waiting=false;
        let playtest:AbortController|null=null;
        let handingOff=false;
        const ray=new Raycaster();
        const refresh=()=>{
          const latest=current.current;
          const chosen=latest.objects.find(object=>object.id===latest.selected);
          if(axis>=axisCount())axis=0;
          if(tool!=='outliner'||!chosen?.visible||matching!==chosen.id)matching=undefined;
          if(tool==='library'){
            shelf=immersiveShelf(latest.assets,group,page);
            group=shelf.active;page=shelf.index;
          }
          if(tool==='outliner'){
            objectShelf=immersiveShelf(latest.objects.map(object=>({
              key:object.id,name:object.visible?object.name:object.name+' (hidden)',group:object.kind||'Objects',
            })),objectGroup,objectPage);
            objectGroup=objectShelf.active;objectPage=objectShelf.index;
          }
          if(tool==='mission'&&!objective())objectiveId=latest.mission?.objectives[0]?.id;
          if(tool==='mission'&&!latest.mission)tool='select';
          fieldIndex=Math.min(fieldIndex,Math.max(0,latest.fields.length-1));
          const asset=latest.assets.find(item=>item.key===assetKey);
          const beat=objective();
          const beatIndex=beat&&latest.mission?latest.mission.objectives.indexOf(beat):-1;
          const field=latest.fields[fieldIndex];
          if(tool==='sculpt'&&!latest.onSculpt)tool='properties';
          if(tool==='encounter'&&!latest.onEncounterPoint)tool='select';
          info.draw(tool==='library' ? group ? group+' · '+(page+1)+' / '+shelf.pages : latest.onResetAssetFilters ? 'No matching assets. Clear the library filters to see loaded assets.' : 'No loaded assets match this library.'
            : tool==='outliner'&&matching ? 'Match '+axisNames[axis]+' of '+chosen?.name+' · Pick a reference object'
            : tool==='outliner' ? objectGroup ? 'World Outliner · '+objectGroup+' · '+(objectPage+1)+' / '+objectShelf.pages : 'World Outliner · No placed objects'
            : tool==='workspaces' ? (workspaceGroup?.name??'Desktop workspaces')+' · Opens outside headset mode'
            : tool==='mission' ? latest.mission?.loadout ? 'Choose a starting loadout to prepare a mission'
              : beat ? 'Objective '+(beatIndex+1)+' · '+beat.title : latest.mission?.add ? 'Use this area for an objective or finish the mission here' : 'Select a trigger volume to add an objective'
            : tool==='encounter'?'Point at a floor and press the trigger to place the AI start':tool==='bsp'
            ? bspMoving ? 'Point to the destination and press the trigger' : latest.bsp?.anchor ? 'BSP '+latest.bsp.mode+' selected' : 'Point at the BSP and press the trigger'
            : (tool==='sculpt'||tool==='properties')&&latest.onSculpt&&latest.terrainReady===false?'Updating terrain…'
            : tool==='sculpt'?(sculpt==='paint'?'Paint · '+latest.fields.find(f=>f.key==='terrain-paint')?.value:sculpt)+' · Point at terrain and press the trigger'
            : tool==='properties'
            ? field ? field.label+' · '+(typeof field.value==='number'?Number(field.value.toPrecision(6)):field.value)+' '+field.unit : 'Select an object with editable properties'
            : tool==='place' ? asset ? 'Place '+asset.name : 'Choose an asset in the Asset Library'
            : tool==='move' ? 'Point at a surface and press the trigger to move'
            : chosen ? chosen.name : 'Point at an object and press the trigger');
          const browserKeys:ReadonlyArray<Key>=[
            ['previous-group','Previous group'],['next-group','Next group'],['prev','Previous page'],['next','Next page'],['select','Back to tools'],
          ];
          const keys:ReadonlyArray<Key>=tool==='library'?[
            ...browserKeys,
            ...shelf.items.map(item=>['choose',item.name,item.key] as const),
            ...(latest.onResetAssetFilters?[['clear-asset-filters','Clear library filters'] as const]:[]),
          ]:tool==='outliner'?[
            ...browserKeys,
            ['visit','Go to selection'],['back-view','Return to view'],
            ['axis','Axis'],['match-axis',matching?'Cancel match':'Match '+axisNames[axis]],
            ...objectShelf.items.map(item=>['choose-object',item.name,item.key] as const),
          ]:tool==='workspaces'?[
            ['select','Back to tools'],
            ...(workspaceGroup?[
              ['workspace-list','All desktop groups'] as const,
              ...workspaceGroup.items.map(item=>['open-workspace',item.label,item.id] as const),
            ]:desktopGroups.map(row=>['workspace-group',row.name,row.name] as const)),
          ]:tool==='mission'?missionCommands:tool==='bsp'?bspCommands:tool==='properties'||tool==='sculpt'?propertyCommands:commands;
          const available=(command:Command)=>{
            switch(command){
              case 'match-axis':return latest.objects.length>1&&!!chosen?.visible;
              case 'visit':return !!chosen?.visible;
              case 'back-view':return !!previousView;
              case 'turn-left':case 'turn-right':return !!chosen?.visible&&latest.rotationMode!=='none';
              case 'axis':case 'step':case 'nudge-minus':case 'nudge-plus':return !!chosen?.visible;
              case 'desktop':return !!latest.desktop;
              case 'workspaces':return !!latest.onWorkspace;
              case 'previous-group':case 'next-group':return (tool==='outliner'?objectShelf:shelf).groups.length>1;
              case 'raise':case 'lower':case 'flatten':case 'smooth':case 'paint':return !!latest.onSculpt&&latest.terrainReady!==false;
              case 'build':return !!(latest.onCompile||latest.onBuild);
              case 'mission':return !!latest.mission;
              case 'arrival':case 'finish':return !!latest.mission?.add&&!latest.mission.loadout&&!(command==='finish'&&latest.mission.hasEnding);
              case 'loadout':return !!latest.mission?.loadout;
              case 'prev':case 'next':
                if(tool==='library'||tool==='outliner')return (tool==='outliner'?objectShelf:shelf).pages>1;
                return tool==='mission'?(latest.mission?.objectives.length??0)>1:latest.fields.length>1;
              case 'prepare':return !!beat&&!latest.mission?.loadout;
              case 'earlier':return beatIndex>0;
              case 'later':return beatIndex+1<(latest.mission?.objectives.length??0);
              case 'play-vr':return !!latest.onPlaytest;
              case 'encounter':return !!latest.onEncounterPoint;
              case 'bsp':return !!latest.bsp;
              case 'bsp-move':return !!latest.bsp?.anchor;
              case 'bsp-extrude':return !!latest.bsp?.canExtrude;
              case 'bsp-portal':return !!latest.bsp?.portal;
              default:return true;
            }
          };
          buttons.forEach((button,index)=>{
            const raw=keys[index];
            const key=raw?.[0]==='axis'?['axis','Axis: '+axisNames[axis]] as const:
              raw?.[0]==='step'?['step','Step: '+increment()+(axis>=3?'°':'')] as const:
              raw?.[0]==='toggle-snap'?['toggle-snap','Snap: '+(latest.snapStep||'off')] as const:
              raw?.[0]==='desktop'&&latest.onSculpt&&(!latest.desktop||field?.key==='terrain-paint')?['paint','Paint'] as const:
              raw?.[0]==='desktop'&&latest.desktop?['desktop',latest.desktop.label] as const:
              raw?.[0]==='build'&&latest.onCompile?['build','Compile map'] as const:
              field?.key.startsWith('spawn-')&&raw?.[0]==='more'?['more',field.key==='spawn-team'?'Blue':'Enable'] as const:
              field?.key.startsWith('spawn-')&&raw?.[0]==='less'?['less',field.key==='spawn-team'?'Red':'Disable'] as const:
              typeof field?.value==='string'&&raw?.[0]==='more'?['more','Next choice'] as const:
              typeof field?.value==='string'&&raw?.[0]==='less'?['less','Previous choice'] as const:raw;
            const enabled=!!key&&available(key[0]);
            button.visible=!!key&&enabled;
            button.userData.choice=key?.[2];
            button.userData.command=enabled?key?.[0]:undefined;
            if(key)keycaps[index](key[1],enabled&&(key[0]===tool||tool==='sculpt'&&key[0]===sculpt||key[0]==='bsp-'+latest.bsp?.mode||key[0]==='choose-object'&&key[2]===latest.selected));
          });
        };
        refreshPanel.current=refresh;
        refresh();
        const pose=(id:string)=>current.current.objects.find(object=>object.id===id&&object.visible);
        const hitRoot=(object:Object3D)=>{
          let row:Object3D|null=object;
          let surface=false;
          let bsp=false;
          while(row){
            if(!row.visible)return null;
            if(row.userData.sceneObjectId)return {id:String(row.userData.sceneObjectId),bsp:false};
            if(row.userData.assetSurface||row.userData.workshopSurface)surface=true;
            if(row.userData.immersiveBspSurface)bsp=true;
            row=row.parent;
          }
          return surface?{id:null,bsp}:null;
        };
        const act=async(controller:XRTargetRaySpace)=>{
          if(waiting||!xrSessionLive())return;
          const latest=current.current;
          ray.setFromXRController(controller);
          ray.far=1000;
          const panelHit=ray.intersectObjects([...buttons.filter(button=>button.visible),title],false)[0];
          if(panelHit){
            const command=panelHit.object.userData.command as Command|undefined;
            if(command==='exit'){await stop();return;}
            if(command==='workspaces'){
              tool='workspaces';workspaceGroup=undefined;refresh();return;
            }
            if(command==='workspace-group'||command==='workspace-list'){
              workspaceGroup=desktopGroups.find(row=>row.name===panelHit.object.userData.choice);
              refresh();return;
            }
            if(command==='open-workspace'&&latest.onWorkspace){
              const target=workspaceGroup?.items.find(row=>row.id===panelHit.object.userData.choice);
              if(!target)return;
              waiting=true;
              try{
                await stop();
                if(mounted)current.current.onWorkspace?.(target.id);
              }finally{waiting=false;}
              return;
            }
            if(command==='outliner'){tool='outliner';refresh();return;}
            if(command==='visit'||command==='back-view'){
              const object=latest.selected?pose(latest.selected):undefined;
              if(command==='back-view'&&previousView){
                rig.position.copy(previousView);previousView=undefined;
              }else if(command==='visit'&&object){
                const head=gl.xr.getCamera().matrixWorld;
                const forward=new Vector3(0,0,-1).transformDirection(head);
                forward.z=0;
                if(forward.lengthSq()<0.0001)forward.set(0,0,-1).applyQuaternion(rig.quaternion);
                previousView=rig.position.clone();
                const target=new Vector3(...object.position).addScaledVector(forward.normalize(),-2);
                target.z+=0.4;
                rig.position.add(target.sub(new Vector3().setFromMatrixPosition(head)));
              }else return;
              rig.updateMatrixWorld(true);tool='select';refresh();
              info.draw(command==='visit'?'At selection · World Outliner to return':'Previous view restored');
              return;
            }
            if(command==='match-axis'){
              matching=matching?undefined:latest.selected??undefined;
              refresh();return;
            }
            if(command==='choose-object'){
              const object=latest.objects.find(row=>row.id===panelHit.object.userData.choice);
              if(matching){
                const source=pose(matching);
                if(!source||latest.selected!==source.id){matching=undefined;refresh();return;}
                if(!object||object.id===source.id){info.draw('Pick a different reference object');return;}
                const position:Vec3=[...source.position],rotation:Vec3=[...source.rotation];
                if(axis<3)position[axis]=object.position[axis];
                else rotation[axis-3]=object.rotation[axis-3];
                waiting=true;
                try{
                  const changed=await latest.onTransform({...source,position,rotation},'precise');
                  if(xrSessionLive()){
                    matching=undefined;tool='select';refresh();
                    info.draw(changed?'Matched '+axisNames[axis]+' to '+object.name:'Check the selection and its lock before matching');
                  }
                }finally{waiting=false;}
                return;
              }
              if(object){latest.onSelect(object.id);tool='select';refresh();info.draw(object.name);}
              return;
            }
            if(command==='desktop'&&latest.desktop){
              const selected=latest.selected;
              await stop();
              if(mounted&&current.current.selected===selected)current.current.desktop?.open();
              return;
            }
            if(command==='raise'||command==='lower'||command==='flatten'||command==='smooth'||command==='paint'){
              tool='sculpt';sculpt=command;refresh();return;
            }
            if(tool==='sculpt'&&(command==='prev'||command==='next'||command==='less'||command==='more'))tool='properties';
            if(command==='library'||(command==='place'&&!latest.assets.some(item=>item.key===assetKey))){
              tool='library';refresh();return;
            }
            if(command==='clear-asset-filters'){
              group='';page=0;latest.onResetAssetFilters?.();return;
            }
            if(command==='choose'){
              const choice=panelHit.object.userData.choice;
              if(latest.assets.some(item=>item.key===choice)){assetKey=choice;tool='place';}
              refresh();return;
            }
            if(command==='previous-group'||command==='next-group'){
              const groups=(tool==='outliner'?objectShelf:shelf).groups;
              const index=groups.indexOf(tool==='outliner'?objectGroup:group);
              const next=groups[(index+(command==='next-group'?1:-1)+groups.length)%groups.length];
              if(tool==='outliner'){objectGroup=next;objectPage=0;}
              else{group=next;page=0;}
              refresh();return;
            }
            if(command==='mission'){tool='mission';refresh();return;}
            if(command==='loadout'){latest.mission?.loadout?.();return;}
            if((command==='arrival'||command==='finish')&&latest.mission?.add){
              waiting=true;
              try{
                await latest.mission.add(command==='finish');
                objectiveId=undefined;
                if(xrSessionLive()){tool='select';refresh();info.draw(command==='finish'?'Mission finish added':'Arrival added to mission');}
              }catch(error){if(xrSessionLive())info.draw(error instanceof Error?error.message:String(error));}
              finally{waiting=false;}
              return;
            }
            if((command==='earlier'||command==='later'||command==='prepare')&&latest.mission&&objectiveId){
              waiting=true;
              try{
                if(command==='prepare')await latest.mission.prepare();
                else await latest.mission.move(objectiveId,command==='earlier'?-1:1);
                if(xrSessionLive()){refresh();if(command==='prepare')info.draw('Mission prepared. Save before building.');}
              }catch(error){if(xrSessionLive())info.draw(error instanceof Error?error.message:String(error));}
              finally{waiting=false;}
              return;
            }
            if(command==='select'||command==='move'||command==='place'||command==='properties'||command==='bsp'||command==='encounter'){
              tool=command;
              if(command==='properties')fieldIndex=0;
              bspMoving=false;
            }
            if(command==='bsp-face'||command==='bsp-edge'||command==='bsp-vertex'){
              latest.bsp?.choose(command==='bsp-face'?'face':command==='bsp-edge'?'edge':'vertex');
              bspMoving=false;
            }
            if(command==='bsp-move')bspMoving=!bspMoving;
            if(command==='bsp-extrude'||command==='bsp-portal'){
              waiting=true;
              try {
                const changed=command==='bsp-portal'?await latest.bsp?.portal?.():await latest.bsp?.extrude();
                if(xrSessionLive()&&changed){bspMoving=false;refresh();info.draw(command==='bsp-portal'?'Passage portal placed':'Face extruded');}
                else if(xrSessionLive())info.draw('Check the selected passage face and Spark validation.');
              } finally {waiting=false;}
              return;
            }
            if(command==='prev'||command==='next'){
              const step=command==='prev'?-1:1;
              if(tool==='library')page+=step;
              else if(tool==='outliner')objectPage+=step;
              else if(tool==='mission'&&latest.mission){
                const list=latest.mission.objectives;
                const index=list.findIndex(item=>item.id===objectiveId);
                objectiveId=list[(index+step+list.length)%list.length]?.id;
              }else if(tool==='properties'&&latest.fields.length){
                fieldIndex=(fieldIndex+step+latest.fields.length)%latest.fields.length;
              }
            }
            if(command==='less'||command==='more'){
              const field=latest.fields[fieldIndex];
              if(field){
                waiting=true;
                try {if(await latest.onAdjust(field.key,command==='more'?1:-1))return;}
                finally {waiting=false;}
              }
              info.draw(field?'Value unchanged':'No editable property');
              return;
            }
            if(command==='duplicate'||command==='remove'){
              const changed=command==='duplicate'?latest.onDuplicate():latest.onRemove();
              if(!changed)info.draw('Select an editable object first');
              return;
            }
            if(command==='play-vr'&&latest.onPlaytest){
              waiting=true;
              playtest=new AbortController();
              try{
                await latest.onPlaytest(async()=>{
                  if(!xrSessionLive())throw Error('The editor VR session ended before handoff.');
                  handingOff=true;
                  try{await stop();}catch(error){handingOff=false;throw error;}
                },status=>{if(xrSessionLive())info.draw(status);},playtest.signal);
              }finally{playtest=null;waiting=false;}
              return;
            }
            if(command==='build'){
              if(latest.onCompile){
                waiting=true;
                info.draw('Saving and starting the native build…');
                try{await latest.onCompile();if(xrSessionLive())info.draw('Build requested. Check the result in Build & playtest.');}
                catch(error){if(xrSessionLive())info.draw(error instanceof Error?error.message:String(error));}
                finally{waiting=false;}
                return;
              }
              if(!latest.onBuild)return;
              waiting=true;
              try{
                await latest.onSave();
                if(xrSessionLive()){await stop();latest.onBuild();}
              }finally{waiting=false;}
              return;
            }
            if(command==='toggle-snap'){latest.toggleSnap();return;}
            if(command==='axis'||command==='step'){
              if(command==='axis')axis=(axis+1)%axisCount();
              else precision=(precision+1)%3;
              refresh();return;
            }
            if(command==='nudge-minus'||command==='nudge-plus'){
              const object=latest.selected?pose(latest.selected):undefined;
              if(!object)return;
              const delta=increment()*(command==='nudge-plus'?1:-1);
              const position:Vec3=[...object.position],rotation:Vec3=[...object.rotation];
              if(axis>=3)rotation[axis-3]+=delta*Math.PI/180;
              else position[axis]+=delta;
              waiting=true;
              try{
                const changed=await latest.onTransform({...object,position,rotation},'precise');
                if(xrSessionLive())info.draw(changed?axisNames[axis]+' '+(axis>=3?(rotation[axis-3]*180/Math.PI).toFixed(2)+'°':position[axis].toFixed(3)):'Unable to move this selection');
              }finally{waiting=false;}
              return;
            }
            if(command==='turn-left'||command==='turn-right'){
              const object=latest.selected?pose(latest.selected):undefined;
              if(!object){info.draw('Select an object first');return;}
              const [yaw,pitch,roll]=object.rotation;
              waiting=true;
              try {
                const turned=await latest.onTransform({...object,rotation:[yaw+(command==='turn-right'?1:-1)*Math.PI/12,pitch,roll]},'precise');
                if(xrSessionLive())info.draw(turned?'Turned '+object.name:'Turn was rejected. Check Spark for details.');
              } finally {waiting=false;}
              return;
            }
            if(command==='undo'||command==='redo')latest.onHistory(command);
            if(command==='save'){
              waiting=true;
              info.draw('Saving project…');
              try{await latest.onSave();if(xrSessionLive())info.draw('Project saved');}
              finally{waiting=false;}
              return;
            }
            refresh();return;
          }
          if(tool==='properties'||tool==='library'||tool==='mission'||tool==='outliner'||tool==='workspaces')return;
          const hits=ray.intersectObjects(scene.children,true);
          if(tool==='sculpt'){
            if(latest.terrainReady===false){info.draw('Updating terrain…');return;}
            const surface=hits.find(hit=>hit.object.userData.dropSurface&&hitRoot(hit.object));
            if(!surface||hitRoot(surface.object)?.id!==latest.selected||!latest.onSculpt?.(surface,sculpt))
              info.draw('Wait for the preview and aim at the top of the selected tile');
            return;
          }
          const floorAsset=tool==='place'&&latest.assets.find(item=>item.key===assetKey&&item.floorOnly);
          if(floorAsset||tool==='encounter'&&latest.encounterFloor){
            const floor=hits.find(hit=>hit.object.userData.dropSurface&&hitRoot(hit.object));
            const point=floor&&latest.encounterFloor?.(floor);
            if(!point){info.draw('Choose a floor or gentle slope');return;}
            waiting=true;
            try{
              const placed=floorAsset?await latest.onPlace(floorAsset.key,point):latest.onEncounterPoint?.(point);
              if(!xrSessionLive())return;
              if(placed){tool='select';refresh();info.draw(!floorAsset&&latest.encounterDrawing?'Squad point placed':'AI start placed');}
              else info.draw('Check the encounter and choose a valid floor');
            }catch(error){if(xrSessionLive())info.draw(error instanceof Error?error.message:String(error));}
            finally{waiting=false;}
            return;
          }
          const found=hits.map(hit=>{
              const face=hit.object.userData.workshopFaces?.[hit.faceIndex??-1] as WorkshopSelection|undefined;
              const target=hitRoot(hit.object);
              return {hit,face,target:target&&face?{...target,id:face.brushId}:target};
            })
            .find(({target})=>target&&(tool==='bsp'||tool==='encounter'?target.bsp:tool!=='move'||target.id!==latest.selected));
          if(!found?.target)return;
          if(tool==='encounter'){
            if(latest.onEncounterPoint?.(found.hit.point.toArray() as Vec3)){tool='select';refresh();info.draw(latest.encounterDrawing?'Squad point placed':'Encounter center set');}
            else info.draw('Choose a point within the native encounter area');
            return;
          }
          if(tool==='bsp'){
            const point=found.hit.point.toArray() as Vec3;
            waiting=true;
            try {
              const changed=bspMoving?await latest.bsp?.move(point):
                found.hit.faceIndex!=null&&latest.bsp?.pick(found.hit.faceIndex,point,found.face);
              if(xrSessionLive()&&!changed)info.draw('BSP edit unavailable here. Check Spark for details.');
              else if(xrSessionLive())bspMoving=false;
            } finally {waiting=false;}
            return;
          }
          if(tool==='select'){latest.onSelect(found.target.id,found.face,found.hit.point.toArray() as Vec3);info.draw(found.target.id ? pose(found.target.id)?.name??'Object selected' : 'Surface selected');return;}
          const position=snapPoint(found.hit.point.toArray() as Vec3,latest.snapStep);
          if(tool==='move'){
            const chosen=latest.selected ? pose(latest.selected):undefined;
            if(!chosen){info.draw('Select an object first');return;}
            waiting=true;
            try {
              const moved=await latest.onTransform({...chosen,position},'surface');
              if(!xrSessionLive())return;
              if(!moved){info.draw('Move was rejected. Check Spark for details.');return;}
              tool='select';refresh();info.draw('Moved '+chosen.name);
            } finally {waiting=false;}
            return;
          }
          const asset=latest.assets.find(item=>item.key===assetKey);
          if(!asset){tool='library';refresh();return;}
          waiting=true;
          try{const placed=await latest.onPlace(asset.key,position);if(xrSessionLive())info.draw(placed?'Placed '+asset.name:'Placement paused. See Spark for details.');}
          finally{waiting=false;}
        };
        const xrSessionLive=()=>mounted&&session===opened&&gl.xr.isPresenting;
        const headInRig=new Matrix4();
        const panelOffset=new Vector3(0,-0.34,-1.12);
        const recenter=()=>{
          if(!xrSessionLive())return;
          rig.updateWorldMatrix(true,false);
          headInRig.copy(rig.matrixWorld).invert().multiply(gl.xr.getCamera().matrixWorld);
          palette.position.copy(panelOffset).applyMatrix4(headInRig);
          palette.quaternion.setFromRotationMatrix(headInRig);
          palette.updateWorldMatrix(true,true);
        };
        const controllers=[0,1].map(index=>{
          const controller=gl.xr.getController(index);
          rig.add(controller);
          const lineGeometry=new BufferGeometry().setFromPoints([new Vector3(),new Vector3(0,0,-2)]);
          const lineMaterial=new LineBasicMaterial({color:'#a6f2ff',depthTest:true});
          const line=new Line(lineGeometry,lineMaterial);
          controller.add(line);
          resources.push(lineGeometry,lineMaterial);
          const select=()=>void act(controller).catch(error=>{if(xrSessionLive()){current.current.onStatus(String(error));info.draw('See Spark for details');}});
          controller.addEventListener('select',select);
          controller.addEventListener('squeeze',recenter);
          return ()=>{controller.removeEventListener('select',select);controller.removeEventListener('squeeze',recenter);controller.remove(line);rig.remove(controller);};
        });
        const cleanup=()=>{
          if(session!==opened)return;
          if(!handingOff)playtest?.abort();
          session=null;detach=undefined;motion.current=null;
          refreshPanel.current=()=>{};
          gl.xr.enabled=previous.enabled;
          controllers.forEach(disconnect=>disconnect());
          rig.remove(camera);previous.parent?.add(camera);
          camera.position.copy(previous.position);camera.quaternion.copy(previous.orientation);camera.updateMatrixWorld();
          rig.removeFromParent();
          resources.forEach(resource=>resource.dispose());
          if(mounted)current.current.onActive(false);
        };
        detach=cleanup;
        opened.addEventListener('end',cleanup,{once:true});
        scene.add(rig);rig.add(camera);
        camera.position.set(0,0,0);camera.quaternion.identity();
        motion.current=rig;turnHeld.current=false;
        try{
          gl.xr.enabled=true;
          gl.xr.setReferenceSpaceType('local');
          await gl.xr.setSession(opened);
          if(session===opened&&mounted)current.current.onActive(true);
        }catch(error){try{await opened.end();}finally{cleanup();}throw error;}
      }catch(error){
        if(session){const active=session;try{await active.end();}catch{}detach?.();session=null;}
        throw error;
      }finally{if(opening===pending)opening=null;}
    };
    if(gl.xr.isPresenting){current.current.onStatus('An immersive session is already active.');return;}
    current.current.connect({toggle,stop});
    return ()=>{
      mounted=false;opening?.abort();
      current.current.connect(null);
      if(session){void session.end().catch(()=>detach?.());detach?.();}
    };
  },[get,gl,scene]);

  const turnHeld=useRef(false);
  const pivot=useRef(new Vector3());
  const heading=useRef(new Vector3());
  const side=useRef(new Vector3());
  useFrame((_state,delta)=>{
    const state=motion.current;
    const session=gl.xr.getSession();
    if(!state||!session)return;
    const dt=Math.min(delta,0.05);
    // WebXRManager supplies a world matrix for its internal array camera.
    // Querying getWorldDirection() would recompute it without our parent rig.
    heading.current.set(0,0,-1).transformDirection(gl.xr.getCamera().matrixWorld);
    heading.current.z=0;
    if(heading.current.lengthSq()<0.0001)return;
    heading.current.normalize();
    side.current.set(heading.current.y,-heading.current.x,0);
    for(const input of session.inputSources){
      const axes=input.gamepad?.axes;
      if(!axes||axes.length<2)continue;
      const [x,y]=trackedMotionAxes(axes);
      if(input.handedness==='right'){
        // Snap about the tracked head, even when the player has walked off the rig origin.
        if(Math.abs(x)<0.35)turnHeld.current=false;
        if(!turnHeld.current&&Math.abs(x)>0.75&&Math.abs(x)>Math.abs(y)){
          turnHeld.current=true;
          const angle=-Math.sign(x)*Math.PI/6;
          const center=pivot.current.setFromMatrixPosition(gl.xr.getCamera().matrixWorld);
          state.position.sub(center).applyAxisAngle(new Vector3(0,0,1),angle).add(center);
          state.rotation.z+=angle;
        }else if(Math.abs(y)>0.22&&Math.abs(y)>Math.abs(x))state.position.z-=y*1.5*dt;
      }else{
        if(Math.abs(x)>0.22)state.position.addScaledVector(side.current,x*2.5*dt);
        if(Math.abs(y)>0.22)state.position.addScaledVector(heading.current,-y*2.5*dt);
      }
    }
  });
  return null;
}
