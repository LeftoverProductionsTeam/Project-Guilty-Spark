import {expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import NativeParticles,{particleCandidates,particlePage} from './NativeParticles';


const paths=Array.from({length:201},(_,i)=>'effects/fire/'+i+'.particle');
const original='Effects\\Fire\\Source.particle';

it('keeps only same-class relative candidates within the native UTF-8 byte limit',()=>{
  const boundary='é'.repeat(115)+'a.particle';
  expect(particleCandidates([
    'effects/fire/source.particle','a.sound','-switch.particle','a\\b.particle',
    '/absolute.particle','a//b.particle','../a.particle','a./b.particle','a /b.particle',
    'c:/a.particle','aux.particle','com9.test/a.particle','a*.particle','a\n.particle',
    'a'+boundary,boundary,paths[0],
  ],original)).toEqual([boundary,paths[0]]);
});

it('reaches every source, including the last page, and clamps after a selection',()=>{
  const all=[0,1,2].flatMap(page=>particlePage(paths,original,'',page).rows);
  expect(all).toEqual(paths);
  const after=particlePage(paths,paths[200],'',2);
  expect(after).toMatchObject({total:200,index:1,lastPage:1,start:100});
  expect(after.rows).not.toContain(paths[200]);
  expect(particlePage(paths,paths[20],'  EFFECTS\\Fire\\20  ',0).rows).toEqual([paths[200]]);
  expect(particlePage(paths,original,'missing',2)).toMatchObject({total:0,index:0,rows:[]});
});

it('pins the original and shows navigation for large lists and search even for short lists',()=>{
  const context={class:'effe',editIssue:null,tagSha256:'0'.repeat(64),particleGroups:[{label:'Burst',particle:'effects/fire/source',
    binding:{path:'events[0].particles[0].particle',target:original},fields:[]}]};
  const render=(particle:string[])=>renderToStaticMarkup(<NativeParticles context={context}
    particlePaths={{particle}} blocked={false} onPreview={()=>{}} onDraftChange={()=>{}}/>);
  const first=render(paths);
  expect(first).toContain(original+' (original)');
  expect(first).toContain('Showing 1–100 of 201 alternatives');
  expect(first).toContain('Next tags');
  expect(first).not.toContain(paths[100]);
  const short=render(paths.slice(0,2));
  expect(short).toContain('Filter compatible tags');
  expect(short).not.toContain('Next tags');
});
