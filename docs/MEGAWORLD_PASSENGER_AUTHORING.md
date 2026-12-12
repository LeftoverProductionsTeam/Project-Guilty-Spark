# MegaWorld passenger transport authoring

This is an unfinished authoring checkpoint. The mode receipts and native readbacks identify the existing private compiled maps. The map caches and original Halo assets are external inputs. The files here are outside Spark’s application and release entry points.

- The supply parent is deb86e7cd106df83e24c49cb081821fb688be504e2c1cf94f2f95f69e2f0fece. Use the exact owned parent at D:/Spark Private Playtests/MegaWorld Supply deb86e7c or an independently hash-verified equivalent. The baseline authoring scripts retain the stage, route survey, edits and readback for 45c16fdb.
- To resume a corrected candidate, extract exact 45c16fdb into a disposable writable tag tree with the reviewed Invader extractor. Overlay the selected c6db5e73 or 9cdb6c77 scenario at levels/test/timberland/timberland.scenario, the shared vehicle at forerunner/transport/passenger_spirit.vehicle and the shared BSP at gsbsp_3a6bc6b4_1/levels/test/icefields/icefields.scenario_structure_bsp. The selected scenario carries the compiled script and the adjacent HaloScript file is the authoring reference. Build levels/test/timberland/timberland with the MCC13 invader-build target mcc-cea. Use the expanded-sky/native-vehicle compiler composition in scripts/build-invader-expanded-sky.sh with its --vehicle-bsp option. The retained tool hashes and mode receipts are in docs/fixtures.
- The script index maps each historical phase’s filenames and SHA-256 values to their repository paths. Some scripts expect their siblings under the original names in an external work area, along with local tool paths, map assets and authored survey/readback inputs. The final native overlays retain the edited tags directly. Original assets, including the original Spirit vehicle and original stock BSP, remain external.
- 9cdb6c77 carries the Pelican on native BSP 0 and Spirit on BSP 11. The original climb and departure stalls cleared, and the Spirit reached full field rest. The open gameplay gate is the Spirit’s return to its home pad. In the retained run it contacted ground below the upright threshold, so this candidate has no release acceptance.

## Walk-up pad candidate

The first walk-up handoff is a5103888 with receipt 379f9229 in the existing D:/Spark Private Playtests/MegaWorld Passenger Validation 9cdb6c77/verification folder. Use the exact pair in Forerunner’s normal Extraction workflow. The native readback is beside the cache and in docs/fixtures.

The Pelican home pad is now on the lower Timberland trail at (-23, 35, -15.02), south of its unchanged field pickup. The Spirit home pad is on the east Ice Fields apron at (1324, 578, -15.47), with an east-to-west final approach above the old scenery contact. The vehicles, pilot spawn, hold point, home volumes and existing command lists move together. Both original terrain and scenery are byte-identical in the cache. The field call controls, supply paths, aircraft home masks, and HaloScript stay in place.

The flat fixture files record the native scenario, matching mode receipt, readback and exact 87-word cache delta. Re-export the same cache with the authoring source in scripts/megaworld-passenger-export-walk-up-pads.mjs by passing the pinned 9cdb6c77 map, a new map path and a new receipt path. Invader seals the checksum and the script verifies both expected hashes. Forerunner normal on-foot approach, boarding, Spirit return touchdown and banking are the remaining acceptance checks.

Forerunner rejected hub admission on the initial lower-floor pair 4306bd91 / 2a85f08e. Its successor b7c867c3 / 099d1cca adds explicit native BSP 11 ownership to the two moved controls and passed hub admission. It is retained under D:/Spark Private Playtests/MegaWorld Passenger Validation c6db5e73/authoring. Reproduce the exact admitted pair with the export command and --lower-hub. The aircraft routes are the same as a5103888. Normal Covenant deployment and Spirit return remain open.

## Ice Fields return

The private 73baf6b0 map and 6f6ca02d mode receipt are in the existing `D:/Spark Private Playtests/MegaWorld Passenger Validation c6db5e73` folder beside their native readback. Reproduce the pair by passing exact b7c867c3 to `megaworld-passenger-export-walk-up-pads.mjs` with `--passenger-apron` and the receipt’s map filename.

The original passenger map used the same Ice Fields vehicle floor and ceiling as the defective supply map. b7c867c3 already had both at zero. The later Spirit was losing its next path as the old route intersected the ridge. The west approach and the shorter final descent use its existing pilot, native command list and return volume. The Covenant Deploy terminal sits on the upper east walkway for direct access through the east doorway.

Forerunner ce00ddd8 admitted the exact map in native Extraction and accepted normal Covenant Deploy. The player walked from the hub onto the Spirit apron at 1323.206, 576.875, −15.656 with full health and shields. The native command-list diagnostic returned the Spirit to the existing pad and held it upright there, with landed samples through tick 5160. Earlier normal UNSC walk-up and Pelican boarding remain applicable because this export changes zero UNSC fields. Passenger boarding of the returning Spirit and occupied evacuation with gear settlement still need an end-to-end gameplay run.

## Covenant northern starts and Spirit return

Airlift Operation c9081b58 reused the occupied failure’s first Spirit home target (1337.29, 546.03, −6.25). The stalled craft stayed around (1334.33, 546.87, −1.17) with ground contact well above the BSP floor. Tall pine 709 and boulder 805 are near the observed line. The exact contact object remains unconfirmed.

The two original northern starts faced a drop across the deck. The Covenant Gear control sat below the upper floor. The private f87024bb / f0c28e34 replay moves rows 1186 and 1187 and Gear control 1 to the upper east walkway. A LAN guest spawned at row 1186, stayed at z −14.35 to Deploy, and used the normal controls to insert, disembark and call for evacuation. The Gear interaction still needs confirmation.

The first replay’s empty aircraft reached climb altitude but repeatedly turned back toward p1 and failed to make the home pad. A BSP ray survey hit the ridge two units east of that line. The west-turn revision, 755dc7e7 / a636f831, uses the clear westward line from p0 before turning north to p2. Center and parallel rays one and two units either side of both legs were clear in BSP 11. The checksum and byte readback preserve all geometry, scenery, native waits and the existing home landing points.

Both exact-hash replays use the existing `megaworld-compact-clearance.mjs` script and the private Airlift Operation map and receipt. Use `--spirit-handoff` for the first replay and `--spirit-handoff-west` for the west turn. The matching readbacks and LAN logs are beside the caches in the existing private validation folder.

Native tracing on 755dc7e7 advanced through home command 8 after the west turn. The empty Spirit settled upright at (1322.389, 583.578, −12.812), 1.578 units north of the unchanged return volume, and recall did not start. The south-pad revision f5dd39a9 / f10f05bd1 moves the descent, contact and facing targets 2.8 units south within the surveyed western approach. The pad volume and native settlement gates remain as authored. Replay with `--spirit-handoff-south-pad`.

On f5dd39a9, Win64 ad6960b2 landed the empty Spirit inside the existing pad and started recall at 18:54:49. At the field, the craft settled at (1332.908, 556.468, −13.511). The guest reached passenger seat 1 from the west using normal Action. Native admission recorded distance 0.698 and began occupied return at 18:57:15. The occupied craft stayed on home command 2 until the timed test ended. Its last center was (1330.580, 558.396, −10.904), grounded with motion 0.0002 and throttle 0.201. This differs from the original stall near pine 709. Reuse the recorded pickup pose and verify the occupied hull clearance before the next route edit. Touchdown and banking with a passenger remain open.

### South-pad departure readback

Rechecked the retained private MCC13 map f5dd39a9ad175fb14e56c6ef44fb0b6a6a137f6502627c92c1050b8feeecf938 and mode receipt f10f05bd18c258b567197a9c32d8ccb20cd09cab9113fa9f483ee81ce92e8ae3. Invader reports a matching cache CRC. Both files remain in the Passenger Validation c6db5e73 handoff folder above with their original hashes.

The native trace associates the first occupied departure command with p0 (1330.650, 558.500, 0.500). At tick 16800 the pilot still pursued that target. At tick 18060 the stationary craft center was (1330.580, 558.396, −10.904), with ground contact, up 0.880 and throttle 0.201. The target is 0.126 units away horizontally and 11.404 units above the center. The exact native BSP 11 downward collision ray from the center hits at 4.166 units. The direct center ray toward p0 stays clear for 20.455 units. The ten-ray fan along the observed nose has no hit within 14.913 units.

The BSP rays omit the swept hull, landing contacts and placed objects. The ground flag alone does not identify pine 709 or a BSP face. The stalled center is 9.403 units horizontally from the pine origin. Capture actual physics contact ownership and the pilot steering target during command 2 before changing scenery or the already verified empty return. Keep the existing home volume, starts, controls, pad and settlement behavior.

### Occupied departure contact replay

On the same f5dd39a9 cache, Forerunner 14243282 logged the Spirit's gun and rear against Ice Fields scenery datum e6800411 during command 2. Ticks 14070 and 14280 identify the same snow boulder at (1330.0325, 554.9653, −15.2536). The front arms and rear also struck native BSP 11 faces 153, 152 and 3114. The Covenant host in seat 1 eventually cleared the leg, landed and banked once with the independent UNSC peer in BSP 0. A separate seat 2 replay on 81cce382 stalled without a matching contact trace.

Replay `megaworld-compact-clearance.mjs --spirit-departure-boulder` on the pinned south-pad pair. It moves native scenery row 820 to (1337, 551, −14.85689) on the surveyed east shoulder of BSP 11. The new footprint has five native ground samples within 0.171 units of each other and the placement keeps its original height above ground. Nine coordinate bytes and four CRC bytes changed. The native scenery tag and BSP mask, all geometry and lightmaps, both factions' authored commands, and the landing volume remain byte-identical. The next test is occupied departure on the new cache with the contact trace enabled for both seats, followed by landing and a single bank. [Exact cache and receipt](RUNTIME_INTEGRATION_20261107.md#megaworld-spirit-departure-contact-handoff)

Invader independently read the snow boulder's original native collision-model reference and a 1.34479-unit bounding radius. The new position clears all 14 previously logged boulder-contact spheres by at least 4.959 units using that native bound. This measures the recorded poses. The revised occupied run still needs a fresh contact trace.

## Spirit seat-2 exit to upper Deploy

Use the existing Spirit cache `438774142158a29bfc3831878c4749ffae6c39b47986f73dc4368b77cf779084` with mode receipt `c134a88fa3cd280772ef648cd10842544079f1e18928c93262ef142cd983c5d9` from the Forerunner integration contract. This pair already banked one occupied seat-2 return. The compiled upper Deploy is control 3, `extraction_covenant_deploy`, at (1318.550, 575.600, −14.245). Control 1 is the Covenant terminal near (1318.800, 577.120, −14.245).

The direct line from the recorded east approach leaves native BSP 11 near (1319.369, 575.930) and has no floor hit at (1319.164, 575.848). A separate 0.2-unit native BSP grid found floor and sampled clearance along this route.

1. Start at the recorded east approach near (1320.600, 576.400, −14.470).
2. Move west to (1319.800, 576.400), north to y 576.600, west to x 1319.600, then north to y 576.800.
3. Cross west to (1318.800, 576.800), then head south to (1318.800, 576.000). The upper walkway floor after the approach is −14.350.

The route samples tested BSP membership at z −14.150 and −13.640 and adjacent samples 0.2 units away. The outstanding game check is the live biped crossing, gear reissue and second boarding in the same match. Use the existing southern pad, aircraft routes and settlement checks.

Forerunner subsequently admitted both factions into the unchanged pair in private LAN. A west-spawn attempt fell from z −14.350 to −15.650 near (1317.429, 575.266). Another attempt stopped before following the route. Repeat from the actual seat-2 exit and use control 3 after the surveyed east approach. Keep the original one-bank acceptance.

The compiled control and floor survey plus the grid are in `%TEMP%/Spark-Spirit-Foot-Survey-i6a1kh`. The grid receipt SHA-256 is `4aa886090f9ea72b43bd5fa715c2c6ad2f2cf238092646d7c6787ff16286cff1`. No newer Spark Spirit export was used.

Forerunner’s next exact-pair LAN run banked the occupied seat-2 return and exited at (1322.751, 579.384, −15.571). The healthy player stopped short of the jog near (1321.689, 576.599, −15.037), while the peer held BSP 0. Spark read native BSP 11 floor face 2890 under that stop at Z −15.0652. The same face supported all 15 samples to (1320.600, 576.400), climbing 0.5948 over 1.107 units horizontally. The face itself rises 1.300 across 2.380 units on X. Grade the apron approach before the existing jog and preserve the flight and one-bank evidence. The floor readback identifies the local face. A native contact trace and the same-player reissue and second boarding remain open.

The known combined UNSC native-wait derivative is `d872177c1b83228f83d66995d6ca9ffe0c3d916003c93ecca4c70489d1e1447a` / `615996768aeee26573e03a47fbe7b634dd9282cd09e62f7e8dddfef4dee4afb4`. Control 386 and empty home were observed on scoped runs. Both players were lost to patrol fire while waiting for recall in the paired run. A protected approach and a survivable wait remain open.
