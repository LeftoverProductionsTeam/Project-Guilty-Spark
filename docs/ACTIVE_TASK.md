# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: 932837c7bca1d7f160337801defc08ce4c67a7d8 Windows via Latest/Build Latest.bat and packaged startup, SHA-256 31534886250e38aed3f0d844998b1da6f673fa0de709f7e488f6b893e97d3e60. Private NSIS generated and disposed. Build 516.12 s, peak commit 3758 MiB. 10 focused native checks and 16 frontend checks plus type check. Previous 5335aec7 four-format test retained. Two local Forerunner 313b4b9447 clients, Private50 on CE609 46d38a27 → 00e8ac6d with host and guest standing Z4 → Z5. Both levels 4352/1024, switch 192 px and collision verified. Separate ce-lod-view passed 3 cases on cache a7af6321 with runtime SHA 15ccb747, both placements referenced one tag. Stock D3D11 showed near bars and a solid far sign. Full detail cleared the far center from 87.25% to 0% red. Combined case failed later on a name filter. Separate ce-workshop passed placement and Undo/Redo by ID. Source only search update passed focused check and types. No pending Spark operations. 35 verified, 435 incomplete, 5 blocked, 0 explicitly deferred. Source following fe32ed93 preserves both detail levels on CE cross-map transfers and compatible far-model revisions, plus paired shelf hints. Five Rust transfer cases passed under the guard in 59.52 s, peak job commit 2927 MiB. 34 focused frontend checks and TypeScript passed. Desktop transfer and Blender revision acceptance pending.
Next action: Run one grouped Windows build for the changed Tauri command, paired placement, revision and Outliner. After startup verification exercise the new ce-transfer installed case. Preserve the separate visual and multiplayer evidence.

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

### Windows throughput and verification

Baseline from checkpoint hashes for 81ccc3f5..e8caeb57 was 10 distinct promotions over 19 commits. e8caeb57..f20cf327 had one promotion over 12 commits, 84% fewer per commit for one interval. This proxy excludes failed builds and depends on commit size. Target roughly 65% fewer across successive groups. Record attempts, promotions, build times, guard peaks and outstanding verification with each group. Use focused tests between batches. Rebuild early for architectural, compatibility or significant regression risks.

Build Latest.bat f20cf327 exited 0, release 465 s, web 6.52 s. EXE SHA256 7ca817264cf2775e6c6d30226eaa57fd6fc8646b2136eb989366b1e7507f89bb. Temporary NSIS SHA256 0e84f3282adf7b60b5dab62ec45499a60e38a620acc61e14a5ff596451004f7a. One rustc peak 3531 MiB paged, 2976 MiB resident. Whole compile and link peaks pending next necessary build. Uncapped builds still require 8192 MiB available RAM and commit, stop below 5120. Only capped offline core check uses 4096 admission, 2048 floor and 2048 job cap after 2039–2040 MiB peaks. CPU cap recovery under real sustained contention remains unverified.

Installed projectile group 333 s, peak job commit 4232 MiB, sampled gameplay tree 4230 MiB private and 2819 MiB summed working sets, minimum available RAM/commit 11375/14768 MiB. CE cache 47a89b8619b0604f4cdc1e83e9a460f3408ac6620ad1a7caa46af90a63d540f6 rendered on edd7a52e D3D11. Power-up group 16 s. Both disposed. Draft CSS loaded in isolated WebView at 1480 px header width verified 38 px bar, 78 px monitor and clear actions and drawer in Start here and Map library. Packaged CSS acceptance pending.

Regional HREC import (Forerunner a39aee1b4f). src/hrecTake.ts and focused tests. Private MegaWorld f115c611 imported, encoded, reopened and sought across both cuts. Temporary stage removed. See Forerunner TEST_EVIDENCE.md. Installed editor UI acceptance pending. Next check the desktop timeline on a changed take.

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
