import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const [root,review]=process.argv.slice(2);
const work=path.join(root,'working');
const final=path.join(work,'field-axis');
const blue=path.join(work,'field-axis-covenant');
const c6='D:/Spark Private Playtests/MegaWorld Passenger Validation c6db5e73';
const sha=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
const json=async p=>JSON.parse(await fs.readFile(p,'utf8'));
const audit=await json(path.join(final,'transport-native-audit.json'));
const map=path.join(final,'timberland.map'), mode=path.join(final,'timberland.spark-mode.json');
const difference=await json(path.join(root,'final-compiled-transport-comparison.json'));
assert.equal(await sha(map),audit.mapSha256);
assert.equal((await json(mode)).cacheSha256,audit.mapSha256);
assert.equal(await sha(mode),audit.modeReceiptSha256);
assert.equal(difference.thisMapSha256,audit.mapSha256);
assert.equal(audit.supplyUnchanged,true);
const priorMarkup=await json(path.join(root,'final-spirit-scenario-diff.json'));
const cases=[
 {id:'pelican-deploy-home',ship:'pelican',log:path.join(c6,'return-probe-unsc.log'),pin:path.join(c6,'return-probe-unsc-hashes.json'),phases:['deploy','home']},
 {id:'pelican-recall',ship:'pelican',log:path.join(root,'recall-probe-unsc.log'),pin:path.join(root,'recall-probe-unsc-hashes.json'),phases:['recall']},
 {id:'spirit-recall',ship:'spirit',log:path.join(root,'seat-and-pad-covenant-evidence.log'),pin:path.join(root,'seat-and-pad-covenant-hashes.json'),phases:['recall']},
 {id:'spirit-deploy-home',ship:'spirit',log:path.join(blue,'stderr.log'),pin:path.join(blue,'hashes.json'),phases:['deploy','home']},
];
for(const c of cases){
 c.pins=await json(c.pin);
 c.result=JSON.parse(execFileSync(process.execPath,[path.join(root,'summarize-flight.mjs'),c.log,c.ship],{encoding:'utf8'}));
 assert.ok(c.result.nativeAdmission,`${c.id}: Extraction admission missing`);
 for (const leg of c.phases) {
  assert.ok(c.result.phases[leg]?.airborneWitness,`${c.id}: ${leg} never went airborne`);
  assert.ok(c.result.phases[leg]?.safeStop,`${c.id}: ${leg} did not reach a stable native landing`);
 }
}
assert.equal(cases.at(-1).pins.map.toLowerCase(),audit.mapSha256);
const reviewText=await fs.readFile(review,'utf8');
assert.ok(reviewText.trim().length>100);
const target=path.resolve('D:/Spark Private Playtests',`MegaWorld Passenger ${audit.mapSha256.slice(0,8)}`);
await fs.mkdir(target);
await fs.mkdir(path.join(target,'verification'));
await fs.mkdir(path.join(target,'authoring'));
await fs.copyFile(map,path.join(target,'timberland.map'));
await fs.copyFile(mode,path.join(target,'timberland.spark-mode.json'));
assert.equal(await sha(path.join(target,'timberland.map')),audit.mapSha256);
assert.equal(await sha(path.join(target,'timberland.spark-mode.json')),audit.modeReceiptSha256);
const hsc=path.join(work,'pilot-hsc/levels/test/timberland/scripts/extracted.hsc');
await fs.copyFile(hsc,path.join(target,'authoring','timberland.hsc'));
for(const tag of ['levels/test/timberland/timberland.scenario','gsbsp_3a6bc6b4_1/levels/test/icefields/icefields.scenario_structure_bsp','forerunner/transport/passenger_spirit.vehicle']){
 const to=path.join(target,'authoring','tags',tag);
 await fs.mkdir(path.dirname(to),{recursive:true});
 await fs.copyFile(path.join(work,'tags',tag),to);
}
await fs.writeFile(path.join(target,'verification','Forerunner-review.txt'),reviewText);
for(const c of cases){
 const excerpt=(await fs.readFile(c.log,'utf8')).split(/\r?\n/).filter(l=>/native hub admitted|tick 30 player|cue at tick|network test: aircraft|ai control.*driver 4/.test(l)).join('\n');
 await fs.writeFile(path.join(target,'verification',c.id+'.log'),excerpt+'\n');
 await fs.copyFile(c.pin,path.join(target,'verification',c.id+'-hashes.json'));
}
audit.status='Private verified native transport replacement';
audit.evidenceFromRelatedMaps={earlierScenarioDifferences:priorMarkup,finalScenarioDifferences:difference};
audit.pilotTeams={pelican:0,spirit:1};
audit.validation=cases.map(c=>({id:c.id,...c.pins,phases:c.phases,witnesses:c.result.phases}));
audit.validationScope='Native Forerunner Extraction admission and command-list flight probes. Forerunner independent player-path and parking check is provided separately; full Covenant boarding and gear banking were not exercised.';
await fs.writeFile(path.join(target,'passenger-readback.json'),JSON.stringify(audit,null,2)+'\n');
console.log(JSON.stringify({target,mapSha256:audit.mapSha256,modeReceiptSha256:audit.modeReceiptSha256,readbackSha256:await sha(path.join(target,'passenger-readback.json'))}));

