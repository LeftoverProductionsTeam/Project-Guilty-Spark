# Spark creator handoff

**Replace an older local MCC package.** Close MCC and save your edits. In **Build & playtest**, validate the revised build first. Under **Local MCC package**, choose **Update local package**. Spark checks the new copy before replacing the old one. **Remove owned package** uninstalls the local copy and keeps your project and saved builds. When the folder is empty, **Disconnect empty folder from MCC** removes its registration. Installing a package reconnects it. If a valid installed package loses its registration, choose **Refresh checks**, then **Reconnect package to MCC**. If Spark reports changed files, preserve your edits separately and restore the original package contents before retrying. Use **Refresh checks** after correcting the files.

**Open a moved project.** In File, choose **Export project descriptor…**. The .gsproject file does not include the map or assets. Where sharing is permitted, put the unchanged original map, OBJ and imported audio files beside the descriptor with their original filenames. Open the descriptor through **Import map or archive**. Spark looks beside it only when a saved local path is missing. A changed file at the saved path stops the import. Restore the correct original there. For MCC Halo 1, connect your MCC installation first. If the original map is missing, Spark tries the file beside the descriptor and then the matching map in your installation. Missing texture and sound folders can reconnect to the installed packs. You need the same files and game version. For Halo Custom Edition, if the old resource folder is gone, put your matching bitmaps.map, sounds.map and loc.map beside the descriptor too. Spark checks the saved file identities before importing. If the old folder still exists, restore the files there. Linked projects still need their own connections. In **Build & playtest**, open **Engine build targets** and reconnect local tools and tags before compiling.

**Rename a weapon in MCC Halo 1**. Open **Tag editor → Rename tag**, enter a name or folder/name and choose **Apply**. Save the project, then use **Build & playtest → Convert map to MCC** with the matching editing kit and tags. [See the verified Blood Gulch steps and reference checks](C50_COMPARE_AND_TAG_NAMES.md#installed-blood-gulch-rename).

## Rebuild a saved tag without losing the edit

After building an MCC Halo 1 Workshop map, edit the working copy and close the external editor after saving. In **Runtime & tools → Details → Saved tool edits**, review the changed files and choose **Build working tag edits**. Use **Open working-tags build** to inspect the separate map. Avoid regenerating from Workshop when you want to keep an external edit. Workshop still shows the original layout. [See the tested player start change](C35_TOOL_EDIT_FOLLOW_THROUGH.md#workshop-saves-in-a-playable-survival-map).

## Convert a Custom Edition weapon edit to MCC Halo 1

With the MCC Halo 1 tools and matching source tags connected, open CE Blood Gulch. In **Tag editor**, find the rocket launcher weapon. Expand **Rename tag**, enter `spark/custom_names/field launcher`, choose **Apply** and save. In **Build & playtest**, choose MCC Halo 1. For the stock map, enable **Use MCC multiplayer UI dependencies** and save. This replaces the CE multiplayer UI collection, so review custom menu dependencies first. Choose **Convert map to MCC** and inspect the new map.

In **Build & playtest**, look under **Forerunner · Local multiplayer**. With **Use MCC multiplayer UI dependencies** selected, **Play MCC build** stays disabled until the saved conversion passes its checks. Compare the eight characters beside **MCC build** with the start of the converted file’s SHA-256. Choose a renderer and click **Play MCC build** for a private Slayer match. **Stop playtest** closes the test session. After changing the project, save and convert again. For CE match rules, select Custom Edition as the build target. Retail MCC requires its own package.

## Make more room for the map

In **Level editor**, close **Inspector** to widen the view. In the drawer menu, choose **SparkLink** for shared editing or **Game connection** for live controls. Closing either leaves the map wide and keeps your selected transform. Choose **Inspector** from the same menu to return to object properties.

## Save a Workshop edit

In **Level editor → BSP Workshop**, choose **Two rooms + corridor + ramp** in a blank project and press **Ctrl+S**. Wait for **Saved** before closing. Reopen the project, undo the example and save, then redo and save to restore it. If a change fails or is interrupted, correct the reported problem and retry the change before saving. In VR, wait for **Updating terrain…** to clear before sculpting again.

**Private Windows verification** · ffb15c89d221f3671e9190d4fd680f326909c8d4, executable SHA-256 `1377943b5b11b4dec419e7827073127bc8e89d5b472672e1e662919ee0247454`. The guarded Workshop-only run used real desktop controls and native storage. Immediate Save retained all four brushes with no pending edits. After a full process restart, Undo and Redo both saved. Descriptor hashes began 734dbf4a, 148687d6 and e06ee612. This run closed the tested sequence only. It did not reproduce every earlier intermittent failure or compile or play this project. The 12 browser scenarios across focused runs covered interrupted or rejected edits, retries, transfer, Firefight and controller input separately. The source suite passed 68 tests.

**Run measurements** · The release compile took 6 min 57 s. The guarded session took 442.995 s, with 3,825 MiB peak job commit during the build and 152 MiB sampled desktop VRAM change. Temporary output peaked at 2,139,298,299 logical bytes. The workspace and compiler output were disposed. Latest remained f8367908 with 73,214,601 bytes in its four top-level files. This was a verification-only run without installation.

**Multiplayer starts in existing maps** · In **Level editor → Objects → Player spawns**, choose **Edit all player spawns** or filter the list and choose **Edit matching player spawns**. In **Inspector**, choose **Spawn team** and **Player start game modes**. For a mixed selection, **Apply game modes** replaces the filters for every selected start. **Reset selected player starts** restores their original rules.

For a two-player flag test, choose **Private match game type → Capture the Flag** and **Two players on this PC**. If Play is unavailable, choose **Edit player start**. Enable Capture the Flag at a Red start, then select a Blue start at the opposite base and enable it there too. Leave room around each spawn. Choosing adjacent starts and changing one team left the second player unable to spawn in our Blood Gulch test. Save, reopen and press **Play**. Stock maps that depend on shared resources need a Custom Edition source build first. Open that build as a separate map for direct edits. [Windows test and exact map hashes](COMPATIBILITY_MATRIX.md#paired-ce-start-repair).

**Two-player Capture the Flag.** Both players should see the same result when a flag is brought home. The private test confirmed both clients reporting Blue’s capture through the same-PC connection. The one-capture limit was specific to the test. Standard Play used three captures.

**Score in Capture the Flag.** Walk into the opposing flag to pick it up. Carry it back to your own flag while it is at home. Leave enough clear floor at each base to approach the flag and turn back.

**Play a two-player CTF map on one PC.** In Level editor, use a Custom Edition Test Arena configured for Forerunner and native compilation. Set QuickForge game mode to CTF. Drag **Red CTF base** from the Inspector palette onto open floor. Copy the selected base with Ctrl+C and Ctrl+V, choose **Swap Red and Blue on the copy**, then **Choose floor position**. Click a clear floor opposite Red. If Spark asks for more space, move inward so all four starts fit. Save. Use the default renderer, leave custom rules unselected, check **Two players on this PC** and press **Play**. Stop closes both private windows.

**If a squad cannot equip a weapon**

In **AI encounters**, select the group. Under **Spawns with**, choose **Enemy default** or use **Load kit enemies & weapons** to select a weapon the character can hold. Save and build again. For standard Custom Edition campaigns, Spark checks the character’s standing animations before accepting the map.

**Copy a CTF base**

In an empty multiplayer room, choose **Properties → Game mode → CTF**. Under **Palette → Halo CE game modes**, drag **Red CTF base** onto a clear floor. With the flag and four starts selected, press **Ctrl+C**, then **Ctrl+V**. Check **Swap Red and Blue on the copy**, click **Choose floor position**, then click the floor across the room. Leave at least four world units between flags. The formation turns toward the opposing flag. If it won’t fit, click another spot or press **Esc**. Use **Leave out Red flag** instead of swapping to add starts without another flag. **Ctrl+Z** removes the group in one step.

**Move one squad between CE campaigns**

In the destination campaign open **AI encounters → Bring a squad or fight from another campaign**. Choose the source, then **Squad only** if fights are listed. Choose **Squad type** and clear **Include other types in this squad** to copy just that group. Click **Check destination tags**. Pick the enemy and weapon, then **Place squad** and click the floor. Check **Create actors when the map starts** if the original group depended on a mission event. Save and build.

An armored Marine equipped the human pistol in Forerunner. A Grunt Major kept the plasma pistol because its standing animations do not support the human pistol. For that Grunt use **Spawns with → Enemy default** or choose a supported weapon.

**[Assign a campaign vehicle crew](#assign-a-campaign-vehicle-crew)** · Use separate driver and passenger groups. Set a drop-off area and minimum ride time for the passengers.

**Confirm that a linked CE mission renders**

In solo Play, wait for “Forerunner rendered” and the next map’s name. Spark checks two consecutive campaign frame samples. If only “read the tags” appears, rendering hasn’t been confirmed. Use Stop playtest to return to editing.

**Play into the next CE mission**

Use Properties → Add sequence. Choose Timer, enter the delay and set the last step to Finish mission. Choose Browse Forerunner campaigns → Installed campaigns. Save, build and click Play. The status clears the first map’s confirmation when Halo changes missions. “Read the tags” means that the second map opened. Check that you can see and play it before sharing.

Play uses installed missions by name. Choosing a Spark project does not install it. Install a revised destination in Forerunner before retesting.

**Retry a fight after crossing into a room**

In Level editor → AI encounters → Objectives, time limits & ending, set Fight 2 time limit (seconds). Line up co-op starts and place the entrance trigger inside the next room. Save and rebuild. Let the second fight run out of time with an enemy still alive to check the return to the checkpoint.

**Wait for a teammate between fights**

Place an area in the next room and save. In **Level editor → AI encounters → Bring a squad or fight from another campaign**, choose a fight with travel between stages. Set **Travel area** to the new area. Keep **Start fight** on the timer if players should fight before traveling. A guest can advance the fight while the host stays behind.

**Adapt the fight to your map.** Choose the stage range first. Open **Objectives, time limits & ending** to change the copy’s directions, objectives and deadlines. A blank deadline removes the timer. Choose a checkpoint to keep building the mission, or finish and optionally pick a compatible next map. Changing the stage range resets the copy settings.

**Bring a fight into a second campaign**

**Give teammates separate paths.** In **BSP Workshop → Halo material paths & player starts**, face the starts toward the opening and place them side by side. For an opening toward positive X, use the same X, different Y values and 0° facing. In the tested room, X 1 and Y −3, −1, 1, 3 left the guest a clear path even while the host stood still.

**Line up players automatically.** In Campaign, select a room in BSP Workshop, open **Halo material paths & player starts → Co-op starts**, choose the total number of starts in the room, facing and spacing, then **Line up co-op starts**. This centers the row, adds missing starts and checks the first unit ahead. Inspect the rest of the route in Play. The installed test used four starts, 0° facing and 2 units of spacing.

**Start a fight when the player enters the next room.** In **BSP Workshop → Halo material paths & player starts**, face your starts toward the opening. In **Objects & gameplay → Properties**, add a trigger volume beyond the join. Keep every starting point outside it. Save, then choose that area under **Start fight** when bringing in the encounter. If you want the enemies ahead of the player, place the formation beyond the trigger. Moving the trigger alone leaves the enemies where you placed them.

**Use a weapon already in your map.** Set **Properties → QuickForge game mode → Campaign** and place your starting area before dragging a weapon from the Asset Library. When bringing in the fight, choose **Reward → Use** and match the weapon’s name and coordinates. Place the fight and save. Undoing the import leaves your weapon where you placed it.

To skip an opening patrol, set **First stage** to 2 before choosing **Start fight**. Pick an area you already placed in the new map. After **Check destination tags**, use **Enemy** to change every selected group that uses that enemy. Leave **Reward** on **Copy with formation** for a separate pickup. In the two-player playtest, expand **Fight supplies** to see when each player’s game first saw it. This tells you it appeared, not whether anyone picked it up.

1. Save the source campaign. In the destination, choose **Level editor → AI encounters → Bring a squad or fight from another campaign**.
2. Pick **Source campaign**, then **What to bring → Fight**. Set the first and last stages. Leave **Reward** and **Travel area** on **Copy with formation** to move them with the squad. Pick an existing item or area to use it instead.
3. Choose **Check destination tags**. Spark checks filenames and types. Review any missing files and confirm the destination has the required tags, and choose **Place fight**. Click the floor for the first enemy. Keep enough space for the rest of the formation, rewards and areas.
4. Check both stages under **Properties → Logic / Events**. The copied sequence ends at a checkpoint. Save and use **Test AI combat** to compare the fight with the supply report.

**Restart a fight when time runs out**

1. In **Level editor → AI encounters**, choose each enemy group and turn off **Random amount** and **Respawn**. Place the groups before adding them to the fight.
2. In **Inspector → Properties → Logic / Events → Build a combat objective**, choose **First group**, enter the objective and use **Add group to this fight** for each additional group.
3. Check **Retry on timeout**, set **Seconds**, then choose **Add combat sequence**. Save. The mission waits for a safe checkpoint before starting the fight. Allow time for the game to restore it after the deadline.
4. For a Custom Edition campaign with Forerunner connected, open the build panel. Choose **Default renderer**, **Two-player co-op on this PC** and **Test AI combat**. Expand **AI test** after the timeout. **Checkpoint restored** reports the host rewind. Check each player's reading after the restore time to confirm that the tracked actor returned. Other squad members can have different outcomes. Choose **Stop playtest** when finished.

**Test a fight in a Custom Edition campaign** · In **Level editor**, place an AI spawner and choose an enemy faction. Save. Open the build panel and select **Test AI combat**. For a local comparison, first choose **Default renderer** and check **Two-player co-op on this PC**. Forerunner aims and fires automatically. Use **Play** instead for manual control. Expand **AI test** to see the first active actor in each group. Compare the host and guest health readings at the displayed simulation times. **Down** refers to that actor, not the whole group. **Waiting** means Spark has no matching reading yet. Choose **Stop playtest** when finished.

**Test a campaign with two players on one PC** · Open your editable Custom Edition campaign in **Level editor**. In the build panel choose the default renderer, tick **Two-player co-op on this PC**, then click **Play**. Spark opens two private Forerunner windows using the same map. Wait for the two-player verification message. Use **Stop playtest** to close both. You don’t need a multiplayer rules file. This tests a local pair, without publishing a lobby.

**Patrol between rooms** · In **Level editor → AI encounters**, choose the squad, expand **Native patrol route** and draw a point on each side of the opening. Use **Check route through rooms → Check route**. Set both **Initial behavior** and **Return behavior** to **Moving loop back and forth**, save and click **Play**. Give the squad time to turn around.

**Keep Marines friendly during a patrol** · In **AI encounters**, set **Faction → UNSC**. In **Objects & gameplay → Properties → Logic / Events**, choose **Add sequence**. Set **When → Timer**, enter **0.1** seconds, then choose **Change alliance → Player → Marines → Form alliance**. This affects both teams across the mission. Save and reopen before testing. Allow about 65 seconds of play for the [copied Marine to cross both rooms and return](BSP_WORKSHOP.md#co-op-patrol-and-team-settings).

**Play your campaign** · In **Level editor**, expand the map’s build details, open **Engine build targets**, add **Forerunner campaign (CE)**, and choose **Use this target**. Connect the matching tools and editable CE tags. Review the source again if you change the tags folder. With a Forerunner player profile ready, save and click **Play**. Spark builds changed content and reuses a verified map when it still matches. Choose **Stop playtest** to return to editing.

**Custom Edition campaign builds** · In the expanded build panel, open **Engine build targets**. Select your Custom Edition profile, verify the editable CE tags and review any MCC differences before ticking the CE source checkbox. Save and choose **Build map**. **Review CE source tags** takes you straight to that checkbox. It never approves the files for you.

**Copy an AI encounter with its rooms** · In **Level editor → BSP Workshop**, select a room. Open **Move, copy, join or save a set**. Choose the connected rooms first. Under **Gameplay items**, choose **Include spawner** for every enemy type in one group. To connect a copy directly, select **Join walls**. Choose the wall of the copy, a room marked **original (copy only)** and the original wall it should meet. Check the preview and opening width, then choose **Copy set here**. The copy has its own group. For mission triggers, use **Campaign fight to copy** instead.

**Source build only** · [Move a saved wing, resize a tunnel or join two rooms directly](BSP_WORKSHOP.md#move-a-set-or-join-rooms-directly) from the Level editor’s Asset Library. **Move gameplay items → Select inside rooms** brings visible, unlocked items along. Check items shared with another room individually. The placement preview shows the moving pieces and the opening width at your chosen height.

## Find and change a terrain texture

In **Shared material**, **Detail tiling** lists the primary, secondary and fine detail scales. **Match image size** means a texture swap can change the number of repeats to preserve detail size. A pair of **Bump scale** values gives the horizontal and vertical repeats.

1. Open a supported map in **Level editor**. In the viewport toolbar, change **Textured** to **Material Lens**. Click a floor or wall. **Inspector → Shared tag** opens its shader. Check the full path. Two unrelated materials can share a color.
2. Choose **Back to Textured**. To try your own images, open **Inspector → Scene → Material previews → Match multiple textures by filename**. Select files named after the base bitmap, for example `stone_base.dds` for a bitmap ending in `stone_base`. For ambiguous names, choose a material from the list and attach its image directly.
3. Select a matched material and choose **Review in Shared tag**. **Clear preview** removes just that temporary image. If you want a lasting change, open **Textures & materials → Bitmap** and select a compatible bitmap in the map. This changes every surface using that shader.
4. Use **Ctrl+Z** and **Ctrl+Y** to compare the edit. **Ctrl+S** saves it. Reopen the map and choose **Play** with your Custom Edition build target and Forerunner connected.

Local previews last for this session. Saving a project does not put a preview file into a compiled map. Replacing the native image itself goes through **Replace artwork in native build** and its separate review.

[Installed Windows evidence](COMPATIBILITY_MATRIX.md#reusable-upstream-evidence-and-build-measurements) covers a temporary two-image preview and a saved swap between two existing Blood Gulch bitmaps.

## Fit and test an arched side road

1. Follow **Add a road and a side passage** below through the wall selection in step 4. In **Join source faces**, select **Arched tunnel** and set **Passage height** to 4.
2. Set **Clear width** to 10. At a **Headroom** of 4 the arch comes to a point, so widening cannot give you that space. Set **Headroom** to 1.5, then click **Widen to fit**. The cross-section now shows 10 units of usable width at that height. If the walls are too small, choose a wider face or change the opening.
3. Leave **Fit visibility portals at both ends** on. Choose **Create connecting bend**. The two sections should meet at a 90° turn. Undo and Redo handle the whole connection.
4. In **Halo material paths & player starts**, place the driver near (25.8, 0.07, 0.1), facing 90°. In **World Outliner**, select **mp_warthog → Selected properties**. Set **Position** to (28, 0, 0.5) and **Rotation Z** to 90°. Keep the other starts clear of the vehicle.
5. Save and reopen. Choose **Play**. Enter the driver’s seat, go north, then turn right into Room C. The [Windows check](BSP_WORKSHOP.md#arched-branch-acceptance) drove this route and walked it both ways. Always test turning room with the vehicle you intend to use.

## Add a road and a side passage

1. Choose **Map library → Create a map → Custom Blank Project → Halo Custom Edition**. Select **Create editable map**. In **Level editor → QuickForge**, expand the build summary and choose **Engine build targets**. Configure your matching H1A Tool, CE tags and Invader folders. Choose **Use this target** and press **Ctrl+S**.
2. In **BSP Workshop**, choose **Two rooms + corridor + ramp**. For a flat road, select **Ramp → Delete volume**. Use **Doorway portal → Add exact doorway portal** at X = 8 and X = 20. In **Halo material paths & player starts**, choose your shader and sky and keep starts clear of the vehicle.
3. Choose **Objects & gameplay → Asset Library → Editing kit tags**. If you changed the folder without saving, choose **Save & load**. This saves all edits to the current map and loads the new folder. Search for `mp_warthog.vehicle` and drag the vehicle onto the road. Use **Inspector → Properties** to position it. The verified layout used (5, 0, 0.5) and a driver start at (5.07, 2.26, 0.1) facing 0°. Save and reopen.
4. In **BSP Workshop**, duplicate Room B. Move the copy to (24, 22, 0). Select the north wall of Room B. Under **Join source faces**, choose the copy and its west wall. Leave the two visibility portals on, then choose **Create connecting bend**. The 4 × 3 passage should show a 90° turn and a length of 32 units. **Ctrl+Z** and **Ctrl+Y** undo and redo both legs and portals together.
5. Check **BSP Workshop → Diagnostics**. If two corners would merge during export, use **Inspect** for each volume. Move one slightly farther away if you want a gap. Save, return to **Objects & gameplay**, and click **Play**. On a structure failure, choose **Show last build errors in viewport** if Halo Tool supplied error geometry. Fix the highlighted edge and rebuild. The overlay hides when its source changes.

The [installed traversal check](BSP_WORKSHOP.md#installed-doorway-and-driving-check) covers normal boarding and both directions on the straight road. The side passage passed collision and portal checks. Its turn was not driven.

## Play the Guilty Spark Test Arena

1. In **Map library → Create a map**, choose **Guilty Spark · Five-mode Test Arena**, select **Halo Custom Edition** and click **Create editable map**.
2. In **Level editor → QuickForge**, expand the build summary and **Engine build targets**. Add a Custom Edition target, select H1A, and connect the Map Builder, matching CE tags and Invader folders. Review the CE tagset and choose **Use this target**.
3. Under **Inspector → Properties → Materials & world settings**, assign an existing environment shader and sky. The test used `levels/test/bloodgulch/shaders/cap_metal` and `levels/test/bloodgulch/bloodgulch` from a separate recovered CE tagset.
4. In **Asset Library**, choose the editing kit as the source, search for `weapons/shotgun/shotgun.weapon` and drag it onto the arena floor. Save and reopen from **Map library**. With Forerunner connected, choose **Play** and then **Stop playtest** when finished.

Windows 6a872fc1, Forerunner edd7a52e. The installed editor retained the six brushes, 32 player starts, 21 objective markers and one placed shotgun. Its CE609 cache had 68 collision triangles and one pickup at (−4, 4.5, 0.01). The exact map loaded into local Slayer. At tick 30 a player had full health at (−9, 6, 0), matching a saved start. This check did not cover weapon collection, a complete match or the template’s other four modes.

- Map SHA-256 `53f67d258b9f9a844a17234c881f3c8d9e12b52430845d6aafd165bc5d28de29`

### Edit and export the ramp

1. With the arena open, go to **Level editor → QuickForge → World Outliner**. Find **Central ramp**, select it and choose **Selected properties**.
2. Set **Dimensions → Width** to **4**. Undo restores **3** and Redo returns it to **4**. Save.
3. Choose **Export JMS sources** in the build controls. Reopen the map from **Map library**. Choose **Play** to build and launch the saved version. Play regenerates its inputs, so changes to a file in an old export folder do not change your map.

**Verified on Windows 3ecc8c16.** The reopened project retained the edit. A separate native build regenerated the same JMS, document and 58-command plan. The compiled collision slope projected to 24 square world units, matching the widened 4 × 6 ramp. The CE609 map had 32 starts and one shotgun. Forerunner loaded the matching bytes and spawned a healthy Slayer player at (3, 3, 0) on tick 30. [Source and runtime hashes](COMPATIBILITY_MATRIX.md#reusable-upstream-evidence-and-build-measurements).

### Add and edit the original shapes

In **Level editor → QuickForge**, select **Arena shell** or **Central ramp** in **World Outliner**. Choose **Selected properties → Properties**. Use **Dimensions** to edit the selected shape.

To add another shape from the Inspector, close **Asset Library** to reveal **Inspector → Palette**. Choose **Wall**, **Floor slab**, **Platform** or **Stairs**. A click adds the shape at the origin. Move it clear of other geometry and player starts using **Position X, Y, Z**. Set **Material**, adjust **Dimensions** and choose **Stair steps** for stairs. Save, reopen and choose **Play**.

The installed Windows check used a 28 × 32 × 8 room, a 4 × 6 × 2 ramp, a 4 × 0.5 × 3 wall, a 4 × 2 × 0.25 floor slab, a 4 × 2 × 1 platform and four steps in a 3 × 3 × 1 stairway. All six used the same metal surface. Spark’s saved shapes matched the compiled collision faces, including the four individual treads and risers. Forerunner loaded the exact map and spawned a player. No walking or vehicle traversal of the steps was measured.

## Build an OBJ into an existing CE map

**Geometry export in source c624935e, pending installation.** In **Asset Workshop**, select the mesh and choose **Export selected mesh OBJ**. Reimport the file to work with the same surface names, UVs and normals. For example, `ice rim` and `ice_rim` stay separate. Assign a shader to each name in the destination map. The OBJ carries geometry and names only.

After aligning meshes, **Export aligned OBJ** separates the two sets of materials with `target_` and `moving_` prefixes. For **Export selected mesh JMS source**, open **Changed material names** if it appears. Match the shader names in your build to the names on the right. For example, `ice_rim` keeps its name and `ice rim` becomes `ice_rim_1` when both are present.

1. Open a Custom Edition map. In **Build & playtest → Engine build targets** select the matching editable CE tags, H1A Map Builder and Invader. Choose **Use this target**. For supported stock source repairs, use **Stock CE source recovery** to make a separate corrected set.
2. In **Level editor**, drop a closed OBJ with UVs into the viewport, or choose **Asset Library → Import model**. To return to it later, search **World Outliner** by filename and choose **Selected properties**.
3. In **Inspector → Details → CE scenery materials**, choose one Halo shader for each material. Every placement of that OBJ uses the same assignments. For a shader outside the open map, choose **Enter a source tag path…** and use its path relative to the editable tags, without the extension. Use a model or environment shader with a unique filename.
4. Position the object, press **Ctrl+S** and use **Play**. Change its position, save and choose **Play changes** to reload the new map. Use **Stop playtest** to close the private session.

This adds static scenery with its own collision. It does not cut or join BSP surfaces. Rotation and scale are baked into the render and collision meshes. Use up to 4,096 triangles per closed model, 32,768 across distinct compiled models, 64 distinct model recipes and 128 placements. Keep the source OBJ available.

**Installed Windows 6a872fc1** · The automated check supplied the viewport file-drop event for the original Spark wedge and used the real importer, Inspector and native tools. It selected the Blood Gulch double-wide boulder shader, tested Undo and Redo, saved and reopened, then built and loaded two CE609 revisions. Both kept eight render triangles and eight collision triangles on Scenery-47. X changed from 98.884315 to 99.1343. Forerunner reported a live Slayer player and the exact loaded map hashes. The test did not capture the wedge on screen or drive a player into it.

- Original Blood Gulch `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c`
- Wedge OBJ `f8b400a173a1eb6275325ebcd7751efefaa79bc1c4acf909a8ed24a08d49d7e1`
- Play `c9e869ec85ebdd9c476e3a302452da751c7198d93e1196698aca73cc418f65e6`
- Play changes `44178d92365f652b47acc040f3a3f0058190fc2642034b3bf31534d62c6d7fb8`
- Forerunner edd7a52e `088bd276418848d56aafee5bfb4254e215f361affcfbadb18a33cca668724dbc`

### Import a static model

In **Level editor → Asset Library → Import model**, choose an OBJ, GLB, glTF, Halo CE JMS 8200 or static FBX. The same picker is in **Asset workshop**. For a map with editable Custom Edition source, select the new object in **World Outliner → Selected properties → Inspector → Details → CE scenery materials**. Assign one Halo shader per material slot. Use **Create simplified copy** if the model exceeds 4,096 triangles. **Save** the project and use **Play** to compile. After editing the placement use **Play changes**.

- **GLB and glTF** accept a static triangle scene with embedded data. Blender’s separate glTF export also works with one matching `.bin` in the same folder. Embed or remove external images. Spark uses the default scene, applies node transforms and imports the first UV set. Export without compression, skins, animations or shape keys.
- **FBX** uses the installed Halo CE Mod Tools from your selected build target. Parent the static meshes to one empty object named `frame` and export with Z up. Use the picker for geometry. Dropping FBX opens animation import.
- **JMS** expects Halo CE version 8200 with one identity root, one region and no markers or skin weights. Native JMS uses 100 source units per Halo unit. A 3.048-metre cube in the tested Blender exports became a one-unit cube in both glTF and FBX.
- **Source files** stay unchanged. Conversion stores a separate OBJ with the source hash, geometry, normals, UVs and material groups. Assign Halo shaders separately. Unassigned shapes or meshes with holes or missing UVs need correction before a native CE build. Keep the source and converted OBJ within 64 MiB each and all project assets within 128 MiB.

**Installed check on 5335aec7.** The Level editor placed a converted FBX through **Asset Library → Add at view**, plus a glTF with a separate BIN, a JMS and an oversized GLB via viewport drops. The check supplied the FBX path to the importer directly and simulated file drops at the viewport event boundary. It exercised the real project, material, Undo/Redo, Save, **Play** and **Play changes** paths. Windows file selection remains untested.

The GLB platform went from 4,352 to 1,024 triangles. Native readback verified the assigned boulder shader, UVs, winding, geometry and collision on all four models in both versions. The other three models had 12 triangles each. In Private50 Oddball, two local Forerunner clients stood on the platform with full health from ticks 90 to 120 in each match. After the placement rose one unit, both stood one unit higher. This checks platform contact. It does not establish remote sharing, automatic changes of detail or skeletal animation.

| CE609 map | SHA-256 |
| --- | --- |
| Initial build at height 4 | `4561a5af685a844b29ef7bdfe7b17d284893f9ce3f3ebc255e4733b150200d6d` |
| Revised build at height 5 | `7ea9f9da7ebd86e8eee6cb49adf585b884894cf347bc17d0fad5f25096828088` |

### Keep detail up close

1. Select an imported model in **Level editor → Inspector → Details → CE scenery materials**. If you already have a smaller copy, select that placement. Otherwise choose **Make a smaller model for distance** and set a triangle target. Models above the collision limit show the reduction controls immediately. Choose **Create simplified copy**.
2. On the smaller placement, choose the original under **Near model**. Both models need UVs, the same material names in the same order and matching size, alignment and origin. The build checks each transformed extent against the smaller model within 2% of that axis, with a minimum tolerance of 0.002 world units. Choose a less aggressive reduction if the shape changes too much.
3. Assign each shader once on the smaller model. Set **Switch size (pixels)** to the projected size where the near model takes over. A larger value keeps the simpler mesh visible longer. The initial value is 128. The game’s model detail settings can override the switch.
4. **Save → Play** builds both levels into one native CE scenery tag. The smaller model remains the editor preview and supplies collision at every distance. Choose **Single model at all distances** to remove the pairing. Each placement sharing the smaller model uses the same pairing.

The placed mesh supports up to 4,096 triangles. The near model supports up to 32,768. Each supports up to 65,535 vertices. Both are static. Use a single source map with compatible Custom Edition tags, H1A Tool and Invader including invader-model.

Windows **932837c7** preserved the 192-pixel choice after Undo, Redo, Save and reopen. Both native maps contained the 4,352-triangle original and 1,024-triangle copy, identical assigned shader, zero measured position and UV error, unchanged normals and winding, and 1,024 collision triangles. Host and guest in a local Private50 Oddball match stood on the platform with full health at height 4 from ticks 90 to 120, then at height 5 from ticks 90 to 150 after **Play changes**. This flat platform proves physical contact and both compiled geometries. The separate sign check below covers the visual switch.

| CE609 map | SHA-256 |
| --- | --- |
| Two levels at height 4 | `46d38a275e72a81aa39d5b19131813f12f40fd222423982ea18e4d66e3f5be54` |
| Two levels at height 5 | `00e8ac6d4f746e7ae45f3cddbb0a053099f68207d893640acf4eeaa6f75f4244` |

**Rendered check on Windows 932837c7.** In the installed editor, two placements shared one model and a 230-pixel switch size. After Save and reopen, **Play** compiled CE609 `a7af6321ea18ac6f7f2669dbe7435e27323f6db2b90edb66a69ae9fdf5230dd0` and spawned the player at (66, −120, 4). The fixture supplied a floor, fixed starts and two OBJ sources. The signs, material, detail pairing, cutoff and bitmap change went through the editor. The source geometry has two separated bars up close (24 triangles) and a solid face at distance (12 triangles). Collision uses 12 triangles.

Forerunner `15ccb7476362bc4daac1ef1a55f9e39b8371cb8f25afe829d33773273fa4dafa`, D3D11, 640 × 480, frame 300. At stock detail the closer sign showed two bars and the distant sign was solid. Forcing full detail left the near bars in place and cleared the center of the distant sign from 87.25% red to 0%. Both distant bars retained all previously red sample pixels. This is an automated rendered comparison in one local client. The two-player contact run above used a separate map.

| Detail | Frame SHA-256 |
| --- | --- |
| Stock | `9db375a746bca39a789b78e5447a56a592aeb0e5f84ed89efb27d9d4765184d5` |
| Full | `f0c8b733c51b742dfbb26048086b4650d7e5eb3d44d997ebd8a127723c660e57` |

### Move a paired model between maps

1. Open both maps. Select the destination tab and its matching **Custom Edition** build target.
2. In **Level editor → Asset Library**, select the source map and **All models**. A layered icon identifies a pair. Hover over the preview to check the near model and switch size. The box icon identifies a single model.
3. Drag the layered preview onto the destination. Both models enter its library. **Inspector → Details → CE scenery materials** shows the near model and switch size. Spark matches each material by its full shader path and class. The destination supplies the artwork. Assign any unmatched slots here.
4. **Ctrl+Z** removes the new placement and its assignments, leaving the imported files in the library. **Ctrl+Y** restores them. Save and choose **Play**.

Keep the original source files available. A project opened in memory can still reference those files. A compatible revision of the simpler model keeps its paired detail and switch size. If the revision drops UVs, changes material slots or no longer has fewer triangles than its near model, Spark leaves existing placements alone. Select a compatible replacement or clear **Near model** first.

**Installed on Windows with Spark c10c46f1.** The test supplied a paired platform to a disposable Sidewinder project and raised Blood Gulch’s original player starts. In Spark, the pointer drag onto Blood Gulch, Undo, Save, Redo, **Inspector** position (66, −120, 4), scale (2, 2, 1), Save and reopen all passed. Both files had new destination IDs. The native map preserved the detailed 4,352 triangles and simple 12 triangles, the 225-pixel switch, the destination `characters/cyborg/shaders/armor` shader on both levels and 12 collision triangles. In local Slayer, the player at start 42 stood at Z = 4 with full health at ticks 90 through 180. Automated evidence covers one client. Reviewed geometry revisions passed focused tests only.

| Source or output | SHA-256 |
| --- | --- |
| Sidewinder | `ac8580a914f96249fa10fd95ee10065a4513fd6147f1d1e2d768adae59407b4a` |
| Blood Gulch | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| Near model | `b6b5cfef9d2b768d20ba917163bb6fc4a9ca04838585416c067ae0828c2e7a7f` |
| Far model | `9495727dc8c9e993f53b7d9b51d9b8dc2f61840072b847726491d31721ead6a2` |
| Played CE609 cache | `a23f0946f884aa267f23ed89b99b539c837b0f21e06b1d381e18853ba9957af2` |
| Forerunner | `15ccb7476362bc4daac1ef1a55f9e39b8371cb8f25afe829d33773273fa4dafa` |

### Change object and weapon settings in a Custom Edition copy

1. Open a standard Custom Edition map. In **Tag editor → Properties**, choose a weapon, vehicle, character, piece of equipment or scenery. **Bounding radius** sets the object bounds. **Render radius** controls visibility near the edge of the view. Neither resizes the model or changes the shape of the collision mesh. **Acceleration scale** adjusts how forces affect the object.
2. For weapons, set **Ready time** in seconds and **Autoaim range** in world units. Use **Ctrl+Z** and **Ctrl+Y** to compare values. **Ctrl+S** saves the project.
3. Under **Save a map copy**, choose **Custom Edition → Review save plan → Changes in this copy**. Spark includes any required increase to Render radius and keeps a larger existing value. If you set it too low, raise it or reset that field.
4. When the plan shows **Direct map copy**, choose **Save validated map copy → Open edited copy in a new tab**. Check the values in the edited tab. Changes to references, placements and geometry still need the matching source workflow.

To use an edited pickup in another map, select its tag in the edited copy and choose **File → Export tag + dependencies**. Open your destination, then choose the edited tab in **Level editor → Asset Library**. Filter to weapons. Drag the weapon preview onto the map and set **Inspector → Imported pickup → Pickup respawn (seconds)**. Save, reopen, and choose **Play**. With **Check pickups** enabled, the live report identifies the imported weapon by its new path.

**Installed Windows check, 3ecc8c16.** The Sidewinder shotgun changed from 0 to 0.625 seconds and 15 to 8.25 world units. Undo and Redo, project save and reopening the validated copy retained both edits. The import reused the exact 244-file export in Blood Gulch, where another shotgun already existed. **Inspector → Imported pickup → Pickup respawn (seconds)** changed from 30 to 45 with Undo and Redo. The placement survived save and reload. Both weapon values read back exactly from the compiled CE609 cache. Forerunner loaded the same bytes, spawned a healthy Slayer player at tick 30 and reported the imported pickup at tick 90. This verifies pickup identity. The test did not time a weapon draw, pick up the weapon, measure aim assistance or wait for a respawn.

| Input or output | SHA-256 |
| --- | --- |
| Sidewinder | `ac8580a914f96249fa10fd95ee10065a4513fd6147f1d1e2d768adae59407b4a` |
| Edited copy | `8be84f181bcd62d8cf1e95525ee87f4f8d742841853a25896bec27152f0af070` |
| Import receipt | `270d325d5f14707814392e57037af2281bd5abf1e094564a2de2837d18d2bd31` |
| Blood Gulch | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| Compiled and loaded map | `39fef28a9613dd16da115d7c6ad0cece2e95058a70cf7dc1c4bbce9da054f67e` |
| Forerunner | `c01979fa653bc28d2d85cacdccce30f5e93cfe7bc27f55541e0b50a9bc8c11e8` |

**Native field checks.** In a separate owned Sidewinder copy, Spark, Invader and the reopened map agreed on 17 edited values across five object families. These checks cover the cache bytes and native tags. They do not measure gameplay effects like aiming distance, acceleration or visibility at the edge of the screen.

### Edit a scenery tag and use it in another CE map

1. Open the source map and choose **Tag editor → Scenery**. Select the tag and open **Properties**. Edit **Bounding radius**, then save. This field describes a bound around the model. Its collision mesh is separate.
2. Under **Save a map copy**, choose **Custom Edition → Review save plan**. When the plan shows **Direct map copy**, choose **Save validated map copy → Open edited copy in a new tab**.
3. In the edited tab, select the same tag. Check the new value, then choose **File → Export tag + dependencies**. Keep this tab open.
4. Open the other map with a compatible CE build target. In **Level editor → Asset Library**, select the **edited copy** as the source and **Scenery** as the type. Drag its preview into the viewport and use **Inspector → Details** to position it. Save, reopen and choose **Play**.

**Verified on Windows c10c46f1.** Sidewinder’s `snowrocksmall` radius changed from 1.2 to 1.325 with Undo and Redo. The edited map `c40f5bf1e3cbceca552e53a847032366774e4f14b3c308e52b971a415c5b1643` exported six files. The destination imported six files under a new name and read back 1.3250000477 and position (66, −120, 4) in the compiled Blood Gulch cache `e96033de27dcb62a1871949e5c1ef7bea561338faf52718c7d93c60d06de5a76`. The test supplied the initial maps, registered tools and player starts. The installed editor performed the edits, transfer, Save and native build. In Forerunner local Slayer, the player settled on the rock at Z = 4.516 with full health at ticks 90, 120 and 150. Contact confirms placement. The compiled field readback confirms the radius. The direct copy is an intermediate source for this workflow.

### Place a saved model again

Select a model in **Asset workshop → Place in scene**. Spark returns to the Level editor and adds one instance at the center of the current view. Select **Inspector → Details** to adjust it. Press **Esc** to cancel while the view is loading. **Ctrl+Z** removes the placement and **Ctrl+Y** restores it. The installed CE test confirmed that the selected model was placed exactly once and Redo restored the same object. An existing placement can keep its original name after simplification. In c10c46f1, **World Outliner** searches both the placement name and the filename of the linked model.

### Make a smaller CE copy

Open a map with a reviewed Custom Edition build target. Drop a closed OBJ with complete texture coordinates into **Level editor**. Select it in **World Outliner → Selected properties**. In **Inspector → Details → CE scenery materials**, choose the Halo shaders. For models over 4,096 triangles, set **Target triangles** and **Max error (%)**, then choose **Create simplified copy**.

Only the selected placement switches to the copy. **Ctrl+Z** restores the original. **Ctrl+Y** uses the copy again. Both remain in the Asset Library. Check the silhouette, shader assignments and collision before using the model in a match. If protected seams prevent reduction, try a higher triangle target within the limit or increase the allowed error. An open mesh or incomplete UVs needs source repair.

The repeating texture path uses **invader-model** from the Invader folder in **Build & playtest → Engine build targets**. Halo Tool still builds collision. The native build checks the transformed geometry, shader references and texture coordinates before it accepts the map.

Installed test `ce-reduced` ran against Forerunner 313b4b9447, SHA-256 `b01d6e6bb5df1b436084d9a6e82ca5081cac7a796fd4c41f6f4c423132f7e7ff`. The test dropped a 4,352-triangle closed platform into a separate CE Blood Gulch project. At a 1% error setting the selected copy had 1,024 triangles. Undo, Redo, Save and reopen kept the shader and both library assets. The two native matches used **Private50** Oddball with a goal of 50 and **Two players on this PC**. Each client stayed on the pad with full health from tick 90 through 120 at Z4. After raising the placement one unit and using **Play changes**, both stayed at Z5. Two clients ran on one PC. Cross-machine distribution and collaborative editing remain unverified.

| Input or result | SHA-256 |
| --- | --- |
| Preserved Blood Gulch | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| Original OBJ | `b6b5cfef9d2b768d20ba917163bb6fc4a9ca04838585416c067ae0828c2e7a7f` |
| Reduced OBJ | `4d02213726927828a871978832b426675975433ffb47b5f74bf15979bdef3f13` |
| Native JMS | `3ffd865f068e523df31d379bb608aff6e93b6f183933af87414edca110a5e4f3` |
| CE609 Z4 | `23a2c15339c85f9b2fb55c54d24204e46f1c069b3c87fb6e26095ec90a9ea10b` |
| CE609 Z5 | `51737400e35cd8c6199142b4c62083811aee26b25877229c25e51779208a70ea` |

Both caches matched the loaded versions. Each retained 1,024 render and 1,024 collision triangles, original winding, minimum normal dot 1, zero measured UV and position error against the reduced mesh and the assigned `scenery/rocks/boulder_doublewide/shaders/boulder_doublewide` shader. Five checks passed in 292.43 s. Peak job commit was 7,153 MiB. Free RAM stayed above 12,092 MiB and commit headroom above 15,685 MiB. The desktop VRAM drop peaked at 542 MiB. Scratch storage peaked at 2,804,101,472 bytes and was disposed. An earlier attempt stopped after Z4 because the harness looked for conversion-manifest.json inside output instead of the job root. The corrected harness checked both builds.

### Change a model’s appearance

Choose **Textured** in the Level editor. Select the OBJ and open **Inspector → Details → CE scenery materials**. Assign a shader to each named surface. A shader in the map can display its texture immediately after the image loads. A path that exists only in the editable tags needs a native build for review.

Use **Edit shader → Properties → Bitmap** to change the shared material. This affects every object using that shader, including existing scenery. For a change limited to your imported model, choose a different shader in its material list. **Ctrl+Z** and **Ctrl+Y** step through changes. Save and reopen before choosing **Play**. For a later edit during a match, save and use **Play changes**.

Copying an OBJ to another CE source project reuses the destination’s artwork when the full shader path and class match. Check any remaining assignments in **CE scenery materials**. A reviewed Blender revision keeps exact material names, including capitalization. Renamed slots need a fresh selection. These transfer and revision paths have focused source tests. Installed transfer and external Blender acceptance remain open.

**Installed Windows d5bfb679** · The automated desktop check used the viewport drop event, selected the double-wide boulder shader, changed its bitmap, exercised Undo and Redo, saved and reopened. **Play** built the red platform. **Play changes** rebuilt the same geometry in blue. Each CE609 build contained the expected shader reference and twelve triangles each for rendering and collision. The same platform occupied Scenery-47 at (66, −120, 4) with scale (2, 2, 1).

Forerunner 3f9c0fdc loaded each matching map hash in local Slayer. The player stood on the surface at Z4 with full health at ticks 90 and 120. Two sequential D3D11 captures aimed down at the platform using the same patch of the two flag textures. All 24,000 sampled pixels in frame 300 were red on the first map and blue on the revision. Each capture had nine stationary samples. This tests a color change in actual gameplay. Full bitmap equality, other material layers and multiplayer are separate checks.

- Forerunner `f12cc4ff1e234fecd7ddd8c07b06f7853c6c28b4ee7b8cc48f29b1c396e1d3e8`
- Imported platform `0f94a9761d566d346ec253e0747d9234ee35a1c8b538c706b9a99b1210fefe07`
- Red map `47b76167806f40cac3f7c0528e325941ce0b8e3aeaaa080849597d27e708b84c` with frame `1007c477371918d345c1b5fcb0e093f82109e4b0e1607f745ffd8a87878eb4e0`
- Blue map `8b06c2a740636ce2319f56ebf03462235036a476279aa757fad98634aa16365b` with frame `1db4e76aeaaba7c4e444d2fab48a9343677ae169cbe07f633a5fa7278c4c61bc`

### Stand on imported collision

Use **World Outliner → Selected properties → Inspector → Details** to change an imported model’s position or scale. To move every start together, search for **Player spawn**, Shift-click the **Player spawns** folder, choose **Selected properties**, enter **Offset Z** and choose **Move selected objects**.

On Windows 6a872fc1 with Forerunner 32a6214e, the installed check imported a closed 12-triangle test platform through the viewport, assigned the boulder shader, scaled X and Y to 2 and set its position to (66, −120, 4). All 72 starts moved up six units. Save, reopen, **Play**, raising only the platform by one unit, Undo, Redo, Save and **Play changes** produced two independently verified CE609 caches. The game picked different starts. The player settled on the platform in each match.

| Platform top | Start | Start Z | Player Z at ticks 90 and 120 | Health |
|---|---|---:|---:|---:|
| 4 | spawn-45 | 6.507 | 4.000 | 1.00 |
| 5 | spawn-36 | 6.516 | 5.000 | 1.00 |

**Scenery lighting preview (source 1c0ca0c3, pending installation).** To check the lighting on a compiled platform, select it in the Level Editor and choose **Inspect selected object lighting**. For supported scenery, Spark reads the ground under the center and four points around the model. It averages the available samples. A single point means only one surface supplied light. A sky or lighting override takes precedence in the viewport.

Each native model and collision mesh had 12 triangles. These samples verify player contact on this static scenery. They do not establish vehicle traversal, visual parity or network synchronization.

- Platform OBJ `9495727dc8c9e993f53b7d9b51d9b8dc2f61840072b847726491d31721ead6a2`
- Z 4 `fdaa929fb4e986612c7de0752aba12a03698b33fa8a38bdbf91e69bc4c1af176`
- Z 5 `43a582aa12574160541e869e1028bedf4a7f2dcc136b3610f5cec60bcd70ca8b`
- Forerunner 32a6214e `02f9ba8967e2e3d9a9342f217569f5f4eb1eac0cc8a091b76eced76aaaca08a7`

## Choose vehicles for a CE match

1. Open a Custom Edition multiplayer map with a reviewed CE build target and matching editable tags. In **Level editor → World Outliner**, search for **Vehicle**, click an original placement and choose **Properties**.
2. In **Inspector → Details → Vehicle game modes**, change **Default** to include or exclude that placement from standard Slayer, Capture the Flag, King of the Hill or Oddball matches. **Allowed** controls eligibility for custom rules. Each placement has its own settings. **Reset game modes** restores its original choices. Use **Ctrl+Z**, **Ctrl+Y** and **Ctrl+S** for Undo, Redo and Save.
3. For a solo test, enable **Check vehicles** next to **Play**. If you also imported a pickup the label is **Check spawns**. Open **Vehicles** to see the first complete count of each edited vehicle type. The count covers the whole map. A missing reading means the game has yet to report a complete count.
4. Keep the game open, change the settings, save and choose **Play changes**. Compare the revised count. Use **Stop playtest** to close the private game.

For **MCC Halo 1** vehicle and pickup edits, save the project and open **Build & playtest → Save a map copy**. Choose **MCC Halo 1 → Review save plan**. If Spark shows **Direct map copy**, select **Save validated map copy**. Open the copy to check the result. This keeps the source intact and does not install or launch the map.

To edit pickups on a built CE map, open **World Outliner**, search for the item and choose **Selected properties → Map pickup**. Set **Pickup respawn (seconds)**, **Float above ground** and the game types where it appears. Save, enable **Check spawns** when checking vehicles too, and choose **Play**. **Pickup settings** reports how many edits the game loaded. A match confirms the settings. To check timing, collect the item and observe it return.

Installed Windows f8367908 · ce-vehicles passed four cases on Blood Gulch with Forerunner SHA-256 f7dfe566f19d11ecbbd3ff8a882783f8b1b003cc08b369085db65c9be496477f. Vehicle 9 stayed on team 1. At tick 90 the first compiled Slayer map (0x0F0E) had one multiplayer Warthog and the revision (0x0B0F) had two. Opening the first build without an active kit target and editing a separate copy (0x0F0F) yielded two. Pickup 0 matched its entire expected row with a 47-second delay, floating enabled and Race excluded. The live settings report matched 1/1. This verifies loaded settings, not a timed 47-second return or a Race session.

Installed Windows 535049e0 on Blood Gulch. After Undo, Redo, Save and reopen, vehicle row 9 kept team 1 and changed from 0x0F0F to 0x0F0E. Forerunner reported one standard multiplayer Warthog at tick 90. Restoring Slayer default and clearing King allowed produced 0x0B0F and two standard Warthogs at tick 90. Both 16-bit values were read directly from the compiled scenarios and both game hashes matched. Only Slayer was played. The King change was checked in the cache.

- Original `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c`
- Play `23d49ccc6d97554e8659e6cc10bd03ba9edbc25092a681639111dcc16bbd3be7`
- Play changes `4a77bedd34538774de7fe6b7dc2fb47b3e8a98de550bd68bb347cc2864110187`
- Forerunner edd7a52e `088bd276418848d56aafee5bfb4254e215f361affcfbadb18a33cca668724dbc`

## Move original objects in a CE map

1. Open a standard Halo Custom Edition map. In **Build & playtest → Build for → Custom Edition**, select the matching editable scenario and review the CE target. Spark builds a separate copy.
2. In **Level editor → World Outliner**, click a row, then **Properties**. Move it in the viewport or enter **Position** and **Yaw / pitch / roll** in **Inspector → Details**. Player starts and multiplayer pickups turn on yaw only. **Restore placement** returns to the source. Use **Ctrl+Z** and **Ctrl+Y** to undo and redo.
3. To move a group, clear the search or filter the rows first. Shift-click the category heading, choose **Properties**, enter an offset and click **Move selected objects**. Only the listed rows move.
4. **Ctrl+S** saves the project. Reopen it from **Map library**, then choose **Play**. Edit again and use **Play changes** to restart with the new map. **Stop playtest** closes the private game.
5. If the selected source already has a different position, object count or model, use matching tags or restore that placement. The original tag set stays untouched. For new placements, use the Asset Library.

Installed Spark 764500450718e19bdafd3173a1926caf671fdb49 with Forerunner edd7a52e. In the isolated Blood Gulch test, both native builds retained 72 moved player starts, scenery, a rotated and moved vehicle and an item spawn. Independent CE609 cache reads verified all 75 rows twice. The second edit moved the pickup again. Both live Slayer players had full health at tick 30. Their horizontal distances to edited starts were 0.00069 and 0.00073 world units, versus 0.12438 and 0.12428 to the original layout. These are separate solo matches. Other object classes, campaign levels and the visual appearance of each object still need their own gameplay evidence.

- Original `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c`
- Play `f9d8f9a496d6e052a5fd262b162700cb75d4434d7f08957595ce58f40c55aee9`
- Play changes `728113e0892ebc801f9d67cba9afa00159a4726cd0b7b87f4b8cf23709133311`
- Forerunner executable `088bd276418848d56aafee5bfb4254e215f361affcfbadb18a33cca668724dbc`

## Place a pickup from another map

1. Open a Custom Edition multiplayer map. Choose **Set up CE build → Build for → Custom Edition**. Use a matching, reviewed CE tag set. Spark keeps the original map intact.
2. In **Level editor → Asset Library**, choose **Weapons** or **Equipment**. Under **Other maps**, pick a connected map folder. Search and drag an item onto the ground. Wait for Spark to finish copying its dependencies.
3. In **Inspector → Details → Imported pickup**, set the respawn delay, choose which game modes include it, and optionally turn on **Float above ground**. Rotate it around the vertical axis. Save with **Ctrl+S**.
4. Turn on **Check pickups** beside **Play** for a solo CE test. Open **Pickups** to see which imported weapon and equipment types Forerunner reported. A missing type can mean the mode excludes it or the game has yet to spawn it. The count covers distinct item types, so two placements of the same weapon count once.
5. Select the item again in **World Outliner → Selected properties**, make another change and choose **Play changes**. Spark checks the new cache before restarting the match. **Stop playtest** closes the private client.

The check does not track individual placements, prove collection by a player, or measure the time until an item reappears. Native item collections retain their own choices and are outside this live type report.

**Verified on Windows** with Spark 1412cbb7 and Forerunner edd7a52e. An indexed Sidewinder shotgun brought in 244 files. The first build used 45 seconds and all modes. After Undo, Redo, Save, reopen and Play, the next edit set 70 seconds, floating and Slayer only. Play changes produced a different CE609 map. Both compiled scenarios passed placement and item collection readback, and Forerunner reported the exact imported item at tick 90 on each. Stop closed the owned client. The fixture prepared matching CE source and registrations before UI interaction.

| File | SHA-256 |
|---|---|
| Blood Gulch source | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| Sidewinder source | `ac8580a914f96249fa10fd95ee10065a4513fd6147f1d1e2d768adae59407b4a` |
| Import receipt | `147c7744bde263f1fd89db6675e990799d4fb4ed30ceab28bafc970b22ab5597` |
| First map compiled and loaded | `52a487e0753d5d5a6aaf02ecb58757db9d01319711d92472c5a68dcf6ae85016` |
| Revised map compiled and loaded | `d818858f22d785518232f1ac7dbed95ad77fd49812a7b91735f6a27c117b1360` |
| Installed Spark | `325756f92fd115e1d5199aeadcaa680b5541ec91b27a002bf5988887e3c7c7b5` |
| Disposable NSIS installer | `033a608971123a4ddfb39f73f6acb4e23c8e9d404493d462639de5857fc53ce8` |
| Installed Forerunner | `088bd276418848d56aafee5bfb4254e215f361affcfbadb18a33cca668724dbc` |

## Preview world lighting in Forerunner

With a connected Windows x64 Forerunner installation, choose **Level Editor → Default renderer** beside **Play**. For a standard imported Custom Edition map, configure a Custom Edition build target first. A multiplayer import starts with local Slayer unless you select saved rules. Choose **Ray tracing** for direct light or **Path tracing** for indirect light, then **Play**. The choice lasts for this window. The preview uses the game’s NVIDIA Vulkan and OpenRemix renderer. The editor viewport and baked lighting remain unchanged. Check the playtest status for a rendered frame or fallback. Choose **Default renderer** if the package is unavailable.

For an imported multiplayer CE map choose **Set up CE build → Build for → Custom Edition**. Connect Forerunner if prompted, then use **Play**. A self-contained CE build with valid starts is required.

Windows Spark 993b847c and Forerunner edd7a52e verified both choices on a new CE campaign at 1280×720. Imported multiplayer maps and other resolutions have separate acceptance.

## Keep results for different builds

Open **Creator Studio → Playtest lab**. Choose **Add test** or use **Add starter checklist** on an editable QuickForge map. The checklist uses the selected build target. Confirm **Runtime / build** and include the specific version you played.

Enter the evidence reference before selecting **Passed**. **Stamp manual test date** records the current time. Use **Test again** to preserve an earlier outcome and start another record for the same case. Changing the test ID or build resets the outcome. Changing the evidence on a pass also clears that pass.

Save the project to keep the records. **Export evidence JSON** includes your reported results and notes. Review them for private information before sharing.

## Keep camera shots with a mission

In **Mission director**, enable a camera scene on an objective. Open **Scene music**, choose an included one-shot sound or import one from a map you own, then adjust **Music volume**. This plays once from the first shot and stops at the end of the scene. Use a dedicated track separate from the radio cue. Looping sound tags are unsupported. Save and prepare the mission again before building. When opening an editable mission ZIP, reconnect the backing track and dialogue separately.

In **Creator Studio → Cinematic timeline**, set each shot’s position, look-at target, roll, field of view and duration. Choose **Cut** for an instant change in a prepared campaign. Use **Edit cameras visually** to work with the same shots in Machinima.

For separate opening and ending scenes, leave **Play saved camera shots as the mission intro** off in **Mission director → Native mission build**. Open **Camera scene** on the first objective and play the opening shots at its start. On the final objective, select the ending shots and play them on completion. To synchronize a radio cue, choose **With first camera shot**. By default the mission waits for the sound to finish. Select **Stop sound at scene end** to cut a longer cue at the last shot. Use a dedicated sound because Halo can stop other instances of the same sound.

For a scene with one actor, create an encounter with one biped active at startup on every difficulty. In **Mission director → Camera scene → Actor animation**, choose that encounter and browse a map containing the same actor variant. Choose a full-body clip. The number next to it is its frame count. Spark looks up the clip on the biped in the compiled map. It does not copy the animation from the browsing map. For a prepared campaign with an actor at the start of the first objective and no full intro, Spark waits two seconds before the scene and its radio cue. If the actor is gone, the camera scene continues without the performance.

In **Machinima**, add a fade or flash within the scene and choose **Save effect cue**. In **Mission director → Camera scene**, select **Copy fades & flashes from Machinima**. The copy uses times relative to the first selected shot. Keep each effect inside the scene. Refresh the copy after changing the timeline or shot range. Removing the scene effects leaves the original timeline intact. Add radio audio separately.

The full intro plays **every** shot, including the ending. If both options are enabled, **Play only linked scenes** switches off the full intro and keeps your objective links. Prepare the mission again after edits, then Save and build. A mission ZIP with an intro contains the camera function in the mission file. Avoid keeping a second copy from an older export.

For recovered source, use **Read camera points** in the timeline, choose the existing point by name and click **Use camera pose**. The shot keeps its timing and links to objectives. This copies the scenario pose into your shot. To move the camera in the map, edit **Existing cutscene cameras** in Native source controls, then read the points again. Resolve any differences before preparing the recovered mission.

The export and pose matching changes have passed offline checks. Their installed controls and in-game playback remain unverified.

## Start a mission or Firefight from an exported script pack

In **Creator Studio**, open **Scenario references**. Check the encounter names, actors, group sizes and spawn areas against your editable scenario. A name match alone cannot confirm the actors or placement. If you changed a prepared round, use **Prepare native solo round** again. Preserve any hand-edited script before replacing it.

**Next build · Check working scenario** — Build a solo map copy, then choose **Creator Studio → Scenario references → Check working scenario**. Items that need attention appear first. For Firefight, check the enemy, spawn area and starting loadout. Open **Edit Firefight rules** to revise a generated wave. For a recovered mission, use **Edit encounters** or **Edit routes**. An escort’s last point must land inside its rescue area. Save, rebuild and choose **Recheck working scenario** after changes. Reopen the built map to check the compiled copy separately. Play the route to confirm the squad can reach its destination.

- In the next build, **Mission director → Export mission ZIP** includes the mission script and its HUD text when the mission uses on-screen messages. This includes objective text, radio captions, rescue failure messages and supported squad briefings. **Export mission .hsc** still saves only the script.
- Choose **Export CE script pack** for sources with manual startup. **Export waves ZIP** saves just the waves and their supporting files, even while a campaign is active.
- For automatic startup, open **Export & compile setup**, choose **Start mission only** or **Start Firefight only**, then **Export HCEEK source tree ZIP**. Leave manual activation selected if another script already starts the encounter.
- Open the Firefight manifest to check the exact actors, counts, spawn areas and starting equipment. The zone centers guide placement. Give the encounter enough starting positions on walkable ground and turn off automatic spawning. Keep the included `.hmt` file with the scripts. A combined export uses one `gs_scenario_messages.hmt` for the map. Preserve existing HUD entries and their order when adding the new text. The ZIP does not include recorded dialogue or a compiled HUD tag.

These are source exports. For a playable map with scenario tags, use the native build in **Level Editor**. Installed ZIP and in-game startup checks are pending.

## Prepare a stock Halo CE server rotation

1. Open a project and choose **Creator Studio → Halo server → Multiplayer**. Select **Halo Custom Edition (stock dedicated server)**. Use **Choose installed runtime** if needed, then **Scan installed CE maps**.
2. Set the server name and player limit. Leave public listing off for a private session. Use **Add match** for each round in order. Pick a map without its .map extension and choose a game type, such as **Team Slayer**.
3. For a custom game type, save the same name and rules in Halo CE. In **Custom Game Type Workshop**, enter where you saved it and confirm the save. Use a distinct name. Renaming a custom design updates its linked matches. Confirm the new save after editing the rules.
4. Save the project. In **Review & export**, expand **Preview init.txt**. Download the configuration alone or choose **Export private session ZIP** for the configuration, a map checklist with file hashes and setup instructions. You can also export a draft plan before all checks pass.

Spark checks the selected files again at export. If a map changed, scan again and review the new copy. The ZIP leaves out maps, game saves, co-op missions, personal notes and the location of the saved game type. Review the file before using it with a stock CE dedicated server. Spark leaves your server stopped and your existing configuration untouched.

## Play a saved CE game type

1. Open a standard Custom Edition multiplayer map with a working Custom Edition build target. Connect and review Forerunner under **Settings & tools → Forerunner → Runtime folders**.
2. Choose **Creator Studio → Halo server → Custom Game Type Workshop → New game type**. Open the new entry, give it a name of up to 11 characters, choose a base mode and set the score. For example, choose **oddball** and a goal of **50**. Save with **Ctrl+S**.
3. Return to **Level editor**. Choose your game type beside **Play**, then choose **Play**. Spark builds the map and places your saved rules in a private profile. **Map default** uses Slayer on imported multiplayer maps. **Stop playtest** closes the private client.
4. To revise a running match, edit the saved game type in the same project. Return to the Level editor and choose **Play changes**. The round restarts after validation.

Saved game types need a Forerunner build that advertises `custom_mode.gametype_file`. The installed Forerunner edd7a52e supports the default match. Use a reviewed compatible build for custom matches. The separate host export below is optional for a local test. These rules apply to the match and leave the original map and player saves alone.

### Test an edited Custom Edition map

Open the imported CE arena in **Level editor**. Choose **Private match game type** beside **Play**. Stop the playtest before switching modes. Race and Oddball can reuse a validated unchanged map. To test a revision, select a player start and change its position, team or game types in **Inspector → Player start**. Save, reopen the map and choose **Team Slayer → Play**. The [installed test](COMPATIBILITY_MATRIX.md#reusable-upstream-evidence-and-build-measurements) verified the revised copy separately from the original.

### Customize a private match

In the same Workshop entry, expand **Match options**. Leave a setting on **Use base rule** to inherit the mode’s behavior. Turn on **Teams** to see team options. For a specific starting pair, choose **Equipment intent → Custom weapons**, then pick **Primary weapon** and **Secondary weapon**. The map must contain the selected weapons. Choosing the same weapon twice gives one copy.

To check both sides of a match, choose the saved game type beside **Play**, keep **Default renderer**, select **Two players on this PC** and click **Play**. This opens two small Forerunner windows. Only the host receives the rules file. Use **Stop playtest** to close both. This test stays on your computer. To change the goal, return to the Workshop, edit **Score goal**, save and choose **Level editor → Play changes**. Both windows restart with the new rules.

[Verified in Spark 72efd3a8 with private Forerunner 156fb65145](COMPATIBILITY_MATRIX.md#reusable-upstream-evidence-and-build-measurements) on CE Blood Gulch. The installed Forerunner edd7a52e still needs the saved rules capability.

## Schedule co-op missions in Forerunner

Source implementation awaiting Windows verification. This is for Forerunner’s integrated dedicated host. A campaign played from the game menu still follows its own story order.

1. Open a project and go to **Creator Studio → Halo server → Co-op campaign**. Select your reviewed Forerunner installation and choose **Find campaign missions**. If there is no reviewed build, choose **Connect & review Forerunner**.
2. Choose the map and edition, then **Add mission**. A mission with the same name in another edition is a separate choice. You can add the same mission more than once, move it with the arrows or replace it while keeping that slot’s rules.
3. Choose **Difficulty** and **Carry standing riders** for each mission. **Host default** leaves that rule to the host. Standing riders are players on top of a moving vehicle. Seats work normally.
4. **Save** keeps the order with the project. **Export co-op preset** creates `spark-coop.toml` in a fresh location. **Open preset** or **Append preset** reads a Spark preset without importing other server settings.
5. A dedicated operator can use the file as the integrated host’s separate configuration. The preset requests an unlisted session and disables fallback games. It contains no maps, login details or launch instructions. Spark does not start the server or modify an existing host. Confirm the actual host uses the chosen file and has matching mission files.

**Hosting on another computer?** accepts a saved Forerunner `/api/maps` report when host folders differ. **Check a host’s saved order** compares a saved `/api/rotation` report with the exported order, overrides and resolved difficulties. These optional reports are read locally. A matching report confirms the schedule only. Neither a local map header nor the report establishes a playable mission.

## Export classic Forerunner rules

In **Creator Studio → Halo server → Custom Game Type Workshop**, choose a classic mode and a short name, then set the score and team rules. Choose **Save Forerunner rules (.toml)**. Keep the suggested filename in the host’s private save folder under **gametypes**. The preview shows the selector for the host. This requires a runtime advertising **custom_mode.gametype_file**. Guests do not need a copy. The export does not launch a match.

## Place a multiplayer power-up

In a new multiplayer QuickForge map, choose **Level editor → Objects & gameplay → Asset Library → Power-up**. Drag it onto the floor. If the shelf is closed, use **Inspector → Palette**. Select its diamond or find it in **World Outliner → Power-ups**. Use **W** to move, **E** to turn and **F** to frame it. **Inspector → Properties** edits the effect, time where applicable, respawn, position, facing, levitation, model and sound. **Ctrl+D** duplicates the selected pickup.

If the shelf shows **Editing kit tags**, open **Placement tools** if available or return to **All sources**. Choose an effect beside **Power-up**, then drag the button onto a playable floor. Under **Copy from this map**, choose a numbered pickup to reuse its model, sound, settings and game modes. Each drop is independent. Select its diamond to change just that copy.

In **Inspector → Properties → Copy to player starts**, choose all teams or one team's starts. Review the count and click **Copy to … starts**. This keeps the original and places independent copies where the start and pickup game modes overlap. Existing custom pickups at the same position take priority for their modes. The team selects locations only. Either team can collect the items. **Ctrl+Z** removes the whole batch.

**Change multiple respawn timers on a built CE map.** Open the map in **Level editor**. Search the object list for `spark/powerups/` to find Spark’s custom pickups. Choose **Edit matching item spawns → Selected pickups** and check the count. Enter the respawn delay in seconds, press Enter, then save. Undo and Redo apply to the whole group. Enable **Check pickups** and click **Play**. In the [installed test](COMPATIBILITY_MATRIX.md#reusable-upstream-evidence-and-build-measurements), all 32 timers loaded and the second camouflage pickup occurred four seconds later after changing nine seconds to thirteen.

Windows 4483e744 verified mode filtering, drag, Inspector editing, duplication, Undo, Redo and saved project readback. All six original templates compiled separately with MCC Tool. Windows 3097a8cc verified shelf reuse and a CE arena with 32 camouflage pickups, including Undo, Redo, Save, reopen, Play and active camouflage in Slayer. In Forerunner CE Slayer, a four-second camouflage pickup with a nine-second respawn expired, returned and expired again. Other effects still need gameplay checks.

In builds with **Copy settings to similar pickups**, edit one pickup first. Expand the control, choose the fields and destination pickups, then check the count before applying. Only pickups with the same effect are listed. Selecting a default model or sound clears that override on the chosen pickups. **Ctrl+Z** reverses the batch without undoing the first pickup's edit.

Use **Pickup game modes** to choose Slayer (including Team Slayer), CTF, Oddball, King or Race for each pickup. Leave all five selected for all games. Older custom pickups keep that default.

Choose **Browse models and sounds** in the same Inspector or in **Creator Studio → Custom power-ups**. Choose **Models** or **Sounds**, search by filename or folder and select a result. Spark searches the map’s saved build folder, including on blank maps. Clear the field to use the original model or pickup sound. If the folder changes, save the target and choose **Rescan**.

**Creator Studio → Custom power-ups** edits the same pickups. Save and build the multiplayer map with the matching editing kit and Invader. These pickups cannot be compiled into a solo scenario. Power-up edits are unavailable during a Live Studio session.

## Browse installed MCC levels

Windows f20cf327 opened 38 Halo 3, 11 ODST and 42 Reach level directories. One level per game was searched through the interface. Shared resource files were rejected. Choose **Map library → Other Halo games & Stubbs → Installed MCC maps**. Pick a level under its game. To browse a map outside the installation, choose **Open map or Xbox ISO** and select the map file.

Halo 3, ODST and Reach show a read-only tag list for recognized MCC builds. Type part of the tag path, or choose a class such as `scnr` for the scenario or `sbsp` for level geometry. The index is the original entry number. Shared resource files do not contain a level directory. Xbox 360 disc maps and Ark conversions are outside this reader.

## Move scenery and crates in MCC maps

For a [Halo 2 campaign loadout](COMPATIBILITY_MATRIX.md#halo-2-campaign-loadouts), open **03a_oldmombasa.map → Placements → Placement type → AI start**. Select a start and choose **Character**, **Primary weapon** and **Secondary weapon**. **Squad default** restores inheritance for that field. Check for a shared start warning before saving. Use **Save a copy** and select **AI start** again to check the reopened values. The squad still controls spawning. Weapon use in play is unverified.

**Outskirts example** · With the plasma pistol assigned, reopen the copy. In **Tags**, find the plasma pistol weapon, change **Ready time** to 0.75 and save a second copy. **Check with Forerunner** inspects the saved map offline. A separate [private launch](COMPATIBILITY_MATRIX.md#load-the-edited-halo-2-outskirts-copy) verified the opening cinematic, first-person view and two checkpoint writes. The edited weapon timing still needs a gameplay check.

For a [verified crate edit](COMPATIBILITY_MATRIX.md#moving-and-rotating-crates-across-mcc-games), choose **Zanzibar** in Halo 2, **Salvation** in Halo 3 or **SC100** in ODST. Halo 2 opens directly in **Placements**. Choose **Crate** for the dumpster. In Halo 3 and ODST use **Edit placements → Crates**. The list uses the game’s object category, so it includes the light on Salvation and the truck cab on SC100. Choose **Scenery** on C100, which has no local crates.

In **Map library → Other Halo games & Stubbs → Installed MCC maps**, choose a level under Halo 3, Halo 3: ODST or Halo: Reach. Select **Edit placements**, choose **Scenery** or **Crates**, then select a placement in the list or on the overhead map.

For a small move, open **Fit map** beside **Top view** and choose **16× selection**. Click **Move on map**, then click where the object should go. Right increases X and up increases Y. Height stays fixed. **Cancel move** exits without changing the object. You can [move a crate and edit scenery in one copy](COMPATIBILITY_MATRIX.md#place-a-crate-by-clicking-the-map) on Zanzibar, Salvation or Tayari Plaza. Use **Undo** once to reverse the last move or twice to undo both edits.

For exact coordinates, enter **X**, **Y** and **Z**. Change **Yaw**, **Pitch** or **Roll** in degrees. Press Enter or leave the field to apply the edit. Use **Undo** and **Redo** to compare. Pick **Save destination → Spark exports folder → Save a copy** to reopen a separate map. **Browse tags** shows the saved copy's tag directory.

**Sierra 117 example** · Under Halo 3, open **010_jungle** and choose **Edit placements**. In **Scenery**, select the first **pda** and increase X by 0.5. In **Crates**, select the first **crate_space_a** and decrease Y by 0.25. Choose **Save a copy** and check both coordinates in the reopened map. A [private Forerunner check](COMPATIBILITY_MATRIX.md#play-the-edited-halo-3-sierra-117-copy) reached the evacuation objective. Spark does not launch this campaign from Save.

**Tayari Plaza example** · In ODST, choose **SC100**. In **Scenery**, select the first **odst_pod** and increase X by 0.5. In **Crates**, select the first **truck_cab_large** and decrease Y by 0.25. Save a separate copy and check both positions. [The edited copy reached solo play](COMPATIBILITY_MATRIX.md#play-the-edited-odst-tayari-plaza-copy) through an isolated Forerunner test. **Save a copy** does not install or launch the level. Leave the installed MCC maps unchanged.

These builds support moving and rotating existing placements with valid local references. Spark leaves scale, palette, BSP membership, collision, lighting and navigation data untouched. Keep moves within the same playable area. A successful copy check does not establish in-game loading, updated collision or recompilation. Tag browsing stays read-only. Xbox 360 files and Ark conversions use different formats.

Verified on Windows 2ad7ebd6 using salvation, c100 and 20_sword_slayer. [Source and copy hashes](COMPATIBILITY_MATRIX.md#reusable-upstream-evidence-and-build-measurements).

## Edit CE wind and fog

Windows 4483e744 verified Beaver Creek wind and fog through Save, reopen, CE compilation and extraction. Visual differences remain unverified. Start with editable Halo Custom Edition working tags and a validated Invader build. In **Tag editor**, choose **Wind** or **Fog**, select a tag, then choose **Properties → Edit wind** or **Edit fog**. Wind varies around the level's base direction. Fog changes affect areas assigned to that fog tag. If the source contains weather particles, choose **Weather particles → Properties → Edit weather particles** and select a weather type.

Choose **Preview weather changes → Accept as new source revision**. To reverse the edit use **Restore before-edit tag**. Save and choose **Runtime and tool details → Build CE working tag edits**. These controls change existing tags. They do not add a new weather volume.

## Change what an effect creates

Windows 4483e744 verified the Beaver Creek explosion edit through CE compilation and extraction. Choose **Tag editor → Effect → Properties → Edit effect**. Under **Event, part or emitter**, choose an existing part. Its picker lists matching tags in the current map. Use **Filter compatible tags** to find sounds or other entries beyond the first 100. For example, the Beaver Creek frag grenade explosion has separate parts for impact damage, shock wave, sound, particles, surface mark and two lights. Choose a different sound without changing damage, or edit several parts together. Object parts keep their native type and expose launch speed, spread and spin.

To layer a second light, sound or other part, select the original and choose **Duplicate part**. Use **Duplicate emitter** for another particle stream. Accept the preview and select the new last entry of that type in the same event. Assign its tag or adjust its settings independently. **Remove part** and **Remove emitter** also open a preview. Finish pending value edits first. Each CE event holds up to 32 parts and 32 emitters.

For value changes choose **Preview effect changes**. Check each path before **Accept as new source revision**. Save, then choose **Runtime and tool details → Build CE working tag edits**. Test the resulting map copy. Shared effects change wherever they are used.

## Replace a particle link

Pending installed verification. In **Tag editor → Effect → Properties → Edit effect**, select an emitter or particle system part. Choose a replacement from the same map in **Emitter particle** or **Particle system source**. On a particle system, **Initial burst** changes the physics link for the whole system. Select an **Appearance** state to change only its physics. Only existing links of matching types are editable. Extract missing working tags with their dependencies before previewing.

Choose **Preview effect changes** for effects or **Preview particle changes** for particle tags and check the old and new paths. **Accept as new source revision** saves the working tag change. Save the project and rebuild a map copy to use it in game.

## Follow an effect into a particle system

Source changes pending Windows acceptance. In a CE project with editable working tags, open **Tag editor → Effect → Properties → Edit effect**. In **Event, part or emitter**, pick a part ending in `.particle_system`. For example, Beaver Creek's frag grenade explosion links to **explosion med**. Set launch speed and spread there. Accept or reset pending changes before choosing **Open particle system**.

In **Type and state**, choose **Initial burst** for count and radius, **Emission** for timing and particles per second, or **Appearance** for size, rotation and tint. To edit a system directly, choose **Particle system → Properties → Edit particles**. The system is shared by all effects that reference it. Choose **Preview particle changes → Accept as new source revision**, save and use **Build CE working tag edits**.

**Open system physics** from Initial burst to adjust the movement of the entire unattached effect. Choose **Open particle physics** in an appearance state to edit individual particles. The two links can point to the same physics tag. To open it directly use **Tag editor → Particle physics → Properties → Edit particle physics**. Set air and water drag, density, wind, gravity, collisions, bounce and surface friction. Choose **Preview physics changes** and review the shared edit before accepting it. Invader computes the cache values during compilation.

## Edit effect timing and particles

Start with a Halo Custom Edition project that has a validated Invader build and editable working tags.

1. In **Tag editor**, filter for **Effect** (`effe`). Open an effect such as `weapons/plasma pistol/effects/impact dirt` and choose **Properties → Edit effect**.
2. Under **Event, part or emitter**, choose **Timing** for the event delay, duration and skip chance. Choose an emitter to set the particle count, spawn area, speed, spread, spin, size, tint and offset. The dot marks a group with pending changes. **Reset this group** leaves other groups alone.
3. Choose **Preview effect changes → Accept as new source revision**. Use **Restore before-edit tag** to undo that source revision.
4. For a shared appearance change, select the emitter again and choose **Open shared particle**. Adjust its lifetime, fades, size and animation. This affects every effect using that particle. Preview and accept the change.
5. Save, then choose **Runtime and tool details → Build CE working tag edits**.

These controls edit existing events, emitters and particle definitions. Forerunner stores counts in a byte, so use 0–255. In split-screen the runtime can reduce the count. The link requires a unique matching particle in the current tag index.

### Windows Latest e8caeb57

The installed desktop test selected `weapons/plasma pistol/effects/impact dirt`, changed the event delay to 0.02–0.04 s and confirmed both reversed ranges and a count of 256 were rejected. Resetting the emitter preserved the timing change. It then set 11–15 particles, 32° spread and first tint ARGB (1, 0.55, 1, 0.3). After accepting, restoring and reapplying the effect, **Open shared particle** led to `effects/particles/energy/smoke c generic`. Lifetime changed to 0.45–0.75 s and radius multiplier to 0.8–1.35.

Save, reopening and compiling both revisions together passed. Invader extracted the output and matched 60 effect fields across eight groups and eight particle fields. The input hashes stayed unchanged. Forerunner rendered Blood Gulch BSP 0 on D3D11. The capture did not verify the changed burst in motion. The installed test is `SPARK_LIFECYCLE_PARTICLES` in `scripts/test-workspace-lifecycle-native.mjs`. Field definitions follow Invader's HEK effect and particle schemas. The runtime count limit follows Forerunner’s `source/effects/effects.c`.

| Evidence | SHA-256 |
|---|---|
| Spark | 4b989fb8b08ea99172032d771c844a63ab9d5e8ee76699fcda6cb153f46996e2 |
| Temporary NSIS installer | f49eb91238803752f16d017742457f23973c13b68aaf13f47b0fafd8a3118eae |
| Rebuilt CE map | 8d5024b5ff4170e759a9b0fd45a08406fe9011477144c0bdb55fb428b5eb1589 |
| Forerunner | 4102425ace6369ce407e073a4c758f91222be8a728ec54345ab7594fd47904ea |
| Frame | 7914559ce574be833ab536ad5c5002180056fc2263fe4de1dab0d1f73702cac7 |

## Change projectile flight and fuse

Windows f20cf327 verified edits, restore, Save, reopen and native readback for the Beaver Creek plasma pistol bolt. Forerunner edd7a52e rendered the resulting map in D3D11. Combat behavior remains unverified.

In a CE project with editable working tags choose **Tag editor → Projectile → Properties → Edit flight and impacts**. Switch **Projectile settings** to **Flight and fuse**. Set the launch and final speeds, gravity in air and water, range, guided turn rate and arming delay. Choose when the fuse starts and set its shortest and longest times. Two zeroes disable timed detonation. Forerunner currently waits for a stop or attachment even with **After first bounce** selected.

Choose **Preview flight changes → Accept as new source revision**. Save and use **Runtime and tool details → Build CE working tag edits**. These settings apply to the entire projectile. Material responses are edited separately.

## Change projectile impacts

1. Open a Halo Custom Edition project with a validated Invader build and editable working tags. In **Tag editor**, filter by **Projectile** (`proj`) and select the projectile tag, for example `weapons/plasma pistol/bolt`.
2. Choose **Properties → Edit flight and impacts**. Select **Impact material**, then choose the normal and alternate impacts. The alternate still depends on the tag’s angle, speed and target rules. **Skip alternate (%)** controls how often to bypass it.
3. Choose **Preview impact change → Accept as new source revision** before switching materials. **Restore before-edit tag** reverses that revision. Save and use **Runtime and tool details → Build CE working tag edits** to compile.

In the pending Windows build, expand **Impact effects** and search by name or folder. Choose an effect for normal contact, alternate contact or detonation. **None** clears that slot. **Reset this material** discards unaccepted changes. Accept the material before using **Edit normal effect**, **Edit alternate effect** or **Edit detonation effect** to change the shared artwork and timing. A different assignment affects just the chosen response. Changes to the shared effect itself apply wherever it is used.

A disposable Invader check on Beaver Creek changed the three Stone slots of the plasma pistol bolt, compared all 99 slots and restored the original listing. Dirt, sand and stone effects resolved 18, 12 and 22 recursive dependencies respectively. Installed Spark acceptance and gameplay verification of the assignments remain open.

Open **Impact conditions and motion** to set the alternate response’s angle, speed and unit limits. A glancing hit is 0° and a direct hit is 90°. Set both ends of a range to zero to ignore it. Choose **Use normal impact** to turn the alternate off. **Alternate only on units** excludes walls and ground. For a ricochet, **Rebound loss** slows motion away from the surface and **Slide loss** slows motion along it. **Pass-through loss** applies to objects. Forerunner treats solid world surfaces as attachment or detonation instead of pass-through.

### Impact conditions verified on a04cf4a7

The installed editor changed the CE plasma pistol bolt on Stone. The test selected Bounce and an alternate Detonate at 25% skip, limited to units, 15–60° and 2–40 world units/s. It set angle variation to 3°, speed variation to 0.125, rebound loss to 35%, slide loss to 12.5%, pass-through loss to 20% and effect scaling to angle. The unit limit deliberately excludes ordinary terrain from the alternate response.

Restore, reapply, Save and reopen passed. After CE compilation Invader extracted all 33 rows and confirmed these fields within native precision, including the unchanged rows. The original map and extracted tag hashes matched. Forerunner rendered BSP 0 on D3D11. Direct collision behavior remains unmeasured.

| Evidence | SHA-256 |
|---|---|
| Spark | 3dabe39b605bee8828ba9a75d933d943183a2704fe7422f2a76f4de5739cfcb1 |
| Rebuilt CE map | 196eaeccbeef9323b597cd83b87f69b699ed6d45c9f2808bf64ecb698ac82981 |
| Forerunner | ca48736af3936850f8f576796ae304b9e3a516647e5efe5d14faa9373a35e3c5 |
| Frame | 13a616b40e08fca2ee663f8ac9e3ca6949efc12522ddf9706adcf7411891e5fb |

### Original response checks

Windows build `80192082` passed the installed Blood Gulch workflow. Stone used Bounce, Detonate and 25% skip. Restore, reapply, Save and reopen passed. Invader extracted the rebuilt projectile and matched all three fields for all 33 materials. Original map and extracted source hashes stayed unchanged. Material order follows Invader HEK MaterialType. This edits existing response rows and preserves the tag’s existing effects and conditions.

The private D3D11 run rendered Blood Gulch BSP 0 with 5,503 triangles. No impact event was measured. The test used `scripts/test-workspace-lifecycle-native.mjs` with `SPARK_LIFECYCLE_IMPACTS=1` and isolated recovered CE tags.

| Evidence | SHA-256 |
|---|---|
| Spark | 1f37289fdb32049549008897db1889a652b737e8de31fd237bc2753c80ecc61a |
| Original CE map | 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c |
| Rebuilt map | 4bd836c1ec41726daa37b8ed5a93f9967829b2d5e21fac7e25fed02ce0332701 |
| Forerunner | 04e2c87bd298fe230249847fcaf2717bd94c76aea992546cb0acd67381f100d4 |
| Frame | 67f0e59b91e57e3be3896a241c4174539ca76d60bfa4ed11d9c36175dc5318b1 |

## Bake additive lamps

In a saved Custom Edition project with matching editable source, select **Level editor → Inspector → Scene → GPU lightmap preview**. Pick the page and native resolution. Set **Emitting surfaces** to 100% to use the lamps’ authored power and color. **Sunlight bounce** controls reflected sunlight separately. Keep some original lighting to preserve existing shading.

Choose **Preview lightmap → Review GPU lightmap in working tags → Accept as new source revision**. Save, then choose **Runtime & tools → Details → Build CE working tag edits**. If Invader rejects the stock Longest extraction, open **Build & playtest → Engine build targets → Stock CE source recovery → Review known CE corrections**. Create and select the separate corrected source before editing.

Windows Latest 40089f2e used CE Longest with extracted source and a prepared Invader profile. With 80% original lighting and zero sunlight bounce, switching emission from 0% to 100% brightened 6,667 texels. The 916 ms preview sampled eight lamp directions over 2,140 triangles. After acceptance, Save, reopen and compilation, Forerunner D3D11 decoded page e4c50351-0 with zero mismatches across 65,536 RGB565 texels. The original inputs were preserved. Peak desktop VRAM change was 219 MiB. This covers one CE page with existing UVs. Other shader blends, automatic UV generation and multi-bounce transport remain outside this check.

| Private artifact | SHA-256 |
|---|---|
| Spark | 8f8e5ebc8076cbfc069aceadfeac00b05bb53872c636342384a4e84e8481ac02 |
| Temporary installer | 391c7bc127655f89d66aac83693748232b9dcbe3b305e423544d937184addcbd |
| Rebuilt Longest | b7fa6523e84ec424e61f68ca169d9a5c2d5b85be8590adc6af0e53c1181fd1d1 |
| Forerunner | 31bd7dbba88c18231dad7d8561fa1199f728774d63343aab1188ed031a28b912 |

## Workshop lighting and revised exports · Windows Latest 4cd45cc9

For a saved MCC Halo 1 Workshop project, use **Level editor → BSP Workshop → Halo material paths & player starts → Lighting & fog → Bake lighting & rebuild**. Return to **Objects & gameplay → GPU lightmaps**. Keep the native resolution. **Keep original lighting** blends the compiled page into the preview. Choose **Preview lightmap → Review GPU lightmap in working tags → Accept as new source revision**.

After the page confirmation, save and reopen the project. Choose **Runtime & tools → Details → Build working tag edits**. On Custom Edition the button reads **Build CE working tag edits**. Once the build finishes, open **Build & playtest → Export map or share → Check with Forerunner on export → Create mod ZIP**. The export now follows the verified working-tag rebuild. Starting a new geometry bake can replace these edits.

### Installed checks

- MCC connected rooms, corridor, ramp, four starts, two hills, timed Conquest rules and filtered weapon pickups. The H1A lightmap had one 128 × 64 page with an empty closing sequence. At 80% original lighting, 58 triangles covered 1,458 texels. The source edit survived reopen. The mod ZIP reopened with the revised map hash. D3D11 host and guest on the same PC each matched all 8,192 RGB565 texels of page e86306ed-0 when accounting for image row direction. The host recorded one award to the capturing team. Both clients ended at 92–100. Peak observed desktop VRAM change was 688 MiB.
- Custom Edition connected rooms used the Rat Race alpha grate with its separate bump mask. Of 262,144 texels, 89,398 were below the alpha cutoff. After two GPU edits, save, reopen and native compilation, D3D11 readback changed both 32 × 16 pages. The 16 × 8 page retained SHA-256 `0ebbcb53c863c260f2931af6c88d8e0e9cfc9260d08f7d5f25019d79294de45f`. Peak observed desktop VRAM change was 372 MiB.
- These checks cover embedded textures. External texture packs, exact grate shadow appearance, full indirect lighting, additional skies and retail MCC playback remain outside this result. The two runs used different Forerunner builds. QA removed both temporary workspaces.

| Artifact | SHA-256 |
|---|---|
| Spark | `91260735d7864d88c322098451377e6214a1381e6c5c2aa7824a3213281fe478` |
| Temporary NSIS | `6358524be4934c573480e051aeef7ed89184a90ebf21c370f2d095233252d380` |
| MCC source build | `46b4ad5f09286d962352df772bfc7d772c29013cf127d6b1b1d8452ba24a6283` |
| MCC GPU build | `0e97113b7a5d767637d2c76dbb624b3297d2b62d656240e77bac212305600bec` |
| MCC mode | `be05c717e204cbe50a6627e329bdd1e0a21d07c1974ce9c436ecfa65dc5c712b` |
| MCC ZIP | `8f159f8c0b420054ce1347d88632169d7440599c26ddfeec695d267f5c2fbc76` |
| MCC test Forerunner | `3d603e169e6e5082e68bc40d3256401242d81e58dd79f99732bf6b22271b0cdb` |
| CE grate source build | `c305349c34dac598aadd768ff511f9bb9aa60069c85eaa9745715eb1ca1aa198` |
| CE grate GPU build | `78e73a3dacc3739d1282d8c6190cf151335fe522d9bc914a6021a1c5358072cb` |
| CE test Forerunner | `472099ed2dc576ff7a99daff67d1d570a5ec4cc9a59103a3e2293e35660ca86d` |

## Blended Workshop lighting · Windows 8fc60795

After the native bake, open **Level editor → Objects & gameplay → GPU lightmaps**. **Keep original lighting** starts at 80% of the compiled page. Reduce it for stronger new lighting, or set it to zero for only the new bake. This uses the last compiled map. Rebuild working tags before blending against an accepted edit on the same page.

Choose **Preview lightmap → Review GPU lightmap in working tags → Accept as new source revision**. Wait for the page number and confirmation. Use **Next page** to repeat. Save, reopen and choose **Runtime & tools → Details → Build CE working tag edits**. A geometry rebuild can replace the lighting edits.

The installed CE connected-room check accepted two pages at 80%, kept a single preview after refresh and verified the selected page after each edit. The saved working bitmap hash survived reopen. Forerunner D3D11 captured frames 240, 480 and 720 for both builds at 640 × 480. Decoded RGBA hash prefixes for bitmap e2840110 follow.

| Page | Native size | Sunset | Revised |
|---|---|---|---|
| 0 | 64 × 64 | 08bd9773 | 14032166 |
| 1 | 64 × 32 | f3c4c5d7 | 85c67c31 |
| 2 | 32 × 32 | 116c2410 | 116c2410 |

Page 0 mean luminance among its 1,521 nonblack texels was 79.89, up from 32.89 in the earlier direct-only run. Chart coverage and padding differ from the stock bake. This measures decoded pixels. Visual parity, installed cutout shadows, MCC Workshop blending and multiplayer acceptance of this revision remain open. Peak observed desktop VRAM change was 356 MiB during this run.

- Original CE build SHA-256 `0831e6219ce8d621c5326733fbb4a424f353de2ab3bd83cc80f9db76b34bad8f`
- Revised CE build SHA-256 `7bd8662eb01744c9b075b3f521bde0f51f75612d5b860d85bf532917001e3426`
- Forerunner SHA-256 `90a3fe41cd56141e764bb7cfb1f0834d5e8da0d089429721a6378c00383f9645`
- Spark SHA-256 `e8179865265e41aa7d2772f5ab4c3f97a049e996587277147852bbef1228d8e6`
- Temporary NSIS SHA-256 `8cab2653ae008936dc169e1a9155230fb403dad0646ca90cdf140b09f1526ccd`

## Earlier Workshop GPU check · Windows d195e011

1. In **Level editor → BSP Workshop → Halo material paths & player starts → Lighting & fog**, choose the sky and lighting, then **Bake lighting & rebuild** to create the native pages.
2. Return to **Objects & gameplay → GPU lightmaps** beside **Connect this build**. Pick a page, keep its native size and choose **Preview lightmap**. The preview uses saved lights and compiled surfaces. That earlier build did not blend in the original radiosity.
3. Choose **Review GPU lightmap in working tags → Accept as new source revision**. Wait for confirmation. Save and reopen the project. Use **Runtime & tools → Details → Build CE working tag edits** to keep the edit in the compiled map. A fresh geometry build can replace it.

Installed CE check with two rooms, corridor, ramp and kit pistol. Page 0 at 64 × 64 covered 801 texels on 32 triangles. The first 15-second acceptance check timed out. A new run with a longer bounded wait verified the changed tag across reopen. Forerunner D3D11 rendered the original and revised maps at 640 × 480. Bitmap e2840110 page 0 changed from 08bd9773 to 5639325f by decoded RGBA hash. Pages 1 and 2 remained identical (f3c4c5d7 and 116c2410). Mean luminance among lit texels fell from 119.82 to 32.89. Indoor bounce quality, cutouts and MCC Workshop page acceptance remain open.

- Sunset map SHA-256 `f0edf9bab91e22247253ee89df3855631918d0c35b11af39a6f89c15bf2cf887`
- Revised map SHA-256 `c466ab1cf8fe90ee05c76a672563ab13f9926e19e1c13fc428d13be3fa26171f`
- Forerunner SHA-256 `825cd644af66233c2e93ba2cb0a1b6e77d47fae95c801ae3541c9e47e0b93cac`
- Spark SHA-256 `3c667f7878350552be24fa45fe7eb9f47426e190dee1cebdb371bb5d90a40f78`
- Temporary NSIS SHA-256 `0f0e6368a2754cbe3af4953bf4c8b6a7b10637f890c52ec7fced6b9615808fd4`

## Revising room lighting · Windows 6923e527

Open **Level editor → BSP Workshop → Halo material paths & player starts → Lighting & fog**. Set **Halo sky tag** to a sky in your build folder. Choose a preset and adjust the light or fog. **Restore saved lighting** returns the preview to your last applied settings. The backdrop stays in the editor.

Choose **Draft** or **Final**, then **Bake lighting & rebuild**. Check the build result before playing. The quality setting is shared with **Objects & gameplay**. Replacing or clearing the sky keeps your preview and removes the old sky’s bake settings. Undo restores them. Bake again to apply the preview to a new sky.

[Installed Sunset and Night results](BSP_WORKSHOP.md#connected-room-lighting-revisions) cover three native radiosity pages per build. **Inspector → Scene → GPU lightmap preview** is a separate workflow.

Windows executable SHA-256 `a144da27ec4761f52b04c623ac685f14d330330f5540c0e60fecf89f7a29ed2b`. Temporary NSIS SHA-256 `fc4dced21886b0b195d8b96513bad55235f05c626e86b15d9c766316ae585a2d`.

## Connected rooms · Windows build 9a468f49

1. In **Level editor → BSP Workshop**, choose **Two rooms + corridor + ramp**. Leave automatic starts on to use the project’s game mode. Team Slayer and CTF place the teams in opposite rooms. Solo modes get one start. Existing starts stay in place.
2. Under **Halo material paths & player starts**, set the floor shader and sky. Edit each start’s X, Y, Z and **Facing (degrees)**. Zero faces along positive X toward the corridor from Room A. Use 90 to face the ramp from its low side.
3. In **Doorway portal**, add exact portals at X 8 and 20 for this example. In **Objects & gameplay → Asset Library → Editing kit tags**, drag in a vehicle. For a straight drive, place the multiplayer Warthog at (5, 0, 0.5) with zero rotation. Keep the lane clear.
4. Save, reopen and use **Build map** with the [Custom Edition setup](#editing-kit-placement--windows-build-9c1f2c94). **Play** starts a local test with reviewed Forerunner. The recorded traversal checks used a separate isolated Forerunner launch with scripted input.

[Native traversal evidence](BSP_WORKSHOP.md#rendered-custom-edition-traversal) covers one connected BSP. Normal boarding passed in the [three-room CE test](BSP_WORKSHOP.md#installed-doorway-and-driving-check). Independent regions and network play remain separate.

Windows executable SHA-256 `55c8cdf7a87f6790b2e72bcba78fa47bc59d47cb61bf52b0b911c0ebe96a01bc`. Temporary NSIS SHA-256 `29b49c0ef93435aab3360e380d9c3838eda3f78dc18f73c00b46f57a60a7e3b5`.

## Pickup game modes

In a new multiplayer Workshop map, open **Level editor → Objects & gameplay → Asset Library → Editing kit tags**. Search for a weapon, equipment or item collection from the build folder. Drag it onto the map. Select the pickup and open **Inspector → Properties → Pickup game modes**.

- New and existing pickups follow the map mode until you choose a custom list. Select every mode that should include the item. Slayer and Team Slayer share one setting. Keep at least one mode checked.
- Choose **Follow map mode** to remove the custom list. If the current mode is excluded, the pickup remains editable in Spark and is absent in that match.
- Set **Respawn (seconds)** and save. Player starts have separate **Spawn game modes** controls. Check that each side has an eligible start.
- For native lighting, use **BSP Workshop → Halo material paths & player starts → Lighting & fog → Sunset → Bake lighting & rebuild** with a working sky and matching source kit. Then use **Build & playtest → Export map or share → Check with Forerunner on export → Create mod ZIP**.

**Installed Windows 66d4c03e**. The native workspace lifecycle check with SPARK_LIFECYCLE_LIT_PICKUP and the connected counter setup below used the H1A kit with a verified subset of its tags. Starting with a blank MCC project, it created two rooms, a corridor and a ramp. It dropped a shotgun for Slayer and King with a 17-second interval, placed a Slayer-only flamethrower, exercised filter reset, Undo and Redo, changed to King, saved and reopened. The revised map kept four Slayer starts and two King starts. It compiled with Sunset lighting and four linked visual rules, passed native package validation and reimported the ZIP with the identical map hash.

Local D3D11 Slayer reported both weapons in eight samples. Two stationary D3D11 Team King peers on loopback reported the shotgun and no flamethrower. The host read pickup filters 2,4,0,0 and 2,0,0,0 with intervals 17 and 30. Both peers decoded the same nonblack lightmap. Red held hill 0 by tick 151, unlocked hill 1 at 210 and received one award at 211. All eight observed ticket changes reached the guest by the next 30-tick sample. Both finished at 100/92. An earlier run ended one ticket apart at tick 631 during the normal three-second drain. The extended check observed that drain at 631 and the matching guest value at 661. Sampled desktop VRAM peaked 663 MiB above baseline.

These checks verify mode-specific spawning. Elapsed respawn after collection remains unverified. Desktop weapon placement was exercised. Equipment and item collections have compiler tests only for this filter, and the VR controls were not exercised on a headset. This bake used native radiosity. GPU baking, AI, separate computers and a full round remain separate checks.

- Map SHA-256 4d05b6f3d9d0fe865b3d21930ab0daaca264bc666c603118485b555cdca77079
- Mode SHA-256 a04b11306883cffe52f671e1cc201a5a34757792df51b52ee1cf606d8c7f96e9
- ZIP SHA-256 a27577ece3916b4217fd213c4c66a383d6457cf6654c235755ce58da655035dd
- Forerunner SHA-256 abafd9fe67de8af699fccadee7537701351f0c0c43a28332082c91c7b5ea156c
- Native lightmap e86306ed-0 TGA SHA-256 00391a451d42bb2e7226e8d36b4e0071c6ce8e90d20949bf6a7c5078867236cb

## Duplicate a gameplay sequence · Windows 104bd5e9

In **Creator Studio → Game modes → Logic / Events**, click **Duplicate** next to a sequence name. The copy appears immediately below the original, switched off. It keeps the same objects, variable names and actions. Change the targets you want to separate, then check **Enabled** at the bottom of the copy. Undo and Redo apply to the entire duplication. A map can contain 32 sequences.

**Example for Team King**. Use the Blue breach setup below with Conquest and two hills. On **Hill 0 · Blue owns**, choose **Change variable**, name it Blue breach and add 1. Add **Wait** for 2 seconds and a second **Change variable** adding 1 to Blue breach. On **Variable reaches a value**, choose Blue breach and set **At least** to 2. Unlock hill 1 and award one Blue point. Keep both sequences set to **Once**. The delay starts on capture. It does not require continuous ownership.

Duplicate the capture sequence. Choose **Hill 0 · Red owns**, change both variable names to Red breach, and enable it. Duplicate the reward sequence, select Red breach, change the reward team to Red, and enable it. The two teams now have independent counters. For fixed starting sides, use CTF-compatible starts for both teams and enable **Force Team Spawns** on the host. Team King alone can put either team on either start.

Installed Windows acceptance used the existing workspace lifecycle check with SPARK_LIFECYCLE_COUNTER, PHASES, REWARD, CONQUEST, SCORE_CHECK, KING_PAIR, CONNECTED_MATCH, LAUNCH_ONLY and FIRST_ROOM enabled. Blank MCC map, two rooms, corridor, ramp, four starts, two hills, four visual sequences, duplicate Undo/Redo, save, reopen, revise starts, H1A compilation, checked export, ZIP reimport and two rendered D3D11 loopback peers. Both peers used stationary inputs and reported 19 samples each. Red held hill 0 by host tick 151. Hill 1 was locked at tick 181, unlocked at 210 and the host recorded one Red award at 211. Both peers showed 100/98 near tick 240 and 100/94 at 570–571. Ordinary hill drain also cost tickets. The scripted award count stayed at one. Peak sampled desktop VRAM change was 680 MiB. The fixture used prepared kit and runtime paths. This verifies the Red branch and replicated match results. It does not prove fixed-side spawning, replicated script variables, the Blue branch on this map, a full round or separate machines.

- Map SHA-256 dccb5842f4af602b1a34766b5ad87943fa06bccb60452a0c3b45980baf21bf1d
- Mode SHA-256 86645dbcbc863a17f4af07ee59a365c2c87c2c48c3f67fbffaadaab0782a4ca2
- ZIP SHA-256 48f89b7a305ae7d7ec5b700fc405c5dfcb5c12f2140451fb23e93fcb73d46dc2
- Forerunner SHA-256 c98804946b77689b72c915f5297b095346272cb6dbd126a9f41325f9c726451e

## Visual counters · Windows build 6f6d1b88

**Level editor → Objects & gameplay → Inspector → Properties → Logic / Events → Add sequence**. Choose **Timer**, set one second and clear **Once**. Choose **Change variable**, name it Stage and enter 2 in **Change by**. Negative values subtract. Counters start at zero and stop at either limit (±32,767). Use **Set variable** to reset a counter.

Add a second sequence. Choose **Variable reaches a value → Stage**, choose **At least** and enter 6 under **Value**, and leave **Once** checked. Choose **Set variable**, name it Gate and enter 11. This stores a number for other rules to use. To move a physical door, choose a device action and target a placed door instead. Each game tracks variables locally.

Installed check with SPARK_KIT_LOGIC, SPARK_KIT_LIGHTING and SPARK_KIT_PASSAGE enabled in scripts/release/smoke-windows.mjs. Two connected rooms, recovered pistol, native Draft lighting and visual rules. Saved, reopened, revised the increment through Undo and Redo, changed Gate to 22 and rebuilt. Both CE maps rendered three nonblack lightmap pages in local D3D11 Slayer. Forerunner SHA-256 30c427c3e80646744091e72f969988d252fcfa6197397b15d70baef19b42f124. Native console inspection sampled Stage, Gate and Countdown without assigning gameplay values.

| Map SHA-256 | Stage and Gate before threshold | First sample at threshold |
| --- | --- | --- |
| 659d5c6116528251b877d104869026fe681ddc72ed30f874059aba5156b6203f | 4 and 0 at tick 76 | 6 and 11 at tick 106 |
| 4c9f41715545a5847cbd5845d48aca8a31ac5e08f65fd8d036580b34368373b1 | 5 and 0 at tick 166 | 6 and 22 at tick 196 |

Both countdowns dropped by 20,000 once, stopped at −32,767 on the second step and stayed there. This check covers local native script execution. Peer synchronization, campaign checkpoints and GPU baking remain separate.

## Terrain and glass textures · Windows Latest a2ee55be

Select a terrain face in **Level editor → Inspector → Details → Shared material**. Choose **Replace** beside **Bump map**. Alternatively, open **Shared tag**, search for the shader by name, then open **Textures & materials → Bump map**. For glass with an existing **Detail map**, that layer is editable too. Use the reset arrow to restore one layer. Edits affect all surfaces sharing that shader.

Use a matching bump texture. Its alpha can determine which parts of a grate cast shadows or how glass reflects light. Changing only the base color leaves those effects intact. If the mask cannot load, resolve the missing image before baking. For CE, Save and use **Build & playtest → Build for Custom Edition** with the matching tags, then **Build history → Export map or share → Create mod ZIP**.

Installed CE Blood Gulch changed **metal flat generic** from **metal flat generic bump** to **cliff rock bump**. The shared tag picker, Undo, Redo, Save, reopen, Invader build and ZIP reimport passed. Compiled readback matched 20 base textures, four multipurpose maps and one bump map. Forerunner D3D11 played the revised map to tick 690 at 640 × 480 capped at 30 fps. The 546 measured frames after warmup had a 33.338 ms p95. The observed desktop VRAM drop peaked at 371 MiB. This did not establish pixel parity for the changed metal, glass or cutout shadows.

| Artifact | SHA-256 |
| --- | --- |
| Installed Spark | c94ba30f9b100187ead0d203a99fa10bece6ed96cb6db4be15da2bd482e93cc2 |
| Temporary NSIS installer | b7f7866512940e084257ea1de429538f80d6b98473589ad6521f6fdba1b20339 |
| Original CE Blood Gulch | 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c |
| Compiled and reimported map | 873b009afd5211bdb657926774364bad5d6f1a8902b1b814f8475c5724fa72cd |
| Test ZIP | fa5c94e3dc9a00e06787e34c1bf4a4a374fcfaa2a09e33457082e7b6d08daeaa |
| Forerunner tested | eb8d4bd5c98b469033761a546a4e6af1617448cec757ea4cd9653344d90888df |

## First-person model swaps · Windows Latest 4b9f00a9

In **Level editor → Inspector → Shared tag**, choose **Preview first-person model** or change **First-person model** to open it automatically. Open **Textures & materials · First person** to edit the held weapon. Hide the preview to edit the pickup. Check each material in the list. A warning identifies the layer if the replacement fails or loses detail. Local images are previews only.

Installed MCC Blood Gulch verified pistol → plasma cannon, rendered first frames through Undo and Redo, hiding the preview and restoring the original reference. The source map hash stayed unchanged. This check did not verify a native gameplay swap. GPU cutout shadows now use edited base alpha when no separate bump mask exists. Edited mask gameplay readback is still pending.

## First-person models and private matches · Windows build 255a744f

**Level editor → Inspector → Shared tag → Preview first-person model** shows the held weapon. On MCC Halo 1, changing **First-person model** opens the preview automatically. Expand **Textures & materials · First person** to edit its surfaces. Choose **Hide first-person model** to return to the world model. The two meshes may use different shaders. The Xbox and Custom Edition model links are read-only.

**Level editor → Objects & gameplay → Play** saves, builds and opens a private local match for a configured Custom Edition Workshop map. Connect and review Forerunner first. Use **Stop playtest** before changing the map and playing again. The six classic modes use their built-in variants. Choose the required player starts and objectives in the editor. This path does not host a network game.

On MCC Blood Gulch, the installed Inspector rendered the plasma cannon after changing the pistol reference, restored the pistol on Undo and rendered the cannon again on Redo. The test restored the reference and verified the original map hash.

In the room workflow below, the first compiled cache had SHA-256 `a48ca3d83129cb1849fbc270e870e819bf406c6f419fc2d6e3333e6d5d486359`. Changing the first player start X to −3.5 and clicking Play without a separate Save produced `007226003316b04b247fa7425dc77a8d3d1415a0b4f50ce7f3580a7fb99a597c`. Saved and compiled coordinates matched. The staged map hash matched, Forerunner logged the CE map and a player position during gameplay, and Stop playtest completed. This verifies one local match. Other variants, network play and collecting the pistol remain unverified here.

Build Latest.bat installed Spark SHA-256 `d6c70a8035fbdcb1b9b74d45a1d03cff1ca715789b4160753723bf347ff7f229`. Temporary NSIS SHA-256 `7df33fa470d878bfbf10ae93aefb566f8475cfb6b92324853cda671839a58b3e`. Forerunner executable SHA-256 `91f1a0b74ad84b3d34136d1f86bd73fef761e36171cd87535bcda9d850316307`. Both test workspaces were disposed.

## Editing kit placement · Windows build 9c1f2c94

1. Choose **Map library → Create a map → Custom blank → Halo Custom Edition**. In **Level editor → BSP Workshop**, leave **Include 4 player starts** checked and choose **Start with one room**. Clear the checkbox if you want to place starts yourself.
2. Under **Halo material paths & player starts**, choose a shader and sky from your tags. For the CE Blood Gulch test we used `levels/test/bloodgulch/shaders/cap_metal` and `levels/test/bloodgulch/bloodgulch`.
3. Open **Objects & gameplay**. Expand the map name in the build panel, then **Engine build targets**. Add **Halo Custom Edition**, set **Editable Halo Tags folder** and save. In **Asset Library → Editing kit tags**, choose **Build folder only**. Search for `weapons/pistol/pistol.weapon` and drag it onto the floor.
4. In the target profile choose **MCC H1A kit**, set **Map Builder folder** and **Invader folder**. For matching stock CE tags use **Stock CE source recovery → Review known CE corrections → Create separate corrected CE tagset → Use corrected source for this CE target**. Wait for the new folder to appear. Review the compatibility checkbox, save and choose **Build map**. Keep the source folder available for future edits.

Workshop reads the model and its shader files from the saved folder. Keep the referenced bitmaps in the same tag tree. Supported model and environment shaders can display single-image 2D base, detail and mask textures with authored mip levels. Loose reflection cubes, P8 bump maps and animated bitmap sequences remain unsupported. Expand the missing dependencies message in the viewport to locate missing files. Item collections preview the first item.

**Installed evidence.** The corrected kit test used 2,455 tags extracted from CE Blood Gulch. Drag, Undo and Redo showed 1,033/0/1,033 vertices, 2/0/2 base bindings and 1/0/1 mask. Both bitmap hashes matched. The shelf and preview updated after saving a changed build folder. The project reopened with two base bindings. The editor compiled and reopened a CE 609 room with 12 triangles, four starts and one netgame pickup at the saved coordinates. The original map and weapon hashes stayed unchanged.

The QA harness launched an isolated copy of Forerunner Latest with that cache. D3D11 loaded the selected CE tags and reached player tick 690. Three complete frames were captured. At 640×480 capped at 30 FPS, 553 warm frames had a 33.339 ms p95. Sampled desktop free VRAM dropped by up to 346 MiB. This run did not test the Play button, multiplayer, collecting the weapon or visual parity. Test data was disposed.

- Spark `9c1f2c947deab8aef117fb23f9e0ca11a581f89e` installed by Build Latest.bat. SHA-256 `d7083805ed4c8caa9a363863582ce1a1c2a3a293e263923569f894b061eb5335`
- Temporary NSIS installer `415419513d7270f0e61bec6e0c918b149de408c7670945ff742a70968b9937cd`
- Compiled kit_placement.map `b1612f28e0d1072e346364ae11ed75893fbd7e3decfcce5aaa587616a53f0efa`
- Forerunner executable `0689ff04243f53bee3f46a8079c60d6da83b813f3278e4cc6d325bf829c2fe40`

### Earlier kit evidence

The installed a20de4bf test read one shared diffuse bitmap and one multipurpose mask. Its separate room build reopened as CE 609 with four starts and a pickup at the authored coordinates. Both bitmap SHA-256 values matched the extracted kit. Save and project readback passed. Spark rejected a mismatched root and an escaping tag path. The initial geometry and material history assertions were misplaced in an unrelated test. These earlier runs establish placement history and source identity only. The desktop free VRAM drop peaked at 363 MiB during this run. Build Latest.bat installed a20de4bfc4c566aac9b406867f606bb1a7430033. Executable SHA-256 48c7421b6c83f4048c20c33c6216f97341a8598935d0738dc52ea952e0672103. Temporary installer SHA-256 eb7842087ef6f79c12875b94371979f74e0d59312ba747ce60efb625d1352b98.

The installed dca2472d test passed Save and project readback. Build Latest.bat installed dca2472d445097abab2b2eb5a717e6b7d9e098eb. Executable SHA-256 ca17697c436376e5161ecb2c000ff219091fe880ed7385ac1aa29ea2cd04c961. Temporary NSIS SHA-256 b182beb090153310a8f182fde4afc55aa5a86ece6408252d6d01b48a74725dde.

Earlier Build Latest.bat run installed 005e434b7b8047ecc7d8fdf5faa09896f6149785. Executable SHA-256 eda3477139f34dd53c125d3ed8b7699da05b8005def55b2d56233f6501f11bd9. Temporary NSIS installer SHA-256 3d91b0e025a13cbbef3fd54a2692df41e5b3311dbdbbf362d89f3542592c1882. No clean-machine installation tested.

## Level editor · viewport and Inspector

**First-person weapon previews** · Windows build 241c84d2 includes both the Inspector and full Tag editor previews.

- In **Tag editor**, choose **Weapon (weap)**, select the weapon, then choose **Properties → Preview first-person model**. In **Materials** or **Animation**, use **Model view → First-person weapon** or **World model**. Use **Fit / Reset** to recenter, drag to orbit and scroll to zoom.
- In **Materials**, choose a surface on the displayed model and change **Bitmap**. Use **Copy base texture** to match other editable surfaces in one Undo step. **Include matching detail and mask layers** also copies compatible slots between shaders of the same type. Shared materials affect every object using them. Switch views to inspect the pickup and first-person model separately.
- Where the model reference is editable, the picker sits just above the preview button. Entries named **fp** include their weapon and path. Use the arrow to open the referenced tag and the reset button to restore the original reference. Custom Edition links are read-only.
- With a matching native animation, choose a clip, pause or drag the frame slider. A replacement mesh previews the matching weapon’s clips when Spark can identify a single animation set. This does not change the saved animation. For a standalone first-person model tag, open **Animation** to preview its clips. The preview shows the weapon mesh, without a simulated player camera or hands. Clips requiring channel blending remain unavailable.

The native reader loaded meshes and at least one multi-frame clip per weapon entry from three Blood Gulch fixtures. Custom Edition had 13 entries sharing 12 graphs, OpenCE had 11 Xbox-format entries, and the demo-format Zombie Apocalypse map had 11 entries. All rejected a mismatched weapon/model ID. Separately, the preview selector matched all 169 combinations of the 13 Custom Edition weapon entries to the expected animation graph in memory. This checks source decoding only. On the packaged CE plasma cannon, Spark found nine clips and passed idle, fire selection, seek and playback control checks. The direct model tag resolved the same nine clips. Exact motion parity across weapons remains open.

- Select a weapon in the Level editor. Open **Object tags → Shared tag → Preview first-person model**. In **Textures & materials · First person**, choose a surface and a bitmap. Use **Hide first-person model** to return to the world model. **Choose or drop image** also previews local artwork on the first-person model. **Clear preview** restores the selected map bitmap. Local previews stay out of the saved map. The two models can use different shaders. A shared shader affects every surface that uses it.
- **Shared tag → Textures & materials** lists separate surface materials. A check means a bitmap reference changed. Copy the base texture to other shared materials only when all their users should change. Optional layer copying matches compatible slots within the same shader type. UV layout, shading, reflections and uneditable slots can still differ. A dropped local picture is a preview.
- **Inspector → Scene** offers lighting presets. Edit the sun, shadows and fog, then use **Bake lighting & rebuild** on supported maps with a matching sky and configured tools. Save keeps your settings. Baking requires a separate rebuild. The backdrop color stays in the editor. Check build output before playtesting. **GPU lightmap preview** is a separate page review workflow.
- **F11** switches fullscreen. Move to either edge to reveal the bars. **View → Auto-hide fullscreen bars** pins or releases them. Click Spark for workspaces and right-click for characters.

For a Halo Custom Edition map, choose existing bitmaps from that map and **Save**. In **Build & playtest → Build for → Halo Custom Edition**, choose matching editable tags and the Invader folder. If stock tags need correction, open **Stock CE source recovery → Review known CE corrections → Create separate corrected CE tagset → Use corrected source for this CE target**. Review the changes, confirm compatibility, save and choose **Build for Custom Edition**. Work on a copy. A dropped preview image needs its own native artwork replacement.

For sharing, open **Build & playtest → Build history → Export map or share… → Create mod ZIP** on the validated build. Keep the CE resource maps available for play.

Installed 241c84d2 passed local image attachment and removal, rapid material switching and immediate Save on both the integrated Radeon and discrete GPU. The test changed five plasma cannon and three plasma pistol base textures and exercised Undo, Redo, Save and reopen. The CE build preserved all eight plus the Warthog changes below. All 24 bitmap references matched. The export, mode metadata and reimported map agreed on SHA-256 470dd362894691c36d3cfd8d68d34d549e896358c5eb8d4ffb6b110a082b3a95. Mod ZIP SHA-256 f4a271e027c5b34f6b49c7a663919cc900bb49d898490bfadc25709c0f3085f8. The Radeon monitor rejected an invalid counter after packaging. A guarded discrete run rebuilt the same hashes. Forerunner SHA-256 0dd55662bc466b4084bd9acf9e4ccfbc0c5e3e186d9aa949ffdce3f50c69b16b loaded that combined cache in private solo Slayer. At 640 × 480 capped at 30 fps, D3D11, Vulkan and OpenGL reached player ticks 690, 720 and 720 with p95 frame times of 33.339, 33.338 and 33.344 ms respectively. Frame 480 showed the white plasma pistol on each renderer. A later installed test on 4b9f00a9 reproduced both hashes. Private Forerunner fc505bb1613ecd794c696c25cb2dadf0163ded29f98471a7d457eeabbfbc16a5 ran two D3D11 clients at 640 × 480 capped at 15 fps. Both recorded the plasma cannon moving from the ground to player 1 and agreed on inventory 598 through tick 690. Guest frame 450 showed the white first-person cannon in hand. All Warthog surfaces still need in-game visual checks.

**Corner model** · Right-click the upper-left model and choose **Sentinel**. The installed viewer loaded 1,766 triangles with the undamaged shield inactive and no missing shader fallback. Hunter, Chief and Elite also rendered. This checks the stationary shield only.

- Windows build 241c84d23b31daf6c566438c97561822f6cd3351, executable SHA-256 a73f9e611dbd451b09965a1634ef400639eede6443e45cd4b51e99dba806ed6a. Build Latest.bat built and checked a temporary NSIS installer, SHA-256 0e91c56bf9846968f83c614e17c0e9c5638d4c86c88b65d9310af29cec47c896. No clean-machine install tested.

Separately, installed 4717ed6f verified the Blood Gulch pistol preview and the rocket Warthog material workflow. Undo, Redo, Save and reopen preserved 12 changed base and four matching multipurpose references. Invader built CE 609 and Spark read back the references by tag class and path. Private Forerunner D3D11 loaded that cache and ran 720 ticks in solo Slayer. This proves the map runs. Checking every surface in gameplay is still open.

- Earlier release 4717ed6f3afc91aa0b03fe4fbe0986e6495bb4ad, executable SHA-256 e3b2175c6b5e26f2d7441e142e615d4e1d50306ba4cdea16651ada78ebee25ff. Build Latest.bat built and verified the temporary NSIS installer, SHA-256 1b6a80a553919c43f36df6e5343334b1ad216b26e31ce426ba20576be9913479. No clean-machine install tested.
- Source Blood Gulch SHA-256 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c unchanged. The test used 2,455 extracted tags and corrected a separate copy. Warthog-only cache SHA-256 3185cd7a0d227ea6dab741fa4cbbe22be22aa3adc85803458be78e69030e4e2d. Forerunner SHA-256 9a9c05769be05203671f08fadf8aab2de0d553c820489de4d850d0cb6b515f8e. At 640 × 480 capped at 30 fps, p95 was 33.673 ms over 590 post-warmup samples.

Earlier 7dc25793 passed the Scene preset and Undo check, individual material and lightmap selectors, dock collapse, fullscreen edge reveal and restore, and a shared tag value change through Save and reopen. Hunter opened on an idle animation. Sentinel rendered with one material unavailable.

## Assign a campaign vehicle crew

Select a vehicle in an editable campaign, give it a scenario name in **Logic / Events**, and save. Open **AI vehicle seating**, select a squad and choose **Read vehicle seats**. Spark uses the saved build kit and configured Invader reader. The same picker appears when editing a seating step. For an imported vehicle, its tag must already be available in the build kit.

Choose a label or type a case-sensitive part of one. The number beside a label counts every matching seat, including repeated labels. The crew must fit at its larger difficulty count. Separate assignments cannot claim overlapping seats. Driver labels appear only when the reader can identify them.

For an inactive crew without another spawn event, check **Spawn this crew before boarding**. Choose **Seat AI at level start** or select a trigger and use **Enter → seat AI crew**. Leave the checkbox off if the mission creates those actors. Boarding waits for living actors and a working vehicle. The build checks the actual staged seats again. Verify occupancy and driving in-game.

For passenger delivery, place a trigger volume at a safe stop. Under **AI vehicle seating**, choose that volume in **Drop-off area** and select a complete passenger seat label. Assign the driver separately and leave **Stay aboard** selected for the driver. Set **Minimum ride time (seconds)** to delay the exit check after boarding. Zero keeps the original one-tick wait. The vehicle must be inside the area when the wait ends or reach it later. The vehicle needs a route or someone driving it. This action does not steer, brake or verify landing. It checks the vehicle’s position, so a player entering on foot cannot trigger the drop. Avoid placing the volume across an airborne approach. The sequence waits while the vehicle and squad are alive and the vehicle has not reached the area. After arrival, the script requests exit only for assigned actors still in the selected seats. It does not wait for an exit animation to finish. In the installed CE test a Marine left the parked Pelican’s P-riderLF seat while the pilot stayed in P-driver.

## Revise a combat objective

**Source build only.** In **Inspector → Properties → Logic / Events → Build a combat objective**, choose a saved fight under **Combat sequence**. Choose **Include squad mates** to add the other available enemy types from a mixed spawner. Move a fight earlier or later to move the groups, objective and deadline together. Choose a destination area and optionally a next campaign map, then **Apply combat changes**. One Undo restores the previous sequence and its group settings.

Open **Enemy counts** in each fight to set the Normal and Insane counts for each squad. A count cannot exceed that squad’s starts. The totals follow the fight when you reorder it. A timed fight needs at least one enemy across the selected squads in each column. For ordinary fights, an empty column can let the objective advance immediately. **Reset population edits** discards only the pending count edits. Applying changes updates the squads and the sequence in one Undo step.

The generated retry script now gives the squad one configured interval to appear, then starts the full fight timer. No living enemy during the first interval takes the retry branch. Native gameplay verification is pending.

Removed groups stay inactive until you give them a new role. Switching sequences discards unapplied changes. If a fight has custom actions, branches or conditions, use the individual steps instead. The builder only opens active, one-time sequences it can reproduce exactly.

## Draw patrols and firing positions

**Source build only.** In **Level editor → Objects & gameplay → AI encounters**, choose a campaign squad. Open **Native patrol route → Draw patrol on map**. Click the floor in travel order. Choose **Done placing** or press **Esc** to finish. Each point has its own Undo step. Choose **Start on patrol loop** after placing at least two points. You can still set the facing, wait range and weight of each point and choose a different return behavior.

In a Workshop map with two or more waypoints, open **Check route through rooms**. Set the width and height to check and the floor depth you want to allow below the route. Choose **Check route**. For a blocked section, choose **Insert waypoint on map**, click around the obstacle in travel order, then finish placing and check again. Unlock later points first if their order is locked. The check follows the center and both sides of each straight section, including the return to the first point for a loop. It can miss objects between the lines, scenery and paths chosen by the game.

**Connect a campaign garage.** Place a vehicle and a powered, initially closed door with no other controller. Select the vehicle, open **Logic / Events → Garage door**, choose the door and press **Connect garage door**. The two editable events open it on boarding and close it after the last occupant leaves. Keep both events repeating and leave this door under their control. A switch, another rule that moves or powers the door, or custom scripts can change how long it stays open.

**Reuse the garage.** In the World Outliner, click the door and Ctrl-click its vehicle. Choose **Copy → Paste…** and check **Keep connections and independent counters**. For this pair the dialog should list one device and two sequences. Paste and reposition both new objects in **Properties**. The new door follows the new vehicle. The original crew assignments stay with the original vehicle.

**Check the connection in Play.** Board the vehicle, leave one rider seated, then empty it. The door should stay open until the last seat clears. For a Pelican that needs to empty itself, assign passengers with separate **Minimum ride time** values in **AI vehicle seating**. Leave the driver seat empty for this test. The installed CE check passed with two passengers and a second boarding. A seated pilot keeps the vehicle occupied. A separate solo test confirmed that boarding the copied Pelican opened only its own door.

### Reuse a campaign puzzle

1. In a Custom Edition campaign, place a powered door and add a trigger volume. In **Inspector → Properties → Logic / Events**, choose **Add sequence**. Set **When** to **Timer**, enter 3 seconds and set the first step to **Set variable**. Leave **Stage** at 1 and **Once** checked.
2. Add another sequence. Choose **Variable reaches a value**, **Stage**, **At least** 1. Set its first step to **Wait for a player in area** and choose the trigger. Use **Add step** to add **Change variable** by 3, **Power off** for the door, then **Change variable** by 5.
3. Turn on **Check a variable**. Choose **Stage**, **Equal to** 1. Under **If false**, choose **Start at step 4**. The first three steps now run only when the check passes.
4. In the World Outliner, select the door and Ctrl-click its trigger. Choose **Copy → Paste… → Keep connections and independent counters**. Check that both sequences are listed. Include any omitted objects before pasting. Move the new door and trigger in **Properties**. Paste a second time for another independent pair.
5. Under **Show sequences → Entire level**, change only the second copy’s timer to set its counter to 2. Save, reopen, build and play. With the player inside only the first copy’s area, the original waits at 1. The first copy reaches 4 and cuts its own door’s power. The second copy skips the area wait, reaches 7 and keeps power.

This example passed solo gameplay in Forerunner. Use **Open door** instead of **Power off** when the puzzle should move the door.

### Save a room with a working puzzle

Use steps 1–3 of [Reuse a campaign puzzle](#reuse-a-campaign-puzzle) in a Workshop room. Put the trigger in the center and keep the door clear of the walking route.

1. Choose **BSP Workshop**, select the room and open **Asset Library → Tunnel settings & saved volumes → Move, copy, join or save a set**. In a kit search, click **Placement tools** first.
2. Under **Gameplay items**, select the door and the trigger. Check **Copy connections and independent counters**. Look for **2 sequences**. Name the room and click **Save set with 2 items**.
3. Set **Rotate saved shapes** to 180°. Drag the saved room onto the top view. Leave **Keep connections and independent counters** on and choose **Place with items**.
4. Select the new room and use **Select last drop**. Check that both items are selected before moving the room. **Move X** and **Move Y** are distances from the drop point. Align the floors and overlap the rooms slightly. Choose **Apply to set**.
5. Repeat for a second copy. In **Objects & gameplay → Properties → Logic / Events**, set the last copy’s timer action to write 2. Save, reopen and build. Start inside the original trigger, then walk into the first copy. Each visited room should cut power to its own door. The last copy should keep its door powered.

[Installed CE result and coordinates](COMPATIBILITY_MATRIX.md#traverse-a-saved-campaign-room)

**Reuse part of a campaign fight.** Open **AI encounters → Bring a squad or fight from another campaign**, pick a project and fight, then set **First stage** and **Last stage**. Pick the same stage twice for a single wave. Under **Start fight**, copy the incoming area if present, select an area in this map or start one second into the mission. With no incoming area, automatic start is the default. Set the range before choosing replacements. Changing the range resets those choices. Copied stages keep their timers, internal route and rewards. The original destination follows only the last stage of the original fight. The copy ends at a checkpoint.

**Change a copied fight’s roster.** In **AI encounters → Bring a squad or fight from another campaign**, pick a project and formation. Under **Enemies and weapons**, leave **Keep** to bring the original or choose an imported replacement. Use **Load kit enemies & weapons** for more choices from the destination build tags folder. Each change covers that tag across the copied formation. Choose rewards separately, even when a reward and an enemy use the same gun. Place the formation on the floor. The source campaign stays unchanged.

For a Custom Edition fight, use **Check destination tags** to load the build folder’s choices. Select **Enemy** and **Weapon** before confirming any remaining files. Choose **Place fight** and click the floor. To adjust a timed start, open **Inspector → Properties → Logic / Events**, select **Entire level** if the list is filtered and change the timer. Save, reopen and build.

In the [two-player check](COMPATIBILITY_MATRIX.md#replace-a-shared-enemy-weapon-in-a-copied-fight), changing one shared weapon updated both stages and left the ammo reward separate. A matching tag name alone cannot guarantee a working weapon. If the build reports a missing standing animation, choose a weapon the character can hold or switch to a compatible character.

**Cross-project squads.** Open the destination campaign in **Level Editor → AI encounters → Bring a squad or fight from another campaign**. Pick the source project and type. An open project supplies its current edit when selected. Otherwise Spark loads the saved project. Choose whether to include the other types, set a turn and review any editing-kit paths. Confirm those paths only if the destination kit has the listed tags.

Choose **Place squad** and click the floor for the selected type’s first start. The formation, patrol and firing points must all fit. Imported actors and weapons use the destination import checks. Mission events stay in the original map. For groups that start inactive, add a spawn event or enable **Create actors when the map starts**. Undo removes the placement and its newly attached imports together. Save, reopen and build to verify native dependencies.

For a staged encounter, choose **What to bring → Fight**. Only fights the visual editor can recreate appear here. For each start or destination area, choose **Copy with formation** or select an area in this map. Set the turn, choose **Place fight** and click the floor for the first group. Copied areas turn with the groups. Existing areas stay put. Timed fights start one second into the mission. The copy ends at a checkpoint, so it cannot end your new mission by accident. Undo removes the whole placement.

**Capture the Flag · source only.** [Place both bases and add team starts](BSP_WORKSHOP.md#place-a-ctf-base) or [reuse a base for the opposite team](BSP_WORKSHOP.md#build-the-opposing-base-from-the-first-one). Desktop and tracked VR entry points await installed checks.

**Multiplayer markers · source only.** [Copy links and hills, reorder or repair starts and checkpoints](BSP_WORKSHOP.md#copy-multiplayer-objectives). Native playtest queued.

**Replace placed models · source only.** [Select matching objects and replace them together](BSP_WORKSHOP.md#replace-placed-models-together) in the Asset Library. Native seat, pickup and device playback checks remain open.

**Object recovery · source only.** [Reuse imports without placing temporary objects](BSP_WORKSHOP.md#copy-objects-between-quickforge-maps). Real import and installed retry checks remain open.

**Room material recovery · source only.** [Replace missing materials during a drop](BSP_WORKSHOP.md#recover-missing-room-materials) or retry a temporarily unavailable shader without repeating placement.

**Furnished rooms · source only.** [Save a room with its gameplay items](BSP_WORKSHOP.md#save-a-furnished-room) and reuse it with independent door controls or as empty geometry. Installed verification pending.

**Connected rooms.** [Door and trigger sets](#save-a-room-with-a-working-puzzle) passed CE solo play. After grouped switch replacement in a saved room, [Use moved the original panel and door independently of both copies](COMPATIBILITY_MATRIX.md#linked-switch-replacement-in-play). Cross-project switch paste remains open. Select the door, switch and trigger areas together. [Keep connections in QuickForge paste or include them in a BSP Workshop set](BSP_WORKSHOP.md#copy-a-door-and-its-controls).

**Cross-map objects.** Use **World Outliner → Copy** and **Paste…** in the destination. A [linked pickup](COMPATIBILITY_MATRIX.md#paste-a-linked-pickup-across-maps) passed Save, reopen, native compilation and two local players after changing its weapon and release wave. [Choose replacement assets and materials together](BSP_WORKSHOP.md#copy-objects-between-quickforge-maps).

**Check a fight reward** · For a campaign with AI and a supply reward, choose **Test AI combat → Fight supplies**. Look for the item name, drop coordinates and time in seconds. Each time is the first matching sighting across all attempts. With **Two-player co-op on this PC**, expand **Fight supplies** to compare Host and Guest. **Seen by both** counts locations with a match on each player, even if they saw it at different times. Forerunner reports unheld items near the drop. Give identical items more than half a world unit of space so their search areas do not overlap. A moving item or a pickup collected between samples can go unseen. A matching drop does not prove who collected it.

**Campaign rewards · CE pistol and transferred pistol ammo tested.** Place weapons or equipment where you want players to collect them. In **Inspector → Properties → Logic / Events → Build a combat objective**, open **Supplies after fight** for a stage and choose each pickup. The generated mission holds those items back until the stage clears. Each pickup takes one step and belongs to one release. To use a different event, choose **Release weapon or supplies** in a visual sequence. It runs once. Removing a reward from the fight returns that item to normal placement. Workshop copies need the rewarded items included. When importing a fight from another campaign, **Copy with formation** brings the pickup along and rotates it with its squad. Spark checks the original map for imported tags. Confirm any loose tags in the destination kit. To use a different reward, choose a placed weapon or equipment in the destination instead. Shared items and missing sources require a local replacement.

**Join saved encounters · source only.** Open **Inspector → Properties → Logic / Events → Build a combat objective**. Choose the first saved combat sequence, set **Mission outcome → Save a checkpoint and continue**, then select the next sequence under **Continue this mission**. Enter a travel objective if the second sequence starts in an area. If both sequences specify an area at the join, use the same one or set the first destination to **Continue immediately**. Review the final outcome and choose **Join combat sequences**. The second sequence now waits for the first instead of starting independently. The combined route must fit 16 steps. Undo restores both sequences.

**Travel between fights · source only.** Place a trigger volume where players should arrive to start the next fight. In **Inspector → Properties → Logic / Events → Build a combat objective**, add a second group. Under **Before fight 2**, choose **Reach** and the area, then enter the travel objective. Spark waits for the first fight to clear and the player to reach the area before spawning the next groups at their authored positions. Moving fights keeps the route in order. Each stop costs two steps. To remove one, choose **Continue after the previous fight**.

To reuse a formation, select an AI spawner and open **Copy squad to another location**. Enter a turn in degrees, choose **Place squad copy** or **Copy selected type only**, then click the floor for the selected type’s first start. The other starts, waypoints and firing positions move together. A single Undo removes the whole copy. The new names end in `_copy1`, `_copy2` and so on. Mission events still target the originals. For an inactive copy, choose its new name in Logic / Events or Mission Director. Check the new patrol through the rooms before building.

For cover positions, open **Firing positions & tactical groups → Place firing positions**. The button shows the group that will receive new points. The first edit keeps firing positions derived from the squad starts. To change groups, finish placing, choose a point and edit its group. Check which tactics use that group. Save, reopen and build the campaign to test the route. The line shows point order. Actual movement depends on native navigation.

## AI spawners in Halo 1 campaign projects

1. In **Level editor → BSP Workshop**, start with a room. Switch to **Objects & gameplay**. Drag **Asset Library → AI spawner** onto the floor. In other modes, use **Switch to Campaign and place** only if you want campaign rules.
2. Click a start marker to open **Inspector → Details → AI**. If the move handles cover a nearby marker, click empty floor first or use **World Outliner → Campaign AI starts**.
3. With a saved build tags folder, click **Load kit enemies & weapons**. Use **Refresh kit** after adding files. Choose **Enemy type** and **Amount**. Forerunner co-op scales the base count by default. For two players, a base group of two can spawn three. **Random amount** uses the amount as the maximum. Set **Minimum** for the lower bound. Use **Custom health** for body vitality. **Spawns with** defaults to the enemy’s weapon. Choose compatible weapons available in your build tags.
4. Use **Add enemy type to squad** and choose its count and equipment. **Squad group** switches between types. Each has its own native encounter and start markers. Move markers onto open floor. **Respawn** starts a delay after all members of that type are defeated. Random and repeating groups require generated scripts, automatic activation and no difficulty overrides.
5. Save with **Ctrl+S**. **Ctrl+Z** and **Ctrl+Y** undo and redo edits. Use **Build & playtest** with the matching campaign source tags and tools. In Forerunner, use the co-op enemy scaling setting to turn off extra enemies when testing exact counts.

Windows Latest 74ecf6e2 used the installed Asset Library and Inspector to place a mixed squad, load a Grunt Major from the build kit, undo and redo its amount, save, reopen and compile an MCC campaign. The compiled actor had 135 body health and a plasma pistol reference. Two private D3D11 clients loaded 1,447 tags and reported the same eight actor handles and eight deaths. Both went from five living enemies to zero, then three after the configured 15-second delay, then zero. One encounter had two fixed starts and the other randomized two to three with respawn. Default co-op adds 50% per additional player to eligible groups. The check did not measure damage per shot, random distribution or exact respawn tick.

Campaign map SHA-256 `99890dfbf0c6ff3af106be3c71c210f8c82d9494f3f9cf63e50100fb54d9534f`. Forerunner SHA-256 `4a65f2a073052a94ca19535d1376bacfe5406b819104efc48e0b11ebde1c037c`. Temporary game data included the stock carousel lobby map and was removed after the check.

## Halo 2 and Stubbs

Open **Map library → Other Halo games & Stubbs**. Choose a local map or open an Xbox game image and select a map. Spark reads the image directly and saves a standalone map. Use **Tags** to look up paths or **Placements** to select an existing object. Filter by type and zoom around a selection. Use **Move on map** to change horizontal position or enter coordinates and angles. When available, **Asset from this map** swaps the placement to another entry from its own palette.

For shared properties open **Tags → Editable tags**. Select a light to change its radius, or a local weapon or projectile to adjust timing, targeting or speed. In Halo 2, **Pickup collections** lets you substitute another indexed item of the same type. A tag edit affects every instance using that definition in the copy. **External** means the definition lives outside this map. **View** means Spark only shows the path. A light property change does not rebake baked lighting.

Use **Undo** or **Redo** before **Save a copy**. Choose a new filename or the Spark exports folder. Spark checks the original and reopens the copy. Further edits use that copy. Keep the original game files in place.

Windows build 90791ff2 verified a player start change and scenery swap through save and reopen on Halo 2 Xbox Lockout directly from ISO, MCC Lockout and Stubbs PC Plaza. New tag creation, geometry changes, Xbox runtime compatibility and gameplay with modified maps remain unverified. The original Xbox Halo 2 disc reader opened 27 scenarios on build 02.09.27.09809. Use **Back to disc maps** before saving to choose another scenario. Spark omits shared resources and the main menu from the picker. Lockout passed a placement copy and readback check. This does not establish console playback.

### Change two objects in a single MCC copy

Choose **Map library → Other Halo games & Stubbs → Installed MCC maps**. In Halo 3 and ODST choose **Edit placements**. In Halo 2 the placements are already available.

1. Set **Placement type** to **Scenery**. On Halo 2 Zanzibar choose a replacement under **Asset from this map**. On Halo 3 Salvation or ODST SC100 change **X** and press Enter.
2. Switch to **Crate** or **Crates**, change **Y** and press Enter. **Save a copy · 2** counts changed objects.
3. Undo twice to return to the original, then Redo twice. Choose **Spark exports folder → Save a copy**. Check the reopened copy in both categories.

This [installed check](COMPATIBILITY_MATRIX.md#edit-two-objects-in-one-mcc-copy) covered existing placements and local references. The edited copies have not been verified in play.

### Keep two versions of a Halo 3 or ODST scene

In **Map library → Other Halo games & Stubbs → Installed MCC maps**, open **Halo 3 → 010_jungle** or **Halo 3: ODST → sc100**. Choose **Edit placements**. Move a scenery object, press Enter and use **Spark exports folder → Save a copy**. The path at the top changes to the copy. Undo starts fresh there.

Return through **Browse tags → Edit placements** to check the saved coordinates. Select **Crates**, move the object and save again. Keep the first file to go back to the scenery-only version. [Two-save results](COMPATIBILITY_MATRIX.md#revise-campaign-placements-in-two-saves) matched the files previously tested in first-person play. In [Tayari Plaza](COMPATIBILITY_MATRIX.md#odst-placement-revision-in-play), the pod and truck cab appeared together in the second copy during offline play. Check height from the side before saving. A top view can hide a floating object.

### Change a Halo 2 weapon pickup

Open **Map library → Other Halo games & Stubbs → Installed MCC maps → Halo 2 → lockout.map**. In **Tags**, set **Tag type** to **Pickup collections** and search for `battle_rifle`. Select the collection under `multiplayer\single_weapons` and choose the weapon path ending in `energy_blade` in **Pickup 1**. Both rifle spawns use this collection. To swap both weapons, also set the `energy_sword` collection to `battle_rifle`.

Use **Undo** or **Redo** to review the changes, then **Spark exports folder → Save a copy**. Spark opens the new copy, so a further change and save creates another revision. After **Saved and reopened**, use **Check with Forerunner** to inspect the saved map’s identity and level structure offline. This button does not launch the map.

**Which version plays the changes?** Use Halo 2 Preview 65 in Forerunner Latest. Preview 64 gives the original weapons. In a [two-player test with the same Preview 65 files](COMPATIBILITY_MATRIX.md#two-player-lockout-pickup-check), both players saw swords at the two rifle spawns and a rifle at the sword spawn. Both players need the same edited map.

### Revise a Halo 2 campaign weapon

1. In **Map library → Other Halo games & Stubbs → Installed MCC maps**, open **03a_oldmombasa.map**. Choose **AI start** and select the start you want to change. Pick a character and weapons from this map. Save a copy.
2. In the reopened copy choose **Tags**. Select **weap**, search for the assigned weapon’s path and select it. Change **Ready time** and press Enter. This changes the weapon everywhere it’s used in this revision.
3. Use **Undo** and **Redo** to check the value. Choose **Save a copy** again to keep the first revision intact. Then choose **Check with Forerunner**. The check becomes available when you save. It checks the file, scenario and BSPs offline.

The [installed Old Mombasa check](COMPATIBILITY_MATRIX.md#check-a-revised-halo-2-weapon) used the plasma pistol. It preserved the original and first copy.

### Check a Halo 2 copy

For an installed Forerunner profile, use **Games & tools → Read Forerunner capabilities → Review and save this Forerunner build**. The profile must advertise Halo 2 inspection. Older saved reviews may need refreshing.

Choose **Map library → Other Halo games & Stubbs → Open map or Xbox ISO**. Edit placements or tag fields and select **Save a copy → Check with Forerunner**. For disc maps, save a standalone copy first. Keep matching shared resources nearby if the level needs them. The check displays the saved file's hash prefix and the BSP count. It runs offline and grants no launch or live editing permission.

Windows 7e8d12b3 used an isolated reviewed runtime profile. On both Lockout maps the packaged editor moved a player start from X 7.03357 to 7.28357, switched scenery index 10 to 0, set a light radius to 3.75 and replaced a pickup. Undo/Redo, Save a copy, editor reload and field readback passed. The native checker read one BSP per copy. Both originals and both checked copies retained their hashes during inspection. No native recompilation or gameplay was attempted.

| SHA-256 identity | Value |
|---|---|
| Spark | 4cc39b842d61d2c449bf5471bbf3121edae12d57dade667dc6d75fc5899e6e83 |
| Temporary NSIS | c9614b3726c67f25002c513bb0f6ea5ab6c2ecc4af4a6f78fd020160fc8573e5 |
| Forerunner | 70abaafabbe0f0678fb93db92b7fbbd54efc72df9d4b8f8255aedf2d0b707015 |
| MCC edited copy | 660e8c4582b6735945fa928b035465dd0bf209fa4ea010d192bc74ded757f6da |
| Xbox edited copy | 2afddd96bb6c995b771888dbecd79e2db7c09563bd4837af7d1880940d4f8158 |

## Firefight aircraft for Runtime Waves

Start with an editable campaign source build and its matching aircraft tags. In **AI & scenario → Native source editor → Edit native scenario & assets**, choose **Map scenario → Add a dropship · Firefight or Extraction**. Pick the Firefight Pelican or Spirit. Use **Copy vehicle and starting pose** to fill in the vehicle, position and angles from a named placement, or enter them yourself. Select two different recordings made for that aircraft and pose. The approach must finish level in the air with passenger clearance. The departure should finish out of sight. A recording name and duration alone cannot establish either condition.

Use **Preview native aircraft append**, review the changes, accept, save and **Build working tag edits**. Spark copies both recordings and keeps their original names available to scripts. Forerunner's **Firefight → Enemy Settings → Airlift** applies to host Runtime Waves. Only choose Required when all selected factions including leaders have valid routes. Scripted Firefight uses its own controller.

Native compilation verified on an isolated a30 campaign. H1A Tool compiled 3,605 tags. The saved review data reopened with 179 native squad rows. The map retained 63 original recordings and four copies. The Pelican and Spirit had 11 and 13 eligible seats and retained their 130° and −2.74616° headings. Spark rejected a missing departure stream and a changed starting position in negative checks. That test covered data preservation.

Installed Windows build 779b29fe also passed the editor workflow on an isolated a30 campaign. After accepting the Pelican and Spirit, Save and reopen retained both changes. Select MCC in the Studio menu, then choose **Runtime and tool details → Build working tag edits**. The rebuilt map retained both aircraft, four copied recording streams and 179 squad rows. Spark reopened the matching edited source. Original scenario and map hashes were unchanged. Flight clearance, unloading and departure still need gameplay verification.

**A30 gameplay check · Spark 82022c05** · The Spirit at lz_cship with lz_cship_enter and lz_cship_landing_exit began its approach at tick 151 and entered unloading at 1189. Both Grunts died and the host reported phase 3 transfer failure at 200 points. Do not use this pair as a proven delivery example. Successful passenger release, departure and Pelican flight remain open. The disposable local D3D11 test used the first_marine spawn, Required airlift and automatic aim. MCC13 SHA-256 fdc576f1777abbe0b5719183a2cb50a4763f27d27c327c48fd82f009619a8473, Forerunner SHA-256 1dea7933253ad9b04c22a4f7bc087bc3bd4bf648f5e5da9fcfbd29680b4388de.

## Firefight team score in co-op

In **Creator Studio → Game modes → Firefight**, enable **Native HUD: waves, team score and replay instructions**, then **Show team score on victory**. Under **Edit in-game messages**, leave **Victory** blank for the short default or type your own message. The team earns points when it clears a whole wave. The victory line shows the total only when the running score matches all authored wave awards. Keep the option off to retain the original victory line. After edits, choose **Prepare native solo round**, save and rebuild. This campaign-style scenario uses the map script in Forerunner co-op. Leave Runtime Waves off.

For co-op, give each player a separate **Player start** with a clear line of fire. With only one start the second player appeared behind the first. Friendly fire killed the designated player and both peers saw defeat. Death of that player ends these one-life rules even if another player is alive. This is separate from the runtime director’s configurable team lives.

**Installed verification** · Windows Latest c9d44399809e5875977f820e2b75fdcec93d11fd, executable SHA-256 ebc461de45ee34976c08a4b83c65d6bcbb3f5c39fbaa5c62af2256764f917d11. The same two-room test setup as below exercised the new checkbox, Undo, Redo, preparation, Save, restart, H1A compilation, Invader readback and export. Changing the prepared count blocked a stale build and Undo restored it. The kit paths, initial encounter data and two player starts were supplied by the fixture. Launch used the private test harness.

Two separate D3D11 processes on one Windows PC used loopback and normal weapon fire with automated aim. The host reported that gs_firefight disabled the built-in director. At tick 30 both peers saw players at (−1, 3, 0) and (−1, 4.5, 0). Both observed e2780002 dead by tick 70, e27e0005 and e2810009 alive at 161 and dead by 175 and 189 respectively. Guest ammo changed from 83 at tick 150 to 84 at 180. Both frame 630 captures showed “Victory! Team score: 400” (100 + 2 × 100 × 1.5). Both players were alive at tick 840. Peak sampled free VRAM drop was 448 MiB across the desktop. No WAN, separate-machine or manual play claim.

SHA-256 identities for the disposed proof run

| Item | SHA-256 |
| --- | --- |
| Forerunner Win64 | a85f68fb8a69cf213a8d7bfdc5c096b30f3b23fa93bb9433e080eef7d04d996c |
| Relay Sweep MCC13 | 3ec4a5b07c5d61bdb92bc07d4e8c6d30b56021b7ac11faf1be533c047a56fe32 |
| Mode | af7fabec6c9c9f8033d33d5f1370a496e1160e71259ebf024f850c8919a4cc02 |
| Host frame | fc40c6feab9be8487dd5b810ee5b66e063738741299a06c772ac6ac4eddbcca4 |
| Guest frame | 350f8596095a6f4375101c715b676ad4efdbf078c02547124d77d6b473cb923e |
| Host log | 8c051102ac6d64da8bc4fd7ee4fcd533db418c8b2f88d51ca8f04db2665b0d60 |
| Guest log | 228601d54ce777e08913124114802380f77cfc491feddd24ab66172a9f4d1a98 |

Separate native evidence covers [partial spawn refusal](C51_RUNTIME_AND_FLAGSHIPS.md) and [Restart Level with fresh gear on the earlier Enhanced Firefight fixture](ZOMBIE_AUDIO_AND_SPAWN_EVIDENCE.md). That fixture is separate from the owner’s restored Zombie Apocalypse.

### Move a Firefight room into Zombie Survival

1. In **Firefight rules → Map pickups**, choose the wave that releases your weapon. In **Level editor → BSP Workshop**, select the room in **World Outliner**.
2. In **Asset Library → Tunnel settings & saved volumes → Move, copy, join or save a set**, open **Enemy spawn zones** and choose **Select zones inside rooms**. Under **Gameplay items**, check the reward. Turn on **Copy connections and independent counters** to keep its event. Check the sequence count, name the set and select **Save set with 1 item and 1 zone**. Counts vary with the selection.
3. Open the receiving Workshop map, choose **Zombie Survival** in **Creator Studio → Game modes** and configure the destination waves. Drag the saved set from the same shelf into the top view. The destination keeps its enemies and wave plan.
4. If **Needs a local tag** appears, use **Use for this object** to select a compatible weapon already in the destination. If the list is empty, cancel, import or place a replacement and drop the set again. A loose path alone cannot establish which map supplied the weapon.
5. Under **Enemy zones**, expand wave 2 and assign its group to **Room zone 1**. Leave wave 1 on its current zone. Keep connections enabled. Set **New wave** to 1 to release the reward after the first wave. Choose **Place with zones**. **Place shapes only** skips both the items and the zones.
6. Use **Select last drop** to adjust the room and its contents together. Set **Move X**, **Move Y** or **Lift Z** and choose **Apply to set**. Overlap the rooms to leave an opening. If you placed an extra weapon just to supply a local tag, remove that original placement in **World Outliner**. Check the copied pickup in **Firefight rules**, then choose **Prepare native solo round**, save, reopen and build.

**Installed check** · The disposable fixture supplied the local H1A kit, actor roster, starter room, pickup tags and player start. The Firefight reward used a pistol after wave 2. The editor saved the set, restarted, dropped it in another project and substituted the destination shotgun after wave 1. **Select last drop** moved the new zone from (25, 3, 0.1) to (10, 3, 0.1) and the reward from (26, −4, 0.2) to (11, −4, 0.2). Undo and Redo restored the drop and move independently. After restart the destination retained its rooms, rules, items and zones. The source QuickForge document was unchanged.

H1A compiled the map. Invader read back all three starts facing −135° and the initially hidden shotgun. A private solo Forerunner D3D11 session used the authored script and automated combat input. The first Grunt appeared at (4, 3) at tick 66 and died at 78. One unheld shotgun appeared near (10.86, −4.02) at tick 90. Both reinforcements appeared at their compiled XY positions (9.625, 2.625) and (10.375, 2.625) at tick 168 and died at 171 and 198. The same pickup was still present at tick 510. The test used stock Grunts. Restored Zombie AI, multiplayer, player traversal, rotated imports and switch transfer require separate evidence.

Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-room`. SHA-256 identities for the disposed session

| Item | SHA-256 |
| --- | --- |
| Spark 886073d1 | `c3e19c78968430412bc2c8e9bdb60b5c85df6306e4e64ab02833e7f60b1ea021` |
| Prepared script | `ffc6459a2463390e17289da407e5233d6cea8ef28560ea87bb0506815e0be8c9` |
| MCC13 map | `c4d2e4f5052f751f7862daf0ed027d5bc79ad86f8a0fc360a966a2adbfdaedd9` |
| Mode receipt | `c064df36624becd87aff795894bb8bad68d1d1bdcaec77a79c26da96c49ccfb5` |
| Forerunner | `1c0b1a90d51e560ad4616c4faf168af7b79fcce88ca83c7432f930bfad2de43b` |

### Play a transferred Survival room in co-op

Give each player a separate **Player start** with a clear line of fire. [Transfer the room and its materials](#bring-a-saved-rooms-original-material-with-it), choose the receiving map’s weapon, and select the transferred zone for wave two. Under **Firefight rules**, release the weapon when wave one clears. Choose **Prepare native solo round**, save and build. Use the exported map and its matching mode file together. In Forerunner, host that campaign-style map in co-op with Runtime Waves off. The native script still tracks one designated player. A second player does not add a life.

**Windows check** · Installed Spark `bf24fa46` used a disposable two-start fixture. The installed editor saved a Firefight room with the B40 floor, an enemy zone and a linked weapon. After restart the test dropped it into Survival, replaced the pistol with the local shotgun, moved the set, used Undo/Redo, saved and reopened. H1A rebuilt the scenario. Invader found the original and imported shaders, two player starts at (−1, 3, 0.1) and (−1, 4.5, 0.1), and all three enemy starts. The source project and B40 were unchanged.

Two private D3D11 processes on one PC ran the same exported pair with automated aim. Both used separate profiles and caches. The host used authored encounter counts without additional per-player enemies. The host reported the native script had disabled the built-in director. Host slot 0 and guest slot 1 saw the following events on the same simulation ticks.

| Event | Tick | Shared observation |
| --- | ---: | --- |
| First enemy appeared | 66 | `e2790003` at (4, 3) |
| First death | 69 | Neither client saw a shotgun at tick 60 |
| Shotgun appeared | 90 | One unheld pickup at (10.86, −4.02, 0.01) |
| Reinforcements | 159 | `e283000b` and `e2800003` at (9.625, 2.625) and (10.375, 2.625) |
| Second wave cleared | 165 and 174 | Both clients recorded the same deaths |
| Last common sample | 870 | Both players were alive and both clients still reported the shotgun |

The check covers stock Grunts in a newly compiled Survival scenario. It does not prove late joining, separate PCs, infection, restored Zombie Apocalypse rules, team lives or visual fidelity. The launcher used private Direct Link. The editor did not initiate the join.

Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-shader-coop`. Two attempts stayed in the lobby. The host log identified a missing Carousel map in the disposable runtime. The successful run staged the stock lobby map separately and verified its hash before and after. The peer timing and position comparisons were also replayed against the recorded observations and rejected four altered traces.

| File | SHA-256 |
| --- | --- |
| Compiled BSP | `f92c5d3368894c4ba5914f2e3e8c20bee11e7b18c989bc300f87c46f4d4b8ddd` |
| MCC13 map | `b896e44682a1fbd0542138a7a728d127a3d6e88c3b69129438e6dfdd3992159c` |
| Mode file | `86ea3a0d9d37ca53fb4fcc76886c61438ee87cf20157416c083fa0d3a364c027` |
| Generated script | `e9527b552a2ef5cb68fc0d884a2ea0404aad22f35f6460307d11fa2398c05af6` |
| Forerunner | `c7af86f6e836ff53f95ab66611de7e42b8fafe6d65921d0dae01ad412283dcfb` |

### Bring a saved room’s original material with it

Keep the source project in your library. In the donor’s **BSP Workshop**, select the source map under **Workshop texture source**, select its floor under **Assign source-map shader** and choose **Include shader & dependencies**. Save the room with its items and enemy zones. Drop the set into the second map. Choose the local weapon and wave assignments, then use **Select last drop** to move them together. Save and reopen before building.

**Installed check** · On bf24fa46, the B40 floor and four dependencies travelled with the room. The receiving project got a separate import. Undo removed the new material and import from the project, Redo reinstated them, and both survived restart. H1A compiled the result and Invader found exactly the existing tutorial floor and the imported B40 shader. The source room, its receipt and B40 were unchanged. In solo Forerunner D3D11 the first Grunt died at tick 78, the replacement shotgun appeared at 90 and both reinforcements spawned at their edited positions at 168 and died by 198. This confirms references and solo gameplay. Texture appearance and multiplayer replication remain unverified on this map.

Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-shader` with B40 in the MCC library. The isolated session produced these SHA-256 values.

| Item | SHA-256 |
| --- | --- |
| Original B40 | `bf4dd5148f967253c229fbbf1613c6a3dbb7a41fbc9867d8f698084008cd7c44` |
| Donor receipt | `e643c21b50738b450992b204cf9d38aa6092fba0db6627519ac26affa1653623` |
| Destination receipt | `560e0630a1a4ec2e4f6819fdb598e7d792e266b2696192f740dd855c58f6eb11` |
| Extracted BSP | `252eb5759038cbc52517f7f6f9adb330640de698fe6428136961a1661785c9d6` |
| MCC13 map | `19ccecf4322c630f8b54911b5014aee6c0e86ff1fe647f0874d4b0922c25fe09` |
| Mode receipt | `0979b26f6c97ae6928ecb7423a8f1fb1125bdaed9a82cb6db3ee29b464fa1929` |
| Forerunner | `1c0b1a90d51e560ad4616c4faf168af7b79fcce88ca83c7432f930bfad2de43b` |

### Recover a saved room when its material is missing

When **Use for this object** says **Needs a local tag**, pick **This map** followed by the item name. Two maps can use the same path for different assets. Spark waits for your choice even if the names match. If a material is missing, the message identifies its original shader path.

In **Replace missing materials**, choose **Retry original** if the source map is available again. Otherwise, select a material from the current map for each missing surface and choose **Place with replacements**. Your drop position, wave assignments and replacement weapon stay together. Choose **Cancel** to leave the map and Undo history unchanged. You can drag the saved set again later.

**Matching paths on bf24fa46** · The donor and destination both used `weapons/shotgun/shotgun`. The placement button stayed disabled until a local choice was made. The test chose **This map · Local shotgun**, replaced the missing B40 floor and removed the original destination shotgun placement. Both waves and the single reward matched the timing below after a restart and native rebuild. Invader extracted the same BSP bytes as on 886073d1. The B40 source and the runtime also matched. The following SHA-256 values identify the changed files.

| Item | SHA-256 |
| --- | --- |
| Shader receipt | `9e4fa12e624ec8802b62bd104234a45f170c16c25dcdd547887d1329c95943c4` |
| MCC13 map | `ed9ae65649c50c13169e8a63598dbe493e357f5df6f2850e605c490f77a5feaf` |
| Mode receipt | `2f3ffcbf1a874258b0d67d68d22a17bba80d91c6a11efbf4906780a931c936cf` |

**Installed check** · Spark 886073d1 included the B40 floor shader `levels/b40/shaders/b40_metal plate floor ext` and its dependencies (five files). The same test shelf was opened in a second, isolated project library with no B40 source project. Canceling after selecting a replacement left the entire destination and history cursor unchanged. A second drop, failed retry, replacement with the tutorial metal floor, move, Undo, Redo, Save and restart preserved the remapped shotgun and wave 2 spawn zone. No source import was attached to the destination. The source room, import receipt and original B40 hash matched on return.

H1A compiled the map. Invader found only `levels/test/tutorial/shaders/example_tutorial_metal_floor.shader_environment` in the compiled BSP material table. In private Forerunner D3D11, the first enemy died at tick 78. A single shotgun appeared at tick 90. Wave 2 spawned at the two compiled positions at tick 168 and both enemies died by tick 198. This verifies the material reference and automated solo gameplay. Visual accuracy of the replacement and successful reconnection to a restored source were outside this run.

Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-materials` for the matching-path case. Earlier 886073d1 session identities

| Item | SHA-256 |
| --- | --- |
| Original B40 | `bf4dd5148f967253c229fbbf1613c6a3dbb7a41fbc9867d8f698084008cd7c44` |
| Imported shader receipt | `f57cdb70ba70eb83b5f21d85009013c76ac639081c48b34acadacd31d7f03557` |
| Compiled BSP extracted by Invader | `eb6b678c953632ae2ea18bcb8ff393c6ab00c05a4e496ff188af9084b33061f3` |
| MCC13 map | `5ffd31ca06d7d60a4569b8d37a203cc3067b6837d8a3c8cfd89e551c0da39f48` |
| Mode receipt | `fe3221ae899c197e96bc0acbae12f61efd5a9757c0fb3268b7909523f68cb949` |
| Forerunner | `1c0b1a90d51e560ad4616c4faf168af7b79fcce88ca83c7432f930bfad2de43b` |

### Move a prepared Firefight room with its enemies

After [assigning the waves](#route-firefight-waves-to-different-areas), choose **Level editor → BSP Workshop** and select the room in **World Outliner**. Open **Tunnel settings & saved volumes → Move, copy, join or save a set → Enemy spawn zones**. Choose **Select zones inside rooms** and check the list. Set **Move X** and **Turn °**, then choose **Apply to set**. Undo and Redo affect the room and its zones together. Save, reopen and choose **Build map** with the matching H1A kit and editable tags.

Installed Spark f8367908 moved a prepared Relay Sweep room +1 X and turned it 90° with both spawn zones. Undo, Redo, Save, two restarts, H1A compilation and export passed. Invader read all three starts and facings. In one private D3D11 Forerunner session on f18f80aa, the first enemy appeared at tick 66 and died at 69. Both reinforcements appeared at 159 and died at 204 and 222. All three first observed XY positions matched the compiled starts.

The disposable fixture supplied the room, actor assets, player starts and a local H1A build target. The editor assigned wave one to Zone 2 and wave two to Zone 1, then moved the set. Forerunner loaded 1,451 tags and selected `gs_firefight` with its built-in director disabled. This was an automated solo combat check with aim assist. Score, victory UI, multiplayer and the original Zombie map were outside this run.

| Wave | Compiled position | Compiled facing | First live position | Actor |
| --- | --- | --- | --- | --- |
| 1 | (4, 3, 0.1) | −180° | (4, 3, 0.080810) | e2740002 |
| 2 | (1.625, 2.625, 0.1) | −45° | (1.625, 2.625, 0.092188) | e27c0007 |
| 2 | (2.375, 2.625, 0.1) | −45° | (2.375, 2.625, 0.092188) | e2790003 |

| Checked file or content | SHA-256 |
| --- | --- |
| Spark | `a7928f7b429e7b9602d8c328b2d1251a76d65882bf414f5d9449e08a5527fb36` |
| Prepared source | `7f9833d508b7c4840f8792f468e02ebd11527de430d7ccb6070cb28a1113094a` |
| relay_sweep.map | `f18f80aa8de7efca3098913ba76a335b70f44098d46aaaddf7a46c8d218e0ba3` |
| Mode receipt | `0accb0cc47e5f4c2dab33f476c3e18f22f31bff8cfe49b01cde9f86ef65c51eb` |
| Forerunner | `f7dfe566f19d11ecbbd3ff8a882783f8b1b003cc08b369085db65c9be496477f` |

`node scripts/test-workspace-lifecycle-native.mjs --installed firefight-room-play` used the existing installed editor and a private runtime copy. The check binds local tools before editing and reads admission separately from diagnostic output. Changing the prepared group size blocked a stale build before compilation and preserved the previous good map. The final guarded run took 138.172 s with 3,012 MiB peak editor job commit, 587 MiB desktop VRAM delta and 1,469,367,024 bytes peak temporary allocation. The temporary workspace was disposed.

### Route Firefight waves to different areas

In **Creator Studio → Game modes**, choose **Firefight**. In **Firefight rules → AI spawn zones**, choose **+ Zone**. Set each zone’s position, radius and facing. In each wave, select a specific **Spawn zone** for the enemy group. Use **Use solo native rules** before preparing a solo build. Choose **Prepare native solo round**, Save and reopen, then **Level editor → Build map**. After changing rules, prepare again. If the previous build is still playable, keep it until the new one passes.

**Installed Windows check on f8367908.** A disposable Relay Sweep project supplied the starting room, enemy tag and H1A build target. The editor assigned the waves in reverse zone order, changed their counts, set the first faction to Covenant and the second wave to 150% score with a loadout reset. Undo, Redo and restart preserved the routing. Invader independently read these starts from the compiled MCC map.

| Wave | Authored zone and radius | Compiled starts (X, Y, Z) | Facing |
| --- | --- | --- | --- |
| 1 | Zone 2 · 1.5 | (3, −3, 0.1) | 90° |
| 2 | Zone 1 · 2 | (3.625, 2.625, 0.1) and (4.375, 2.625, 0.1) | −135° |

The map and its exported mode matched. The script controlled the round with `network.firefight_encounter` off. The HUD tag was extracted. Changing wave two to three enemies blocked a stale build before the compiler started and preserved the working map. This checks authored starts and facing. The separate two-player victory evidence above belongs to a different map revision.

| Output | SHA-256 |
| --- | --- |
| MCC13 map | `c3294d20f77ca6c707e42289fb56afeff5cb6f32072b1dc7ff0c78fff0aa5eed` |
| Mode | `5b07738819adfa8b52dc9924589e72ed8c35ab17082498b3512bb20f8b7f4582` |
| Extracted scenario | `257ec909819c38bc5573ce453ee33a90dab8e0d39856d93125461bab5a01af6e` |
| Extracted HUD | `92d1bfb5a6744af142eb528f12d09af8073cfb3f136dd2faf37b99b35ceee382` |
| Prepared script | `cf42a138b2a370edc53c42f72af5aeddabb552b455be975f2adcde49aa75dff7` |

The installed check used `scripts/test-firefight-native.mjs` with `SPARK_NATIVE_MODE_CREATOR`, `SPARK_NATIVE_FIREFIGHT_FACING` and `SPARK_NATIVE_WAVE_ZONES` enabled. The first attempt read history too early. The passing run waited for both assignments and saved them before preparation. The guard measured 122.006 seconds overall, 2,867 MiB peak job commit, 533 MiB peak desktop VRAM drop and 539,443,793 logical bytes of temporary output at peak. All 2,676 SDK inputs (146,023,117 bytes) and their source archive were rechecked. Disposable output was removed.

## Reuse Firefight waves across maps

1. Open **Firefight rules → Wave timeline → Saved waves · reuse across maps**. Select one wave or **All waves**, enter a preset name and choose **Save as new preset**. Presets stay on this device.
2. Open another project with Firefight rules. Choose a preset under **Saved on this device**. Review the enemies and point values. Choose a replacement for each missing enemy and a destination for each numbered spawn zone. Automatic spawning stays automatic unless you chose **Remember automatic spawn zones** when saving. That option lets you match those groups to specific destination zones.
3. Under **Place in this round**, choose a wave and select **Insert before wave** or **Replace selected wave**. When replacing one wave with several, the last incoming wave inherits its clear actions. Later groups keep their spawn zones. For the full round, **Append waves** keeps the existing sequence. **Replace waves** changes the whole round. Both support Undo and Redo. Adjust any Logic / Events triggers that still refer to waves you want to remove. The destination keeps its own equipment, rules, limits and zone positions.
4. Save the project. For a supported native solo build, choose **Use solo native rules → Prepare native solo round**, save again, then **Level editor → Build map**. Placing a preset refreshes an unchanged prepared script automatically. If the rules or script were already edited, review the warning before preparing again. Removing a preset leaves previously placed waves intact.

**Insert and replace inside a prepared round** · If your first wave opens a door or releases a pickup, try inserting a two-wave preset before it. Your original wave becomes wave three. Select that wave and choose **Replace selected wave** with the same preset. The door and pickup now follow wave four. The old second wave remains last. You can undo each placement independently.

**Windows check on bf24fa46** · The editor saved **Two patrols** in a Firefight project, restarted and mapped its enemies and spawn zone into another project with a prepared two-wave Survival round. Insertion and replacement each regenerated the script. Undo and Redo restored the waves, linked actions, zones and generated source together. After Save and restart the two actions still targeted wave four. H1A built the map. Invader read back all five encounters, eight enemy starts and two player starts. A later unprepared rules edit was blocked before compilation and left the good map intact.

| Wave | First living sample | Death samples on both clients |
| --- | ---: | --- |
| 1 | 66 | 69 |
| 2 | 159 | 162, 171 |
| 3 | 261 | 264 |
| 4 | 354 | 357, 366 |
| 5 | 456 | 459, 468 |

Both private D3D11 processes on the same PC tracked the same eight stock Grunts. They saw no shotgun at tick 360 and one at tick 390, after the last death in wave four and before wave five. Both players stayed alive through tick 840. This verifies the timed pickup. The door link was checked on reopen, without measuring its motion. This session used automated aim and normal firing with separate player starts. Legacy Zombie enemies and late joining were outside this run.

Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-wave-edit` using the existing isolated fixture. SHA-256 results follow.

| File | SHA-256 |
| --- | --- |
| Inserted script | `8a83486225f981fe8cb52e095d85f38cc4c53ddd017923a8eb8b8134f8180149` |
| Replaced script | `51089361d572454361df2d057dacc7204b6215e4ff8c2b4dd00dccadcbcd5123` |
| MCC13 map | `f9b024a87ac1e2fd41b91d2fa035e6e4f6eb655ab8d8fa1d62649348179a4677` |
| Mode file | `e3501f36773e7b0e73b025b58c01cabc68ab7346fe306a7044ba3898f2582470` |
| Forerunner | `c7af86f6e836ff53f95ab66611de7e42b8fafe6d65921d0dae01ad412283dcfb` |

**Installed verification** · Spark 82022c05, executable SHA-256 d3de46aa859cb8a57d994a82ea061ce40b46c12e15c5b13c58ecb3e256d36d98. The disposable source project supplied two waves. Windows UI saved “Two patrols”, restarted, opened a separate two-room project, selected zone 1 and replaced the timeline. The actor changed from minor to grunt by matching its tag path and the source west zone was replaced by the destination enemy-zone. Undo, Redo, loadout reset, score HUD, Save, restart, H1A compilation, Invader readback (1 then 2), export and stale rebuild refusal passed. The test supplied map geometry, actor references, zones and build target. The preset includes no tag files.

**Game result** · The test harness launched two isolated D3D11 clients on one PC with automatic aim and normal weapon fire. The host disabled its built-in director for gs_firefight. Both peers saw e2780002 dead at tick 70 and e282000a and e27f0007 alive at 161 and dead by 196. Both frame 630 captures showed “Victory! Team score: 400”. Both players remained alive through tick 810. This covers the authored pair on loopback. Separate computers, larger groups and a user-initiated launch were outside this check.

SHA-256 for the disposed multiplayer run

| Item | SHA-256 |
| --- | --- |
| Forerunner Win64 | 1dea7933253ad9b04c22a4f7bc087bc3bd4bf648f5e5da9fcfbd29680b4388de |
| Relay Sweep MCC13 | 3ad1795f0ec28a56e829a4b4e05b0f3fff20ef9ed39eb21984c2f1ab0189ac55 |
| Mode | 42b64b9dda48d922883f5dfd91d6951b46dffe9c22a9116a2e6a8eef1cc501a0 |
| Host frame | a8f1a4feb6cb0899f63435e0711cf53c65db8eeee83f688697f39475d1cfe5d2 |
| Guest frame | d4c7b26b22c4891fd3e823c314499dd1ff8c3697e4d0e7b7303e4c09b519c715 |
| Host log | a89d8f55e84a0b04acb13dfc4b25a81e6382452227be99dc915b3b275b066319 |
| Guest log | 3dadfe3de72e0e0363e95faf8447f20378000a541cca58600305e255a7aa1a19 |

### Move a rotated vehicle

Open Blood Gulch, then create a Custom Edition indoor arena. In **Level editor → Asset Library**, choose Blood Gulch and search for **mp_warthog**. Drag the vehicle onto the floor. In **Inspector → Properties**, set **Position Z** to 1 and **Rotation Z** to 45°. Press Tab to apply. With the viewport active, press **F** to frame it. Press **Esc** and click the body to reselect it. Press **W** and drag an arrow to move along a world axis. **E** switches to rotation around the vehicle’s own axes.

**Installed check** · Windows Latest f8367908, executable SHA-256 a7928f7b429e7b9602d8c328b2d1251a76d65882bf414f5d9449e08a5527fb36. Blood Gulch SHA-256 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c stayed unchanged. The forge-axis check saved (3.5, 2, 1), then read back (4.5, 2, 1), (4.5, 1, 1) and (4.5, 1, 1.5). Undo returned to the second drag and Redo restored the last. After relaunch the vehicle retained its donor, tag, position and 45° yaw. This verifies editing only. The check took 38.640 s with 3,608 MiB peak job commit, 337 MiB desktop VRAM delta and 193,212,744 bytes peak temporary output, disposed.

### Whole-window transparency and tint

Open **Settings & tools → Interface Studio → Window**. Use **Window transparency** to see through the editor. Select **Window tint** to choose a color, then raise **Tint strength** to see it. The corner model stays visible. Use **Reset window glass** or press **Ctrl+Alt+O** to restore an opaque window with no tint. These preferences stay on this device. The separate **Menus & panels** settings only control panel appearance.

**Installed check** · Installed f8367908 in a fresh Windows profile. Set window transparency to 40%, tint to #ff2000 and strength to 25%. Median rendered alpha changed from 255 to 179 across title controls, map creation dialog and Level editor viewport. Both values and tint color persisted after a clean process restart. Reset window glass and Ctrl+Alt+O restored full visibility.

The guarded window-glass case used GuiltySpark.exe a7928f7b429e7b9602d8c328b2d1251a76d65882bf414f5d9449e08a5527fb36. Median RGBA values from the native WebView were 33/42/49/255 before and after reset, 113/38/31/179 over the window controls before and after restart, 105/31/23/179 on the dialog and 135/61/48/179 on the viewport. The test used the real map creation controls through the tint layer. It did not capture other windows or measure physical display calibration. Wall time 16.496 s, peak job commit 2,743 MiB, desktop VRAM delta 220 MiB and peak temporary output 106,458,109 bytes, disposed.

### Keep a recovery point before a build

1. Open **Settings & tools → Storage & Cache**. Choose **Maximum automatic map backups** and click **Save limit**. The default **None** leaves automatic backups off. Choose **Back up now** to keep a manual copy.
2. Under **Games & tools → Preferences**, set **Interval in minutes** and click **Apply preferences**. Keep the edited map active. When the automatic slots are full, review old backups to free a slot. Spark leaves the existing copies in place.
3. With automatic backups enabled, **Build map** makes a separate safety copy before compiling. Open **Preservation record** to preview a snapshot before confirming a restore. Review the restored map and use Undo if you need the draft you had before restoring.

Installed f8367908 saved a four-volume Workshop immediately. With one automatic slot, Back up now and Build map each retained separate four-volume snapshots. The actual one-minute timer captured Timed objective, observed after 60.704 s. After saving Next objective an additional native periodic request at capacity created nothing. All three hashes and both versions survived restart. The separate Windows 8c8cff1e restore run preserved an unsaved mission in a safety copy, refused a stale revision and verified the restored descriptor, Undo and Redo after restart. Core tests separately cover source identity and interrupted files.

The installed run used `scripts/test-firefight-native.mjs` with `SPARK_NATIVE_WORKSHOP_SAVE_ONLY=1` and `SPARK_NATIVE_SNAPSHOT_SCHEDULE=1` in a disposable profile. Two normal exits and no page errors. The timer ran in real time. The check at capacity used a separate native request. The build check covers creation of its safety copy only. The earlier intermittent immediate Save issue did not reproduce on this run. [Separate restore results](RUNTIME_INTEGRATION_20261107.md#18-november---native-project-snapshot-restore).

| Item | SHA-256 |
| --- | --- |
| Installed Spark | `a7928f7b429e7b9602d8c328b2d1251a76d65882bf414f5d9449e08a5527fb36` |
| Manual | `c2567832370f719de35783663426bfe65bf772215cfb7831cfaabb589cb918a6` |
| Before build | `577a964f23084e535a13bdc92fd2fb324253f371bbfb0d18c18ff0804bda5c51` |
| Timed | `903860d640b9303cc3923f3d58cccbd0856494f09dfe26ab48bf1a9acc518a99` |

The guard reported 75.689 seconds, 2,735 MiB peak committed memory, a 299 MiB desktop VRAM increase and 83,571,285 temporary logical bytes at peak. The workspace was disposed.

### Change the Undo limit and recover a room edit

1. Open **Settings & tools → Games & tools → Preferences**. In **Advanced folders, backups & preferences** find **Undo history limit**. The default is 100 actions per open project. Enter a whole number from 1 to 1000 and press Tab. Lowering the limit discards the oldest Undo entries and the most distant Redo entries in open maps. Raising it again cannot recover them.
2. In **Level editor → BSP Workshop**, select a named volume. Change a number under **Position** and press Tab. With the number field focused, **Ctrl+Z** undoes the scene edit. **Ctrl+Y** or **Ctrl+Shift+Z** redoes it. Text boxes keep their own text undo.
3. Press **Ctrl+S** to keep the chosen revision. Check for **Saved** before closing. If the editor still shows **Unsaved changes** after creating a room, finish validation and save again. The history limit is separate from backup retention.

**Installed Windows verification** · Installed f8367908, isolated Windows profile. Ctrl+S on the Workshop example saved four volumes and their materials. Restart, Undo and Save removed the Workshop from the descriptor. Redo and Save restored it. Room B Y was edited 101 times. All 100 retained coordinates matched in order. Preferences displayed 100, trimming to 3 kept the latest three. The fourth Ctrl+Z stopped at the boundary. Both Ctrl+Shift+Z and Ctrl+Y redid numeric edits. After restart the limit, all three keys, clean head, Y 2 and descriptor hash 7ffe1453 matched.

The private test used **Two rooms + corridor + ramp**. The 101 edits were Y = 1/64 through 101/64. After reducing the limit and editing Y to 2, Undo reached 101/64, 100/64 and 99/64, then stopped. The two Redo shortcuts restored Y to 2. Native history and saved project data were checked independently. One earlier run had stayed dirty immediately after creating the Workshop. The two clean isolated runs do not establish a fix for that timing issue.

| Saved project state | SHA-256 |
| --- | --- |
| Four Workshop volumes | 550da78f57b3098e8650df3c1ee821327aa9c8947f405085bf388b6f93fa2213 |
| Scene Undo | 722ec01f8a53ce5370c9c6420cb4c35532691d9ff051d07e540d304bcfd807bd |
| Scene Redo | d31337af7edc2d3766925a41811173fef62939939b2397f73105596305d9efa9 |
| Final numeric edit and restart | 7ffe14536ca48a58fc9bda4b15e3c10c77f0c3251b0f054245e9af72f7fbe2be |

The grouped run used test-firefight-native.mjs with SPARK_NATIVE_WORKSHOP_SAVE_ONLY=1 and SPARK_NATIVE_WORKSHOP_HISTORY=1 in the existing guarded desktop workspace. Installed executable SHA-256 a7928f7b429e7b9602d8c328b2d1251a76d65882bf414f5d9449e08a5527fb36. Three normal exits, no page errors. 31.059 seconds, 2,954 MiB peak job commit, 303 MiB desktop VRAM delta, 49,326,040 temporary logical bytes at peak. The guard disposed of the workspace. No SDK extraction, compilation or game run was required for editor history.

### Open an exit when a Survival wave times out

1. Place a door across a clear walking lane and a weapon away from the start. Make sure the player can reach the door. For this check the player started at (−1, 3, 0.1) facing east toward an A10 small door at (0, 3, 0) with zero rotation.
2. Choose **Creator Studio → Game modes → Logic / Events → Add sequence**. Set **When** to **Survival match ends**, **Match result** to **Defeat or timeout** and the first step to **Open door**. Choose the exit, then **Save mode**. A pickup reward is unavailable for this result.
3. In **Firefight rules**, choose **Use solo native rules**. Set **Wave time limit (ms)** to 3000 for this quick test. In **Map pickups**, release the shotgun after wave 1. Leave the door off the wave-clear schedule.
4. Choose **Prepare native solo round**, save, reopen and build the map. Walk forward without killing the first enemy. Expect the door to hold you until the timeout. The shotgun should remain hidden. Walk back through the exit after the opening animation finishes.

To keep the exit open, start with a closed, powered door. Give it just one enabled **Open door** action on a wave clear or match result. Leave it unlinked from switches. Spark uses a one-time native control for this setup in a new solo round. If you need to close the door again, give it a closing action or connect a switch. Manual scripts and extra script files retain their own behavior.

Installed Spark 886073d1 rebuilt the saved visual Defeat or timeout rule through H1A. Invader confirmed nonautomatic operation and one-time position group 0. On MCC13 9640bcd8 / f74a19ff, Forerunner f7dfe566 solo D3D11 held the player at X −0.225 through tick 150 with a live Grunt, crossed at X 0.467 at tick 180 and returned to X −1.747 by tick 420 at full health. The wave-clear shotgun stayed hidden during timeout. A separate run of the same map saw a closed door at tick 88, induced player death at 100, defeat at 118 and an open door by 139. The game test induced death without changing the door or the result directly. The goal was to check both failure paths, independently of enemy damage.

Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-door` for the paired check. Map SHA-256 `9640bcd8830e874765760d5294d1a133f15d643e9633898a18510da42df005e0` and receipt SHA-256 `f74a19ff9924508cd88a8bc3989dc80e0b8ecd2de02258ad1e2e9b5a17e28b12`.

Installed Spark f8367908 and solo Forerunner D3D11 verified a three-second Zombie Survival timeout on a70c6e23. One Grunt remained alive. The player stopped at X −0.225 at ticks 90, 120 and 150, crossed the door at (0, 3, 0) by tick 180 and reached X 7.298 at 360. The wave-clear shotgun stayed hidden. No player death, original Zombie behavior or return crossing inferred.

To revise the timer, change **Wave time limit (ms)**, select **Prepare native solo round** again, then save. Reopen the project and build. Changing the rules without preparing again blocks the build and preserves the last good map.

Installed 886073d1 passed two saved timer revisions, 3000 → 7000 → 5000 ms, with Undo and Redo of the timer and preparation at both edits. Reopening retained one generated round module with both wave limits at 150 ticks. H1A built ee1b6c46 / 32035fb8. In Forerunner f7dfe566 the Grunt appeared at tick 66, the player was held through tick 210 and crossed at tick 240, 60 ticks later than the three-second run. The wave-clear shotgun stayed hidden. Only the final five-second revision went through compilation and gameplay in this check. Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-revision`. The check reads the wave-clear deadline separately from the spawn deadline. Map SHA-256 `ee1b6c46c8510d00e4a2c48fc7d851af9de552cd9349698e4e286fdd0a1e1f51` and receipt SHA-256 `32035fb84177e66788fb5fdc9b4016fc17daa8d2184b8554217491fc83154182`.

The installed **survival-timeout** run used a disposable two-wave stock Grunt fixture. The editor suppressed defeat pickups, retained the door event after restart and restored preparation and the shotgun assignment through Undo and Redo. H1A compiled both 90-tick wave limits. Invader read back the nonautomatic door and initially hidden shotgun. The stale rules check prevented a second build and preserved the good map. Forerunner admitted the exported pair and disabled its built-in director. The actor first appeared at tick 66. Player health stayed at 1.00 and Y changed from 3.000 to 2.989 at the crossing. The first sample past the door was X 0.548. These are periodic position samples, not a measurement of the exact opening frame.

| Artifact | SHA-256 |
| --- | --- |
| Compiled map | a70c6e23493c47aa7cf1298c59f2632d0ada95b279187b5c03ef9327de44f08e |
| Mode receipt | 8d72b03586a07db0aa274f6369a38aace4eea5f1f6b9a99053b94ba46b4db789 |
| Private Forerunner copy | f7dfe566f19d11ecbbd3ff8a882783f8b1b003cc08b369085db65c9be496477f |

The run took 140.653 seconds. The editor job peaked at 3,506 MiB committed. The desktop VRAM delta peaked at 563 MiB. Temporary output peaked at 1,469,567,991 logical bytes and was disposed. The earlier immediate Save attempt left an unsaved Workshop edit. This run waited for the new edit before saving and does not establish an immediate Save fix.

### Schedule a reward for a later set and another for victory

In a Zombie Survival project, use two different placed weapons. To follow this example choose a shotgun and an assault rifle. The example uses a single wave so you can see the difference between clearing a wave and winning the match.

1. Open **Creator Studio → Game modes → Logic / Events → Add sequence**. Set **When** to **Survival match ends** and choose **Victory after all rounds**. Set the action to **Release weapon or supplies** and pick the rifle. Choose **Save mode**.
2. In **Firefight rules** choose **Use solo native rules**. In **Wave timeline**, set **Waves per round** to 1, **Rounds per set** to 2 and **Sets** to 2. Look for **4 rounds · 4 waves total**. Reducing the wave count removes waves from the end.
3. In **Map pickups** set the shotgun to **After wave 1**. Choose **Set 2 · Round 1**. This is the third round overall. The same choices under **Doors and machines** schedule a door.
4. Choose **Prepare native solo round**, save, reopen and check both assignments. Choose **Level editor → Build map** using your H1A target. The shotgun should appear after the third fight. Only the final victory should release the rifle.

**Installed result.** Installed Spark f8367908 saved and reopened a two-set Zombie Survival plan with one wave per round, two rounds per set and a separate victory rule. H1A, Invader and a solo Forerunner D3D11 run on 856f7c2e confirmed four successive Grunts. The shotgun was absent while the third enemy was alive at tick 270 and present at 300 after its death at 276. The last enemy died at 375. The victory rifle first appeared at 450. No original Zombie AI, defeat action or physical door passage inferred.

| Set | Round within set | First living tick | Death tick | Reward observation |
| --- | --- | --- | --- | --- |
| 1 | 1 | 66 | 78 | Neither weapon appeared |
| 1 | 2 | 165 | 177 | Neither weapon appeared |
| 2 | 1 | 264 | 276 | Shotgun on floor at (−4.04, −4.02, 0.01) at tick 300 |
| 2 | 2 | 363 | 375 | Rifle on floor at (−4.06, 2.03, 0.01) at tick 450 |

The installed **survival-sets** test used a disposable stock Grunt fixture with two weapons, a door and a 900 ms intermission. It exercised both round selectors with Undo and Redo and repeated those checks for preparation. The native scenario contained one encounter start at (4, 3, 0.1) facing −135°. Four distinct live actors used that start. Invader found both weapons hidden initially. Both were still present at tick 720. Inventory snapshots are 30 ticks apart. First observation does not establish the exact spawn tick.

| Artifact | SHA-256 |
| --- | --- |
| Prepared controller | `f6049efb8d897e05d24cfb34840492a723a5e6f54da12fadbd1c6e698b7c69bb` |
| MCC13 map | `856f7c2ebc07408e9c2aa5653a2ab0829d64807ff49e02b89a3886f7d9d26dca` |
| Mode | `b89d13b02c2ceffcfe005a1e645ce2f79a3bdb1519e5054a314a8a662b916aae` |
| Forerunner | `f7dfe566f19d11ecbbd3ff8a882783f8b1b003cc08b369085db65c9be496477f` |

The guarded installed run took 157.027 s with 3,157 MiB peak editor job commit, a 462 MiB desktop VRAM drop and 1,469,923,711 bytes peak logical temporary storage. The separate offline native checks took 57.424 s including 55.50 s compilation, with 2,932 MiB peak job commit and 678,590,984 bytes peak logical storage. Both workspaces were disposed.

### Release a pickup when a wave clears

Use this when you want supplies to appear on the floor and players to keep their weapons. Leave **Reset starting loadout** off if you also want to preserve each player’s current gear.

1. Place a weapon in your level. In **Creator Studio → Game modes**, select **Firefight** and open **Logic / Events → Add sequence**.
2. Choose **Survival wave cleared**, select the wave and add **Release weapon or supplies**. Choose the placed weapon under **Pickup**. Save the mode.
3. In **Firefight rules**, choose **Use solo native rules**. Check the loadout, then **Prepare native solo round**. Save and reopen your map. Choose **Level editor → Build map** with the matching H1A kit and editable tags.

Installed f8367908, Relay Sweep 702cbe5d. A visual wave-clear sequence survived Save, restart, H1A compilation and Firefight export. Invader found a hidden shotgun with 12 loaded and 12 reserve rounds. In solo D3D11 Forerunner it was absent at ticks 30 and 60. The first enemy died at 78. At 90 the shotgun was on the floor. Wave two appeared at 168 and both enemies died by 231. The shotgun was present at 510. The compiled position was (−3.9, −4, 0.2). The first observed floor position was (−4.04, −4.02, 0.01). A player taking the weapon was outside this check.

**Zombie Survival shortcut.** In **Firefight rules → Wave timeline**, expand **Map pickups**. Set the shotgun to **After wave 1**. To open a powered door at the same time, use **Doors and machines** and choose the same wave for that door. Prepare, save and build as above. If a pickup already belongs to a custom sequence, edit it in **Logic / Events**.

Installed Spark f8367908, Survival Supply Gate 3d4367f3. Wave timeline assigned a barricade and shotgun to wave one. Undo/Redo, Save, restart, both reopened selectors, H1A build, hidden weapon and machine readback, and zombieSurvival export passed. In private D3D11 play the first Grunt died at tick 78. The shotgun was absent at 60, present at 90 and still present at 510. Two reinforcements appeared at 168 and died by 198. Stock Grunts only. Door passage, taking the pickup and original Zombie behavior remain unverified on this fixture.

**Verification scope.** Both checks used disposable solo projects with a placed shotgun and stock Grunts. After independent extraction, the check compared the exported map and mode hashes before and after private play. Forerunner `f7dfe566f19d11ecbbd3ff8a882783f8b1b003cc08b369085db65c9be496477f` used the authored controller. The item log samples the world every 30 ticks, so it establishes a window for appearance. It cannot identify the exact spawn tick.

| Installed case | MCC map SHA-256 | Mode SHA-256 | Elapsed | Editor job commit peak | Desktop VRAM delta | Temporary logical peak |
| --- | --- | --- | --- | --- | --- | --- |
| firefight-supplies | `702cbe5d7fa20527100cadac7e146dea54ddd97f19072032ef6d51c8d14880b1` | `97d44518f1458bb15a04f3d560fef24e9324f64e49f75b9d858d3ce8a5877a32` | 150.852 s | 3381 MiB | 629 MiB | 1,465,356,851 B |
| survival-supplies | `3d4367f3285174a246451b763bf07e873ababca534f2d1734a6db60d2c425dd8` | `24a08a184a62085b3cd2660521385ed6f97c1d2f0039584e9b53d295ddeea01b` | 142.969 s | 3315 MiB | 680 MiB | 1,469,707,784 B |

Both guarded runs disposed of their test workspaces.

### Join Survival between waves

Set **Intermission (ms)** in **Firefight rules** before preparing your round. For this check we used **12000** to give a second player time to connect. Save, reopen and build the map. Use the same map and mode file on both PCs or local test profiles. Start a private co-op session and have the other player join after the reward appears. Check for one pickup and the next wave.

**Installed check** · Spark bf24fa46 saved the new timing through both preset edits. H1A built the map and Invader confirmed eight enemy starts. The host cleared wave four at tick 1413. The guest process started after the first shotgun sample at 1440. Both copies showed one unheld shotgun at (−4.04, −4.02, 0.01) across all 14 shared sample times from 1770 to 2160. Both tracked the same two Grunts in wave five, first seen at 1836 on the host and 1833 on the guest. Deaths matched at 1839 and 1848.

Two automated D3D11 clients used separate profiles on one PC. This verifies joining between waves only. Compare pickup positions at the same simulation tick because physics can move the weapon after release. Neither player lost health during the shared samples. This leaves the older damage discrepancy open.

Run `node scripts/test-workspace-lifecycle-native.mjs --installed survival-wave-join` for this case.

| File | SHA-256 |
| --- | --- |
| Prepared script | `e4c5c0bab478721d55505f8f9c81c5381cab318afc25f10819eaf710a3e9f9f3` |
| MCC13 map | `112e694094468e449cd1ccd59874dbca13ace4707e43418f3d0c101d92059130` |
| Mode file | `5a66c74c38baf9a341942f8771814ec7e743d651710ec927790eacd023efc2b0` |
| Forerunner | `c7af86f6e836ff53f95ab66611de7e42b8fafe6d65921d0dae01ad412283dcfb` |

## Firefight wave resupply

Windows Latest 5412881e. In an editable solo Firefight project with a matching H1A kit, extracted tags and Invader, open **Creator Studio → Game modes → Map mode → Firefight**. Set the enemies and quantities, then **Save mode → Use solo native rules**. This clears preview supplies, revives and scaling. Review **Player loadout**. Check **Reset starting loadout** on the wave that should receive fresh gear. Wave one uses the reset only when another round begins. This replaces collected weapons and restores the starting profile, including health, shields, ammo and grenades. Leave it off to keep pickups.

Enable **Native Firefight HUD messages** for progress and victory. Choose **Prepare native solo round**, save, reopen from **Map library**, then **Level editor → Build map**. If you change wave rules, prepare again before rebuilding. If the compiler asks for editable tags, select the H1A target and the tags folder containing globals/globals.globals.

**Relay Sweep verification** · The installed editor used a disposable two-room project with preconfigured zones, enemy references and build target. The player started on the open north side. Wave quantities, Covenant faction, wave two scoring and loadout reset were edited through the UI. Undo, Redo, save, process restart, native build, export, independent readback of one then two enemies and stale-edit refusal passed. The authored controller ran with network.firefight_encounter disabled. Forerunner D3D11 at 640 × 480 used a single local co-op player and automatic aim with normal trigger inputs. The first Grunt died by tick 90. Pistol ammo fell to 82 and reset to 84 by tick 180 when two fresh actors were alive. Both died by tick 240. Frame 360 showed wave two and frame 480 displayed victory. That single-player run did not measure points, damage recovery or peer agreement. See the later co-op run above. This test staged the pair privately and launched it through the native test harness. It did not exercise one-click launch.

- Spark 5412881e884eaa63c646bfcf36548f48a6f6ad8d · SHA-256 0d4292827045decda25c474bf345e65bfc8699453fa8e4817db0ed363a5a93df
- Forerunner executable SHA-256 b937a8f7079845efaabf1e4e23212e1c9f366d87084b46d02496e3fe705f8650
- Map f5a77326f81594096f49977b27d4bc6707e36174fef833ae9bdbabfb97f355c3 · mode 5522deb34c768b619d77443f7cf063b13c48332841fb5ab4e08d34310ffd6589
- Victory frame SHA-256 7ab7abda186953c052322d61fc25021d50097f3bc2bee66d35ef32debaa1efba. Temporary outputs disposed. The pinned solo SDK fixture needed one archive extraction instead of nine for the same 2,676 files and 146,023,117 bytes. This measures test preparation only.

## Private Windows build 45295f5a

- Click the upper-left character to switch workspaces. Right-click to select a model or animation. The packaged drawer fit all entries at 950 pixels high.
- Choose **Map library → Create a map → Starting geometry → Solo campaign · desktop or VR → Create editable map**. The editor opens on **Properties**. Drag a shape from **Asset Library**. When the shelf is closed, use **Inspector → Details → Palette**. Reopening the shelf moves the shape choices back there.
- On a new solo project, **Level editor → Set up campaign build → Engine build targets → Add runtime target** lets you select your Custom Edition source, authoring kit and Invader folder. Select **Use this target**. For reviewed CE sources, use the compatibility checkbox only after checking the source. A multiplayer-only extraction can lack the solo UI tag collection. Supply matching solo dependencies in your editable tagset.
- **Build map** compiles without launching. **Play** saves, compiles and launches on a connected, reviewed Forerunner installation. If **Connect Forerunner** appears, review the runtime first. Spark remembers your private test player. For a first test it can use the player selected through **Play Halo** for this installation. Choose or create one in Forerunner if prompted. **Stop playtest** ends the private session.
- To revise the starting equipment, press **Stop playtest**. Open **Inspector → Details → Properties → Campaign starting loadout** with nothing selected. Change **Fragmentation grenades**, press Tab, and save with **Ctrl+S**. Reopen the map from **Map library** and press **Play** again.

### Exchange a Forge layout with Forerunner

1. Open the matching original Xbox multiplayer map in **Level editor**. Select an unscaled vehicle, weapon, equipment item or scenery object. Choose **Inspector → Forge → Create HMV from selected object**. Select the copy to edit **Placement properties**.
2. In **Forerunner**, choose **Local Forge** or **Hosted Forge**. Use Local Forge for scenery. Select **Send to Forge… → Confirm send**. Spark backs up a previous import before replacement and leaves the game save alone.
3. Use **Launch Forerunner** to open the same Spark profile. In an empty Forge session on the same map, use **Forge Tools → Load Layout (.HMV)**. To edit a previously saved game layout instead, use **Load Saved (.HMV)**. After editing, choose **Save Layout (.HMV)**.
4. In Spark, choose **Read game save → Apply game save**. Undo restores the previous layout. Save to keep your changes. This works with the normal profile launched by Spark. A standalone game or a temporary Live Link session uses a different save folder. Use **Import Forge layout** for a file from another profile.

**Windows 1491c4a9d56b39ecfbc9d856be8ed243e9b76f7c**. Build Latest completed, release compile 9m11s. Installed SHA-256 `c220eed82253079e5fb85c306bd941ae7b2bfc5e604ecb5c8228646781536afd`. Temporary NSIS SHA-256 `cb43f743ccbcad30c796d7fce3edda9b261a077f3d69ada2e37e992885bf4b33`. 43 Forge frontend and 12 native checks passed, including changed map, stale import and game save preservation.

**Installed editor and native format**. The Blood Gulch vehicle workflow exported a Warthog as HMV v1 (flags 1), then hosted Fixed v7 (flags 17). Forerunner's production Chupathingy decoder and encoder from `port/linux/game/forge_files.c` and its header, last changed at `bf94b4a9bae499c3cc49ec892b5c12ceadf561cb`, ran in a disposable native test, separately from the game. Both layouts decoded. The test changed X by +1.25 and the title before native re-encoding. The editor restored the returned layout, preserved the old import backup, and passed Undo, Redo and saved-project readback. The launch button was enabled. In-game loading and guest replication of these exact files were not exercised.

| Layout | SHA-256 |
|---|---|
| Normal | `015eb9f20660249e6eba16013fd1ed5104ae68fd2ccddcd654dfba8b8336eb9a` |
| Hosted Fixed | `a6dfc365ddf412775be1f8ca2b0492ef73f92b108be4e3594c16d04f16abc720` |
| Returned | `6038dc9e53636648fc7fa575ce6d9a74513edbad8be79da45e8dd2e3b127760d` |

### Reach a destination after combat

In an editable MCC campaign, open **Level editor → Inspector → Properties → Logic / Events → Add trigger volume**. Position and resize it at the exit. Under **Build a combat objective**, choose the enemy groups and their objectives. Set **After the last fight → Reach Trigger 1** (or your named area), write the **Destination objective**, choose **Mission outcome → Finish mission** or **Save a checkpoint and continue**, then select **Add combat sequence**. Undo removes the sequence in one step.

For an existing sequence, choose **Wait for a player in area** on a step and select **Destination area**. Any player inside when the step runs satisfies it immediately. Keep the zone clear of the starting positions if players must travel there. The shortcut uses two extra steps for the objective and the wait. The sequence limit is 16.

**Windows Latest 8c63a530** · The installed test used a B40 Grunt with explicit kit substitution for unavailable sounds. Three fights, four encounters and a destination filled 16 steps. Undo, Redo, Save, reopen, H1A compilation and **Test AI combat** passed. Forerunner observed deaths at ticks 48, 66, 165 and 264 with the player outside the exit. In a separate local rotation the player spawned at (4, −3, 0), outside the 3 × 3 × 3 exit at (4, 3, 1), and the next round did not start. Resizing the trigger to 11 × 9 × 3 at (0, 0, 1) covered all four starts. The native readback contained one volume (`gs_tv_ae0cf394f783`) and four encounters. The single local player spawned at (−4, −3, 0). D3D11 logged game 2, loaded the same 1,448-tag map again and reached tick 30. This verifies occupied-zone completion in local co-op rotation. Walking in after combat, multiple peers and different next maps were outside this check.

| Artifact | SHA-256 |
| --- | --- |
| Installed Spark | 66b2f5c2b9223703ff97cbafc993d0d398d9a6d5bf5b1727a16192146e1740bc |
| Temporary NSIS installer | 1e5933466fd55f8629eeafbba0da97b16bf1f1b7720d0004af13a18593dec8fa |
| Forerunner | f9782ccb27897b52609615801aaa22c6fcdb8977cb12fc34db4478be07caa85c |
| Test AI combat | 85b8ad1b935d27450b51624650564f5452f5320a197b41340910207e7291bfeb |
| Outside zone | 1dac7a7ed9647e6afeaa8e29310c301505c8d25f09d48dcfe2233a540213d881 |
| Occupied zone | 408fd34d32a6e78cf68070fdd61dc5bfc44c55c212cc904dfb6be80238e7d299 |

### Retry a fight on timeout

In **Inspector → Properties → Logic / Events → Build a combat objective**, choose the first group and enter the objective. Use **Add group to this fight** for enemies that fight together. Enable **Retry on timeout**, enter 1–1092 seconds and choose **Add combat sequence**. The groups share one deadline and checkpoint. Undo and Redo apply to the sequence together.

Save, reopen and choose **Test AI combat**. Expand **Checkpoint restored** to see which groups were active after the rewind.

Windows Latest `7ec6a968` passed with two patrols and a two-second deadline in a new MCC campaign. The desktop check placed a B40 Grunt through the Asset Library using the matching kit variant, edited the squad, undid and redid the sequence, saved, reopened and compiled. Both groups ran at tick 69. Forerunner restored 154 ticks of state at clock tick 219. Both groups ran again at tick 237 and the editor reported one restore. This covers local recovery. Guest synchronization, repeated losses and mission victory remain unverified.

- Spark SHA-256 `dc920500a30938b13277f20b098ae1bfa9d2cf0158e61341cf92dc71367fff93`
- Compiled and loaded map SHA-256 `115c89db0a0ea7d9d2fc5d8e5b82f6d3faaf5a9c620446dd185b856ba810aeb4`
- Forerunner SHA-256 `0a02ded0b24859aca8a09a583d40746b8abbac98404f3205bbea16e038029bbb`

### Test AI combat

For an editable MCC campaign with AI spawners, choose **Level editor → Test AI combat** beside **Play**. This saves and compiles the map, launches a private local Forerunner campaign and uses Forerunner’s test controls to aim and fire at visible enemies. Move through the map to reach new fights. **Play** keeps manual controls.

Expand **AI test** beside **Stop playtest** to see each group’s first observed active actor and when that actor went down. After stopping, expand **Last AI test** to review the tested build. These are samples. A group may appear between samples or the game may unload before the last death is recorded. In a group with multiple actors, one death does not establish that the group is clear.

**Installed verification** · Latest/Build Latest.bat installed Windows 2fd12463 with SHA-256 cf14046de9c50506311ad37ef63a974a515bef98074f648d3fae3b50ebb17934. The installed desktop test used the B40 kit alternative and the staged combat workflow below, adding a one-second Wait before Finish mission to keep the last death observable. Undo/Redo of the sequence, saving the revision, reopening, native MCC compilation and single-client Forerunner combat passed. Compiled event gs_evt_57ddf4822e5d, map ec229d327be503fd8a39ae5c14b086fc4858fc5980917856a2416bf1fe550be9, matching running map hash, engine 0a02ded0b24859aca8a09a583d40746b8abbac98404f3205bbea16e038029bbb. SPARK_COMBAT_TRACE read active controllers and native death flags for the same unit handles.

| Encounter | First active tick | Death tick |
| --- | ---: | ---: |
| gs_patrol_1 | 36 | 57 |
| gs_patrol_2 | 36 | 75 |
| gs_patrol_3 | 165 | 174 |
| gs_patrol_4 | 252 | 264 |

The editor showed 4/4 groups. The game advanced through both scripted checkpoint waits. Restoring a checkpoint, final victory and multiplayer agreement were not verified. Stop and cleanup passed, original inputs unchanged. Observed peak desktop VRAM delta 362 MiB.

### Combine enemy groups and reinforcements

In **Level editor → Objects & gameplay**, place AI spawners. Use **Add enemy type to squad** for more groups at the same location. Turn off **Random amount** and **Respawn** for the groups you want to sequence.

1. Open **Inspector → Properties → Logic / Events → Build a combat objective**. Choose mission start or entry into an existing trigger area.
2. Pick the first group and write its objective. **Add group to this fight** puts another group in the same fight. The sequence waits for every selected group to clear.
3. Choose a **Second group** for a later fight. **Add reinforcement stage** adds further fights. Each fight after the first waits for a safe checkpoint. Choose **Finish mission** or **Save a checkpoint and continue**, then **Add combat sequence**. Review or edit the generated steps before pressing **Play**.

The editor and native validator support 16 steps per sequence. An untimed single-group fight costs four steps. Each additional group in a fight costs two. Groups in this sequence no longer appear automatically at map start. Undo restores the previous start settings.

Installed Windows Latest 9aa43d91 (SHA-256 6d2bea58c67686cf43f6bf381938bc0337c4e41e2d2ae92dd39f385ebe674b38) passed the Build Latest updater and the SPARK_STAGED_COMBAT desktop check. A blank MCC room used the B40 kit alternative below and four Grunt groups. Two groups opened together in the authored sequence, followed by two individual reinforcement stages. Undo, Redo, Save, reopen and readback preserved 14 actions, two checkpoints and four inactive starts. The H1A map d5eb4d0b752b294ba6646302ae54760a600347bad7b2a2d0515d4dce4953fa00 contained gs_patrol_1 through gs_patrol_4 and gs_evt_4bffd29cb1d1. Forerunner f1585229198bc0ff12d885da162c029c0eb965ca7be30c7d2a4d9cff30fd0350 loaded the matching 1,448-tag map and reached co-op tick 30. Stop, source preservation and QA cleanup passed. In-game kills, reinforcement arrival, checkpoint reload and mission completion were not observed.

### Drag an AI actor onto a map

1. Open an editable map in **Level editor → Objects & gameplay**. Open **Asset Library → AI & dialogue** and search for the enemy, such as `grunt minor plasma pistol`.
2. Drag the actor variant onto a floor. Choose **Switch to Campaign and place** if the map uses multiplayer rules. If Spark cannot recover the original sounds, **Place kit version** uses the actor at the same path in your selected editing kit. Equipment and sounds can differ. Cancel to leave the map unchanged.
3. Select the spawn point to edit **AI spawner settings** in Inspector. Save and press **Play**. Use **Stop playtest** to return.

Installed Windows Latest 5d9b93b0 (SHA-256 c1756809cbebbed0d001298ff09ad05ab8223cacf066727a803b2638948ae089), built with Latest/Build Latest.bat. SPARK_ACTOR_DROP installed desktop check started with a blank map and a BSP Workshop room. The unopened Forerunner mcc_maps copy of B40 (bf4dd5148f967253c229fbbf1613c6a3dbb7a41fbc9867d8f698084008cd7c44) had no adjacent bitmap bank. Spark matched the installed stock donor, then could not recover every celebration dialogue permutation. Explicit kit substitution, Inspector, Undo/Redo, Save, reload and reopen passed with characters/grunt/grunt minor plasma pistol and no false source import. Native MCC build 455905fcd37f7a343045d7a98a48dcc515120b3213cb8b110f74d59214d408dc contained the actor variant. Forerunner a0cb087ec6c8844328aeaba047fcd8746c555a865f08824b4b32538391e0279f loaded the same hash, 1,447 tags, co-op tick 30. Stop and temporary workspace cleanup passed. This does not establish original dialogue recovery, visible actor behavior or multiplayer synchronization.

### Play changes during a private match

With the map running, return to **Level editor → Objects & gameplay** and make your edit. Choose **Play changes** beside **Stop playtest**. Spark saves, builds and checks a private copy while the old match runs. If those checks fail, correct the reported problem and try again. A successful check closes the old match and starts the new one from the beginning. Wait for **Playing** and the eight-character build hash before checking your change. Use **Stop playtest** to finish.

This control appears after Spark confirms a local desktop match it owns for this map. A restart resets the round. A launch failure after closing the game requires starting Play again. VR, remote servers and menu-driven solo launches use separate controls.

**Windows Latest dba0c707** · In a fresh one-room MCC campaign the installed test chose **Play**, then **Inspector → Properties → Logic / Events → Add trigger volume**, set **Position X** to 2 and chose **Play changes**. Both revisions reached Forerunner player ticks and matched their own compiled IDs and hashes. The saved project contained X = 2. The second H1A cache contained one volume, `gs_tv_3e869cc7e309`, with corner (0.5, −1.5, 0) and dimensions (3, 3, 3). The replacement used a different process and the same runtime binaries. Stop passed, original inputs were unchanged and temporary output was disposed. Peak desktop VRAM change was 439 MiB. This run covers a successful local campaign revision. Failed builds, multiplayer peers and CE restart were outside this test.

| Artifact | SHA-256 |
| --- | --- |
| Installed Spark | 136770ee85e2d43317fa0e92a0dd4f12892f3917f36a076c78896fa15e4a0672 |
| Temporary NSIS installer | a8f86d7b7a9658e7655de3ac903cfc41510f6e885a6b58c2ca2ce6b6404e0972 |
| Forerunner | 9c53c3a3b3855716f5f3aae8363b1ce44290033b7a062e17c9f994abd14fcda4 |
| Initial campaign | 9b04780360a64b29744ec68b8cb88e57227bbd898637e6d64f0e6b7e44af72a3 |
| Revised campaign | 500c8977c665a1839c8e9309cc2dad173ef8dc94cc7718f68e06e507901df909 |

### Play a new MCC map in Forerunner

With a reviewed Windows x64 Forerunner connection and MCC Halo 1 editing kit configured, open **Level editor → BSP Workshop → Start with one room**. In **Halo material paths & player starts**, choose a shader and sky from the kit. Switch to **Objects & gameplay**. For a mission, open **Inspector → Properties → Game mode → Campaign** and enable **Use native starting loadout**.

Click **Play** on the build strip. Spark saves the current project, builds the map, stages a private copy and starts Forerunner. The status changes to Playing after Spark sees the map load, a player tick and a matching file hash. Edit and choose **Play changes** to restart with the new revision, or **Stop playtest** to finish. This tests one map. Use campaign installation for chapter transitions. Native Extraction settlement needs its dedicated launch workflow.

**Installed Windows baf16425** · SPARK_MCC_PLAY exercised Play and Stop from two editable blank projects. Setup automation configured the kit and reviewed a private copy of Forerunner. Both H1A builds reached tick 30 with player 0 alive and matched their compiled build IDs and SHA-256. Slayer loaded 2,248 tags and local campaign co-op loaded 1,181. Each session stopped through Spark. Peak sampled desktop VRAM change was 417 MiB. Inputs unchanged and temporary output disposed. This run did not exercise separate network peers, first-time setup, VR, or all gametypes.

| Artifact | SHA-256 |
|---|---|
| Spark Latest | `72a47127e2038fda7125315fde614b03eccb15100114d46eb97ea9e8e85accce` |
| Forerunner | `c7f0d0b208abcf83a7b652cc4404641dc25be2e7f88dc75433a13bf2bcf7daf2` |
| play_room | `00bf221dd5fe8aa4681dfb945cb76eed792ee1eb0c7fd78a7558ed59dd910af3` |
| play_mission | `3ad1279164c98e61fe45d4927ad92c4e2e4fcc2c3fc398e57988fcd54ae3b82d` |

### Link and share campaign builds

1. Build the destination mission first. In **Level editor → BSP Workshop → Halo material paths & player starts**, choose a shader and sky. Switch to **Objects & gameplay → Inspector → Properties**, choose **Campaign** and enable the native starting loadout. Save and choose **Build map**.
2. In the earlier mission open **Inspector → Properties → Logic / Events → Add sequence**. Choose when it fires and end the path with **Finish mission → Browse Spark maps**. Choose the destination by its compiled name. Leave it blank to follow the campaign order. Save and build.
3. Open **Online → Browse games → Shared map → Campaign builds**. Check **Start with**, choose **Include linked maps** and select any other chapters you need. For duplicate names, select the intended hash. For MCC, choose **Install as one ordered campaign**, name it and check the order. Use **Create campaign ZIP** to share or **Install ordered campaign** to play.

Campaign builds includes current compiled campaign projects and imported originals. Spark follows explicit Finish mission links in enabled visual rules on built projects, including both outcomes and nested links. Select chapters reached through handwritten scripts, imported maps or order alone yourself. Rebuild after edits and reopen Campaign builds to refresh the selection.

**Installed Windows 45474419** · SPARK_LINKED_CHAPTERS created two blank MCC missions with room geometry, materials and loadouts. Save, reopen, H1A compilation, destination selection, linked chapter inclusion, ZIP creation and installation passed. Both installed hashes matched. One isolated local co-op game on D3D11 loaded first_watch, advanced to second_watch and continued beyond tick 420. The named destination was also next in order. Skipping an intervening chapter and separate-client synchronization remain unverified here. The guard disposed of temporary output and confirmed original inputs unchanged.

| Artifact | SHA-256 |
|---|---|
| Spark Latest | `9c7267ea9b94600da8ace96dc99fcf18ffb60c6555add42313058a1dc5ccb7db` |
| Forerunner | `4667c6c12d3703e9cc73555552629f71da908cc2b5578737826d0ab5621ea53b` |
| first_watch | `4be5cccfc2fe52cfdbe56a432a507f580608fe269b59b176548540acd60040a7` |
| second_watch | `e603a568d7525258b336ced34be7d708d65f494d777e8cf0fc2958cbc6a6b771` |
| Night shift ZIP | `a83279e7bd9b89a19404aa0e4e8fba220f93f8f8cb6e2c1cd6ef0dc23d089c10` |

### Branch a gameplay sequence

1. Open **Level editor → Objects & gameplay → Inspector → Properties → Logic / Events → Add sequence**. Define a counter with **Set variable** or **Change variable** in an enabled sequence.
2. Add a second sequence and choose its event. Enable **Check a variable**, choose the counter, comparison and value. Spark checks once when the event fires. The **If true** steps run only when that check passes.
3. Choose **Add otherwise step** for the other outcome. To divide an existing list, set **If false → Start at step**. The steps before that point run on true, the rest on false. **Skip these steps** leaves only a true path. Disabling the check joins the steps. Both paths share eight steps.
4. Save, reopen and choose **Build map**. For a repeating check, use a timer and clear **Once**. A variable event instead waits for the event condition to become false before it can fire again.

**Installed Windows a4b3cd8a** · SPARK_TERRAIN_BRANCH used an editable terrain fixture. In the Inspector a timer added 2 to Stage each second. A second repeating timer tested Stage less than 6, setting Gate to 11 if true or 22 otherwise. Undo and Redo restored the split. Save, reopen, H1A build and **Create mod ZIP** passed. In a private D3D11 local Slayer match the console sampled Gate at 0, then 11, then 22 between the Stage 4 and Stage 6 observations. It stayed 22 through Stage 26. Reads were sequential, without assigning values. This proves both outcomes for the local counter example. Cooperative replication and branching campaign transitions remain separate. Original inputs unchanged. Temporary output disposed.

SHA-256 Spark `d69edce29054e53595d67aeadce6069092fc35cb72896de6c1441b0c44d072fc`, map `1aaf307851f2b01cb9a55430a9b7850c091b3b1d34f5d5f76edd3e55ba76ac7d`, mode `bb0f1c971c8872d8781274becb67b9ce818151142a75e71e29e5432b7c38eb6a`, ZIP `17a0cb5f82fea354a1e0e1421e7e92e83ff9608377051c02f10b9d8c814c0dac`, Forerunner `9eb69d3201ddf053aba79ebd82382ca8623fa4724fa96f6b51b6d246b3fbe3c1`.

### Compare variables in visual sequences

**Level editor → Objects & gameplay → Inspector → Properties → Logic / Events → Add sequence**. Choose **Set variable** or **Change variable** in an enabled sequence to define a counter. In another sequence, choose **Variable reaches a value** or add **Wait for variable** as a step. Select the variable, comparison and value. A repeating event waits for its comparison to become false before firing again. Older sequences use **At least**. Variables start at zero, so a condition such as “less than 3” can be true immediately.

**Installed Windows 3dff51e6** · A timer added 2 to Stage each second. The second sequence used **Equal to** 4, then **Wait for variable → Stage → Greater than** 6 and **Set variable → Gate → 11**. The installed UI exercised Undo and Redo on the comparison, Save and reopen, H1A **Build map** and **Create mod ZIP**. Local D3D11 Forerunner Slayer ran the exported map. Alternating console reads showed Gate 0 through a Stage 6 sample, then 11 before the next Stage 8 reading and through Stage 24. Reads before map load were unavailable and excluded. No console writes to variables. These are sequential observations, not same-tick telemetry. All six comparisons passed generation and serialization checks. This runtime check exercised two of them in single-player local Slayer.

SHA-256 Spark `2f5ca90c23a974b59bc39b0d7b355987a76ef8cc1022960b6c7cd975aaeec6ff`, map `8841e531e1b2aad9fb5830f5b45cdd4c7791c3d394dcd16f81a4639ce714d582`, mode `7bbf87895ab1493eb873ea25fc4ef7177b380ade9a8069023501c8c62d02b7d2`, ZIP `823e632fbc0a2fb022f5ee168e01c71b388ef5ebb4f0b74bff90eb7ed7faa4b0`, Forerunner `d75a4274ec22f74bc2967f35ce7935e63c806983070325b91b9acd04e30f130b`. Temporary output disposed.

### Place the same imported weapon twice

In an editable MCC level, open **Level Editor → Objects & gameplay → Asset Library → All sources → Weapons**. Search for **pistol**. Drag the Custom Edition Blood Gulch result from **Other matches** onto the floor. Adjust **Inspector → Properties → Position** and save. Drag its loaded preview to a second spot. Each pickup can move independently. Save, reopen, then choose **Build map → Create mod ZIP**.

**Windows Latest 81ccc3f5** · The installed test withheld one imported bitmap in the disposable project before the second drop. The second placement restored it and reused all 252 files. Undo, Redo and reopening preserved the placements. H1A compiled one imported weapon definition and two pickups at (1, −1, 0.15) and (3, 1, 0.15). Both local D3D11 Slayer peers saw loose items 6 and 7 at tick 31 and holder 3 for item 6 at tick 91 after the joining client picked it up. The earlier solo test established ground placement only. Firing, other asset classes and remote machines remain outside this result. Original inputs were unchanged, peak desktop VRAM delta was 388 MiB and the guard disposed of the test files.

| Input or output | SHA-256 |
| --- | --- |
| CE Blood Gulch | 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c |
| MCC map | 93e637459a80913d45af185f1d90ffc29c1cea845e1ea0227bea32dada3807ac |
| Mode | 821116d406c41175c290f5b98613d6a6c44e5e1ab9ae174b9e0264f09222fc17 |
| Mod ZIP | 78779063629f96444d97dc42b1faccd2d68470fc69b22a6573c5571d6ce4d920 |
| Forerunner | e8238de523f450c0494fec081c6bffa624ac51fdc45e98ac0a6890beb051455b |

### Repair an imported asset

Open **Level editor → Asset Library → Repair import**. Choose the imported asset and select **Restore missing files**. Keep the original source map and its resources available. Spark checks the saved import record, reuses a verified extraction when available, and otherwise extracts from the same source revision. It restores only missing files after the complete reconstructed set matches the saved hashes. Added or modified files stop the repair. Keep intentional changes separately before retrying. Repair preserves existing placements. Dropping the same asset again uses the same checks and also requests another placement.

**Windows Latest 81ccc3f5** · A disposable MCC arena used a Custom Edition Blood Gulch pistol prepared through the native import command. After Save and reopen, the test withheld the extracted folder, imported weapon and bitmap. The installed repair control preserved a replacement weapon and left the bitmap missing. After the test moved that replacement aside, repair restored both missing files, verified 252 files and retained the original import identity. **Build map → Create mod ZIP** produced a cache containing the restored weapon. The first runtime check stopped at a changed executable hash. A fresh export passed local Slayer in Forerunner D3D11 at 640 × 480 and 30 FPS. The player reached X 11.44 with full health and shields. Desktop VRAM change peaked at 318 MiB. Original inputs were unchanged and temporary data disposed. This verifies the repair control, compiled weapon and playable map. Repeat drag, pickup, firing and peer replication were outside the check.

| File | SHA-256 |
| --- | --- |
| Spark Latest | `204770231e088fb6b29820d9a44ec07aa870f24f13fb3eb18dd072d265543b60` |
| CE Blood Gulch | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| MCC map | `6675223db30eb6e187a03861525faeba6cd300e99930243f47b5482d583e2fdd` |
| Mode | `fe2cd598295d1b9e030fdd7daf419d5a109c26f6ef388d688a782f822307eb20` |
| ZIP | `a1fac1d34c3f1c2f85dc269e0170c6087dfbdfb18f1a72d79969a8d8055f2bb7` |
| Forerunner | `336f1f604f2ecb747e55153dbc53bf182fef368b7751d6f281deb339420fd2f7` |

### Recover missing imported files during a build

In **Level editor → Build map**, Spark checks imported assets before compiling. With the original extraction and import record intact, Spark uses Invader to reconstruct missing files and checks the full set against the original hashes. No second drop is needed. An added or edited file stops automatic repair for that import. Preserve any intentional edits separately before restoring the matching originals. For missing extractions use **Asset Library → Repair import**. A changed import record requires the matching backup.

**Installed Windows b413cba6** · SPARK_TERRAIN_RECOVER prepared an empty arena fixture and a CE Blood Gulch pistol via Spark’s native import and placement data. The installed editor extended the terrain, exercised Undo and Redo, saved and reopened. With the imported weapon and one bitmap withheld from the disposable library, **Build map** restored both, checked all 252 files and compiled the H1A map. **Create mod ZIP** exported the pair. Forerunner D3D11 local Slayer reported the imported weapon `gs_assets_3c07458b875841d48c465caff99e03ea/weapons/pistol/pistol` at (1.00, 0.04, 0.01) at ticks 30–120. The player walked to X 11.44 on the slope with full health and shields. The focused native test also refused to overwrite a changed weapon. No donor changes. Temporary output disposed. This check used scripted donor setup. Dragging, firing, pickup and multiplayer replication were outside this run. CE source and connected-region builds share recovery but were not exercised here.

| File | SHA-256 |
| --- | --- |
| Spark Latest | `b264dc3bfb7b712231e5449a92a318055ed1777afb160a25b360fa5606bd0347` |
| CE donor | `81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c` |
| MCC map | `d32735615eaf11c327d6b87bbf7a08b913eb50898b71e5870e73bde3cb6325d9` |
| Mode | `94bd882bfef5035b39eefa75241a3695448e87b39eaaca48f8ae23bc46869ef4` |
| ZIP | `d5096d56d44bc11fc63fe694dd46d4f6ca3411c49731d841b962b3eb0dbf4cff` |
| Forerunner | `3d692f52942f185229786ffd1c5bbc5cac3f23ebc2ef953221bb69db6957d833` |

### Vehicle game modes on connected terrain

In **Level editor → Objects & gameplay → Asset Library → Editing kit tags**, search for `vehicles/warthog/mp_warthog.vehicle` and drag it onto the terrain. Select the vehicle and open **Inspector → Properties → Vehicle game modes**. Use **Default** for standard games and **Allowed** for variants that enable that placement. Clear both to exclude a mode. **Reset to all modes** restores the original four-mode defaults. Each vehicle has independent settings.

Installed Spark f4a21a6b (SHA-256 `4b5dc4ed078b37581b0a1e325d3f286796ca6fd0554d9f038d3a7101320786fd`) with SPARK_TERRAIN_DRIVE used an empty arena fixture with a prepared west tile. Extend its east edge by one tile with a rise of 1, place the Warthog at (−2, 0, 0.5), leave Slayer checked, keep only Allowed for Capture the Flag and clear King and Oddball. Undo, Redo, Save, reopen, **Build map** and **Create mod ZIP** passed. H1A cache readback returned 0x0301. Local Forerunner D3D11 Slayer at 640×480 loaded the exported pair. Native automatic driver seating at the west end and forward input crossed X 8 from X 3.569 to 9.643 between ticks 180 and 210. The vehicle settled on the slope at X 18.808, Z 1.030 with full health and shields. Manual boarding, other mode gameplay and wider vehicle clearance remain unverified here.

SHA-256 map `440ef3407d3dc64261bc5dd39e40a2439e22ee0fd5bc05f0ed880e84c98a0be1`, mode `cc740d2c6fcd9bb7a9e0eebf1ba9276cf43d132761709cc1530d99d5b376a95e`, ZIP `5717f0da2e57c5d67d3725d319e591deba4e37cede8107ac4de56bb51fe2a100`, Forerunner `e33681b49149d03dd95687cf06d8e6288488c17b2d9a7691a7e6649ddf7e9aab`. Original inputs unchanged. Temporary outputs disposed.

### Let opposing players ride together

Open **Creator Studio → Halo server**, choose **Halo Custom Edition**, open your game type and choose **Match options → Vehicles → Enemy vehicle entry**. **On** allows players to take an empty seat beside an opponent. It does not eject anyone. **Off** explicitly prohibits it. **Use base rule** removes the override for older hosts. Save, choose the game type in **Level editor** and choose **Play**. With two local players, use **Play changes** to try another setting. This rule applies at match start.

**Installed check.** Windows e3dd6570, Forerunner e7b4d4a913, installed ce-pair 3/3. Saved and reopened Private50 Oddball on Blood Gulch. Host and guest both reported Enemy vehicle entry enabled at tick 30 with goal 50, then disabled at tick 30 with goal 60 after Play changes. Both retained the shotgun and pistol. Only the host had the rule file. This verifies two local clients and synchronized rule changes. Actual boarding, remote peers and co-op are separate.

### Bring a QuickForge cave into BSP Workshop

Select the cave in **World Outliner → Properties → Review cave conversion in BSP Workshop**. Place the entire shell inside one room. Resolve rim errors and show and unlock the brushes. Use **Use current QuickForge geometry** to validate and convert the level in one undoable edit. Reduce rim sides or stair steps if the layout exceeds 64 volumes. A terrain tile cannot be converted with this operation. **Back to QuickForge** leaves the review without applying it.

**Build a walkable entrance.** For the tested layout, start with **Map library → Create a map → Halo Custom Edition → Empty Arena → Create editable map**. Use a 40 × 24 × 8 room centered at (0, 0, 4). In **Inspector → Palette**, add two **Hollow cave tunnel shell** pieces. Give each 12 sides, size 12 × 6 × 1.6 and a −90° turn around Z. Put their centers at (−3, 0, 0.82) and (3.1, 0, 0.82). Select either section and choose **Inspector → Properties → Align tunnel ends**. Check **Build details** for one joined pair and two open ends. Older builds call the action **Snap verified source seam** under **Build details**.

Choose **Add entrance steps** on the selected tunnel. The steps at both ends are ordinary floor pieces. Select a piece to change its dimensions or material, or undo once to remove the group. Automatic placement needs a horizontal tunnel facing along X or Y in one flat room. If an entrance is occupied, clear it first.

For the manual equivalent on this shape, add two **Floor slab** pieces at each entrance. The outer slab at X ±7.5 is 1 × 8 × 0.1, centered at Z 0.05. The inner slab at X ±6.5 is 1 × 8 × 0.2, centered at Z 0.1. Center them all at Y 0. A single lower slab left a lip that stopped the player. Place starts on the room floor outside the cave. Review and convert as above, then **Save → Map library → reopen the map → Play**.

**Installed CE crossing** · Installed Spark e3dd6570, Forerunner 9e700dabca. Two 12-sided cave sections, one room, four manually placed entrance steps. Repaired a 0.100-unit gap, undid and redid the snap, converted 29 volumes, saved, reopened, compiled and played CE609 6c0da8590496fe7ed1f3a3da4457d99543b8d90e81ef0911b112cc39194128f5. Runtime SHA-256 67374dcec510be8614daf32fcfa249f5b102e5bbdf705364779c3045dc26d72d. Loaded cache matched. 240 collision triangles, 76 floor and roof samples, 36 seam-face checks, 12 clear rays and four rim probes passed. One player crossed both mouths twice with full health and shield in all 23 samples. Guarded ce-cave 5/5, cleanup passed. After the editor stopped its private session, a second local session ran the same cache for the walk. Body `e26f0000` moved from X −10 at tick 30 to +10.618 at 330 and back to −10.985 at 690. This proves one infantry lane in the stepped layout. Collision samples alone missed the original obstruction. Opposing ramps did not complete conversion in a separate trial. Vehicle clearance, human visual review and multi-region visibility are separate checks.

**Installed Inspector check** · Installed Windows 7dd6b5f5 and Forerunner 8e61db5661. Align tunnel ends fixed a 0.100-unit gap. Add entrance steps generated both approaches as one edit. Undo, Redo, Save and reopen passed. Native CE609 476c46428beef22992335392d9891472f70cfad38651628e947feb147b568ac9 matched the loaded map. Collision readback checked 76 floor and roof positions, 36 seam samples, 12 open rays and both rims. The separate walk of the same cache passed four ordered mouth crossings with full health and shields at 23 samples. The automatic layout used four flat pieces. Opposing ramps remain unverified.

### Follow a weapon to its model

Open **Tag editor → Map source**. Choose the map, filter to weapons and search for `assault rifle`. Select the weapon and open **Dependencies → Referenced tags → Model**. The browser clears incompatible filters and selects the model. Check the class and ID beside the name. A weapon and its model can share a path. Choosing the previous map restores its selection.

Installed 7dd6b5f5 selected Blood Gulch 81764a45 and the played CE609 476c4642 by map, class and scenario path. Followed the assault rifle Model reference from weap to mod2 ID E26B00F7, cleared incompatible filters and restored the original map and scenario. The dependency has the same path as the weapon, so both path and native ID were checked. The test opened the compiled map for readback before using the visible selectors. Both inputs were already in the isolated library.

### Paint a terrain surface

Open **Level editor → QuickForge → World Outliner**, choose a terrain tile and open **Inspector → Properties**.

* In **Materials & world settings**, choose **Add material** if needed. Give it a name and enter an existing shader tag path from the build target. Choose shader names that are unique in the tag folder.
* In **Terrain sculpt**, choose a **Paint material**. Set **Radius** to zero for one cell. Set **Viewport brush → Paint material** and click the ground. Press **Esc** to return to selection. For exact placement enter grid X and Y and choose **Paint terrain**.
* Use **Restore tile material** to erase overrides. **Refine terrain** preserves painted coverage. **Duplicate** copies the pattern. **Extend terrain** continues the shape with the base material.
* Save, reopen the map and choose **Play**. Surface paint is part of the native geometry. It leaves the sides, underside and heights unchanged.

**Installed surface check (e3dd6570).** The editor saved the name `Ridge grass` and its shader path, painted both sides of the join, undid and redid the stroke, refined both grids from 8 to 16 and reopened the saved map. The WebView drew four ranges of 216, 3144, 72 and 3288 vertices. The compiled map contained 20.25 square units of grass on the west tile, 9 on the east and 306.75 of metal in plan view. The collision mesh contained 2,252 triangles. Installed ce-terrain 5/5, 260.88 s. CE609 SHA-256 bbc4cc2f71202c2bb79d8f5300afd91bcf6d7939d7cb99acdfb0de299e10a6f6 matched the loaded map. Forerunner e7b4d4a913 D3D11 SHA-256 6f67f9624ad766ddab1fd04a1679a3144609ab630efe25cc971cc0ca8fc75e4d. Nine collision probes and a two-way infantry crossing passed. The QA workspace was cleaned. The automated player crossed from X −5 to 5.611 and returned to −3.016 with full shields and health at the three checkpoints. The cave conversion was undone before this build.

**Earlier unpainted crossing.** Installed Windows `216ef97d` passed five checks on `terrain_ridge_crossing`. West was 12 × 12 and east was 12 × 16, turned −90°. After blending an asymmetric edge and raising the middle, both grids went from 8 × 8 to 16 × 16 without moving the original samples. Undo, Redo, Save and reopen passed. The CE609 cache `dcf9a64ae8b79331ab5dbe7134733f28df82ed2bd86bad9a729ab4454ca9d0b7` matched the hash loaded in Forerunner. Nine probes of 2,252 compiled collision triangles included both slopes and a crest at 0.75. One live player walked from X −5 to 5.741 and back to −4.545. The nearest samples on the crossings reached Z 0.670 and 0.689 with full health and shields. This tested a single local Slayer player in a single BSP.

### Move a fitted doorway portal

In the next build, select the passage in **Level editor → BSP Workshop**. Choose **Edit fitted portals**, then **Move** beside the portal. Slide **Position along passage** to preview the cut. The percentage starts at the end face you chose when fitting it. **Apply portal position** keeps the same portal and material. **Cancel portal** leaves the map alone.

To place the first one, select an end face, choose **Fit passage portal**, then **Place fitted portal**. A fixed portal stays in place when you move a room. Select a matching passage and use **Attach** under **Doorway portal** to make it follow the passage. If another editor moved the same portal while you were adjusting it, cancel and reopen it to see their position. Build a map copy to check the result in Halo.

### Raise a corner of a Workshop room

In the next build, select an editable room in **Level editor → BSP Workshop**. Choose **Vertex**, then drag a corner or pick its world position in **Corner**. To raise it one unit, set the grid to 0.5, enter 1 for **Z** under **Move selected vertices by** and click **Move corner**. The **Position** fields move the whole volume.

Leave **World-sized texture tiling** on to keep the size of the pattern consistent as the room grows. Turn it off to attach the texture to the volume as it moves or scales.

A bent wall splits into flat faces that inherit its material and texture settings. Use **Face** to paint one of them. If a fitted portal depends on the wall you are bending, move the entire face instead or detach the portal and check its placement again. **Ctrl+Z** reverses the edit. Save and rebuild a copy before testing collision. This works on Workshop source volumes. Selecting a triangle in an imported map does not turn it into an editable room.

### Extend and sculpt a playable hill

In **Level editor → Objects & gameplay → World Outliner**, select an unlocked terrain tile. In **Inspector → Properties → Terrain sculpt**, choose **Extend from edge** and set **Height change** in world units. Choose **Extend terrain**. A positive change climbs and a negative change descends. Use zero to continue the current edge or match the landing across a one-tile gap. Matching adjacent tiles need the same dimensions, resolution and base elevation. The new tile inherits the material and can be edited independently. Enlarge the enclosing room first if the extension would reach its wall.

Select the new tile and set **Grid X**, **Grid Y**, **Radius** and **Sculpt strength**. Use **raise**, **lower**, **flatten** or **smooth**. Save, reopen and choose **Build map**. In the build summary use **Create mod ZIP** for the map and multiplayer mode.

**NEW-009 · Windows Latest aa113e89884d9c0fa8db88b6b80c6138577ad781.** Build Latest.bat installed SHA-256 `434276b6586716cb668158915042014f77c71c1b186c4c98bcdb194bc483eebc`. The packaged desktop check started with one 8×8 tile in a sealed multiplayer arena. Extend east +1, Undo, Redo and Save produced the second tile. At grid (2,2), radius 2, the four edits above used strengths 0.55, 0.12, 0.45 and 0.8. Center/west heights changed from (0.5,0.25) through (1.05,0.6625), (0.93,0.5725), (0.93,0.6932) to (0.8844,0.6088). Save and reopen preserved the full grid. H1A compilation and ZIP export passed.

The guarded private Forerunner copy checked the exact pair, loaded mcc_maps\\terrain_boundary_qa (cache 13) in D3D11 local Slayer at 640×480, 30 FPS cap. Six seconds of forward input crossed X=4. Tick 90 (3.549,1.5,0), 120 (5.727,1.501,0.477), 150 (7.948,1.501,0.817), 210 (11.394,1.5,0.996). The changed hill lifted the player above the original linear grade. All nine samples had full health and shields. Peak observed desktop VRAM delta 293 MiB. Original inputs unchanged, disposable output removed. Separate launch after export. This covers local infantry on the authored hill. Vehicle, AI, peer traversal and retail MCC remain separate.

| Artifact | SHA-256 |
| --- | --- |
| Forerunner | `df2e901a04199d783adb661677d8dee39ec999b75759d10a27d525a5d30ce7a1` |
| Map | `495df082af451632ad379b8458a9e463195db98bc0f07d99062f0f87e2e2a456` |
| Mode | `22df0e261c01a93a7c837e790d091c25b63dff16737a7591201097817e84448f` |
| ZIP | `1e2b237183bf9f602982a5bb03ccc8f9610dbb98b99c12f2ab81ce923869cab3` |

### Align player starts after sculpting

In **Level editor → Objects & gameplay → World Outliner**, select a terrain tile. In **Inspector → Properties**, choose **Align starts to terrain** to update eligible unlocked player starts across the map. The number on the button shows how many will move. Undo restores all their previous heights in one step. To adjust just one, select the player start instead and choose **Align to terrain**.

These buttons appear when Spark finds a height adjustment. Spark checks the ground under the player, using the same triangle diagonals as the terrain mesh. It skips locked starts, overlapping ground at different heights, steep drops underfoot, overhead obstructions and tiles tilted off horizontal. For a skipped start, check the lock and move the marker onto open ground. Review the build checks before playing.

**Installed Windows evidence · d708d7f01ced9fe4df172cdc7e71e86bee11defc.** Build Latest.bat installed SHA-256 `b4f488cd6c948fda8c8c3c1aef24f9bab811a03acc8e544834a3df5c2e6e5415`. A seeded MCC multiplayer slope had two buried starts, one floating start and one locked start. The Inspector batch action, Undo, Redo, Save, reopen and H1A compilation passed. Native player heights were 0.975, 2.225, 0.975 and 2.25, with the last start unchanged. Temporary map SHA-256 `6110b46162e84e1a81d2b43781763f3569e2df00aa39524e709df1407663e3aa`. Original inputs unchanged. Single-start UI and gameplay remain unverified.

### Compile a stitched terrain region

In **Level editor → World Outliner**, select one terrain tile. In **Inspector**, choose **Stitch connected terrain**. Adjacent tiles need the same size, grid and base elevation. Use a shared edge to connect each tile. An isolated corner contact is insufficient. Keep the terrain inside the enclosing room, clear of its walls and floor. Save and choose **Build map**.

**Installed Windows evidence · de81ca1fbe48a09c62823dedbec09c2f6581d56a.** Build Latest.bat installed SHA-256 `49a6b13ada4d311780aef7896823b53b520d9f4f3b44d1c52d3a6c732e301fee`. A seeded MCC multiplayer arena with four terrain tiles and a sealed room passed stitching, Undo, Redo, Save, reopen and H1A compilation. Native readback matched source heights within 0.005 world units at 29 distinct points across both seams, including the 1.5-unit center. The geometry check counted two closed components, the terrain and enclosing shell. Temporary map SHA-256 `21fc3e68c8fe4c79ec2d22b00ad8b24a523139a56f8e46f48fa6e86a80999323`. Original inputs unchanged. This check covered sampled collision and render surfaces. Infantry, vehicle and AI traversal remain open.

### Reuse rooms across maps and stitch terrain

**Installed Windows evidence · e3e6c53832eaeda01cc9fd1bb5d2ad4e90f14152.** Latest → Build Latest.bat passed. GuiltySpark.exe SHA-256 `2b8b813e41138eff40f5fcbbe7b704ad470c02bacfcd8cf3c7076f38499ea768`.

In **Level editor → BSP Workshop**, choose **Two rooms + corridor + ramp**. Select Corridor, use **Fit passage portal → Place fitted portal**, then select Room A. In **Asset Library → Tunnel settings & saved volumes → Save a set of volumes**, name it, select all and clear Ramp. Save the set and project. In another map choose **Start with one room**, set **Rotate saved shapes** to 90° and drag the saved set into Top view. Undo and Redo cover the whole drop.

The installed run saved and reopened the second project with four volumes, one rotated portal and a destination-owned metal shader. It placed two AI groups and revised the first group. **Build map** produced an H1A campaign cache with the selected weapon and revised health of 90. Collision and visible floor heights both measured [0, 0, 0] along the passage. Temporary map SHA-256 `451fd06c7db0e1d9bdcd3728ebca27f2cf0f1cee7e25459bfdff3cda44851096`, share ZIP `8639b2bcce2488d77537234bf9d20e7dcf6b7eaca86a450b14d06fe7f30a83de`. Original inputs were unchanged.

Separately, **World Outliner → terrain tile → Inspector → Stitch connected terrain** joined four seeded tiles at 1.5 from 0, 1, 2 and 3. Undo restored all four values. Redo, Save, reopen and native mesh preview passed. Terrain gameplay, vehicle clearance, portal visibility and AI navigation remain unverified for these fixtures.

### Resize a passage with its portals

In **Level editor → BSP Workshop**, select the corridor. The fitted portal count appears under **Scale**. Change **Scale** to resize the openings and **Position** to move them. For the example passage running along X, set **Scale → Y** to 1.5 and **Position → Y** to 1. The four-unit passage becomes six units wide, offset one unit.

New fitted portals follow the selected volume. In **Doorway portal**, use **Detach** to keep a portal fixed. For older projects, select the passage and use **Attach to** when a fixed portal matches a full cross-section. Duplicating or deleting a volume includes its linked portals. A cut that would discard a fitted portal requires removing it first. When saving a set, select the portals to include with their volumes.

Installed Windows `992f90e0` (SHA-256 `8554ef24f13b742ce4f79eec41d3d40a4a194483c1d7f3dc4310350a2548e4e2`) passed the sloped join, Undo, Redo, resize, offset, Save, reopen and campaign build. Native readback of `44ed6e5007ac00bece2f91411d97507c723fa8f633e0fc79fbd7663c60cfecf7` found both portals spanning Y −2 to 4 at X 9.5 and 18.5, connecting clusters 2–0–1. Collision agreed with the visible floor within 0.000001 at X 9, 14 and 19. Peak desktop VRAM change was 305 MiB. Original inputs were unchanged. This MCC campaign still needs gameplay verification. A separate [Custom Edition test](BSP_WORKSHOP.md#offset-sloped-passage-in-forerunner) verified walking and driving through the offset passage in Forerunner.

### Join rooms with two visibility portals

In **Level editor → BSP Workshop**, select the facing wall of the first room. Under **Join source faces**, select the second room and opposite wall. For a doorway, enable **Fit passage to shared wall area** and enter width and height. Enable **Slope to the other floor** for different elevations. Leave **Fit visibility portals at both ends** checked and choose **Create connecting corridor**. Undo removes the corridor and both portals together. Clear the checkbox for an uninterrupted space or to fit portals manually.

Windows Latest `3aa5c773` (SHA-256 `a8a98c5b9532f4fa4123dcdefa37640144973e950567279e3133e88b3189bcf6`) passed the installed split, trim, sloped join, Undo, Redo, Save, reopen and H1A campaign build with two AI groups. Native BSP 0 in `d58ebc0c9777542dc924a9666560027d3c97f9e123b4f4dde9a5c29bca76f71c` contained two 4 × 3 portals. Cluster 0 connected to 2 at X 9.5 and 1 at X 18.5. Collision and visible floor heights agreed within 0.000001 at X 9, 14 and 19. Peak desktop VRAM change was 346 MiB. Original inputs were unchanged. In-game visibility, AI navigation and vehicle traversal of this slope remain open.

### Build a sloped passage and a two-stage fight

In **Level editor → BSP Workshop**, start with **Two rooms + corridor + ramp**. Remove the example ramp. Select Room B, choose **Clip**, draw a diagonal across an outside corner in Top view, choose **Both as separate volumes → Split volume** and delete the offcut. Remove the original corridor. Lower Room B by one unit using **Position → Z**. Select Room A’s facing wall, then **Join source faces → Room B** and its opposite wall. Turn on **Fit passage to shared wall area** and **Slope to the other floor**. Leave **Fit visibility portals at both ends** on and choose **Create connecting corridor**. For the earlier single-portal version, clear that option before joining, then select the new corridor’s end face and use **Fit passage portal → Place fitted portal**.

In **Objects & gameplay**, drag **AI spawner** from the Asset Library, switch to Campaign and add a second enemy type. Turn off Respawn and Random amount. In **Inspector → Properties → Logic / Events → Build a combat objective**, choose the groups in fight order, give each an objective and choose **Finish mission → Add combat sequence**. Save, reopen, then use **Build map → Create mod ZIP**.

**Packaged Windows evidence · ba9feabe5bbd7b7304604e563523e84375c5a5d5.** Build Latest passed with 5m51s release compilation. Executable SHA-256 `e19df05c7af8ad0bc0f39cc602651dc1656732f605745d848e27215a63d68abe`. A fresh MCC project used the steps above, including Undo and Redo on both the split and the eight-step combat sequence. The reopened sequence had two objective/spawn/wait groups with a safe checkpoint between and Finish mission last. The native map contained the revised 90-health actor and chosen weapon reference. The trimmed face and one portal persisted in project source. The 12-unit passage dropped one unit. At X = 9, 14 and 19, Y = 0.25, compiled collision heights were −0.083333, −0.500000 and −0.916667. Render heights agreed within 0.000001. Map SHA-256 `9b179b8f945d7afa6609ca919078db4f057240ef58c5e2a727ea0f0f3591e52f`. ZIP SHA-256 `20ce7e527814ed49fe6bcb0687bd2b9912569caab6b39727e08a4659078caaf1`. Original inputs unchanged. Disposable outputs removed. Peak desktop VRAM delta 356 MiB.

The check used prepared H1A source dependencies. Native portal visibility, lighting quality, AI navigation, in-game checkpoint recovery and infantry or vehicle traversal of this particular slope remain unverified.

### Play an ordered campaign in co-op

Use **Finish mission** with **Next map** blank and set the order in **Online → Browse games → Shared map**. Share one campaign ZIP as described below. Install it under the same campaign name on both machines before starting co-op on chapter one. Forerunner checks the next map on each client before continuing. No second invite was needed in the local test.

**Two local players verified** · Spark Windows Latest c4640b02 (SHA-256 `bf9740ef8756824a884bb13a75751012f223a8b0082dc7440af06267a7a45b68`, temporary NSIS `397c31f55f95aa193cb9203b95fa9ab856a673d848a1a6325223b2a55be539a5`) and Forerunner f06af41847 (`8610754fcf49f9575112ccfb6036750feb3666887c44baa68689792e60d07cd4`). Two blank projects with revised squads and timed encounters passed Save, reopen, H1A compilation, ordered ZIP export, fresh recipient import and installation into separate runtime folders. File selection and initial game launch were automated. Fresh profiles, downloads off, D3D11 loopback at 640×480 capped at 24 fps. Peak sampled desktop VRAM delta 378 MiB.

| Night shift chapter | Native map SHA-256 | Matched AI deaths | Both reached postgame |
|---|---|---:|---|
| spawner_review | `67ce1edc1dc225168e579b241f5e20e45acc069dff020128e910ca980076849f` | 5 | 19:27:48 |
| second_watch | `417afc3015f3cd0a19adbade364d1176893e3546250c528cc611a236dc7bc1a9` | 5 | 19:27:58 |

The rebuilt Windows Latest executables (`979c3337273ec1c08add3b8fa708a71a7ac313bdb14448d54987b48049f14bf0`) passed the same two-client workflow on fresh maps `656b9cf0508f0d7bfc8f62c6dd63f118b6b5154884eab85372a47a69cc574b61` and `142c0b1581f87f0e78d2315c58f431295ef046e7aeb5d703c68eb0744848fa25`. Five matched deaths each, both postgames at 19:43:36 and 19:43:47. Peak desktop VRAM delta 480 MiB. Original inputs unchanged.

Both loaded chapter two at 19:27:52. The test lobby replayed the final chapter after postgame. Automatic campaign exit, explicit destinations, manual menu launch and separate PCs remain unverified by this run.

### Share a campaign as one ZIP

Follow **Install an ordered MCC campaign** below through the chapter order controls. Choose **Create campaign ZIP → Open export folder**. Give the resulting ZIP to the recipient. It holds the compiled missions, their order, title and available map credits. Use separate chapter ZIPs if the total exceeds 1 GiB.

On the receiving PC open **Online → Browse games → Shared map → Open shared mod** and choose the ZIP. Check the campaign name and first chapter, then **Install ordered campaign**. If the library contains only this campaign, **Library campaigns** also restores the whole set. Install revisions under a fresh name to preserve the previous copy.

**Installed 1491c4a9**. Two blank projects with revised AI and timed encounters were saved, reopened and compiled with H1A. A sender assembled **Night shift** and exported one ZIP. A fresh recipient library imported the archive using an automated file path, reloaded and recovered the title, order, selected chapters and separate credits. Both isolated Forerunner folders matched the original maps. Native campaign metadata and refusal to overwrite an existing folder passed. All runs used the same PC. The game profile was reviewed against `0c49e6666fbcf1e31e85c6bef7e5c16128d102c3df21df50363148376cacc2ee`. This verifies delivery, with no new co-op progression claim.

| Order | Mission | SHA-256 |
|---|---|---|
| 1 | spawner_review | `e42fa8821f2385455c077c1083d443ab32636a840bd21bfacebe2a6c22416414` |
| 2 | second_watch | `61d232b61464a2867cc87049a206d27c2ed701cfb902622bead5dcd8e43692ad` |

### Recover a SparkLink draft

1. In **Level editor**, open the **SparkLink** drawer and expand **SparkLink · Shared source**. Select **Export local draft** to save a snapshot. **Open export folder** shows its location. Identical drafts reuse the same file.
2. If connected, select **Leave session**. Open the destination editable map for the same game and native source. Choose **Open draft…** and pick the exported file. Review the map name, counts and **Preview changes**. The preview lists up to 12 differences. The restore replaces the entire editable map.
3. Select **Restore locally**. **Ctrl+Z** reverses it, **Ctrl+Y** reapplies it and **Ctrl+S** saves it. If the map changes during review, reopen the draft. A restored draft stays local. It does not roll back the host.

The file carries editable source and references. Import any missing original maps in **Map library** using the hashes in the warning. A draft does not contain the project’s history, installed tools or all external dependencies. The file limit is 32 MiB.

**Installed Windows evidence · 3312a161041b8fa2ab8a20f9791e51123d702ded**. Build Latest passed, release compile 9m05s. Executable SHA-256 `06f773320c901d5276678a67f2842f6e51257120b04895b22df69bf182b05543`. Temporary NSIS SHA-256 `9d6ea769dda941cc38724cad9769b0aa0bb18d3d47e02ada3893ffcde1e85853`. Eleven native and 44 frontend tests passed. The installed editor exported a mixed squad, rejected malformed input and a stale comparison, restored the second group to two actors and passed Undo, Redo, Save, reload and native MCC compilation. The cache `b44dcddc8a41fa4c06f6f67240ba867aaff710a62f71cef5bcb99b7c8ef64f94` contained the expected 135-health actor and plasma pistol reference. Automated file selection, no gameplay claim.

Two Windows processes on one PC, with separate libraries and a real loopback session, synchronized two native editor revisions. Host edits used the session API. The guest exported revision one, was refused an active restore, left and restored revision one through the UI. Saved guest geometry and unchanged host revision two were read back. Peak desktop VRAM delta was 520 MiB. Separate computers and game replication remain outside this check.

### Install an ordered MCC campaign

1. In **Level editor → Objects & gameplay → Inspector → Properties → Logic / Events**, finish each chapter with **Finish mission**. Leave **Next map** blank to follow the campaign order. An explicit destination overrides that order.
2. Compile each mission as an MCC campaign map. In **Online → Browse games → Shared map**, select **Open shared mod** for the files or **Library campaigns** for imported copies.
3. Pick **Start with**, check the other missions under **Also install** and enable **Install as one ordered campaign**. Enter a name and use the arrows to move missions. Choose **Install ordered campaign**.
4. Use the same compiled maps, campaign name and order on every PC. Open **MCC Singleplayer** in Forerunner and select the first mission. For a revision, install under a new campaign name.

This publishes a new local folder with the original maps, ModInfo.json, CampaignInfo.json and one mission file per chapter. Names use up to 22 letters, numbers, spaces, underscores or dashes. Spark supports 2–64 chapters in this format. Existing folders are never replaced. This is local Forerunner installation only.

**Windows build b77be2d8b9986fa5d22cd900c00bc499e17d4eb7** · Latest/Build Latest.bat passed with 10m33s release compilation. Installed SHA-256 `439d526c22d5fc9fe9d06ebb69b4133556cea3b313662e23e91641d120afe168`. Temporary NSIS SHA-256 `f39a34be6aa1fa6719aed37ca90ac6e19e8b1f1fac2e5b35b575f91db52cfdf5`. Type checking, 71 frontend and 13 native content tests passed, including native rejection of duplicate chapters, an altered second input and an occupied destination.

**Installed workflow** · Two campaigns built from blank projects with timed encounters and plain Finish mission actions. Native compilation, ZIP import (automated file paths), Library campaigns, both reorder directions, metadata readback and duplicate-folder refusal passed. Both isolated runtime folders contained identical copies of night_shift/spawner_review.map (`8dc10d5d73b40cffa4f441e074f9e494c88ab2446f6b20b62c5053e01b719d73`) and night_shift/second_watch.map (`839317a411d8f433f9695c25315cda6afb8520976704ac136cdbcf0186834ea1`).

**Historical co-op limitation · resolved for two local peers in f06af41847** · Forerunner Windows `6bd018698557b8b894615255781fe47ea6acec8f1deed03396eef7f733a18ec8`, two D3D11 loopback peers at 640×480, 24 fps cap, 384 MiB peak desktop VRAM delta. Both matched five deaths and postgame at 16:23:11. The host matched second_watch at 16:23:11, loaded at 16:23:15, saw five deaths and postgame at 16:23:25. The guest had no second identity match or second load. This reproduces the ordinary-start guest failure below through native manifest order with no explicit map_name. See the ordered campaign co-op result above. The harness launched the session, so manual menu selection remains unverified. Temporary outputs were disposed.

### Link two campaign maps

In **Level editor → Objects & gameplay → Inspector → Properties → Logic / Events**, add a sequence and choose **Finish mission**. Leave **Next map (optional)** empty to follow the installed campaign order or finish a standalone mission. To continue, enter the next map's filename or use **Browse Forerunner campaigns → Installed campaigns**. Press Enter or click away. The current map and folder paths are rejected. In **Creator Studio → Mission Director**, enable **Finish the mission after this objective** on the last shared objective and choose the **Campaign destination**.

Build each chapter and create a mod ZIP for each. In **Online → Browse games → Shared map**, choose **Open shared mod** and select the maps or ZIPs together. For chapters already imported, choose **Library campaigns**. Select **Start with**, check the other chapters under **Also install**, then choose **Install 2 chapters** (the number follows your selection). Only compiled maps from the same edition can be installed together. The starting chapter is installed last. This choice doesn't rewrite the links in the maps.

For MCC, open **MCC Singleplayer** in Forerunner and choose the starting map. For CE, **Install & play** requests direct startup. Each player needs the same maps. A different map with the same name is protected. If an installation stops, leave completed maps in place and retry with the matching files. Spark reuses identical maps.

**Co-op limitation** · With a fresh lobby, the guest can stay behind when the host advances. Start the next map as a separate session if needed.

**Windows Latest 526989b55588d46bae892ad10efac8b7826c5c73** · `Latest/Build Latest.bat` produced an executable matching BUILD.json, SHA-256 `5d0ec9640bf7afc2ac9a022ef26c9d09a06159c0c34b19a0eec29f736455ba9c`. Temporary NSIS SHA-256 `b28a530aa4d34f0e1f6656ba22efd01e2e421a01797bd912e7bf1a71ff7def38`. Release compilation took 10m43s after a separate memory-pressure stop. 71 frontend tests, type checking and 12 runtime content tests passed.

The installed editor authored two timed encounters from blank projects. The first mission used the installed picker. Destination checks, Undo/Redo, Save, reopen, native H1A compilation, two ZIPs and the native recipient importer passed. The test supplied input paths to the importer. It exercised **Library campaigns**, switching the starting mission twice, multi-chapter installation in an empty game folder and installation alongside an identical chapter. The four installed map copies matched their exports. The Windows file picker and CE multi-chapter play were not exercised.

| Chapter | MCC map SHA-256 | Mod ZIP SHA-256 |
| --- | --- | --- |
| spawner_review | 76c41bd4837d8cfe052139b1b476f3e1662d442e6e06bad5c2a4915b2afb45e0 | 540a9a7416ba394a01212441089f53871e632c4a7c66cee88f36a47ac071c7e8 |
| second_watch | 659c900beba35943d859374114995b917077fd0c676cf5cc0299768a95b69133 | b510c1162bc989ec1d6f0f13bb87a504daa0b297f5c8cc795c23dfb48d9fb38a |

**Native co-op** · Forerunner Windows c402e1c487, SHA-256 `57906669e270399fd86d2d0a9e9a7ecae7e35cc7413d96cf86d7eddc346d8e59`. Two rendered D3D11 clients on the same PC used separate game folders at 640×480, capped at 24 fps. Direct start on second_watch reached postgame with five matching enemy deaths. A second session selected second_watch in the lobby before switching to spawner_review. The host logged the scripted move at 15:36:32. Both peers loaded both maps and agreed on five deaths in each. Peak observed desktop VRAM delta was 408 MiB. The native test harness drove the players. Separate physical machines and stale messages remain unverified.

**Earlier guest failure on ordinary first-chapter start.** A separate run used new exports, two independent game folders and updated Forerunner SHA-256 `6bd018698557b8b894615255781fe47ea6acec8f1deed03396eef7f733a18ec8`. The lobby started directly on spawner_review. Both peers matched all five first-chapter deaths. At 15:44:49 the script requested second_watch. The host loaded it at 15:44:53, the guest never logged a second identity match or a second load. Peak desktop VRAM delta was 435 MiB. This also occurred on 19f4af0cd7 below. The successful lobby sequence had validated both identities in the same session. It used a different runtime revision and different exports, so it does not identify the underlying fault. Both guarded 526989b5 jobs disposed of their outputs.

| Direct-start check | MCC map SHA-256 | Mod ZIP SHA-256 |
| --- | --- | --- |
| spawner_review | 31ff78687d78e614095027d858dc38d17b20e702777d6946493fde495ff22a0a | 562b457b643e117f82c16f7581950adf63028ea615044ec7936af4b37b9348ce |
| second_watch | ff9e6196384f0449dbf391b6f92e6b91beee0496fb53cb10de3c18b8ec671e02 | 5ad83c94e2c94cee0736705d10b079150257aa252afabee2d541865081780e26 |

#### Earlier host transfer evidence

**Windows Latest 99b2b9b7** · Installed editor SHA-256 `47af9a1fea0c110c6086737fb8987e5eba97a3b6424b2c6d840ee7f78cdf2d49`. Build Latest and temporary NSIS validation passed (installer SHA-256 `47c533d2f99ea9b35c336cd405fbb7232864503f5c12167f49cd4fd21c696970`). Packaged desktop checks created two blank MCC campaigns with timed encounters, rejected self-links and paths, accepted a filename with .map, exercised Undo, Redo, clearing, installed selection, Save, reopen, native compile, ZIP creation and isolated recipient installation. Automation supplied the archive path. The Mission Director route and CE travel remain unverified.

| Chapter | MCC map SHA-256 | Mod ZIP SHA-256 |
| --- | --- | --- |
| spawner_review | 9da0b685c04272285a9477f412cfc36a974fb8af0657cec564db74dbef37b46f | 5a55fb44986fccbc7b45012e87332fe05ecd442d99e4186698b97f7daf36f28c |
| second_watch | 2ca320986e2983283dfeae930da393316e1533e29a2036a1ac34bc6132383ef2 | 0faad49f1336591a41c2c3403d150a2a10ec1a12e07e2082cf8690d269de7321 |

**Co-op transfer failed** on Forerunner 19f4af0cd7 (`9366022c594630ac8041a615f756367c4c286ed3abb9d71c3fde32907c08ea6b`). Two rendered D3D11 clients on loopback agreed on five deaths before the native script advanced to second_watch. Only the host loaded that chapter and recorded its five deaths. A second build (5dc8585c → 0cbb3c5c) reproduced this at 24 fps. The guest precached the target at 14:55:40 and received settings for two players on two machines, then one player on two machines at 14:55:43. At 14:55:54 it rejected game over while out of game. No guest level load or second-chapter actors. Desktop VRAM drops peaked at 277 and 322 MiB at 640×480. Both guarded jobs disposed of temporary output.

### Give a squad a time limit and retry point

1. In **Level editor → Objects & gameplay → Asset Library**, place an **AI spawner** in a campaign room. In **Inspector → Details → AI**, use **Add enemy type to squad** to add a second group. Choose each **Squad group** in turn. Turn off **Random amount**, **Respawn** and **Create actors when the map starts**. The sequence will start the groups.
2. In **Inspector → Properties → Logic / Events**, choose **Add sequence** and **Timer**. Choose **Set objective** as the first step. Type the goal the players should see. Use **Add step** for each following action.
3. Choose **Timed encounter · retry on timeout**, select the first group to fight and set **Time limit (seconds)**. Spark waits for a safe checkpoint before spawning this group. You can undo or redo the limit. Keep other checkpoints in this sequence so they cannot overwrite the retry point.
4. For the second fight, add **Spawn encounter** and **Wait for encounter clear**, both set to the remaining group. Add **Finish mission** last. Save, reopen the project and choose **Build map**. Follow the sharing steps below.

**Combat objective shortcut** · In an editable campaign open **Inspector → Properties → Logic / Events → Build a combat objective**. Pick mission start or a trigger area. Choose one or two groups and write each objective. Select **Finish mission** or **Save a checkpoint and continue**, then **Add combat sequence**. This turns off automatic map-start spawning for the chosen groups. The second group waits for the first fight to end and a safe checkpoint. Adjust the individual steps afterward, or undo the whole addition in one action. For a fight already in a sequence, use **Checkpoint after fight** on the spawn or its existing wait step.

Use **Wait for safe checkpoint** before a regular encounter if you want to save without starting a countdown. **Request checkpoint** lets the sequence continue while the save is pending.

**Editing names and counters.** Press Enter or leave the field to apply a name or objective. Escape cancels the draft. If Halo cannot save the text, Spark explains why and keeps the prior value. Write “percent” in objectives. Use **Set variable** or **Change variable** before choosing **Variable reaches a value** or **Wait for variable**. When you rename the only enabled step writing the value, its readers follow the new name. If several steps write it, the others keep the original name. Redirect readers before removing their last writer.

**Windows Latest b838aa89 with Forerunner fa09197d3a.** The installed editor rejected a blank name, zero change and invalid objective, cancelled an edit, renamed a linked variable and prevented removal of its last writer. The temporary variable steps were then removed. The editor undid and redid the eight-second timer, saved, reopened, compiled and exported a campaign. A separate profile imported the ZIP and installed it in a private runtime. Both co-op peers observed the replacement pair after the third timeout. The next timeout rewound at tick 1430. Immediate completion reached postgame with four of five deaths sampled on both peers.

For a visible pause after the last fight, insert **Wait → 1 second** just before **Finish mission**. This second build went through the same editor and recipient workflow. Both private D3D11 clients recorded the same five actors and five deaths, zero living actors at ticks 153 and 155, then postgame. Sampled desktop VRAM use rose by at most 377 MiB at 640 × 480 and 15 FPS per client. The wait gave the logs time to capture the last death. It is optional. These local checks used the game’s network test entry. Damage per shot, separate physical PCs and mission transitions remain open.

| Artifact | SHA-256 |
| --- | --- |
| Spark Latest | `5d37d5703d82ed723fa2c8f111248fbe13ab9c01cbd58229e6de57feaa4f162c` |
| Temporary Windows installer | `cd39dec455b14c8821bb21f3b2bfbe72136ff8bef980f9564799fe75c40af7d1` |
| Forerunner | `4a7895e47ca5d116d1c2e01dbbc032720c1cbf4d37db5a05a57e76d127d13fb6` |
| Immediate finish ZIP | `eb8b0ae47bfb39add7e673b3899bf6b1636545e57c373a01f9f5410081eb31e1` |
| Immediate finish campaign | `b6a8cef91c435dd21fee010aeabc3b97595e2090e472dd2ba5055ec3d03f88cd` |
| One-second pause ZIP | `9063de645570a0439a985ad620180a43555d252e39ef4e89b01baf86bd905ba2` |
| One-second pause campaign | `d0ea21665e28244ffaa9431018b358b0299d0c2f73bbdbe6b382e5ad4af00cbc` |

**Late join and reconnect, Forerunner b73809af63.** In a separate local run the host started alone. A second client joined at tick 409 after the first rewind, observed the same two enemy identities at tick 413 and exited. The host logged its departure and another rewind. The same guest profile joined again at tick 934, saw the current pair at tick 939 and saw both new enemies after the third timeout at tick 1097. The host sampled those replacements at 1098. The guest left before the next rewind. This covers reconnect during one map, with no claim of inventory restoration, stale message rejection or travel to another level. Sampled desktop VRAM rose by at most 275 MiB.

| Artifact | SHA-256 |
| --- | --- |
| Forerunner | `da434a6cc8a524be29a43fea9bde414346e90d8f7f55363e3a49c03c95b47166` |
| Campaign ZIP | `371bdb43778d94a2cabbc77a2a033c027d7fae6528ffefb9bc9121d9077401d8` |
| Installed campaign | `2d7e49d3687a9afa1b2a6a75dfd2410f65d7369e49cb910d19b0d452607e45ab` |

**Windows Latest d3e1d43d.** The installed editor saved, reopened, compiled and exported a two-group campaign. A fresh library imported the ZIP and installed the matching map into a private Forerunner directory. On an eight-second timeout the co-op host rewound 334 ticks at tick 399. In a separate run both clients saw the same five actors and entered postgame. The host log sampled four deaths and the guest sampled five. That build could stall if Forerunner declined a third rapid rewind.

**Windows Latest 8d0b7e6c.** The installed editor changed the timer from 60 seconds to 8, undid and redid the change, saved, reopened all five steps and built an MCC campaign. A fresh recipient profile installed the same compiled map from its ZIP. Two local Forerunner D3D11 clients loaded 1,448 tags with automatic enemy scaling off. The host rewound at ticks 399 and 733. When the game declined the third rewind, Spark’s generated script restarted only the timed group. Both clients saw the same two replacement actors at ticks 1099 and 1100. The host rewound again at tick 1431. No second group or victory triggered during the timeouts.

In the separate success run both peers saw two enemies followed by three and entered postgame. The guest logged all five deaths. The host’s last sample caught four before postgame. Exact death-by-death agreement, reconnects, cross-PC transfer and subsequent mission progression remain open. Testing used the native importer and local network test launch. The two windows ran at 640 × 480 with a 15 FPS cap. Sampled desktop VRAM use rose by at most 373 MiB over baseline across this check. All temporary output was removed.

| SHA-256 | Artifact |
| --- | --- |
| `43e5a9f5e79763decaa7b6c1d59e4ada9996d9ae157007b6c4a6dc75a6d5973e` | Spark Latest |
| `31e723677ba218fd24a76d276361771dd4c8f1753e7803e5efc8d9927b79fba6` | Temporary Windows installer |
| `aa87d8d19820a7e70ec07d184300ad8554d0442321626bfd1a0c2454257a6643` | Campaign ZIP |
| `103d3a6f21ec7e33aaea86dd590cde2e616f992241ba55c0098a640114614f06` | Compiled, imported and installed campaign |
| `4568b6d91d1b4eb56653fbc44441be946979fe545e87bbea3ce737e77c4c384b` | Forerunner used for both runs |

### Keep two revisions of a CE multiplayer map

Use two existing Forerunner installations with distinct folder names, separate executables and separate map libraries. Each needs its own CE resources. Registering the same executable twice updates one profile. Sharing a maps folder also puts both revisions in the same place.

1. In **Games & tools**, select **Forerunner → Runtime folders…**. Keep the first installation registered. For the second, choose **Add another OpenCE engine**, then set **Installation directory** and **Installed executable**. Under **Advanced folders and version**, check **Maps and resources folder**. Leave it blank to use that installation’s own folder. Choose **Inspect registration → Save registration**.
2. In **Games & tools → OpenCE flavors · community engines**, pick the first saved Forerunner by folder name.
3. Open **Online → Browse games → Shared map**. Choose **Open shared mod** for the first ZIP or **Use open map** if that revision is already open. Set **Play with** to **OpenCE / Forerunner**. Choose **Set up for invitation** to install, or **Set up & open game** and select the map in **Multiplayer**.
4. Close the game, select the second saved folder in step 2 and repeat step 3 with the newer ZIP. To switch back, select the first folder and open the first revision again. Everyone joining a match needs the same revision.

If Spark says **A different map already has this name**, it preserved the installed copy. Check the active folder and its maps library before trying again. Spark reuses identical files in `maps_ce`. Switching folders leaves both versions in place.

Spark remembers the selected folder. To verify a switch, use **Set up for invitation** again. If the matching map is already there, Spark keeps it in place.

### Share a playable MCC campaign

1. In **Level editor**, save the project and choose **Build map**. Expand the build details, open **Export map or share…**, select **MCC Halo 1** and choose **Create mod ZIP**. Keep the editable project separately.
2. On the receiving PC, review Forerunner under **Games & tools**. Import the ZIP, open the map, then choose **Online → Browse games → Shared map → Use open map**. Check the displayed destination and choose **Install campaign**. Spark follows Forerunner’s folder preference when both `maps_mcc` and `mcc_maps` exist. If another version occupies that name, Spark leaves it untouched.
3. **Install & open Forerunner** opens the game menus. Choose **MCC Singleplayer** and the map, then select the difficulty. For co-op, use the campaign category on the host map screen with matching content on each PC.

**Installed Windows check, ee795aa6.** The editor reopened a mixed Grunt squad, changed health from 135 to 90 and respawn from 15 seconds to 6, saved and compiled a native campaign. A separate empty Spark library imported the ZIP through the native importer, read back the revised health, rejected a changed destination and installed through **Use open map → Install campaign**. Installing the same map again reused it. Two private D3D11 clients used the installed file with co-op scaling disabled. Both loaded 1,447 tags and reported the same 14 actor identities, 11 deaths and four respawn groups of 2, 2, 3 and 3. At 30 ticks per second the sampled intervals from zero live enemies to return were 182, 180, 182 and 184 ticks. These samples do not establish exact delay per group or damage per shot. The game clients used the private network test entry. The native file picker, manual menu launch and transfer between physical PCs were outside this check.

| SHA-256 | Artifact |
| --- | --- |
| `09f77035969b5449f52317f4a20e5daa27674ab8aaf67efa8a52b03ca63690c6` | Spark Latest |
| `0bf9bc3cfe8d8befb793f148f6d7531d2913827dd0fad463bb8bb85effb5aff8` | Temporary Windows installer |
| `ef1a1a307890a26502cee45017a64fb1821ad7901270832be1c26af01eb90fe6` | Campaign ZIP |
| `15651622ae9598aef9a3945a1e9553bbf2a9b338e82b4d8083598c0a2b006f5d` | Compiled, imported and installed map |
| `a6b78270cfd9f84a6ef55f962313a6ba89a1c0e9ab3b625a34ff2fd38e91a0e1` | Forerunner |

### Share a playable Custom Edition campaign

1. Play the saved revision, then choose **Stop playtest**. Open **Online → Browse games → Share this project’s build**. Select **OpenCE** under **Map export runtime**, then **Create mod ZIP**. Share the ZIP with its credits. It delivers the playable map. Keep your editable project separately.
2. On the receiving installation, connect Custom Edition for its resource banks and review the Forerunner build in Settings. With the received map open, choose **Online → Browse games → Shared map → Use open map**. Check the destination. The campaign opens in Forerunner without a multiplayer invitation.
3. **Install campaign** copies the map into **maps_ce**. **Install & play** sets up the map and starts it. Choose a player if prompted. Identical files can be reused. If a different map already uses the name, Spark preserves it. Use a separate installation or ask the creator to export with a distinct native map name.

**Windows check**. Build Latest.bat installed Spark 45295f5afcad8ab52e797d2c92c35e55cc6f2d86 (SHA-256 3a7c9eda3e612ab4595a9f5632cd2621c3721569834d62bfa801d16b47f5d180). Forerunner 5c2fc20d (SHA-256 a89f1ca95d796bf5d8a3bf945376bcc11670101f2ffb381cdbfd1142624909a5) confirmed the original solo map and the revised loadout after Undo, Redo, Save, close and reopen.

| Artifact | SHA-256 |
| --- | --- |
| First gameplay tick before editing | f226b5d25627efd999af92ac288baaa27f882dfa59186a09865eea521ea65f27 |
| Revised map at creator and recipient gameplay ticks | 7fb629032945b9068ec89322571e6bd0877c0a3b215581b773c9836a6a64aff8 |
| Mod ZIP before and after delivery | c916d5b126608ea5a4dee8eaec6dead3c1ed8efb17687da5f10612a2dcef1976 |

The desktop test used Spark’s native import command with a fresh library on the same PC, a separate runtime folder and the existing QA player. It exercised both install buttons. All 13 checks passed. Whole-desktop free VRAM fell by up to 336 MiB during the run. The ZIP picker, a second physical machine, campaign progression and the grenade count in the HUD were outside this test.

### Verified solo revision cycle

The installed Windows build 8d04e22dabe018acd6ab4fb3a335c65121b6be5d (SHA-256 60e32cb22f1dc8a4debf825d808ed5185d13e584078eaed0114d84346efc0bcd) launched Forerunner d8839a80 (SHA-256 4110be759255c9ec015878325e8434ddcc77fdfa23c21ac1bd7fd2b4b4ed4a3e). The desktop check used a reviewed registration and an existing QA player in an isolated library. Invader prepared Blood Gulch tags and the solo UI collection with dependencies from be_native before the UI test. The editor created a solo map, applied separate CE source recovery and compiled it through Play.

| Starting grenades in the editor | Compiled SHA-256 confirmed at first gameplay tick |
| --- | --- |
| 2 | 8050bb83b23c95b310ab21b31343e24e6346a1dfa6d96e015da6f0f592520861 |
| 3 after Undo, Redo, Save, close and reopen | 4e4758676faac312ca2eb0c16aaafdc6350a145c48722bbf49427dbf9044ac7e |

Both private sessions stopped through the editor. The harness checked map identity and gameplay startup. It did not inspect the in-game grenade counter, create a new player in the native menu or test multiplayer.

Desktop timings on a323d158 in milliseconds. Blood Gulch CE showed geometry at 669, interactive grid at 3253, thumbnail at 3244 and textures at 4749. MCC A10 showed geometry at 2759, interactive grid at 5088, thumbnail at 4283 and textures at 12127. These are individual runs. The 200 ms target remains open.

## Windows Latest 7006e3dd · viewport loading and build recovery

Open **Map library → map card → Level editor**. The viewport checks material references and lightmap UVs when the source geometry changes. As previews arrive, Spark filters out completed textures and accounts for the new mip chains against the current memory budget. A removed assignment becomes eligible again. Each BSP keeps its own lightmap page identities.

Packaged Windows WebView2, RTX 4070 Ti D3D11, 1440 × 900, isolated library. Single samples in milliseconds after clicking the map card. Grid toggle includes automated control lookup and interaction. Texture readiness requires the material queue and reflections to settle. The map files and native preview batches were read earlier in the run.

| Map | First draw | Grid toggle | First thumbnail | Textures ready | Shaders / lightmaps / details |
| --- | ---: | ---: | ---: | ---: | --- |
| CE Blood Gulch | 670 | 3504 | 1446 | 6862 | 124 / 15 / 176 |
| MCC A10, nine BSPs | 2633 | 5267 | 3388 | 12935 | 172 / 309 / 237 |

The 200 ms draw target remains open. Blood Gulch interaction and texture readiness were slower than the earlier 2832 and 5105 ms samples. Its 21 native bitmap batches and two asset source opens overlapped. The isolated 4096-range, 128-page planner comparison over twelve assignment updates gave identical pending shader and page lists in 1–2 ms versus 32–40 ms on 0d507688. These timings cover planning only.

**Build Latest.bat** verified the packaged app and 16 pinned images. Local NSIS installation matched the portable payload apart from the three-byte bundle marker. Repair restored a missing resource. Uninstall removed the test registration, shortcuts and payload.

| Artifact | SHA-256 |
| --- | --- |
| Latest | 08da452d4ab527cff235d864bed8e78b18b62a5d925a7ddc20289ec1d2240154 |
| Installer | 3bfbda6a761fcba99de5061fa8022158f356d65f153993286b531f7338e2d87c |
| NSIS installed executable | 969e63de4b160de07f14efcb64c9fdeda0bc98c19151739977b053cb5b77c6d0 |
| cache | b7834b68d170642c5765202745baa655a0b725f22834e9e3beed307779402826 |
| mode | f6a04c8875b067ea0670b82f645f220ee13ea7ff307b43c77ee8df2d6359bcef |
| zip | 8724232a7ef789a2e82ff6b6ce90fd2f497d8063338d026d7c096507d9d7caa0 |
| runtime | 8a9b57eb944e12f750c4a37a01a422b4c399026c854d2f6fa5860c15a8bec059 |
| frame | 5d003c8c8e551bd7bf13b5c184d1eb5f4c5addc00fadd8e208dd3acee3bb4dd6 |

The final installed pair passed the recovery workflow below with an isolated project. The test automated SDK setup, runtime registration and match launch. The player moved through tick 450 on BSP 0 in a single local D3D11 match. This run did not verify LAN, vehicles, automatic geometry error capture or headset use. The temporary project and exports were disposed after verification.

## Windows 0d507688 · recover a missing Workshop dependency

**Build & playtest → Build stopped** shows the missing tag path even after restarting. Restore the file under your editable tags folder, or open **Engine build targets** and choose the matching **Editable Halo Tags folder**. Save any changes and choose **Build map**. If the warning says the previous verified map matches, **Export map or share** remains available. That export contains the earlier verified map.

The installed test used a newly extracted, disposable H1A tag set. It built two rooms, a corridor and ramp, exported JMS, restarted, then withheld `levels/test/bloodgulch/bloodgulch.sky` during a retry. On fbb30e45 the report still showed the successful JMS export. On 0d507688 the failed attempt and its path survived a second restart. The check restored the temporary file, verified its hash, exported the retained build and reimported identical cache bytes. The local Forerunner match reached tick 450. A saved sky edit excluded the old cache and Undo plus Save restored it. This covers a missing dependency before compilation. Capture of geometry errors during native compilation remains a separate test.

| Artifact | SHA-256 |
| --- | --- |
| Spark | 4485188dd0b79d5062ee38647d935e881924188d5dd65a90aa90c7b226538670 |
| cache | 824280001d1379b8edc190029c4a331f5d9cf7ba16b377ea578849cebf01c150 |
| mode | 7f294408bb7b944440505afebed2098ea7686e253fdd095db4a62d600894855f |
| zip | ccd7be5eec26bf4b3a692d5828b794002f50e6007d6ecd9c9213c52fac55514a |
| runtime | 73f40fed3aee851e8f5d664efa4b73940d66a374b4b086481b61c015afb6f8af |
| frame | 629bcc79bca471368b4335810e3069ed545714b1eabfdf7dc4c1de854e459b92 |

## Windows Latest fbb30e45 · keep a playable map after exporting sources

1. With the matching H1A Tool and editable tags configured, choose **Map library → Create a map**. Name the map, choose MCC Halo 1 and the blank template, then **Create editable map**.
2. In **Level editor → BSP Workshop**, choose **Two rooms + corridor + ramp**. Under **Halo material paths & player starts**, set **Halo sky tag** to `levels/test/bloodgulch/bloodgulch`. Save with **Ctrl+S**.
3. In **Build & playtest**, choose **Build map**. Once validated, choose **Export JMS sources**. Restart Spark and reopen the project from **Map library**.
4. Return to **Build & playtest → Export map or share**. With Forerunner connected, enable **Check with Forerunner on export** and choose **Create mod ZIP**. You can now export the matching build after reopening without compiling again.
5. After changing the sky, save and rebuild to share the change. To return to the previous build instead, undo the edit and save. If the compiled file changed or was removed, rebuild from the saved project.

On a14866ff the restart returned zero builds. Latest retained one with the same SHA-256, recovered identical map bytes from the ZIP, excluded the previous build after saving a different sky and recovered it after Undo and Save. The installed desktop check used an isolated profile with automated kit setup, runtime registration and local D3D11 match launch. Forerunner ec17de96 advanced through tick 450 on BSP 0 with 98 vertices and 58 triangles. This run covered a single player. Failed retry recovery and two-way vehicle traversal still need installed checks.

**SHA-256 evidence** from the temporary run

| Artifact | SHA-256 |
| --- | --- |
| Latest | ca24cc00fd46019f390c4784f613322fe99223275ea02789d07667432afae791 |
| NSIS installer | e783668e04fb1223d761df05ee40f7db1b23a439eeeb1fa9c67c767b9c2dba4d |
| cache | 150a12c8b288be2895a223eafa204c82192f0dd679d2fef1029ef0149f687d0b |
| mode | 06b6f4b1befbd28ab8eac325ab65e9729f370b466ddf672a2f2f9d397cba8748 |
| zip | 90d843ce05b77a3ea21dc6109ac264d0037f4a4ac4d61f6622ad75e299819d80 |
| runtime | 73f40fed3aee851e8f5d664efa4b73940d66a374b4b086481b61c015afb6f8af |
| frame | 4d44cfe30a02c08129941bc9dc899bad340da08453d050ee9bfbff3aa68e0ff5 |

Build Latest.bat passed and all 16 A10 and Blood Gulch preview comparisons matched. On this Windows host the temporary installation differed from Latest only by the three-byte installer marker. Repair restored the missing notices file and uninstall removed the test payload, registration and shortcuts.

## Windows Latest a14866ff · find and edit geometry near a compiler error

In **Build & playtest → Build checks & diagnostics → Halo Tool error geometry**, use **Import Tool .wrl** with the file from the current geometry. Use **Frame errors** to show the problem in perspective. Expand **Nearby shapes** and choose **Inspect** beside the volume name. Check the highlighted edges before editing. Several volumes may meet at one edge, so a nearby shape is a hint. Save and use **Build map** again after correcting the source.

The installed test sent a deliberately open triangle to H1A Tool in isolation. It imported the resulting three red edges on Room B’s floor into the connected layout. The perspective screenshot had 433 red pixels after framing and zero with the overlay hidden. Inspect selected Room B and opened its volume name. The valid layout then passed H1A compilation, Forerunner discovery, export, ZIP reimport and a local D3D11 match through tick 450. The malformed triangle was a separate compiler input. The later [installed doorway check](BSP_WORKSHOP.md#installed-doorway-and-driving-check) verified automatic capture from a failed Workshop build and two-way vehicle traversal.

| Artifact | SHA-256 |
| --- | --- |
| Spark a14866ff4b08ede6ec820ac64465d5e18d44e493 | 5ac93430fff3bf338391388874422934707febdbc015a1d8ba17c58d80dca895 |
| Private installer | a289074dcd5d30ea1526704f0d8cdc4e7569edae3fa0524563951ef0cdd1457f |
| Forerunner | 4319d15caf6be30ee85e23b2606010dae44f98d4bc7e17b37df5aa145738b993 |
| Map | 02e43d507ad9b230a89f7cb8bd9ce47b0b5daf6d7c9b7a57bb7ac2a0f01cda47 |
| Mode | c64266ae52da73668f0a4cbddf7f8a8d806c963a915cb8d227d3b2f6f66e5f35 |
| ZIP | 91e3ee911bebb96b1c3261885ceedf9bc032a77ea66297ff7bbdfc0959f8e0dd |
| Frame 360 | 671bc689a0b9d7728c782f0f971b70d484aa65c864d223a67d72c44e1f7b3341 |

## Windows Latest 35577c8b · connected build and Forerunner discovery

Open **Start here** and look for **Forerunner**. Use **Connect** for the installation you intend to run. Spark now checks for forerunner.exe first in the nearby Project Forerunner/Latest or Forerunner/Latest folder and still recognizes halo.exe. A matching name alone cannot authorize a runtime. Keep the original UI map in maps/ui.map. Review changed versions before exporting.

Follow the connected Workshop steps below. The isolated acceptance session used desktop controls for construction, sky edits, Undo/Redo, Save, build and ZIP export. The harness configured SDK paths and invoked the installed discovery, connection, review and ZIP import commands directly. It verified the exact detected executable, project and job IDs, matching project fingerprints, Tool and JMS hashes and the compiled file. Forerunner accepted the pair and rendered local D3D11 Slayer through tick 450 with player movement. This run does not verify manual first-run setup, peer play, GPU baking or complete traversal.

The SDK test now seeds extraction with 180 additional dependency names for the pinned Blood Gulch archive. Five archive passes became one with the same 2,448 files and 137,497,021 bytes. Invader checked closure, inputs were rehashed after use and the temporary workspace was removed. These are test preparation results, not a timing claim for ordinary map imports.

The native staging checks included cancellation before copying, preservation of source bytes, changed inputs and attempts to stage inside the source. The protected native write phase was not interrupted. This covers the original P03-006 test and receipt requirement.

| Artifact | SHA-256 |
| --- | --- |
| Spark 35577c8b19f32e35624dea63b860ecaa4b3e716d | 4adf55968749e01fc0218e5a9c28fe4d5c825719d8ce2a71951e0857a9ba2c07 |
| Private x64 installer | bfff784c11de6941e13e34c85f1df324be592e47a7e5f1b5ca9b3d46f0ff6d77 |
| Forerunner ebb3572cde | 4319d15caf6be30ee85e23b2606010dae44f98d4bc7e17b37df5aa145738b993 |
| H1A Tool | c492789e96dbe845891e0c0973bfb526a21230f570559e6f9fb695b8d2ca0afa |
| Workshop source | 7a8dc10fe207f199b7da12d76c6e81727aa1fde9ac49d3f34439fd9cad80b24c |
| JMS | 5f7d2678352f6df6b5a7eebdfb8c214c6264f2a4cd081e24f0e0d2ae53a2b67c |
| Map | c96018d3927169817d3df95333a888a6952da6a5ad328889fdf62794e14e61fc |
| Mode | f3676778d6f76e617b478872b86dbe25152b83f7774fb83653294822ba341352 |
| ZIP | 62e2c8c59de776b22f38970f781e3b510e028daa15a276fdfbe2aefa16cb3efc |
| Frame 360 | fd3dc82a777b0f842e455c6094e6efecaa4420f4afa755db107c354924945085 |

## Connected Workshop build · c70412f8

In a new MCC multiplayer project, choose **Level editor → BSP Workshop → Two rooms + corridor + ramp**. Expand **Halo material paths & player starts**. Choose a sky available in the connected editing kit. The acceptance run used **levels/test/bloodgulch/bloodgulch**, checked Undo and Redo, saved and read back all four brushes and four distinct player starts. Use **Build & playtest → Build map** with H1A Tool, matching source tags and Invader configured. H1A structure compilation automatically requests phantom collision repair. Classic HEK keeps its original arguments.

When Tool produces a supported error file, use **Build checks & diagnostics → Halo Tool error geometry → Show last build errors in viewport**. Rebuild after editing the geometry. The overlay is read-only. Its button was exercised with a synthetic diagnostic. A real failed-build overlay still needs visual confirmation.

Under **Export map or share**, enable **Check with Forerunner on export** and choose **Create mod ZIP**. The installed editor ran in an isolated profile with prepared kit paths and runtime registration. The ZIP imported with the same cache hash. A private automated Slayer match rendered on D3D11 and recorded player movement through tick 450. BSP 0 reported 98 vertices and 58 triangles. No full traversal or multiplayer result is inferred.

| Disposable run | SHA-256 |
| --- | --- |
| MCC13 map | b1f73c1ccd21d6ec4554848821f4a909b372b83010e4f3a721e8aaa7bcb6380b |
| Mode | 45a82f83d01871aa5dded45f20215805ed5ba6b92c19ecdcec1241e8dc2150be |
| ZIP | 873adf13b59a54020ca6058d8cdf8dac910f7e8fbc735b68b0e3208b548f877e |
| Forerunner | 821a6d235ac4ad5754909e6208fa22594959b4f4b51b43175aaaa81633126d08 |
| Frame 360 | 1f0d09b12cc8439983d5bc4ae7ab0630a038701c2c2cfddd02b7531474f60510 |

## Extraction passenger flights and faction stores · Windows Latest 3726ea9b

Open the regional MCC multiplayer map and press **Ctrl+K**, type **Extraction**, then press **Enter**. The same controls live under **Creator Studio → Game modes → Extraction**.

1. Open **Passenger flights → Check aircraft in source map**. This checks the original map for named aircraft, boarding and landing signals, and each craft’s field and return areas. Use **Aircraft waypoints** and **Pickup & return areas** for physical locations. The fare label only names the existing stop.
2. Enter a destination and a price of 1–1,000,000 whole credits, then apply the Pelican or Spirit fare. Use **Make Pelican free** or **Make Spirit free** to remove a charge. Each faction has one outbound destination. Evacuation and cargo delivery are separate.
3. In **Supply store**, choose a faction and supply type, search for a local item, then **Add to store**. Edit prices and use the arrows to set the order. Switch faction to add missing offers without replacing existing prices. Each faction supports 32 offers. With custom offers, a faction with no entries has no store. Remove all custom offers to restore the standard catalog. Supply routes must already exist in the source.
4. Choose **Apply supply store** to check both catalogs and delivery positions. Save with **Ctrl+S**. Keep the exported map and its matching mode file together. A project retains the authoring settings. Opening just a compiled map does not recover custom prices from a separate mode file.

Installed checks used isolated copies. The desktop check exercised fare Undo/Redo, Save and reopen, store search, ordering, copy and saved independent prices. A separate native export test applied the same values and checked that reverting fares preserves the paid export. Forerunner accepted the resulting pair as Extraction, MCC 13 multiplayer. Booking, delivery, debit, multiplayer synchronization and persistence have not been verified in gameplay by these checks.

- Map SHA-256 `c0837526cf79f22fd590c6afde2f0e59b1fae4f4087bc84404d52613e27f5400`
- Temporary mode SHA-256 `ba2256f4f7ab7f9e0733bce398ef659b0d52f5e44775f026c809dfda1d611791`
- Forerunner SHA-256 `821a6d235ac4ad5754909e6208fa22594959b4f4b51b43175aaaa81633126d08`

## Finding tools · Windows Latest 698fa9ac

Press **Ctrl+K** anywhere in the main workspace. Choose **Tasks & guides** to browse by activity without having to guess a tool name. Choose **Workspaces** for editor names or **All tools** to include external tools. **Show more** reveals the next 24 matches. Down Arrow continues into the next page. In the Asset Library, hover over the star to see the asset path and source. The collection editor names the map so you can distinguish copies. Type what you want to do or a label you saw in a guide. Use ↑ and ↓ to select, Enter to open and Esc to close.

- **Where do I find Volume name?** finds **Build rooms and tunnels**. Without editable source, choose **New level** beside the result to open the blank Workshop wizard. Enter opens the guide. Opening the wizard leaves the current map intact.
- **Where is my asset library?** offers **Map library** when a map is needed. With a map open, search **Asset Library** to bring back the shelf.
- Try **visual scripting**, **force team spawns**, **merge two levels**, **wallpaper** or **share a mod ZIP**. Tool names rank above matches in instructions. If there is no match, choose **Browse features** and select **All workflows**. Research notes remain separate.

**Desktop verification**. The private Windows executable and temporary NSIS installation opened the new-level dialog, map library and feature directory from search. The packaged navigation check inspected 77 guides and followed 75 launch actions. Two research entries have no launch button. Without a project, 51 actions requested a map. With CE Blood Gulch loaded, 73 actions went directly to their workspace and two requested editable source (BSP Workshop and native door logic). No horizontal overflow was detected in those route checks. These results cover navigation. Each workflow’s editing, compilation and gameplay limits still apply.

| Private build | SHA-256 |
| --- | --- |
| Latest and portable | `0d6c00797afcd9ed0e8b189ad45759c5772281593fcc680731289a514713e507` |
| Installer | `04dc524292537c8bca009fbdb73907f6fb832685137f6d5fd69d5b9dc4f0b2d5` |
| Installed application | `4b7e04e2fc8ba59081f1da034212137504ce7a49a045c00c91b923a542b17ceb` |

## Windows package · f8898fd4

**Creator Studio → Game modes → Rules → Forerunner Conquest**. Choose King of the Hill, add two hills and enable Conquest as in the [connected match](#connected-team-king-check). Use **Alternate red and blue starts** if one team has no King starts. To prepare fixed sides, choose **Allow CTF at 4 King starts** (the count varies). Check the Red and Blue totals. Use Ctrl+Z to undo, Ctrl+Y to redo and Ctrl+S to save. This adds CTF to the selected mode filters without creating CTF flags. Locked starts and starts with four filters stay unchanged. Review them in the Level Editor Inspector.

Forerunner uses the CTF-compatible set for forced team spawning when enabled on the host and both teams have matching starts. Ordinary Team King can use either side. Check both player positions in your host variant before relying on a team-specific trigger. The automated match selects Team King and does not force the host setting.

The private Windows build used clean source `f8898fd4f55e612c09f81957da733b3d87932b79`. **Build Latest.bat** passed the packaged launch, 77 guide checks and 16 pinned previews across Blood Gulch and A10. Workspace ready took 1,240 ms on this run. The installer passed local temporary install, exact payload comparison allowing only the three-byte bundle marker, all four attribution file checks, repair, installed workspace launch and uninstall including shortcut and registration removal.

| Windows x64 | SHA-256 |
| --- | --- |
| Latest and portable | `8bf5cf701576d2e914248ad17c0fce7fc025e56c20f1fe37ff4d43c67a2164e9` |
| NSIS installer | `404f1de1316c13d61610469f606bc5d5fab84b7ed37c5a209a94b3a2f5034dd3` |
| Installed app | `a0f90afc3563baec9349adcefcac963ff95adcea9591e7b21ac6ad1804f99a57` |

**Native multiplayer result**. The packaged editor created the two-room project below with four starts, two King hills and two linked sequences. The new control added CTF while preserving Slayer and King. Save and reopen retained the three filters. The check revised the Blue start positions through Workshop, built with H1A, checked the map and mode with Forerunner, and reimported the ZIP with the same map hash. Two local clients ran with drawing disabled. Both recorded 20 samples through tick 600. Blue held hill 0. The host unlocked hill 1 at tick 150 and issued exactly one Blue award at tick 151. At tick 600 both peers reported 94 Red and 100 Blue tickets. The clients used stationary automated inputs and preconfigured runtime and kit paths. Fixed-side enforcement, rendered play on this revision, an entire round and a separate machine remain unverified.

| Disposable acceptance fixture | SHA-256 |
| --- | --- |
| Map | `6410dca37b5cd6b907fbc07fb482a296bcfaa0f88c38085a819335329be9e32c` |
| Mode | `a8c0bd01866315b5ca6cfcd8bc5260252386e4a3044fe22c54d2cb211bf1ca64` |
| ZIP | `1bdf428e24cbbcbd2fd963eeef88a2127a59342eb9c565b74f495ca9d468bb3e` |
| Forerunner | `839f39718158257d325a435b538ce2a51709653eb00ab97f455769539b2fa823` |

**Remaining owner-assisted checks**. On a separate Windows PC, install the matching package and open the creator ZIP in **Online → Browse games → Shared map** with a compatible game installation. Verify that a second player can join, play and receive a revision. Tracked-controller comfort and reach require physical VR hardware. Legacy Mac execution requires the target machines and the OpenCE exchange needs the counterpart editor. Signing and public release require separate authorization. No owner action is needed for internal rendering or engineering gaps.

## Windows creator package · 27a9d624

Private x64 build from clean source `27a9d624b51a4c2b0e6867219d47a3f1e1e65627`. Run **Latest → GuiltySpark.exe** directly or use **Project Guilty Spark_1.0.0_x64-setup.exe** for a per-user install. Use only one copy at a time when editing the same project.

| File | SHA-256 |
| --- | --- |
| Portable at this revision | `3012fe4453d55e749d3b806cb266bbc5dbc17ef06f1d23d0dab32323ae9c49d1` |
| NSIS installer | `d127f036bf84c525d45e65240c38a545ede89097c7a1c10d4b32013d0a90b9cc` |
| Installed executable | `7a1234589919171ba52e18baef752959210cdafde3b56265e0d1ee8641b539e9` |

Build Latest.bat completed with 77 guide results and eight matching preview images each on CE Blood Gulch and MCC A10. Workspace ready took 1,327 ms in that launch. This measures startup rather than map rendering. The release verifier allowed only the three-byte NSIS marker change. Local install, four license and credit file hashes, repair of a missing notices file, installed workspace startup and uninstall passed. Removal verified files, registration and shortcuts. This test used a temporary installation on the development PC. Signing, clean second-machine installation and public distribution are separate gates.

**Sharing**. Open **Online → Browse games → Share this project’s build**. If the destination check fails, resolve the file or folder issue and choose **Retry export check** without leaving the panel. That failure path passed with a simulated busy file. To verify the actual pair, select **Check with Forerunner on export** after reviewing the runtime, then **Create mod ZIP**. A saved ZIP can still fail the runtime check. Read the check result before sharing.

### Connected Team King check

1. Start in **Map library → Create a map**. Choose Steam MCC / Halo 1 and the blank template. Use matching H1A Editing Kit source tags and Invader.
2. Open **Level editor → BSP Workshop → Two rooms + corridor + ramp**. This replaces existing geometry. On the blank project it included four starts. Under **Halo material paths & player starts**, set **Halo sky tag** to `levels/test/bloodgulch/bloodgulch`. Undo, redo and save.
3. Follow steps 3–5 in [Team King](#from-a-blank-room-to-a-private-team-king-match) and the two [Blue breach sequences](#blue-breach--two-client-gameplay-on-windows-5621f9a7). Save and reopen from **Map library**. Check the variable, reward team and initial lock.
4. Open **Build & playtest → Build map**. After validation, use **Export map or share → Check with Forerunner on export → Create mod ZIP**. Host Team King with the matching map and mode.

The desktop check used isolated, preconfigured tool and runtime paths. Native ZIP reimport returned the compiled cache hash. Two local Forerunner clients with automated player inputs each observed both players moving for 19 samples through tick 570. Both hills stayed neutral, hill 1 remained locked and tickets ended 100–100. The NVIDIA workload guard interrupted rendered testing. The successful simulation used the integrated Radeon for Spark and disabled drawing in both game clients. No visual, remote LAN or match completion claim.

| Temporary test output | SHA-256 |
| --- | --- |
| Map | `5597e4c86c5d24a556be062eed7d8d59d8c32e64071c22ec12ee99c178f67005` |
| Mode | `c75b757ba3c047c911ce8ecd2efdae61307e78b3d40e12ba5504f66ec5c4a1cb` |
| ZIP | `74be791bc4f752935e0b201106b54a24fa4e48c56615a70dd720991ef098cb3f` |
| Forerunner | `839f39718158257d325a435b538ce2a51709653eb00ab97f455769539b2fa823` |

### Revised starts and scoring

Reopen the same configuration. In **Level editor → BSP Workshop → Halo material paths & player starts**, set the second and fourth starts (Blue after alternating teams) one world unit to either side of hill 0’s center along X, with Y at the center. Keep them on the floor. This is an acceptance setup to test capture, not a recommended competitive spawn layout. Save, rebuild and export again.

In the rendering-disabled two-client check, both clients saw Blue own hill 0 by tick 150. The host recorded hill 1 unlocking at 150 and one Blue award at 151. Red tickets fell from 100 to 99 by tick 180 and ended at 94 against 100 at tick 570. Later ticket losses include normal hill drain. Both peers agreed. This check used stationary players. The earlier moving check used different starts.

- Revised map `65761e09bbbb2a64e6f6725bc51ba82fc8defffb352d9e30b014dbf05543e217`
- Revised mode `f1ea6f16e772a937d76fd7da1152e767c2351d980504daa0753143bf9fd2eb0e`
- Revised ZIP `5d147051520fb87fcbcb59adb632bf6572afb4c8bcdb11b99f502c42c2eceb82`

Both ZIPs were reimported through Spark’s native importer in the isolated library and checked against the respective cache hashes. Test content was retired with the disposable workspace. Neither package was distributed. Earlier imported-level, asset, lighting and AI checks below used separate projects. Combining those edits in this exact match remains unverified.

A separate rendered D3D11 test of the same settings exposed a team assignment issue. Both peers showed Red on a Blue-labelled start, hill 1 stayed locked and no award fired. At tick 541 their ticket samples differed by one. The native forced-team path in Forerunner’s game_engine.c selects CTF-compatible starts when the host option is on and both sides qualify. A King start's team label alone cannot enforce assignment.

## PC editing · Windows Latest f236be7f

- **Level editor → Asset Library**. Search, then drag the model to the viewport. Use Ctrl+Z and Ctrl+Y for Undo and Redo. The installed Blood Gulch check placed a Warthog, saved and reopened it, and retained the collection and search settings. The original map hash stayed unchanged. Assault rifle, pistol and Warthog thumbnails used 90% of the limiting image dimension without clipping.
- **World Outliner**. Drag its header to float it or pull past the edge for a separate window. Return preserved the search. Drag the resize grip or focus it and use arrow keys. A temporary reduction in available space no longer overwrites a floating panel’s size when clicking its contents.
- **Tools → Changes → Edit here** transfers editing between windows. A stale revision was refused and the draft could be retained separately. Nine installed window-history checks passed, including recovery of an acknowledged unsaved transform after abrupt exit and Undo/Redo after restart. Save explicitly before closing. Recovery cannot guarantee an edit that never reached the journal.
- **F11 / Escape** enters and leaves fullscreen. Three consecutive packaged checks measured zero edge gaps maximized and fullscreen after waiting for window restoration. Earlier immediate transitions timed out twice. Physical mixed-scale display movement and unplugging a monitor are still unverified.

### Measurements

Windows Latest SHA-256 31a980ce1bc1f6b118c47ac46ecef71c6deaa4eec99c1380b5ddfa0d553dfe81. The release check followed available actions across 77 guides and matched 16 pinned bitmap previews. Installed WebView2 on integrated Radeon, isolated library, times in ms from opening an already imported map. The grid toggle includes the time the driver took to locate and operate the control. It is an upper bound on interaction readiness.

| Map | First draw | Grid toggle | First thumbnail | Textures ready |
| --- | ---: | ---: | ---: | ---: |
| CE Blood Gulch | 867 | 2832 | 3144 | 5105 |
| MCC A10, nine BSPs | 3556 | 7610 | 6435 | 18638 |

The first shelf row fit without scrolling or overflow at eight desktop sizes per map, from 800×600 to 3840×2160. The two-map run peaked at 1930 MiB of adapter-wide shared memory. The synthetic six-map catalog check took 4.70 ms for 100 repeated searches during unrelated edits, previously 162.07 ms. This measures catalog reuse only. First draw missed 200 ms. The cold Warthog import took 24.33 s from extraction to imported event. Bitmap batches took the most summed request time and overlap other work. No native compiler speedup is claimed.

## Forerunner authoring and private solo tests · Windows 5df5af43

1. Open **Settings & tools → Forerunner → Runtime folders…**. Select your saved engine profile. For a new folder use **Inspect registration → Save registration**. Choose **Read Forerunner capabilities**. Under **Browse**, search the installed build’s script functions, map requirements, runtime settings or tool support. Player and server settings are reference information. Use **Review and save this Forerunner build** after checking the installation. Review again if the executable or runtime library changes.
2. For a working scenario source, open **Edit or attach scenario HaloScript → List recovered modules → Edit selected module → Forerunner script reference**. Choose **Insert function name** to replace the selection in your draft. Supply the arguments shown, review the changed source and save it. Insertion alone does not compile or run a script.
3. For a supported Custom Edition solo project with matching build tools and source, open **Creator Studio → Playtest lab → Build & play in Forerunner**. Spark saves and compiles the current source. **Start staged solo test** instead launches a current validated copy. Both require a self-contained, standard CE solo map. If prompted, select or create a player in Forerunner. Keep the game open until the map starts.
4. Compare **Compiled** and **Game** in the lab. **Game not confirmed** means Spark has no matching first gameplay tick. Check **Native playtest details**. Use **Stop playtest**, change the source in the editor and build again. Confirm the new hash matches the running revision. This is a restart, not a live campaign replacement.

Installed Spark SHA-256 8a7711c0fa6d28f79f4103a6b8edd27f6e804701ca7f20ad812ba4c219870365. Installed Forerunner 0eb0b5fa SHA-256 839f39718158257d325a435b538ce2a51709653eb00ab97f455769539b2fa823. The isolated desktop check rejected unreviewed lookup and read 373 functions, 646 settings and 31 requirements after review. The staged be_native@ce trial reached the game’s first-run player profile prompt. No gameplay receipt or second revision was verified. Desktop compile-and-launch, profile change, conflict handling and live position checks used simulated responses. Native peer editing and recipient installation remain separate checks.

## Desktop, VR and Machinima · Windows d2e87ff0

- **Level editor → Enter VR editing** uses the open map. Trigger selects, grip recalls the palette. Use the left stick or pad to fly and the right one to change height. Under **Properties**, cycle **Axis** through X, Y, Z and yaw, then choose **Step** and nudge either way. Translation steps are 0.01, 0.1 and 0.5 world units. Yaw steps are 1°, 5° and 15°. **Snap** changes the desktop grid setting. Precision edits bypass grid rounding. Return to the main palette for 15° turns.
- In a supported Forge layout, select a placed copy and open **Properties** for physics, team, initial placement and respawn timing. For a private host, return to desktop and select **Forerunner Live Link**. The setup action sets Fixed physics, enables Place at start and removes the respawn delay as one undoable edit. A single supported vehicle, weapon or equipment copy is required for the private LAN workflow. Scenery uses Local Forge. Keep an accepted game position before saving it to your layout.
- **Machinima → Camera keys → Capture camera key** gives the actor time on the timeline. Choose **Free camera**, then **Camera keys → Actor blocking → Record actor performance**. Move with the arrow keys and turn with Q/E. Stop, then keep or discard. Recording samples grounded positions and facing roughly ten times a second. The next existing pose, take end or 256 total poses stops recording. Keeping a performance adds one history entry. Save to persist it. This records editor blocking, not skeletal motion or a network replay.
- For HREC footage, open the same edition and revision of the map you recorded. In **Machinima → Camera keys → Take files → Forerunner camera takes**, choose **Open HREC recording**, select **Operator camera** or a player, trim the ticks and use **Append camera take**. If Spark reports a mismatch, open the exact map used for that session. If the recording has only a name, check the camera framing before saving. This imports editable camera keys. It does not recreate the original game simulation. Timed sounds catch up with late frames and follow timeline speed, including pitch. Use 1× for original pitch.

**Verification** — Windows Latest SHA-256 `8fbaf12994fb9b94bd4f90485e770de75c39edf1c2d7f5f1d345a99aaca8677b`. Simulated controller rays checked precise placement, turning, Save and history. Browser checks covered HREC camera keys, dialogue, WebM capture and Live Link with a simulated host. The later installed f8367908 check retained eight actor poses after Undo, Redo, Save and restart. Physical tracking, comfort and reach on Vive, Index and Quest PCVR need headset tests. Confirm the same object position on host and guest before accepting a LAN edit.

### Frame and preview a shot

In **Machinima → Camera keys**, choose **Capture camera key**. Open **Lens & composition** and use **Selected camera key** to name the view and set its duration, field of view, roll and transition. Move the camera or change the next key's position. Use **Rule of thirds**, **90% safe frame** and **Center cross** to check framing. Drag the timeline to see the transition. Save the project to keep the keys.

For a still, choose **Lens & composition → Capture PNG frame**. Use **Record silent WebM** for a silent viewport recording. These capture the editor view. For a separate window, expand **Camera keys → Named camera takes**, select the range and choose **Queue range in Recording Director**.

Installed f8367908 toggled thirds, safe frame and center cross off and on, saved and read back two 3-second keys with 70° and 40° fields of view and −4° and 8° roll. The rendered timeline at 666.67 ms measured 66.214° on the smooth curve. The final view matched the second key. The C33 Windows workspace receipt separately verifies depth of field, PNG and silent WebM output. The first camera-range run verified these steps through the last timeline frame. Its later Director comparison stopped on different coordinate precisions. The export receipt is [Windows 30e4904b](fixtures/workspaces-extension-verification.json). No new PNG or WebM export is claimed on f8367908.

In **Recording Director**, choose a saved **Camera**. Choose **Target** before **Movement**. **Look at object** keeps the camera in place. **Follow object** holds the camera’s offset from the target. **Orbit object** circles it. Select a saved camera again to return to a fixed shot. Use **Dock back** to return to the editor. These controls affect the editor view.

The Windows candidate `9c8a1980` fixed lost target, timeline and transition selections. Both shots transferred at saved precision. The check used a stationary boulder in Blood Gulch. Following a moving player and controlling a running game camera remain unverified. Installed `f8367908` predates this fix.

### Record and keep an actor turn

Open Blood Gulch in **Machinima**. In **Camera keys**, choose **Capture camera key**. Switch to **Free camera** and expand **Actor blocking** in Camera keys. Choose **Record actor performance**, hold **Q** or **E** to turn, then choose **Stop performance → Keep performance**. Ctrl+Z removes the whole performance. Ctrl+Y restores it. Save before closing.

**Installed check** · Windows Latest f8367908, executable SHA-256 a7928f7b429e7b9602d8c328b2d1251a76d65882bf414f5d9449e08a5527fb36. C33 independently moved the source Spartan and camera. Installed f8367908 captured a camera key, switched to Free camera and recorded eight timed poses in the Blood Gulch editor. Turning with Q changed yaw from 1.328281 to 2.370121 radians. Undo removed the take, Redo restored it and the saved poses matched after a process restart. The original map hash stayed unchanged. The actor track accepts up to 256 poses. This run tested a short turn. It did not measure the limit, export a movie or control a live player. The earlier interrupted check on 8fbaf129 remains historical. CE source SHA-256 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c. Guarded time 28.260 s, peak job commit 3,197 MiB, desktop VRAM delta 369 MiB, peak temporary output 119,183,331 bytes, disposed.

## Campaign, aircraft and survival controls · Windows 24576ab0

- In a new campaign, open **Creator Studio → Game modes → Logic / Events → Add sequence**. Choose the event. For **Change alliance**, choose two different teams and **Form alliance** or **End alliance**. End removes that alliance. To reinforce an encounter, use an inactive encounter and add **Spawn encounter**. Add **Request checkpoint** after the fight. Halo decides when saving is safe. These sequence actions are for new campaign projects.
- For a walking patrol in **Existing AI command lists**, turn on **Find ground below points**, choose the maximum drop and select **Check route against compiled BSP**. Open **Ground patrol** to compare heights. Spark offers a group adjustment only when one BSP can support the whole route. **Apply to draft** moves unsupported points 0.1 units above the detected ground and preserves their horizontal positions. Check the route again, then preview, accept, save and rebuild. Skip this adjustment for aircraft or intentional elevated points.
- In **AI & scenario → Edit native scenario & assets → Map scenario → Existing AI command lists**, use **First flight leg start** to include the approach. Turn on **Check aircraft clearance**, set both radii and choose **Check route against compiled BSP**. Use world units and include a margin around the entire aircraft. A horizontal radius of 4 and vertical radius of 2 are editable examples. The check sweeps an upright ellipsoid over straight go-to segments including their endpoints. Adjust the indicated leg if it touches collision geometry. Missing shared collision space needs investigation even with no reported contact. Recorded paths, curved turns, moving objects and passenger reach still require in-game checks.
- With editable scenario source, open **Edit or attach scenario HaloScript → Forerunner dropship controller → Insertion dialogue**. Choose a one-shot sound already included in the project. Set its volume. Preparing the controller checks the import identity and path. Outbound flight starts the sound once without pausing the aircraft. Any existing camera or dialogue functions run separately. Review the source before replacing a draft.
- In **Firefight rules → AI spawn zones**, use **Move assigned groups** to send all groups using a zone to another enabled zone or **Automatic**. Then disable or remove the old zone. Automatic can still use the old zone until you disable or remove it. Undo reverses each edit separately.

**Checked on Windows** — Installed executable SHA-256 `ae19573d8f5073da729c77041c32aa0d7b62a82605bc230bc6206b3219b4895b`. The integrated Radeon desktop test used a separate library with B40 as the actor source. Group reassignment, six-wave preview, mission ordering, alliance and checkpoint edits passed history and restart checks. The source hash remained unchanged. Collision math and insertion audio generation passed automated tests. They still need in-game clearance and playback checks. Saved rules alone do not prove multiplayer progression, checkpoint reload, persistent purchases or evacuation.

## Level Editor → View → Map first · Windows df816666

Turn on **Map first** to tuck away the docked tools. Use the **World Outliner**, **Inspector** and **Asset Library** edge tabs to open them over the map. Press Esc to close the active drawer. Drag the panel title to float it or pull it outside the editor to open a separate window. Use **Return** in that window to bring it back. Turn **Map first** off to restore the previous docks. F11 controls fullscreen separately.

On packaged Blood Gulch the viewport widened from 840 to 1,480 pixels. Verified the asset drawer, Esc, fullscreen Outliner and Inspector tear-off, narrow detached headers, return and dock restoration. Browser layout checks covered imported and Workshop maps at 1024 × 720, 1500 × 900, 2560 × 1080 and 3840 × 2160. Physical monitor transfer remains unverified.

## Blue breach · two-client gameplay on Windows 5621f9a7

Follow [the blank-room walkthrough](#from-a-blank-room-to-a-private-team-king-match) through **Alternate red and blue starts**, using a new MCC map named Blue breach. Replace step 6 with the following two sequences under **Creator Studio → Game modes → Logic / Events**.

1. **Add sequence → When → Conquest signal → Hill 0 · Blue owns**. Choose **Set variable**, name it Blue breach and keep the value 1. Leave Once checked.
2. **Add sequence → When → Variable reaches a value**. Select Blue breach and set At least to 1. Set step 1 to **Lock or unlock hill**, target hill 1, initially locked, action Unlock. Choose **Add step → Award a Conquest point → Blue**. Leave Once checked. A point costs the other team one ticket during active play.
3. Save and reopen the project, build and export as in step 7. Host Team King with matching Forerunner versions and the same map and mode on both machines.

Whole-number variables start at zero each game. **Wait for variable** pauses a sequence until the threshold is reached. A repeating threshold rearms after the value falls below the threshold. Use another **Set variable** step to reset it. Each client runs its own script state. Variables are not persistent inventory, synchronized currency or account progress. Conquest awards and hill locks are host controlled.

The installed editor created both rules without typed scripts, exercised reward team Undo/Redo, saved and reopened, built through the H1A kit and exported a checked ZIP. The mode required Conquest outputs, locks and awards v1. Two hidden D3D11 Forerunner processes on the same PC used bot inputs over loopback. Each saw both players move for 19 observations through tick 570 and agreed on seven hits. Individual hill time 34/99 does not measure team tickets. Host confirmation of the capture, unlock and award is outstanding. This does not verify a complete round or a physical LAN. Managed test output was retired.

- Map SHA-256 923df251a72c61b26a5b6c23416145e59e089172839760f0f5715c00adbde2a5
- Mode e0d932fa77309e69eca4455f45bdbaf4b4f1d03a9bfc58e8e5a98d2092248dfe
- ZIP a5ad1855fcc2e307f8d52ca70fe6b8908a3dfa2a1b5adeb4c4e45ef7a42e8ef6
- Forerunner 792f73264025c25b83bd8924b96c636188ce4b29f290dc55a4fb448d1becbe70
- Host frame adbd16f784cf75667d56ab9e69c2e2baf93e360dfee44fb442032f041f529b51
- Guest frame 76f0257fedf3b2334d351b3d5c33450e6c598cec4512bc619579d8e90bb2f95a

## Windows e64a2269 · Surface lighting and water

**Level Editor → Inspector → Scene → GPU lighting preview**. Use an editable CE source with a validated build and complete secondary UVs. Pick a BSP page and native dimensions. Keep original lighting controls the existing page contribution. Emitting surfaces scales authored environment shader power and colour. Sunlight bounce samples sunlit surfaces once with neutral reflectance. Both start at zero. Higher shadow quality increases sampling. Check the sample count and coverage after **Preview lightmap**. For complex interiors, use **Bake lighting & rebuild** with the matching native tools.

Choose **Review GPU lightmap in working tags → Accept as new source revision**. To reverse or reapply, select the matching edit in **Retained previews & recovery** and use **Restore before-edit tag** or **Accept as new source revision**. Reselect the edit if the review closes. This is separate from project Undo/Redo. Save, then use **Runtime and tool details → Build CE working tag edits**. Reopen preserves the accepted bitmap, not a running preview.

**Packaged test**. Prisoner BSP 0, page 1 of pages 0 and 1. AMD Radeon integrated D3D11, 256 × 256, 80% original, 100% emission, 35% bounce. Preview 1,839 ms, 4 sampled lights and 14,080 covered texels. Restore and re-accept matched both tag hashes. Save, reopen, Invader build and extraction preserved RGB565 and page 0 exactly. Forerunner D3D11 and Vulkan each rendered a frame and matched all 65,536 decoded page texels. This verifies data transfer. It does not establish brightness or material parity.

- Spark SHA-256 40a7abc74b42cc1175ebc01ddbfed3dd0c3f1bc8384d94bb17232f8fe8731039
- Forerunner 50ae8be858c93621a9c8d99df7db5e9bc78c5d41154bd5baa036393fa06a838c
- Compiled cache 02f5c6b481785d01d96aae6e23244cb1eeb53605973b99c3408d7b797b8830bd
- Page 0 c5eca6688061f8ede872a0c7d88b137716203cf46b29ed331b69f2f62f4ac22e
- Page 1 3c27d75f8471068748139852a530a71ff453602f6e67d1006d39de86e60e56ce (e5c50451-1)

**Integrated Radeon viewport**. CE Blood Gulch first draw 729 ms, grid interactive 3,490 ms, textures ready 5,088 ms. MCC A10 (9 BSPs) 2,312 / 5,199 / 13,744 ms respectively. Single samples. The 200 ms first draw goal remains open. Native water preview requires a resolved base map and supports up to four ripple layers. Moving water, skies, decals, object lighting and environmental effects still need matched scene comparisons. No blanket parity or speedup claim.

## Asset Library · Windows 9ad58c70

Open **Level Editor → Asset Library**. Use **All sources** to include connected maps. Choose a map to narrow the search. **Browse sources → Link folder** adds another map directory. Use **Rescan** after replacing files. Open a ZIP through Browse sources before searching its tags.

- **Find textures and other tags.** Change **Models and sounds** to **Bitmaps & textures**, **Materials & shaders**, **Model tags**, **Animations**, **HUD & menus**, **Effects & particles**, **Levels, BSPs & skies**, **AI & dialogue** or **All map tags**. Search by path or tag class. Hover a loaded result for its source and direct reference count. Click to open it in Tag editor. An object in Other maps loads the map’s previews on click. Drag a supported object directly to place it.
- **Check editing kit files.** Choose **Editing kit tags** in the map selector. For a project-specific folder, expand the map name in the Workshop build panel, open **Engine build targets**, set **Editable Halo Tags folder** on the selected target and save. Choose **Rescan kits**. With multiple folders, select **Build folder only** to hide other versions. Select a category or search by relative path. **Find in maps** looks up the path without the extension. Check the class and source before using a match. A match can be a different version of the asset. For an editable Workshop map, switch to **Objects & gameplay**. Drag a row labeled **Drag to place** onto the floor. This creates a reference to the object in the current build tags folder. The reference uses that folder at build time. Keep the same folder selected to use the same files. The editor shows a placement marker. The build checks the actual tag and its dependencies. Other folders, compiled maps and unsupported classes keep **Find in maps**.
- **Reuse assets.** Click the star on a model or sound, enter a collection name and choose **Save to collection**. Select the collection under **My collections** in the type list. Load the original source if prompted. Use the star again to remove a bookmark. Collections are local shortcuts. They do not copy or package files, and changing a collection is separate from project Undo.
- **Check placements.** Drop onto a visible surface, inspect the result and use Ctrl+Z or Ctrl+Y to undo or redo. Save with Ctrl+S. A scene preview alone cannot establish native compatibility. Keep the source map and its matching resource files available. For source transfer and compilation limits, see the tag workflows below.

The Windows build from 9ad58c70210186c8306229d64252fb723944119f has SHA-256 b746b2b749f74b4df27554b76014d6e48268d207cd963d72117547c0e7bdc887. Eight Blood Gulch and eight A10 previews matched the pinned digests. Fourteen native tests included a 252-file CE weapon transfer. Seventeen simulated desktop workflows covered category search, kit lookup, collections, drag and drop and source history. These checks do not certify every edition or in-game output.

### Package and runtime evidence

The installed shelf test placement added a Warthog to Blood Gulch (186 to 187 objects). Undo, Redo, Save, reopen, the Garage collection and bitmap filter passed. Rifle, pistol and Warthog thumbnails each filled 90% of their limiting dimension without touching an edge. The cold drop took 18.95 seconds to commit. Extraction and native dependency processing remain costly. The preview is separate from commit.

A second test used the installed executable in a disposable library. It imported a Timberland boulder (8 files), a Sidewinder Ghost (247) and a Death Island pistol (252) into Blood Gulch. The pistol was copied from Timberland after import and pasted after closing Death Island. Position edits, Undo, Redo, Save, app restart and reopening passed. Invader compiled the CE project. The ZIP round trip through a fresh library reproduced the exact cache. Forerunner rendered frames and advanced local Slayer. Its item log showed the namespaced pistol at 104.75, −162.16, 0.04. This was automated offline gameplay. Driving the Ghost, firing the pistol and listening for audio were outside this test.

- CE cache SHA-256 `13fd923fae9b93ce50ef661751277eec4dfe87a8e4e669d3786a541d4fc23832`
- Forerunner SHA-256 `50ae8be858c93621a9c8d99df7db5e9bc78c5d41154bd5baa036393fa06a838c`
- Captured frame SHA-256 `fbc5e994439338a810f6eec92f399c3069611ce26d7ab06b9884e23db5fe8d37`

Temporary test files were retired. The runtime renderer was not pinned. Spark’s test WebView used the integrated Radeon. Two earlier attempts stopped on sustained GPU pressure.

### Packaged viewport profile

One sequential 1440 × 900 profile per GPU with fresh isolated libraries and the same maps. The running viewport reported its D3D11 adapter. OS file caches were not cleared. All times are milliseconds from opening the map except the final two columns. Grid measures completion of a real grid toggle, including UI automation. Search measures two animation frames after a filter change. Frame intervals measure animation callbacks during movement.

| GPU | Map | First draw | Grid | First thumbnail | Textures settled | Median search | 95th percentile frame interval |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Radeon integrated | Blood Gulch CE | 661 | 2586 | 2261 | 4371 | 36 | 32 |
| RTX 4070 Ti | Blood Gulch CE | 604 | 2488 | 2156 | 4066 | 30 | 30 |
| Radeon integrated | A10 MCC | 2458 | 4824 | 4704 | 13400 | 74 | 63 |
| RTX 4070 Ti | A10 MCC | 2189 | 4777 | 3943 | 13074 | 52 | 55 |

The Blood Gulch 200 ms target remains open. A separate integrated run reached first draw at 888 ms. Counts matched across adapters at 124 shaders / 15 lightmaps / 176 details for Blood Gulch and 172 / 309 / 237 for A10. This checks coverage, not pixel equivalence. Windows defaults were unchanged. The QA-only SPARK_QA_RADEON_LUID selector takes the current Windows high,low pair in decimal and rejects a different reported renderer. Adapter identifiers can change after restart.

## Windows Latest 1a745bfd · Passage and terrain checks

[Fit a passage or blend a border](BSP_WORKSHOP.md#fit-a-corridor-and-blend-a-terrain-edge). Build Latest.bat promoted 1a745bfdba78f239dd2df3653639cd38961fdeb6. GuiltySpark.exe SHA-256 defc711c69d11b83ed712690688b5b540aab19b73214efcc33e29b8cc9cf4fce. The startup record matched the installed executable. The installed terrain test used two prepared tiles. Blend, Save, Undo, Save, Redo and reopening preserved one seam and the destination heights.

The desktop Workshop check started blank, used Two rooms + corridor + ramp, deleted the corridor, fitted a 6 × 4 replacement between Room A and Room B and placed an exact portal at X 13.8775. Undo, Redo, Save and reopen passed. Sustained GPU pressure interrupted desktop compilation. The following native builds used the editor geometry functions separately and the same H1A toolchain, CE source corrections and Invader. They were separate generated caches, not one uninterrupted desktop session.

| CE609 SHA-256 | Result in private Forerunner Slayer |
|---|---|
| 435278b4f35952b1740197458133f4c290685382c6221efa0a6869e3663bc016 | D3D11 loaded and moved from X 32 to 20.328. The resource guard stopped the run before the doorway. |
| fa109e598eb61d24e87feccdb704be42cd8658df99bcd02335aa545a12d86048 | Renderer disabled. Normal A, S and W inputs moved the player from X 32 through the opening to 4.262 and back to 26.192. Portal crossings at ticks 390–420 and 660–690 stayed at Z 0 with health and shields both 1.00. |

Forerunner executable SHA-256 50ae8be858c93621a9c8d99df7db5e9bc78c5d41154bd5baa036393fa06a838c. These temporary builds exercised infantry traversal inside one BSP. Rendered traversal, ramp traversal, occupied vehicle clearance and separate BSP transitions remain open.

Read-only MegaWorld regression on c0837526cf79f22fd590c6afde2f0e59b1fae4f4087bc84404d52613e27f5400 matched the mode hash and 19 unique region IDs. Twelve regions share slot 0, seven use odd slots 1–13 and six other slots contain connecting geometry. All 14 slots had finite bounds and nonempty collision and render geometry. Atlas counted 139,083 collision triangles, 145,469 render triangles and zero missing shader references. This does not certify visual fidelity or travel between regions.

## Tag transfer and compiled copies · 82b7aca5

**Inspect a reference.** Select a tag in Tag editor → Properties. Follow the arrow beside a linked field to inspect its target. For comparison across maps, use Native Output → Extract, export or transfer tags → Export tag reference + dependencies. This saves a list of references only. Open the destination and choose Tag editor → Dependencies → Cross-map Tag Migration Preview → Review a previously exported tag manifest. Expand Indexed dependency comparison and choose Open matching tag. Matches require the same tag class and path. A numeric ID from the other map can point to something completely different.

**Move actual files.** Configure Invader and the original map resources. Select the source tag in Tag editor and use File → Export tag + dependencies… to extract the original files. Pending edits require a native build first. In another map with the same engine and cache version, select a tag and open Native Output → Extract, export or transfer tags → Bring tags from another map. Choose Refresh available tags if necessary, select the exported set and choose Stage verified tags in this project. The result shows the separate folder and file count. Staging alone does not place an object or change the destination map. Use Asset Library for supported placements and rebuild from compatible source.

**Save a compiled copy.** In **Tag editor → Save a map copy**, review the route. See [object and weapon settings](#change-object-and-weapon-settings-in-a-custom-edition-copy) for direct Custom Edition edits. Use the source rebuild route for changed references and structural edits. For the three known stock CE tag errors with the matching headlight bitmap, use Stock CE source recovery → Review known CE corrections under the CE build target. Review the changes before using the corrected copy. Missing source and unrelated extraction errors still need compatible original resources.

**Evidence.** Twelve native checks passed including installed_ce_weapon_exchange. The pistol and its dependencies occupied 252 files (8,110,608 bytes). The staged inventory matched every hash. A separate temporary CE Blood Gulch copy passed a byte-range check and reopened with the changed scenery radius. Both original map hashes matched. Five simulated desktop interface checks passed in Edge, including navigation and late extraction results. No gameplay or arbitrary tag merge is implied.

**Installed Windows check.** Build Latest.bat promoted 82b7aca58ded91d923937aaa897374f28dfb27ec, executable SHA-256 fbb9228138d765521a9226babd6dbeb3ae3bd741facd1133bd403bb8179940e8. Startup verified embedded assets, 16 pinned bitmap previews and 77 guides. The separate SPARK_CE_TAG_EXCHANGE=1 desktop check imported both CE fixtures into an isolated profile, selected the pistol in each Tag editor and used File export and destination staging. The window showed 252 verified files and both original maps retained their hashes. Native operation and recovery checks passed (34 passed, two ignored), including refusal of unknown stock tags, missing files and unintended changes.

## Windows Latest 2b1e0e93 · Building across maps and measuring loading

**Cut or split a volume.** In **Level editor → BSP Workshop**, select a named volume, choose **Clip** and drag a line through it in Top, Front or Side. Choose the cyan or gold side, or keep both as editable volumes. Set **Cut surface**, then confirm. For a straight cut at a precise coordinate choose **Use axis instead**. **Extrude face** uses world distance even on scaled geometry.

**Connect rooms at different heights.** Select a wall under **Source face → Join source faces**. Pick the other room and its opposite wall. Enable **Fit passage to shared wall area**, set the width and height and enable **Slope to the other floor**. Check the grade and choose **Create connecting corridor**. Fitted passages need parallel upright walls with enough common width at both the floor and the top of the opening. Matching polygon ends also support full-width connections. To divide visibility, select a corridor end and choose **Fit passage portal → Place fitted portal**. Grade alone cannot tell you whether a vehicle will clear the turn.

**Reuse a shape.** Open an editable project in **Level editor → BSP Workshop**. In **Asset Library → Tunnel settings & saved volumes**, set the tunnel dimensions and entrance direction before dragging a section into a view. Select one volume and choose **Save volume**. Open another editable Workshop project, expand the same section and drag the saved name onto the target. For a bend or room group, select the anchor volume, open **Save a set of volumes**, name the set, select the other pieces and any associated portals, then choose **Save set**. Set **Rotate saved shapes** before dropping the group. The anchor lands at the drop point. Undo removes the whole placement. Sets stay on this device. Spark imports saved shader dependencies from the original map. Keep it available. For manually entered paths, the destination kit needs the matching shader tags. If an older shape has a private shader path, save it again in the original project.

**Join terrain.** Select an editable terrain tile in BSP Workshop, adjust the brush radius and choose **Stitch connected terrain**. Tiles need matching grids and aligned edges. Shared corners use one height across all touching tiles. Locked tiles hold their heights. If locked neighbors disagree, unlock one before stitching. Undo restores the entire group.

The drop carries the face material definitions and shader references. Existing shader paths are reused. A different shader with the same name gets a separate name such as Metal_2. Undo removes the placement and its added materials together. The source shader files still have to be available to build. At the 64-material limit, reuse the referenced material or free a slot before dropping. An Edge test dragged a saved tunnel between two simulated projects with conflicting material names and checked the saved materials after placement, Undo and Redo. Unit tests covered repeated use, missing definitions and the limit. Cross-project placement through native build and traversal still needs a desktop run.

**Missing textures.** In the Level editor Inspector for a classic map, open **Halo Textures → Find shared textures → Check image coverage**. If no matches appear, choose the resource folder or locate bitmaps.map. Spark still connects the map's own resources automatically. It searches alternate locations only when the list opens. The Edge checks covered on-demand search, switching maps during a check and a recovered resource location. A separate terrain test changed a shared bitmap and sampled actual draw calls after opening and reopening **Viewport performance**.

**Windows package.** Local master `2b1e0e936414888689000d8968fed47f303cfef6`, SHA-256 `af0cc1b1c36f77847cb8236e12213e661a0b4c5cc53410e1348810be3752b7e5`. **Latest → Build Latest.bat** built, checked and installed the package. Verified the executable against startup.json. The isolated startup measured 1,059 ms to shell, 1,097 ms to bootstrap and 1,110 ms to workspace. All 77 guide entries were checked with no map loaded, including 75 actions. A route check only establishes navigation.

**Installed measurements** in ms from clicking the map in Map library, 1,440 × 900. One run under changing desktop load. The first draw is the frame after the viewport's first indexed triangle submission. The grid result includes waiting for the toolbar, clicking and observing its changed state before restoring it. It is an upper bound on first interaction. Thumbnail measures the first visible decoded image. Materials and reflections are the viewport's reported queue completion, with other work such as indexing and offscreen thumbnails separate.

| Map | Open request | First draw | Grid response | First thumbnail | Materials | Reflections ready | Shaders / lightmaps / details |
|---|---:|---:|---:|---:|---:|---:|---|
| CE Blood Gulch | 154 | 870 | 2,889 | 3,258 | 5,062 | 5,062 | 124 / 15 / 176 |
| MCC A10 | 1,465 | 2,994 | 7,140 | 8,621 | 20,600 | 20,600 | 172 / 309 / 237 |

Compared with e8321133, Blood Gulch first draw went from 1,855 to 870 ms and A10 from 3,070 to 2,994 ms. Blood Gulch still misses 200 ms. Both retained the same material totals. The two eight-image preview batches matched their respective baseline digests. First batch / repeat median measured 265 / 102 ms and 976 / 98 ms respectively. The old thumbnail check waited for an image element and this run also exercised the grid during loading. Both thumbnail readings increased. In the paired map checks, startup to shell also increased from 907 to 1,131 ms. Four returns from Build & playtest took 255–293 ms and 391–450 ms. During camera motion the 95th percentile frame interval changed from 43 to 48 ms and 84 to 74 ms. No blanket speedup claim.

**Large project.** The MegaWorld profile reached shell at 1,001 ms and bootstrap at 1,028 ms. The shared guard stopped on sustained GPU contention before it returned a viewport result. A subsequent quiet window did not become available within four minutes. A10 reported nine mesh parts. MegaWorld still needs its own complete measurement.

**Firefight.** Forerunner runtime waves and the map's authored wave script have separate ownership. In the existing B40 two-client check `ff-pair-468c618c-1797616463` (Forerunner 468c618c, map 0a7b26d6), the host recorded victory after two waves at 350 points. Both logs show 3 and 4 player kills at tick 2640. This covers the runtime director on that build.

**Authored waves.** In a disposable project the packaged editor used **BSP Workshop → Two rooms + corridor + ramp** and the **Creator Studio → Game modes** flow described under Relay Sweep below. The existing test supplies the initial rules and source locations. Changes to enemy counts, scoring and pistol reserves, Undo/Redo, save, restart, native compilation, export and independent readback passed. It reproduced map `90df8919b9f6907fb6282a44890d0a23bbd92211b21f5b52d1dacaa05c66bb6d` and mode `4f42380029dd548109091a3b58ecf9fe71991741fb53ccb7b03d82de2d7d346c`. The compiled starting pistol has 12 rounds loaded and 72 reserved.

In private local co-op on D3D11 (Forerunner SHA-256 `bb4f1aa7e7928f329c5195c140311a1190383697e503642cfaf18048b27a304e`), the 640 × 480 frames showed preparation, the pistol and wave one. The host tracked one living Grunt from tick 75 through 1410. No hit or kill. The automated player stopped at (−0.50, −2.03) on the approach to the central ramp. GPU contention stopped the guard after those observations and interrupted the revised walk before gameplay. Recheck from the open north side of Room A, confirm one kill then two live opponents, two more kills and victory. Remote peer agreement remains unverified. Neither temporary fixture was installed.

**Remaining acceptance.** The current run does not certify the complete 475-row ledger. The 200 ms first draw, thumbnail delay and unfinished editor paths remain engineering work. Dedicated checks still need to cover the combined construction, material, GPU bake, mission and gameplay workflow. Physical tracked controllers and independent peers are separate acceptance needs. Signing and release publication are outside this private update.

## Windows e8321133 · Lighting, AI and map loading

Open **Learning center → Find a demo or workflow**. With a compiled map open, choose a guide and use its **Open** button.

| Search for | What opens | Next step |
|---|---|---|
| Preview and bake a lightmap | Level editor → Inspector → Scene → GPU lighting preview | Choose a compatible page and its native size. Preview lightmap shows the result. Review in working tags before accepting, saving and rebuilding. |
| Change the sky, lighting and fog | Level editor → Inspector → Scene | Adjust the environment. Use map lighting and fog returns to the source settings. |
| Move an AI starting position | AI & scenario | Inspect the encounter. A supported source build unlocks Edit native scenario & assets → Map scenario → AI starting positions. |
| Set up VR editing | Level editor | Open VR setup beside the glasses, then Check headset. |
| Find community credits | Community Thanks | Search by person or project. Remember someone saves a local nomination. |

**Installed checks**. Both the no-map test and the Blood Gulch run opened all 77 guides and exercised 75 actions. Two research entries have no launch button. With Blood Gulch loaded, both lighting links selected Scene and the GPU guide exposed the preview panel. The room and automatic door guides correctly asked for an editable source map. Twenty workspace titles were checked at 1,000 and 1,440 pixels. These checks establish navigation. They do not establish a new native bake, gameplay, multiplayer synchronization or physical VR acceptance.

**Native bitmap timing**. For compatible Custom Edition batches, Spark copies the requested metadata and pixel ranges while verifying the entire shared resource. It uses only those verified bytes. Mixed, ambiguous and oversized requests retain the original read path. The package compared the same eight images per map six times against fbb8bfbc. The original maps and 16 preview records, including DDS data, matched.

| Map | First batch, previous → current | Median of five repeats, previous → current |
|---|---:|---:|
| CE Blood Gulch | 265 → 236 ms | 178 → 99 ms |
| MCC A10 | 1,031 → 968 ms | 94 → 103 ms |

**Installed viewport**. Same 1,440 × 900 method as the last complete 345e080f profile below. One run per build with different desktop activity. Each row compares 345e080f → e8321133. The repeat batch timing above measures a separate operation.

| Map | First draw | First thumbnail | Materials ready | Shaders / lightmaps / detail textures |
|---|---:|---:|---:|---:|
| Blood Gulch | 1,930 → 1,855 ms | 2,413 → 2,892 ms | 5,376 → 5,315 ms | 124 / 15 / 176 |
| A10 | 3,152 → 3,070 ms | 4,562 → 4,941 ms | 19,752 → 23,463 ms | 172 / 309 / 237 |

Four switches from Build & playtest back to Level editor per map took 217–267 ms for Blood Gulch and 432–445 ms for A10. Asset search took 30–91 ms and 51–227 ms respectively. Both source hashes stayed intact. A10 made 41 bitmap batch requests. Its slower material completion and both first thumbnails need follow-up. The data do not support a general speedup.

**Asset Library**. The assault rifle, pistol and Warthog each filled 90% of the preview height with clear margins. Sustained GPU contention ended the initial guide and placement runs. The guide check subsequently passed. A separate placement-only run also stopped under sustained GPU load before the drag, Undo, Redo, Save and reopen sequence could be verified. The previous installed placement result below remains historical.

**Build**. Latest/Build Latest.bat ran the Windows build and checks. The verified installed executable matches source `e8321133e40f0a4aa086ac8bd9f41f0a367a9df4`, SHA-256 `0d29122f2436dd195636899a767f2b424423d18c23e4e55805ba52dafdd56067`. Focused Rust checks passed 111 with nine ignored. Type checking, 804 unit checks and 17 simulated desktop workflows passed. The latter covered donor search, placement, unavailable sources, material replacement, AI start review, headset refusal and workspace navigation. See [lettered acceptance tests](MASTER_FEATURE_LEDGER.md#lettered-acceptance-tests) for the separate owner and engine checks.

## Windows fbb8bfbc · Finding tools and loading maps

[Look up a guide in the master ledger](MASTER_FEATURE_LEDGER.md#learning-center-guide-index) by the same name shown under **Learning center → Find a demo or workflow**. The index connects each guide to related requirement IDs. The CSV records their separate acceptance criteria. To edit a compiled map, open it in **Map library** first. To edit rooms or create an automatic door, choose **Map library → Create a map**, use a blank source template and then **Create editable map**.

**Corner model.** Left-click the top-left model to switch workspaces. Right-click it to choose a character, select an available animation or pause playback. Spark reads models from linked maps. The static icon keeps navigation available during loading and when a model is missing.

**Match the workspace to the header.** Open a map, then go to **Settings & tools → Interface Studio → Header art**. Search for a bitmap, select it and choose **Use as background**. **Restore workspace background** keeps the new header and brings back your usual wallpaper. Spark remembers the map and image selection locally and reads the artwork from that map when it is active.

**Settings links**. After using Interface Studio, return to **Learning center**. **Connect or install Custom Edition** and **Find missing tools and files** open **Settings & tools → Dependencies & setup**. Choose Halo Custom Edition there for CE setup. **Connect Forerunner** opens **Games & tools** with Forerunner setup selected. These actions take you to the right controls without starting an installation. A normal workspace switch retains your last settings tab.

The fbb8bfbc Windows package passed the guide check from Interface Studio with no active map. All 73 guide entries opened, all 71 launch actions reached their expected screens, and both research entries omitted launch buttons. All three setup guides reached the intended settings tabs. This check covers navigation. It does not download tools or establish native gameplay acceptance.

The installed Windows application at 345e080f opened CE Blood Gulch and MCC A10, loaded native materials, searched assets, moved the view and returned from Build & playtest. All seven focused Learning center actions opened the intended section with a map loaded. The separate Edge test used a simulated compiled map to check all three setup guides and all 48 map-dependent actions, including the source-map redirects and the selected tabs for rules, logic, Extraction, cinematics, power-ups, missions, hosting, portability and builds. The two research guides retain their restrictions.

### Native preview timing

The native reader now shares the map buffer directly without an extra full copy. It checks the size on read and hashes the entire source. The same eight bitmap requests per map were repeated six times in each profile. The checks compared the source hashes and complete successful preview records, including DDS bytes. All sixteen matched the previous build.

| Eight-image batch, ms | e52c8a75 baseline | 345e080f candidate | 345e080f installed | fbb8bfbc package |
|---|---:|---:|---:|---:|
| CE Blood Gulch first | 248 | 249 | 253 | 265 |
| CE Blood Gulch median of next five | 164 | 173 | 183 | 178 |
| MCC A10 first | 1,028 | 1,039 | 994 | 1,031 |
| MCC A10 median of next five | 134 | 94 | 93 | 94 |

The A10 repeat median fell 30%. Blood Gulch's median rose 9%. Both first batches were slower on the final package. Each profile used a single run, so desktop activity and cache state may affect the comparison. The next performance check should separate time spent verifying shared bitmap files from decoding and displaying the images.

### Viewport check

The earlier complete two-map comparison used b6a47cec because the e52c8a75 rendering run was interrupted. Same 1440 × 900 profile, one run per revision. Desktop GPU load varied. The web view heap is a sample of JavaScript memory after switching workspaces, excluding native and GPU memory.

| Map and build | First draw | First thumbnail | Materials ready | Web view heap |
|---|---:|---:|---:|---:|
| Blood Gulch b6a47cec | 895 ms | 2,131 ms | 4,818 ms | 88 MiB |
| Blood Gulch 345e080f | 1,930 ms | 2,413 ms | 5,376 ms | 99 MiB |
| A10 b6a47cec | 2,518 ms | 4,875 ms | 19,721 ms | 687 MiB |
| A10 345e080f | 3,152 ms | 4,562 ms | 19,752 ms | 322 MiB |

The first draw took longer on both maps and Blood Gulch needs further profiling. Both runs retained 124 shaders, 15 lightmaps and 176 detail textures on Blood Gulch and 172, 309 and 237 on A10. These checks cover editor rendering. Native game playback, physical VR and multiplayer acceptance remain separate.

The map reader in 345e080f is unchanged in fbb8bfbc. Testing of the final package included the original preview hash checks.

Windows Latest source `fbb8bfbcf61c0500016b51308a843160099f0dc6`, executable SHA-256 `803bb32be5f92923dfb70c68d7c144c6ca89a0344e6fbb5bca9327e5737b551d`. Build Latest.bat and installed hash verification passed. The focused core run passed 105 checks with nine ignored. Type checking and 797 frontend unit tests passed.

## Windows e52c8a75 · Loading and creator checks

- **Level Editor → BSP Workshop**. Select Move and use the colored handles in the top, front and side views. Short panes keep the handles clear of the shape controls. Undo reverses the move.
- **Level Editor → Object tags → Shared tag → Edit native terminal behavior**. With a native terminal selected from a mission, preview a change and choose **Accept as new source revision**. The old placement handles clear. The tag stays open so **Restore before-edit tag** is still available. This edits the shared definition. Mission roles remain separate.
- **Build & playtest → Build → Validate existing CE cache** or **Validate existing MCC cache**. Open an unchanged eligible map first. MCC waits for texture connection. For CE, open **Build history → Export map** on the validated entry and choose the runtime. Validation of unchanged bytes does not compile edits.
- **Learning center → Find a demo or workflow → Show all guides**. Choose a guide, then its action. If **Choose a map first** or **Create or open source map** appears, start in Map library. Try **Change the same value on several maps** for batch editing.

The first three paths were exercised with simulated native responses in Edge. All 17 editor test files ran in groups. Failures were retested in focused runs. Type checking and 797 unit tests passed. In the installed Windows app, 73 guide entries opened with the correct heading. With no map open, 46 actions requested a map, two requested a source map, and 23 opened their other destinations, including the glossary. All 71 actions reached the expected screen without horizontal page overflow. The two research entries had no launch action. This verifies navigation, leaving feature-specific editing, live peers, gameplay and tracked controllers as separate checks.

### Loading measurements

Windows Latest source `e52c8a75ffb1183848c86f49bd17ffb8a6c2f67a`, executable SHA-256 `5f2dfcb9b4e2ccdf39df5a83f084141221517add8963079c5aeaa99c1afcf184`. Build Latest.bat, startup, packaged frontend comparison and installed executable hash passed.

| MCC A10 texture connection in the installed app | First profile | Second profile |
|---|---:|---:|
| First call, matching source | 2,045 ms | 734 ms |
| Full inspection requested | 2,038 ms | 2,192 ms |
| Same map, reuse inspection | 690, 695 ms | 779, 706 ms |
| Stale map identity, full inspection returned | 1,938 ms | 2,033 ms |

Two isolated desktop profiles, same 3,747-tag map, timed native calls inside WebView2 via SPARK_PROFILE_MCC_CONNECTION. Matching hashes let Spark keep geometry in memory when connecting texture packs. All calls retained the same native resource hashes and the original map stayed unchanged. These timings measure one step within this revision.

The optional two-map rendering test paused under sustained GPU contention. CE Blood Gulch reached first draw at 898 ms with 124 shaders, 15 lightmaps and 176 detail textures. The earlier b6a47cec run reached 895 ms. No full-load, frame pacing or workspace performance improvement can be inferred from this interrupted run. Next check when the GPU is available is a full CE Blood Gulch and MCC A10 run at 1440 × 900 with both resource counts verified.

## Windows b6a47cec · Level Editor and Asset Library

Open **Map library → Blood Gulch** and use **Level Editor → Asset Library**. On a fresh layout, current map cards start under Search, with other maps alongside. Scroll inside the cards for more rows. **Preview size** overrides automatic fitting for this map. Large manual previews or a manually shortened panel may require more space. Drag the divider to resize.

The installed Windows editor showed a complete first row without scrolling or horizontal overflow at 800 × 600, 1024 × 768, 1280 × 720, 1366 × 768, 1440 × 900, 1920 × 1080, 2560 × 1080 and 3840 × 2160. At 800 × 600, three complete cards replaced a completely hidden row and the scene kept its height. At the seven larger sizes the scene gained 24 px and the previous 30 px clipping was gone. The side column trades some cards per row for immediate access to other maps.

| CE Blood Gulch, fresh profile | 6e0c3608 same check | b6a47cec packaged | b6a47cec installed |
|---|---:|---:|---:|
| First 3D draw | 663 ms | 690 ms | 726 ms |
| First visible thumbnail | 1,550 ms | 1,380 ms | 1,499 ms |
| Materials ready | 4,124 ms | 3,924 ms | 4,137 ms |
| Thumbnail cache reads across the check | 49 | 37 | 37 |
| Return from Build & playtest | 96–104 ms | 128–145 ms | 124–137 ms |

Same 1440 × 900 timing method as below, with a subsequent window size sweep. Each run kept 124 shaders, 15 lightmaps and 176 detail textures. Thumbnail work fell. First draw and workspace return took longer in these samples. No overall load speedup established.

Installed preview checks found 90% vertical fill without clipped edges for the assault rifle, pistol and Warthog. Vehicle drag added one placement (186 to 187), including dependency preparation and native readback in 12.3 s. Undo/Redo, Save, reopen, closed drawer and preview size restoration passed. Original map unchanged.

Installed executable SHA-256 `fe5c04210ac666041aa1f165cc24ac65a9978799ae635de8bfbc23002ce2d204`.

## Windows 6e0c3608 · Blood Gulch loading

Choose **Map library → Blood Gulch**. Spark starts preparing Level Editor when a map card receives focus or the pointer enters it. It draws the library overview during idle time, shares prepared model data across placements, and reuses the verified bitmap directory while checking current file contents. No preview quality settings changed.

| Time from click | 71170a6b | 6e0c3608 packaged | 6e0c3608 installed repeat |
|---|---:|---:|---:|
| First 3D draw | 853 ms | 567 ms | 596 ms |
| First visible asset preview | 1,914 ms | 1,407 ms | 1,462 ms |
| Material queue ready | 5,823 ms | 4,058 ms | 4,118 ms |
| Return from Build & playtest to the open editor | 97–115 ms | 96–106 ms | 99–116 ms |

Each Windows run used a fresh isolated profile, an already imported Custom Edition map and a 1440 × 900 viewport. First draw is the frame after the first indexed triangle draw in the viewport. Material readiness covers 124 shaders, 15 lightmaps and 176 detail textures. It excludes later thumbnail work. The original map hash stayed unchanged. Each return range covers four switches. No operating system cache flush. First open still exceeds 200 ms.

Installed executable SHA-256 `6422ebe86b4c86a3f2a0f78c136954f5c5640cab164f85febacd379cbf48d329`.

## Windows 71170a6b · Workspace titles

Click the upper-left monitor and choose a workspace. Its name appears in the center of the title bar. Open **Settings & tools → Interface Studio** to see the title change for that editor too. Map names stay on their tabs.

The Windows build checked all 20 workspace names at widths of 1,000 and 1,440 pixels with Custom Edition Blood Gulch open. The checks verified centering, fit and separation from the controls. Browser layout checks covered 720 through 3,440 pixels and a detached Inspector at 400, 480 and 620 pixels.

A separate installed test passed Warthog drag-and-drop, Undo, Redo, Save and reopen after waiting for the preview. First placement took 12.35 seconds. The original map hash stayed unchanged. Dragging before the preview loads remains unverified.

## Windows 16091a80 · Asset Library previews

Open **Level editor → Asset Library** and adjust **Preview size**. Models now fit the available picture area independently of any camera adjustments made in the Tag editor. Existing previews refresh as they come into view.

The packaged Windows test on Custom Edition Blood Gulch measured the assault rifle, pistol and Warthog at 90% of the 96 px preview height with all edges clear. The slider reached 48 and 160 px, then retained 72 px after reopening. Warthog drag-and-drop, Undo, Redo and Save passed with the original map hash unchanged. First placement took 14.39 seconds in this isolated profile. Import speed remains a separate issue.

## Windows 58fd6b03 · Find a tool by task

Press **Ctrl+K** or click the upper-left monitor and choose **Find tools**. Type what you want to do. Use the arrow keys and Enter to open a result, or choose **Guide** for instructions. If you need to open a map first, the result tells you and opens the guide. To browse instead, open **Learning center → Guides → Show all guides**.

| Type | Opens on the tested editable level |
|---|---|
| visual scripting | Creator Studio → Game modes → Logic / Events |
| extraction | Creator Studio → Game modes → Extraction |
| game mode | Creator Studio → Game modes → Rules |
| cutscene | Creator Studio → Cinematic timeline |
| asset library | Level editor → Asset Library |
| make a tunnel | Level editor → BSP Workshop |

Windows Latest `58fd6b0383c28bcbad431b4c10fd754c39388208` · SHA-256 `7baac4037356270e2bb4954d30d4a0183edcd893d1713d129148f7998e8ab00f`. The installed app saved, reopened and exported a level with a doorway, arched passage and cavern. All six searches above reached their controls with saved geometry unchanged. The source export hash was `5d3350c5b6346d996f68a0e3aa012bdf4f026bb80817a3f28c02641e08e5171b`. This check covered navigation and editing. In-game traversal and execution of authored events remain separate checks.

## Windows a337702e · Material loading and workspace return

When a texture does not fit alongside others in a preview batch, Spark schedules it separately. This keeps the 64 MiB limit and prevents repeated automatic attempts when the image exceeds the limit on its own. A10’s missing Reach moa diffuse texture now loads. Other unsupported bitmap formats remain separate issues.

| Installed desktop check | Materials ready | Map library → Level editor | Same canvas |
|---|---:|---:|---|
| CE Blood Gulch | 5.78 s | 293 ms | Yes |
| MCC A10 | 19.30 s | 387 ms | Yes |

Both successful runs verified all required primary shaders on visible models and BSP geometry, the Frame scene control and unchanged input hashes. They issued zero new preview calls on return. One earlier Blood Gulch switch made two model preview requests. The figures are single successful runs, not a speedup estimate. The desktop test now transfers only the inspection metadata needed for these checks. Import timings are not comparable with the earlier test.

Installed Windows SHA-256 `119aa188b0dcd21d866d14ddc4af4b15c535d9569ed7eec76c9f09a33c05833c`.

## Windows fcac9b54 · Workspace navigation and search

**Find controls** shows when Enter will focus a control or open its enclosing section. If the Asset Library has no matching rows, **Clear asset filters** resets the query, category, map, location and page. A failed map scan still has its separate **Retry search** action.

- In a browser fixture, after restoring Settings on reload, ten text updates caused 950 computed-style reads on the ordinary page and 20,960 with 2,000 additional buttons. The same updates caused zero reads on both after the change. This measures style queries, not frame rate. Legacy anonymous scroll keys still require ordered discovery.
- Searching 30,000 synthetic loaded model rows from “p” through “pelican” took 7.41 ms before and 2.00 ms after (median of seven runs each). This excludes thumbnail generation, native indexing and painting. Desktop and VR share this filter.
- Installed CE Blood Gulch opened with the required primary shaders. The material-ready check took 8.94 seconds in one run. Returning from Map library to Level editor took 260 ms with the same canvas and zero new owned preview calls. These single-run timings establish no load-time improvement.
- MCC A10 failed on this earlier revision. Its large inspection overwhelmed the original desktop test transport. Returning only the metadata used by preview checks allowed the material queue to finish, but the scenery shader `scenery\\reach_moa\\shaders\\reach_moa` (3914926053) was missing from the loaded set. The follow-up isolated this to the combined preview budget and verified the fix on a337702e.

Windows executable SHA-256 `e06ccd557d6b7cca6c7930bc0b3c4436331d56a275896c8e1942359ec7f1a7df`. The six focused browser checks and six asset unit tests passed. This pass did not measure every workspace, native compilation, multiplayer or headset performance.

## Windows 8582a665 · Curved tunnel joins

In **Level editor → BSP Workshop → Asset Library → Tunnel settings & saved volumes**, set **Entrance °** to 90 and keep the default 60° bend. Drag **Curved tunnel** into the Top view. For the two-room setup below, place its center at X −10, Y 1, Z 0 to extend Room A west. Three dashed sections preview before release. Each remains editable. Use **Undo** to remove the entire new bend in one step.

Windows desktop verification covered the layout below plus this bend, geometry validation, Save, reopen and JMS export. The first trial caught overlapping triangles at coincident caps. The corrected joints overlap slightly inside the bend, keeping both outer ends fixed. The same installed build also passed native fast radiosity, MCC compilation, independent CRC, 20 seam clearance rays and 165 floor samples. In a separate local D3D11 Slayer run, scripted movement keys took the player from (−5, −4, 0) into the straight passage at Y 9.824, back through Room A and into the last curved section at (−11.629, −0.825, 0) at full health. This checks collision on the walked route. It does not verify GPU lighting, headset use, automatic inter-map joining or the entire cavern. Wait for Room B to appear before saving the initial layout. An earlier automated Save during setup timed out.

- MCC cache SHA-256 278900ddbdd0f6b855fa47cf3afba0eb01d3cf9b3389a6640aacc97184e83726
- Tested Forerunner executable SHA-256 dd479333da240952085e559f3b4ee158da4a53b67138a7e3bae23c4ce605f4d0

- Installed Spark SHA-256 `717bf19cc8c9828f78268145a6bc3692cb76fe9c5398746bf16fc74380d9c81a`
- Exported geometry SHA-256 `5d3350c5b6346d996f68a0e3aa012bdf4f026bb80817a3f28c02641e08e5171b`

## Windows 8f566c6f · Asset Library construction

**Level editor → BSP Workshop → Asset Library** on editable Workshop source. Drag a Room, Corridor, Arched tunnel or Curved tunnel into the Top view. The dashed outline follows the grid. Drop with the ends overlapping playable space. Use **Move**, **Rotate**, **Scale**, **Face** and **Material** to refine individual volumes. A doorway cuts a solid. A room represents playable air. A floor, ceiling, cliff or bridge adds solid geometry inside that air. Model drops are separate object placements.

**Tunnel settings & saved volumes** controls subsequent drops. The dot marks the entrance, 0° runs along +Y, and only Curved tunnel uses Bend. A tight inner turn needs more length or less width. Select a volume, choose **Save volume** and drag the saved entry to reuse it on this device. The current build carries its material definitions. The referenced Halo shaders are still required to compile. A curve consists of several individually editable volumes. Saving one section captures only that section.

For gameplay, switch to **Objects & gameplay** for triggers and player starts. AI spawn zones require Firefight. For two compatible imported maps, use **BSP Connections** and **Add both BSPs to Atlas**. The Workshop shelf does not convert compiled regions into editable brushes.

**Installed test** · Started with a disposable blank project using the desktop project command. Chose **Two rooms + corridor + ramp**, dragged **Arched tunnel** to Top, saved a volume, set Position to (0, 7, 0), added a Cavern at (36, 0, 0) and an exact doorway portal. Saved, reopened and exported JMS. Under **Halo material paths & player starts**, assigned the tutorial metal floor and Blood Gulch sky. **Build map** ran the native fast radiosity pipeline. The MCC cache passed independent CRC, 12 seam rays and 99 floor samples.

A private D3D11 Forerunner client used scripted movement keys in local Slayer. From (32, -4, 0) it crossed the corridor, reached Room A and walked north into the new passage to (0.453, 10.800, 0) at full health. No teleport. This verifies the tested route only. The test used a separate guarded launch and does not establish visual lighting quality, GPU bake acceptance or automatic connections between imported BSPs.

- Spark SHA-256 `3d2db59dd2c6d007118a4ab3c8130324ed437d6c2eed0b8306d2bdc4ef57b99b`
- Workshop cache SHA-256 `a45ec56fe48d3501ac196e310e2c985a87aa451bbd20fcba21340a0e48f9c43d`
- Forerunner Latest executable checked after the run `ed4c0e6cafa54426aa588927cf4d3222002af07e74f012fa81c8d633f971bc7a`

## Windows 27462bb6 · Asset Library shapes and icons

In **Level editor → Asset Library**, an unopened map shows asset type icons. Hover for the path and source. Click the item to load its map for previews. Use **Asset library map** to narrow the loaded models to one source. Icons identify types. Individual model previews require readable source resources.

On editable Workshop projects, open **BSP Workshop** and drag **Arched tunnel** from the Asset Library into the top view. For the **Two rooms + corridor + ramp** layout, select the tunnel and set **Position** to X 0, Y 7, Z 0. The tunnel floor aligns with Room A and overlaps its north wall. For other layouts position the passage so it overlaps the playable room volume. Check for disconnected rooms before export. **Cavern**, ramps, stairs, rooms and cuts use the same Workshop shapes. Simple QuickForge projects have their own **Cave tunnel** shell.

Packaged Windows test with an isolated editable map passed tunnel drag, placement, cavern and portal creation, Save, reopen, geometry validation and JMS source export. Original brushes stayed intact. Browser checks included the indexed weapon icon, donor drop, off-center tunnel drop and Undo. Native gameplay traversal was not tested.

## Windows 12a10464 · Search original and pending names

In **Level editor → Asset Library**, choose a loaded map and **All map tags**. Search by class or part of the path. After a rename, both the original and pending paths find the same tag. Look for **Renamed** and hover for the original path. Clicking opens the source tag. Use **Tag editor → Search tags** for the same search within a class. Undo restores the previous name. Unopened maps still use their on-disk index. A pending rename does not rewrite the source or make an incompatible asset placeable.

**Verification.** Eight unit tests and two browser workflows passed, including the rename and cross-map pagination check. The packaged Windows app used unmodified MCC maps in isolated libraries, loaded materials, searched assets, switched workspaces three times, checked a nonblank thumbnail and searched **All map tags**. Pending rename lookup was tested in the browser fixture only.

| Milliseconds, 8e2996cb → 12a10464 | Blood Gulch | a10 (9 BSPs) |
|---|---:|---:|
| Open to material readiness | 7348 → 6041 | 18213 → 18397 |
| First visible preview after library access | 12 → 8 | 12 → 13 |
| First pistol / plasma rifle searches | 85 / 87 → 73 / 57 | 101 / 79 → 91 / 71 |
| Repeat pistol / plasma rifle searches | 85 / 82 → 65 / 49 | 83 / 83 → 70 / 70 |
| Median Map library and Level editor round trip | 1028 → 774 | 1244 → 1259 |

One run per build and map. First and repeat searches include two rendered frames. They count visible rows up to 150. Result counts, material totals and preview color counts matched. The a10 run did not demonstrate faster map loading or workspace switching. Its warm model search clears also took longer (37 / 36 → 78 / 62 ms). No OS cache flush or pixel comparison was performed.

Installed SHA-256 `a368c466ee9f98c4da32e346009d54e649c0fdc2a70006dd30c5841e01eb21a9`.

## Windows 8e2996cb · Firefight source recovery

In **Creator Studio → Game modes → Firefight**, if the actors match but the loadout references a missing weapon, use **Replace unavailable starting weapons**. Select the matching weapon, then **Use this source for existing rules**. Review the loadout and save. The automated UI check verified the selector and Undo with focus on it. Replacement import and gameplay still need separate verification.

The installed Windows build passed the six-wave MCC a10 authoring and restart check below. SHA-256 `c9bbdb835fa466eebec255c178cd79430b1f91332d9e6a1a1f0e040080e968ad`. The native export and gameplay evidence below belongs to 4a919d8e.

## Windows 4a919d8e · Firefight wave planning

1. Import a map with AI actors. In **Firefight rules → Get enemies from**, choose that map and select **Create custom waves**.
2. Set **Waves per round**, **Rounds per set** and **Sets**. Press Tab to commit each number. Six waves, two rounds and two sets play 24 waves. Score and difficulty continue across sets. Endless mode repeats without a final set.
3. In each wave choose **Enemy type** and **Quantity**. Add another group for a mixed wave. Leave the faction on the actor default unless you want to override its team. A friendly survivor can prevent the wave from clearing. Choose the spawn locations and check the population against **Maximum alive**.
4. **Add wave** starts with the last lineup. Duplicate preserves boss and score settings too. Use the arrows to move a wave. Reducing the wave count trims the end of the list. Undo restores it. A boss label alone does not change the actor.
5. Select **Validate rules & actors**, then **Preview waves → Preview rule sequence**. Check the first eight waves or fewer. Save with **Ctrl+S**. Reopen the project to continue editing.
6. For native solo, use **Use solo native rules** before final tuning. Check the resulting values. It supports a finite schedule of up to 32 waves per round and 32 total rounds, eight groups per wave and 32 simultaneous enemies. Groups spawn together. Interval queues, endless play, scaling, revives and automatic resupply are simulation settings. Native solo has one life. After an edit, prepare the round again and rebuild before playtesting.

**Move several enemy groups together.** In **Firefight rules**, choose **Create custom waves** and set **Waves per round** to 2. Set each group’s **Spawn zone** to **Zone 1**. Under **AI spawn zones**, choose **+ Zone**, set its position, radius and facing, then use **Move assigned groups** on Zone 1 and choose **Zone 2**. One Undo takes both groups back. Reassign groups before removing their zone. Choose **Validate rules & actors** and Save.

Installed f8367908 · Firefight rules with MCC a10 actors. Two enemy groups across two waves moved together from zone 1 to zone 2. Undo restored both original assignments and Redo moved both back. Deletion was disabled while assigned. Rule and actor validation passed. Save, full editor restart and native project reopen retained both references, position (1.25, −2.5, 0.25), radius 1.5, facing 90° and enabled state. This verifies authoring and persistence only. Native spawn behavior and round progression remain separate. The **firefight-zones** check used source SHA-256 `08cd04eb76fbd61e57016fb592d95491905c61e021702a45e1359a4551abe15b` before and after. Guarded time was 19.459 seconds with 3,114 MiB peak job commit and 114,543,995 bytes of peak logical temporary output. The isolated workspace was removed.

Packaged Windows check with MCC a10 actors passed six waves, two rounds per set and two sets, independent group edits, ordering, Undo/Redo, preview event paging, Save and reopen after restart. This checks the plan, not 24 waves of gameplay.

**Native verification** · In an existing isolated solo fixture, **Creator Studio → Game modes → Map mode → Firefight** changed the two group quantities from 2/1 to 1/2, set wave one to Covenant and wave two to 150% scoring. **Save mode → Use solo native rules → Prepare native solo round**, Undo/Redo, Save, restart and **Level editor → Build map** produced Relay Sweep. Independent extraction confirmed both quantities. Changing the second quantity to 3 blocked compilation before any tools ran and kept the previous map intact. Undo restored 2.

- MCC13 map SHA-256 `90df8919b9f6907fb6282a44890d0a23bbd92211b21f5b52d1dacaa05c66bb6d`
- Mode receipt SHA-256 `4f42380029dd548109091a3b58ecf9fe71991741fb53ccb7b03d82de2d7d346c`
- Private Forerunner D3D11 local co-op, extra spawns off. No actors through tick 60, one active host actor by tick 90. Automated player had no kill at tick 960. Still check wave clearance, two enemies in wave two, victory and remote peer agreement. This temporary fixture was disposed.

## Windows 857582a6 · Finding tags and assets

- In **Tag editor → Search tags**, enter a path, part of a name or a class. Either slash style works. Large classes show 100 entries at a time. Use the range selector to jump to a page or the arrows to step through it. Hover over an entry for its full path. If nothing matches, **Clear search and class filter** resets both filters.
- In **Level editor → Asset Library**, choose **All map tags** for the complete list. Choose one map to narrow the search or **All sources** to include other maps. **Next assets** advances through loaded tags in groups of 150. The separate results from unopened maps update as indexing progresses. Preview size applies to thumbnail views.
- **Scan now** retries a failed external map connection immediately. Working connections still check every two seconds.

**Windows check.** Build Latest.bat installed `857582a666061aea87ae4433af28b004c8c65ce1`. GuiltySpark.exe SHA-256 `c088836ca9b2dfd7dc608d396938f4665b1f4e43fda93e67e386b57de5463759`. The packaged app loaded both owned maps, displayed nonblank asset previews, performed eight search/clear operations and returned from Map library to Level editor three times per map.

| Single run per build | Background index searches | Material readiness | Search and clear on Latest |
|---|---:|---:|---:|
| CE Blood Gulch | 10 → 3 | 5.18 → 5.26 s | 13–30 ms |
| MCC A10 | 25 → 6 | 17.96 → 18.02 s | 26–49 ms |

The comparison starts at 12db50eb, which already includes tag paging. Background work fell without a measurable overall load or workspace switching improvement. In the separate 4,000-match browser fixture, time from search entry through two animation frames fell from 1,045 to 63 ms for a broad match and from 791 to 46 ms for one result. Synthetic timings do not predict desktop frame rates.

## Windows a941e374

**Place a linked teleporter in a multiplayer room.** Follow [the blank-room walkthrough](#from-a-blank-room-to-a-private-team-king-match) through the first hill. In **Creator Studio → Game modes → Rules → Forerunner Conquest → Place hills in Level Editor**, choose **Add linked teleporter pair**. Click for automatic placement or drag to set the entrance. In the test, Ctrl+Z removed the pair and Ctrl+Y restored it. Repeat **Place hills in Level Editor** for the second hill, then finish the walkthrough and [check the export](#check-your-export-before-sharing).

Spark tries four directions for an exit four world units away. Both ends need clear space away from other teleporter markers. On a crowded or sloped floor, drag onto an open patch or reposition an existing pair. Four-corner hills need a clear 5 × 5 area. These placement checks sample the room and solids. After moving either marker, verify the floor, overhead clearance and direction of travel in game.

**Packaged Windows check.** Build Latest.bat installed `a941e374aac74da5e48168ced787ff326fce872e`. Save and reopen preserved channel 0 with two endpoints four units apart, two hills, four player starts and the unlock rule. Native compilation, reviewed export and offline D3D11 Team King playback passed. Twelve movement samples reached tick 420 with full health. The sampled desktop VRAM drop peaked at 583 MiB. The automated player did not demonstrate teleporter traversal. Check entry, safe arrival and no immediate return loop in game. Guest synchronization and physical VR remain open.

| Run identity | SHA-256 |
|---|---|
| GuiltySpark.exe | `39bb1fefbbbd650c70a20e97562c6090abfbd54e721b7a32687c3da5e5cbf22b` |
| Forerunner | `a5ccf6649dcd910e890174fc9ac4e8d8a0049628e28f0e14b45a84b7804c1fe7` |
| MCC cache | `bc5c4432b7bcac2eb6851191661cd62d07b160f034107f930960108498f2ae55` |
| Mode | `b4d5974912e96c233f15357fd6f33944924f580157b08e2e388108606f25b0ab` |
| ZIP | `849d60164e7de71452ef92a1f7cea42738a91a435d581829791d2a877a7c6c59` |
| Frame | `47d4ea1d7400a13cb8f75e0de157e8419c44aaa651d1c910abd31b1b0c230298` |

## Windows 69afcc1e

**Build Latest.bat** installed `69afcc1e9ddb8ad873cffcf3ad62adf1a8cc2121`. The executable matched the completed startup manifest. This private creator build passed the blank-room workflow below with the optional Forerunner check enabled. Automation drove the packaged app, then staged the exported pair for an offline D3D11 Team King match with automated player input. Twelve position samples showed movement and full health at tick 420. The run did not exercise a menu launch, hill capture or peer synchronization.

| Run identity | SHA-256 |
|---|---|
| GuiltySpark.exe | `4a5a2e62728630ea79da90546e04ee2a61baccd2432e3f95d3140c262f543b31` |
| Forerunner | `a5ccf6649dcd910e890174fc9ac4e8d8a0049628e28f0e14b45a84b7804c1fe7` |
| MCC cache | `a09cc91650f3417eaca03c58b5fdb355b762a0672a8185efd243442d304c5303` |
| Mode | `c29594f89e4dc49f82c1a6f0ab907d2833fa3ff9193018b8da97f9a45e4bd260` |
| Mod ZIP | `d778bc078675c25cf1703dbd5e4875ed0af9ff5b23ee6b3e23bb137af582872b` |
| Frame | `b9ce6f0ddbdbe10ba725852507b00d90818e5296e462dca111c3e62161282bae` |

### Check your export before sharing

1. In **Settings & tools → Forerunner → Runtime folders…**, choose the **Saved engine profile** for your installed build. Use **Inspect registration → Read Forerunner capabilities → Review and save this Forerunner build**. Review again if the executable changes. The desktop acceptance run used a preconfigured test profile. The profile controls were exercised separately with a simulated runtime.
2. Follow the room steps below through **Build map**. In **Build & playtest → Export map or share…**, select the destination matching the compiled cache. Enable **Check with Forerunner on export**, then choose **Create mod ZIP**. The checkbox appears for an active reviewed profile advertising the map checker. If missing, check the selected profile and its reported capabilities.
3. Look for **Forerunner accepted the exported map and mode**. A rejection leaves the export intact. Resolve the reported mismatch, rebuild if the source changed, and check again before sharing. This checks the local pair. Test installation on a recipient separately.
4. In **Online → Host game**, the OpenCE host setup lists **Playlist game type → Team King** among 17 variants. For a host started inside the game, also choose Team King there. The playlist selector was checked in the UI test. Network play remains open.

### Windows search and viewport checks

On Windows build `4f00be07`, Ctrl+K listed all 75 supported task titles. The desktop sweep inspected 77 guides and followed available launch buttons. The Asset Library first row fit eight tested sizes from 800 × 600 to 3840 × 2160. A separate compact browser check covered the finder at 480 × 560. These checks cover navigation and layout only.

Radeon integrated graphics, milliseconds. Each cell shows one baseline run on d79d3483 followed by two runs on 4f00be07. Search is the median of eight changes measured through two frames. Return is the median of four switches back to the viewport.

| Map | First draw | Grid toggle completed | First thumbnail | Search | Return |
| --- | --- | --- | --- | --- | --- |
| Blood Gulch | 606 → 602 / 578 | 2386 → 3238 / 2420 | 2055 → 2968 / 1961 | 64 → 54 / 66.5 | 235 → 234.5 / 233.5 |
| A10 | 2303 → 2341 / 2193 | 4217 → 4460 / 4166 | 4525 → 4788 / 4228 | 89 → 89.5 / 81.5 | 458.5 → 437.5 / 444 |

The 200 ms first-draw target remains open. Thumbnail and interaction times varied between runs.

### Move around and align objects in VR

Open **Level editor → Enter VR editing**. Point and press the trigger to select. Grip recalls the tools. Fly with the left stick. Use the right stick vertically for height and horizontally for a 30° turn. Center it before turning again.

- Select an object in the world or the **World Outliner**. Open **World Outliner → Go to selection** to move near it. **Return to view** restores the previous rig position. This is editor travel and does not check player clearance.
- In **Properties**, cycle **Axis**, choose **Step**, then use **Nudge −** or **Nudge +**. Position steps are 0.01, 0.1 and 0.5 world units. Rotation steps are 1°, 5° and 15°. Full rotation includes yaw, pitch and roll. Player starts have yaw only.
- To line up two objects, select the one to change. Open **World Outliner**, cycle **Axis**, choose **Match** for that axis and pick the reference object. Only that coordinate or angle is copied. Choose **Cancel match** to stop.
- Wait for **Project saved** before the next action. Undo and Redo use the desktop project history.

Windows Latest `d79d3483` used simulated controller poses in the packaged editor with real project storage on AMD integrated graphics. A new room passed visit and return, one-degree pitch, Save, Undo, Redo and process restart. Separate browser simulations covered axis matching, terrain rotation and sculpting, campaign edits, multiplayer starts and a BSP portal. Physical motion, snap turning and headset playtesting remain unverified.

### Set up multiplayer starts in VR

On a QuickForge multiplayer project use **Level editor → Enter VR editing → Asset Library**. Choose **Gameplay → Player start** and point at a clear floor to place it. Open **Properties** and choose **Red** or **Blue** for **Team**. Use **Next field** or **Previous field** to find a mode, then **Enable** or **Disable**. Keep at least one mode enabled. For a King match, include King starts for both teams.

In **Asset Library → Objectives**, place a **Four-corner hill** or **Teleporter pair**. Check all corners and both ends against the floor and walls. Undo and move the placement if necessary. Save before leaving. Simulated controller rays exercised placement, team and filter changes, Undo, Redo and Save. Physical controller tracking, legibility and headset comfort still require a headset.

### Two-page lighting verification

Follow [Bake several native pages in one build](#bake-several-native-pages-in-one-build). On Windows Spark `57be9355`, both 256 × 256 Prisoner pages were previewed (949 and 939 ms), accepted with 80% original lighting, saved, reopened and built into CE609 cache `b7ae2158284af0eff2c3f9467ec803209d9c92d0ef820dcb70510784aa070c86`. The original bitmap stayed intact. Forerunner `a5ccf6649dcd910e890174fc9ac4e8d8a0049628e28f0e14b45a84b7804c1fe7` rendered the result on D3D11, Vulkan and OpenGL. Decoded pages `e5c50451-0` and `e5c50451-1` matched the compiled RGB565 values on each backend (393,216 comparisons, zero differences). This verifies transfer on this fixture. New UV layouts, broader shader coverage and artistic lighting quality need separate checks.

### External checks for these workflows

- On a second machine, install the ZIP and join Team King. Compare locked hill scoring before and after red captures hill 0. Rejoin and compare both clients.
- With a headset, check the start and objective steps above, controller aiming and readability. Reopen the saved project on desktop and compare the results.

## From a blank room to a private Team King match

Earlier run on Windows Latest `2761cb1cf597c72faad2ab33706c51fa8836802e`. The packaged desktop run used an isolated profile with the installed H1A Editing Kit, matching editable tags and Invader already configured. Use the MCC target here. The CE room also passed Save and reopen on 98b2cbec.

1. In **Map library → Create a map**, choose Steam MCC / Halo 1 and the custom blank template. Name the project and choose **Create editable map**.
2. In **Level editor → BSP Workshop → Start with one room**, open **Halo material paths & player starts**. Set **Halo sky tag** to `levels/test/bloodgulch/bloodgulch` with matching kit tags. Choose **Place 4 player starts in room**. Ctrl+Z and Ctrl+Y undo and redo placement. Save with Ctrl+S.
3. In **Creator Studio → Game modes**, change **Map mode** to **King of the Hill**. Choose **Allow this mode at 4 starts**. This preserves Slayer. Locked starts and starts with four filters are skipped. Review individual starts in the Level Editor Inspector when needed.
4. Under **Rules → Forerunner Conquest**, click **Place hills in Level Editor → Add four-corner hill**. Return to Game modes and repeat once. Clicks look for separate positions using room geometry. Drag for a specific position. Check the corners and floor yourself on uneven terrain.
5. Choose **Enable Conquest → Alternate red and blue starts**. This updates the team for every mode sharing these starts. The build checks for a King start on each team.
6. In **Logic / Events → Add sequence**, set **When** to **Conquest signal** and select **Hill 0 · Red owns**. Set step 1 to **Lock or unlock hill**, choose hill 1, leave **Hill 1 starts locked (all sequences)** checked and choose **Unlock hill**. The starting state is shared across rules for that hill. Keep **Once** checked for a permanent unlock.
7. Save, reopen from **Map library**, and check the sequence. Choose **Build & playtest → Build map**. After validation, use **Export map or share → Create mod ZIP** with MCC selected. Use **Team King** in a compatible Forerunner host. Exporting a mode file does not choose the match variant.

The initial map compiled with Slayer-only starts but no player positions appeared in Team King. With both filters and alternating teams, the exported cache and mode passed Forerunner validation. Private D3D11 playback recorded 14 position samples, movement and full health at tick 420. The harness staged the pair and supplied local player input. It did not test a menu launch, second player, capture, unlock or network replication. The observed whole-desktop free VRAM drop peaked at 577 MiB for this run. QA disposed of its scratch files.

| Run identity | SHA-256 |
|---|---|
| GuiltySpark.exe | `0275cf953b5c77ed4dc94e12639a56cb42117e4f67075b11491483e3b310a575` |
| Forerunner | `a5ccf6649dcd910e890174fc9ac4e8d8a0049628e28f0e14b45a84b7804c1fe7` |
| MCC cache | `b95e6bc1036cb2a799bbbb55fe2c32acfaeca0595eed2ec7bbe384ca837edff5` |
| Mode | `927596bce585f963c24699a0b4310bab2c4367985e816c1c675fbc5524418b28` |
| ZIP | `1dec84ec7b0e7b812139ec8a1e0c1c10a4392050498e4eb3954ebb33c7677230` |
| Frame | `7d45fc03892e3f9240ab2998cb32b2eac47e56e13ade670f71330ddc901a6c25` |

**Remaining acceptance for this workflow** — With a second client, verify that hill 1 cannot score before red captures hill 0, then check that both players see it unlock and score. Rejoin and verify state. A physical VR session is separate from this desktop check.

## Indexed weapon from a second edition

Verified on Windows Latest b315e441 and 477d1b1a. The test profile supplied editable CE Longest, the matching tags and Invader. MCC Blood Gulch was indexed and unopened.

1. In **Build & playtest**, select **Use this target** for the configured CE target. For the known stock validation failure only, use **Stock CE source recovery → Review known CE corrections → Create separate corrected CE tagset → Use corrected source for this CE target**. Review what changes before accepting. Save with Ctrl+S.
2. In **Level editor → Asset Library**, choose **All sources** and set **Browse indexed maps by location** to **MCC Halo 1**. Choose **Weapons**. Enter `weapons/pistol/pistol` in **Search loaded assets**. Drag the Blood Gulch result onto the map.
3. Save and reopen the project from **Map library**. Check that the placed weapon returns. In **Build & playtest**, choose **Build for Chupathingy**.
4. To make a private archive, use **Online → Browse games → Share this project’s build**. Set **Map export runtime** to **OpenCE** and choose **Create mod ZIP**.

If a drop fails, correct the reported resource or source problem and use **Retry** to repeat preparation at the original position. Dismiss cancels the pending drop. Review any offered legacy melee correction before using it. These recovery paths passed browser tests. The packaged run exercised successful import.

On 477d1b1a the placement retained 252 staged files and its source binding across reload. The compiled cache contained the imported weapon. A private Forerunner D3D11 run rendered the map. The harness launched the game and reimported the ZIP under the same profile. The cache hash matched. Pickup, firing, recipient installation and other donor combinations remain unverified.

| Private run | SHA-256 |
|---|---|
| Spark 477d1b1a | `d981d83985025254f06b6642f9f43748a4be519d75906c8806b127d9a5f61309` |
| Blood Gulch | `1b712ba7e0f634716f55cd7c840737ab2aa9dd9ae17c1bb161a158e7c4e6b102` |
| Longest CE cache | `88b98f97a4bab7399fa979a873f180a84f10258705c490f8c94048cc373b24ea` |
| Forerunner | `98ca1c1e3d0f15cff86697290c3d2e4c4f3848dbbf97413659c5b822e74a9946` |
| D3D11 frame | `bdcb14750d3af29bb05d2881460e14502284a1058249ade828a8ad6f2e2e96b8` |
| Export | `eac4d61dbec3e2079984c18305aea1e8b5a1d6258081834c3c3fc23573665e1b` |

## Conquest rule setup

Editor and native generation checks on 477d1b1a. See the newer Team King check above for single-client gameplay. Two-client scoring remains open.

1. Use an editable multiplayer scenario with an empty device group table. In **Creator Studio → Game modes**, set **Map mode** to King of the Hill. Under **Rules → Forerunner Conquest**, use **Place hills in Level Editor**. Give each hill its own ID from 0 to 15. Use two to five separate hills with three to eight corners each.
2. Return to **Rules → Enable Conquest**. In **Logic / Events → Add sequence**, set **When** to **Conquest signal**. Pick a hill or team signal and configure the sequence action. Save with Ctrl+S.
3. Progress triggers at or above the percentage. Tickets trigger at or below it. Use ownership for a completed capture because progress resets at phase changes. Turn off **Once** for a rule that should fire again after its condition clears.
4. Change or remove dependent rules before removing the marker. Host Team King on a compatible Forerunner build. The exported multiplayer requirements identify the needed outputs but do not select the host mode.

## Find assets across installed maps, December 18

Latest faa23f1c Windows SHA-256 c255b5d90cf73bb72f9114e19e22133857fd66696b7ee21a4a31f99e6cdc5d08.

1. Open CE Longest in Level editor → Asset Library. Keep All sources selected. Under Assets in other maps, set Browse indexed maps by location to MCC Halo 1.
2. Search for weapons/pistol/pistol or weapons\pistol\pistol. Click the Blood Gulch result to load its assets. Packaged QA verified the selected source against the MCC cache SHA-256 and checked both original files were unchanged.
3. If indexing fails, Retry search requests a fresh inventory while retaining the query. A simulated index failure and recovery passed. Dragging an indexed result requests dependency preparation for a supported destination. Loading a source alone does not prove its assets can compile in a different edition.

## Inspector to native replacement, December 18

On 83e161b7 use the Longest source setup below. In Level editor select a metal flat generic surface. Open Inspector → Details → Textures & materials → Choose or drop image. Choose a DDS, then Replace artwork in native build → Review viewport image → Accept as new source revision. Save, reopen and use Build CE working tag edits as below.

The packaged Inspector run produced the identical cache hash as the Tag editor route. Forerunner Vulkan decoded 65,536 matching magenta pixels and showed the replacement in a private offline match with up to 23,905 matching frame pixels. The test harness supplied the source profile, extraction and game launch. The shared bitmap affects all surfaces using it.

## Native replacement on Custom Edition, December 18

Windows Latest 83e161b7, executable SHA-256 8190b42ce1a5d954602a911c7e9dbfa959eb94a1fd00dafbdb3e5e826af2cbb1.

1. Start with an imported CE Longest and a matching CE source target configured with Invader. The isolated test supplied the extracted tags and profile. In Build & playtest select Use this target and save. For the tested stock tags use Stock CE source recovery → Review known CE corrections → Create separate corrected CE tagset → Use corrected source for this CE target. Save and build for Chupathingy.
2. In Tag editor filter by the environment shader class and search for levels/b30/shaders/metal flat generic. Select the shader → Properties → Bitmap → Replace artwork in native build. Verify the shared target path. Choose or drop artwork accepts a compatible DDS top mip. The test used an opaque square DDS resized to 256 × 256. The replacement preserves the DXT5 layout with eight mipmaps.
3. Select Accept as new source revision, save and reopen from Map library. In Runtime and tool details select Build CE working tag edits. If compression would change the interpretation of visible colors, review the source alpha and target format. The validator rejects ambiguous blocks.
4. A private automated Forerunner D3D11 offline match loaded cache SHA-256 46d85eb22a54084b9deeacb4d85f8b69191587b134685112dd2afc83c0a3281c. Runtime SHA-256 15855bb2543e24291c25318d7aadadd837427e3c211072afcc4892a844208c0c. All 65,536 captured texture pixels matched the magenta test range. Twelve frames exceeded 500 matching pixels, peaking at 61,849. The test checked original cache and source bitmap hashes and discarded temporary files. Launch used the QA harness. See the Inspector Vulkan result above. Other bitmap formats need separate end-to-end verification.

## Reuse viewport artwork, December 18

Windows Latest 2139eb76, executable SHA-256 `6296c215dae0fd60e56543c3d4e6ddff5fda8b290e4acaf65e9f701b45358ecc`.

1. In Level editor, select a Warthog in the World Outliner. Open Inspector → Details → Textures & materials. Choose or drop image previews a local base texture. The preview lasts only in the editor.
2. Select Replace artwork in native build and check the bitmap path. Every material referencing that bitmap shares the replacement. Clear preview closes the review. This path through opening and clearing was verified on packaged MCC Blood Gulch.
3. With compatible MCC or Custom Edition working tags and a saved project, look for Review viewport image beside Choose or drop artwork. Use a still PNG, JPEG, WebP or supported DDS top mip up to 16 MiB with matching proportions. If no dimensions are available, check the working source and bitmap type before proceeding.
4. Review the proposal before Accept as new source revision. Save and use Build working tag edits. The focused browser test checked the converted DDS pixels and target sent for review. Native acceptance, rebuild and Forerunner rendering of this replacement remain open.

## Warm editor navigation, December 18

Windows Latest `319e2794` keeps an open Outliner and its markers with the warm editor. Opening the Monitor menu updates the navigation controls independently. Closing a map or retiring its graphics still releases the retained work.

Packaged desktop timings below measure a click to the second animation frame in milliseconds, in visit order. Each launch opened the original MCC map, waited for materials, filtered the Asset Library and cleared the search before three round trips. The menu column covers opening the Monitor from the editor.

| Map and build | Menu | Map Library | Level Editor |
| --- | --- | --- | --- |
| Pillar of Autumn, 54132ec9 | 73 / 78 / 76 | 273 / 220 / 74 | 209 / 235 / 246 |
| Pillar of Autumn, 319e2794 | 54 / 46 / 51 | 58 / 228 / 104 | 139 / 139 / 146 |
| Pillar of Autumn, 319e2794 fresh launch | 47 / 54 / 46 | 54 / 44 / 44 | 141 / 145 / 143 |
| Blood Gulch, 319e2794 | 34 / 18 / 29 | 44 / 36 / 36 | 65 / 62 / 66 |

Each updated run retained the earlier material and search counts and returned a nonblank thumbnail. One campaign visit still took 228 ms. WebView reported 218 ms in its click handler, including 11 ms of forced layout. The delay can occur after the first visit. These figures describe editor interaction and exclude test driver lookup time.

## Workspace switching, December 18

Windows Latest `54132ec9` passed the same packaged desktop route as `635bc934`. The shader checks stayed enabled. The thumbnail canvas now waits for parallel shader linking where supported. Each cell compares the median of three visits before and after the change.

| Original MCC map | Map Library click to second animation frame | Level Editor click to second animation frame | Automated round trip including menu actions |
| --- | ---: | ---: | ---: |
| Blood Gulch | 64 → 52 ms | 88 → 83 ms | 923 → 737 ms |
| Pillar of Autumn | 128 → 75 ms | 282 → 234 ms | 1,557 → 1,415 ms |

The first campaign Map Library switch took 303 ms, followed by 73 and 75 ms. These are local WebView timings. The automated round trip also includes locating controls and waiting for material readiness. Thumbnail shader log reads totaled 1,386.5 ms across 18 checks before and 5.6 ms across 13 checks afterward on the campaign run. Counts vary with the thumbnails in flight. Both runs preserved search counts and material counts. Each updated map produced a nonblank thumbnail after returning. This checks basic rendering, not pixel equivalence.

## Windows viewport performance, December 18

Installed revision `635bc934` passed the packaged desktop run with isolated imports of the original MCC maps. Open **Map Library → map card → Level Editor**, select the current map in **Asset Library**, search, clear, then switch to Map Library and back. Times include automated menu clicks. Readiness requires source shaders, an empty material queue and idle reflection and material loaders.

| Map | Ready | Shaders / lightmaps / details / cubes | Median of three workspace round trips |
| --- | ---: | --- | ---: |
| Blood Gulch | 6.13 s | 124 / 15 / 178 / 11 | 951 ms |
| Pillar of Autumn | 21.03 s | 171 / 309 / 277 / 14 | 2,039 ms |

The prior build `847166f9` loaded Blood Gulch in 8.90 s with identical material counts and an 821 ms median round trip. Map opening times are single samples. Navigation needs further profiling. The prior build rejected the campaign render stream. The updated reader returned 364,774 triangles across nine BSPs. Repeated searches returned 15 Warthog and 14 sniper results on Blood Gulch, 44 pistol and nine plasma rifle results on Pillar of Autumn. Clearing restored 150 first-page cards each time. These checks cover the editor only.

## Desktop creator checks, December 18

### Edit a shared numeric field in two maps

1. Open **Map library → Multi Map Batch Editing**. Drag a saved map card into the batch and drop another source map into the same area. Check that both are selected.
2. Under **Shared tag fields → Tag or field**, search for `weapons/pistol/pistol ready-time`. Choose **Ready time**, enter **1.5** in **New value** and choose **Review every map**. Check the current and proposed seconds for each map.
3. For a stock CE multiplayer conversion failing on the Warthog gunner grenade type, select **Repair stock CE vehicle tags** and review again. This optional Invader route checks the exact Warthog and Scorpion tags and lens bitmap in each copy. It changes seven fields and may affect gameplay. Leave it off for custom vehicle tags.
4. Choose **Build and verify batch**. Check each row for **verified**. **Open batch output** becomes available after all outputs pass. The batch creates local MCC copies and leaves the source projects untouched.

On Windows build `4048ec40`, CE Blood Gulch and Beaver Creek both compiled with the reviewed repairs. Numeric readback confirmed 1.5 seconds on both maps. Original SHA-256 values were unchanged. With repairs off, Blood Gulch reported the invalid grenade type and tag path, Beaver Creek showed **not built**, and Spark released no partial batch. The isolated outputs were cleaned up after testing. In-game timing and vehicle behavior remain unverified.

- **Map library → Multi Map Batch Editing → drop source maps → Maps → Search open maps**. On Windows build `95baf23f`, entering **MCC** found Wizard and **Custom Edition** found Beaver Creek before either tab loaded. Press Enter to open the first result. The search covers open and queued tabs. Use **Maps → Open saved project…** for other saved projects. Queueing maps from multiple editions does not establish support for a mixed-edition batch build.
- **Tag editor → edit a field → right-click the map tab → Move to another window**. On `3951acfc`, an unsaved Wizard pistol radius edit transferred with Undo/Redo history. Canceling either close prompt retained the edit. Save preserved it across reopening and Discard dropped a subsequent change. Twenty inspection and close cycles left no saved project copies. A direct edited cache export passed independent extraction and readback. This check did not launch the game.

Packaged Windows revision `3951acfc`

- **Asset workshop → Shape & paint → Paint mesh**. On a new CE multiplayer project, adjust the plow dimensions and use **Replace base texture** to choose a PNG. **Undo paint** and **Redo paint** cover strokes and texture changes within the current mesh. A fresh stroke clears redo. Check **Surface material** and **Collision preview → Collision thickness**, then choose **Apply shape & paint**. Use Ctrl+Z and Ctrl+Y for the applied project draft, then Ctrl+S. The test checked saved brush and base pixels, material and thickness, then reopened the draft after restart. This checks the draft only. Native attachment compilation and gameplay are separate.
- **Start here → OpenCE Flavors**. With a registered OpenCE installation, choose a flavor. Return with **Change Halo or tools** if setup is on its tools step. The selection survived application restart. Setup controls were checked at eight window sizes from 800 × 600 to 5120 × 1440.
- **Tools → Launch Halo tools…** opens the runtime picker. **Settings & tools → Storage & Cache** also supports searching for **Reusable preview cache** and pressing Enter to reveal the control. The desktop check covered navigation and control visibility without starting an external editor.

- **Level Editor → click terrain → Inspector → Terrain surface → Shared material → Browse replacement for base bitmap**. Choose **Asset Library → Replace shared material bitmap → Bitmap**. Every surface using the shader shares the change. Preview, undo, redo, save and reopen.
- **Build & playtest → Conversion & source setup → Repair stock CE vehicle tags**. Use only for the matching CE multiplayer vehicle errors with Invader MCC conversion, original CE resource maps, Invader Edit and Bludgeon. Leave off for normal builds. The opt-in resets three Warthog grenade fields, fixes a Scorpion headlight index and removes three invalid effect links in the extracted copy. All three tags and the lens bitmap must match. For custom tags, leave recovery off and fix the source instead. Choose **Save & convert to MCC → Open compiled map**.

Packaged `59925e0f` converted CE Blood Gulch with the shared **metal flat generic** base bitmap changed to **blood cliff rock**. Cache 13 SHA-256 `6d56a2e68f4227067aa13bf389ec01d0c85d6a52dbc6f528f91caf9408bcfe88` passed reopened shader identity, render and collision index counts, CRC, protection and stub checks. Original hash unchanged. The temporary test cache was discarded. In-game rendering and vehicle behavior were not tested.

- **Level Editor → BSP Connections → Plan connected tunnel → Make three-route seam**. With matching CE tags for Timberland and Sidewinder, select **Connection route → High-ground route**, set **Tunnel width** to 4.5 and choose **Apply connection → Preview joined seam & clearance**. On `3c49ec3d` all three routes returned standing-player samples. Undo, Redo and reopening retained the plan. Vehicle traversal and in-game transitions remain unverified here.
- **Tag Browser → Materials → Inspect bitmap pixels & reflections**. Select an editable shader with a bitmap, then inspect its original pixels. For a cubemap, switch between the six faces. On `7030d3ff` the packaged MCC Blood Gulch check compared source pixels and exercised all faces. The same session checked collision geometry, animation playback and sound controls. Machinima camera keys and green-screen settings survived an application restart. Sound quality and video export require separate checks.

## Windows workflow checks, December 17

On packaged revision `3c49ec3d`, the following paths were exercised in an isolated desktop library.

- **Maps → Open saved project… → Saved projects** opens a project alongside current edits. Use **Ctrl+Shift+P → Open windows → Workspace in this window** to change workspaces. The File menu stayed clickable with several maps open. A second view of the same document was read-only while the original retained editing ownership.
- **Settings & tools → Interface Studio → Restore my saved workspace layout on launch**, then **View → Save arrangement**. The Studio arrangement restored both maps and their separate Undo histories after restart. Settings search and scroll restoration also passed. The Maps and Open work controls were checked at eight sizes from 800 × 600 through 5120 × 1440 and the Maps menu in fullscreen.
- With ChupathingyCE selected in Studio, **Runtime & Tools → More actions → Host** opens private dedicated server setup. This check stopped before launching a server.

Earlier checks in this pass used Blood Gulch. At `cf7c87ab`, **World Outliner → Vehicles → Selected properties** supported group movement and **Build & playtest → Build CE spatial copy** produced independently checked group and whole-map copies. Gameplay remains unverified. At `a8c75579`, **Asset Library → select the current map → search warthog → Vehicles** supported dragging a Warthog into the viewport, Undo, Redo, Save and reopen. First placement still took 15.2 seconds. Blender interchange and Workshop shape and paint passed separate project checks without a native game build.

**Lighting limitation.** Blood Gulch BSP 1, page 0 rejected the GPU preview at native 256 × 128 with overlapping coverage at texel (164, 11). No draft was applied. Other pages require their own checks.

## Earlier creator walkthroughs

Windows desktop, private checks on 0cb19bf1, 263cb6b1 and 0401894a. Use the monitor button at the upper left to switch workspaces. This guide distinguishes actions exercised in the packaged app from remaining acceptance gates. Work in a new project. Keep the original map, the editable project and any compiled output separate.

## Inspect a multiplayer map

Open **Map library**, choose the imported map and switch to **Level editor**. The desktop check used the original Halo Custom Edition Blood Gulch map imported into an isolated library through Spark's native importer. The map itself is a compiled cache. Opening it does not reconstruct its full editable source.

## Start from blank

In **Map library → Create a map**, name the project, choose **Halo Custom Edition** and **Custom Blank Project**, then **Create editable map**. Start with a simple enclosed space. A flat square alone does not seal a room or provide player starts.

## Build dependencies

For a playable rebuild you need a matching editing kit, a working copy of its editable tags and compatible tools. A folder containing only the kit executable and its compressed archive does not supply loose tags. Keep a CE project paired with CE-compatible tags. Do not point a CE build at unrelated MCC resources. Resolve missing dependencies before starting an expensive bake.

### Configure build folders and switch Halo versions

- **Default tools** — With no active map profile, choose **Build & playtest → Build tools → Editable Halo Tags**. Select the extracted folder containing `globals/globals.globals`, choose **Check folder**, then **Apply preferences**. A missing or invalid globals header leaves the previous preference intact. Use **Apply preferences with partial tags** only when you intentionally need a subset for editing. A valid header alone cannot establish build compatibility.
- **Map-specific tools** — In **Build & playtest → Engine build targets**, choose **Target runtime → Add runtime target**. The first profile becomes active. Adding another keeps the active selection. Click **Build tools** to open the selected profile's folders. Set **Authoring kit generation**, **Map Builder folder**, **Editable Halo Tags folder** and **Invader folder** for that runtime. Use **Ctrl+S** to save the map.

Desktop checks on Windows builds `c95c0ff4` and `cb87c0b2` covered correcting an invalid default path, an explicit partial tag folder, switching a new Custom Edition map to MCC, Undo/Redo, and retaining two profiles after restart. The default-folder check used a verified globals tag from the installed kit. These checks cover configuration and saving. They did not compile or launch a map.

## Build your first room

1. Switch to **Level editor → BSP Workshop → Start with one room**. Check that Room 1 appears in the source list. The empty space inside is playable air.
2. Select Room 1. Use **Move**, **Rotate** or **Scale** and the Top, Front and Side views to line up the volumes. The **Grid** sets the snap increment. Use **Source face** to target a wall or floor instead of the whole volume.
3. Open **Shapes** for additional pieces. The desktop check reached the flat square tool. Use **Objects & gameplay** to return to placing gameplay objects. Save with Ctrl+S.
4. A room can now be edited before player starts exist. Build preflight still requires at least four starts for an arena or one for a native solo scenario. A room with no start is intentionally unbuildable. Fix the reported issues before compiling.

### Compile and export a one-room MCC Slayer map

1. Choose **Map library → Create a map → Steam MCC / Halo 1 → Custom Blank Project → Create editable map**. This run used the installed H1A kit, a verified subset of its extracted tags, Invader and the default room materials.
2. In **Level editor → BSP Workshop**, choose **Start with one room**. Select the room and expand **Halo material paths & player starts**.
3. Set **Halo sky tag** to `levels/test/bloodgulch/bloodgulch` and press Tab. Choose **Place 4 player starts in room**. The button appears for a selected room when the map has no starts. Check the positions. If the floor is uneven or crowded, place starts manually in **Objects & gameplay → Inspector → Palette → Player start**.
4. Press **Ctrl+S** and confirm **Saved** in the bottom dock. Choose **Build & playtest → Build map**. After validation, open **Export map or share…** and choose **Create mod ZIP** with MCC selected.

Windows Latest `ba9f5ad2` passed sky and start Undo/Redo, saved history, native compilation and ZIP export through the desktop UI. The test harness staged the exported map and matching mode file in a private Forerunner session. D3D11 captured BSP 0 with 24 vertices and 12 triangles. Automated input moved the player through tick 450. This run did not test one-click launch, ZIP installation by another player, human interaction or visual lighting quality. The QA files were temporary.

| December 18 acceptance artifact | SHA-256 |
| --- | --- |
| First room MCC cache | `a9bf273a85fa4055c4d52f39109f6173cb3860e8c5cb0e5c71fbb26560c17ecf` |
| Multiplayer mode file | `681ca3a7906ca863cda8d98dcdfa4741c836ef8c4056717ea3a29c5f49efb306` |
| Local mod ZIP | `1f409e8d04f4ec812797252ca9ae3bbd51733afd092e08a5b5c4cbfa5852e1d9` |
| Forerunner executable | `56aac6af0ac4a1a16531ba6fbd43277ac0d4a30fe2869ed6591fc1067ceb1caf` |
| Frame 360 | `4cefbd5504f90216b95338edf62f6647024f27880fc98cddbcbc2d7719e9409d` |

## Build a room with a source shader and a working door rule

Windows Latest 9f73368b. The desktop test supplied a clean MCC project, owned B40 donor, matching H1A Editing Kit, editable tags and Invader in isolated storage. It selected a shader by path before including it. The separate CE lighting workflow below uses different inputs.

1. In **Level editor → BSP Workshop → Two rooms + corridor + ramp**, select **Corridor**. The test used Scale Y 0.3375 and Z 0.35. Switch to **Objects & gameplay → Build tools**. Select each of the four player starts and use **Inspector → Properties** to put them in playable space.
2. In **Asset library**, select the donor map and filter for doors. Drag **door small** onto the viewport. In **Inspector → Properties** set its position to (14, 0, 0) and Rotation Z to 0 for this layout.
3. With the door selected, click **Asset library → Trigger volume**. In **Inspector**, click **Cover both sides → Enter → Open**. Save with Ctrl+S. Ctrl+Z removes the link and Ctrl+Y restores it.
4. Return to **BSP Workshop → Room A → Halo material paths & player starts**. Set **Texture source map** to B40. Check that the shared material uses **b40_metal plate floor ext**, then click **Include shader & dependencies**. Confirm **Shader included**. All surfaces using this material share the edit. Undo and Redo restore the assignment and its binding together.
5. Save. Choose **Objects & gameplay → Build map**. If Tool asks for a shader type, check the named material and include its source dependencies. New imports avoid names that Tool truncates or reads as numbered permutations.

The compiled MCC cache contained the imported shader on BSP geometry, a manual door, a 6 × 3 × 3 trigger and two scripts. Invader reported no CRC mismatch. Closing and restarting Spark preserved the saved scene, imports, Undo position and current build. The source map hash was unchanged. This test used native radiosity.

### Private Windows acceptance on December 13

The installed app reached its workspace in 800 ms. The native build check took 43.3 seconds. The 221-second desktop run included setup, edits, compilation, a process restart and a private match. The harness invoked Spark’s export command to produce the credited ZIP and matching pair. It launched a private copy of the installed Forerunner at 640 × 480, 30 FPS. D3D11 captured creator_check BSP 0 with 98 vertices and 58 triangles. The player changed position through tick 450. Frame 360 passed bitmap size checks. This does not establish human door interaction, ZIP recipient installation or a one-click launch from the editor.

| Checked artifact | SHA-256 |
| --- | --- |
| Spark 9f73368b38fa7b416783dcf8741333fcadf454da | 519ed03554fa15c7023557fe4a5eb139d1942b37291f96e5dc794f8b1232bdb0 |
| Forerunner cfa90ebdc0 | 010e6a826fedcf44854268d8336f3599f614147557369c131ae93a96a41241f1 |
| MCC cache | 276a8074844da516d86f1434dacf681beb298735ea8afcfd2611befa37d5f706 |
| Mode | 562967468670a5be82d6a45b7ec3a0ba6ef96f7009dfe65c79e1b974b7e87849 |
| Private ZIP | 6997aca6f388ffb5f4d081dbbcca53681579b95891c2a9acdcc09119dabb492f |
| Frame 360 | bfaa5e52537a98bdd878b24a34868cf4439001a8530112975dd93fe9169aefba |

QA disposed of temporary build artifacts. The hashes identify the run. The ZIP was never published.

## Choose gameplay

In **Creator Studio → Game modes**, use **Map mode**. The checked blank project could change between King of the Hill, Firefight, Zombie Apocalypse and Campaign / scripted solo. These are starting rules. Changing the mode alone does not populate the level.

- **King of the Hill → Rules → Place hills in Level Editor** focuses the four-corner hill action. To use Forerunner Conquest, create two to five separate hills with distinct IDs and return to Rules. The desktop check confirmed the zero-hill warning. Capture, ticket scoring and replication still require team King in matching Forerunner clients.
- **Logic / Events** opens the event editor. **Extraction** opens Extraction objectives. On the blank project Spark asks for an Extraction map with authored regions before it can edit spawn pools. No crew or route is generated by selecting this tab.

### Author and preview Firefight waves

1. Import a campaign map with actor variants. On a new editable level, choose **Creator Studio → Game modes → Map mode → Firefight**.
2. Open **Firefight rules → Get enemies from**, select the imported map and choose **Create custom waves**. Use **Add wave** to add a wave. The arrow buttons move a wave earlier or later. **Duplicate wave and enemy groups** copies its settings so you can change the counts independently.
3. Choose **Validate rules & actors**. If a wave is empty, use **Add group** on that wave or undo the removal. Validate again after editing.
4. Choose **Preview waves → Preview rule sequence**. The default runs one round up to eight waves. Select a number for a shorter preview or to cross into another configured round. **Next events** and **Previous events** page through the event log in groups of 100. Save with **Ctrl+S**.

**Firefight and Zombie Apocalypse** share **Firefight rules**. Open **Wave timing** on any wave. Enter a time limit and a break in seconds. **Use default** links that value back to **Survival rules**. The native solo timer starts once the wave has spawned. The break applies only if another wave follows.

**Move a fight with its room.** In **BSP Workshop → Halo material paths & player starts**, set **Halo sky tag** to a valid tag from your source set. A blank sky blocks the round export. The installed check used `levels/test/bloodgulch/bloodgulch`. Select the room, then expand **Tunnel settings & saved volumes → Move, copy, join or save a set → Enemy spawn zones**. Choose **Select zones inside rooms** and check shared boundaries. Set **Move X** and **Turn °**, then choose **Apply to set**. Return to **Firefight rules** and check the wave’s **Spawn zone**. Use **Export native round sources** to review the result.

Installed f8367908 · firefight-room started a blank CE project with MCC a10 actors. After preparing a solo round, the creator moved one room +1 X and turned it 90°. Its zone moved from (4, 3, 0.25) to (−2, 4, 0.25) and turned from 45° to 135°. Undo/Redo restored the room, assignment and controller together. Save, full restart, reopened control and exported script binding matched. Source export only for this layout. The installed case used `node scripts/test-workspace-lifecycle-native.mjs --installed firefight-room`. The export reported JMS SHA-256 `c5a58d013b66309bfd5dbf9363feb2c1bde0cb9b6714723a389f5282d8c9a44d`. The independently read script SHA-256 was `57145f5dc6602aa1582f806e41ac461481ed6e3f7169bc6857b88dfa3bd94734`. The guarded run took 29.367 seconds with 3,957 MiB peak job commit and 122,740,940 logical bytes of temporary output at peak. The original actor map hash matched and the workspace was removed.

**[Reuse a room with live waves](#move-a-firefight-room-into-zombie-survival).** Pick which waves should use the copy before copying. Check the groups in Firefight rules. To reuse the room, choose **Save set with … zones**. Drop it into another Workshop map and expand a wave under **Enemy zones**. Choose a room zone for each group that should move. Unassigned new zones stay disabled. Select **Place with zones**. Use **Select last drop** to reposition the room with its items and zones. Zone edits refresh a previously prepared round if its script and prior rules still match. For a new round choose **Prepare native solo round**. If Spark reports a changed script, preserve it before regenerating. **Place shapes only** skips both zones and gameplay items.

**[Reuse a pickup and zone](#move-a-firefight-room-into-zombie-survival).** Door and switch transfer has separate source checks. Copy the room with its doors, switches and scheduled pickups using a Workshop saved set. Drop it in another editable Firefight or Zombie Survival level. Keep connections enabled and choose **New round** and **New wave** for each original event time. Each choice applies to all the copied events at that time. Select replacement tags if prompted. Choose **Place with items** and review **Map pickups** in the Wave timeline. The destination keeps its own enemies and wave plan.

**Logic / Events → When → Survival match ends**. [Victory pickup](#schedule-a-reward-for-a-later-set-and-another-for-victory) passed in private play. [Defeat and timeout](#open-an-exit-when-a-survival-wave-times-out) opened a door in private solo play. Choose **Victory after all rounds** to open an exit or release a pickup even if the number of waves changes. Choose **Defeat or timeout** for a separate failure action such as powering down a machine. Failure also includes a missing player or failed enemy spawn. These events run once. Prepare the native solo round before building. Use a numbered wave instead for a reward between fights.

**Firefight rules → Wave timeline → Doors and machines**. Installed scheduling and compilation passed. Physical passage is still unverified for a scheduled door. In an editable Firefight or Zombie Survival level, place a machine, then choose the wave that opens it. Change the round if needed. Filter by name to schedule several gates together. Machines move to their end position once. **No wave action** removes the schedule and keeps the starting settings. Use **Logic / Events** for switched doors or custom sequences. Prepare the native solo round and build to test.

**Firefight rules → Wave timeline → Map pickups**. In an editable Firefight or Zombie Survival map, place individual weapons or equipment from the Level Editor’s Asset Library. Choose when each appears, or search by name and assign all editable matches across pages in one edit. Choose **After wave**, then pick the round for that pickup. For all matching pickups choose the round first, then the wave. Each pickup appears once at its placed position. The timeline shows set and round together. In **Logic / Events → Survival wave cleared** the round number counts from the start of the entire plan. For example, with two rounds per set, round 3 starts set 2. Older events default to round 1. Move linked events before reducing the round count. Choose **Available from the start** to remove a release. Reassign supplies before deleting a linked wave. Use **Logic / Events** for custom sequences. Prepare the native solo round, Save and build. [Single wave-one release](#release-a-pickup-when-a-wave-clears) passed with a Zombie Survival shotgun. [Set 2, round 1](#schedule-a-reward-for-a-later-set-and-another-for-victory) also passed. Batch assignment remains unverified.

**Survival rules → Preview rules & supplies** controls spawn attempts, spawn pattern seed, revives, starting equipment and wave supplies for offline previews. **Use solo native rules** clears preview supplies, revives and scaling while keeping wave timings. Undo restores the previous rules. For native starting weapons use **Player loadout**.

Windows Latest 5553cdc7 passed separate Firefight and Zombie projects on AMD integrated graphics with the A10 actor catalog. Both checks added a room, duplicated a wave, recovered from a missing player start, exported solo sources, changed the first group from six to eight, prepared again and re-exported. The generated HaloScript contained 630 ticks for the 21-second limit and 135 ticks for the 4.5-second break. Restart restored both values. Undo and Redo restored and invalidated export readiness as expected. These checks stop at native source export. Cache compilation, in-game behavior, infection and multiplayer progression remain separate.

Windows build `e3153aaa` used the MCC a10 actor catalog. The desktop check covered duplication, independent counts, reordering, Undo/Redo, a blocked empty wave and recovery, two-, six- and eight-wave previews, event paging and reopening saved rules after restart. The source hash stayed unchanged. The simulator starts at wave one. It does not check actual spawn positions, AI navigation or game execution.

### Edit Firefight messages

In **Firefight rules**, enable **Native HUD: waves, team score and replay instructions** and open **Edit in-game messages**. Set the opening, wave directions, victory, defeat and timeout text. Clear a field to restore its automatic message. A custom wave message replaces the enemy count prompt. Round numbers and team scores remain automatic. Each message accepts up to 100 printable ASCII characters except % and =. Prepare the solo round again after editing.

Windows Latest `da75ed46` passed separate Firefight and Zombie Apocalypse checks on AMD integrated graphics. The desktop workflow saved and reopened custom prompts and timing, checked Undo/Redo and exported successive six- and eight-enemy revisions. The check compiled each exported HUD source with Invader and read back the opening, first wave, victory and automatic starting score from the resulting native tag. Complete map compilation and Forerunner gameplay were outside this check.

### Export a solo Firefight round

1. On a new Custom Edition level, open **Level editor → BSP Workshop → Start with one room**. Under **Halo material paths & player starts**, set **Halo sky tag** to a sky in your editable tags.
2. Follow steps 1–2 above to create custom waves. Choose **Use solo native rules**. Place the AI zone away from the player start and inside the room. The test used **AI zone 1 X** set to **3** in the default room.
3. Choose **Prepare native solo round**. In **Level editor → Objects & gameplay → Inspector → Palette**, place a **Player start**.
4. Return to **Firefight rules → Export native round sources**. Spark saves the project and shows the scenario plan path on success. If a placement error appears, fix the named start or zone. After editing rules, choose **Prepare native solo round** again before exporting.

Windows build `ced3c937` passed missing-start recovery, export with six enemies, and a second export with eight. Both geometry hashes matched their receipts. Both scenario plans contained commands and both scripts included the expected wave counts and startup routine. After restarting Spark and reopening through **Map library**, Undo and Redo restored the corresponding export availability. This check ended at source export. Native compilation still needs matching editable dependencies, and gameplay remains unverified for this round.

### Reconnect a Firefight actor map and import the loadout

1. Open **Firefight rules**. If the source map was only open for the previous session, drop the original map on **Drop an actor map here** beside **Get enemies from**. Spark adds it to the library. Matching content reconnects the existing waves. A different source needs explicit review.
2. Check the enemy in each wave. The MCC picker requires an actor definition and a unit. If an older wave uses a seat override, choose a replacement under **Replace unavailable wave actors** and apply the source. Review the loadout and prepare the round again after changing rules.
3. Choose **Import enemies** and **Import starting weapons** with Invader configured. Keep the original MCC installation available for its classic audio bank. Press **Ctrl+S**. The imported count covers the selected actors and weapons, including their dependencies under each import.
4. Choose **Export native round sources**, then **Build & playtest → Build map**. For a missing tag tree, open **Build tools** and select compatible editable tags containing `globals/globals.globals`. The MCC kit archive alone cannot supply a reviewed Custom Edition base tagset.

Windows build `30b6034a` was checked with MCC a10 and a new Custom Edition room. The desktop test dispatched the map drop through Spark's drop handler, imported the Captain and pistol, reopened the project after a second restart, verified both receipts and existing shader bindings, and exported the eight-actor round. Build checks correctly stopped at the missing Custom Edition tag tree. No playable cache or in-game behavior was verified for this round.

## Create a campaign objective

**Timed progression and scripted steps** — In **Creator Studio → Game modes → Map mode**, choose **Campaign / scripted solo**. Open **Mission director → Add beat**. Set **Trigger → Timer (automatic delay)** and enter **Delay (seconds)**. The generated script advances after that delay once the step starts. **Manually advanced** waits for another script to call the displayed function.

Removing a step can change the names of later manual callbacks. Check the old and new names before selecting **Remove and renumber**. **Cancel removal** preserves the existing sequence. Spark does not rewrite calls in external scripts. If you proceed, update the callers before rebuilding. On packaged Windows revision `18f00f99`, a 12-second delay followed by a manual step exercised cancellation, renumbering, deletion of the callback itself, ordinary timer removal, Undo/Redo and reopening after restart. This check covered editor state only.

1. Select **Campaign / scripted solo**. Open **Creator Studio → Mission director → Place mission area**.
2. Click **Trigger volume** in the Asset Library. In the Inspector's **Campaign objective** section choose **Use campaign starting loadout**, then **Add objective**.
3. Confirm the area now says **Used by**. Ctrl+Z restores Add objective. Ctrl+Y restores the link.
4. Select **Open Mission Director** and save with Ctrl+S. **Place AI encounters** returns to the level's encounter controls. **Cinematic timeline** and **Machinima** provide scene and rehearsal workspaces. Rehearsal does not run the mission in Halo.

## Light the room

1. In **Level editor → BSP Workshop → Halo material paths & player starts → Lighting & fog**, choose **Use environment preview**. Adjust ambient brightness and tint, sun color, brightness, bearing and elevation. The backdrop is a preview.
2. Check the message beside **Bake lighting & rebuild**. On the blank project the app requested an existing Halo sky tag. Use a sky from the matching editable tags and resolve missing material references. A source map can help preview textures without providing the editable dependencies.
3. **Bake quality** offers **Draft radiosity** and **Final radiosity**. Both selections were tested. The native bake requires a configured compatible Halo toolchain. Use Draft for a first check and reserve Final for reviewed geometry. The desktop run stopped before baking.

## Bake a CE lightmap with the GPU

Windows Latest 8b21e2c9 completed these steps on Longest. Start with an imported CE609 project and a matching editable CE tagset. The desktop check supplied the imported project, extracted tags and Invader paths automatically. You need the source dependencies and existing page UVs. Keep your original files separate.

1. In **Build & playtest > Engine build targets**, select the Chupathingy CE target with the matching tags and Invader. Click **Use this target** and save.
2. If Invader rejects the known stock CE gunner tag, open **Stock CE source recovery > Review known CE corrections**. Read the three corrections. They change undefined data. If acceptable, choose **Create separate corrected CE tagset > Use corrected source for this CE target**. Wait for the folder to change and save. Do not apply this to unknown tag versions.
3. Choose **Build for Chupathingy**. Wait for the source build to validate.
4. In **Level editor > Inspector > Scene > GPU lighting preview**, wait for materials. On Longest choose the first BSP, page 0 and **256 x 256**. For interiors, start with **Keep original lighting** at 80%. This retains most of the existing indoor light and shadows. Reduce it to see more of the edited sky lighting. Zero uses only direct light and ambient. If the slider is missing, wait for the original page to load. A replacement or a page borrowed from another runtime cannot supply this input. Click **Preview lightmap** to inspect the actual RGB image before compression.
5. Select **Review GPU lightmap in working tags**. Review the bitmap change. Choose **Accept as new source revision** and save with **Ctrl+S**. Reopen the saved project from **Map library**. Use native tag restore to reverse an accepted source edit. Project Undo covers separate project changes.
6. In **Runtime and tool details**, click **Build CE working tag edits**. Verify the new build. The acceptance run used a separate private Forerunner local match with CE resource files. A one-click transfer from this target was not tested.

**Page controls in Windows 53af09eb.** Choose the BSP and page first. A verified original texture supplies its native dimensions, including rectangular pages. The shadow setting changes the shadow texture independently. Fast uses 512 pixels per side, Standard uses 1024 and Fine uses 2048. On a compatible multi-page RGB565 lightmap, review one page at a time. Keep the working source revision for the next edit. When the page size or layout is unsupported, use **Bake lighting & rebuild**. For the later two-page runtime result, see the Prisoner run edca1b below.

**Prisoner native check.** Invader compiled a separate CE cache after the reviewed stock CE corrections. On extraction, page 1 matched the encoded test image and page 0 matched the original bytes. This check used deterministic image rows. The later edca1b run used actual GPU output and three Forerunner renderers.

**Limits.** The Longest check covers the original lighting blend, direct sun, shadows and ambient light on one existing single-page bitmap. Additional sky lights have a separate GPU shadow pass. A controlled red light produced the expected pixel in the browser test. That build predates the [additive lamp check](#bake-additive-lamps). It does not generate UVs. Blood Gulch listed 15 pages and reported unsupported materials. Lowering resolution cannot resolve unsupported materials. Use **Bake lighting & rebuild** with the matching native toolchain when eligible. Native radiosity has its own acceptance requirements.

**Windows Latest 8b21e2c9.** Longest preview took 1.19 seconds for 2,140 triangles across nine ranges. The packaged application saved, reopened and compiled the accepted edit. Invader extracted 794 RGB565 colors. All 65,536 pixels matched the OpenGL local match on Forerunner 998a0448f7. The previous flat ambient value went from 45,280 pixels to zero. Both versions had 19,071 black pixels. Forerunner confirmed all 131,072 bytes on D3D11 and Vulkan with the same map and runtime hashes. In the same corridor view, the median of per-pixel mean RGB rose from 5.33 to 35.33 out of 255. The walkway and doorway became visible. The earlier Vulkan and newer D3D11 captures used different builds, so this comparison only establishes legibility. The later two-page check covers Prisoner. Regional seams remain open. The original map and editable source bitmap retained their hashes.

| Private artifact | SHA-256 |
|---|---|
| Spark 8b21e2c9c4e33cecd50dc6a4845cfa562a006025 | 6ad41c0188fd8ea49059ff5df8650594e0ad530d14c559a2f9e9ec8748dda737 |
| Forerunner Windows | 8d3a6805295d5412be8a7668d725fdf19d6e6c3644953f835bf11561dc844ae9 |
| longest.map, stock CE multiplayer without a mode file | 9772a16daf3c426b6c3946e30aeec9de27520a10ac5017972ec7b34359e4bda5 |
| BSP 0, e4c50351-0, raw RGB565 | 760a88e78ed8796b842131838333f11dd6143e1f57d60ff7061ee4b153258fe3 |

**Earlier dark reference 0401894a.** Forerunner OpenGL, D3D11 and Vulkan loaded the compiled Longest BSP 0 in a local game. All 65,536 decoded pixels on page e4c50351-0 matched the extracted R5G6B5 image. D3D11 and Vulkan each recorded nine material references and the same decoded image. The captured gameplay frame is evidence of rendering, not an artistic quality review.

Both builds produced cache SHA256 `52fbb5359cb53b07f8d2f5ac45f65ca5c07ea68a6ec652b5da2e1c56abea618b`. The extracted pixel SHA256 was `c362b5a81617778de462831ee7bd7524e5efa36a8ad9aef2a8fbb61722c7e42a`. Forerunner executable SHA256 was `12a9ad61c3c70e11113768123285c06c5f6dd52e29d441aec6de8af332613f09`.

## Check a build

**Build & playtest → Build → Play with** selects the runtime for the Play Halo action. On supported source maps, **Build for** selects the output and tool profile. Select a saved profile or a setup option, confirm the kit and editable tags, and save. **Runtime & tools → Details → Check compatibility** shows one operation and its requirements at a time.

For Xbox maps, use **Check conversion routes → Find a Halo version**, check the desired versions, then choose **Inspect portability**. Comparison preserves the active build target. Use **Open a compatible source map** to start a native build.

**Build & playtest → Build** showed **Check conversion routes**, **Engine build targets** and **Choose source resources…** on Blood Gulch. Check the destination before acting. The default in the isolated profile offered MCC conversion even though the source was CE. Do not treat conversion as a CE rebuild. **Portability Lab** is separate. The build screen opening does not mean an output exists.

## Edit assets

- **Tag editor → Map source → All tag classes** lets you narrow the imported map to **Bitmap (bitm)** or **Animation graph (antr)**. Check the map name first. A shared definition can affect several placements. Replacement artwork and animation playback still need in-game review.
- **Asset workshop → Shape & paint** (checked on the immediately preceding c1d7fd10 build) edits a project mesh. Choose **Mesh**, change **Blade profile** and **Width**, then use **Paint mesh** and **Brush**. Check Undo before saving. Reopen the project and verify the paint before attempting a native build.

## Check the material on each side of a crossing

1. Choose **File → New → MegaWorld**. Pick two outdoor maps, choose **Blend outdoor terrain** under **Starting crossing**, and create the world.
2. In **Level editor**, choose **Material Lens** and click the ground on either side. Colors help locate surfaces, but two maps can share a color. Check the material path in **Inspector → Shared tag**. **Imported from** names the second map.
3. To try an opaque ground material on the crossing, select the **Preview on** button for that map. Review the join in **Construction**. Choose **Apply connection** after the terrain checks pass. Use **Undo** to revert the connection or **Save** to keep it. If the preview cannot use the texture coordinates, pick a different stretch of floor on the same side.
4. For the imported side, choose a texture layer to inspect its image. **Open source material** and **Open source bitmap** go to the separate source project. Changes there do not rewrite the copy used by this crossing. For an edited set of source tags, see [Connect maps](#connect-maps). Choose **Back to Textured** to see the level again.

For example, click the ice in Sidewinder and choose **Preview on** for Sidewinder. Applying it changes the imported half of the crossing. The Timberland half keeps its own material. This edit passed Save, Undo, Redo and reopen in Windows Latest `685e2a10`. That ice version was not compiled. The later Windows `10e54457` check used **metal flat generic** on the Sidewinder half and kept **timberland_ground** on the other half. It compiled and loaded in Forerunner. Crossing it on foot and by vehicle remains unverified.

If the preview warns that a landing covers a start, expand **Construction** and choose **Select spawn** in the warning. In **Inspector → Details → Transform**, set **Position Z** slightly above the floor height shown. Leave X and Y alone to keep the same starting spot. Save and run **Preview joined seam & clearance** again. For example, the Timberland test used −21.22 above a floor at −21.248. Use the floor height for your own landing. If the warning names an imported spawn, adjust the landing and preview again.

For Custom Edition, choose the connected world’s editable tags and compatible tools in **Project setup → Map tools & tags → Engine build targets**. For supported stock maps, review the suggested corrections and use the separate corrected copy. Choose **Build & playtest** and build for the selected target. Check the compiled map before sharing.

### Walk or drive a connection from either end

These controls are in source and await Windows verification. Installed 10e54457 still starts the match at regular map spawns.

1. Go to **Construction → BSP Connections**. Choose **Preview joined seam & clearance**. If the landing covers a player start, choose **Lift spawn onto landing** and preview again. **Undo** reverses the lift. For an imported start, adjust the landing instead. Choose **Apply connection**.
2. In a merged Custom Edition multiplayer world, open **Level editor** or **Build & playtest**. Connect Forerunner, select **Map default** and turn off pickup and vehicle counting. Next to **Play**, open **Map spawns**. **Toward** starts on the original side. **From** starts on the imported side.
3. To drive, select **Bring a Warthog**. Use a lane at least 6 units wide and 4 high with 6 straight units at the chosen end. Spark needs a clear, level parking area and an existing standard Warthog enabled by default in Slayer. If there is no room, try the other end or walk.
4. Choose **Play crossing**. Spark saves, reuses a matching verified build or compiles a new one. Build any external loose file edits first. Only the temporary solo copy moves the starts and optional vehicle.
5. Follow the middle of the route. If driving, take the driver’s seat, pause briefly, then use the same Warthog for the whole trip. Pause at the far end and return. **Crossing** shows progress from the game. Leaving the route, changing seats or respawning restarts the check.
6. Choose **Stop playtest** to discard the copy. Use **Map spawns → Play** to test the saved starts before sharing. Separate regional BSPs use their regular starts.

For a shared Custom Edition texture, **Inspector → Scene → Material previews** can now show the original image from the matching `bitmaps.map`. Connect the file when prompted. If you changed the native Bitmap, choose **Review Bitmap change** to inspect or reset that edit separately.

## Connect maps

1. Import compatible maps separately. The desktop test used Custom Edition Timberland as the base and Sidewinder as the donor. Invader extracted 69 donor dependency files during test setup. For that test, the editable donor folder was supplied. The connected CE build can now recover missing donor source when the folder is empty. This path needs Invader and the donor's original resource maps. The native check imported stock Timberland and Sidewinder, recovered the Sidewinder BSP and dependencies, inspected detail data and confirmed explicit source precedence. The packaged combined-map build remains pending.
2. To use an edited donor instead, open the donor in **Level editor → Tools → Project setup**. Select **Halo Custom Edition** under **New engine target runtime**, click **Add runtime target** and set **Editable Halo Tags folder** to the working donor tags. Choose **File → Save**.
3. Open the base in **Level editor → BSP Connections**. At narrow widths use the chain icon with that tooltip. Pick **BSP donor map → Sidewinder**, then **Plan connected tunnel → More route options → Make three-route seam**.
4. Set **Connection route → High-ground route** and adjust **Tunnel width**. The check used 4.5. Press Enter and **Apply connection**. Let validation finish before Ctrl+S. Ctrl+Z and Ctrl+Y removed and restored the plan.
5. Choose **Preview joined seam & clearance**. Review individual routes in **Preview details**. After a full restart the plan and source identities matched. The preview passed 200 primary, 221 infantry and 255 high-ground center samples. Native compilation, switches and vehicle traversal remain unverified.

## Script and rehearse

- **Creator Studio → Logic / Events** opens the rules editor. For a door, use **From trigger** and **To door / device** to select placed objects. Check **Enter → Open** and **Leave → Close** before **Add sequence**. These controls were visible. Native script execution remains open. **Export CE script pack** produces source for a matching scenario. A script pack alone cannot be launched as a map.
- **Creator Studio → Cinematic timeline** opens the scene editor. In **Machinima**, hold the right mouse button and use WASD to move the rehearsal camera. Q and E change elevation. Check the final timing in the compiled map.
- **Creator Studio → Mission director** on a recovered mission with squad bindings offers **Use this title and objective for the squad briefing**. Keep titles within 24 characters and objectives within 80. Use printable ASCII without percent signs. **Check briefing support** checks the registered runtime. A mismatch means you should verify the installed executable before exporting. This check was exercised in a browser fixture. A live briefing remains unverified.

## Preview animation and export a map copy

1. In **Tag editor**, search for **cyborg_mp** and filter to **Biped**. Select the model, open **Animation** and check **Native animation**. Pause, open **Materials**, then return to **Animation** and resume. The MCC Blood Gulch check found 16 clips and 19 bones.
2. For a supported numeric edit, change the value in **Properties** and leave the field. Check Ctrl+Z and Ctrl+Y. Under **Save a map copy**, select **Review save plan**. Proceed with **Save validated map copy** only when the plan says **Direct map copy**.
3. Under **Export map or share…**, choose the matching **Map export runtime** and **Export to mods folder**. If the desired edition is absent, check conversion compatibility in **Build & playtest**. Changing the filename cannot convert the format.
4. Invader independently read back the edited value and verified the exported cache checksum. The second export reused the same file. This path preserves the original map. It does not compile new geometry.

## Limits of this handoff

The desktop check opened **BSP Connections** on Blood Gulch and confirmed **Megaworld Atlas** in Workshop. It did not merge a world. The blank project did not expose regional flight stops, stores or squad bindings. There is no verified end-to-end walkthrough for those operations in this build. Do not substitute supply routes for passenger flights.

The saved room and campaign objective were read back from the native project. The test did not build a cache, launch Forerunner, validate cooperative or VR sessions, or exercise every mode. Do not distribute the test as a playable map.

## Owner review

1. In a disposable project, check the upper-left monitor on your display at your usual Windows scale, both restored and maximized.
2. Check that the saved project reopens with your intended materials, transforms and objectives before editing any original project.
3. Reserve gameplay sign-off until a native build is available. Compare lighting and movement in both directions, then test passenger pickup, mission text, inventory and return with a second player. Use the headset for physical interactions.

Keep this build private. Multi-page GPU writeback, broader runtime gameplay, passenger transportation, ZIP installation, multiplayer and VR are still open. No personal project or release folder needs to be replaced for this review.

## Editor and map checks

**Reclaim viewport space.** In **Level Editor > Inspector > Details**, open **Inspector drawer options** and enable **Collapse empty Details when docked**. Select a placed object, then choose **Deselect object**. Select another object in **World Outliner** to bring Details back. Use **Inspector size** in the same options to resize it. This option applies to the imported map view. Floating and detached Inspectors stay open.

**Windows e6c1f6c0.** Longest reopened with a saved 379-pixel Inspector setting, the collapse preference and a persistent thumbnail hit. The viewport loaded 61 shader textures, including 50 with multiple original levels. The window showed no document overflow at 900, 1280, 1920, 2560, 3440 and 3840 logical pixels. Windows and WebView scaling affect the content width. Both fullscreen drawers detached and returned. Physical cross-monitor movement remains a separate check.


- **Level editor > World Outliner**. Double-click a placed object to center the viewport. Checked docked and detached in Blood Gulch. Camera recording and VR retain control of their cameras.
- **Level editor > Asset Library > All sources > All locations**. Drag a compatible model or sound from an indexed map into the viewport. Spark opens the source on drop and checks dependencies. Click a result to browse its map. Choose **All map tags** and select the current map to see its full tag list. Selecting a loaded tag opens its source for editing. Tags such as bitmaps and shaders need a material or object assignment. If a source has no index, use **Browse sources** to open it directly.
- **Settings & tools > Interface Studio > Window > Menus & panels**. Reset glass restores the default blur. Use solid panels to remove transparency.
- **Forerunner Latest** keeps two Spark packages in `mcc_maps`. Choose `zombie_apocalypse_restored` for Zombie Apocalypse or `megaworld_19_extraction_supply` for Extraction. Keep each map with its matching `.spark-mode.json` file. Enhanced Kit was a separate Firefight test fixture and is unnecessary for either mode.

## Bake several native pages in one build

Verified on Windows Latest edcdd73a with Prisoner CE609. The automated session supplied the owned map, Invader and extracted source in an isolated library. Choose **Build & playtest → Engine build targets → Use this target** for the matching editable source. Save, resolve the stock CE corrections and **Build for Chupathingy**. Keep the original cache separate.

1. Open **Level Editor → Inspector → Scene → GPU lighting preview**. Choose **BSP 1 · Page 0**, native **256 × 256**, **Shadows · Standard** and **Keep original lighting 80%**.
2. Click **Preview lightmap → Review GPU lightmap in working tags → Accept as new source revision**. Check the page before accepting. A preview alone does not change the map.
3. Choose **Next page**. Check the page number and native size. Repeat the preview, review and acceptance for **Page 1**. The page selector also allows direct selection. Each page is reviewed separately.
4. Save with **Ctrl+S**. Reopen from **Map library**. In the bottom **Runtime and tool details** select **Build CE working tag edits** once. If UVs, materials or native dimensions are incompatible, inspect the displayed reason and use native radiosity where supported.

Run edca1b changed both 256 × 256 pages. The native rebuild kept both edits. The isolated test launched the compiled cache in private Forerunner sessions at 640 × 480 and 30 FPS. D3D11, Vulkan and OpenGL each loaded both pages with zero RGB565 differences and a complete frame. The test used automated input. It did not exercise the ordinary launch button or assess artistic quality. Sampled desktop VRAM peaked 822 MiB above baseline.

- Cache SHA-256 `b7ae2158284af0eff2c3f9467ec803209d9c92d0ef820dcb70510784aa070c86`
- Forerunner SHA-256 `f5619c4d0424113d742ed28eb1654dc444703e8d6a633ca926e6bc8666faae95`

## Prisoner native page check

Windows Latest 1968be06, run prisoner-light-62384a. After stock CE source recovery and an initial build, open **Level Editor > Inspector > Scene > GPU lighting preview**. Choose **BSP 1 · Page 1**, native 256 × 256, keep 80% original lighting, then **Preview lightmap > Review GPU lightmap in working tags > Accept as new source revision**. Save and reopen. In the bottom runtime details choose **Build CE working tag edits**. The harness supplied the owned source, configured Invader and launched a private Forerunner session.

Preview took 969 ms. Native readback preserved page 0 and changed page 1. Forerunner GL at 640×480 and 30 FPS matched all 65,536 page 1 texels (e5c50451-1) in cache 7fb5ccafa2194a8e47e673459e3e5c269f46758da789497057d31bd813d40fe8. Peak sampled desktop VRAM change was 449 MiB with a 223 MiB burst. The glass receives light without casting opaque shadows. Colored transmission, visual quality and other renderers remain unverified.

## Windows development workload limits

Spark and Forerunner reserve one intensive job at a time on the same Windows account. This applies to guarded development commands, not normal editing or unrelated applications. An admission refusal leaves Latest installed. Do not remove an existing lock or retry in a loop. Check the owner and its recorded processes before investigating an interrupted session.

| Resource | Before starting | While running |
|---|---|---|
| Free RAM and available commit | At least 8 GiB each | Stop below 5 GiB each |
| CPU builds and startup checks | No fixed VRAM reservation | RAM, commit, disk and sustained CPU checks continue |
| Rendering | Size the planned phase from observed desktop usage | Stop at exhaustion or if another interval at the current depletion rate would exhaust VRAM |
| Free disk on monitored volumes | At least 12 GiB and existing storage checks | Stop below 8 GiB |
| Utilization | A single high reading does not block admission | Stop after three consecutive readings at or above 90% CPU. Rendering and stress tests also count readings at or above 95% GPU. |

The following Windows QA estimates include one observed burst beyond the sampled peak. They are specific to the test workloads and do not define product hardware requirements.

* Prisoner editor through material selection (dfb122) used 769 MiB at peak plus a 326 MiB burst allowance per editor. SparkLink plans for three editors.
* Longest GL capture (71198a) dropped from 10,688 to 10,386 MiB free in one interval. The small capture allowance is 604 MiB in addition to the already open editor. The compiled 9772a16d page matched all 65,536 texels.
* Forerunner measured up to 140 MiB for 640×480 single-client playback. Spark allows another full peak for a burst. The 22-page Vulkan capture peaked at 491 MiB with a 353 MiB burst. Multi-page checks use this larger allowance. Functional captures use 640×480 at 30 FPS for multiple pages or when only the smaller budget fits.

These are sampled whole-desktop changes. Other applications can affect them. Two missed monitoring intervals also stop supervised work.

Admission also needs readable memory counters and NVIDIA GPU telemetry on Windows. Missing measurements pause work. The normal sample interval is five seconds. Desktop and Cargo commands have a 15-minute limit. Other guarded test sessions have a 10-minute limit. A pressure stop ends owned work and requires a fresh admission. No automatic heavy retry runs.

On December 13 the source-development run Ca2y19 stopped before batch validation completed. Its owner and both writer PIDs were gone. The next admitted workspace uses the existing managed recovery path. The earlier three-map retry has a completion marker but an incomplete receipt and a map, so preserve it for provenance review. The older Linux and passenger receipts were recovered without deleting project data. Spark and Forerunner refused one another's test leases. Disposable Windows processes verified job cleanup after success, failure, timeout and owner exit. These checks did not run a full game or build under pressure.
