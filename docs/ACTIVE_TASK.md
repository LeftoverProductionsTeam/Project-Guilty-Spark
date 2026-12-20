# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: 4717ed6f Windows Latest, SHA-256 e3b2175c6b5e26f2d7441e142e615d4e1d50306ba4cdea16651ada78ebee25ff. Build Latest.bat and temporary NSIS build passed. CE Blood Gulch Warthog material readback and D3D11 solo gameplay reached 720 ticks. Plasma cannon and plasma pistol preview and edits passed on Radeon.
Next action: Focused tag, shader and mipmap tests (25) and TypeScript passed at 275 and 1035 MiB job peak. Use node scripts/frontend-tests.mjs focused src/components/TagFields.test.tsx src/nativeShaderTextures.test.ts src/ownedBitmapMipmaps.test.ts. The full guarded Windows build remains pending. Use Latest/Build Latest.bat --no-pause with SPARK_TAG_FP_QA=1 SPARK_SCENE_ACCEPTANCE=1 SPARK_MATERIAL_COPY_QA=1 SPARK_PRIVATE_NSIS_EXPORT=:verify, verified Radeon adapter and CE Blood Gulch. Keep direct model and swap playback, Sentinel and combined CE gameplay open until checked.

## Acceptance

Longest Tag editor DDS replacement, source accept, reopen, CE compilation and native Forerunner capture passed. See CREATOR_HANDOFF.md for exact scope.

Artwork review controls and DDS conversion passed focused checks. See CREATOR_HANDOFF.md for packaged coverage and remaining gameplay checks.

From 54132ec9, isolated the Monitor menu and kept open Outliner content with its warm editor. Nine browser checks passed after aligning two old test expectations with existing layout and opacity. Guarded Windows build and three packaged runs passed and disposed. No active operations. Campaign editor returns took 139–146 ms. One Map Library switch took 228 ms.

Workspace performance from 635bc934. Async thumbnail linking, scroll snapshots and indexed sound tags. 19 unit tests, two browser checks and both guarded desktop runs passed. First campaign library click took 303 ms. All operations finished and QA storage disposed.

Performance pass from 847166f9 restored MCC a10 render geometry, removed temporary lighting buffers and reused map thumbnails. Nine native tests passed, one ignored. Guarded build and desktop checks completed and disposed. No active runs. Workspace timing remains variable. Full prior checkpoint and open acceptance criteria remain in git at 635bc934:docs/ACTIVE_TASK.md. Earlier excerpts below are historical.

8b21e2c9 retains original indoor light. 9772a16d passed GL, D3D11, Vulkan and corridor legibility. New emissive transport remains open.

CE donor recovery and explicit tag precedence passed. Shared guard and cleanup passed. Preserve ThreeMap-Retry. See CREATOR_HANDOFF.md.

Open desktop gates include cross-map placement, bitmap swaps and integrated regional visuals, HUD, guidance and terminal Use.


## Verified milestones

- Creator Studio links scenario tools and solo playtesting. Six browser checks, Invader scripts and four core checks passed including read-only c0837526. No new playable export or headset run.

- Simulated controller rays selected a terrain instance through the World Outliner, cleared desktop library filters, placed a sound emitter, and exercised terrain, encounters, mission edits, Save and Undo/Redo. The grouped workspace picker opened Build & playtest on the same map with the mocked active build still visible. Refused headset entry, BSP portal and desktop build target regressions passed.


## Changed work

- Owner visual acceptance remains failed. Local f4e9b0be pins Latest 0b07627d / 0e360646 with 12 physical controls and private c0837526 / 3ebc17a6 with two physical consoles and ten invisible script anchors. Both have long corridors. The earlier native overhead and layered precompile preview show the issue.

- Atlas supports direct XY/XZ drag and centered turns. Native routes extend in the viewport, including handles for appended points. Travel lines use the clearance checker’s movement order. Production web build, 32 unit tests and five focused browser tests passed. Native map and flight gameplay remain open.


## Failures and blockers

- The immersive session is tied to the active map viewport. Project creation and switching, external asset discovery, advanced tag and material work, animation, Live Link and packaging still use desktop. The revised palette has no physical headset acceptance yet. Native compile and Forerunner gameplay were outside this frontend verification.

The recipient trial verified files and setup, with gameplay evidence still covered separately in the Forerunner contract. The repair used the local Windows host and sealed preview.8. Clean Windows, upgrade/rollback and supported Linux/macOS package gates remain open. The prior Ice Fields recut trial still needs an entrance correction near (794.51, −13.29, −15.70). Existing ledger requirements remain active.


## Operations and safe checkpoint

- 4717ed6f guarded Windows builds and both isolated material tests completed. Scratch disposed. No Spark job pending. No release rotation or publication.

- 2b1e0e93 installed and hash checked. 74d7aab1 adds test coverage and earlier reporting without changing the executable. Edge cross-project saved tunnel and stairs workflows passed. No Spark job remains active. The shared guard retired private runs after contention. No new authored wave-two or MegaWorld viewport acceptance. Ledger references validated for 475 IDs, 25 prompts, 47 lettered tests, 35 supplements and 34 directives.

- Inspector materials and lighting (base 640653ef): Details now uses the same project bitmap edits for picked surfaces and objects. Shared tag follows the current selection and clears for a player spawn. Windows debug 0905382c970d on Xbox Prisoner read and previewed a bounded local PNG, cleared it and verified selection follow. Input SHA-256 50740d89600b7fa53613ced764fa6e688434a8132948224658bf1ed07662aa3d matched. The GPU draft rejected BSP 1 shader 3891594879 and native baking was correctly disabled. The Inspector now checks the existing opaque-material requirement before enabling the preview. Browser checks cover the prerequisite message, existing bitmap swaps with Undo/Redo and Save, and the native bake routing. External files preview the base texture only. Next: return to the existing VR checkpoint.


## Deferred requests

MegaWorld campaign regions remain deferred past 1.0. Standalone campaigns and Black Echo remain active.
