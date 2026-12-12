# Active engineering checkpoint

Task: Shared desktop and VR creation in QuickForge and Level Editor
Status: implementation incomplete
Starting revision: Spark ef8c9a98
Latest verified revision: Source changes on ef8c9a98. TypeScript passed, 47 focused unit tests and 14 distinct browser workflows passed with synthetic desktop IPC. No new release.
Next action: Run H16 on this source with a reviewed CE build target and compatible editable tags. Inspect native trigger, script, geometry and material readback and play the authored arrival and finish in Forerunner. Check tracked placement and headset handoff separately.

## Acceptance
Keep desktop and headset edits on the same project history, campaign binding, native import and build paths. Preserve stock defaults, immutable originals, recovery, compiler checks and all sealed releases.

## Verified milestones
- Found two creator gaps. QuickForge used a separate placement shortcut for loaded map assets and had no callback behind the headset Build command. Now uses the existing library import and checked build, with explicit Save scoped to the current map.
- Simulated controller poses on the actual Three.js palette exercised group and item selection, raising a terrain tile, changing its material, reordering objectives, Undo/Redo, preparing native script text, placing a trigger and binding mission completion, Save, a mocked compile request and desktop AI handoff. Unit tests include saved module readback and rejection of handwritten changes.
- Browser checks also passed the selected animation entry point, both existing Live Link workflows, AI starts, joined sculpt, Asset Library and terrain materials, build target selection and mission edits. Objective grid checked at 800, 1280, 1920, 2560, 3440 and 5120 pixels without overflow. These are browser layout measurements.

## Changed work
- src/App.tsx, src/components/CreatorStudio.tsx, src/components/ForgeViewport.tsx, src/components/ImmersiveMapEditor.tsx, src/components/QuickForge.tsx, src/components/ViewportAssetLibrary.tsx, src/components/World.tsx
- src/haloScript.ts, src/terrain.ts, src/viewportAssets.ts, src/workbenchCompact.css
- src/creatorStudio.test.ts, src/terrain.test.ts, src/viewportAssets.test.ts, tests/ui/native-contract.spec.ts
- docs/ACTIVE_TASK.md, docs/MASTER_FEATURE_LEDGER.md, docs/SMART_EDIT_WORKFLOWS.md

## Failures and blockers
Local preferences have Invader but no HEK path, flavor or tag directory. An installed H1A tool and compressed SDK alone do not establish a compatible CE campaign target. No new native compile, gameplay, tracked hardware, desktop peer or release acceptance. Team and runtime tests stay separate. Advanced animation, material and Live Link controls still use the desktop. AI recipe and donor selection begin there. Three.js Clock deprecation remains.

## Operations and safe checkpoint
Bounded QA storage empty after tests. No changes to Latest, sealed preview, original maps, installations or user preferences. Local master only.

## Deferred requests
All remaining creator gates stay active in the master ledger. Preserve the separate Spirit host receipt and outstanding occupied lower Carousel / Death Island checks from ef8c9a98. Integrate only after road evidence, excluding private overrides.
