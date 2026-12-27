import assert from 'node:assert/strict';
import { auditCaveExtensions, planCaveSeamSnap, applyCaveSeamSnap, addCaveEntranceSteps } from '../src/caveSeamRepair.ts';
import { analyzeCaveJoins } from '../src/caveJoinAnalysis.ts';
const tunnel=(id,y,locked=false)=>({id,kind:'caveTunnel',name:id,position:[0,y,0],rotation:[0,0,0],dimensions:[4,8,4],steps:12,visible:true,locked,materialId:'rock'});
const room=(id,y)=>({id,kind:'room',name:id,position:[0,y,0],rotation:[0,0,0],dimensions:[20,20,20],steps:4,visible:true,locked:false,materialId:'rock'});
const original={geometry:[tunnel('first',0),tunnel('second',8.12)]};
const audit=auditCaveExtensions(original);
assert.equal(audit.issues.filter(i=>i.code==='TUNNEL_GAP').length,1);
assert.equal(audit.corrections.length,1);
assert.equal(audit.compiledCollisionVerified,false);
assert.equal(audit.corrections[0].movingBrushId,'second');
assert.ok(Math.abs(audit.corrections[0].distance-.12)<1e-8);
const fixed=applyCaveSeamSnap(original,audit.corrections[0]);
assert.notStrictEqual(fixed,original,'repairs create a separate document for undo/redo');
assert.equal(original.geometry[1].position[1],8.12,'must never mutate input');
assert.equal(fixed.geometry[1].position[1],8);
assert.equal(analyzeCaveJoins(fixed).weldedPairs,1);
assert.equal(auditCaveExtensions(fixed).issues.length,0);
assert.throws(()=>applyCaveSeamSnap({...original,geometry:[tunnel('first',0),tunnel('second',8.2)]},audit.corrections[0]),/changed/i);
assert.throws(()=>planCaveSeamSnap({geometry:[tunnel('first',0),tunnel('second',8.12,true)]},'second','first'),/locked/i);
assert.throws(()=>planCaveSeamSnap({geometry:[tunnel('first',0),tunnel('second',8.6)]},'second','first'),/No unique/);
assert.equal(auditCaveExtensions({geometry:[tunnel('first',0),tunnel('second',8.12,true)]}).corrections.length,0,'locked source never gets an automatic repair');
const bad={geometry:[tunnel('first',0),{...tunnel('second',8),dimensions:[5,8,4]}]};
assert.ok(auditCaveExtensions(bad).issues.some(i=>i.code==='TUNNEL_INCOMPATIBLE'));
assert.throws(()=>planCaveSeamSnap(bad,'second','first'),/different/);
const ambiguous={geometry:[tunnel('first',0),tunnel('second',8),tunnel('third',8)]};
assert.ok(auditCaveExtensions(ambiguous).issues.some(i=>i.code==='TUNNEL_THREE_WAY'));
assert.equal(auditCaveExtensions({geometry:[...Array(33)].map((_,i)=>tunnel('x'+i,i*20))}).complete,false);
const uncut={geometry:[tunnel('first',0),room('room',14)]}; // far face y=4, room near wall y=4
assert.ok(auditCaveExtensions(uncut).issues.some(i=>i.code==='TUNNEL_ROOM_UNCUT'));
assert.throws(()=>auditCaveExtensions({geometry:[tunnel('first',0),tunnel('first',8)]}),/duplicate/);

const section=(id,x)=>({...tunnel(id,0),position:[x,0,.82],rotation:[0,0,-Math.PI/2],dimensions:[12,6,1.6]});
const hall={...room('hall',0),position:[0,0,4],dimensions:[40,24,8],materialId:'concrete'};
const layout={
  geometry:[hall,section('west',-3),section('east',3)],
  materials:['concrete','rock'].map(id=>({id,name:id,color:[1,1,1],shaderPath:null})),
  spawns:[],objectives:[],placements:[],runtimeId:'haloCustomEdition',gameMode:'slayer',
};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' expected near '+b);
function checkSteps(doc,id,mouth){
  const before=structuredClone(doc);
  const next=addCaveEntranceSteps(doc,id);
  assert.deepEqual(doc,before,'the undo source must stay intact');
  assert.equal(new Set(next.geometry.map(b=>b.id)).size,next.geometry.length);
  assert.deepEqual(next.geometry.filter(b=>b.kind!=='floor'),before.geometry);
  const floors=next.geometry.filter(b=>b.kind==='floor').sort((a,b)=>a.position[0]-b.position[0]);
  assert.equal(floors.length,4);
  for(const [i,b] of floors.entries()){
    const outer=i===0||i===3;
    const height=outer ? .1 : .2;
    const [x,y,z]=b.position,[w,d,h]=b.dimensions,[pitch,roll,yaw]=b.rotation;
    close(x,(i<2?-1:1)*(mouth+(outer?1.5:.5)));
    close(y,0);close(z,height/2);close(h,height);
    close(pitch,0);close(roll,0);
    // Each footprint ends flush with the next step or rim, without overlap.
    close(Math.abs(w*Math.cos(yaw))+Math.abs(d*Math.sin(yaw)),1);
    close(Math.abs(w*Math.sin(yaw))+Math.abs(d*Math.cos(yaw)),8);
    assert.equal(b.materialId,'rock');
  }
  assert.throws(()=>addCaveEntranceSteps(next,id),'never duplicate the steps');
}
checkSteps(layout,'east',6);
checkSteps({...layout,geometry:[hall,section('west',-6),section('join-73',0),section('east',6)]},'join-73',9);

// A short run in a room with a raised floor still reaches the right lip.
const short={...layout,geometry:[
  {...hall,position:[0,0,6],dimensions:[14,16,8]},
  {...section('only',0),position:[0,0,2.82],rotation:[0,0,0],dimensions:[12,12,1.6]},
]};
const shortFloors=addCaveEntranceSteps(short,'only').geometry.filter(b=>b.kind==='floor');
assert.equal(shortFloors.length,4);
for(const b of shortFloors){
  close(b.position[2] - b.dimensions[2]/2,2);
  close(b.dimensions[1],.75);
  assert.ok(Math.abs(b.position[1]) + b.dimensions[1]/2 <= 7.5);
}
const split={...layout,geometry:[hall,section('entry',-3),{...section('exit',3),materialId:'concrete'}]};
assert.deepEqual(addCaveEntranceSteps(split,'entry').geometry.filter(b=>b.kind==='floor').map(b=>b.materialId),
  ['rock','rock','concrete','concrete']);
const block=(id,x,y)=>({...room(id,0),kind:'box',position:[x,y,.5],dimensions:[.5,.5,1]});
for(const [reason,edit] of [
  ['native source',doc=>{doc.native={};}],
  ['already converted',doc=>{doc.workshop={};}],
  ['hidden section',doc=>{doc.geometry[2].visible=false;}],
  ['room too short',doc=>{doc.geometry[0].dimensions[0]=13;}],
  ['blocked entrance',doc=>doc.geometry.push(block('crate',-7.5,2))],
  ['diagonal tunnel',doc=>{doc.geometry=[doc.geometry[0],{...section('west',0),rotation:[0,0,Math.PI/4]}];}],
  ['locked tunnel',doc=>{doc.geometry[1].locked=true;}],
  ['unsnapped mouth',doc=>{doc.geometry[2].position[0]+=.1;}],
  ['no room',doc=>doc.geometry.shift()],
  ['player start',doc=>doc.spawns.push({id:'start',name:'Start',position:[6.5,0,.1],facing:0,team:0,gameModes:['slayer'],visible:true,locked:false})],
  // One room, 24 rim sectors and 36 distant boxes fit until the four steps are added.
  ['65 Workshop volumes',doc=>{for(let i=0;i<36;i++)doc.geometry.push(block('box-'+i,i-17.5,9));}],
]){
  const doc=structuredClone(layout);
  edit(doc);
  const before=structuredClone(doc);
  assert.throws(()=>addCaveEntranceSteps(doc,'west'),reason);
  assert.deepEqual(doc,before,'failed edit must leave both entrances unchanged');
}
console.log('PASS: tunnel gap repair and entrance steps are reversible. Blocked, incompatible and over-budget edits leave source untouched. Compiled collision was not tested.');
