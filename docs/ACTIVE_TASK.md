# Active engineering checkpoint

Task: Expose terrain and shared material editing through the existing Level Editor.
Status: automated acceptance incomplete
Starting revision: 92dc14c7 on local master.
Latest verified revision: 47d005d3 / Windows cff18922. The compact editor and detached World Outliner were verified on Blood Gulch.
Next action: Verify terrain selection, bitmap replacement, Undo/Redo, Save/reopen and the native compiled map on an isolated CE Blood Gulch import.

## Acceptance

Selecting terrain opens Details with its BSP, surface and material. Use the existing bitmap picker in Asset Library for shared replacements and the full Tag Editor for native tag editing. Route an editable face to the existing BSP Workshop assignment, where changing its material leaves other faces and the shared definition intact.

## Verified milestones

- The focused browser tests cover compiled terrain selection, shader and detail bitmap identity, 5 px spacing, live viewport replacement, Undo/Redo, Save and the full Tag Editor route. The authored test verifies a click resolves an editable face, sends it to the existing Workshop and changes exactly one assignment through Undo/Redo.
- The side-tab, source and QuickForge Outliner, and Asset Library regression checks passed.

## Changed work

- src/components/World.tsx, TerrainMaterialDetails.tsx and ViewportAssetLibrary.tsx: contextual terrain Details, native material references and Asset Library replacement using MaterialBitmapSwap.
- src/components/QuickForge.tsx, BspWorkshop.tsx and src/useWorkshopTextures.ts: resolve the selected authored face and its existing material and send it to Workshop or the Tag Editor.
- src/workbenchCompact.css: 5 px layout for terrain properties and replacement controls.
- tests/ui/native-contract.spec.ts and scripts/release/smoke-windows.mjs: focused regression and native acceptance.
- docs/ACTIVE_TASK.md: this checkpoint.

## Failures and blockers

The first authored browser fixture missed the rendered test floor. Increasing the fixture surface bounds and checking the existing assignment control verified the intended selection route. A broader orthographic movement test needs a repeat. Native export acceptance is pending.

## Operations and safe checkpoint

Use one owned Windows build output, a fresh disposable project and the reviewed compiler path. Preserve the source cache, resources, native validation and installed Latest until acceptance.

## Deferred requests

The verified CE609 relocation adapter supports the exact stock Blood Gulch source revision. It still covers the matched geometry, collision, placements, starts, flags and decals through its existing build and readback. Expansion requires reusable native spatial operations and reviewed coverage of the other scenario inventories and cache formats.
