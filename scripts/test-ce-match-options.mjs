// Optional Windows contract check. Use the existing private Forerunner sources
// in place, without checking in a second parser or modifying either installation.
import {strict as assert} from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {runDevelopmentCommand,withDevelopmentWorkspace} from './native-qa-storage.mjs';
import {defaultGameTypeDesign,forerunnerGameType,HALO_CE_BASE_FAMILIES} from '../src/multiplayerSetup.ts';
import {CE_MATCH_OPTIONS,optionEligible} from '../src/ceMatchOptions.ts';

const server=path.resolve(process.argv[2]??'../Project Forerunner','server/src');
const compiler=process.env.VCToolsInstallDir, sdk=process.env.WindowsSdkDir, version=process.env.WindowsSDKVersion;
if(!compiler||!sdk||!version)throw Error('Use the x64 Visual Studio developer environment with the Windows SDK.');
const samples=[], covered=new Set();
for(const base of HALO_CE_BASE_FAMILIES){
  const game={...defaultGameTypeDesign('sample','Check',base),teamPlay:true,startingEquipment:'custom',matchOptions:{}};
  const fields=CE_MATCH_OPTIONS.filter(option=>optionEligible(game,option));
  const values=field=>field.choices??(field.kind==='integer'?[field.min,field.max]:[false,true]);
  for(const field of fields)game.matchOptions[field.key]=values(field)[0];
  for(const field of fields){
    if(covered.has(field.key))continue;
    for(const value of values(field)){
      game.matchOptions[field.key]=value;
      const rules=forerunnerGameType(game);
      assert(!('error' in rules),rules.error);
      samples.push(rules.text);
    }
    covered.add(field.key);
  }
  const last=forerunnerGameType(game);
  assert(!('error' in last),last.error);
  samples.push(last.text);
}
assert.equal(covered.size,CE_MATCH_OPTIONS.length);
const driver=[
  '#include "server_config.h"', '#include <stdio.h>', '#include <string.h>',
  'static const char *cases[]={', samples.map(s=>JSON.stringify(s)).join(',\n'), '};',
  'int main(void){',
  '  char error[SERVER_CONFIG_ERROR_SIZE]; struct server_gametype rule;',
  '  for(size_t i=0;i<sizeof(cases)/sizeof(cases[0]);i++){',
  '    if(!server_gametype_parse(cases[i],strlen(cases[i]),&rule,error,sizeof(error))){',
  '      fprintf(stderr,"Case %zu: %s\\n%s",i,error,cases[i]); return 1;',
  '    }',
  '  } return 0;',
  '}',
].join('\n');
await withDevelopmentWorkspace('ce-match-options',async context=>{
  const cwd=context.directory, exe=path.join(cwd,'parse.exe');
  const input=path.join(cwd,'cases.c');
  await fs.writeFile(input,driver,{flag:'wx'});
  const source=['command_line.c','server_config.c'].map(file=>path.join(server,file));
  const identity=createHash('sha256');
  for(const file of source)for(const suffix of ['.c','.h'])identity.update(await fs.readFile(file.slice(0,-2)+suffix));
  await runDevelopmentCommand(path.join(compiler,'bin/Hostx64/x64/cl.exe'),[
    '/nologo','/std:c11','/D_CRT_SECURE_NO_WARNINGS','/I'+server,'/I'+path.join(compiler,'include'),
    '/I'+path.join(sdk,'Include',version,'ucrt'),'/Fe:'+exe,input,...source,'/link',
    '/LIBPATH:'+path.join(compiler,'lib/x64'),'/LIBPATH:'+path.join(sdk,'Lib',version,'ucrt/x64'),
    '/LIBPATH:'+path.join(sdk,'Lib',version,'um/x64'),
  ],context,{cwd});
  await runDevelopmentCommand(exe,[],context,{cwd});
  console.log(JSON.stringify({parser:identity.digest('hex'),families:HALO_CE_BASE_FAMILIES.length,
    accepted:samples.length,options:covered.size}));
});
