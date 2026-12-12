# Edit where you are; publish through a verified route

Open an owned map in **Map library**. Use **Tag editor** for the class/tag tree or **Level editor** for the 3D map. Both views edit the same project and keep the original map separate. Switching tools keeps your draft, undo history and camera.

## A small compiled-map edit

1. Open an MCC Halo 1 map. In Tag editor, expand a class, select a tag and change an exposed supported field. For example, select `weapons/pistol/pistol` in Weapon and change Bounding radius.
2. Expand **Save a map copy** below the fields. The same control is in the object-tag drawer and Build & playtest.
3. Leave **Save method → Automatic**, choose the intended output runtime and select **Review save plan**. This saves the project draft, then shows its native intentions, available methods, tools, validation and recovery.
4. If **Direct map copy** is available, choose **Save validated map copy**. Spark writes a new owned output, fixes its MCC checksum using the reviewed Invader utility, checks every byte outside the planned cells, runs independent cache checks and reopens the output. It does not extract tags or run a compiler.
5. Choose **Open edited copy in a new tab**. The original tab retains its draft. The copy has its own source identity and project. A validated output still needs a matching-game load test before gameplay is accepted.

The first direct writer is deliberately specific: Windows, unextended/uncompressed MCC Halo 1 cache 13; internal object Bounding radius/Acceleration scale, weapon Ready time/Autoaim range, and supported existing scenery, vehicle, player-start and netgame-item transforms. Player starts and netgame items support yaw only. Imported-cache per-instance scale, reference replacement, new arrays/models, arbitrary BSP changes and other cache editions are not direct operations.

## Native source edits

Use **Complete native tag editing**, **Baboon**, or **Invader · native checks & reviewed edits** for compatible owned working tags. Dependencies & setup explains the matching kit and editable base tags. Accepted native edits become independent complete source revisions; they are not overwritten by cache regeneration.

The save plan can choose **Build working tags** for an accepted native revision, or **Extract & rebuild** for a compatible imported MCC cache with supported source edits and complete tools. The existing H1A Tool, dependency, integrity, source-identity and compilation checks remain authoritative. A pending cache edit is not silently omitted from a working-tag build. Manual method selection cannot bypass a blocker.

An external file with a valid payload CRC can still be semantically invalid. Spark keeps the stable-save, bounded content-audit, parser and reconciliation checks. Reports distinguish actual writer evidence from a known tool launch association. A valid serializer normalization is not automatically labeled corruption. [Native integrity and recovery](CONTINUATION_40_ENGINEERING.md), [tool behavior findings](COMPATIBLE_TOOLS.md).

### Duplicate a HUD element

On a map with a validated working-tag build, choose the HUD tag in **Tag editor → Properties → In-game HUD**. Select an existing element and choose **Duplicate element…**. For a weapon crosshair layer, choose **Duplicate crosshair layer…** to add a copy within the same crosshair group. Other supported nested rows can copy the parent and its children with **Duplicate parent element…**.

Review the copy, then choose **Accept as new source revision**. **Restore before-edit tag** takes you back to the preceding source. Save and use **Runtime & Tools → Build CE working tag edits** on a CE source project. Open the compiled map to inspect the new element.

### Preview a CE HUD meter

In **Tag editor → Properties → In-game HUD**, select the shield or health meter and enable **Preview meter state**. Move **Fill** to inspect its native bitmap mask and authored colors. For a CE weapon HUD, select a meter element and adjust the sample for that meter, such as **Loaded ammo** or **Heat**. **Show flash phase** is available where the meter supports it. Adjust the meter properties below the canvas to edit the tag. The fill slider and flash checkbox only change the preview.

Use **Original bitmap** to inspect the source image. The preview uses the selected element and the reference viewport, while a playtest shows timing and visibility in the game.

### Preview an ammunition counter or font

Open a CE weapon HUD and choose a number element under **Tag editor → Properties → In-game HUD**. Enter a **Counter value** and choose **Normal**, **Warning flash**, or **Disabled**. Enable **Zoomed** to inspect counters that appear only when zoomed. **All artwork** shows the counter with other source layers. **Open digit atlas** opens the map’s bound bitmap and spacing fields. The sample value, state and zoom only affect the preview.

In a CE **Font** tag or **HUD globals**, enter a **Font sample** to see native glyphs and line spacing. A stock font in `loc.map` uses the project’s verified resource. Resident font tags expose their native metrics and style references for editing.

### Reorder or remove a crosshair layer

Select a crosshair layer and open its native review. **Move layer earlier…**, **Move layer later…**, and **Remove layer…** prepare a separate source revision within that crosshair group. Review the change, accept it, save, and build the working tags. **Restore before-edit tag** recovers the preceding revision.

## Visual map edits

Select an object in the map or Objects drawer. Drag the rendered transform gizmo, or enter coordinates in Transform. Object tags opens in a drawer without replacing the viewport. Tag changes and dependency navigation use the same project as the full Tag editor.

For supported existing persistent placements in MCC 13, the save plan can publish a direct copy. For scenery moved in a multi-BSP map, use **Extract & rebuild** so the native compiler updates the object’s BSP membership. Save the project first to retain the transform and enable recovery. Adding objects, swapping models, importing custom meshes, editing BSP topology or applying preview atmosphere is a different operation. Source/compiler guards refuse unsupported publication. QuickForge source geometry and verified BSP assembly keep their existing build workflows, collision/portal checks and source preservation.

## Assets and audio

The Asset Library shows models and plays supported sounds from your maps. Choose a source map, search for an object, then drag it into the viewport or use **Add at view**. Spark brings along the native tags that object needs. For a Custom Edition or Chupathingy source build, select the complete editable tags for the destination map under **Engine build targets**. New compatible placements compile through that target. Save the project before sharing the validated build as a ZIP. The recipient needs a compatible runtime and any required Halo resource maps. Closed, material-assigned OBJ scenery also has a native model and collision workflow.

## Temporary edits in a running MCC session

Use **Level editor → Live mode → Game connection** in the official anti-cheat-disabled test environment. The installed executable/module must match the existing reviewed profile; build and load the matching scenario first. Bind a selected placement to an actual existing game object. Apply changed positions manually, or explicitly enable continuous bound updates.

Each update now uses a typed Smart Edit live plan. It binds the saved project, process/session, map identity, datum/tag identity, before position and desired position. It expires after ten seconds and rechecks the existing adapter's stationary/detached-object and readback gates. No direct-map save silently writes game memory.

Before/after positions and observed outcomes are appended to `live-edit-journal/<project-id>.jsonl` under Spark's data directory. The journal has a 32 MiB limit and refuses new attempts before it fills. A prepared entry with no observed outcome is unconfirmed. A final journal error is reported alongside the actual returned memory receipts. Move objects back or reload the original map to restore positions; disconnect does not restore them. Save/publish the authoring map separately for persistence. Spawning, live BSP replacement and game-peer replication are not granted by this route.

## Missing tools and unavailable routes

Direct copies need the separately installed reviewed Invader 0.55.0 CRC/info executables, not a loose-tag project or SDK. Select that Invader directory in **Settings → Dependencies & setup**. Other binary versions remain unavailable until reviewed. Tool downloads, where offered by the existing setup flow, retain their own explicit selection and verification.

Source routes also need the matching legal editing kit and complete editable tags. For MCC: Steam → Library → include Tools → **Halo: CE Mod Tools - MCC**. Configure it in Dependencies & setup; keep stock/SDK inputs preserved. A CE target is not an MCC cache writer, and a runtime name does not establish conversion support.

The route report tells you what is missing and which existing workflow applies. It never substitutes a placeholder model, strips an unknown field or labels a source export as a playable map. [Exact operation matrix](COMPATIBILITY_MATRIX.md).

## BSP Workshop

Choose **BSP Workshop** in the Level Editor toolbar. From a preserved map, the wizard creates a separate editable level and opens the Workshop. Use **BSP Connections** to work with the preserved map’s regions.

## Seat, weapon and holster markers

With working source selected, open the vehicle, biped or weapon in **Tag Editor → Properties** and use its model marker button. Choose the model permutation and marker, then set its attachment node, local offset and rotation. Existing native driver, passenger, gunner, muzzle, ejection and stock left-hand grip markers can be moved. Keep the vehicle seat label and matching animation graph when adjusting a seat anchor.

For a holstered weapon, add the hip or back socket to the body and the weapon mount to the world weapon model. Forerunner selects hip or back from the weapon’s native animation label and type. First-person weapon marker editing uses the referenced first-person model. In a Forerunner OpenXR build that supports authored sockets, turn on **Holster Draw** in VR settings. Reach toward the body socket and squeeze the weapon-hand grip. A stock model uses its usual shoulder or hip reach. The weapon-switch button still works.

To place a tracked reload point, open the weapon and choose **Edit first-person weapon markers → VR reload point**. Spark suggests the magazine node when the model has one. Choose **Move in preview** and drag an axis handle, or enter an offset from the attachment node. **Undo move** and **Redo move** step through viewport moves. **Reset draft** returns to the saved marker or the starting position for a new override.

For a supported Custom Edition solo project, open **VR setup**, select **Test physical reload**, and choose **Build & play in Forerunner VR**. Spark builds the saved working tags and starts a private test with the reviewed Forerunner runtime. If Forerunner asks for a player profile on first launch, create it in its menu. It opens the staged map once your profile is ready. Stock weapons use their default magazine location. Clear **Test physical reload** for the regular VR reload controls.

For a long gun, choose **VR support-hand grip** in the same marker editor. Choose its attachment node and move the contact point in the preview. Choose **Test two-handed grips** in Spark’s **VR setup**, or enable **Two Hands** in Forerunner’s VR settings. Forerunner supplies the default reload and support points when a compatible weapon has no override.

Choose **Test world grips** in Spark’s **VR setup**, or enable **World Grip** in Forerunner’s VR settings. Reach toward an offered vehicle seat or device and squeeze the weapon-hand grip. Halo still decides which interaction is available. The existing Action button and native vehicle controls remain available.

Use **Preview marker change → Accept → Save → Build working tag edits**. The native review’s **Restore** action recovers the preceding source revision. The same workflow applies to **Edit material light emission** on an environment shader. Set power and RGB, preview the change, then build. Re-bake lightmaps when changing baked illumination.

Use **Edit biped animations** on a biped’s Animation tab to open the existing clip and graph editor with that biped selected. Equipment’s existing acceleration scale controls how it responds to damage impulses. For dropped equipment, keep its matching collision and physics tags with the item. Inspect authored seats, pickup behavior, animation and holster placement in the target runtime after building.

## Creating a map in VR

Start a **VR Campaign** in QuickForge. Use **Objects & gameplay** and the perspective camera, then choose **Enter VR editing**. Point and press the trigger to choose a tool or a spot on the map. Squeeze to bring the panel back into view.

- **World Outliner** lists placed objects by category. Choose a row to select the same instance in the viewport. Use **Move**, **Properties**, or the turn controls on that selection.
- **Asset Library** groups loaded models, meshes, and sounds by map and type. Use **Clear library filters** in VR if the desktop search or filters restrict the list. Choose an item and point at a surface to place it. Load another donor through **Desktop workspaces → Home & first setup → Map library**.
- **Properties** changes the selected brush's size and material. On a terrain tile, choose **Raise**, **Lower**, **Flatten** or **Smooth**, then point at its top surface. The desktop brush radius and strength apply. Use **Undo** to reverse a stroke.
- For a new campaign, choose a stock enemy or an existing squad in **Asset Library** and point at a floor or gentle slope. If you are editing native encounter source for an existing map, start its placement in **AI encounters** on desktop and use **AI spawn point** in the headset.
- Place a **Trigger volume** from **Gameplay**. With it selected, choose **Mission** and set the starting loadout if prompted. **Add arrival** makes reaching the area an objective. **Finish here** ends the mission there. Use separate areas for each step. **Move earlier** and **Move later** respect script dependencies. **Prepare mission** attaches the current sequence to editable campaign source.
- **Save** stores the project. **Compile map** saves QuickForge and requests a native build. Check the result under **Desktop workspaces → Projects & Testing → Build & playtest**. The workspace opens the same build for the same map. A compatible editing kit and reviewed tags are required.
- **Play in Forerunner VR** uses the configured Forerunner profile on supported solo maps. Tracked overrides are optional. **Desktop workspaces** ends the headset session and opens your chosen workspace with the current project still open. Use it for tools such as advanced tag editing, Machinima, Live Link, and packaging.
