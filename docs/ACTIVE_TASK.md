# Active engineering checkpoint

Task: Persistent World Outliner, then contextual Details.
Status: automated acceptance incomplete
Starting revision: d0fb298f on local master, clean.
Latest verified revision: ac6c86e7 / 394d3b2e is the accepted Asset Library build in Latest.
Next action: Verify the World Outliner in the built Windows desktop with owned CE Blood Gulch. After acceptance, implement contextual Details. Keep whole-map transforms separate.

## Acceptance

Open a populated native map through the Level Editor. Search placement names and categories, select a group and individual rows, select from the viewport, double-click to frame, inspect placement properties, and reopen with the saved dock and visibility. Preserve native instance identity and existing Asset Library behavior.

## Verified milestones

Seven focused browser checks passed for the World Outliner, existing tag dependency workflow, and Asset Library. TypeScript passed. Prior Asset Library desktop evidence is in d0fb298f and Latest/startup.json.

## Changed work

- World.tsx and QuickForge.tsx: grouped rows, search, selection and focus on existing instance state. WorkspacePanels.tsx and LevelEditorWorkspace.tsx expose the Outliner shortcut and save its existing panel IDs and layout.
- OutlinerGroup.tsx and workspacePanels.css: shared group presentation. BspWorkshop.tsx and ForgeViewport.tsx frame existing source shapes and placements.
- maps.rs, scenario_logic_readback.rs, types.ts: expose compiled trigger identities via the existing bounded decoder. bitmap_alias.rs, bitmap_preview.rs and bsp_compile.rs update existing inspection fixtures. mapSession.ts keeps grouped selection with its window-local primary selection.
- native-contract.spec.ts and smoke-windows.mjs: focused browser and native desktop checks.

## Failures and blockers

Native project acceptance is pending. Unsupported compiled trigger shapes can be listed but only supported geometry is rendered and framed. The Outliner edits neither shared definitions nor compiled markers.

## Operations and safe checkpoint

One bounded desktop operation will keep its compiler outputs for an incremental rebuild after Outliner acceptance. Local commits only. Preserve Latest and native release inputs until verified.

## Deferred requests

Contextual Details is next after the Outliner passes. Whole-map transformations are the subsequent independent task. Earlier objectives and accepted gameplay evidence remain in the committed checkpoints.
