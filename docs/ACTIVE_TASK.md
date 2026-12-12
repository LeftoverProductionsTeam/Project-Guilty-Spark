# Active engineering checkpoint

Task: Make VR map authoring and Spark workspaces discoverable
Status: implementation incomplete
Starting revision: e5365e89 on local master
Latest verified revision: The VR palette changes passed five focused browser tests and the production frontend build. The prior Windows 785441a9 creator, e8c6ee50 sharing, and sealed 917c548f installer evidence still applies to those builds.
Next action: Exercise the new palette on a tracked headset, then connect native source reviews for encounters and materials to direct headset actions. Initial project creation and full in-headset authoring remain open.

## Acceptance

From a headset, open or create a map, author terrain, placements, sound and gameplay, and complete Save, native compilation and Forerunner playtesting. Existing desktop-only workspace routes must be labeled before the handoff. Before feature freeze, the ordinary creation, Save, native build, playtest and sharing routes must pass on their supported targets. Keep native file validation, runtime gameplay, peer and platform results separate.

## Verified milestones

- Simulated controller rays selected a terrain instance through the World Outliner, cleared desktop library filters, placed a sound emitter, and exercised terrain, encounters, mission edits, Save and Undo/Redo. The grouped workspace picker opened Build & playtest on the same map with the mocked active build still visible. Refused headset entry, BSP portal and desktop build target regressions passed.

- Start here opens the existing map creator from the Build a map goal. Windows created new terrain and verified the persisted project. With no editing kit selected, the same isolated profile imported stock CE Blood Gulch and validated a byte-identical copy. Compact onboarding browser checks passed at 800–5120 px.
- A native Windows creator exported stock MCC Blood Gulch as a Share ZIP. A separate guest library checked the real Forerunner profile before it enabled setup. Chupathingy and an altered destination were refused before copy. Installation and exact reuse passed.
- Sealed preview.8 restored a missing bundled notices file through its original NSIS installer, reopened an explicitly saved CE Blood Gulch project and preserved the same descriptor and original cache across uninstall.
- Chromium touch cancellation returned the viewport to idle and WebGL draw calls stopped. The parked Workshop and restored context retained their expected behaviors.

## Changed work

- Hands-on defects follow-up (base 767d50b9): Windows 8b903e9eeb4a discovered 123 loose maps. Three Prisoner donors (Faber/Xbox, CE, MCC) indexed in 14.28 s cold and reused the same SQLite revisions in 0.88 s after process restart. Ordinary Asset Library search loaded a donor independently of asynchronous thumbnails. CE Blood Gulch SHA-256 81764a451b60d93cb3f2471c4efb6e7bc313e1c2f7105e0184f297e2a0ab475c matched. Five browser checks passed for catalog results, thumbnail scheduling, Inspector selection and lighting eligibility. GPU drafts now check the actual renderer and show progress. A successful GPU page and actual native bake were not rerun. In-game custom artwork and importability breadth remain open. Forerunner 339c397d1b confirms MegaWorld 0b07627d / 0e360646 has a wrong merged Blood Gulch sky, a separate lightmap/material discrepancy and mixed-resolution HUD assets. Its existing contract also pins the unresolved Covenant east-spawn route and Timberline defender guidance. Known unsupported formats, conflicting paths and donors with uncompiled tag edits now show preview-only status before dragging. Runtime preparation failures disable only their own cards, with individual Retry actions. Five focused browser cases passed including the new donor check. Next: verify a compiled custom bitmap through the existing native review pipeline, then work through the pinned 19-map handoffs.

- Asset Library dependency recovery (base b5360729): Invader omitted the charged-bolt explosion particle system on both Xbox and CE Prisoner. Spark recovers exact missing tags directly from the same cache, repeats dependency readback and verifies the complete recursive import. Windows 4cb7eed61fb0 passed pointer drag, Undo/Redo and Save with persisted placement readback for both maps, each with 279 source tags. Original map SHA-256 values 50740d89600b7fa53613ced764fa6e688434a8132948224658bf1ed07662aa3d and 9f54e66406b9dfc25399507400621640804de8f57f6c084fcde5bcd62778b1eb matched. Recovered particle SHA-256 e8a3dc22c3a1e873c52f2654ad8bc5ef6733e1472c3a808b913df1a9051c106b matched both extraction receipts. Two focused browser cases passed, including inline retry for unavailable dependencies. Playable-map compilation and wider source coverage were outside this repair. Next: return to the existing VR checkpoint.

- Community Thanks reuses the Monitor artwork, groups the 24 existing credits by contribution, and keeps licenses and local nominations accessible. Browser and Windows b7957f3c147c checked the centered title from 800–3440 px and local nomination persistence. Reviewed the rendered page at 800 and 1600 px.

- Features opens eight common tasks with full search and research available. Community maps shows publisher catalogs first and adds five releases. Learning Center adds twelve sourced field logs. Browser and Windows 6e086400f2ac checked centered titles from 800–3440 px. Windows verified thumbnail bounds, detached logs and a live Downrush cache-7 ZIP import. Full archive searches run on the publisher sites. Continue the VR acceptance above.

- Multiplayer Hub uses the centered title bar and a compact Halo Network panel. Browse shows advertised open slots, runtime-version filtering and the existing compatibility check. Host opens game menus and the existing private adapter for supported runtimes. Changed App, Runtimes, PlayAndServers, CommunityHostAdapter, hosting and workbench styles, and the focused UI test.

- Window titles are centered across workspaces. Build & playtest exposes conversion checks, engine targets and source connections. Supported Portability Lab results preselect the matching output in the existing target setup. Xbox inspection and preservation remain available. Xbox cache conversion remains unsupported.

- Map Library repair from fb76ab47. Paused native characters now receive the saved skeletal pose when texture completion replaces the draw geometry. The focused regression in tests/ui/native-contract.spec.ts checks rendered vertices before and after the replacement and verifies Play resumes.

- The shared VR palette, both level editor routes, and the existing asset catalog wire the Outliner, sound placement, library filter reset and desktop workspace handoff. A QuickForge build handoff opens its existing build controls. The focused controller fixture and creator guide cover the added paths.

- `src/App.tsx`, `src/components/GettingStarted.tsx`, `src/firstRun.ts` and `scripts/test-onboarding.mjs` connect the first-run goal directly to the existing map creator.
- `src-tauri/src/app.rs`, `src-tauri/src/runtime_workbench.rs`, `src/components/PlayAndServers.tsx`, `src/components/MapExport.tsx` and `src/featureCatalog.ts` connect the native shared-map destination check, exact installation and recipient guidance.
- `src/components/ViewportActivity.tsx` clears cancelled gesture ownership.
- `scripts/release/install-windows.ps1`, `scripts/release/recheck-windows.mjs`, `scripts/test-runtime-content-native.mjs` and `tests/ui/native-contract.spec.ts` extend existing acceptance.
- `docs/MASTER_FEATURE_LEDGER.md` and `docs/RELEASING.md` record exact scope and repair steps.

## Failures and blockers

- The immersive session is tied to the active map viewport. Project creation and switching, external asset discovery, advanced tag and material work, animation, Live Link and packaging still use desktop. The revised palette has no physical headset acceptance yet. Native compile and Forerunner gameplay were outside this frontend verification.

The recipient trial verified files and setup, with gameplay evidence still covered separately in the Forerunner contract. The repair used the local Windows host and sealed preview.8. Clean Windows, upgrade/rollback and supported Linux/macOS package gates remain open. The prior Ice Fields recut trial still needs an entrance correction near (794.51, −13.29, −15.70). Existing ledger requirements remain active.

## Operations and safe checkpoint

- Inspector materials and lighting (base 640653ef): Details now uses the same project bitmap edits for picked surfaces and objects. Shared tag follows the current selection and clears for a player spawn. Windows debug 0905382c970d on Xbox Prisoner read and previewed a bounded local PNG, cleared it and verified selection follow. Input SHA-256 50740d89600b7fa53613ced764fa6e688434a8132948224658bf1ed07662aa3d matched. The GPU draft rejected BSP 1 shader 3891594879 and native baking was correctly disabled. The Inspector now checks the existing opaque-material requirement before enabling the preview. Browser checks cover the prerequisite message, existing bitmap swaps with Undo/Redo and Save, and the native bake routing. External files preview the base texture only. Next: return to the existing VR checkpoint.

- Asset Library discovery and thumbnail latency (base 52aded0e): added read-only tag-directory search for connected, linked and closed saved maps. Sources load on selection. Sticky filters, visible-card scheduling, base-texture snapshots and prompt failure release keep browsing responsive. Windows debug c136735e8cd3 found 129 sources in 65 ms. Exact index readback matched CE Blood Gulch (425 assets, 50 ms), MCC Blood Gulch (425, 45 ms) and Xbox Damnation (387, 889 ms). The end-to-end Xbox sample surfaced its closed-map pistol in 8.18 s, then rendered its thumbnail in 8.05 s after source selection. Original input hashes matched. The subsequent saved-map priority and offscreen queue refinements use the browser checks. Archives still require selection, and native dependency verification remains part of placement. Return to the existing VR checkpoint.

- First-drop Asset Library feedback (base 5abc8e42): World and QuickForge reuse the model renderer and preview cache while native extraction runs. The Windows CE Sidewinder-to-Blood Gulch Warthog preview had 2,798 triangles ready in 119 ms with its thumbnail still loading. The placement committed in 36.6 s after native readback of 285 tags. Native keyboard Undo stopped at the still-focused asset search field. Accepted viewport drops now take focus, with the focused browser regression covering preview, committed count, Undo/Redo and Save. Seven browser cases passed after the focus fix. Windows timing and native import were measured before that fix. Native Undo/Redo and reopen were not rerun. Continue the existing VR checkpoint independently.

- Monitor and workspace recovery (base 6476f4d3): the title-bar artwork clears Editing target, the direct Level Editor action preserves the open map and its editing target, and the Monitor menu opens the existing finder. Six focused browser scenarios passed, including the revised keyboard search from the Monitor to Build & playtest. The isolated Windows debug build d99a848e3792 opened native Xbox Damnation, passed navigation at 800, 1280, 1920, 2560 and 3440 px and real maximize/restore, and preserved the input SHA-256 8b97ca7d73a4b720ba1b88deeb5a250b02a3f6886ffd2ddaa789cc9ad05e47b8. Latest and the sealed candidates stay pinned. Continue the existing VR checkpoint independently.

- Nine focused browser scenarios passed, including the centered title at 800, 1280, 1920, 2560 and 3440 px, runtime filters, host routing, and invitation isolation. Windows debug build 8d4f03e80fea opened the original Xbox Damnation map in a disposable library, identified the local MCC install and displayed 65 live open Delta List advertisements. Chupathingy’s native planner generated the private Damnation CTF playlist with listing disabled. The earlier desktop connection error did not recur. No server was started or match joined. Next Multiplayer Hub acceptance is a separately authorized live join or private two-peer game.

- Eight focused browser tests passed for workspace titles, Xbox messaging, portability and QuickForge build targets. The Windows debug build opened actual Xbox Damnation and CE Blood Gulch. Damnation passed the title and unsupported-route checks. Blood Gulch’s native report showed MCC and CE setup actions. The native smoke stopped before the target-selection click because its MCC label assertion differed from the real profile label. Browser coverage verifies the CE target handoff. No map conversion or runtime acceptance was attempted.

- Johnson’s paused pose regression reproduced against the previous source and passed with the repair. Three focused browser checks and 18 animation and Machinima unit checks passed. The owned Windows debug build rendered MCC sgt_johnson-100 with reduced motion, six textures and no missing materials. The paused native stand pistol idle rendered at time zero, Play advanced the clip, and the selected character survived reload. The native check explicitly requested a frame before pixel readback and verified the live preview’s source hashes. Both owned scratch runs were retired. The broader VR verification remains open.

Owned browser and production frontend outputs were disposed after their writers stopped. The isolated test install and registration were removed after rechecking ownership. Latest, sealed preview.8, original maps and user projects were preserved. Unowned historical output was left in place.

## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.