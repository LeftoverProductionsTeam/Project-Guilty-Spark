import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const [root, earlier='41b01aa0', variant='south-home-line']=process.argv.slice(2);
const work=path.join(root,'working');
const stage=path.join(work,variant);
const earlierPair=path.join(work,'field-settlement');
const cov=path.join(work,'south-home-line-covenant');
const retained='D:/Spark Private Playtests/MegaWorld Passenger Validation c6db5e73';
const sha=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
const json=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const readback=await json(path.join(stage,'transport-native-audit.json'));
const manifest=await json(path.join(stage,'timberland.spark-mode.json'));
const equivalence=await json(path.join(root,'final-spirit-scenario-diff.json'));
const map=path.join(stage,'timberland.map');
const mode=path.join(stage,'timberland.spark-mode.json');
assert.equal(await sha(map),readback.mapSha256);
assert.equal(await sha(mode),readback.modeReceiptSha256);
assert.equal(manifest.cacheSha256,readback.mapSha256);
assert.equal(equivalence.finalCompiledScenario.after,readback.mapSha256.slice(0,8));
assert.ok(equivalence.pelicanAndOtherSourceUnchanged&&readback.supplyUnchanged);
const evidence=[
  {id:'unsc-deploy-home',ship:'pelican',log:path.join(retained,'return-probe-unsc.log'),pins:path.join(retained,'return-probe-unsc-hashes.json'),expected:await sha(path.join(retained,'timberland.map')),required:['deploy','home']},
  {id:'unsc-recall',ship:'pelican',log:path.join(earlierPair,'recall-probe-unsc.log'),pins:path.join(earlierPair,'recall-probe-unsc-hashes.json'),expected:await sha(path.join(earlierPair,'timberland.map')),required:['recall']},
  {id:'covenant-deploy-home-recall',ship:'spirit',log:path.join(cov,'stderr.log'),pins:path.join(cov,'hashes.json'),expected:readback.mapSha256,required:['deploy','home','recall']},
];
for(const entry of evidence){
 const pins=await json(entry.pins);
 assert.equal(pins.map.toLowerCase(),entry.expected);
 entry.executableSha256=pins.exe.toLowerCase();
 entry.result=JSON.parse(execFileSync(process.execPath,[path.join(root,'summarize-flight.mjs'),entry.log,entry.ship],{encoding:'utf8'}));
 assert.ok(entry.result.nativeAdmission,`${entry.id}: disallowed native mode`);
 for(const leg of entry.required){
  assert.ok(entry.result.phases[leg]?.airborneWitness,`${entry.id}: ${leg} never went airborne`);
  assert.ok(entry.result.phases[leg]?.safeStop,`${entry.id}: ${leg} has no stable native landing`);
 }
}
const target=path.resolve('D:/Spark Private Playtests',`MegaWorld Passenger ${readback.mapSha256.slice(0,8)}`);
await fs.mkdir(target);
for(const f of ['timberland.map','timberland.spark-mode.json'])await fs.copyFile(path.join(stage,f),path.join(target,f));
assert.equal(await sha(path.join(target,'timberland.map')),readback.mapSha256);
assert.equal(await sha(path.join(target,'timberland.spark-mode.json')),readback.modeReceiptSha256);
await fs.mkdir(path.join(target,'authoring'));
await fs.mkdir(path.join(target,'verification'));
for(const tag of ['levels/test/timberland/timberland.scenario','gsbsp_3a6bc6b4_1/levels/test/icefields/icefields.scenario_structure_bsp','forerunner/transport/passenger_spirit.vehicle']){
 const where=path.join(target,'authoring','tags',tag);
 await fs.mkdir(path.dirname(where),{recursive:true});
 await fs.copyFile(path.join(work,'tags',tag),where);
}
await fs.copyFile(path.join(retained,'authoring','timberland.hsc'),path.join(target,'authoring','timberland.hsc'));
await fs.copyFile(path.join(root,'final-spirit-scenario-diff.json'),path.join(target,'verification','scenario-diff.json'));
for(const entry of evidence){
 const log=(await fs.readFile(entry.log,'utf8')).split(/\r?\n/).filter(v=>/native hub admitted|tick 30 player|cue at tick|network test: aircraft|ai control.*driver 4/.test(v)).join('\n');
 await fs.writeFile(path.join(target,'verification',`${entry.id}.log`),log+'\n');
 await fs.copyFile(entry.pins,path.join(target,'verification',`${entry.id}-hashes.json`));
}
readback.status='Native deploy, recall and home legs verified in private Forerunner Extraction runs';
readback.verification=evidence.map(({id,ship,expected,executableSha256,required,result})=>({id,ship,mapSha256:expected,executableSha256,required,result}));
readback.verificationScope='Forerunner Extraction menu admission and native AI command-list execution. Player-driven seat transitions, field control interaction and gear banking were not exercised end-to-end.';
await fs.writeFile(path.join(target,'passenger-readback.json'),JSON.stringify(readback,null,2)+'\n');
console.log(JSON.stringify({target,mapSha256:readback.mapSha256,modeReceiptSha256:readback.modeReceiptSha256,readbackSha256:await sha(path.join(target,'passenger-readback.json'))}));

