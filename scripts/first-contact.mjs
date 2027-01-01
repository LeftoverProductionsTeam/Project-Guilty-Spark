// Opt-in, disposable CE mission acceptance. Run from the repository root with
// node --experimental-strip-types scripts/test-workspace-lifecycle-native.mjs --first-contact
// Only the installed local runtime, owned maps and native tools are used.
import { registerHooks } from 'node:module';
import { expect as assertion } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  withDevelopmentWorkspace,
  runDevelopmentCommand,
  windowsResources,
  intensivePressure,
  capturePlan,
} from './native-qa-storage.mjs';

export async function verifyFirstContact(stageCopiedCampaign, mode = '--first-contact') {
  const firingTest = mode === '--firing-groups';
  const mixTest = mode === '--scene-mix';
  const actorTest = mode === '--scene-actor' || mixTest;
  const fullPair = mode === '--first-contact-pair';
  const paired = fullPair || mode === '--scene-pair';
  const scenes = mode === '--scene-pair' || actorTest || mode === '--campaign-scenes';
  const hooks = registerHooks({
    resolve(s, c, next) {
      try {
        return next(s, c);
      } catch (e) {
        if (!c.parentURL?.endsWith('.ts') || !s.startsWith('.') || e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
        return next(s + '.ts', c);
      }
    },
  });
  try {
    const { attachNativeCampaignMission } = await import('../src/haloScript.ts');
    const { emptyCreatorStudio } = await import('../src/creatorStudio.ts');
    const { drawWorkshopShape, joinWorkshopFaces, connectWorkshopRooms } =
      await import('../src/bspWorkshop.ts');
    const workshop = { schemaVersion: 1, brushes: [], portals: [] };
    const first = drawWorkshopShape(workshop, 'room', [-8, -6, 0], [8, 6, 5], 'surface', 'hangar');
    workshop.brushes.push(first);
    const last = drawWorkshopShape(workshop, 'room', [20, -6, 0], [36, 6, 5], 'surface', 'relay');
    workshop.brushes.push(last);
    const passage = joinWorkshopFaces(first, 'face-3', last, 'face-5', 'corridor', 'Airlock', 0.125, {
      width: 1.35,
      height: 1.05,
    });

    const engine = path.resolve('D:/Project Forerunner/Latest');
    const donor = path.join(engine, 'maps_ce/be_native.map'),
      kit = path.resolve('D:/Games/SteamLibrary/steamapps/common/HCEEK'),
      inv = path.resolve('tools/invader');
    const doorMap = path.join(engine, 'maps/a10.map');
    await withDevelopmentWorkspace('workspace-lifecycle', async (c) => {
      const hash = async (file) => {
        const sha = (await import('node:crypto')).createHash('sha256');
        for await (const part of (await fs.open(file, 'r')).createReadStream()) sha.update(part);
        return sha.digest('hex');
      };
      assertion(await hash(donor)).toBe('bce7a0a352338c9e34b94cfae0cf84bcd950b4d5052dff33887369f8a41f4d90');
      assertion(await hash(doorMap)).toBe('f7461e5b6eaf0314c4f03a1c6e43752b06ae3e4782b70b240a8c15e5f634b3ce');
      const run = (cmd, args) => runDevelopmentCommand(cmd, args, c),
        root = c.directory,
        tags = path.join(root, 'tags'),
        draft = path.join(root, 'draft'),
        result = path.join(root, 'check');
      const cargo = path.resolve('.toolchain/cargo'),
        bin = path.join(cargo, 'bin');
      Object.assign(c.env, {
        CARGO_HOME: cargo,
        RUSTUP_HOME: path.resolve('.toolchain/rustup'),
        PATH: bin + ';' + c.env.PATH,
        CARGO_PROFILE_DEV_DEBUG: '0',
        CARGO_INCREMENTAL: '0',
      });
      await run(path.join(bin, 'cargo.exe'), [
        'build',
        '--locked',
        '--offline',
        '-p',
        'spark-core',
        '--example',
        'qa_bsp_workshop',
      ]);
      const exe = path.join(c.env.CARGO_TARGET_DIR, 'debug/examples/qa_bsp_workshop.exe');
      await fs.mkdir(tags);
      await run(path.join(inv, 'invader-extract.exe'), ['-n', '-m', path.dirname(donor), '-t', tags, donor]);
      const testMap = path.join(root, 'mix.map');
      const backingPath = 'sound/dialog/marines/bisenti/conditional/combat2/groupcomm/alertfriendre';
      if (mixTest) {
        // Only override a sound in the disposable donor, never in the owned map or its base tags.
        const data = path.join(root, 'audio-input'),
          overlay = path.join(root, 'audio-tags');
        const folder = path.join(data, backingPath);
        await fs.mkdir(folder, { recursive: true });
        await fs.mkdir(overlay);
        const rate = 22050,
          count = rate * 8,
          wave = Buffer.alloc(44 + count * 2);
        wave.write('RIFF');
        wave.writeUInt32LE(wave.length - 8, 4);
        wave.write('WAVEfmt ', 8);
        wave.writeUInt32LE(16, 16);
        wave.writeUInt16LE(1, 20);
        wave.writeUInt16LE(1, 22);
        wave.writeUInt32LE(rate, 24);
        wave.writeUInt32LE(rate * 2, 28);
        wave.writeUInt16LE(2, 32);
        wave.writeUInt16LE(16, 34);
        wave.write('data', 36);
        wave.writeUInt32LE(count * 2, 40);
        for (let i = 0; i < count; i++)
          wave.writeInt16LE(Math.round(12000 * Math.sin((2 * Math.PI * 997 * i) / rate)), 44 + i * 2);
        await fs.writeFile(path.join(folder, 'probe.wav'), wave, { flag: 'wx' });
        await run(path.join(inv, 'invader-sound.exe'), [
          '-j',
          '1',
          '-d',
          data,
          '-t',
          overlay,
          '-c',
          'music',
          '-F',
          'ogg_vorbis',
          backingPath,
        ]);
        await run(path.join(inv, 'invader-build.exe'), [
          '-q',
          '-g',
          'gbx-custom',
          '-t',
          overlay,
          '-t',
          tags,
          '-o',
          testMap,
          'be_native',
        ]);
      }
      await run(exe, [
        kit,
        tags,
        inv,
        draft,
        '--ce',
        '--campaign-draft',
        '--include-machine',
        doorMap,
        'levels/a10/devices/doors/door small/door small',
        '--include-sound',
        donor,
        'sound/dialog/marines/bisenti/conditional/combat2/groupcomm/alertfriend',
        ...(mixTest ? ['--include-backing', testMap, backingPath] : []),
      ]);
      const p = JSON.parse(await fs.readFile(path.join(draft, 'campaign.gsproject'), 'utf8')),
        doc = p.quickForge;
      const doorBinding = p.nativeAssetImports.find((item) => item.tagClass === 'mach'),
        doorPath = doorBinding.nativePath;
      console.log('Trace machine donor', doorBinding.sourceSha256, doorPath);
      doc.placements.push({
        id: 'gate',
        name: 'Gate',
        tagClass: 'mach',
        tagPath: doorPath,
        sourceProjectId: doorBinding.sourceProjectId,
        sourceSha256: doorBinding.sourceSha256,
        tagId: doorBinding.tagId,
        position: [14, 0, 0.01],
        rotation: [0, 0, 0],
        team: 0,
        respawnSeconds: 0,
        visible: true,
        locked: false,
      });
      Object.assign(doc, connectWorkshopRooms({ ...doc, workshop, geometry: [] }, passage, true));
      const { lineUpCampaignStarts } = await import('../src/forge.ts');
      doc.spawns = doc.spawns.slice(0, 1);
      let previous = last;
      for (const x of [56, 84, 112, 140, 168]) {
        const room = drawWorkshopShape(
          doc.workshop,
          'room',
          [x - 8, x === 168 ? -10 : -6, 0],
          [x === 168 ? x + 14 : x + 8, x === 168 ? 10 : 6, x === 112 ? 9 : 5],
          'surface',
          'room' + x,
        );
        room.name = {
          56: 'Communications',
          84: 'Service deck',
          112: 'Reactor',
          140: 'Discharge chamber',
          168: 'Evacuation',
        }[x];
        doc.workshop.brushes.push(room);
        const link = joinWorkshopFaces(previous, 'face-3', room, 'face-5', 'link' + x, 'Access ' + x, 0.125, {
          width: 3,
          height: 2,
        });
        Object.assign(doc, connectWorkshopRooms(doc, link, true));
        previous = room;
      }
      const old = doc.spawns[0];
      doc.spawns = lineUpCampaignStarts(doc, first, 1, 0, 2, true);
      assertion(doc.spawns[0].id).toBe(old.id);
      if (paired) {
        // Local slot order is negotiated. Both players approach in single file.
        doc.spawns = lineUpCampaignStarts(doc, first, 2, 90, 2).map((start) => ({ ...start, facing: 0 }));
      }
      p.studio = {
        ...emptyCreatorStudio(),
        missions: [
          {
            id: 'wait',
            title: 'Airlock',
            objective: 'Wait for release',
            trigger: 'timer',
            timerSeconds: 17,
            doorAction: { name: 'exit_gate', open: true, wait: true },
            encounterName: '',
          },
        ],
      };

      const startFile = path.join(root, 'starts.txt'),
        fd = await fs.open(startFile, 'wx');
      try {
        await runDevelopmentCommand(
          path.join(inv, 'invader-edit.exe'),
          ['-t', tags, '-G', 'player_starting_locations[*].position', 'be_native.scenario'],
          c,
          { stdio: ['ignore', fd.fd, 'inherit'] },
        );
      } finally {
        await fd.close();
      }
      const starts = (await fs.readFile(startFile, 'utf8'))
        .trim()
        .split(/\r?\n/)
        .map((l) => l.split(',').map(Number));

      const { renameCampaignArea, reviewNativeCampaignMission } = await import('../src/haloScript.ts');
      doc.logic ??= { schemaVersion: 1, triggers: [], devices: [], rules: [] };
      doc.logic.devices.push({
        placementId: 'gate',
        nativeName: 'exit_gate',
        initialPosition: 0,
        powered: true,
      });
      doc.logic.triggers.push({
        id: 'landing',
        name: 'Landing',
        nativeName: 'old_zone',
        position: [23, 0, 1],
        rotation: [0, 0, 0],
        dimensions: [5, 5, 3],
        visible: true,
        locked: false,
      });
      p.studio.missions.splice(2, 0, {
        id: 'reach',
        title: 'Secure landing area',
        objective: 'Reach the landing zone',
        trigger: 'triggerVolume',
        triggerRef: 'old_zone',
        checkpoint: true,
        waitForCheckpoint: true,
        encounterName: '',
      });
      p.studio.shots = [
        {
          id: 'landing_cam',
          name: 'Landing',
          durationMs: 2000,
          cameraPosition: [163, -4, 2],
          lookAt: [169, 0, 1],
          fov: 60,
          subtitle: '',
        },
        {
          id: 'closing_cam',
          name: 'Departure',
          durationMs: 2200,
          cameraPosition: [170, -4, 3],
          lookAt: [169, 0, 1],
          fov: 70,
          subtitle: '',
          easing: 'cut',
        },
      ];
      p.studio.missions.push({
        id: 'ending',
        title: 'Area secured',
        objective: 'Hold for pickup',
        trigger: 'timer',
        timerSeconds: 2,
        encounterName: '',
        completeMission: true,
        nextLevel: 'be_native',
        cinematicCue: { phase: 'complete', firstShotId: 'landing_cam', lastShotId: 'closing_cam' },
      });
      const binding = p.nativeAssetImports.find((item) => item.tagClass === 'snd!');
      console.log('Trace binding', binding.nativePath, binding.receiptSha256);
      p.studio.missions.at(-1).soundCue = {
        importId: binding.id,
        soundPath: binding.nativePath.replaceAll('\\', '/'),
        phase: 'scene',
        ...(actorTest ? { stopWithScene: true } : {}),
        gain: 0.65,
        delayMs: 500,
        caption: 'Stay together.',
      };
      doc.name = 'First Contact';
      doc.startingProfile = {
        ...(await import('../src/firefight.ts')).defaultNativePlayerProfile(),
        ...doc.startingProfile,
        primaryReserved: 120,
        secondaryWeapon: 'weapons/assault rifle/assault rifle',
        secondaryLoaded: 60,
        secondaryReserved: 600,
      };
      doc.campaignEncounters = [
        {
          name: 'relay_guard',
          actorPath: 'characters/grunt/grunt minor plasma pistol',
          position: [175, 0, 0.1],
          startActive: true,
          team: 'covenant',
          count: 1,
          spacing: 1,
        },
      ];
      const { addCampaignClearObjective } = await import('../src/haloScript.ts');
      let arrival = await renameCampaignArea(
        await attachNativeCampaignMission(p, 'startup', false),
        'landing',
        'landing_zone',
      );
      const { workshopArrivalArea } = await import('../src/forge.ts');
      const { addCampaignArrival } = await import('../src/haloScript.ts');
      for (const x of [56, 84, 112, 140, 168]) {
        const { document, id } = workshopArrivalArea(
          arrival.quickForge,
          arrival.quickForge.workshop.brushes.find((b) => b.id === 'room' + x),
        );
        arrival = await addCampaignArrival(
          { ...arrival, quickForge: document },
          id,
          false,
          'startup',
          undefined,
          {
            showObjective: true,
          },
        );
      }

      let prepared = (await addCampaignClearObjective(arrival, 'relay_guard', 'clear')).project;
      for (const [name, x, y, count] of [
        ['west_flank', 173, -3, 1],
        ['east_flank', 177, 3, 2],
        ['boarding_party', 170, 7, 2],
        ['breach', 174, -7, 2],
        ['rearguard', 164, -5, 1],
      ]) {
        prepared.quickForge.campaignEncounters.push({
          ...doc.campaignEncounters[0],
          name,
          position: [x, y, 0.1],
          count,
        });
        prepared = (await addCampaignClearObjective(prepared, name, name)).project;
      }

      const { addCampaignReinforcements } = await import('../src/haloScript.ts');
      const phases = [
        ['west_flank', 'rearguard', 'breach', 'clear', 'east_flank'],
        ['boarding_party', 'west_flank', 'east_flank', 'breach', 'rearguard', 'clear'],
        ['breach', 'boarding_party', 'rearguard', 'west_flank', 'east_flank', 'clear'],
        ['rearguard', 'clear', 'east_flank', 'breach', 'west_flank', 'boarding_party'],
        ['boarding_party', 'breach', 'west_flank', 'east_flank', 'rearguard', 'clear'],
      ];
      // Two players cleared the solo roster in 264 seconds. Use authored
      // reinforcement stages rather than changing the runtime population scale.
      if (fullPair) phases.splice(4, 0, [...phases[1]], [...phases[2]]);
      let expected = 9;
      for (const [stage, ids] of phases.entries()) {
        const { insertMissionObjective } = await import('../src/creatorStudio.ts');
        const title = [
          'Restore the shield generator',
          'Cover the evacuation beacon',
          'Keep the landing pad clear',
          'Hold until the Pelican turns back',
          ...(fullPair ? ['Repel the boarding teams', 'Secure the western approach'] : []),
          'Protect the last transport',
        ][stage];
        const nextDoc = structuredClone(prepared);
        nextDoc.studio.missions = insertMissionObjective(prepared.studio.missions, {
          id: 'defense_' + stage,
          title,
          objective: title,
          hudText: title,
          hudObjective: true,
          trigger: 'timer',
          timerSeconds: 7,
          checkpoint: true,
          waitForCheckpoint: true,
          encounterName: '',
        });
        prepared = await attachNativeCampaignMission(nextDoc, 'startup', false);
        for (const id of ids) {
          const next = await addCampaignReinforcements(prepared, id, 'wave_' + stage + '_' + id);
          if (next.warning) throw Error(next.warning);
          prepared = next.project;
          expected += ['east_flank', 'breach', 'boarding_party'].includes(id) ? 2 : 1;
        }
      }
      if (scenes) {
        // Use the same beat-linked ranges as Mission Director. Movement into the
        // landing volume is required between scenes to prove control returns.
        const studio = prepared.studio;
        studio.shots.unshift(
          {
            ...studio.shots[0],
            id: 'hangar_cam',
            name: 'Hangar',
            cameraPosition: [-5, -3, 3],
            lookAt: [4, 0, 1],
          },
          {
            ...studio.shots[1],
            id: 'door_cam',
            name: 'Airlock',
            cameraPosition: [5, 2, 2],
            lookAt: [13, 0, 0.5],
          },
        );
        const beat = (id) => studio.missions.find((b) => b.id === id);
        studio.missions = [
          {
            ...beat('wait'),
            timerSeconds: 16,
            cinematicCue: { phase: 'start', firstShotId: 'hangar_cam', lastShotId: 'door_cam' },
          },
          beat('reach'),
          beat('ending'),
        ];
        if (actorTest) {
          // Exercise the music channel with a known short owned voice sample,
          // separate in time from the observer and closing dialogue.
          studio.missions[0].cinematicCue.music = {
            ...studio.missions.at(-1).soundCue,
            gain: 0.4,
            delayMs: 0,
            caption: '',
            stopWithScene: true,
          };
          if (mixTest) {
            const track = p.nativeAssetImports.find(
              (item) => item.tagClass === 'snd!' && item.tagPath.replaceAll('\\', '/') === backingPath,
            );
            if (!track) throw Error('Missing imported audio calibration track');
            studio.missions.at(-1).cinematicCue.music = {
              ...studio.missions[0].cinematicCue.music,
              importId: track.id,
              soundPath: track.nativePath.replaceAll('\\', '/'),
            };
            studio.missions[0].cinematicCue.music = {
              ...studio.missions.at(-1).cinematicCue.music,
              gain: 0.2,
            };
            studio.missions[0].soundCue = { ...studio.missions.at(-1).soundCue, delayMs: 0, caption: '' };
          }
          const performer = {
            ...doc.campaignEncounters[0],
            name: 'guide',
            position: [3, 2, 0.1],
            team: 'human',
          };
          prepared.quickForge.campaignEncounters.push(performer);
          const graph = 'characters/grunt/grunt';
          const clipList = path.join(root, 'scene-clips.txt');
          const clipFile = await fs.open(clipList, 'wx');
          try {
            await runDevelopmentCommand(
              path.join(inv, 'invader-edit.exe'),
              [
                '-t',
                tags,
                '-G',
                'animations[*].name',
                '-G',
                'animations[*].frame_count',
                '-G',
                'animations[*].type',
                graph + '.model_animations',
              ],
              c,
              { stdio: ['ignore', clipFile.fd, 'inherit'] },
            );
          } finally {
            await clipFile.close();
          }
          const lines = (await fs.readFile(clipList, 'utf8')).trim().split(/\r?\n/);
          const size = lines.length / 3;
          const choices = lines
            .slice(0, size)
            .map((name, i) => ({ name, frames: Number(lines[i + size]), kind: lines[i + 2 * size] }));
          const base = choices.filter(
            (c) => c.kind === 'base' && c.frames >= 30 && /^[a-z0-9_ .-]+$/i.test(c.name),
          );
          const choice =
            base.find((c) => /^stand pistol (move|turn)/i.test(c.name)) ??
            choices.find((c) => /^stand pistol idle/i.test(c.name) && c.frames >= 30 && c.kind === 'base');
          if (!choice) throw Error('Missing long base animation: ' + JSON.stringify(choices.slice(0, 6)));
          const clip = choice.name;
          console.log(
            'Scene animation',
            graph,
            clip,
            choice.frames,
            choice.kind,
            JSON.stringify(choices.find((c) => c.name === 'stand pistol idle%0')),
          );
          studio.missions[0].cinematicCue.actor = { encounter: performer.name, graph, clip };
        }
        const { copySceneEffects } = await import('../src/creatorStudio.ts');
        studio.effectCues = [
          { id: 'open', kind: 'fadeIn', atMs: 0, durationMs: 800 },
          { id: 'signal', kind: 'flash', atMs: 2000, durationMs: 200 },
          { id: 'close', kind: 'fadeOut', atMs: 7400, durationMs: 1000 },
        ];
        for (const beat of studio.missions) {
          if (beat.cinematicCue) beat.cinematicCue.effects = copySceneEffects(studio, beat.cinematicCue);
        }
        prepared = await attachNativeCampaignMission(prepared, 'startup', false);
        if (actorTest) {
          // Test-only observer. Early impulse = advancing, later impulses identify failed checks.
          const { addHandwrittenSource } = await import('../src/nativeLogic.ts');
          prepared.quickForge = addHandwrittenSource(
            prepared.quickForge,
            'zz_scene_probe.hsc',
            [
              '(global short qa_remaining 0)',
              '(script startup qa_scene_probe',
              '  (sleep_until gs_scene_1_play 1 110)',
              '  (if (not gs_scene_1_play) (sleep 70))',
              '  (if (not (unit_is_playing_custom_animation gs_scene_1_unit)) (sleep 90))',
              // Deliberately interrupt a long clip once to exercise scene recovery.
              '  (sleep 4)',
              '  (unit_stop_custom_animation gs_scene_1_unit)',
              '  (sleep 2)',
              '  (if (unit_is_playing_custom_animation gs_scene_1_unit) (sleep 100))',
              '  (sleep 10)',
              '  (if (not (unit_is_playing_custom_animation gs_scene_1_unit)) (sleep 90))',
              '  (set qa_remaining (unit_get_custom_animation_time gs_scene_1_unit))',
              '  (sleep 12)',
              '  (if (not (unit_is_playing_custom_animation gs_scene_1_unit)) (sleep 170))',
              '  (if (not (< (unit_get_custom_animation_time gs_scene_1_unit) qa_remaining)) (sleep 300))',
              '  (sound_impulse_start "' + binding.nativePath.replaceAll('/', '\\') + '" none 0.1)',
              ')',
              '',
            ].join('\r\n'),
          );
        }
      }
      const guards = [];
      if (firingTest) {
        const { campaignTacticalModes } = await import('../src/nativeOperations.ts');
        for (const side of [-1, 1]) {
          // The closer point is deliberately excluded for both guards.
          const group = side < 0 ? 'b' : 'a';
          const guard = {
            ...doc.campaignEncounters[0],
            name: 'airlock_' + group,
            position: [5, side, 0.1],
            starts: [{ id: 'lookout', position: [5, side, 0.1], facingRadians: Math.PI }],
            combat: {
              points: [
                { id: 'left', group: 'a', position: [3, -4, 0.1] },
                { id: 'right', group: 'b', position: [3, 4, 0.1] },
              ],
              groups: Object.fromEntries(campaignTacticalModes.map((mode) => [mode, [group]])),
            },
          };
          guards.push(guard);
          prepared.quickForge.campaignEncounters.push(guard);
        }
      }
      const { module } = await reviewNativeCampaignMission(prepared);
      console.log('Trace final', module.content.length, expected);
      if (
        !module.content.includes('(device_set_position exit_gate 1)') ||
        !module.content.includes('(sleep_until (>= (device_get_position exit_gate) 0.99) 1)')
      )
        throw Error('No machine command');
      if (
        module.content.includes('old_zone') ||
        !module.content.includes('(game_save_no_timeout)') ||
        !module.content.includes('landing_zone')
      )
        throw Error('Stale area link');
      const snapshot = path.join(draft, 'timed.gsproject');
      await fs.writeFile(snapshot, JSON.stringify(prepared), { flag: 'wx' });
      await run(exe, [kit, tags, inv, result, '--snapshot', snapshot]);
      const a = JSON.parse(await fs.readFile(path.join(result, 'acceptance.json'), 'utf8'));
      console.log(
        'Acceptance',
        a.customEditionBuildVerified,
        a.sourceReopenedExactly,
        a.receipt.status,
        a.receipt.message,
        a.receipt.sha256,
        Object.keys(a.receipt).join(','),
      );
      if (!a.customEditionBuildVerified || !a.sourceReopenedExactly) throw Error('Native validation failed');

      const build = a.receipt.build;
      const { dir, files, map, env, runtime, copy } = await stageCopiedCampaign(c, build, engine, donor);
      Object.assign(env, {
        HALO_NETWORK_TEST_AIM_AI: '1',
        HALO_NETWORK_TEST_SHOOT: '0',
        HALO_NETWORK_TEST_KILL: '0',
        HALO_VIRTUAL_GAMEPADS: '1',
        HALO_KEY_ACTION: 'E',
        HALO_TEST_INPUT:
          'menu:' + [...Array(82).fill('wait,hold:W'), ...Array(139).fill('fire,wait')].join(','),
        HALO_EXIT_AFTER: '438',
        HALO_SCREENSHOT_EVERY: '210',
        HALO_SCREENSHOT_LIMIT: '12',
        HALO_NETWORK_TEST_ITEMS: '1',
        HALO_NETWORK_TEST_ACTORS: '0.1',
      });
      console.log('Identity', map, build.sha256, runtime);
      const dest = path.join(dir, 'maps_ce', 'be_native.map');
      await fs.copyFile(donor, dest, fs.constants.COPYFILE_EXCL);
      files.push([dest, await hash(donor)]);
      delete env.HALO_NO_AUDIO;
      env.SDL_AUDIO_DRIVER = 'dummy';
      env.SDL_AUDIODRIVER = 'dummy';
      const audioFile = path.join(dir, 'logs', 'mix.raw');
      if (mixTest)
        Object.assign(env, {
          SDL_AUDIO_DRIVER: 'disk',
          SDL_AUDIODRIVER: 'disk',
          SDL_AUDIO_DISK_OUTPUT_FILE: audioFile,
        });
      await c.beginRendering('large');
      const sample = await windowsResources([dir], c.commandGuard);
      const players = paired ? 2 : 1;
      intensivePressure(sample, true, 0, true, players * capturePlan(sample.vram, true).planned);
      if (Math.min(sample.ram, sample.commit) < 5120 + players * 2550)
        throw Error('Insufficient campaign headroom');
      if (paired) {
        const guest = path.join(root, 'squad-guest');
        await fs.mkdir(guest);
        for (const item of ['saves', 'logs', 'cache']) await fs.mkdir(path.join(guest, item));
        for (const item of ['forerunner.exe', 'SDL3.dll', 'openxr_loader.dll']) {
          const original = path.join(dir, item);
          await copy(original, path.join(guest, item), await hash(original));
        }
        Object.assign(env, {
          HALO_NETWORK_TEST: 'host:' + map + '@ce:coop',
          HALO_NETWORK_TEST_START: '9',
          HALO_NET_BROADCAST: '127.0.0.232',
          HALO_NET_COOP_PUBLIC: 'false',
          HALO_NET_COOP_ENEMIES_MODE: 'none',
          HALO_NET_MAP_DOWNLOADS: 'never',
          HALO_NET_MAP_DOWNLOADS_FROM_HOST: 'off',
          HALO_NETWORK_TEST_AIM_AI: '0',
          HALO_EXIT_AFTER: '72',
          HALO_SCREENSHOT_LIMIT: '2',
          HALO_TEST_INPUT: 'menu:' + [...Array(21).fill('wait,hold:W'), ...Array(32).fill('wait')].join(','),
        });
        if (fullPair)
          Object.assign(env, {
            HALO_NETWORK_TEST_AIM_AI: '1',
            HALO_EXIT_AFTER: '438',
            HALO_TEST_INPUT:
              'menu:' + [...Array(86).fill('wait,hold:W'), ...Array(135).fill('fire,wait')].join(','),
          });
        const join = {
          ...env,
          HALO_NETWORK_TEST: 'join',
          HALO_NET_ADDRESS: '127.0.0.232',
          HALO_NET_BROADCAST: '127.0.0.231',
          HALO_SAVE_ROOT: path.join(guest, 'saves'),
          HALO_CACHE_ROOT: path.join(guest, 'cache'),
          HALO_CONFIG_FILE: path.join(guest, 'config.toml'),
          HALO_LOG_ROOT: path.join(guest, 'logs'),
          HALO_SCREENSHOT_DIR: path.join(guest, 'logs'),
        };
        const results = await Promise.allSettled(
          [
            [dir, env],
            [guest, join],
          ].map(async ([cwd, settings]) => {
            const file = path.join(cwd, 'logs', 'session.log'),
              stream = await fs.open(file, 'wx');
            try {
              if (fullPair) await runCombat(c, cwd, settings, file, stream);
              else
                await runDevelopmentCommand(
                  path.join(cwd, 'forerunner.exe'),
                  [],
                  { ...c, deadlineSeconds: 88 },
                  { cwd, env: settings, stdio: ['ignore', stream.fd, stream.fd] },
                );
            } finally {
              await stream.close();
            }
            return fs.readFile(file, 'utf8');
          }),
        );
        for (const [name, sha] of files) assertion(await hash(name)).toBe(sha);
        for (const result of results) if (result.status === 'rejected') throw result.reason;
        if (fullPair) {
          const traces = results.map((r) => r.value);
          for (const log of traces) {
            const rows = log
              .split(/\r?\n/)
              .filter((l) => l.includes('network test: tick ') && l.includes(' player 1: ('));
            console.log(
              'Combat pair',
              rows.length,
              rows.at(-1)?.slice(0, 290),
              log.includes('be_native.map'),
              log.includes('camera (170.0 -4.0 3.0)'),
            );
          }
          checkScenePeers(traces, starts, true);
          return verifyRoute(traces[0], starts, binding.nativePath, expected, true);
        }
        return checkScenePeers(
          results.map((r) => r.value),
          starts,
        );
      }
      console.log('Trace logs', path.join(dir, 'logs'));
      const file = path.join(dir, 'logs', 'session.log'),
        stream = await fs.open(file, 'wx');
      if (firingTest || scenes) {
        Object.assign(env, {
          // Stop walking during the closing shots so the destination spawn is stationary.
          HALO_TEST_INPUT: scenes
            ? 'menu:' + [...Array(17).fill('wait,hold:W'), ...Array(30).fill('wait')].join(',')
            : '',
          HALO_NETWORK_TEST_AIM_AI: '0',
          HALO_EXIT_AFTER: scenes ? '62' : '19',
          ...(scenes ? { HALO_MAX_FPS: '30', HALO_SCREENSHOT_EVERY: '3', HALO_SCREENSHOT_LIMIT: '450' } : {}),
        });
        try {
          await runDevelopmentCommand(
            path.join(dir, 'forerunner.exe'),
            [],
            { ...c, deadlineSeconds: scenes ? 75 : 45 },
            { cwd: dir, env, stdio: ['ignore', stream.fd, stream.fd] },
          );
        } finally {
          await stream.close();
        }
        for (const [name, sha] of files) assertion(await hash(name)).toBe(sha);
        const log = await fs.readFile(file, 'utf8');
        if (scenes) {
          if (mixTest) {
            const audio = await fs.readFile(audioFile);
            verifySceneMix(audio, log, backingPath);
          }
          const logs = path.join(dir, 'logs'),
            light = [];
          for (const name of (await fs.readdir(logs)).filter((f) => /^frame\d+\.bmp$/i.test(f)).sort()) {
            const bmp = await fs.readFile(path.join(logs, name));
            const w = bmp.readInt32LE(18),
              h = Math.abs(bmp.readInt32LE(22)),
              bpp = bmp.readUInt16LE(28) / 8;
            if (![3, 4].includes(bpp)) throw Error('Unknown frame format');
            let sum = 0,
              n = 0;
            for (let y = Math.floor(h / 4); y < (h * 3) / 4; y += 6)
              for (let x = Math.floor(w / 4); x < (w * 3) / 4; x += 6) {
                const offset = bmp.readUInt32LE(10) + y * Math.ceil((w * bpp) / 4) * 4 + x * bpp;
                sum += bmp[offset] + bmp[offset + 1] + bmp[offset + 2];
                n += 3;
              }
            light.push([name, Math.round(sum / n), (await fs.stat(path.join(logs, name))).mtimeMs]);
          }
          const closing = light.filter(([, , time]) => time - light[0][2] > 34000);
          console.log('Scene luminance', JSON.stringify(closing.map(([, value]) => value)));
          const flash = light.findIndex(
            ([, value], i) => i > 15 && value > 135 && value - light[i - 1][1] > 45,
          );
          if (flash < 0) throw Error('Missing opening scene flash');
          const opening = light.slice(0, flash).filter(([, , time]) => light[flash][2] - time < 2400);
          const dark = opening.findLastIndex(([, value]) => value < 22);
          const steady = opening.slice(-5).reduce((sum, [, value]) => sum + value, 0) / 5;
          const clear = opening.findIndex(([, value], i) => i > dark && value >= steady * 0.9);
          if (dark < 0 || clear <= dark || steady < 45) throw Error('No measurable camera fade from black');
          const rise = opening[clear][2] - opening[dark][2];
          const untilFlash = light[flash][2] - opening[dark][2];
          console.log('Scene fade', { rise, untilFlash, steady });
          if (rise < 250 || rise > 1050 || untilFlash < 1550 || untilFlash > 2250)
            throw Error('Unexpected camera fade timing');
          verifyScenes(log, starts, binding.nativePath, actorTest);
          // The opening flash is at scene +2s. The last shot fades for one
          // second just before the map changes. A loading cut alone has no ramp.
          const end = light.findIndex(([, value, time], i) => {
            // Without a performer the intro starts two seconds earlier.
            const elapsed = time - light[flash][2] - (actorTest ? 0 : 2000);
            if (elapsed < 30200 || elapsed > 34200 || value > 16 || i < 8) return false;
            const ramp = light.slice(i - 8, i + 1);
            return (
              ramp[0][1] > 45 &&
              ramp.filter(([, v], j) => j && ramp[j - 1][1] - v >= 3).length >= 5 &&
              ramp.every(([, v], j) => !j || v <= ramp[j - 1][1] + 3) &&
              time - ramp[0][2] >= 650 &&
              time - ramp[0][2] <= 1050
            );
          });
          if (end < 0) throw Error('Missing gradual closing fade before destination');
          console.log(
            'Scene fade out',
            light.slice(end - 8, end + 1).map(([, value]) => value),
            'ms after flash',
            Math.round(light[end][2] - light[flash][2]),
          );
          return;
        }
        return verifyFiringGroups(log, guards);
      }
      try {
        await runCombat(c, dir, env, file, stream);
      } finally {
        await stream.close();
      }
      for (const [name, sha] of files) assertion(await hash(name)).toBe(sha);
      console.log(
        'Trace shots',
        (await fs.readdir(path.join(dir, 'logs'))).filter((f) => f.endsWith('.bmp')).join(','),
      );
      const stdout = await fs.readFile(file, 'utf8');

      verifyRoute(stdout, starts, binding.nativePath, expected);
    });
  } finally {
    hooks.deregister();
  }
}

function checkScenePeers(logs, starts, full = false) {
  const peers = logs.map((log, i) => {
    const frames = [
      ...log.matchAll(
        /network test: tick (\d+).*?\| (playing|game over) to .*?\| local ([01]) camera \(([^)]+)\)/g,
      ),
    ].filter((m) => m[0].includes(' player 0: (') && m[0].includes(' player 1: ('));
    console.log(
      'Peer trace',
      i,
      frames.length,
      JSON.stringify(
        frames
          .filter((m, j) => !j || m[4] !== frames[j - 1][4])
          .slice(-12)
          .map((m) => [m[1], m[3], m[4]]),
      ),
      log.includes('be_native.map'),
      log
        .split(/\r?\n/)
        .filter((l) => l.includes('network test: tick '))
        .at(-1)
        ?.slice(-140),
    );
    return { frames, log };
  });
  assertion(new Set(peers.map((p) => p.frames[0]?.[3]))).toEqual(new Set(['0', '1']));
  for (const [i, { frames, log }] of peers.entries()) {
    const slot = frames[0][3];
    let cursor = -1;
    for (const point of [
      ...(full ? [] : ['-5.0 -3.0 3.0', '5.0 2.0 2.0']),
      '163.0 -4.0 2.0',
      '170.0 -4.0 3.0',
    ]) {
      const shot = frames.find((m) => m.index > cursor && m[3] === slot && m[4] === point);
      if (!shot) throw Error('Missing camera ' + point + ' on peer ' + i);
      cursor = shot.index;
    }
    if (full) {
      let previous = -1;
      for (const x of [23, 56, 84, 112, 140, 171]) {
        const arrival = frames.find(
          (m) =>
            m.index > previous &&
            m.index < cursor &&
            m[3] === slot &&
            Math.abs(Number(m[4].split(' ')[0]) - x) < 1.5,
        );
        if (!arrival) throw Error('Peer ' + i + ' missed room ' + x);
        previous = arrival.index;
      }
    }
    const cut = log.indexOf('be_native.map', cursor);
    if (cut < 0) throw Error('No campaign transition on peer ' + i);
    const approach = frames.filter((m) => m.index < cursor && m[3] === slot && m[2] === 'playing');
    const crossed = approach.find((m) => {
      const [x, y, z] = m[4].split(' ').map(Number);
      return x > 14 && x < 20 && Math.abs(y) < 0.67 && z > 0 && z < 1.05;
    });
    if (
      !crossed ||
      !approach.some((m) => {
        const [x, y, z] = m[4].split(' ').map(Number);
        return m.index > crossed.index && x >= 20.5 && x <= 25.5 && Math.abs(y) < 2.5 && z > 0 && z < 2;
      })
    )
      throw Error('No local camera traversal through the gate into the landing zone on peer ' + i);
    verifyDestination(
      frames.map((m) => Object.assign([m[0], m[1], m[2], m[4]], { index: m.index })),
      cut,
      starts,
      1000,
    );
  }
  console.log('Peer scenes verified');
}

function verifyScenes(log, starts, sound, actorTest) {
  console.log(
    'Scene actor messages',
    log
      .split(/\r?\n/)
      .filter(
        (l) =>
          l.includes('Spark scene') ||
          /network test: actor (0|15|30) host/.test(l) ||
          /animation.*not found/i.test(l),
      )
      .slice(0, 3),
  );
  const cameras = [
    ...log.matchAll(/network test: tick (\d+).*?\| (playing|game over) to .*? camera \(([^)]+)\)/g),
  ];
  console.log('Scene samples', JSON.stringify(cameras.slice(0, 55).map((m) => [+m[1], m[3]])));
  let cursor = -1;
  function after(label, accept) {
    const sample = cameras.find((m) => m.index > cursor && accept(m[3].split(' ').map(Number)));
    if (!sample) throw Error('Missing camera sample: ' + label);
    cursor = sample.index;
    return +sample[1];
  }
  const at = (x, y, z) => after([x, y, z].join(','), ([a, b, h]) => a === x && b === y && z === h);
  const impulses = log
    .split(/\r?\n/)
    .filter(
      (l) =>
        l.includes('network test: script impulse') &&
        l.replaceAll('\\', '/').trimEnd().endsWith(sound.replaceAll('\\', '/')),
    );
  console.log('Scene impulses', JSON.stringify(impulses.slice(0, 3)));
  if (
    actorTest &&
    !impulses.some((line) => {
      const start = line.match(/impulse (\d+) local 1 sound (-?\d+)/);
      return start && +start[1] >= 60 && +start[1] < 80 && start[2] !== '-1';
    })
  )
    throw Error('No backing track at opening camera');
  if (
    actorTest &&
    !impulses.some((l) => {
      const m = l.match(/impulse (\d+) local 1 sound (-?\d+)/);
      return m && +m[1] >= 90 && +m[1] < 120 && m[2] !== '-1';
    })
  )
    throw Error('No native actor frame advance during opening scene');
  const intro = at(-5, -3, 3),
    door = at(5, 2, 2);
  const gate = after('control restored at gate', ([x, y]) => x > 13 && x < 14 && Math.abs(y) < 0.3);
  const landing = after('walked into landing volume', ([x, y]) => x > 20 && x < 27 && Math.abs(y) < 1);
  const cue = log
    .slice(cursor)
    .split(/\r?\n/)
    .find(
      (line) =>
        line.includes('network test: script impulse') &&
        line.replaceAll('\\', '/').trimEnd().endsWith(sound.replaceAll('\\', '/')),
    )
    ?.match(/impulse (\d+) local 1 sound (-?\d+)/);
  if (!cue || cue[2] === '-1') throw Error('Missing radio playback');
  const close = at(163, -4, 2),
    departure = at(170, -4, 3);
  if (close < +cue[1] || close - +cue[1] > 30) throw Error('Radio not synchronized');
  const cut = log.indexOf('be_native.map', cursor);
  if (cut < 0) throw Error('No destination after ending');
  verifyDestination(cameras, cut, starts, departure);
  console.log(
    'Scenes verified',
    JSON.stringify({ intro, door, gate, landing, radio: +cue[1], close, departure }),
  );
}

function verifyFiringGroups(log, guards) {
  const tracks = new Map();
  for (const [, tick, id, x, y, z, h, dead] of log.matchAll(
    /network test: actor (\d+) host (\w+) \w+ ([-.\d]+) ([-.\d]+) ([-.\d]+) ([-.\d]+) [-.\d]+ ([01]) /g,
  )) {
    if (+h <= 0 || dead === '1') continue;
    if (!tracks.has(id)) tracks.set(id, []);
    tracks.get(id).push({ tick: +tick, pos: [+x, +y, +z] });
  }
  const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  for (const guard of guards) {
    const choices = [...tracks.values()].filter((t) => distance(t[0].pos, guard.position) < 0.6);
    assertion(choices.length, guard.name + ' at start').toBe(1);
    const track = choices[0];
    const target = guard.combat.points.find((p) => p.group === guard.combat.groups.attacking[0]);
    const other = guard.combat.points.find((p) => p !== target);
    const nearest = (p) => Math.min(...track.map((t) => distance(t.pos, p.position)));
    console.log(
      'Firing group',
      guard.name,
      nearest(target),
      nearest(other),
      JSON.stringify(track.filter((_, i) => i % 15 === 0)),
    );
    assertion(nearest(target), guard.name + ' eligible point').toBeLessThan(0.6);
    assertion(nearest(other), guard.name + ' excluded point').toBeGreaterThan(1);
  }
}

// Only the source map's actors belong to this mission. A player's credited
// kills can exclude other deaths, and checkpoint retries can inflate the score.
export function verifyRoute(log, starts, sound, expected, paired = false) {
  const cameras = [
    ...log.matchAll(/network test: tick (\d+).*?\| (playing|game over) to .*? camera \(([^)]+)\)/g),
  ];
  const cue = log
    .split(/\r?\n/)
    .find(
      (line) =>
        line.includes('network test: script impulse') &&
        line.replaceAll('\\', '/').trimEnd().endsWith(sound.replaceAll('\\', '/')),
    )
    ?.match(/impulse (\d+) local 1 sound (-?\d+)/);
  if (!cue || cue[2] === '-1') throw Error('Missing local radio playback handle');
  const first = cameras.find((m) => m[3] === '163.0 -4.0 2.0' && +m[1] >= +cue[1] && +m[1] - cue[1] <= 30);
  const second = cameras.find((m) => m[3] === '170.0 -4.0 3.0' && first && m.index > first.index);
  if (!first || !second) throw Error('Missing ordered evacuation camera pair');
  const cut = log.indexOf('be_native.map', second.index);
  if (cut < 0) throw Error('No named destination after the second camera');
  const source = log.slice(0, cut);
  const actors = new Map();
  for (const row of source.matchAll(
    /network test: actor (\d+) host (\w+) \w+ ([-.\d]+) ([-.\d]+) [-.\d]+ ([-.\d]+) [-.\d]+ ([01]) /g,
  )) {
    const [, tick, id, x, y, health, dead] = row;
    if (!actors.has(id)) actors.set(id, { tick: +tick, x: +x, y: +y });
    actors.get(id).dead = dead === '1' && +health <= 0;
  }
  const scores = [...source.matchAll(/network test: tick (\d+) player 0: .*? k(\d+) d(\d+)/g)];
  const score = scores.at(-1);
  if (!score) throw Error('No source telemetry');
  const defeats = [...actors.values()].filter((a) => a.dead).length;
  const seconds = +score[1] / 30;
  console.log(
    'First Contact',
    JSON.stringify({
      actors: actors.size,
      defeats,
      expected,
      kills: +score[2],
      deaths: +score[3],
      seconds,
      radio: +cue[1],
      cameras: [+first[1], +second[1]],
    }),
  );
  const deaths =
    +score[3] + (paired ? Number([...source.matchAll(/ player 1: .*? k\d+ d(\d+)/g)].at(-1)?.[1] ?? 0) : 0);
  if (defeats < expected || (deaths === 0 && actors.size !== expected))
    throw Error('Incomplete actor history');
  const walk = cameras
    .filter((m) => m.index < first.index && m[2] === 'playing')
    .map((m) => [+m[1], ...m[3].split(' ').map(Number)]);
  if (!walk.some(([t, x, y]) => t <= 510 && x > 13 && x < 14 && Math.abs(y) < 0.3))
    throw Error('No closed gate contact');
  let previous = 510;
  for (const center of [23, 56, 84, 112, 140, 171]) {
    const visit = walk.find(([t, x, y]) => t > previous && Math.abs(x - center) < 1.5 && Math.abs(y) < 1);
    if (!visit) throw Error('No ordered arrival at ' + center);
    previous = visit[0];
  }
  verifyDestination(cameras, cut, starts, +score[1]);
  if (seconds < 300 || seconds > 480) throw Error('Outside the five to eight minute mission window');
}

function verifyDestination(cameras, cut, starts, previousTick) {
  const entry = cameras.filter((m) => m.index > cut && m[2] === 'playing').slice(0, 4);
  console.log(
    'Destination entry',
    entry.map((m) => [+m[1], m[3]]),
  );
  if (
    entry.length !== 4 ||
    +entry[0][1] >= previousTick ||
    !starts.some(([x, y, z]) =>
      entry.every((m) => {
        const [a, b, h] = m[3].split(' ').map(Number);
        return Math.hypot(x - a, y - b) < 0.2 && Math.abs(h - z) < 1;
      }),
    )
  )
    throw Error('No stable entry at a destination scenario start');
}

// Forerunner's stereo SDL disk output is interleaved 48 kHz float PCM.
// Inspect 100 ms windows without storing or replaying any game recording.
function verifySceneMix(audio, log, track) {
  if (!log.includes('sound: stereo') || audio.length % 8) throw Error('Expected stereo game audio');
  const ticks = log.split(/\r?\n/).flatMap((line) => {
    const hit = line
      .replaceAll('\\', '/')
      .trimEnd()
      .match(/script impulse (\d+) local 1 sound (\d+|-\d+) tag (.+)$/);
    return hit && hit[2] !== '-1' && hit[3].endsWith('/' + track) ? [+hit[1]] : [];
  });
  console.log('Mix starts', ticks);
  if (ticks.length !== 2 || ticks[0] < 60 || ticks[0] > 79 || ticks[1] !== 969)
    throw Error('Missing synchronized backing cues');
  const windows = [];
  for (let p = 0; p + 4800 * 8 <= audio.length; p += 4800 * 8) {
    let a = 0,
      b = 0,
      power = 0;
    for (let j = 0; j < 4800; j++) {
      const x = audio.readFloatLE(p + j * 8);
      const angle = (2 * Math.PI * 997 * j) / 48000;
      a += x * Math.sin(angle);
      b += x * Math.cos(angle);
      power += x * x;
    }
    const tone = Math.hypot(a, b) / 2400;
    windows.push({ tone, other: Math.sqrt(Math.max(0, power / 4800 - (tone * tone) / 2)) });
  }
  const peaks = [];
  for (const [from, to] of [
    [0, 250],
    [250, windows.length],
  ]) {
    const section = windows.slice(from, to);
    const peak = Math.max(...section.map((w) => w.tone));
    // Ignore isolated 997 Hz energy in the menu and other game effects. Keep
    // the entire sustained run so a tone continuing after the cut fails.
    const runs = [];
    for (const [i, w] of section.entries()) {
      if (w.tone <= peak * 0.45) continue;
      if (!runs.length || i - runs.at(-1).at(-1) > 2) runs.push([]);
      runs.at(-1).push(i);
    }
    const sustained = runs.filter((run) => run.length >= 5);
    if (sustained.length !== 1) throw Error('Expected one sustained test tone per scene');
    const [hits] = sustained;
    const length = hits.at(-1) - hits[0] + 1;
    const overlap = section
      .slice(hits[0], hits[0] + 9)
      .filter((w) => w.tone > peak * 0.45 && w.other > 0.005).length;
    console.log('Mix measured', from + hits[0], peak, length, hits.length, overlap);
    if (!(peak > 0.005 && length >= 39 && length <= 53 && hits.length >= length - 2 && overlap >= 2))
      throw Error('Expected dialogue over a sustained backing tone ending with the scene');
    peaks.push(peak);
  }
  const ratio = peaks[1] / peaks[0];
  if (ratio < 1.7 || ratio > 2.3) throw Error('Backing gain did not follow the authored levels');
}

async function runCombat(c, dir, env, file, stream) {
  const inputFile = (env.HALO_TEST_INPUT_FILE = path.join(dir, 'logs', 'controller.txt'));
  const sourceLog = await fs.open(file, 'r');
  let busy = false,
    stop = false,
    tail = '',
    lastDeath = 0,
    switchTick = -1,
    observedRifle = false,
    problem,
    task = Promise.resolve();
  async function drive() {
    const buf = Buffer.alloc(262144);
    let n;
    do {
      n = (await sourceLog.read(buf, 0, buf.length, null)).bytesRead;
      tail += buf.toString('utf8', 0, n);
    } while (n === buf.length);
    const lines = tail.split('\n');
    tail = lines.pop();
    for (const line of lines) {
      if (line.includes('network test: script impulse') || line.includes('camera (163.0 -4.0 2.0)')) {
        stop = true;
        await fs.writeFile(inputFile, 'wait');
        return;
      }
      const slot = line.match(/\| local ([01]) camera/)?.[1];
      if (slot === undefined) continue;
      const player = line.split(' player ' + slot + ': ')[1]?.split(' player ')[0];
      if (!player) continue;
      const m = (line.split(' player ')[0] + ' player 0: ' + player).match(
        /network test: tick (\d+) player 0: .*? h([-\d.]+)\/.*? 2a:132 2a:(\d+) 126:(\d+) s-?\d+ k(\d+) d(\d+)/,
      );
      if (!m) continue;
      const [, t, h, pistol, rifle, kills, deaths] = m.map(Number);
      if (deaths > lastDeath) {
        lastDeath = deaths;
        switchTick = -1;
        observedRifle = false;
        console.log('Trace retry', t, deaths, kills, pistol, rifle);
      }
      if (switchTick >= 0 && rifle < 660) observedRifle = true;
      if (
        h > 0 &&
        t > 4500 &&
        pistol <= 26 &&
        rifle > 0 &&
        !observedRifle &&
        (switchTick < 0 || t - switchTick > 240)
      ) {
        switchTick = t;
        console.log('Trace switch', t, pistol, rifle, kills, deaths);
        await fs.writeFile(inputFile, 'y,' + Array(105).fill('fire,wait').join(','));
      }
    }
  }
  const watcher = setInterval(() => {
    if (!stop && !busy) {
      busy = true;
      task = drive()
        .catch((e) => {
          problem = e;
          stop = true;
        })
        .finally(() => {
          busy = false;
        });
    }
  }, 1050);
  try {
    await runDevelopmentCommand(
      path.join(dir, 'forerunner.exe'),
      [],
      { ...c, deadlineSeconds: 450 },
      { cwd: dir, env, stdio: ['ignore', stream.fd, stream.fd] },
    );
  } finally {
    clearInterval(watcher);
    await task;
    await sourceLog.close();

    if (problem) throw problem;
    const log = await fs.readFile(file, 'utf8');
    console.log(
      'Runtime',
      log
        .split(/\r?\n/)
        .filter((l) => /Custom Edition map|error|failed|network test: items /i.test(l))
        .slice(0, 7)
        .join('\n'),
    );
  }
}
