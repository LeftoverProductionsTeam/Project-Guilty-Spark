import { setTimeout as delay } from 'node:timers/promises';

// Forerunner follow: each newline replaces the active sequence. One token
// lasts one second. Use short renewable holds so stalled telemetry cuts power.
export async function driveWorkshopRoute({ append, log, alive }) {
  const deadline = performance.now() + 72000;
  const send = (...keys) => append(keys.join(' ') + '\n');
  const crossings = [];
  let drive, parkTick, exitTick;
  const items = new Map();
  let offset = 0, phase = 'approach', samples = 0, body, vehicle, tag;
  let unit, seat, boarding, first, last, turn, startTick, coastTick;
  const failure = reason => new Error('Workshop drive ' + reason + ' ' +
    JSON.stringify({ phase, body, vehicle, tag, first, turn, last, boarding, drive }));
  try {
    while (alive() && performance.now() < deadline) {
      const text = log();
      const end = text.lastIndexOf('\n') + 1;
      const lines = text.slice(offset, end).split(/\r?\n/);
      offset = end;
      for (const line of lines) {
        const row = line.split('network test: ')[1];
        if (!row) continue;
        const fields = row.split(' ');
        const tick = Number(fields[1]);
        if (fields[0] === 'item') {
          const path = fields[8]?.replaceAll('\\', '/').toLowerCase();
          if (/^vehicles\/warthog\/(?:mp_)?warthog$/.test(path)) items.set(Number(fields[2]), path);
        }
        if (fields[2] === '0') {
          if (fields[0] === 'body') unit = { tick, id: fields[3] };
          if (fields[0] === 'seated') seat = { tick, id: fields[3], index: Number(fields[5]) };
          if (fields[0] === 'boarding') boarding = row.slice(0, 185);
        }
        if (fields[0] !== 'tick') continue;
        startTick ??= tick;
        if (tick - startTick > 2050) throw failure('tick budget reached');
        const player = row.match(/player 0: \(([-\d.]+) ([-\d.]+) ([-\d.]+)\) h([\d.]+)\/[\d.]+( riding)?/);
        if (!player || !(Number(player[4]) > 0) || unit?.tick !== tick) {
          if (body) throw failure('lost player or body telemetry');
          continue;
        }
        const position = player.slice(1, 4).map(Number);
        const [x, y, z] = position;
        if (phase === 'approach') {
          if (player[5]) throw failure('started seated');
          body = unit.id;
          console.log('Workshop player start', JSON.stringify({ tick, body, position, boarding }));
          await send('hold:D', 'hold:E', 'hold:E');
          phase = 'boarding';
          continue;
        }
        if (unit.id !== body) throw failure('changed player body');
        if (phase === 'boarding' && !player[5]) {
          if (tick - startTick > 210) throw failure('could not board at ' + position);
          if (tick - startTick === 120 && y > 1) await send('hold:D', 'hold:E');
          continue;
        }
        if (phase === 'exit' && !player[5]) {
          if (tick <= exitTick || x >= 8) throw failure('exit outside first room');
          phase = 'walk';
          first = turn = last = undefined;
          samples = 0;
          crossings.length = 0;
        }
        const walking = drive && phase !== 'park' && phase !== 'exit';
        if (walking) {
          if (player[5] || seat?.tick === tick) throw failure('unexpectedly seated while walking');
        } else {
          if (!player[5] || seat?.tick !== tick || seat.index !== 0) throw failure('lost driver seat');
          vehicle ??= seat.id;
          if (seat.id !== vehicle) throw failure('changed vehicle');
          tag ??= items.get(parseInt(vehicle, 16) & 0xffff);
        }
        if (phase === 'park') {
          if (tick - parkTick >= 60) {
            phase = 'exit';
            exitTick = tick;
            await send('hold:E');
          }
          continue;
        }
        if (phase === 'exit') {
          if (tick - exitTick > 150) throw failure('could not leave the driver seat');
          continue;
        }
        if (!position.every(Number.isFinite) || Math.abs(y) >= 2 || z < -0.01 || z > 2)
          throw failure('left the lane at ' + position);
        const current = { tick, position };
        if (!first) {
          if (x >= 8 || (!walking && Math.abs(x - 5) > 1)) throw failure('unexpected starting point ' + position);
          first = turn = current;
          phase = 'out';
        } else {
          if (tick <= last.tick || tick - last.tick > 45) throw failure('discontinuous samples');
          if (x > turn.position[0]) turn = current;
          const portal = [8, 20, 20, 8][crossings.length];
          const sign = crossings.length < 2 ? 1 : -1;
          const previous = last.position[0];
          if ((previous - portal) * sign <= 0 && (x - portal) * sign > 0) {
            if ((x - previous) * sign > 10) throw failure('implausible crossing');
            crossings.push({ x: portal, direction: sign > 0 ? 'out' : 'back', before: last,
              after: current, nearest: Math.abs(previous - portal) < Math.abs(x - portal) ? last : current });
          }
        }
        samples++;
        last = current;
        if (phase === 'out' && x >= 21) {
          phase = 'coast';
          coastTick = tick;
          await send('wait');
          continue;
        }
        if (phase === 'coast' && tick > coastTick) phase = 'back';
        if (phase === 'back' && x <= 7) {
          if (crossings.length !== 4 || !tag) throw failure('missing crossing or Warthog identity');
          if (walking) return { ...drive, onFoot: { body, first, turn, last, crossings, samples } };
          drive = { body, vehicle, seat: 0, tag, first, turn, last, crossings: [...crossings], samples };
          console.log('Driver return verified', JSON.stringify(drive));
          phase = 'park';
          parkTick = tick;
          await send('wait');
          continue;
        }
        const key = phase === 'back' ? 'hold:S' : 'hold:W';
        await send(key, key);
      }
      await delay(50);
    }
    throw failure(alive() ? 'timed out' : 'session ended');
  } finally {
    if (alive()) await send('wait');
  }
}
