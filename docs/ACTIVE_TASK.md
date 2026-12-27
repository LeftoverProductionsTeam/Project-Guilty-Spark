# Active engineering checkpoint

Task: Independent visual authoring with MegaWorld, Extraction and Black Echo as acceptance projects
Status: implementation incomplete
Starting revision: 4d12cebf on local master. Earlier editor and VR requirements remain active.
Latest verified revision: e3dd6570973a203abb9ea62a9a8cc7578acd3df1 via Latest/Build Latest.bat --no-pause. Windows EXE SHA-256 40266362a2487d60c77d4f71897777e18ca8ef01707866b3000b9494f834475d, private NSIS SHA-256 86cdf323399901cd21604df990b1cbd83f2d9a4f6adcad68e571eb6bc99634f8. Build and packaging 487.76 s, peak job commit 3919 MiB, minimum available RAM 8561 MiB and commit headroom 12083 MiB. Packaged startup and installer checks passed. Disposable installer removed after validation. Clean-machine installation remains separate. Installed ce-terrain 5/5, 260.88 s. CE609 SHA-256 bbc4cc2f71202c2bb79d8f5300afd91bcf6d7939d7cb99acdfb0de299e10a6f6 matched the loaded map. Forerunner e7b4d4a913 D3D11 SHA-256 6f67f9624ad766ddab1fd04a1679a3144609ab630efe25cc971cc0ca8fc75e4d. Nine collision probes and a two-way infantry crossing passed. The QA workspace was cleaned. Windows e3dd6570, Forerunner e7b4d4a913, installed ce-pair 3/3. Saved and reopened Private50 Oddball on Blood Gulch. Host and guest both reported Enemy vehicle entry enabled at tick 30 with goal 50, then disabled at tick 30 with goal 60 after Play changes. Both retained the shotgun and pistol. Only the host had the rule file. This verifies two local clients and synchronized rule changes. Actual boarding, remote peers and co-op are separate.Installed Spark e3dd6570, Forerunner 9e700dabca. Two 12-sided cave sections, one room, four manually placed entrance steps. Repaired a 0.100-unit gap, undid and redid the snap, converted 29 volumes, saved, reopened, compiled and played CE609 6c0da8590496fe7ed1f3a3da4457d99543b8d90e81ef0911b112cc39194128f5. Runtime SHA-256 67374dcec510be8614daf32fcfa249f5b102e5bbdf705364779c3045dc26d72d. Loaded cache matched. 240 collision triangles, 76 floor and roof samples, 36 seam-face checks, 12 clear rays and four rim probes passed. One player crossed both mouths twice with full health and shield in all 23 samples. Guarded ce-cave 5/5, cleanup passed. 50 verified, 420 incomplete, 5 blocked, 0 deferred.
Next action: Grouped CE cave update. Validate the Inspector actions on the installed build using ce-cave. Source step creation, obstruction refusal, room and material cases passed. Workshop 39 tests and types passed before minor memoization and additional step coverage. No installed automatic step claim until tested.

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
