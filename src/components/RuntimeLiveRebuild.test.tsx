import {describe,expect,it} from 'vitest';
import {localPairMode} from './RuntimeLiveRebuild';

describe('Two players on this PC',()=>{
  const match={localPair:true};
  const coop={localPair:true,campaignPair:true};
  it('allows map defaults without a rules file before and after starting a match',()=>{
    expect(localPairMode(false,match,false,true)).toBe('match');
    expect(localPairMode(true,match,false,true)).toBe('match');
    expect(localPairMode(true,coop,true,false)).toBe('campaign');
    expect(localPairMode(false,null,false,true)).toBe('solo');
    expect(localPairMode(false,{...coop,localPair:false},true,false)).toBe('solo');
  });
  it('drops incompatible pending choices but preserves active pairs for the stop warning',()=>{
    expect(localPairMode(false,match,true,false)).toBe('solo');
    expect(localPairMode(false,coop,false,true)).toBe('solo');
    expect(localPairMode(false,match,false,false)).toBe('solo');
    expect(localPairMode(true,match,true,false)).toBe('match');
    expect(localPairMode(true,coop,false,true)).toBe('campaign');
  });
});
