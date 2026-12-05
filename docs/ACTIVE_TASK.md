# Active engineering checkpoint

Task: MegaWorld viewport construction, faction squad bases and Operation Timberline.
Status: automated acceptance incomplete
Starting revision: Spark 811e5ebe.
Latest verified revision: Spark Latest 1873117d / 27b562e2. Viewport source 2f6a2425 passed focused checks.
Next action: Continue occupied landing and banking on private c9081b58 / 5a17b129 with Forerunner 6b7b6e5b. Verify both faction routes and the store bindings before a MegaWorld release.

Viewport moves staged donors and supported placements. Move level now sets yaw around the tunnel entrance. Preview, Save and Undo verified. Alt-drag finishes outside the viewport. Standalone gap fill reuses existing rims of 3–16 flat convex edges with proven stock collision. QuickForge terrain sculpt preserves joined edges and corners. Save and one-step Undo passed. Arbitrary compiled-region movement remains open. Squad terminals validate their selected faction volume on write and readback.

Operation Timberline keeps the existing private map, matching receipt and script in D:/Spark Private Playtests/MegaWorld Passenger Validation c6db5e73. On Forerunner 6b7b6e5b, ordinary UNSC flight reached the field and returned empty to the home pad. Occupied settlement remains in test. Occupied return, banking and Covenant are open. The test workspaces disposed their generated files. No release rotation.

The prior Spark 1.0 Windows acceptance is recorded at e860f5ec.

## Compact desktop layout

Spark master 16ec63b6 / Windows executable cf2ae9e9 replaced layout pagination with continuous scrolling and a shared 5 px gap. Packaged startup and live desktop checks passed at requested 800 x 600 and 1500 x 950 for workspace and View menus, Construction, Guides and Features. Fifteen focused UI checks passed, including Atlas, comparison, keyboard reachability and scroll restoration. Source committed locally. Latest is still b098a957 / 17e52b0f.

## MegaWorld regional repair

Private export 420ecde6 / 379b5a6f in D:/Spark Private Playtests/MegaWorld Passenger Validation c6db5e73. Disabled only unnamed Timberland pine row 48 at the Infinity connector. All 14 structure tags matched the preserved 73baf6b0 passenger base. Existing passenger and supply scripts, routes and placement ownership passed readback. The 19 regional pools passed Forerunner’s v2 parser, with native Human guard rows 2 and 3 grounded in Timberland (BSP 0) and Infinity (BSP 13). Invader reported zero CRC mismatches and zero stubs. Next: verify ordinary Warthog clearance and encounter persistence across 0→12→13 and return in Forerunner. Keep the sealed controls and Latest.

## Warthog Workshop verification

Spark Latest 3eadd73e / e65f2979 adds editable native surface material and independent plow collision thickness. Windows desktop verified shape edits, texture replacement, paint, Undo/Redo, Save, full reopen and native Build. Invader verified the sheet-metal shader, bitmap binding and rebuilt collision on MCC13 cd4291f7. Forerunner ce00ddd8 loaded that exact map through Zombies Play Solo. The staged Warthog boarded with the ordinary Action key and drove under throttle in seat 0 from (106.093, -143.531, 1.068) to (98.734, -142.241, 0.810). Evidence: spark-asset-surface-gameplay-accepted.json in the Windows temporary folder. Latest updated; no push.

## Audio Studio verification

Spark Latest b098a957 / 17e52b0f ships WAV replacement permutations and editable sound settings through Tag editor / Sound. Windows desktop verified preview, Undo/Redo, Save and full reopen, then compiled the edited stock Wizard with a 32-unit pistol sound distance. Native readback confirmed the embedded replacement, and Forerunner ce00ddd8 played the exact 9be4f566 cache during ordinary Slayer fire. The final mixer recorded all three test tones. Evidence is in spark-audio-accepted.json and spark-audio-gameplay.wav in the Windows temporary folder. Ogg remains available for editor preview.

## SparkLink Logic / Events conflicts

The existing SparkLink review now shows competing trigger, device, rule and script edits. When the rejected proposal still has an exact acknowledged base, the review shows base/local/shared values and prioritizes overlapping edits. Windows desktop 219a4217 passed two real Spark processes on one computer using the private invitation. The host review showed trigger width 3 at base r0, 5 pending locally and 7 at shared r1. Resuming adopted 7 in the inspector and retained the exact rejected proposal on disk. Twelve focused unit checks and two browser checks passed. Physical two-computer acceptance remains open.

Windows desktop 6b9f7beb reopened the authoring view during a real two-process conflict and loaded the pending edit and its exact logic baseline from disk. The review showed 3/5/7 again, then Save persisted 7 while keeping the original proposal. Thirteen focused frontend unit checks and two interaction checks passed. The optional review baseline fits within the existing pending-edit size limit. Previously saved records still load in the new build. Reopening the editor view was verified independently of recovery after a host-process crash.

## SparkLink presence and builds

Windows 6728157a: the guest saw Trigger 1 selected and cleared at r0. Rust covered transient selection expiry and journal preservation. Windows 6feb1046: two Spark instances displayed the build owner. The guest was refused a build. The host job failed before map output and cleared its status. Rust verified peers see the frozen build revision even while shared source advances. Two browser checks passed. A confirmed desktop build through completion remains open.

## Community game map setup

Master Prompt 20 now accepts an existing map or ZIP from the selected game’s missing-map check. The native installer checks multiplayer identity before copying CE resources. Windows imported Blood Gulch from a real ZIP and preserved the original SHA-256. Nine native content tests and the Online UI checks passed. A live server join remains open.

## First-run setup

Master Prompt 22 shows project and export folders with available space and opens a first map from Start Here. Windows desktop verified storage, saved setup, and a Blood Gulch import through the native picker with the original hash preserved. Clean-machine installer and first-project build/playtest remain open.

## Universal Live Link

Spark 178395e3 / c83d94e0 and Forerunner 164aadc01 implement the private Local Forge HMV position adapter for one fixed scenery copy. TypeScript, Spark Win64 build, 25 existing HMV and live-session tests, and Forerunner Win64 source syntax passed. Actual Spark desktop selected an owned Blood Gulch boulder, created the HMV and correctly rejected installed Forerunner ce00ddd8 through runtime capability discovery. Forerunner’s managed Win64 reservation is held by the independent active two-process B30 co-op test. Next: after that reservation is released, build the exact native revision, review its advertised capability, then verify Local Forge move, Undo/Redo, Save/reopen and game HMV readback before replacing Spark Latest.

Spark private LAN Live Link selects the additive forge.hmv_live_fixed_network_objects.v1 capability for one fixed vehicle, weapon or equipment copy. Local Forge scenery keeps its original capability. TypeScript, 33 HMV/runtime unit checks, the Windows native layout admission test and the mocked editor launch flow passed. Standalone gameplay acceptance is pending in Forerunner. Open the exact stock Xbox multiplayer map, create an HMV from a base-map object, select the copy, choose Fixed physics and Start private LAN Live Link. On the host, choose Forge > Create Session, join the guest over LAN, then use Forge Tools > Load Layout (.HMV). Verify move, Undo, Redo, Save and game readback. Latest remains on the verified Audio Studio release.

Forerunner reported the private ee96b443 LAN runtime accepted the Warthog move on both peers, rejected stale and blocked moves, returned native Undo/Redo revisions 5/6 and exported an HMV Spark reimported. Private Spark e3ea5ae9 passed native Windows startup. Executable D:/Spark Private Playtests/GuiltySpark-LiveLink-e3ea5ae9.exe, SHA-256 3ea94be6191b60d42e231edeef243f3af1cbaa961d1d1ec31830c5d4445d3627. The exact desktop launcher and paired game readback check is still open. Both Latest folders retain their prior builds.

Campaign verification, Spark private desktop e3ea5ae9: the owner loaded solo MCC Silent Cartographer with mods enabled. The native adapter read 802 objects, moved one shrub, independently sampled Undo and Redo, restored its exact original position, and disconnected. This confirms the native position round trip. MCC two-player co-op and visible viewport parity remain open. In stock B30 on Forerunner ee96b443 both LAN peers matched guest death and respawn. Forerunner 4cd7f8c07 restores 117 passing checkpoint recovery tests. On Chupathingy 46c1d183, separate loopback binds admitted both peers. The guest had no living unit during insertion, first appeared at tick 1230 after landing, and stayed in sync through tick 1830. Chupathingy Live Rebuild restarts the game, and neither Chupathingy nor Forerunner has an admitted campaign position adapter. Next campaign checks are a private second MCC client for co-op and normal in-game confirmation of Chupathingy insertion behavior. All 13 focused Spark runtime adapter unit tests passed. The broader Cargo test invocation was blocked by an unrelated outdated ExtractionPool initializer in megaworld_layout.rs. Latest has no new promotion.

Prompts 14–16 campaign pass. Spark 0d0fc979 refuses stale placement bases and waits for observed position before confirming the viewport. Windows build 33aae677 opened the exact running MCC b30 cache, selected a shrub and matched the live gizmo and independent sample at X 48.86521 → 48.99021 → 48.86521 → 48.99021 → 48.86521 before disconnect. TypeScript, three scene tests and three interaction regressions passed. Scope is solo; the other peer and installed release were outside this acceptance.

On stock Xbox B30 a6e2ae62, private Windows Forerunner eb0f19f8 reported same actor definition for every matched same-tick handle and shared deaths, with some health/shield deltas above 0.015. Position differed by up to 0.186 units for matched living samples after insertion. This diagnostic joined by tick and handle and included repeated rows; it does not establish a persistent vitality defect or its cause. Chupathingy 46c1d183 reached tick 2310 on both peers with synchronized player position and no actor rows from the optional logging mode. Physical SparkLink peers, MCC co-op and campaign object mutation on both open runtimes remain pending. Latest has no new promotion.

Forerunner campaign target readback, exact Xbox B30 a6e2ae62: no script-independent named scenery found at the opening beach. Crash-site scenery uses the downed trigger or a containing-name creation call. Candidate shaft_box_7 is stock scenery row 538, native name index 21, scenery/c_storage/c_storage.scenery, origin (29.490856,26.535839,18.045923), yaw −172.460514 degrees. Invader recovered no source-script reference or animation graph. The exact Spark collision reader reports BSP 0 and floor 18.044924 at both that point and the proposed +0.125 X destination (29.615856,26.535839,18.045923). Native clearance and ordinary access remain untested. The HMV placement record has no native scenario name slot. Reuse the existing Level Editor selection and the scenario name/tag identity in the campaign contract. The Xbox cache reader now builds name bindings from placement rows, matching the engine’s scenario setup. The exact stock cache resolves shaft_box_7 to scenery row 538, name index 21 and the independently read tag and position. Other formats still require the existing reverse-name checks. Missing tags and ambiguous names fail closed. This is verified readback; the host transport and peer mutation gate remain open. No new capability has been advertised.

Xbox authored scenario names now flow through ordinary map inspection into Level Editor → Objects. Search matches the authored name and the existing project label. The authored name in the row and selection toolbar is tied to the exact source revision, original placement and model tag; copied and replaced objects do not inherit it. Windows build 2f4b2bdc validated native import, existing-label search and selection of stock B30 shaft_box_7 through the Objects drawer. The original map hash remained a6e2ae62. This adds editor inspection for the established campaign identity. Runtime edits on Forerunner and Chupathingy and MCC co-op still need verification.

Forerunner campaign scenery candidate. Select authored scenery in Level Editor, click Campaign Live Link beside the viewport selection, then choose Start private campaign Live Link. The contextual action passed on Windows desktop with the exact stock B30 map. Focused interaction tests also verify that Ctrl+Z and Ctrl+Y follow session history and preserve the source position. Spark requires forge.hmv_live_campaign_scenery.v1 on a reviewed Forerunner executable and verifies the installed stock Xbox map, scenario name and tag before applying any game readback. It starts the isolated existing HMV exchange with a native scenery name; no Forge layout import is required. Host the matching campaign over LAN and connect the guest. Authoritative snapshots drive the viewport, and Apply/Undo/Redo affect the session only. Focused Windows Rust admission and browser contract tests passed, including existing Forge launch. The private Spark executable is D:/Spark Private Playtests/GuiltySpark-Campaign-LiveLink-b06b1b04.exe, SHA-256 6d40674e1631e98435bff00590f6427bd919b6605c4ae09335ef1112ae000357. Windows desktop correctly refused installed Forerunner eb0f19f8 and launched and stopped reviewed candidate fc534125 with an isolated profile, exact B30 a6e2ae62 and no Forge import file. Live host and guest readback and Latest promotion are pending.

Campaign Live Link separates the saved source, compiled map and running revision. Windows 7169932c verified stock B30 and rejected old Forerunner eb0f19f8. Forerunner 7d61bee4 reported a grounded move/Undo/Redo and checkpoint restore on two LAN peers. Spark admitted that build separately. Same-session viewport editing and native Save/reopen remain open. The editor now clears prior live Undo/Redo after host changes and refuses to record skipped revisions as acknowledgements. Three interaction regressions passed, including preserving source history and resuming from the new pose. Windows 58fee0ab admitted and stopped 7d61bee4 with unchanged stock B30. The checkpoint/editor interaction was tested with controlled readbacks.

## Spacewar development verification

On Spark 36f2a317, the existing signed-in Windows Steam client initialized the pinned SDK 1.64 bridge under app 480. Local SDK socket-pair transfer passed 4,194,304 bytes in 69 packets with exact payload digest. Two native Spark development windows verified an editor host, protocol-5 invite, same-account refusal, safe recovery refusal and clean Leave. Remote relay needs a second Steam account. Installed Forerunner ce00ddd8 does not advertise the fixed-placement Live Link capabilities. Its Forge and co-op game connection is independent of Spark Spacewar source collaboration. No release change.

## Master prompt audit

All 25 archive files match. Per-prompt gaps are reconciled in MASTER_FEATURE_LEDGER.md at 37f3d313. Prompt 06 now routes Tag Editor looping previews through the existing multi-track mixer at 4b3dd624. TypeScript and 21 focused audio tests passed. Windows 0b7f4f01 / 30c15b1e played both original Blood Gulch Warthog engine tracks, scheduled the authored ending, changed only track 2 gain from 0.30 to 0.17, and preserved the edit through Undo, Redo, Save and reopen. WebView2 instrumentation observed the real audio graph. Original map bytes match. Exact evidence is spark-master-loop-audit-proof.json in the Windows temporary folder. Spark Latest remains the prior verified release. The inherited Live Link native gate is still open.

Prompt 08 now exposes selected-object lighting in Level Editor → Inspector → Lighting Studio. The Windows WebView2 app sampled stock CE Blood Gulch Warthog 1 at BSP 1, page 1, RGB 1.00/0.97/0.87, then cleared those values when inspection switched to a tree outside the supported sampling path. The stock cache hash remained 81764a45. Debug executable e3dc09f3, TypeScript and existing lightmap tests passed. This is editor sampling of authored data. Runtime motion interpolation and broader native diagnostic tools remain open. The installed Latest was not part of this test.

Prompt 09 regional receipt regression restored. The fixture now selects distinct compiled starts covering both factions, verifies both receipt versions and default quantities after Save/reopen, and confirms a changed placement cannot replace the valid receipt. Three Atlas layout checks and the native receipt test passed against exact released MCC13 fcfe9d44 plus owned CE Timberland and Sidewinder. The test leaves the released map byte-identical. Full 19-region vehicle traversal and live campaign/co-op runtime acceptance remain open.

Prompt 13 passed 30-second A/V export and Forerunner camera/flash. Latest is 430b808b.

## Acceptance

- Compact the existing 19-region world while preserving stock terrain, materials, lighting, placements, teleporters, and region ownership.
- Native acceptance uses normal menus/controls and includes a rendered check, both traversal directions, and Warthog clearance. Source generation, native compiler output and hash readback are separate evidence.
- After geometry acceptance, carry the sealed 19-region Extraction content forward through the existing publisher. Derive a new hash-bound receipt from actual compiled roster rows and BSP ownership. Maintain two viable starts, three weapon draws, and one vehicle draw per logical region.
- Update only Latest. Preserve reviewed regression assets independently.

## Verified milestones

- Stock BSP editing shipped in Spark Latest from master 04549b1e / executable 587ee390. Windows desktop verified Face, Edge and Vertex selection, a face-axis drag, extrusion, Undo/Redo, Save and full reopen on stock CE Blood Gulch. Native Tool rebuilt structure, collision and lighting. Invader independently read back the edited BSP and clear CRC on cache 3f0bbcd2. Forerunner 8f1adfb7 loaded that exact cache in local Slayer and verified ordinary movement at full health and shields. Rebuild regenerates visibility for eligible BSPs with uniform environments. Special portal flags, climbable sheets, mixed ambience and edits anchored to stock portals remain outside this path. The original stock map retained SHA 81764a45. Exact proof is in the temporary spark-stock-bsp-proof.json.

- Private MegaWorld supply aircraft handed to Forerunner from Spark master d7be4948. Exact MCC13 dde3710e / mode 47d65936 in D:/Spark Private Playtests/MegaWorld Supply Aircraft Release preserved the original terminals, cargo pads and native waypoints. Forerunner B5BABFB7 verified seated pilots, both live release signals, duplicate dispatch suppression and separate cancellation signals in one mixed-team LAN Extraction match. Both aircraft used bounded cleanup after release. Runtime consumption and actual purchase fulfillment remain Forerunner work. The original map and Latest were preserved.

- Extraction supply catalog authoring shipped in Spark Latest d4012fc1 / 6483945b. Windows desktop Save, full reopen and Build history export verified both faction catalogs, native payload tags, prices and a grounded delivery offset. Forerunner F8A55AA3 admitted exact deb86e7c into offline regional Extraction with equivalent flat metadata, and its native loader accepted the final receipt. Catalog purchase and delivery consumption remains a Forerunner dependency.

- Regional Extraction pools shipped in Spark Latest from master 32d23ca4 (ae7622a1). Windows desktop Save, restart and Build history export preserved the Ice Fields weapon, equipment and vehicle draws. An authored guard survived restart and bound to compiled encounter row 2. Forerunner bb31ccf64 / 4ca9e4982 parsed both receipts, and the private runtime loaded the exact exported map in Slayer. Live Extraction enemy spawn remains unverified. Evidence is in the temporary spark-regional-pools-proof workspace.

- Private MegaWorld passenger map 45c16fdb / mode e34d8563 rebuilt from the byte-identical deb86e7c parent. Independent native readback verified named Pelican/Spirit, pilot, pads, field calls, separate outbound/recall routes and return callbacks, both seat profiles, original supply routes and all 14 BSP tags. Local runtime discovery passed. Occupied loopback ports blocked a match. The map and readback are in D:/Spark Private Playtests/MegaWorld Passenger 45c16fdb and were handed to Forerunner.

- The Timberland–Sidewinder BSP connection shipped in Spark Latest at ec2d19e2 (executable b8704506). The Windows desktop workflow placed the donor, graded the road, validated native collision and exported CE609 map dfcb0e35. Forerunner 1114e170 recorded Warthog driving across the join in both directions from staged starts, with the driver remaining seated and at full health and shields. The export, drive receipt, native logs and join/landing captures are retained in D:/Spark Private Playtests/Timberland Sidewinder dfcb0e35.


- The stock Sidewinder metal shader uses the authored bumped cube response. Matched native Spark desktop captures verified the angular correction on the same wall and camera. Forerunner reached the same eye and heading at a narrower aspect ratio. Color and highlight differences remain visible.

- Spark Latest 1cb56b06 / 1ab7180c verified the Windows Custom Edition tag workflow on stock Blood Gulch. Invader Qt saved Bounding radius on the private pistol tag selected from its tree. Spark reviewed and applied 0.375, passed Undo/Redo, edited Ready time directly to 0.625, saved and reopened. Invader independently extracted both values from CE609 cache 179fd4c3. Restoring both inputs rebuilt baseline b4eebe29 byte for byte. The working tag monitor used all 2,455 final compiled hashes and reported zero changes. Stock source and tags retained their hashes. The selected tag did not open automatically in this Windows Qt launch. Broader field coverage remains open.

- Open Work and compact Construction are live in Latest after native Windows workflow checks. The prior Extraction loot, Forerunner setup, waterfall and BSP drag acceptance remains under fc5bed25 / ba707a11.

- Windows Extraction loot workflow saved, reopened and exported pistol and health pack placements in eca1ef82 with a hash-bound mode receipt. Private supply dispatch integration map deb86e7c has both faction stores, drop zones and aircraft hooks. Forerunner gameplay dispatch acceptance and matched base-metal reflection comparison remain open.

- Spark browser validation at 967300f7 exercised actual viewport drag, Preview, Apply, Save and Undo with mocked desktop IPC. Tunnel, cave and ridge routes use the same draft-point editor. The neighboring BSP handle translates the donor and its landings together. Preview marks grades and native clearance error locations and shows copied stock facing disagreements as purple advisories. The shared native BSP preflight runs before structure compilation.
- Exact private b5178c77 / 4a7f6920 on Win64 2beae96a passed a continuous normal-input foot loop through native slots 11→10→3→10→11 at ticks 25858, 28746, 31201 and 34320. The same Elite returned at full vitality via the new Carousel ramp. Forerunner verified the regional transition log and Ice Fields opacity along the sampled route. Warthog and wider rendering remain open.
- Carousel infantry return passed on 919fbcce via teleporter 334→335. Vehicle return remains open.
- Sealed full-world Extraction content survives in the reviewed replay folder, pair fd7a49fa / 868a8adf and readback 3ce3b0da. Forerunner e8fb86f2e records the completed UNSC LAN deployment, field pickup and bank on that exact map with Covenant guest alive in BSP 11. It is not the compact geometry candidate.
- Previous compiler, asset, Machinima, and gameplay evidence is retained in 74db6049:docs/ACTIVE_TASK.md and the existing records it links. V3 governs current work.

## Changed work

All paths below are under the physical `D:/Project Forerunner/build/regional-pressure-profile` staging root. Each candidate contains `megaworld_19_playtest.map` and its same-base receipt.

| Folder suffix | Map SHA-256 | Receipt SHA-256 | Source provenance |
| --- | --- | --- | --- |
| e55f3851 | e55f38519886dddf84acb67e5ee4dd228410b97b6debeb1f7484e4fc20b50fde | 981fb84bc7406ac11e8eb4dbac5eda442ecbe9274839339025f8ea857da3229a | Ice Fields opacity source retained at 6f825e71; native camera readback 8eb3d604 |
| d05638dd | d05638dd50213db8d7533676575d7d6fc7f3a34c47fb9d6cd1499f07c457c5d5 | 894eadea83d0e131b44ed83b0b0879c537fcb8437ca432f8dbba39a88872c330 | Local Carousel ramp source retained at 6f825e71; exact entrance JMS SHA 4c533f8111335efcc1c103fd69fe303daad015de7aa05085ae0b9727c8c4c85b |
| b5178c77 | b5178c77a6844595c41d5e000e1bdcc90058d18e7388ab856e55b12c9838400b | 4a7f6920c00e3d19b63df483cead1385a798a282408140300a6dba11caf75c91 | e55f3851 plus re-baked Carousel slot 3 with corrected copied stock winding; reusable implementation 967300f7 |

Folder prefix is `megaworld-compact-native-`. Keep f5a4ca22 / 4a095213 as the rejected-render, corrected-floor control. The retained `carousel-vehicle-ramp-source/opacity-winding-control/entrance.jms` SHA is 69ec91435cb8c6b92b40f254a86df310a24f42b432772f237c18e497771cdd27. Its existing `native-bake-proof.json` identifies exact baked BSP/bitmap output. b517 replaces only physical BSP 3 in e55. Scenario and all other BSP bytes match e55. Clearance and camera readbacks are beside the map. Forerunner owns native acceptance.

## Failures and blockers

- Island Warfare 53fee2a4 reproduced and loaded in Forerunner as cartographer_shore@ce. Eight approaches hit the native transform guard. See Master Feature Ledger.

- The previously missing Ice Fields wall passed the exact matched native view on b5178c77 / 4a7f6920 and Win64 2beae96a at tick 4350. Forerunner retained `compact-native-diagnostics/screens/window16560.bmp` at BSP 11, yaw −92°, OpenGL 800×600. Wider visual and Warthog checks remain open. Use the existing f5 camera at (928.6,183.1,-15.1), BSP 11, yaw -92°, Win64 OpenGL 800×600. Rejected frame `compact-corrected-route/screens/window21286.bmp` shows white terrain and missing opaque walls. Keep snow/prop comparisons and ambience restoration open.
- Sidewinder–Timberland exposed seam remains open (owner screenshot add9a910; 74db6049). On exact fd7a49fa, Forerunner tied the new terrain intrusion to the Timberland end of Infinity (BSP12, switch 22, eye 36.3/34.2/-20.5) and the dark cutout to the Chiron entrance (BSP0, eye 350/-38.1/-18.6). The tree screenshot remains unrouted.
- Spark commit 4e218d25 runs retained-connector geometry checks before tag staging. Exact Death Island cache d893d81c reproduces retained-BSP intrusion at (-179.31, 387.98, 1.09) and now stops before creating a staging job. The Boarding Action control separately stops at (732.50, 53.19, -17.66). The exact b5178c77 source passed the in-place clearance check using its retained entrances and preserved switch volumes.
- Spark 37b53042 verifies both scenery closures (15 files). The sparse test recovered 13 from exact source. Physical short paths in fe892849 fixed Halo Tool opening a 273-character tag path. Native slot 10 baked two pages (BSP 1745ccfd, bitmap 4d163cd5). The owner purged the physical Forerunner staging folder containing this bake. Recover exact surviving inputs before packaging. Stock Windows Invader 5606801e refused 11 skies at its eight-slot limit. No playable cache from this edit.
- Construction can select and save an in-place edit to an inherited isolated connector. Preview and Build require its original landings, switch volumes and BSP slot identities. The actual editor-led native bake/reopen and traversal remain unverified. This path edits the connector alone. The entrance ramp and floor patches in b517 still use the retained native repair harness.
- Exact d0c4c13b passed the first-person 11→10→3→10→11 foot loop on 02aa847e. d08ec305 restored Warthog spawn and passed the Ghost round trip. The Elite lacks a Warthog seat-entry animation. Evidence and the separate mask-only control are recorded in MEGAWORLD_SEAM_ROUTES_20261108.md. Two-way Warthog and the final receipt await native acceptance.

Field generator editing: Windows desktop Rat Race verified the shield material from viewport selection, visible live bitmap replacement, Body health and Shield health edits, and Undo/Redo. The release check also verifies project Save and compares the original cache hash. The editor uses the collision tag shared by all matching placements.

Object tag editing: A selected object now provides a browsable tag chain plus search of map tags in the same drawer. Native projectile damage links, damage values and equipment pickup fields have been added. Packaged Windows selection, save and Undo checks are pending. Field coverage remains dependent on the verified native schema for each tag class.

BSP editor feedback: Face, edge and vertex selections now use world axes on the preserved render mesh and save source-bound geometry drafts. Drafts export as OBJ and require a separate native collision and lighting rebuild. The environment reflection blend now follows the native squared-facing and broad-to-glossy response. Windows Sidewinder at aeb0dd90 verified Z drag, Undo/Redo and Save. Latest bf870c9f / b9d3f2b0 passed Windows Sidewinder Ctrl-click add/remove in all three modes, a shared Z drag, Undo/Redo and Save. Reflection diagnosis: Sidewinder metal shaders reference original environment cubes, and Spark omits the native baked-light reflection mask. Spark now reads the authored scale and applies Halo’s baked-light reflection mask. Latest aa2b47a3 / be13bfb6 passed a matched Windows Sidewinder base-interior A/B, with 83,032 metal pixels dimmer by more than three RGB levels and no stable pixels brighter above that threshold. Original cache SHA verified unchanged. Fifteen shader tests passed. Comparison against Halo in-game remains open.

AI encounters: the Level Editor reuses Campaign Encounters for selecting stock or owned actor variants, placing starts on authored floors, and editing squad behavior and population. Latest 04ee12d6 / adb52a5b passed Windows viewport placement and marker selection, cancel, Undo/Redo, Grunt squad configuration, Save and app restart with both authored starts intact. Sixty-five focused tests passed. Gameplay was outside this check.

## Operations and safe checkpoint

Visual Logic / Events 208923bf / Windows bb02292c passed native desktop authoring, manual source editing and regeneration, Save and full restart. Invader found zero CRC mismatches in exact MCC13 1c234c04. Forerunner ce00ddd8 loaded that cache in local Slayer. Ordinary movement entered the trigger, crossed the open door at X=14 and reached X=17.250 at full health and shields. The door closed after the authored four-second wait and blocked return at X=14.225. The AI, objective and vehicle event types passed source-generation checks. Their own live gameplay remains unverified. Promote this verified executable to Latest only.


Physical paths only. Reuse verified inputs, selective builds and evidence. Preserve active sessions, originals and unfinished BSP/Atlas work. Private candidates stay separate from Latest. No pushes.

## Deferred requests

New Extraction maps should use one player-facing terminal per faction hub for stash, loadout, squad, deploy, report and the supply store. Retain field evacuation where needed and existing map bindings for compatibility. Forerunner source began unifying the base controls at 579a64940. Complete player-facing purchasing, squad integration and gameplay acceptance remain open. Preserve the exact deb86e7c handoff.

All 475 requirements, M1–M6, Operation 110%, later owner directives, and existing licensing, safety and original-asset protections remain in effect. Continue independent reusable work when the native gate is blocked. Keep standalone Be Native for regression and preserve the currently released ground preview.
