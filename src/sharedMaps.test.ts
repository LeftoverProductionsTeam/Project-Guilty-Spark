import {describe, expect, it} from 'vitest';
import {campaignLinks, installSharedSet, sharedInstallOrder} from './sharedMaps';

const start = {id:'1',name:'start',version:13,sha256:'a',campaign:true,archived:true};
const next = {...start,id:'2',name:'next',sha256:'b'};
const maps = sharedInstallOrder(start,[next]);
const noop = async () => {};

describe('shared campaign chapters', () => {
  it('follows both visual outcomes, nested links and cycles without crossing editions',()=>{
    const first={...start,destinations:['next','other']};
    const other={...start,id:'3',name:'other',destinations:['START','last']};
    const last={...next,id:'4',name:'last'};
    const choices=[first,next,other,last,{...next,version:609}];
    expect(campaignLinks([first],choices)).toEqual({additions:[next,other,last],issues:[]});
    const conflict=campaignLinks([first],[next,{...next,id:'5'},{...other,campaign:false}]);
    expect(conflict.additions).toEqual([]);
    expect(conflict.issues).toEqual([expect.stringContaining('one version'),expect.stringContaining('other.map')]);
    expect(campaignLinks([first,next],[...choices,{...next,id:'5'}]).additions).toEqual([other,last]);
  });
  it('rejects name collisions, other editions and multiplayer extras', () => {
    expect(() => sharedInstallOrder(start,[{...next,name:'START'}])).toThrow('Two versions');
    expect(() => sharedInstallOrder(start,[{...next,version:609}])).toThrow('same campaign');
    expect(() => sharedInstallOrder(start,[{...next,campaign:false}])).toThrow('same campaign');
    expect(sharedInstallOrder({...start,campaign:false},[])).toHaveLength(1);
  });
  it('checks all chapters before writes and launches only the selected one last', async () => {
    const events:string[]=[];
    await installSharedSet(maps,true,async m=>{events.push('check '+m.name);},
      async (m,play)=>{events.push(m.name+' '+play);},noop,()=>false);
    expect(events).toEqual(['check next','check start','next false','start true']);
  });
  it('prevents any install after failed preflight', async () => {
    let writes=0;
    await expect(installSharedSet(maps,true,async m=>{if(m.id==='1')throw Error('conflict');},
      async ()=>{writes++;},noop,()=>false)).rejects.toThrow('start.map — Error: conflict');
    expect(writes).toBe(0);
  });
  it('stops between writes with a count and no game launch', async () => {
    let stopped=false;
    await expect(installSharedSet(maps,true,noop,async (_,play)=>{expect(play).toBe(false);stopped=true;},
      noop,()=>stopped)).rejects.toThrow('1 of 2 maps are ready');
  });
});
