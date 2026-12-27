import {describe,expect,it} from 'vitest';
import {editRaceCourse,placeRaceLoop,type QuickForgeDocument} from './forge';
import {raceCoursePoints} from './haloGametypeScenario';

const room:QuickForgeDocument={schemaVersion:1,name:'Race',template:'customBlank',runtimeId:'haloCustomEdition',
  gameMode:'race',skyPath:null,buildQuality:'draft',geometry:[{id:'room',name:'Room',kind:'room',position:[0,0,4],
  rotation:[0,0,0],dimensions:[24,32,8],materialId:'m',visible:true,locked:false,steps:4,heights:[]}],
  materials:[],placements:[],spawns:[],objectives:[]};

describe('Race course edits',()=>{
  it('makes a raised loop, keeps its start under reversal and rotates the order without changing map rows',()=>{
    let i=0;
    const {next,first}=placeRaceLoop(room,[1,2,0],()=>String(++i));
    expect(first).toBe('1');
    expect(raceCoursePoints(next.objectives)).toEqual([[-3,-2,.1],[5,-2,.1],[5,6,.1],[-3,6,.1]]);
    expect(next.objectives.map(o=>o.facing)).toEqual([0,Math.PI/2,Math.PI,-Math.PI/2]);
    const reverse=editRaceCourse(next,'reverse','2');
    expect(reverse.objectives.map(o=>o.sequence)).toEqual([0,3,2,1]);
    expect(reverse.objectives[0].facing).toBe(Math.PI/2);
    const shifted=editRaceCourse(reverse,'start','2');
    expect(shifted.objectives.map(o=>o.sequence)).toEqual([1,0,3,2]);
    expect(shifted.objectives.map(o=>o.id)).toEqual(['1','2','3','4']);
    expect(editRaceCourse(shifted,'aim','2')).toBe(shifted);
    expect(editRaceCourse(reverse,'reverse','2')).toEqual(next);
    expect(room.objectives).toHaveLength(0);
  });
  it('accepts a flat raised deck only when all four corners have support',()=>{
    const doc=structuredClone(room);
    doc.geometry.push({...doc.geometry[0],id:'deck',kind:'platform',position:[0,0,1],
      dimensions:[10,10,2],rotation:[0,0,Math.PI/2]});
    expect(placeRaceLoop(doc,[0,0,2]).next.objectives.map(o=>o.position[2])).toEqual([2.1,2.1,2.1,2.1]);
    expect(()=>placeRaceLoop(doc,[.9,0,2])).toThrow(/flat floor/);
    expect(()=>placeRaceLoop(doc,[0,0,0])).toThrow(/flat floor/);
  });
  it('rejects unsafe placements and preserves locked markers atomically',()=>{
    const {next,first}=placeRaceLoop(room,[0,0,0]);
    expect(()=>placeRaceLoop(next,[0,0,0])).toThrow(/already/);
    expect(()=>placeRaceLoop(room,[8,0,0])).toThrow(/flat floor/);
    expect(()=>placeRaceLoop(room,[0,0,1])).toThrow(/flat floor/);
    next.objectives[3].locked=true;
    expect(()=>editRaceCourse(next,'reverse',first)).toThrow(/Unlock/);
    expect(next.objectives.map(o=>o.sequence)).toEqual([0,1,2,3]);
    next.objectives[1].position=next.objectives[0].position;
    expect(()=>editRaceCourse(next,'aim',first)).toThrow(/apart/);
    next.objectives[1].sequence=3;
    expect(()=>editRaceCourse(next,'reverse',first)).toThrow(/numbering/);
  });
});
