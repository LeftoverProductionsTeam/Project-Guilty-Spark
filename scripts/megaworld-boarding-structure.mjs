import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {constants} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {runDevelopmentCommand, withDevelopmentWorkspace} from './native-qa-storage.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const parentHash = '5e1d99a9c5b967f6f3e4053c2afada3892150d4374036f3cbac7d9b314343735';
const allShapes = ['connector', 'entrance', 'donor-entrance'];
const classes = {
  senv:'shader_environment', soso:'shader_model', schi:'shader_transparent_chicago',
  scex:'shader_transparent_chicago_extended', spla:'shader_transparent_plasma',
  swat:'shader_transparent_water', sgla:'shader_transparent_glass',
  smet:'shader_transparent_meter', sotr:'shader_transparent_generic',
};
const exec = promisify(execFile);
const tool = name => path.resolve('tools/invader/invader-' + name + '.exe');
const extension = '.scenario_structure_bsp';
const stockConnector = 'levels/spark/assembly_efcddfce/region_6' + extension;
const parent = 'levels/spark/skyline';
const missingPublishedShader = 'gsbsp_2b234863_1/levels/b30/shaders/metal plate floor ext.shader_environment';
const safeTag = name => {
  const value = name.replaceAll('\\', '/').toLowerCase();
  assert.ok(/^[a-z0-9 _./-]+$/.test(value) && value.split('/').every(part => part && part !== '..' && part !== '.'), 'Invalid native shader path ' + JSON.stringify(name));
  return value;
};

export async function readBoardingRecipe(manifest, cacheSha256) {
  assert.ok(manifest.endsWith('connector-scenario.json'));
  const recipe = JSON.parse(await fs.readFile(manifest, 'utf8'));
  assert.equal(recipe.sourceCacheSha256, parentHash);
  assert.equal(cacheSha256, parentHash);
  assert.deepEqual(recipe.switches.map(row => row.name), ['bsp1,6', 'bsp6,1', 'bsp6,7', 'bsp7,6']);
  assert.ok(recipe.report.walkSamples > 0 && recipe.entrance && recipe.donorEntrance);
  return {...recipe, filePrefix:manifest.slice(0, -'connector-scenario.json'.length)};
}

export const boardingShipOrigin = [1320,260,70];

// Bake the ship in its own frame so the lightmapper's coplanarity test can
// resolve the original faces. Reapply the offset to the compiled BSP and
// keep its lightmap coordinates and bitmap chart indices.
function centerStructure(lines, materialCount, origin) {
  const vertexCountAt = 9 + 2 * materialCount + 3;
  const count = Number(lines[vertexCountAt]);
  assert.ok(Number.isSafeInteger(count) && count > 0);
  for (let i = 0; i < count; i++) {
    const at = vertexCountAt + 2 + i * 8;
    const position = lines[at].split(/\s+/).map(Number);
    assert.ok(position.length === 3 && position.every(Number.isFinite));
    lines[at] = position.map((value,axis) => (value - origin[axis] * 100).toFixed(6)).join('\t');
  }
}

// H1A snaps these paper-thin generated risers to the level threshold and
// leaves zero-area faces for radiosity. Keep the collision shell, the two
// adjoining floor charts and every stock face intact in the reviewed source.
function repairGroundLightmap(lines, materials, sourceSha) {
  assert.equal(sourceSha,'bffc93c4f3cdcf57b2e0c8862da21cb34b32f97a43ce48190a311650796dd00e');
  const vertexCountAt = 9 + 2 * materials.length + 3;
  const vertexAt = vertexCountAt + 1;
  const faceCountAt = vertexAt + 8 * Number(lines[vertexCountAt]);
  const count = Number(lines[faceCountAt]);
  assert.equal(count,18155);
  const position = id => lines[vertexAt + id * 8 + 1].split(/\s+/).map(Number);
  const subtract = (a,b) => a.map((x,i) => x - b[i]);
  const faces = [];
  for (let i = 0; i < count; i++) {
    const record = lines.slice(faceCountAt + 1 + i * 3,faceCountAt + 4 + i * 3);
    const material = materials[Number(record[1])];
    if (!material.collisionOnly && material.name.startsWith('gsmouth')) {
      const [a,b,c] = record[2].split(/\s+/).map(Number).map(position);
      const ab = subtract(b,a), ac = subtract(c,a), bc = subtract(c,b);
      const span = Math.max(...[ab,ac,bc].map(edge => Math.hypot(edge[0],edge[1])));
      const horizontalArea = Math.abs(ab[0] * ac[1] - ab[1] * ac[0]);
      const z = [a[2],b[2],c[2]];
      if (z.every(height => Math.abs(height + 1819.484) < .16)
          && Math.max(...z) - Math.min(...z) < .11 && horizontalArea < span * .012) continue;
    }
    faces.push(...record);
  }
  assert.equal(faces.length / 3,count - 31,'The reviewed ground-lip geometry changed');
  return [...lines.slice(0,faceCountAt),String(faces.length / 3),...faces,''];
}

// Match the reviewed Ice Fields source and weld only its rejected ground render faces.
// Original collision, portal and adjacent material vertices retain their positions.
function repairIceFieldsGroundLightmap(lines, materials, sourceSha) {
  assert.equal(
    sourceSha,
    '49cd95abf2255abaa90818c31521832f5bb52a2537f3aba2612f419d17d7c974',
  );
  const vertexCountAt = 9 + materials.length * 2 + 3;
  const vertexCount = Number(lines[vertexCountAt]);
  const vertexAt = vertexCountAt + 1;
  const faceCountAt = vertexAt + 8 * vertexCount;
  const faceCount = Number(lines[faceCountAt]);
  assert.equal(faceCount, 24885);
  const faces = Array.from({ length: faceCount }, (_, i) =>
    lines.slice(faceCountAt + 1 + 3 * i, faceCountAt + 4 + 3 * i),
  );
  const row = (id) => vertexAt + 1 + id * 8;
  const position = (id) => lines[row(id)].trim().split(/\s+/).map(Number);
  const length = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  const name = (id) => materials[Number(faces[id][1])].name;
  const permitted = [13155, 13165, 13276, 13282, 13294];
  const groundMaterial = 'gsstock718d1395m31x';
  assert.ok(permitted.every((face) => name(face) === groundMaterial));
  const replacements = new Map();
  for (const face of permitted) {
    const corners = faces[face][2].trim().split(/\s+/).map(Number);
    const walk = corners.map(position);
    const pairs = [
      [0, 1],
      [0, 2],
      [1, 2],
    ].sort(
      ([a, b], [c, d]) => length(walk[a], walk[b]) - length(walk[c], walk[d]),
    );
    const [a, b] = pairs[0]
      .map((n) => corners[n])
      .sort(
        (x, y) =>
          Math.abs(position(x)[2] + 1570.437336) -
          Math.abs(position(y)[2] + 1570.437336),
      );
    assert.ok(length(position(a), position(b)) <= 1.25);
    replacements.set(position(b).join(','), lines[row(a)]);
  }
  assert.equal(replacements.size, permitted.length);
  const original = lines.slice();
  const protectedVertices = new Set(
    faces.flatMap((face) => {
      const mat = materials[Number(face[1])];
      return mat.name !== groundMaterial
        ? face[2].trim().split(/\s+/).map(Number)
        : [];
    }),
  );
  const preserved = [];
  const removed = [];
  for (const [index, face] of faces.entries()) {
    const ids = face[2].trim().split(/\s+/).map(Number),
      mat = materials[Number(face[1])];
    if (mat.name === groundMaterial) {
      const originalPts = ids.map((id) =>
        original[row(id)].trim().split(/\s+/).map(Number),
      );
      const next = originalPts.map(
        (p) => replacements.get(p.join(',')) ?? p.join('\t'),
      );
      if (
        new Set(next.map((p) => p.trim().split(/\s+/).map(Number).join(',')))
          .size < 3
      ) {
        removed.push(index);
        continue;
      }
      for (const [i, id] of ids.entries()) {
        if (!replacements.has(originalPts[i].join(','))) continue;
        assert.ok(!protectedVertices.has(id), 'Ground weld touched another source material');
        lines[row(id)] = next[i];
      }
      const normal = (ps) => {
        const [a, b, c] = ps,
          u = b.map((n, i) => n - a[i]),
          v = c.map((n, i) => n - a[i]);
        return [
          u[1] * v[2] - u[2] * v[1],
          u[2] * v[0] - u[0] * v[2],
          u[0] * v[1] - u[1] * v[0],
        ];
      };
      const before = normal(originalPts),
        after = normal(ids.map(position));
      if (ids.some((id, i) => length(originalPts[i], position(id)) > 0))
        assert.ok(
          before.reduce((dot, n, k) => dot + n * after[k], 0) > 0,
          'Render face orientation changed: ' + index,
        );
    }
    preserved.push(...face);
  }
  assert.deepEqual(
    removed,
    permitted,
    'Ground weld must retire exactly the rejected render faces',
  );
  return [
    ...lines.slice(0, faceCountAt),
    String(preserved.length / 3),
    ...preserved,
    '',
  ];
}

export async function stageBoardingMaterials(recipe, shapes, tags, directory, prepareLighting = false, staging = {}) {
  const { connector = stockConnector, destination = parent, liningFallback = missingPublishedShader, origin, shaderInputs, repairIceGround } = staging;
  const readChecked = async name => {
    const bytes = await fs.readFile(recipe.filePrefix + name);
    assert.equal(digest(bytes), recipe.sources[name], name);
    return bytes.toString('utf8');
  };
  const query = async (tag, field) => (await exec(tool('edit'), ['-t', tags, '-G', field, tag],
    {cwd:directory, windowsHide:true, maxBuffer:4*1024**2})).stdout.trim();
  const lining = async field => {
    const paths = new Set((await query(connector, field)).split(/\r?\n/).map(safeTag));
    assert.equal(paths.size, 1, 'Ambiguous connector lining for ' + field + ' on ' + connector);
    return paths.values().next().value;
  };
  const originalShaders = {
    collision: await lining('collision_materials[*].shader'),
    render: await lining('lightmaps[*].materials[*].shader'),
  };
  const aliases = new Map();
  const staged = new Map();
  for (const shape of shapes) {
    const materials = JSON.parse(await readChecked(shape + '-materials.json'));
    let lines = (await readChecked(shape + '.jms')).split(/\r?\n/);
    if (repairIceGround && shape === 'entrance')
      lines = repairIceFieldsGroundLightmap(lines, materials, recipe.sources['entrance.jms']);
    assert.equal(Number(lines[8]), materials.length, 'Native JMS material table changed');
    for (const [index, material] of materials.entries()) {
      if (!material.shaderPath) continue;
      const shaderClass = classes[material.shaderClass];
      assert.ok(shaderClass, 'Unknown native shader class: ' + material.shaderClass);
      const authored = safeTag(material.shaderPath + '.' + shaderClass);
      const shader = authored === liningFallback
        ? originalShaders[material.collisionOnly ? 'collision' : 'render'] : authored;
      assert.ok(/^[a-z0-9_]+$/.test(material.name));
      // Tool resolves the shader basename globally. The two entrances
      // reuse slot numbers but can reference different original shaders.
      const aliasName = shape === 'connector' ? material.name : 'gs' + shape[0] + '_' + material.name;
      const line = 9 + index * 2;
      assert.ok(lines[line].startsWith(material.name));
      lines[line] = aliasName + lines[line].slice(material.name.length);
      const alias = path.join(tags, destination, 'shaders', aliasName + '.' + shaderClass);
      if (aliases.has(alias)) {
        assert.equal(aliases.get(alias), shader, 'Conflicting source shader for ' + material.name);
      } else {
        await fs.mkdir(path.dirname(alias), {recursive:true});
        await fs.copyFile(path.join(tags, shader), alias, constants.COPYFILE_EXCL);
        aliases.set(alias, shader);
        shaderInputs?.push({ tag: path.relative(tags, alias).replaceAll('\\', '/'), original: shader });
      }
    }
    const localOrigin = origin ?? (prepareLighting && shape === 'donor-entrance' ? boardingShipOrigin : null);
    if (localOrigin) centerStructure(lines, materials.length, localOrigin);
    const repaired = prepareLighting && shape === 'entrance' ? repairGroundLightmap(lines,materials,recipe.sources['entrance.jms']) : lines;
    staged.set(shape, repaired.join('\n'));
  }
  return staged;
}

async function compileBoardingShapes() {
  const [cache, manifest, haloTool] = process.argv.slice(2, 5).map(file => path.resolve(file));
  assert.ok(haloTool, 'Pass the compact multiplayer map, reviewed connector-scenario.json, and H1A Tool.');
  const recipe = await readBoardingRecipe(manifest, digest(await fs.readFile(cache)));
  const requested = process.argv.slice(5);
  assert.ok(requested.every(shape => allShapes.includes(shape)));
  const shapes = requested.length ? [...new Set(requested)] : allShapes;
  await withDevelopmentWorkspace('megaworld-boarding-native', async context => {
    const {directory} = context;
    const tags = path.join(directory, 'tags');
    await fs.mkdir(tags);
    await runDevelopmentCommand(tool('extract'), ['-t', tags, cache], context,
      {stdio:['ignore', 'ignore', 'inherit']});
    const staged = await stageBoardingMaterials(recipe, shapes, tags, directory);
    const failed = [];
    for (const [shape, jms] of staged) {
      const source = path.join(directory, 'data', parent, 'models', shape + '.jms');
      await fs.mkdir(path.dirname(source), {recursive:true});
      await fs.writeFile(source, jms, {flag:'wx'});
      try {
        await runDevelopmentCommand(haloTool, ['structure', parent.replaceAll('/', '\\'), shape, 'true'], context,
          {cwd:directory});
        const tag = parent + '/' + shape + extension;
        const result = await exec(tool('edit'), ['-t', tags, '-G', 'world_bounds_z', tag],
          {cwd:directory, windowsHide:true});
        const bounds = result.stdout.trim().split(',').map(Number);
        assert.equal(bounds.length, 2);
        assert.ok(bounds.every(Number.isFinite) && bounds[1] > bounds[0], 'Invalid native bounds: ' + tag);
        const output = recipe.filePrefix + shape + extension;
        await fs.copyFile(path.join(tags, tag), output, constants.COPYFILE_EXCL);
        console.log(JSON.stringify({shape, bounds, sha256:digest(await fs.readFile(output))}));
      } catch (error) {
        const witnessFile = source.replace(/\.jms$/, '_errors.wrl');
        const witness = await fs.stat(witnessFile).catch(() => null);
        if (!witness?.isFile() || witness.size > 256*1024) throw error;
        const report = await fs.readFile(witnessFile, 'utf8');
        console.error(JSON.stringify({shape, compilerWitness:report}));
        failed.push(shape);
      }
    }
    assert.equal(failed.length, 0, 'Native geometry rejected: ' + failed.join(', '));
  }, {reservationBytes:4*1024**3});
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await compileBoardingShapes();

// The loose-tag extractor does not retain the compiled MCC scenario object mask.
function compiledTagTable(buffer) {
  assert.equal(buffer.readUInt32LE(4), 13);
  const base = buffer.readUInt32LE(16), end = base + buffer.readUInt32LE(20);
  assert.ok(end <= buffer.length && buffer.readUInt32LE(base + 36) === 0x74616773);
  const address = buffer.readUInt32LE(base) - 40;
  const pointer = (at, size) => {
    const offset = base + buffer.readUInt32LE(at) - address;
    assert.ok(offset >= base && offset + size <= end, 'Invalid compiled tag pointer');
    return offset;
  };
  const count = buffer.readUInt32LE(base + 12);
  const table = pointer(base, 32 * count);
  const readRows = (parent, offset, stride) => {
    const count = buffer.readUInt32LE(parent + offset);
    assert.ok(count <= 8192);
    const start = count ? pointer(parent + offset + 4, count * stride) : 0;
    return Array.from({length: count}, (_, index) => buffer.subarray(start + index * stride, start + (index + 1) * stride));
  };
  return {base, end, pointer, count, table, readRows};
}

export function compiledScenario(buffer) {
  const {base, count, table, pointer, readRows} = compiledTagTable(buffer);
  const datum = buffer.readUInt32LE(base + 4);
  assert.ok((datum & 0xffff) < count);
  const row = table + 32 * (datum & 0xffff);
  assert.equal(buffer.readUInt32LE(row + 12), datum);
  assert.equal(buffer.toString('ascii', row, row + 4), 'rncs');
  const tag = pointer(row + 20, 0x5b0);
  return (offset, stride, parent = tag) => readRows(parent, offset, stride);
}

/** Grade the reviewed Ice Fields mouth while retaining both native partitions. */
export function gradeTimberlineIceFieldsMouth(buffer, allowed) {
  const read = compiledScenario(buffer);
  const slot = read(0x5a4, 32)[10];
  const begin = slot.readUInt32LE(0), size = slot.readUInt32LE(4), address = slot.readUInt32LE(8);
  const pool = buffer.readUInt32LE(begin + 8), poolSize = buffer.readUInt32LE(begin + 4);
  assert.ok(pool >= 2048 && pool + poolSize <= begin && begin + size <= buffer.length);

  const pointer = (value, length) => {
    const at = begin + value - address;
    assert.ok(at >= begin && at + length <= begin + size);
    return at;
  };
  const rows = (at, stride) => {
    const count = buffer.readUInt32LE(at);
    if (!count) return [];
    assert.ok(count <= 8192);
    const base = pointer(buffer.readUInt32LE(at + 4), count * stride);
    return Array.from({length:count}, (_, i) => base + stride * i);
  };
  const root = pointer(buffer.readUInt32LE(begin), 648);
  const [tree] = rows(root + 0xb0, 96);
  const vertices = rows(tree + 84, 16), planes = rows(tree + 12, 16);
  assert.equal(vertices.length, 16);
  assert.equal(planes.length, 10);
  assert.equal(rows(root + 0x154, 64).length, 0);
  assert.ok(rows(root + 0x24c, 64).every(detail => rows(detail, 32).length === 0));

  const volume = read(0x360, 96).find(row => row.toString('ascii', 4, 36).split('\0')[0] === 'bsp11,10');
  assert.ok(volume);
  const relative = row => row.byteOffset - buffer.byteOffset;
  const xyz = at => [0, 4, 8].map(i => buffer.readFloatLE(at + i));
  const dot = (a, b) => a.reduce((total, value, i) => total + value*b[i], 0);
  const corner = xyz(relative(volume) + 72), forward = xyz(relative(volume) + 48);
  const station = point => dot([point[0] - corner[0], point[1] - corner[1], 0], forward);
  const midpoint = (a, b) => (station(xyz(vertices[a])) + station(xyz(vertices[b]))) / 2;
  const nearJoin = midpoint(3, 7), farJoin = midpoint(4, 5);
  const shortGrade = 0.017, mouthOffset = -0.0406, shift = -0.22;
  const atJoin = shortGrade * nearJoin + mouthOffset;
  const rampCorrection = atJoin / (nearJoin - farJoin);
  const delta = s => s <= farJoin + 0.00015 ? 0
    : s < nearJoin ? rampCorrection * (s - farJoin) : shortGrade * s + mouthOffset;
  const put = (at, value) => {
    assert.ok(Number.isFinite(value));
    buffer.writeFloatLE(value, at);
    for (let byte = 0; byte < 4; byte++) allowed.add(at + byte);
  };

  for (const vertex of vertices) {
    const point = xyz(vertex);
    put(vertex + 8, point[2] + delta(station(point)));
  }
  for (const index of [0, 1, 4, 5]) {
    const plane = planes[index], [x, y, z] = xyz(plane);
    const ramp = index < 2;
    const k = ramp ? rampCorrection : shortGrade;
    const normal = [x - k * forward[0] * z, y - k * forward[1] * z, z];
    const distance = buffer.readFloatLE(plane + 12)
      + ((ramp ? 0 : mouthOffset) - k * (dot(corner, forward) + (ramp ? farJoin : 0))) * z;
    const length = Math.hypot(...normal);
    [...normal, distance].forEach((value, i) => put(plane + i*4, value/length));
  }

  // These four native 2D cuts split along unchanged horizontal coordinates.
  const cuts = rows(tree + 48, 20);
  assert.deepEqual(cuts.map(at => xyz(at).slice(0, 2)), [[0,-1],[-1,0],[0,1],[1,0]]);

  let renderVertices = 0;
  for (const page of rows(root + 0x104, 32)) for (const material of rows(page + 20, 256)) {
    const start = buffer.readUInt32LE(material + 184), count = buffer.readUInt32LE(material + 180);
    assert.equal(buffer.readUInt16LE(material + 176), 0);
    assert.ok(start + count * 76 <= poolSize);
    for (let i = 0; i < count; i++) {
      const vertex = pool + start + i*56, point = xyz(vertex), s = station(point);
      if (s <= farJoin + 0.00015) continue;
      put(vertex + 8, point[2] + delta(s));
      const normal = xyz(vertex + 12);
      const flatMouth = Math.abs(s - nearJoin) <= 0.00015
        && Math.abs(normal[2]) > 0.9 && Math.hypot(normal[0], normal[1]) < 1e-5;
      const k = s > nearJoin + 0.00015 || flatMouth ? shortGrade : rampCorrection;
      for (const field of [12, 24, 36]) {
        const value = xyz(vertex + field);
        const vector = field === 12
          ? [value[0] - k*forward[0]*value[2], value[1] - k*forward[1]*value[2], value[2]]
          : [value[0], value[1], value[2] + k*dot(value, forward)];
        const length = Math.hypot(...vector);
        if (length > 0.01) vector.forEach((n, axis) => put(vertex + field + axis*4, n/length));
      }
      renderVertices++;
    }
  }

  const expandBounds = at => {
    const from = station([buffer.readFloatLE(at), buffer.readFloatLE(at + 8)]);
    const to = station([buffer.readFloatLE(at + 4), buffer.readFloatLE(at + 12)]);
    const changes = [0, delta(from), delta(to)];
    if (from < nearJoin && to > nearJoin) changes.push(atJoin);
    put(at + 16, buffer.readFloatLE(at + 16) + Math.min(...changes));
    put(at + 20, buffer.readFloatLE(at + 20) + Math.max(...changes));
  };
  expandBounds(root + 0xc8);
  for (const cluster of rows(root + 0x134, 104))
    for (const part of rows(cluster + 52, 36)) expandBounds(part);
  for (let i = 0; i < 2; i++) put(relative(volume) + 72 + i*4, corner[i] + shift*forward[i]);
  return {slot:10, shortGrade, mouthOffset, rampCorrection, renderVertices, returnSwitch:'bsp11,10', shift};
}

// Invader's ModelAnimations layout at 696830ff. Resolve the same stock
// chair idle as the loose-tag Timberline authoring recipe without rebuilding
// unrelated tags, compiled scripts, BSPs or maps.
export function repairTimberlinePilotIdle(bytes) {
  const {count, table, pointer, end, readRows} = compiledTagTable(bytes);
  const str = (buffer, at = 0, size = 32) => buffer.toString('ascii', at, at + size).split('\0', 1)[0];
  const matches = [];
  for (let index = 0; index < count; index++) {
    const row = table + 32 * index;
    if (str(bytes, row, 4) !== 'rtna') continue;
    const name = pointer(row + 16, 1);
    const length = bytes.indexOf(0, name) - name;
    assert.ok(length >= 0 && length < 256 && name + length < end);
    if (str(bytes, name, length) === 'characters\\marine\\marine')
      matches.push(pointer(row + 20, 128));
  }
  assert.equal(matches.length, 1, 'Expected the exact Marine animation graph');
  const graph = matches[0];
  const offset = row => row.byteOffset - bytes.byteOffset;
  const units = readRows(graph, 12, 100);
  const slot = name => {
    const seats = units.filter(row => str(row) === name);
    assert.equal(seats.length, 1, name);
    const weapon = readRows(offset(seats[0]), 88, 188)[0];
    assert.ok(weapon && str(weapon) === 'unarmed', name);
    const idle = readRows(offset(weapon), 152, 2)[0];
    assert.ok(idle, name);
    return idle;
  };
  const chair = slot('pchair-driver').readUInt16LE(0);
  const driver = slot('P-driver');
  const pose = readRows(graph, 116, 180)[chair];
  assert.ok(pose && /^pchair-driver unarmed idle/.test(str(pose)) && pose.readUInt16LE(34) > 0);
  assert.equal(driver.readUInt16LE(0), 65535);
  driver.writeUInt16LE(chair, 0);
  return {offset: offset(driver), animation:chair, name:str(pose)};
}

// The standard scenario +0x438 command lists use 96-byte entries. Their
// commands reflexive is at +48, and the loop target is Command +22.
export function repairPassengerHoldLoops(bytes) {
  const read = compiledScenario(bytes);
  const lists = read(0x438,96);
  return ['pt_pelican_hold','pt_spirit_hold'].map(name => {
    const listIndex = lists.findIndex(list => list.toString('ascii',0,32).split('\0',1)[0] === name);
    assert.ok(listIndex >= 0, name);
    const list = lists[listIndex];
    const rows = read(48,32,list.byteOffset - bytes.byteOffset);
    assert.equal(rows.length,2,name);
    assert.equal(rows[0].readUInt16LE(0),0,name + " pause");
    assert.equal(rows[1].readUInt16LE(0),20,name + " loop");
    assert.equal(rows[1].readUInt16LE(22),65535,name + " original loop target");
    rows[1].writeUInt16LE(0,22);
    return {name,listIndex,commandIndex:1,loopTarget:0,offset:rows[1].byteOffset - bytes.byteOffset + 22};
  });
}
