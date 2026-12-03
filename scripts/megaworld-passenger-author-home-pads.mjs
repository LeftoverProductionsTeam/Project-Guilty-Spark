import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [inputRoot, outputTag, variant] = process.argv.slice(2);
assert.ok(inputRoot && outputTag, 'Pass the existing tag tree and a separate scenario output file.');
const apronReturn = variant === '--passenger-apron';
assert.ok(variant === undefined || variant === '--lower-hub' || apronReturn, 'Unknown passenger map variant.');
const linux = input => resolve(input).replace(/^([A-Za-z]):/, (_, drive) => '/mnt/' + drive.toLowerCase()).replaceAll('\\', '/');
const tools = '/mnt/d/Project Guilty Spark/tools/invader-mcc-placement';
const scenario = 'levels/test/timberland/timberland.scenario';
const expectedSource = 'a0811d72ea67ed6210d4afc93b0ebd7e320b1e7e7381dd0a8dbfcf1d1880d78c';
assert.equal(createHash('sha256').update(readFileSync(resolve(inputRoot, scenario))).digest('hex'), expectedSource);
assert.notEqual(linux(outputTag), linux(resolve(inputRoot, scenario)), 'Write to a separate output file.');
const edit = (...args) => execFileSync('wsl.exe', ['--exec', tools + '/invader-edit', '-t', linux(inputRoot), ...args, scenario], {
  encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
}).trim();

assert.equal(edit('-G', 'trigger_volumes[30].name', '-G', 'trigger_volumes[31].name',
  '-G', 'vehicles[227].bsp_indices', '-G', 'vehicles[228].bsp_indices').split(/\r?\n/).join(','), 'pelican_return,spirit_return,1,2048');

const fields = new Map();
function set(key, value) {
  fields.set(key, String(value));
}
function routePoint(list, index, point) {
  set('command_lists[' + list + '].points[' + index + '].position', point);
}
function base({ vehicle, encounter, volume, hold, pad, pilot, yaw, corner, dimensions }) {
  set('vehicles[' + vehicle + '].position', pad);
  set('vehicles[' + vehicle + '].rotation', [yaw, 0, 0]);
  set('encounters[' + encounter + '].squads[0].starting_locations[0].position', pilot);
  set('encounters[' + encounter + '].squads[0].starting_locations[0].facing', yaw);
  set('trigger_volumes[' + volume + '].starting_corner', corner);
  set('trigger_volumes[' + volume + '].ending_corner_offset', dimensions);
  routePoint(hold, 0, pad);
}

// The Pelican now parks on the lower trail south of its existing field pickup.
base({ vehicle: 227, encounter: 0, volume: 30, hold: 5, pad: [-23, 35, -15.02],
  pilot: [-22.3, 34.1, -15.02], yaw: Math.PI, corner: [-27, 31.4, -16.12], dimensions: [8, 8, 4] });
for (const list of [2, 3]) {
  routePoint(list, 0, [-29, 34.6, -8.7]);
  routePoint(list, 1, [-39, 43.5, -6.0]);
}
[
  [-19.4, 47, -10.5], [-12, 35, -4.8], [-18.8, 35, -9.5],
  [-23, 35, -13.82], [-30, 35, -13.82],
].forEach((point, index) => routePoint(4, index, point));

// The Spirit's return now stays east of the old boulder/pine contact and
// lines up over the exterior snow apron before descending west to the pad.
base({ vehicle: 228, encounter: 1, volume: 31, hold: 9, pad: [1324, 578, -15.47],
  pilot: [1324.7, 577.2, -15.47], yaw: Math.PI, corner: [1320, 574, -16.1], dimensions: [8, 8, 5.1] });
for (const list of [6, 7]) {
  routePoint(list, 0, [1318, 578, -7.1]);
  routePoint(list, 1, [1325, 565, -4.8]);
}
const spiritHome = [
  [1337.29, 546.03, -6.25], [1337.5, 566, 0.6], [1335, 578, -1.2],
  [1324, 578, -12.76], [1316, 578, -12.76], [1328, 578, -7.8],
];
if (apronReturn) {
  // Clear the ridge before the Spirit enters the active 3.4-unit arrival radius.
  spiritHome[1] = [1324.1, 558.9, -5.4];
  spiritHome[2] = [1321.45, 563.6, -6.45];
  spiritHome[3] = [1324.6, 578.2, -12.8];
  spiritHome[5] = [1325.2, 577.8, -7.3];
}
spiritHome.forEach((point, index) => routePoint(8, index, point));
assert.equal(edit('-G', 'command_lists[8].commands[5].point_1'), '5');
set('command_lists[8].commands[6].parameter1', 2.1);

if (variant === '--lower-hub' || apronReturn) {
  set('controls[1].position', [1316.050049, 576.25, -15.55087]);
  set('controls[3].position', apronReturn ? [1318.55, 575.6, -14.245] : [1315.550049, 577.25, -15.55087]);
  set('trigger_volumes[27].starting_corner', [1312.800049, 572.5, -15.9]);
  set('trigger_volumes[27].ending_corner_offset', [6.4, 7.5, 3.8]);
}

edit('-n', '-o', linux(outputTag), ...[...fields].flatMap(([key, value]) => ['-S', key, value]));
console.log(JSON.stringify(Object.fromEntries(fields), null, 2));

