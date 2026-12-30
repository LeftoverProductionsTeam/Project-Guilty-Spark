# Native BSP Workshop

## Send a squad through a room join

Choose the squad in **AI encounters**. Use **Draw patrol on map** to place a point inside each room. Set **Initial behavior** and **Return behavior** to **Moving loop back and forth** to retrace the path. A loop instead connects the last point directly to the first. Check clearance and playtest with friendly squads before adding combat. Choose **Start and resume back-and-forth patrol** to set both orders together. For an editable CE campaign, tick **Two-player co-op on this PC** beside **Play** to compare the patrol in both windows.

### Extend a patrol across a fitted corridor

In **AI encounters**, set the squad to **Start and resume back-and-forth patrol**. Put its last point inside the starting room. In **BSP Workshop**, select the wall facing the other room and open **Join source faces**. Choose the other room and the facing wall. Check **Fit passage to shared wall area**, then select the squad under **Squad patrol**. Choose **Create connecting corridor + patrol**.

Spark adds a point at each doorway. In **AI encounters**, select the last point and choose **Add patrol point**. Put that final point inside the destination room so the squad walks through the doorway before it turns. Test with one active patrol first.

Installed Spark f8367908, CE609 campaign, Forerunner D3D11 SHA-256 `f7dfe566f19d11ecbbd3ff8a882783f8b1b003cc08b369085db65c9be496477f`. Run `node scripts/test-workspace-lifecycle-native.mjs --installed ce-squad-copy` with `SPARK_SQUAD_PASSAGE=1`. The editor copied a populated set 20 units along X, linked the two facing walls with a four-unit corridor, and added its two doorway points to gs_patrol_2. Undo removed the corridor, both new portals and both doorway points together. Redo restored nine volumes and four portals. After adding a final point in the other room, Save and reopen retained X positions 2, 4, 8, 12 and 14 at Y=Z=0.

Map SHA-256 `134b83da4205a5a56eaf77a93f7bbcd2e8bfbdddc518e6d1dba358809073d4f1` had four compiled encounters. Only one patrol actor and one far-room witness started. Authoritative encounter 1, actor e26f0000, began at (1.25, −1.25, 0), reached X 13.54 and returned to X 2.91 by tick 1650. The check rejects gaps over seven ticks and steps over 1.5 units. Frame SHA-256 `77965bd58ec1a8e35343439ad7f2c65a1bdf17e79cac72fbc49f837c1c7b634d`. QA took 172.143 s with 3,135 MiB peak editor job commit, 385 MiB desktop VRAM change and 1,494,105,947 temporary logical bytes at peak. QA storage disposed.

The earlier mixed-spawner run on 51fc3e77 loaded and advanced to tick 1650 but no candidate completed the round trip. The isolated test also used a different player start. The cause of the mixed failure remains unknown. This evidence covers a straight level corridor only. Keep crowded navigation, post-combat return, ramps and bends separate.

For a copied squad starting on the far side, select **Start at the other door** before creating the corridor. In the CE check, gs_patrol_2_copy1 reopened with X coordinates 18, 16, 12, 8 and 6. Choose the last waypoint and edit X to place the final point inside the destination room.

**Earlier Grunt tests.** With `SPARK_SQUAD_PASSAGE=reverse` and `SPARK_SQUAD_COOP=1`, the first private test (1ae758da) reported two actors at each start under default scaling. Forerunner's existing `network.coop_enemies_mode` setting was pinned to `none` for the next disposable session only. This restored one actor at each start. Both processes reached tick 1710 on the second test (CE609 SHA-256 `3de087bae4fcd2d6037e3ed9bff706ef4949b62d9bb8a709031a18fc08007de9`). Host encounter 3 actor e2720003 started at X 21.25, reached only X 16.273 and switched from patrol orders to combat. Host traversal failed before peer agreement could be evaluated. No cause assigned. QA took 181.159 s, peak editor job commit 2,931 MiB, desktop VRAM change 387 MiB, temporary peak 2,353,592,418 logical bytes disposed. Earlier scaled test took 183.448 s and its temporary peak of 2,372,006,257 logical bytes was disposed. No changes to player profiles, installed maps or runtime settings.

### Co-op patrol and team settings

Use **AI encounters → Faction → UNSC** for the patrol. Choose **Load kit enemies & weapons** and select the armored Marine with an assault rifle. Use the character’s default weapon. In this check the starting room and the copied room each have one active squad member. The test uses the same reverse corridor, with one witness at X 2 and a patrol starting at (21.25, −1.25, 0).

The Marine build without a scripted alliance `eefd084d8b96c75eec69fffc7a8315a33658d7bd060e9af5b0633b6712dfcb99` used the default relationships. Host encounter 3 actor `e2720003` and its body were on team 2. Both clients reached tick 1680. The host actor moved toward a firing position and reached only X 16.267, short of the first doorway at X 12. Guarded run 200.054 s, editor peak commit 3,105 MiB, desktop VRAM change 379 MiB, temporary peak 2,849,533,531 logical bytes. QA disposed.

For the alliance test, **Objects & gameplay → Properties → Logic / Events → Add sequence** used **Timer** at 0.1 seconds and **Change alliance → Player → Marines → Form alliance**. Switching between End and Form, Undo, Redo, Save and reopen retained the expected relationship at each step. The edited map compiled to CE609 SHA-256 `db93b82c980f8bb2aaef086cc85f288c81d9456c4d7e8b48d7f3cf1fab3cf7a7`. Both runs used Spark `f8367908`, Forerunner `f7dfe566`, private loopback D3D11 clients and the authored roster without automatic enemy scaling.

With the scripted alliance, the host reached X 6.464 in the far room and returned through both doors to X 13.447 at tick 1686. The 72-second window closed before the X 17 return check. Guest agreement was not evaluated on this run. Total 203.131 s, editor peak commit 3,546 MiB, desktop VRAM change 387 MiB and temporary peak 2,849,585,745 logical bytes. QA disposed.

The longer run uses the same authored route and relationship, a 102-second limit and finer sampling. The check requires each client to see the same living actor and definition cross both doorways in order, reach X ≤ 7, return through both doors and reach X ≥ 17. It rejects gaps over seven ticks, steps over 1.5 world units and lane departures over two units. Peer agreement needs at least 100 common ticks with less than one world unit of error at every matched tick.

**Passed on both clients.** CE609 cache SHA-256 `f2aa9bfa357c2dcf2f468686d739682876b02a99022d10f03d8bf3a40a902016` loaded as `spawner_review@ce` with 2,239 tags and 278 model parts. Both peers saw Marine `e2720003` (definition `e2840110`). The host identified encounter 3, `gs_patrol_2_copy1`, with actor and unit team 2. Both paths started at X 21.25, reached X 6.464 and 6.457 respectively, then passed X 17 at tick 1944. Across 2,578 matching ticks the greatest position difference was 0.022184 world units rounded up. This covers one living patrol, two private clients on one PC and one straight, level connection. Combat, reconnects, crowded routes and separate computers remain separate checks.

| Peer | Actor ticks | Return X | Rendered frame SHA-256 |
|---|---:|---:|---|
| Host | 0–2581 | 17.014137 | `f74757bbf7251244accb8a0adc9e28d452ca5d61af610be7b9ac588342cd3526` |
| Guest | 2–2579 | 17.006771 | `d55c0769dde16f20e8dde1a62d69a739c5a393eae16e736416a3c101dbf90107` |

Engineering reproduction uses `node scripts/test-workspace-lifecycle-native.mjs --installed ce-squad-copy` with `SPARK_SQUAD_PASSAGE=reverse`, `SPARK_SQUAD_COOP=1` and `SPARK_SQUAD_PATROL=allied`. For the unallied control choose `marines`. The successful run took 234.995 s, including 126.072 s for desktop authoring and compilation. Editor job peak commit was 3,965 MiB, desktop VRAM change 385 MiB and temporary peak 2,858,613,379 logical bytes. All three private workspaces were disposed. No installation or user profile was changed.

## Play a revised campaign squad

Open **AI encounters**, select the copied squad, enable **Custom health** and change **Body health**. Save and click **Play** with a reviewed Forerunner campaign target. Spark keeps the earlier build. The installed test checked the compiled actor values and the exact file loaded by Forerunner.

## Replace placed models together

In **Objects & gameplay**, select a placed model. In the Inspector choose **Select matching objects** to select the same tag from the same source, or select individual objects of one type. Review the selection, including any hidden copies. In the **Asset Library**, use the double-arrow **Replace** button on a compatible model. Its tooltip shows the number of selected objects. To use an indexed map, click its result first to load the model cards.

To stop a replacement during extraction, expand the map’s build details and choose **Cancel build**. In the Asset Library, choose **Retry** beside the model to try the group again, or **Dismiss** to keep the original objects.

One Undo restores the previous models. Placement IDs, positions, facing, teams, custom labels, pickup modes and vehicle spawn settings stay with the placements. Linked objects require a replacement of the same type. Check the new model’s size, vehicle seats and device motion before playing. If any object is locked or changed during import, unlock or reselect it and retry. Shared assets still use SparkLink.

For the stock Custom Edition Warthog or Scorpion, set up the build folder **before** importing. If Invader rejects the stock tags, open **Build & playtest → Stock CE source recovery → Review known CE corrections**. Review the gameplay changes, create the separate corrected copy and select it for your CE build. New imports reuse only matching corrections from that folder. Keep the corrected folder available for repairs. A previously saved import keeps its original files.

## Copy objects between QuickForge maps

In the World Outliner, select unlocked objects and choose **Copy**. Switch maps and choose **Paste…** to review the assets and materials together. Choose a copied asset and pick a replacement of the same type. The list includes placed objects and assets imported into this project, even if you haven't placed them yet. One choice covers all copies of that tag. Copies keep their arrangement, facing and team unless you choose to swap teams.

If an object cannot load, Spark returns to that object in the picker. Choose an alternative or restore its source, then choose **Retry placement**. For a saved room, the drop position, rotation, material replacements and item settings stay in place. Cancel leaves the map unchanged.

**Ctrl+V** keeps the originals when possible and opens the picker if tag sources conflict. **Ctrl+Shift+V** opens it directly. Replacements affect only the pasted group. Undo removes the pasted group in one edit.

For a pickup linked to a wave, leave **Keep connections and independent counters** checked. Choose **New wave** to change when it appears. For example, copy a wave-two pistol from Firefight, choose a shotgun already in your Survival map under **Use for this object**, set **New wave** to **Wave 1**, then choose **Paste**. The original pistol stays in its own map. [Installed co-op check](COMPATIBILITY_MATRIX.md#paste-a-linked-pickup-across-maps).

### Recover missing room materials

If Spark cannot verify an imported surface when you drop a saved room, **Replace missing materials** keeps the position, rotation, team and item choices for that drop. Pick a surface from the destination map for each affected material and choose **Place with replacements**. If the original source was temporarily unavailable, reconnect it and choose **Retry original** when offered. Cancel leaves the destination unchanged.

At the 64-material limit, choose an existing surface to avoid adding another slot. Portal and special surfaces cannot be replaced here. For repeated drops, set the replacements under **Materials** before dragging the room. Neither option edits the saved room or its source map.

## Place a CTF base

In an editable multiplayer arena, open **Objects & gameplay**. In the Inspector palette, drag **Red CTF base** and **Blue CTF base** onto clear flat floors at least four units apart. In VR use **Objectives**. Each placement adds one flag and four editable starts for that team in a single Undo step. Choose **CTF** for the match. Placing markers keeps your current game mode.

Select a flag to add one, two or four starts. **Select flag + team’s CTF-only starts** selects every dedicated start on that team, including any placed elsewhere. Starts shared across modes stay put. Check both teams’ spawn directions after moving or rotating the group. Placement samples the floor and nearby obstacles. Check collision, respawns and captures in the built map.

### Build the opposing base from the first one

Select the room, its flag, starts, vehicles and pickups in **Move, copy, join or save a set**. Set the new location and a 180° turn, then check **Swap Red and Blue on the copy** and choose **Copy set here**. The original stays in place. Follow the same steps when dropping a saved set, or use **Ctrl+C** then **Ctrl+Shift+V** for selected items alone. The swap applies to the copy only. Neutral items, hill numbers and teleporter channels are outside the team swap.

Each team can have one flag. If both flags are already present, choose **Leave out** for the copied flags to reuse the rest of the layout. For an empty room choose **Place shapes only**. Check that both teams face the intended routes and have enough space to spawn.

## Copy multiplayer objectives

Select a teleporter in the Inspector and choose **Select linked teleporters**. Duplicate the selection or copy it to another map. A complete link gets its own channel if the original channel is occupied. Copy a single endpoint to share the original channel. Check the exit direction and clearance. **Select whole hill** groups the corners for the same purpose. Use one marker or 3–8 corners per hill.

Select a race checkpoint or Oddball start to change its place in the order. The first position is 0. Other markers shift in the same edit. Deleting a checkpoint or Oddball start closes gaps automatically. Use **Fix numbering** to close gaps or resolve duplicate numbers in the selected mode. Ties follow map order. Unlock affected markers first.

## Save a furnished room

Choose **Level editor → BSP Workshop** and select the room. In the Asset Library, open **Tunnel settings & saved volumes → Move, copy, join or save a set**. If you’re searching the editing kit, click **Placement tools** to reveal these controls without losing your search. Choose adjoining shapes and portals. Under **Gameplay items**, choose **Select inside rooms** or pick individual objects, starts, objectives and trigger areas. Check the selection before saving. To keep a door working, include its switch and trigger areas and enable **Copy connections and independent counters**. Only self-contained connections travel.

Name the set and choose **Save set with … items**. The set stays on this device. Keep the source assets accessible. For campaign AI use **Copy set and fight** in the original map or **Bring a squad or fight** in AI encounters. Leave shared SparkLink assets out of the saved set.

Set the rotation and drag the saved set into a Workshop map. Review the destination assets and connections, then choose **Place with items** or **Place shapes only**. Use **Select last drop** on the new anchor to pick up its contents again. Undo reverses the placement as one edit. Save the destination project separately.

## Copy a door and its controls

In a CE campaign, place a door and a player-operated panel from **Asset Library**. Select the door in **Objects & gameplay → Inspector → Properties → Logic / Events**. Under **Position switch**, choose the panel. Keep space in front of the player start. Face the panel at eye height, walk up and press **Use**. A door can close again even when its opening switch worked.

To reuse a wired room, include the panel, door and trigger together in the saved set. Keep the connections when placing each copy. To change the panels together, open the donor map and return to the campaign. Select one panel and choose **Select matching objects**. In **Asset Library**, choose the open donor, filter to **Control terminals** and choose **Replace** on the new panel. Save and build. [Three-panel CE check](COMPATIBILITY_MATRIX.md#linked-switch-replacement-in-play).

For Firefight and Zombie Survival, select **Enemy spawn zones** in the volume set. Move and Join transform their centers, radii and facing. Copy adds disabled zones unless you choose waves. Only groups using selected zones in those waves switch to the copies. Other groups may gain explicit assignments to preserve their original zones. Use **Select last drop** to restore the placed rooms, items and enemy zones together. Zone edits refresh an existing unmodified generated round in the same Undo step. Check Firefight rules for a new or outdated round. Save the set with zones to reuse the layout in another survival map. The saved room carries zone positions, facing and radii. The destination keeps its own enemies and wave plan. Under **Enemy zones**, expand a wave to send individual groups to room zones. The same placement angle applies to the room, gameplay items and zones. Unused new zones start disabled. To omit zones but retain objects, clear **Include enemy zones**.

For a survival room, include its devices, triggers and pickups. In the destination choose **New round** and **New wave** for each original wave clear. You can copy individual pickups scheduled together in Map pickups. Include every target of a custom event to keep that event. Clear the connections checkbox to place the objects without the original schedule.

For a campaign garage, select the vehicle and use **Logic / Events → Garage door → Connect garage door**. Include the vehicle and its door together in the saved set. Each connected copy gets its own vehicle name. Transport roles and crew assignments remain in the source.

Select the door, its switch, the trigger areas and any other devices used by the same event. In the World Outliner choose **Copy**. Open the destination and choose **Paste…**. Leave **Keep connections and independent counters** checked. Review any omitted links before pasting. To copy only the objects, clear the checkbox.

In BSP Workshop, include those same items in the room selection, enable **Copy connections and independent counters** and choose **Copy set here**. The copies get independent bindings. The original door stays connected to its original controls.

Entry, exit, timer and variable events can carry delays, device position checks, power changes, position changes, counters, waits and Otherwise branches. Campaigns also support waiting for an area. Select every device and area sharing a counter. Each copy gets new counter names to keep puzzles independent. If any related rule needs an unselected object or unsupported action, the entire counter group stays behind. Custom scripts, native names and mission actions stay in the source. The saved-room check covered independent switches in a CE campaign. Cross-project switch paste and multiplayer activation remain open.

## Copy painted QuickForge terrain between maps

Select the terrain in QuickForge and press **Ctrl+C**. Switch to the destination QuickForge map and press **Ctrl+V**. Spark copies the heights, base surface and painted cells. Unpainted cells keep inheriting the base. If the original shader cannot be identified, choose a surface from this map before placing. Use **Ctrl+Shift+V** to choose replacements yourself, including when you want several painted surfaces to use the same material. Undo removes the paste as one edit.

## Choose materials before placing a saved room

In **Asset Library → Tunnel settings & saved volumes**, choose **Materials** beside a saved shape. Leave each surface on **Keep saved material** or select a material from the open map. Then drag the set into the viewport. A replacement skips importing the original shader for that surface, so you can use it when a source map is unavailable. Other surfaces that still reference that shader need the original source.

The choices apply to new drops of that shape. Click its **Materials** button again to clear them or choose **Reset to saved materials**. Existing rooms, the library copy and portal materials stay unchanged.

## Move a set or join rooms directly

**Attach a copy to the original** · Choose the rooms and gameplay items to copy. In **Join walls**, pick the wall of the copy, then choose a room marked **original (copy only)** and the wall it should meet. Check the opening width and the white outline of the original room. Choose **Copy set here**. This keeps the original in place. Check the geometry report for obstacles, other intersections and disconnected rooms.

**Source build only.** Open **Level editor → BSP Workshop**. Select a room, a passage or one of its faces. In **Asset Library → Tunnel settings & saved volumes**, open **Move, copy, join or save a set**.

1. Check the pieces that should travel together. The selected volume is the anchor. A freshly placed set, stairway or curved tunnel starts with its accompanying pieces selected. **Clear** keeps only the anchor. Fitted portals travel with their rooms. Check any loose portals you want to move too.
2. To take objects with the set, open **Gameplay items**. Choose **Select inside rooms** or find individual items by name. Automatic selection uses the center of each visible, unlocked item. It leaves items that also touch a stationary room for you to pick. Review **Selected only** before applying. Changing the set of rooms clears the item selection.
3. Choose **Move together** for a distance along each axis, a turn in degrees or a uniform size. **100%** keeps the current size. The center is at the base of the anchor. In the top view, dashes show the old position and yellow marks the moving portals. Choose **Apply to set** to move the originals or **Copy set here** to keep both.

   For a mixed AI spawner, choose its rooms first, then **Gameplay items → Include spawner**. This includes every enemy type, patrol and firing position in the group. Show and unlock any blocked points. To duplicate a populated campaign room, use **Select inside rooms** and then **Include whole squads** if shown. Include the rooms containing their patrol and firing points. Copies have independent squad names and spawn groups. To reuse an enabled campaign fight that starts when you enter an area, choose **Campaign fight to copy** and **Copy set and fight**. This includes its trigger areas and squads automatically. Select all their rooms and check the preview first. The new fight has its own objectives, reinforcements and destination. It ends with a checkpoint even if the original ends the mission. Timed sequences that require exclusive checkpoints cannot share them with another fight. Other rules, named vehicle links and transport signals stay with the originals. The saved volume library still stores geometry and portals only.
4. To place adjacent rooms without adding a corridor, choose **Join walls** instead. Leave the destination room unchecked. Pick the moving wall, the destination room and the wall it should meet. Spark turns the set, matches the bottom centers and overlaps the rooms by one eighth of a world unit. Use upright walls with level bottom edges.
5. Set **Height to check** to see the centered opening width through both room shapes. The measurement covers just the join. Solids, scenery and the rest of the route still need clearance checks. If a solid blocks the center, move it or cut an opening. Choose **Join set** to validate the edit. Undo and Redo act on the set together.
6. Only checked items travel with the rooms. Starts, scenery and AI keep their size. Trigger boxes resize with the room. Firing positions have no facing direction. When moving a squad between rooms, select its patrol and firing points too. Check the positions before building.
7. Choose **Save shapes only** for the room and checked portals. To reuse objects with the room, choose them under **Gameplay items**, then **Save set with … items**. Use **Save** to keep the whole project.

Use **Join source faces** for a new passage between stationary rooms. Use **BSP Connections** for imported levels. Direct joins work on editable Workshop volumes.

## Finish a passage

Choose **Passage materials** in **Join source faces** or **Tunnel settings & saved volumes**. Set the floor, walls and ceiling separately. Ceiling includes the arch. Leave any choice unchanged to use the original surface. These choices apply to new joins, corridors, tunnels and Forerunner halls. Saved shapes keep their existing materials.

To change an existing route, select its rooms and passage pieces under **Move, copy, join or save a set**, then **Apply passage materials to selected rooms**. Solid obstacles, cuts and special surfaces such as +sky are skipped. Resetting the choices affects future work. Use Undo to reverse an applied edit.

## Patrol a new passage

In a Workshop campaign, add a squad in the encounter editor. When joining rooms, use a fitted corridor, bend or return. Set the check width and height for the patrol, then pick **Squad patrol**. The first door is the selected wall unless you choose **Start at the other door**. Create the passage and patrol together. Both initial and return behavior become back-and-forth movement. Existing back-and-forth routes extend from their last point. Choose **Passage only** to leave orders unchanged.

The waypoints are editable copies. Review them in the encounter editor after changing geometry. The checks cover the passage and any link from a previous waypoint. In the encounter editor, open **Check route through rooms** and choose **Check route**. Spark checks each starting location to point 0, even on a single-point route. Select a blocked start to inspect it or choose **Add approach on map** and click floor positions in travel order. Press Esc and recheck. These new points apply to the whole squad. Check collision, random movement and actual AI navigation in play.

## Connect rooms around a corner

For a U-shaped route, select two upright walls facing the same way. Set **Return depth** to the distance the route extends beyond the farther wall. Leave more than half the passage width for each corner. Choose **Slope to the other floor** for rooms at different heights. The middle stays level. Review the route and choose **Create return passage**. A flat return uses three editable volumes and a sloped one uses five. Check actual clearance in playtest.

In **Level editor → BSP Workshop**, select a playable room and an upright face. Open **Join source faces** and choose the destination room and wall. Pick walls that point toward the same corner. For example, a north-facing wall can turn toward a west-facing wall on a room farther northeast.

1. Choose **Flat ceiling**, **Arched tunnel** or **Forerunner hall**. Enter the width and center height. Set **Headroom** to the height you need and **Clear width** to the space you need across the path. The line on the cross-section shows the usable span at that height. Choose **Widen to fit** to enlarge an opening that fits its walls. At the very top of an arch, raise the ceiling first. Spark shows the bend angle and distance. If the inside edge is too short, narrow the opening or move the rooms apart.
2. **Source build only.** For different floor heights, check **Slope to the other floor**. Spark fits two ramps and a flat turn using four editable volumes. Move the rooms farther apart to reduce the grade. Level bends still use two volumes.
3. Choose **Check path before joining**. Spark follows the center and sides of the proposed passage at your requested width and headroom, including a check for floor gaps. A reported section starts at the selected room and counts toward the destination. Spark also checks for solid objects across the full width and height of each straight section, including ramps. It accounts for openings cut into those objects. Spark checks for gaps across the route at the chosen floor depth. Spark checks whether the entire passage width and height fit inside the connected rooms. If a solid blocks the path, choose **Select blocking object** to switch to Move and adjust it. Choose **Return to passage** to reopen the same two walls and restore the squad and patrol direction. Check the path again before joining. Check steering room at corners in play.
4. Keep **Fit visibility portals at both ends** checked to separate the rooms. Select **Create connecting bend**. One Undo removes the whole connection and both portals together.
3. Save, then choose **Play** in QuickForge. Spark checks the compiled Custom Edition doorway outlines and both directions of visibility between the neighboring areas. For multiplayer vehicle placements, Spark also checks the vehicle, position, rotation, team and spawn rules in the compiled map. **Use Warthog opening** sizes the entrance. Test the turn itself in game.

For facing parallel walls, use **Fit passage to shared wall area** to access the slope and path controls. If Halo Tool supplies a supported error file for the current geometry, **Show last build errors in viewport** locates the problem even with build details collapsed.

## Arched branch acceptance

**Windows c8b3add2** · `node scripts/test-workspace-lifecycle-native.mjs --installed ce-workshop-branch` passed six checks in the installed app using an isolated library and real IPC. [Repeat the route in the editor](CREATOR_HANDOFF.md#fit-and-test-an-arched-side-road).

The test started from **Custom Blank Project** and dragged the multiplayer Warthog from a recovered CE kit. After saving and reopening, the creator controls duplicated Room B, moved the copy and joined its west wall to Room B’s north wall. **Arched tunnel** uses the same floor and crown outline as the tunnel shape. The full height of 4 leaves zero width at the crown. At 1.5 units of headroom, **Widen to fit** created a 10-unit span. Undo and Redo removed and restored the entire branch and both portal cuts. The project reopened with two 11-sided openings, a shared miter, four starts and the rotated vehicle.

**Play** ran H1A Tool and Invader, then started local Slayer on the matching CE609 cache. The editor checked four authored portal rings against the native map, required each adjacent pair to have visibility in both directions, and read back the scenario’s vehicle and starts. The compiled map had five visibility areas, four portals and 128 collision triangles. All 68 vertical probes found a floor, at least 2.995 units of open space and a ceiling, including probes 2.5 units either side of the centerline. These measurements sample the route. They do not certify the whole 10-unit opening at every height.

After the editor stopped its game, a separate private D3D11 client loaded the same cache. Automated movement, relative mouse and use inputs drove player `e2710002` into seat 0 of `e26f0000` at tick 90. The vehicle started at (28, 0, 0.421), turned east, then parked at (57.300, 21.685, 0.353) by tick 480. The same living player dismounted at tick 510, walked through the bend to B, then returned to C at tick 1830. No seat injection or teleport was used.

| Crossing | Warthog B → C | On foot C → B | On foot B → C |
| --- | --- | --- | --- |
| North opening, Y = 7.375 | 180–210 | 1170–1200 | 1320–1350 |
| East opening, X = 42.625 | 360–390 | 720–750 | 1770–1800 |

The numbers bracket each crossing in simulation ticks. The vehicle completed the outward turn. Pedestrian samples cover both directions. This one-BSP result does not establish a return drive through the arch, multiplayer, visual occlusion quality, retail MCC, independent BSP switching or human acceptance.

| Identity | SHA-256 |
| --- | --- |
| Installed Spark | `27bd52c9d05e2ec7cc9b11e30b133e7281ba56dc4f65729dafcebbcc613871f0` |
| Forerunner at test time | `18e16c1d41eef3c6365cf58c61b7d22ad959d9dbb0acc32831b8fdd4cdb7e9de` |
| Original Blood Gulch, unchanged | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| JMS | `4fe6ce7c26f4e0c9ecec15540eb725bbb5bcce48de0972dca69081b7c2084333` |
| Built and loaded map | `ad881d2c2f365cead2bd8eedf62dd356152e773310a132611f03af2cb708b75f` |
| Native cluster visibility data | `7f901950d1772967d1286bb5f5781d9e63004ce714da6fc2bb691add595da00d` |

The 238.65 s check peaked at 4,221 MiB of job commit. Minimum available RAM was 12,057 MiB and minimum commit headroom was 17,810 MiB. The desktop VRAM delta peaked at 365 MiB. The guarded session closed and removed its disposable files.

## Check before building

**Asset Library → Editing kit tags → Save & load** saves the whole current map before listing the selected folder. A pending folder change hides old kit results. If the save fails, check the folder and try again.

**BSP Workshop → Diagnostics** identifies separate corners that convert to the same Halo Tool coordinates. Use **Inspect** for each named volume to check the contact. If the pieces should be separate, move one and wait for the warning to clear. Intentional contact can be reviewed without blocking export. Native structure validation still runs at build time.

**Installed Windows a3e54716** · `node scripts/test-workspace-lifecycle-native.mjs --installed ce-workshop-preflight` passed 3/3 in an isolated desktop library with real IPC. **Save & load** saved the pending CE tags folder. The shelf resolved `vehicles/warthog/mp_warthog`, and the vehicle, two rooms, two portals and four starts survived reopening. The test added **Cover box 1** and **Cover box 2** with two distinct corners that coincide in JMS centimetres. Both **Inspect** buttons selected the named volume. Moving the second box to (30, 1, 2) cleared the warning. Saved project readback confirmed that position and the unchanged vehicle. The source CE Blood Gulch hash remained `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c`.

The check took 97.90 s. Peak job commit was 3,802 MiB. Minimum available RAM was 12,522 MiB and minimum commit headroom was 18,935 MiB. Whole-desktop free VRAM fell by at most 374 MiB. QA disposed of the workspace. The runtime on disk was `18e16c1d41eef3c6365cf58c61b7d22ad959d9dbb0acc32831b8fdd4cdb7e9de`. This check stopped before compilation or game launch. The earlier driving result below remains tied to its own binaries.

## Installed doorway and driving check

Windows **2ade1d09fb1a229d39b652a269337ddebb719e9d** passed all six checks in `node scripts/test-workspace-lifecycle-native.mjs --installed ce-workshop-drive`. The test used desktop controls with an isolated library, recovered CE tags from a preserved Blood Gulch copy, H1A Tool, Invader and installed Forerunner. This is automated local gameplay in one CE609 BSP.

* The editor started with **Custom Blank Project** and added two rooms and a straight corridor. The test placed the MP Warthog from the saved kit, added two doorways and reopened the map. A third room connected to Room B with a 90° bend, 4 × 3 opening, two 16-unit legs and two more fitted portals. Undo removed both legs and cuts together. Redo, Save and reopen restored the same geometry, vehicle and four starts.
* **Play** compiled and launched Slayer. The map matched the build SHA-256. The CE reader checked the four portal outlines and distinct adjacent clusters, vehicle identity, pose, team and flags. The collision mesh had 86 triangles. Twenty vertical probes along the road and around the bend found the floor and at least 3 units of clearance. The side bend has geometry checks only.
* Normal movement and use inputs in a second isolated session on the identical cache took player `e2710002` from a healthy spawn at (5.070, 2.260, 0) to seat 0 of `e26f0000` at tick 90. No forced seat assignment. The same player dismounted after reversing and walked out and back.

| Travel | First opening X = 8 | Second opening X = 20 | Return X = 20 | Return X = 8 |
| --- | --- | --- | --- | --- |
| Warthog at Y = 0 | 150–180 | 210–240 | 420–450 | 540–570 |
| On foot at Y = 0.916 | 720–750 | 900–930 | 990–1020 | 1170–1200 |

Ranges bracket the crossing in native ticks. Vehicle X reached 32.950 and returned to 4.687. Walking reached 22.499 and returned to 6.875. This proves the sampled lanes. The bend itself, multiplayer, visibility culling, stock MCC and independent BSP transitions have separate acceptance requirements.

The first setup attempt searched an unsaved kit. Saving enabled the vehicle shelf. A start within 0.61 units of the truck yielded no confirmed live player. The passing run moved starts to Y = 2.20 or 2.26. The test then authored a failing revision with two boxes whose separate edges coincide after conversion to JMS centimeters. The failed job returned its own WRL with two error segments. The test opened the overlay from collapsed build controls. Moving the box hid the stale result. The last good map hash remained unchanged.

| Identity | SHA-256 |
| --- | --- |
| Spark | `ae0ba573923da386738aa351cb85dd69e3b04404e125e4645551778da6bad413` |
| Forerunner | `2e425665768fbb03b2b4038aef07f44422853e6f283533dc390e5d6057bbb692` |
| Original Blood Gulch | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| Saved source | `2c946d020ada34e91d73527976d54867106730f3c6ab72925762c9f42b0a02d5` |
| Playable JMS | `695a8a0a29abc624f1c89cfda5dceac804f3c49884315a915f6a921f0c9d4459` |
| Loaded map | `3bae90f5f12dc3ff5e29dec228c05b47d4c55224c689f1d520678c12c5a0a1b1` |
| Failed revision JMS | `02af76193f3a56cd0d570afff487d00383c01badcd55dc868b40bda19104ed38` |

The updater and startup took 395.51 seconds with a peak commit of 3,930 MiB. Installed acceptance took 254.43 seconds with a peak commit of 4,506 MiB. Free RAM stayed at or above 11,980 MiB and commit headroom at or above 17,793 MiB. The sampled desktop VRAM decrease peaked at 342 MiB. The guard disposed of the private maps, test profiles and other temporary output.

## Join rooms with an arch

In **Level editor → BSP Workshop**, select the first wall under **Source face**, open **Join source faces** and select an opposing wall. Enable **Fit passage to shared wall area**. Set **Passage shape → Arched tunnel** or **Forerunner hall**. Height is measured at the crown. Check the displayed height where the sides start narrowing. Use **Diagonal passage between wall centers** for offset rooms and **Slope to the other floor** if elevations differ. Enable **Fit visibility portals at both ends**, then **Create connecting corridor**.

Installed 8bf2a464 joined Room A to Room B at Y +12, Z −1 with a four-unit wide, three-unit tall arch. Undo and Redo restored the corridor and both 11-point portals. Save, reopen, pistol placement and native CE609 compilation produced 80 collision triangles. In a private Forerunner D3D11 session the player walked from (7, −1, 0) at tick 30 through (14.307, 6.307, −0.525) at tick 270 to (22.246, 14.251, −1) at tick 420. The peak observed desktop VRAM change was 212 MiB. Cache SHA-256 9c3c3871017f1cfaf08d1efb81f3570c142a94d12a3a0d21132068297f245cb5. The Forerunner hall profile passed geometry tests only. Vehicle traversal and visibility culling remain unverified on these shapes.

## Connect offset rooms at different heights

Open **Level editor → BSP Workshop**. Select a room, choose an upright **Source face**, then open **Join source faces**. Select the second room and the opposing parallel wall. Turn on **Fit passage to shared wall area → Diagonal passage between wall centers**. Set the width you need across the path. Spark widens the openings where the passage meets the walls at an angle. If the openings do not fit, reduce the width or extend the walls.

Turn on **Slope to the other floor** and **Fit visibility portals at both ends**, then choose **Create connecting corridor**. The connection and both portals undo together. Save and reopen before **Objects & gameplay → Build map** with your configured target.

### Installed diagonal crossing

Windows Latest 37fc4dff. In a new Custom Edition project, the packaged test removed the starter ramp and corridor, moved Room B by Y +12 and Z −1, then joined the walls at X 8 and X 20. The walls shared no usable width. The four-unit path needed 5.66-unit openings. Undo, Redo, saving both fitted portal polygons, reopening, CE source recovery, pistol placement and native compilation passed. The CE609 cache contained 52 collision triangles, four starts facing 45° and the pistol pickup.

In a private 640 × 480 D3D11 local match capped at 30 FPS, forward input from the start left the first player stationary. Starting input after 10 seconds on the new build produced this crossing. No teleport was used. Peak desktop VRAM change was 311 MiB.

| Tick | X | Y | Z |
|---|---|---|---|
| 210 | 7.977 | −0.023 | 0 |
| 330 | 14.330 | 6.330 | −0.527 |
| 480 | 22.268 | 14.274 | −1 |

This verifies on-foot collision in one BSP. Vehicle clearance, multiplayer agreement, portal culling and regional switches need separate evidence. Temporary QA data was removed.

| Artifact | SHA-256 |
|---|---|
| Spark | 1fbd5aba8e904177b87c9abec92c3e5a41acffc2847f13ef1bfaa8895cd91ac6 |
| Temporary NSIS | e3b2202aa6dfc904c789f33eabd467a5ebd7e9bcc5aa4e6038edd57a1ccd6064 |
| CE map traversed | 7bf2d814e8b47ecbd0b7a8ecbfd6460ea115e55f0b287ef72814da461c672d4d |
| Forerunner | 121dfc16a255b255ee603b17cd72e9941c97239804f8eaefcff7d72b464289b1 |

## Connected room lighting revisions

Windows Spark `6923e527c046ff2e85b48ae03432610a9ef7ce93` ran the installed two-room workflow with **SPARK_KIT_PASSAGE=1** and **SPARK_KIT_LIGHTING=1** in the existing release smoke test. Two portals, four edited starts, an editing-kit pistol and the corrected Blood Gulch sky and surface were saved and reopened. The first Draft bake used Sunset. After reopening, the test cleared the sky, saved, verified the old bake request was gone, used Undo, previewed Night, restored Sunset, saved Final quality and switched back to Draft through the build panel. The Night bake created a distinct cache and left the first file unchanged.

Forerunner `df026e5321baaf70314451ab2cf3869e9ecc1ad21d4967871ea3bf5c89275a1a` ran the two caches sequentially in isolated local Slayer on D3D11 at 640 × 480 and 30 FPS. Both passed native frame checks at frames 240, 480 and 720. The gameplay BSP capture reported one material reference per page and no missing lightmap UVs. The largest sampled drop in desktop free VRAM across the editor and game checks was 356 MiB. Test data was disposed.

| Preset | CE 609 cache SHA-256 |
| --- | --- |
| Sunset | `3dedc7983d521f39e72e5015428c3a8f4934ac3f94919f7190d31bae8e37e6b0` |
| Night | `60299f690b071488e4fb41836393f86c0849f3123251300c7e227160c33fbf33` |

| Preset | Bitmap and page | Size | Nonblack pixels | Mean luma | Decoded RGBA8 SHA-256 |
| --- | --- | --- | --- | --- | --- |
| sunset | e2840110-0 | 64 × 64 | 4096 | 119.82 | `08bd97738c6ae54030f06ff95455a6f2f26ce116f4e1841b75b6448e269457e8` |
| sunset | e2840110-1 | 64 × 32 | 2048 | 111.46 | `f3c4c5d75edd7acd489ecbd1200e659c1dd3ef2cbcd58ad3b01d815089dba2e0` |
| sunset | e2840110-2 | 32 × 32 | 1024 | 121.55 | `116c2410aa2e2155ba52613536ac5b2329255c4d2958a4420946c68b6ed902b1` |
| night | e2840110-0 | 64 × 32 | 2048 | 103.26 | `8f3b81ce698a4a58d0db61728700fe109c5fe10c05c94a5d1dedf2281bbc8850` |
| night | e2840110-1 | 32 × 32 | 1024 | 82.28 | `9403accb4d125bdd7886e934acff68a73c4b6060f8b06c5700b7af156d2e7a12` |
| night | e2840110-2 | 16 × 16 | 256 | 88.80 | `d78e7036020ef5f3d2b38b89f1a76ef71860c91a49fc14ed82c1fd22f03fdf95` |

Luma uses 0.2126 R + 0.7152 G + 0.0722 B on decoded bytes, excluding black pixels. All pixels were nonblack. The page layouts and spawn cameras differed. This measures native Tool radiosity output and runtime decoding. GPU generation, visual parity, peer sessions, multiple skies and MCC require separate evidence.

## Rendered Custom Edition traversal

### Offset sloped passage in Forerunner

Windows Latest `992f90e024b14cf37953526b3a4486dac444e490` created a Custom Edition multiplayer project through **Level editor → BSP Workshop → Two rooms + corridor + ramp**. The installed check removed the ramp, clipped Room B, removed the starter corridor and lowered Room B one unit. It joined the facing walls with **Fit passage to shared wall area**, **Slope to the other floor** and both visibility portals. Undo and Redo restored the connection. **Scale → Y = 1.5** and **Position → Y = 1** widened the passage to Y −2 through 4.

The test used four starts facing +X, the editing-kit pistol and a multiplayer Warthog at (5, 0, 0.5). Save, reopen and **Build map** produced one CE 609 map with 56 collision triangles. Two sequential private local Slayer runs used that same map with held forward input at 640 × 480, D3D11, 30 FPS cap. Each produced complete native frames 240, 480 and 720.

| Route | Room A | Sloped passage | Room B |
| --- | --- | --- | --- |
| Walk at Y 2.5 | Tick 30, X 7.349, Z 0 | Tick 120, X 14.078, Z −0.506 | Tick 210, X 20.791, Z −1 |
| Warthog at Y 0 | Tick 180, X 5.806, Z 0.354 | Tick 240, X 13.831, Z −0.130 | Tick 270, X 20.938, Z −0.676 |

The native test assigned the driver seat. This verifies local off-center driving and walking through a sloped connection within one BSP. Normal boarding, peer agreement, visibility culling, other lanes and separate BSP transitions remain unverified here. Peak desktop VRAM change was 362 MiB. The temporary workspace was disposed.

- CE map SHA-256 `4a80db57eee53f6a67ce2165375c1754bf12718ed2d0dd8e0983eabc32999958`
- Forerunner SHA-256 `05edebff9cc7c1b8d59ba2d900b14f3141832c3be6200074b803d6924ca152ff`
- Original Blood Gulch SHA-256 `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` unchanged

### Earlier flat corridor and ramp checks

The installed editor created the two-room example with portals at X 8 and 20, added editing-kit assets, saved, reopened, compiled a CE 609 cache and read back the starts and pickup. Forerunner ran the fresh cache in a private D3D11 local Slayer match at 640 × 480 capped at 30 FPS. The test used held forward input and sampled the native player log every 30 ticks. Source hashes matched after testing. Temporary test data was disposed.

| Installed Spark | Route | Native observations |
| --- | --- | --- |
| 255a744f | Foot, Y −1 | X 7.374 → 9.624 at ticks 60–90, X 18.624 → 20.874 at 210–240. Reached X 35.8 at tick 450 and stayed there through tick 690. |
| 9a468f49 | Warthog, Y 0 | Driver seat assigned by the native test at X 5. Riding at X 6.849, 10.736, 16.891 and 24.268 at ticks 180–270. Stopped near X 34.934, dismounted in Room B by tick 570. Sampled desktop free VRAM dropped by up to 387 MiB. |
| 9a468f49 | Ramp, X −1, facing 90° | At ticks 30, 60, 90, 120 and 150 respectively, (Y, Z) was (−2.876, 0), (−0.913, 0.567), (0.896, 1.472), (3.072, 0.727), (5.322, 0). |

Forerunner SHA-256 for the walking and ramp checks was `da06954f6ac94d5fb9dc41304c82cd510207bb06cfa1bce1fe84a987b7340a9a`. The foot cache was `f1c7171cb7afd38d366db7227805a5cbcb9fcd544a58d0c54221215dac5fc540` and ramp cache `d5c4a23bd020801f06e891b9ebcf8bfafce8ed4a2e377a590f2a82f924c6bda0`. The vehicle run checked the staged hashes but its exact cache digest was lost to console truncation. The run confirms driving through the opening, leaving normal boarding, off-center clearance, peer synchronization, other renderers and imported region transitions open.

## Fit a corridor and blend a terrain edge

**Inside one BSP.** Start with two playable rooms in Level editor → BSP Workshop. Select the first room, choose a wall under **Source face**, then open **Join source faces**. Pick the second room and its opposing wall. For unequal or offset walls, select **Fit passage to shared wall area**. Set width and height or choose **Use Warthog opening · 6 × 4**. Click **Create connecting corridor**. The corridor inherits the first wall’s material and overlaps each room by 0.125 world units. Use **Diagonal passage between wall centers** if there is no shared width. Select **Slope to the other floor** for different elevations. The preset sizes the opening only. Check approaches and turns in game.

Select the corridor’s **end** face. Choose **Fit passage portal**, set the position inside the passage, then **Place fitted portal**. Save and reopen before **Build & check playtest**. This portal divides visibility within one BSP. Use **BSP Connections** for separate imported regions.

**Terrain tiles.** In Level editor select an unlocked terrain tile in World Outliner. In the sculpt controls set **Terrain brush radius**. When a neighboring tile has a mismatched border, choose **Blend** beside its name. The selected border takes the neighbor’s heights. The correction fades inward across the radius in grid cells. Radius zero affects the edge only. The neighbor can stay locked. Ctrl+Z reverses the blend.

### Join a turned terrain tile

Open **Level editor → QuickForge → World Outliner**, select a terrain tile and open **Inspector → Properties → Terrain sculpt**.

1. Use **Extend terrain** to grow from an edge. Directions follow the tile's rotation. For an existing neighbor, move one full edge next to the other. Both tiles must be level, with the same base elevation and thickness. Their depths away from the join may differ. Spark keeps walls at partial edges and ambiguous overlaps.
2. Use **Refine terrain** to add detail across matching tiles. On mixed grids, Spark offers the smallest common subdivision that retains all original samples, up to 32 cells per side. Unlock any tiles that need more cells. If the grids already match, the button doubles their resolution when possible.
3. Choose **Blend** to take a neighbor's heights, or **Stitch connected terrain** to reconcile all touching edges. A joined border carries brush strokes onto the next tile. **Smooth** samples both slopes once at a shared point. Reduce the radius or unlock a neighboring tile if the stroke would change locked terrain.
4. Use **Align starts to terrain** where available, save, and choose **Play** to compile and enter the map.

This edits authored terrain. Use **BSP Connections** for imported levels. The terrain controls do not cut openings in imported collision.

For the 1a745bfd compilation and movement results see [Creator handoff](CREATOR_HANDOFF.md). In the guarded desktop test, SPARK_FITTED_PASSAGE=1 selects the replacement passage workflow and saves the reopened source as passage.json in the test directory. The opt-in compile_fitted_workshop_passage test accepts that document at the guarded output root, with SPARK_PASSAGE_KIT, SPARK_PASSAGE_TAGS and SPARK_PASSAGE_INVADER pointing to the matching kit, CE source and Invader respectively.

## Existing workflow notes

The current [demo workflows](DEMO_WORKFLOWS.md) add named volumes, explicit Room/Corridor/Ramp drawing, nearest-source-face picking, face/edge/vertex axes, matching-face corridor joins and opt-in world-distance UV tiling through the same source/compiler pipeline. Use **Learning center → Guides**, or **Build the demos · step by step** inside the Workshop. The historical evidence below retains its original scope; newer C63 human door acceptance is recorded separately in [C63](CONTINUATION_63_NATIVE_LOGIC.md).

[C57](CONTINUATION_57_MEGAWORLD.md) adds direct source-face selection from Objects & gameplay into these existing tools, with native wall-extrusion/build/Undo acceptance. Its compiled Timberland–Sidewinder route and portal/start diagnostics retain a separate, still-pending two-way player gate. General imported-landscape reconstruction remains open.

The [C43 continuation](CONTINUATION_43_ENGINEERING.md) adds an original BSP Atlas inside the properties panel and a reviewed native CE two-region assembly path. The new connected world compiles and loads on a private server; its physical two-way player walkthrough remains pending. The four-view/source workflow below remains in place.

This continuation extends committed C39 (`2155ae1`) in the existing isolated local `master` worktree. It adds source brush construction to the Level Editor. It does not replace QuickForge, native tag editing, the BSP combiner, external editors, or the preserved direct compiled-map prototype.

The source/editor and MCC native compilation milestones are verified. **The original MCC player walkthrough is pending. The complete playable-editor milestone is not accepted yet.**

| Phase | Current evidence |
| --- | --- |
| A: editor/source | Implemented and native-UI tested within the documented convex-brush scope |
| B: operations/validation | Initial room/corridor/solid, extrusion, axis clipping and per-face UV/material scope tested; advanced operations remain open |
| C: native builds | MCC/H1A structure and cache verified; independent clusters/portals/texture readback passed; tested corrected-source CE v609 build now passes |
| D. Player validation | Standalone walkthrough remains separate. The [CE arched branch](#arched-branch-acceptance) passed local D3D11 driving and walking. [MCC cache traversal](#forerunner-traversal) used Forerunner. |
| E: existing maps | Preserved as separate unfinished interoperability work |

Implementation files: `crates/spark-core/src/bsp_workshop.rs` owns source validation, booleans and provenance; `quickforge.rs` and `forge_build.rs` extend the existing exporter/compiler and verified playtest path. `src/bspWorkshop.ts`, `components/BspWorkshop.tsx` and `bspWorkshop.css` implement source operations and views. `useWorkshopTextures.ts` uses the existing verified bitmap bridge. `QuickForge.tsx`, `ForgeViewport.tsx`, `sourcePreflight.ts`, `forge.ts`, `App.tsx` and `projectMutation.ts` integrate the editor, WRL, types, preflight and history lease. Tests live in `src/bspWorkshop.test.ts`, `crates/spark-core/tests/bsp_workshop.rs`, the two `qa_bsp_workshop*` examples and `scripts/test-bsp-workshop-native.mjs`.

## Use it

1. Open a QuickForge source project in Level Editor and choose **BSP Workshop**.
2. Convert an existing room/box/ramp source, or choose **Two rooms + corridor + ramp**. Starting the example replaces that document's geometry as one Undo step while retaining authored placements, starts, objectives and game mode. Save another project copy to retain both layouts.
3. Use the four linked views. Room draws playable air; Solid draws geometry that removes air. Overlap a corridor into adjoining rooms to remove the internal walls. Middle-drag pans an orthographic view; wheel zooms. Drag the dividers, or maximize one view and restore the layout.
4. Select a volume and use Move, Rotate, Scale, precise fields, or supported vertex/edge/face drags. Choose a source face for extrusion, material assignment and UV controls. Clip keeps one side of a local axis plane and creates a closing cap. In Select or Move, drag the colored movement axes in any of the four views. Top offers X/Y, Front X/Z and Side Y/Z; their center handles move in that view’s plane. Focus an orthographic handle and use arrow keys to nudge; Shift uses fine steps. Choose **Snap to floor** or press **End** outside text fields to settle the selected volume onto supporting collision. The current evaluated collision excludes the selected volume and portal faces; structural contact is exact, without a clearance gap. No support produces an explanation rather than an invented ground plane. A completed drag or snap is one Undo action. You can save while the clearance check runs. The save waits for the accepted edit.
5. In **Halo material paths & player starts**, assign real shader and sky tags from your matching editing kit. An imported map can supply an exact matching shader/bitmap preview. The preview does not replace the editable shader dependencies required by Halo Tool.
6. Review **Diagnostics**. Disconnected rooms and unsafe starts can be saved while laying out the level, but block native export. Invalid topology/boolean operations refuse the edit. Undo returns to the previous source.
7. Save, then use the existing **Export JMS sources** or **Build & check playtest** controls below the Workshop. Configure the matching kit, source tags and Invader through existing project settings. Every build stages a new owned job and retains logs, source/tool hashes, original source, previous builds and compiler WRL files.

The doorway portal control authors exact quads for the example's openings at X=8 and X=20. Both compile into real portals; the editor does not invent PVS from zone boxes. General portal drawing, arbitrary material symbols and richer surface metadata remain work to do.

Use **Shapes → Arched tunnel** for a passage or **Shapes → Cavern** for a rounded chamber. Both have flat floors. Drag the shape into the viewport and overlap it with the adjoining editable room or passage at floor height. The build opens the shared wall while retaining each source brush for later edits.

Construction checks the source geometry before applying a connection. A combined merge rejects intersecting playable regions unless the plan uses the explicit terrain seam workflow. Tunnel bends that fold inward must be widened along the route or reduced in width. Native export also stops if the overlap check cannot finish within its geometry budget.

In Construction, use **Edit a compiled connector** to reopen a supported inherited MCC13 crossing. Move an interior bend in the viewport or enter its coordinates. Spark keeps the original landings fixed, checks the revised route, and adds the recut to project history only when clearance passes. Save waits for that check. Build the updated connection and playtest the result to verify the crossing.

## Source and geometry

The optional `quickForge.workshop` version-1 section lives inside the existing project document. Existing documents omit the field and retain their serialized shape. Derived meshes are regenerated; they are not substituted for editable source or sold as a new Halo format.

Each convex brush retains stable brush/face IDs, vertex topology, role, position, rotation, scale, face materials and UV tiling/offset/rotation. Source volumes are unioned; solid volumes are subtracted using the existing Manifold dependency. The generated boundary faces point into the playable region. Native JMS 8200 export retains exact source-face/material associations and interpolated UVs through booleans. The existing exporter performs the 100× Halo source-unit conversion.

Source bounds, positive scale, finite values, convexity, face planarity/winding, manifold edges, material identity, UV bounds, degenerate/short edges, duplicate portals and full-length portal edge seals are checked. Preview and export also reject solid structure that intersects the inside of a portal. Move the portal or clear the passage, then validate again. Output receives the existing independent mesh audit. Limits are 64 source brushes, 128 vertices/faces per brush, 32 portals, 64 materials and 32,000 output triangles. Disconnected playable spaces block export. Enclosed solid collision can remain detached from the room walls. In a QuickForge project with a legacy hollow cave, use **BSP Workshop → Use current QuickForge geometry** to convert the editable shell. It must fit fully inside a room. The conversion keeps the open bore and refuses shells that would be clipped by the room boundary. Geometric diagnostics select the relevant source brush; Tool WRL overlays remain tied to their source revision. Proximity suggestions do not become exact compiler-face attribution.

The renderer batches generated triangles by material and retains triangle-to-source-face picking. Gizmos use the brush centre and matching Z-up transforms. Perspective camera state, orthographic pan/zoom, splits, tool/selection and maximization persist locally per project. The existing anti-aliasing and resolution-scale controls apply. Only exact source-map shaders and verified bounded bitmap batches supply texture previews; missing images remain material colours.

### Build a passage and continue into a connected world

- Open **BSP Workshop** in a new Level Editor project. Draw rooms and join them with a corridor, ramp or arched tunnel. In an empty project, **Start with terrain** starts a sculptable QuickForge tile. Use Workshop volumes for enclosed passages and cutouts.
- Select the passage and one end face. Choose **Fit passage portal**, move the preview along the passage and choose **Place fitted portal**. A fitted portal must reach the passage rim without crossing another wall or obstruction. The portal divides lighting and visibility within one BSP.
- Pick a face and choose **Sample surface** to use its material. Turn on **Paint faces** and click the faces to change. **Show slopes** highlights grades up to 25%, from 25–35%, and above 35%. Use Construction’s collision and vehicle-clearance reports for the route itself.
- Save and choose **Build & check playtest** with an editing kit and matching editable Halo tags configured. After validation, **Connect this build** opens the compiled copy in the Level Editor with Construction ready. Use Construction to join neighboring maps or retain separate BSPs and author the supported reciprocal scenario switches. Run the native switch-floor and clearance checks on the compiled route.
- For supported headset controls, use **Objects & gameplay**, enter VR editing and aim the BSP tool at a Workshop face. The controller panel offers face movement, extrusion, portal placement at the passage midpoint, face material, history and Save. Use the desktop Workshop to adjust the portal position and use Construction to author or inspect scenario switches.

## Transactions and preservation

Every accepted operation enters the existing project history as one edit. A local project lease prevents keyboard/toolbar Undo from racing a geometry gesture or asynchronous validation, including commits triggered by blurring a numeric field. Changed source cancels a stale result. Closing the workspace releases the lease and prevents a late commit. Build/export preflight waits for the geometry operation and current preview/report.

Manual saves, existing autosave/snapshot mechanisms and isolated compiler jobs retain the project and earlier artifacts. A failed export does not overwrite the previous-good JMS. Save/reopen and invalid-operation recovery were tested. Workshop-specific hard power-loss/crash acceptance has not been performed.

Native admitted source is not converted by the Workshop controls. Workshop mutations in a connected shared session are disabled in the interface; Workshop synchronization is not a new C39 acceptance claim. C38 Baboon/Invader reconciliation, native integrity gates, typed shared transactions and compiler preparation stay in place. No raw binary patch transport or remote tool execution was added.

## Exact acceptance

[Machine-readable evidence](fixtures/bsp-workshop-native.json) records the tested executable, source, JMS and cache hashes.

- Real Windows Spark/WebView process, fresh private library, actual native IPC and GPU: four views, maximize/restore, drawing a source volume, transform Undo/Redo, clipping, corrupt topology refusal and save/reopen passed. No mesh/IPC mocks supplied the native acceptance.
- The same GUI test assigned legal SDK material/sky paths, authored two portals and ran the production build from the interface. H1A Tool structure, scenario configuration, radiosity, cache compilation and native format/CRC checks passed. The build took **14.275 seconds** on this machine; this is a small warm local build, not a general performance promise.
- That GUI-built cache was imported as a separate source and its exact shader bitmap was decoded and rendered back in the Workshop. This proves the tested texture route, not full shader/lighting parity.
- A separate CLI build of the same layout passed. Its JMS hash matches the GUI build. Independent Invader readback of **both** generated BSP tags reported **three clusters and two cluster portals**.
- Standalone initially exposed the native filename-length assertion. The verified-playtest helper now keeps the existing temporary short content alias alive for the whole game process. Standalone remained responding and logged the scenario’s netgame validation. No rendered game frame or player movement was verified. The user deferred the player walkthrough; traversal/material acceptance remains unverified; retail MCC cache loading is also untested.
- Original-input CE negative result, retained: the separately extracted owned cache produced the structure but **failed** the final Invader cache build: `ActorVariant::grenade_type is out of range (28786 >= 4)` in `vehicles/warthog/warthog gunner.actor_variant`. The extracted input and staged tag have the same SHA-256. The Workshop did not change that dependency. Subsequent lens-flare/effect failures are also retained. The new [explicit corrected-source recovery](CE_SOURCE_RECOVERY.md) preserves these originals and changes seven fields in a separate copy; that copy passes the CE build. It is not lossless and does not change this historical failed result.

Regression results: **531 Rust tests passed, seven existing opt-in tests ignored; 234 frontend tests passed in 49 files; 59 offline scripts passed; TypeScript and the Windows release build passed.** All 88 browser interaction/IPC-contract regressions also passed. Native tests remain distinct from browser IPC-contract tests and historical C39 three-process acceptance.

All **146** inventoried files in the separate unfinished root checkout were rehashed unchanged. C35–C40 history and the direct compiled-map research remain intact. No original game cache, SDK master tag tree or external tool was modified or bundled into public artifacts. Runtime diagnostic logs are separate from source tags.

## Still open

- Actual player movement through both doorways, floor support, ramp traversal and material inspection; then retail MCC cache acceptance and an independently validated Custom Edition build/playtest.
- General portal drawing, face deletion/merge, arbitrary clip planes, concave source editing, source material symbols and full surface metadata.
- Original JMS import and honest reconstructed/source-backed editing of existing BSPs; metadata/detail/environment reconciliation when recompilation remaps surfaces or clusters.
- General BSP-combiner interoperability and larger-scene performance acceptance. Workshop object placement and bounded native custom scenery now pass the [connected-source acceptance](WORKBENCH_INTEGRATION.md).
- Workshop shared editing admission, dedicated crash/power-loss testing, complete render/audio parity, live BSP replacement and game-peer replication.
- **Direct compiled-map editing remains a separate open workflow. Native loose-tag and Workshop builds do not complete it.**

The [integration follow-through](WORKBENCH_INTEGRATION.md) adds shared object/geometry views, native OBJ scenery and floor/history/recovery tests. [Reviewed CE source recovery](CE_SOURCE_RECOVERY.md) adds a bounded corrected-source CE build and imported-object stacking. Earlier results above remain historical evidence; exact new regressions are recorded with the newer fixture.

## Repeat the native checks

`node scripts/test-bsp-workshop-native.mjs <built Spark.exe> <fresh acceptance root> [H1A kit source-tags Invader]` uses a real private desktop process. The optional tool paths enable the full GUI build and compiled-texture readback. Set `SPARK_VISUAL_PORTAL_ACCEPTANCE=1` to start from the blank editor, fit a passage portal and compile CE609 through the desktop controls. Use matching editable CE tags. Set `SPARK_VISUAL_RECOVER_CE_SOURCE=1` only for the exact owned extraction supported by [stock CE source recovery](CE_SOURCE_RECOVERY.md). Set `SPARK_QA_FLOOR_SNAP=1` for the desktop ground-placement check. The isolated Windows build `a0141f05` moved a real Workshop ramp from Z=1 to its supporting collision at Z=0.5. Save readback recorded the new position. Undo and Redo restored the raised and landed positions, and the reopened project retained the expected geometry. The earlier Windows portal test found a 300-character dependency filename under the recovered library. Invader could open the original and the identical corrected-tree file with a Windows extended-length path. The compiler now uses the same canonical root for dependency validation and Invader’s lookup.

`node scripts/cargo.mjs run -p spark-core --example qa_bsp_workshop --locked -- <H1A kit> <owned tags> <Invader> <fresh acceptance directory>` runs the production compiler. `--ce` selects the separate reviewed CE-source profile; it does not suppress incompatibilities.

On Windows, `qa_bsp_workshop_playtest <acceptance.json> <H1A kit>` verifies source/build identities and runs Standalone until the game is closed. A running helper should be copied outside the Cargo output before launching another compilation, because Windows locks its executable. A successful launch or exit does not record a walkthrough pass.

Technical references: [JMS](https://c20.reclaimers.net/general/source-data/jms/), [Halo materials](https://c20.reclaimers.net/h1/source-data/h1-materials/), [portals](https://c20.reclaimers.net/h1/guides/levels/portals-and-clusters/), [box-level workflow](https://c20.reclaimers.net/h1/guides/levels/box-level/), [Standalone boundaries](https://c20.reclaimers.net/h1/h1-ek/h1-standalone-build/), [Hammer++ inspiration](https://ficool2.github.io/HammerPlusPlus-Website/features.html).

## Windows fitted-passage fixture

The real desktop test started from a blank project, created the two rooms and corridor with the Workshop preset, and fitted a portal at X 13.86. Undo, Redo, Save and reopening preserved the geometry and portal. The ordinary native build produced Halo CE609 with collision and baked lightmaps. **Connect this build** opened the compiled copy in Construction.

The fixture used Spark's reviewed CE recovery on a separate, short-path copy of owned Blood Gulch tags. Forerunner loaded the exact cache in private local OpenGL Slayer, spawned the player at (32, 4, 0) at full health and shields, and rendered frames through the session. Full traversal of this layout, occupied vehicle clearance and physical VR remain open.

- Windows editor SHA-256 `3b2f8b5e7ac3504438eb40cb593018cb7a98626de68ba31cc39ef4271e8e356a`
- Fitted-portal JMS SHA-256 `f52c0a925d0ae5c537ee4d772c1e59ba3672b036f7728aa2028c6e2cd056f7ae`
- CE609 cache SHA-256 `069cd7aa852754fa3fc2c014d331bfa74dbb383369d53f5307dd12cb007ef013`
- Forerunner SHA-256 `999178dd5ece3ddbe4f3caf43a98dd389a38da2afdc727466aef54fdffe092f3`

## Forerunner traversal

MCC13 `a45ec56fe48d3501ac196e310e2c985a87aa451bbd20fcba21340a0e48f9c43d` rebuilt the existing combined doorway, tunnel and cavern from the Windows editor using the installed H1A tools and owned SDK tags. Save/reopen, Invader CRC, 12 bidirectional seam rays and 99 floor samples passed.

Forerunner `999178dd5ece3ddbe4f3caf43a98dd389a38da2afdc727466aef54fdffe092f3` ran the exact cache in an isolated Slayer match. The player used ordinary movement keys from a native spawn and crossed the cavern entrance at tick 270, the doorway at tick 1620 and the arched tunnel at tick 2250. Crossing samples stayed at floor height with full health and shields. The last sample was inside the tunnel at (0.596, 10, 0) at tick 2340. This covers infantry on that layout. Wider vehicle, co-op and stock donor BSP edits have separate acceptance gates.

This is the historical MCC13 run. Its disposable walk receipt is no longer present. The [creator handoff](CREATOR_HANDOFF.md) records a separate pass on the same cache.
